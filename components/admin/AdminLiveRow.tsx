"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { approveLive, rejectLive } from "@/app/lives/actions";
import type { Live } from "@/lib/data/lives";
import { formatEventDate } from "@/lib/lives/criteria";

type Props = {
  live: Live;
};

export function AdminLiveRowItem({ live }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function resolve(kind: "approve" | "reject") {
    const label = kind === "approve" ? "公開" : "却下";
    if (!confirm(`このライブ情報を${label}しますか？`)) return;
    setError(null);
    startTransition(async () => {
      const result = await (kind === "approve" ? approveLive : rejectLive)(live.id);
      if (result.error) {
        setError(result.error);
        return;
      }
      setDone(result.success ?? `${label}しました。`);
    });
  }

  if (done) {
    return (
      <tr className="border-b border-zinc-800/50">
        <td colSpan={3} className="px-3 py-3 text-xs text-zinc-500">
          {live.title}: {done}
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-b border-zinc-800/50 align-top">
      <td className="px-3 py-3 text-sm">
        <Link href={`/lives/${live.id}`} className="font-medium text-zinc-100 hover:text-amber-300">
          {live.title}
        </Link>
        <p className="mt-1 text-xs text-zinc-500">
          <Link href={`/artists/${live.artistId}`} className="hover:text-amber-300">
            {live.artistName}
          </Link>{" "}
          · {formatEventDate(live.eventDate)} · {live.venue}
        </p>
        {live.note && <p className="mt-1 whitespace-pre-wrap text-xs text-zinc-400">{live.note}</p>}
        {live.officialUrl && (
          <a
            href={live.officialUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="mt-1 block break-all text-xs text-amber-400 hover:underline"
          >
            {live.officialUrl}
          </a>
        )}
      </td>
      <td className="px-3 py-3 text-xs text-zinc-500">
        {new Date(live.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}
      </td>
      <td className="px-3 py-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => resolve("approve")}
            disabled={pending}
            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            公開
          </button>
          <button
            type="button"
            onClick={() => resolve("reject")}
            disabled={pending}
            className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-red-500/50 hover:text-red-300 disabled:opacity-60"
          >
            却下
          </button>
        </div>
        {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
      </td>
    </tr>
  );
}
