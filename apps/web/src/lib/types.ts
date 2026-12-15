export type Role = "owner" | "editor" | "viewer";

export type BoardSummary = { id: string; name: string; createdAt: string; role: Role };

export type Column = { id: string; boardId: string; title: string; position: number };

export type Card = {
  id: string;
  columnId: string;
  title: string;
  description: string;
  position: number;
  version: number;
  updatedAt: string;
};

export type BoardData = {
  board: { id: string; name: string; ownerId: string; createdAt: string };
  members: { id: string; name: string; email: string; role: Role }[];
  columns: Column[];
  cards: Card[];
};