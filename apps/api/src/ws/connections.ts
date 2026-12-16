import type { WebSocket } from "ws";
import { WS_CLOSE_UNAUTHENTICATED } from "@kanban/shared";
import { sessionKey } from "../auth/sessions.js";

// session -> its open sockets (one user can have several sessions on different devices)
const bySession = new Map<string, Set<WebSocket>>();

export function trackConnection(token: string, ws: WebSocket) {
  const key = sessionKey(token);
  let set = bySession.get(key);
  if (!set) {
    set = new Set();
    bySession.set(key, set);
  }
  const mine = set;
  mine.add(ws);
  ws.once("close", () => {
    mine.delete(ws);
    if (mine.size === 0) bySession.delete(key);
  });
}

/** Called on logout: closes only the sockets that belong to this session. */
export function closeSessionConnections(token: string) {
  for (const ws of [...(bySession.get(sessionKey(token)) ?? [])]) {
    ws.close(WS_CLOSE_UNAUTHENTICATED, "logged out");
  }
}