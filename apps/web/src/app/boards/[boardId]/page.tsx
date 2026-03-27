"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";

const LoadingShell = () => (
  <main className="min-h-screen bg-slate-100 px-4 py-10 text-slate-700 sm:px-6 lg:px-10">
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <div className="h-6 w-40 animate-pulse rounded-full bg-slate-200" />
      <div className="h-40 animate-pulse rounded-[1.75rem] bg-white shadow-sm" />
      <div className="grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="h-72 animate-pulse rounded-[1.5rem] bg-white shadow-sm" />
        <div className="h-[28rem] animate-pulse rounded-[1.75rem] bg-white shadow-sm" />
      </div>
    </div>
  </main>
);

const BoardPageClient = dynamic(
  () => import("@/components/board-page-client").then((mod) => mod.BoardPageClient),
  {
    loading: () => <LoadingShell />
  }
);

export default function BoardPage() {
  const params = useParams<{ boardId: string | string[] }>();
  const boardId = Array.isArray(params.boardId) ? params.boardId[0] : params.boardId;

  if (!boardId) {
    return <LoadingShell />;
  }

  return <BoardPageClient boardId={boardId} />;
}
