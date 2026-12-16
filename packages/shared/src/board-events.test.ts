import { describe, expect, it } from "vitest";
import {
  applyBoardEvent,
  reconcileBoard,
  type CardData,
  type ColumnData,
  type ServerEvent,
} from "./index";

const col = (id: string): ColumnData => ({ id, boardId: "b1", title: id, position: 1 });
const card = (id: string, columnId: string, version: number, position = 1): CardData => ({
  id,
  columnId,
  title: id,
  description: "",
  position,
  version,
  updatedAt: "2026-01-01T00:00:00.000Z",
});
const base = { boardId: "b1", actorId: "u1" };
const board = (cards: CardData[]) => ({ columns: [col("todo"), col("doing")], cards });

describe("applyBoardEvent", () => {
  it("adds a new card to a known column", () => {
    const ev: ServerEvent = { ...base, type: "card.created", card: card("c1", "todo", 1) };
    const r = applyBoardEvent(board([]), ev);
    expect(r.state.cards.map((c) => c.id)).toEqual(["c1"]);
    expect(r.refetch).toBe(false);
  });

  it("ignores a created event for a card it already has", () => {
    const ev: ServerEvent = { ...base, type: "card.created", card: card("c1", "todo", 1) };
    const r = applyBoardEvent(board([card("c1", "todo", 1)]), ev);
    expect(r.state.cards).toHaveLength(1);
    expect(r.refetch).toBe(false);
  });

  it("applies a move with a newer version", () => {
    const ev: ServerEvent = {
      ...base,
      type: "card.moved",
      fromColumnId: "todo",
      card: card("c1", "doing", 3, 5),
    };
    const r = applyBoardEvent(board([card("c1", "todo", 2)]), ev);
    expect(r.state.cards[0]).toMatchObject({ columnId: "doing", version: 3, position: 5 });
  });

  it("ignores an equal or older version", () => {
    const held = board([card("c1", "doing", 4)]);
    for (const version of [4, 3]) {
      const ev: ServerEvent = { ...base, type: "card.updated", card: card("c1", "todo", version) };
      const r = applyBoardEvent(held, ev);
      expect(r.state).toBe(held); // untouched, same object
      expect(r.refetch).toBe(false);
    }
  });

  it("asks for a refetch when the card is unknown", () => {
    const ev: ServerEvent = {
      ...base,
      type: "card.moved",
      fromColumnId: "todo",
      card: card("ghost", "doing", 2),
    };
    expect(applyBoardEvent(board([]), ev).refetch).toBe(true);
  });

  it("removes a deleted card and ignores deleting an unknown one", () => {
    const held = board([card("c1", "todo", 1)]);
    const del = (cardId: string): ServerEvent => ({
      ...base,
      type: "card.deleted",
      cardId,
      columnId: "todo",
    });
    expect(applyBoardEvent(held, del("c1")).state.cards).toHaveLength(0);
    expect(applyBoardEvent(held, del("nope")).state).toBe(held);
  });

  it("asks for a refetch after a rebalance", () => {
    const ev: ServerEvent = { ...base, type: "column.rebalanced", columnId: "todo" };
    expect(applyBoardEvent(board([]), ev).refetch).toBe(true);
  });
});

describe("reconcileBoard", () => {
  it("keeps a card we hold at a newer version than the fetched copy", () => {
    const current = board([card("c1", "doing", 5), card("c2", "todo", 1)]);
    const fetched = board([card("c1", "todo", 4), card("c2", "todo", 2)]);
    const merged = reconcileBoard(current, fetched);
    expect(merged.cards.find((c) => c.id === "c1")).toMatchObject({ columnId: "doing", version: 5 });
    expect(merged.cards.find((c) => c.id === "c2")?.version).toBe(2);
  });
});