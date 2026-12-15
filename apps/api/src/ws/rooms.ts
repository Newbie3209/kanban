import type { WebSocket } from "ws";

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