import { WS_CLOSE_UNAUTHENTICATED, type ServerEvent, type ServerMessage } from "@kanban/shared";

export type SocketStatus = "connecting" | "open" | "reconnecting" | "closed";
export type GiveUpReason = "auth" | "access";

export type BoardSocketOptions = {
  boardId: string;
  onEvent: (event: ServerEvent) => void;
  onStatus: (status: SocketStatus) => void;
  /** Runs each time the socket has joined the board, including after a reconnect. */
  onJoined?: () => void;
  /** Asked before every reconnect; return false to stop (e.g. the session is gone). */
  canReconnect?: () => Promise<boolean>;
  onGiveUp?: (reason: GiveUpReason) => void;
};

const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;

/** Where the browser connects. Set NEXT_PUBLIC_WS_URL in production ("/ws" means same origin). */
export function socketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL;
  const scheme = window.location.protocol === "https:" ? "wss" : "ws";
  if (configured?.startsWith("/")) return `${scheme}://${window.location.host}${configured}`;
  if (configured) return configured;
  // Dev default: the API port on the same host as the page, so the login cookie is sent.
  return `${scheme}://${window.location.hostname}:4000/ws`;
}

/** Doubles each attempt up to a cap, with jitter so clients don't all retry in the same instant. */
export function backoffDelay(attempt: number): number {
  const cap = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return cap / 2 + Math.random() * (cap / 2);
}

export class BoardSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly opts: BoardSocketOptions) {}

  start() {
    this.stopped = false;
    this.connect();
  }

  /** Called when the page goes away. Does not report a status: nobody is listening any more. */
  stop() {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000);
  }

  private connect() {
    if (this.stopped) return;
    const ws = new WebSocket(socketUrl());
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "join", boardId: this.opts.boardId }));
    ws.onmessage = (e) => this.onMessage(ws, e.data);
    ws.onclose = (e) => this.onClose(ws, e.code);
  }

  private onMessage(ws: WebSocket, data: unknown) {
    if (ws !== this.ws || typeof data !== "string") return;
    let msg: ServerMessage;
    try {
      msg = JSON.parse(data) as ServerMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    switch (msg.type) {
      case "joined":
        this.attempt = 0; // a good connection resets the backoff
        this.opts.onStatus("open");
        this.startHeartbeat(ws);
        this.opts.onJoined?.();
        return;
      case "pong":
        clearTimeout(this.pongTimer);
        return;
      case "error":
        // Retrying cannot fix these.
        if (msg.code === "not_found" || msg.code === "forbidden") this.giveUp("access");
        return;
      default:
        this.opts.onEvent(msg);
    }
  }

    private onClose(ws: WebSocket, code?: number) {
    if (ws !== this.ws) return; // an old socket we already replaced or stopped
    this.ws = null;
    this.stopHeartbeat();
    if (this.stopped) return;
    // The server says our login is gone: retrying cannot help.
    if (code === WS_CLOSE_UNAUTHENTICATED) return this.giveUp("auth");
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    this.opts.onStatus("reconnecting");
    const delay = backoffDelay(this.attempt++);
    this.retryTimer = setTimeout(async () => {
      if (this.stopped) return;
      if (this.opts.canReconnect) {
        let ok = true;
        try {
          ok = await this.opts.canReconnect();
        } catch {
          ok = true; // could not tell (network down): keep trying
        }
        if (this.stopped) return;
        if (!ok) return this.giveUp("auth");
      }
      this.connect();
    }, delay);
  }

  private startHeartbeat(ws: WebSocket) {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: "ping" }));
      clearTimeout(this.pongTimer);
      this.pongTimer = setTimeout(() => {
        // No pong in time: treat the connection as dead even if the browser hasn't noticed.
        ws.close();
        this.onClose(ws);
      }, PONG_TIMEOUT_MS);
    }, PING_EVERY_MS);
  }

  private stopHeartbeat() {
    clearInterval(this.pingTimer);
    clearTimeout(this.pongTimer);
  }

  private clearTimers() {
    this.stopHeartbeat();
    clearTimeout(this.retryTimer);
  }

  private giveUp(reason: GiveUpReason) {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.opts.onStatus("closed");
    this.opts.onGiveUp?.(reason);
  }
}