import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import type { FastifyBaseLogger } from "fastify";
import { WebSocket, WebSocketServer } from "ws";
import { clientMessageSchema } from "@kanban/shared";
import { SESSION_COOKIE } from "../auth/guard.js";
import { getSessionUser, type AuthUser } from "../auth/sessions.js";
import { authorizeBoard } from "../auth/roles.js";
import { joinRoom, leaveRoom } from "./rooms.js";

const WS_PATH = "/ws";
const HEARTBEAT_MS = 30_000; // ping each client this often; drop it if it never answers
function loadAllowedOrigins(): Set<string> {
  const raw = process.env.WEB_ORIGIN;
  if (!raw && process.env.NODE_ENV === "production") {
    // Never silently fall back to localhost in production.
    throw new Error("WEB_ORIGIN must be set in production");
  }
  return new Set(
    (raw ?? "http://localhost:3000")
      .split(",")
      .map((s) => s.trim().replace(/\/$/, ""))
      .filter(Boolean)
  );
}

const ALLOWED_ORIGINS = loadAllowedOrigins();

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

// Before the upgrade completes we only have a raw TCP socket, so reply by hand.
function reject(socket: Duplex, status: number, text: string) {
  socket.write(
    `HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
  socket.destroy();
}

function send(ws: WebSocket, message: object) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

export function attachWebSocket(server: HttpServer, log: FastifyBaseLogger) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== WS_PATH) return reject(socket, 404, "Not Found");

    // Browsers always send Origin on a WebSocket handshake; scripts may not.
    // The session cookie is still required either way.
    const origin = req.headers.origin;
    if (origin !== undefined && !ALLOWED_ORIGINS.has(origin)) {
      return reject(socket, 403, "Forbidden");
    }

    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const user = token ? await getSessionUser(token) : null;
    if (!user) return reject(socket, 401, "Unauthorized");

    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, user));
  }

  server.on("upgrade", (req, socket, head) => {
    handleUpgrade(req, socket, head).catch((err) => {
      log.error(err, "websocket upgrade failed");
      reject(socket, 500, "Internal Server Error");
    });
  });

  function onConnection(ws: WebSocket, user: AuthUser) {
        const boards = new Set<string>(); // rooms this socket has joined
    log.info({ userId: user.id }, "ws connected");

    // Protocol-level ping: browsers answer with a pong automatically. A client that
    // misses a whole interval is dead (laptop closed, network gone), so drop it.
    let isAlive = true;
    ws.on("pong", () => {
      isAlive = true;
    });
    const heartbeat = setInterval(() => {
      if (!isAlive) return ws.terminate();
      isAlive = false;
      ws.ping();
    }, HEARTBEAT_MS);

    ws.on("error", (err) => log.error(err, "ws error"));

    ws.on("close", () => {
      clearInterval(heartbeat);
      for (const boardId of boards) leaveRoom(boardId, ws);
      boards.clear();
      log.info({ userId: user.id }, "ws closed");
    });

    ws.on("message", async (data, isBinary) => {
      try {
        if (isBinary) return send(ws, { type: "error", code: "invalid_message" });

        let raw: unknown;
        try {
          raw = JSON.parse(data.toString());
        } catch {
          return send(ws, { type: "error", code: "invalid_message" });
        }

        const parsed = clientMessageSchema.safeParse(raw);
        if (!parsed.success) return send(ws, { type: "error", code: "invalid_message" });

        // Authorise on every message, not only at connect time.
        const msg = parsed.data;
        if (msg.type === "ping") return send(ws, { type: "pong" });
        if (msg.type === "join") {
          const access = await authorizeBoard(user.id, msg.boardId, "viewer");
          if (access !== "ok") {
            return send(ws, { type: "error", code: access, boardId: msg.boardId });
          }
          if (ws.readyState !== WebSocket.OPEN) return; // closed while we awaited
          joinRoom(msg.boardId, ws);
          boards.add(msg.boardId);
          send(ws, { type: "joined", boardId: msg.boardId });
        }
      } catch (err) {
        log.error(err, "ws message handler failed");
        send(ws, { type: "error", code: "server_error" });
      }
    });
  }

  return wss;
}