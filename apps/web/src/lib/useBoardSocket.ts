"use client";

import { useEffect, useRef, useState } from "react";
import type { ServerEvent } from "@kanban/shared";
import { api, ApiError } from "./api";
import { BoardSocket, type GiveUpReason, type SocketStatus } from "./socket";

type Handlers = {
  onEvent: (event: ServerEvent) => void;
  onJoined?: () => void;
  onGiveUp?: (reason: GiveUpReason) => void;
};

/** Keeps a live connection to one board and returns its connection status. */
export function useBoardSocket(boardId: string, handlers: Handlers): SocketStatus {
  const [status, setStatus] = useState<SocketStatus>("connecting");

  // Always call the latest handlers without reconnecting every time they change.
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const socket = new BoardSocket({
      boardId,
      onEvent: (e) => handlersRef.current.onEvent(e),
      onJoined: () => handlersRef.current.onJoined?.(),
      onGiveUp: (reason) => handlersRef.current.onGiveUp?.(reason),
      onStatus: setStatus,
      // Before each retry, ask the REST API whether we are still logged in.
      canReconnect: async () => {
        try {
          await api("/auth/me");
          return true;
        } catch (err) {
          return !(err instanceof ApiError && err.status === 401);
        }
      },
    });
    socket.start();
    return () => socket.stop();
  }, [boardId]);

  return status;
}