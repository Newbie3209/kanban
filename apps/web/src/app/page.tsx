"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import type { BoardSummary } from "@/lib/types";

export default function BoardsPage() {
  const router = useRouter();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ boards: BoardSummary[] }>("/boards")
      .then((d) => setBoards(d.boards))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        else setError("Could not load boards. Is the API running?");
      });
  }, [router]);

  async function createBoard(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const d = await api<{ board: { id: string } }>("/boards", { method: "POST", body: { name } });
    router.push(`/boards/${d.board.id}`);
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <>
      <header className="topbar">
        <strong>Kanban</strong>
        <button className="link" onClick={logout}>Log out</button>
      </header>
      {error && <div className="error">{error}</div>}
      <main className="page">
        <h1>Your boards</h1>
        <form className="row" onSubmit={createBoard}>
          <input placeholder="New board name" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit">Create</button>
        </form>
        {boards === null ? (
          <p>Loading…</p>
        ) : boards.length === 0 ? (
          <p>No boards yet. Create one above.</p>
        ) : (
          <ul>
            {boards.map((b) => (
              <li key={b.id}>
                <Link href={`/boards/${b.id}`}>{b.name}</Link>
                <span>{b.role}</span>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}