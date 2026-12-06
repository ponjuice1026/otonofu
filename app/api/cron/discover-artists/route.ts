import { NextResponse } from "next/server";
import { runArtistDiscovery } from "@/lib/discovery/run-discovery";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 300;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

/**
 * 週 1 回: Deezer でアーティストを発見して同期キューに入れる。
 * 実際のアルバム取り込みは毎日の /api/cron/sync-spotify がキューから行う。
 */
export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const budget = Number(process.env.DISCOVERY_BUDGET ?? 60);

  try {
    const result = await runArtistDiscovery(createAdminClient(), {
      budget: Number.isFinite(budget) && budget > 0 ? budget : 60,
      relatedSeeds: 40,
      westernSeeds: 8,
      infoBudget: 200,
      // maxDuration(300s) より前に打ち切って結果を返す
      deadline: Date.now() + 240_000,
    });

    return NextResponse.json({
      ok: true,
      seedsUsed: result.seedsUsed,
      candidates: result.candidates,
      accepted: result.accepted,
      alreadyKnown: result.alreadyKnown,
      queue: result.queue,
      enqueued: result.enqueued.map((a) => `${a.name} (p${a.priority}, ${a.fans} fans)`),
      unresolved: result.unresolved.length,
      stoppedEarly: result.stoppedEarly,
      spotifyRateLimited: result.spotifyRateLimited,
      finishedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
