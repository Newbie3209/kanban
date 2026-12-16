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

// ---- Close code the server uses when the login behind a socket has ended ----
export const WS_CLOSE_UNAUTHENTICATED = 4401;

// ---- Applying events to the board the browser holds (pure: no network, no React) ----

export type BoardState = { columns: ColumnData[]; cards: CardData[] };
export type ApplyResult<T extends BoardState> = { state: T; refetch: boolean };

/**
 * Applies one server event.
 * - A card event only wins if its version is newer than the card we hold, so duplicates
 *   and stale events are ignored.
 * - An event about something we have never seen means we missed events: ask for a refetch.
 */
export function applyBoardEvent<T extends BoardState>(state: T, event: ServerEvent): ApplyResult<T> {
  const keep: ApplyResult<T> = { state, refetch: false };
  const hasColumn = (id: string) => state.columns.some((c) => c.id === id);

  switch (event.type) {
    case "card.created": {
      if (!hasColumn(event.card.columnId)) return { state, refetch: true };
      if (state.cards.some((c) => c.id === event.card.id)) return keep; // e.g. our own POST reply
      return { state: { ...state, cards: [...state.cards, event.card] }, refetch: false };
    }
    case "card.updated":
    case "card.moved": {
      const existing = state.cards.find((c) => c.id === event.card.id);
      if (!existing || !hasColumn(event.card.columnId)) return { state, refetch: true };
      if (event.card.version <= existing.version) return keep; // stale or duplicate
      const cards = state.cards.map((c) => (c.id === event.card.id ? event.card : c));
      return { state: { ...state, cards }, refetch: false };
    }
    case "card.deleted": {
      if (!state.cards.some((c) => c.id === event.cardId)) return keep;
      return {
        state: { ...state, cards: state.cards.filter((c) => c.id !== event.cardId) },
        refetch: false,
      };
    }
    case "column.created": {
      if (hasColumn(event.column.id)) return keep;
      return { state: { ...state, columns: [...state.columns, event.column] }, refetch: false };
    }
    case "column.updated": {
      if (!hasColumn(event.column.id)) return { state, refetch: true };
      const columns = state.columns.map((c) => (c.id === event.column.id ? event.column : c));
      return { state: { ...state, columns }, refetch: false };
    }
    case "column.rebalanced":
      return { state, refetch: true }; // positions were renumbered: reload
    default:
      return keep; // an event type this client does not know yet
  }
}

/** After a refetch, keep any card we already hold at a newer version than the fetched copy. */
export function reconcileBoard<T extends BoardState>(current: T | null, fetched: T): T {
  if (!current) return fetched;
  const held = new Map(current.cards.map((c) => [c.id, c] as const));
  const cards = fetched.cards.map((c) => {
    const mine = held.get(c.id);
    return mine && mine.version > c.version ? mine : c;
  });
  return { ...fetched, cards };
}