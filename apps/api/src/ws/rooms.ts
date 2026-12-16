import { WebSocket } from "ws";
import type { ServerEvent } from "@kanban/shared";

// boardId -> sockets currently watching that board
const rooms = new Map<string, Set<WebSocket>>();

export function joinRoom(boardId: string, ws: WebSocket) {
  let room = rooms.get(boardId);
  if (!room) {
    room = new Set();
    rooms.set(boardId, room);
  }
  room.add(ws);
}

export function leaveRoom(boardId: string, ws: WebSocket) {
  const room = rooms.get(boardId);
  if (!room) return;
  room.delete(ws);
  if (room.size === 0) rooms.delete(boardId); // don't leak empty rooms
}

export function roomSize(boardId: string): number {
  return rooms.get(boardId)?.size ?? 0;
}

/** Notify everyone watching a board. Never throws: a broken socket must not fail the request. */
export function broadcast(boardId: string, event: ServerEvent) {
  const room = rooms.get(boardId);
  if (!room) return;
  const data = JSON.stringify(event);
  for (const ws of room) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    try {
      ws.send(data, (err) => {
        if (err) ws.terminate();
      });
    } catch {
      ws.terminate();
    }
  }
}