"use client";

import { useParams } from "next/navigation";
import BoardView from "@/components/BoardView";

export default function BoardPage() {
  const params = useParams<{ id: string }>();
  return <BoardView boardId={params.id} />;
}