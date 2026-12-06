"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import {
  deleteLiveReport,
  submitLiveReport,
  type LiveActionState,
} from "@/app/lives/actions";
import { LiveCriteriaInput } from "@/components/live/LiveCriteriaInput";
import type { LiveReport } from "@/lib/data/lives";
import { emptyLiveCriteria, isCompleteLiveCriteria } from "@/lib/lives/criteria";

type Props = {
  liveId: string;
  isLoggedIn: boolean;
  existingReport: LiveReport | null;
};

const initialState: LiveActionState = {};

const inputClass =
  "rounded-md border border-[var(--border-strong)] bg-transparent px-3 py-2 text-[var(--foreground)] focus:border-amber-500/50 focus:outline-none";

export function LiveReportForm({ liveId, isLoggedIn, existingReport }: Props) {
  const router = useRouter();
  const [criteria, setCriteria] = useState(
    () => existingReport?.criteria ?? emptyLiveCriteria(),
  );
  const [state, formAction, pending] = useActionState(submitLiveReport, initialState);

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  if (!isLoggedIn) {
    return (
      <div className="rounded-lg border border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
        ライブレポートを書くには{" "}
        <Link href={`/login?redirect=/lives/${liveId}`} className="link-accent hover:underline">
          ログイン
        </Link>{" "}
        してください。
      </div>
    );
  }

  async function handleDelete() {
    if (!confirm("レポートを削除しますか？")) return;
    const result = await deleteLiveReport(liveId);
    if (!result.error) router.refresh();
  }

  return (
    <div className="rounded-lg border border-[var(--border)] p-4">
      <h3 className="mb-1 text-sm font-semibold text-[var(--foreground)]">
        {existingReport ? "あなたのレポートを編集" : "このライブのレポートを書く"}
      </h3>
      <p className="mb-4 text-xs text-[var(--muted)]">
        演奏・歌、セットリスト、演出・空間、熱量を0〜10で評価し、平均が総合評価になります。
      </p>

      <form action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="liveId" value={liveId} />

        <LiveCriteriaInput value={criteria} onChange={setCriteria} disabled={pending} />

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-[var(--muted-foreground)]">タイトル（任意）</span>
          <input
            name="title"
            defaultValue={existingReport?.title ?? ""}
            maxLength={100}
            disabled={pending}
            placeholder="例: 一曲目から空気が変わった夜"
            className={inputClass}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-[var(--muted-foreground)]">レポート（任意）</span>
          <textarea
            name="body"
            defaultValue={existingReport?.body ?? ""}
            rows={8}
            maxLength={10000}
            disabled={pending}
            placeholder="印象に残った場面、MC、会場の雰囲気など…"
            className={inputClass}
          />
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-[var(--muted-foreground)]">セットリスト（任意・1行に1曲）</span>
          <textarea
            name="setlist"
            defaultValue={existingReport?.setlist ?? ""}
            rows={5}
            maxLength={3000}
            disabled={pending}
            className={inputClass}
          />
        </label>

        <label className="flex items-start gap-2 text-sm text-[var(--muted-foreground)]">
          <input
            type="checkbox"
            name="hasSpoiler"
            defaultChecked={existingReport?.hasSpoiler ?? false}
            disabled={pending}
            className="mt-0.5 accent-amber-500"
          />
          <span>
            ネタバレを含む
            <span className="mt-0.5 block text-xs text-[var(--muted)]">
              ツアー中などは、本文とセットリストが折りたたまれて表示されます。
            </span>
          </span>
        </label>

        {state.error && (
          <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {state.error}
          </p>
        )}
        {state.success && (
          <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
            {state.success}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={pending || !isCompleteLiveCriteria(criteria)}
            className="rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-60"
          >
            {pending ? "保存中…" : "レポートを保存"}
          </button>
          {existingReport && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={pending}
              className="rounded-md border border-[var(--border-strong)] px-4 py-2 text-sm text-[var(--muted-foreground)] transition hover:border-red-500/50 hover:text-red-300 disabled:opacity-60"
            >
              削除
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
