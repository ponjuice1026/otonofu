"use client";

import { useActionState } from "react";
import { submitLive, type LiveActionState } from "@/app/lives/actions";

type Props = {
  artistId: string;
  artistName: string;
};

const initialState: LiveActionState = {};

const inputClass =
  "rounded-md border border-[var(--border-strong)] bg-transparent px-3 py-2 text-[var(--foreground)] focus:border-amber-500/50 focus:outline-none";

export function LiveSubmitForm({ artistId, artistName }: Props) {
  const [state, formAction, pending] = useActionState(submitLive, initialState);

  if (state.success) {
    return (
      <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
        {state.success}
      </p>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="artistId" value={artistId} />
      <p className="text-sm text-[var(--muted-foreground)]">
        アーティスト: <span className="text-[var(--foreground)]">{artistName}</span>
      </p>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-[var(--muted-foreground)]">公演名 *</span>
        <input name="title" required maxLength={120} disabled={pending} placeholder="例: ○○ TOUR 2027 東京公演" className={inputClass} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-[var(--muted-foreground)]">公演日 *</span>
        <input type="date" name="eventDate" required disabled={pending} className={inputClass} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-[var(--muted-foreground)]">会場 *</span>
        <input name="venue" required maxLength={120} disabled={pending} placeholder="例: Zepp Shinjuku" className={inputClass} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-[var(--muted-foreground)]">公式ページ・チケットのURL（任意）</span>
        <input type="url" name="officialUrl" maxLength={500} disabled={pending} placeholder="https://" className={inputClass} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="text-[var(--muted-foreground)]">補足（任意）</span>
        <textarea name="note" rows={3} maxLength={500} disabled={pending} placeholder="対バン相手、ツアーの何本目か など" className={inputClass} />
      </label>

      {state.error && (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {state.error}
        </p>
      )}

      <p className="text-xs text-[var(--muted)]">
        投稿されたライブ情報は、運営が確認してから公開されます。
      </p>

      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
        >
          {pending ? "送信中…" : "ライブ情報を送る"}
        </button>
      </div>
    </form>
  );
}
