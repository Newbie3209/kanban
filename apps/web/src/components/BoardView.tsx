"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { applyBoardEvent, positionFor, reconcileBoard, type ServerEvent } from "@kanban/shared";
import { api, ApiError } from "@/lib/api";
import type { BoardData, Card, Column } from "@/lib/types";
import { useBoardSocket } from "@/lib/useBoardSocket";
import type { SocketStatus } from "@/lib/socket";

const STATUS_LABEL: Record<SocketStatus, string> = {
  connecting: "Connecting…",
  open: "Live",
  reconnecting: "Reconnecting…",
  closed: "Offline",
};

export default function BoardView({ boardId }: { boardId: string }) {
  const router = useRouter();
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [newColumn, setNewColumn] = useState("");
  

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

    const handleLoadError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
      else if (err instanceof ApiError && err.status === 404) setError("Board not found");
      else setError("Could not load the board");
    },
    [router]
  );

  // Used after a rebalance, from an event handler.
    // Used after a rebalance and after every (re)connect.
  const load = useCallback(async () => {
    try {
      const fetched = await api<BoardData>(`/boards/${boardId}`);
      setData((prev) => reconcileBoard(prev, fetched));
      setError(null);
    } catch (err) {
      handleLoadError(err);
    }
  }, [boardId, handleLoadError]);

  // Initial load: fetch inside the effect and ignore the result if the board changed meanwhile.
  useEffect(() => {
    let cancelled = false;
    api<BoardData>(`/boards/${boardId}`)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) handleLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [boardId, handleLoadError]);

    // The latest board, readable from the socket handler without reconnecting.
  const dataRef = useRef<BoardData | null>(null);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const status = useBoardSocket(boardId, {
    onEvent: (event: ServerEvent) => {
      const current = dataRef.current;
      if (!current) return; // still loading; that load fetches fresh data anyway
      if (applyBoardEvent(current, event).refetch) void load();
      setData((d) => (d ? applyBoardEvent(d, event).state : d));
    },
    // Runs on the first join and after every reconnect: catches up on anything missed.
    onJoined: () => void load(),
    onGiveUp: (reason) => {
      if (reason === "auth") router.replace("/login");
      else setError("You no longer have access to this board");
    },
  });

  const cardsByColumn = useMemo(() => {
    const map = new Map<string, Card[]>();
    if (!data) return map;
    for (const col of data.columns) map.set(col.id, []);
    for (const card of [...data.cards].sort((a, b) => a.position - b.position)) {
      map.get(card.columnId)?.push(card);
    }
    return map;
  }, [data]);

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over || !data || active.id === over.id) return;

    const cardId = String(active.id);
    const overId = String(over.id);
    const card = data.cards.find((c) => c.id === cardId);
    if (!card) return;

    // Dropped on a column (empty area) or on another card?
    const overIsColumn = data.columns.some((c) => c.id === overId);
    const overCard = overIsColumn ? undefined : data.cards.find((c) => c.id === overId);
    const targetColumnId = overIsColumn ? overId : overCard?.columnId;
    if (!targetColumnId) return;

    // Cards in the target column, without the one being moved.
    const others = (cardsByColumn.get(targetColumnId) ?? []).filter((c) => c.id !== cardId);
    let insertIndex = others.length; // default: end of the column
    if (overCard) {
      const idx = others.findIndex((c) => c.id === overCard.id);
      const dragged = active.rect.current.translated;
      const below = dragged ? dragged.top > over.rect.top + over.rect.height / 2 : false;
      insertIndex = below ? idx + 1 : idx;
    }
    const prev = others[insertIndex - 1]?.position ?? null;
    const next = others[insertIndex]?.position ?? null;
    const newPosition = positionFor(prev, next);

    // 1. Optimistic update: the UI moves immediately.
    const snapshot = data;
    setData({
      ...data,
      cards: data.cards.map((c) =>
        c.id === cardId ? { ...c, columnId: targetColumnId, position: newPosition } : c
      ),
    });

    // 2. Tell the server. 3. Roll back if it refuses.
    try {
      const res = await api<{ card: Card; rebalanced: boolean }>(`/cards/${cardId}`, {
        method: "PATCH",
        body: { columnId: targetColumnId, position: newPosition },
      });
      if (res.rebalanced) {
        await load(); // positions in the column were renumbered
      } else {
        setData((d) => d && { ...d, cards: d.cards.map((c) => (c.id === cardId ? res.card : c)) });
      }
    } catch {
      setData(snapshot);
      setError("Could not move the card, so it was put back");
    }
  }

  async function addCard(columnId: string, title: string) {
    try {
      const res = await api<{ card: Card }>(`/columns/${columnId}/cards`, {
        method: "POST",
        body: { title },
      });
      setData((d) => d && { ...d, cards: [...d.cards, res.card] });
    } catch {
      setError("Could not add the card");
    }
  }

  async function deleteCard(cardId: string) {
    const snapshot = data;
    setData((d) => d && { ...d, cards: d.cards.filter((c) => c.id !== cardId) });
    try {
      await api(`/cards/${cardId}`, { method: "DELETE" });
    } catch {
      setData(snapshot);
      setError("Could not delete the card");
    }
  }

  async function addColumn(e: FormEvent) {
    e.preventDefault();
    if (!newColumn.trim()) return;
    try {
      const res = await api<{ column: Column }>(`/boards/${boardId}/columns`, {
        method: "POST",
        body: { title: newColumn },
      });
      setData((d) => d && { ...d, columns: [...d.columns, res.column] });
      setNewColumn("");
    } catch {
      setError("Could not add the column");
    }
  }

  if (!data) {
    return error ? <div className="error">{error}</div> : <p style={{ padding: 20 }}>Loading…</p>;
  }

  const activeCard = data.cards.find((c) => c.id === activeId);

  return (
    <>
      <header className="topbar">
        <div>
          <Link href="/">← Boards</Link> &nbsp; <strong>{data.board.name}</strong>
        </div>
                <span>
          <span className={`conn conn-${status}`}>{STATUS_LABEL[status]}</span> &nbsp;
          {data.members.map((m) => m.name).join(", ")}
        </span>
      </header>
      {error && <div className="error">{error}</div>}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={(e) => setActiveId(String(e.active.id))}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="board">
          {data.columns.map((col) => (
            <ColumnView
              key={col.id}
              column={col}
              cards={cardsByColumn.get(col.id) ?? []}
              onAddCard={addCard}
              onDeleteCard={deleteCard}
            />
          ))}
          <form className="column" onSubmit={addColumn}>
            <div className="add">
              <input placeholder="New column" value={newColumn} onChange={(e) => setNewColumn(e.target.value)} />
              <button type="submit">Add</button>
            </div>
          </form>
        </div>
        <DragOverlay>
          {activeCard ? <div className="card dragging">{activeCard.title}</div> : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}

function ColumnView({
  column,
  cards,
  onAddCard,
  onDeleteCard,
}: {
  column: Column;
  cards: Card[];
  onAddCard: (columnId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const [title, setTitle] = useState("");

  return (
    <section className="column">
      <h2>
        {column.title} <span>{cards.length}</span>
      </h2>
      <div ref={setNodeRef} className={`cards ${isOver ? "over" : ""}`}>
        <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <SortableCard key={card.id} card={card} onDelete={onDeleteCard} />
          ))}
        </SortableContext>
      </div>
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          onAddCard(column.id, title);
          setTitle("");
        }}
      >
        <input placeholder="Add a card" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">+</button>
      </form>
    </section>
  );
}

function SortableCard({ card, onDelete }: { card: Card; onDelete: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <div ref={setNodeRef} style={style} className="card" {...attributes} {...listeners}>
      <span>{card.title}</span>
      <button type="button" aria-label="Delete card" onClick={() => onDelete(card.id)}>
        ✕
      </button>
    </div>
  );
}