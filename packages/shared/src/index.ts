import { z } from "zod";

export const uuidSchema = z.string().uuid();

export const roleSchema = z.enum(["owner", "editor", "viewer"]);
export type Role = z.infer<typeof roleSchema>;

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128),
});
const positionSchema = z.number().min(-1e9).max(1e9);

export const createBoardSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const createColumnSchema = z.object({
  title: z.string().trim().min(1).max(100),
});

export const updateColumnSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    position: positionSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });

export const createCardSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).optional(),
});

export const updateCardSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10000).optional(),
    columnId: uuidSchema.optional(),
    position: positionSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "no fields to update" });

// ---- Fractional positions ----

export const REBALANCE_EPSILON = 1e-6;

/** Position for an item dropped between prev and next (either can be null at the ends). */
export function positionFor(prev: number | null, next: number | null): number {
  if (prev === null && next === null) return 1;
  if (prev === null) return next! - 1;
  if (next === null) return prev + 1;
  return (prev + next) / 2;
}

/** True when the gap between two neighbours is too small to keep halving. */
export function needsRebalance(gap: number): boolean {
  return gap < REBALANCE_EPSILON;
}

// ---- WebSocket messages (client -> server) ----

export const joinMessageSchema = z.object({
  type: z.literal("join"),
  boardId: uuidSchema,
});

export const pingMessageSchema = z.object({ type: z.literal("ping") });

export const clientMessageSchema = z.discriminatedUnion("type", [
  joinMessageSchema,
  pingMessageSchema,
]);export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---- WebSocket events (server -> client) ----

export type CardData = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  position: number;
  version: number;
  updatedAt: string;
};

export type ColumnData = {
  id: string;
  boardId: string;
  title: string;
  position: number;
};

type EventBase = { boardId: string; actorId: string };

export type ServerEvent =
  | (EventBase & { type: "card.created"; card: CardData })
  | (EventBase & { type: "card.updated"; card: CardData })
  | (EventBase & { type: "card.moved"; card: CardData; fromColumnId: string })
  | (EventBase & { type: "card.deleted"; cardId: string; columnId: string })
  | (EventBase & { type: "column.created"; column: ColumnData })
  | (EventBase & { type: "column.updated"; column: ColumnData })
  | (EventBase & { type: "column.rebalanced"; columnId: string });

  // Replies that are not board events.
export type ServerControlMessage =
  | { type: "joined"; boardId: string }
  | { type: "pong" }
  | { type: "error"; code: string; boardId?: string };

export type ServerMessage = ServerEvent | ServerControlMessage;