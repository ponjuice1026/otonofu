import { NextResponse } from "next/server";
import { runSpotifyQueueSync } from "@/lib/spotify/run-sync";
import {
  backfillAlbumTracksBatch,
  countAlbumsMissingTracks,
} from "@/lib/spotify/backfill-tracks";

export const runtime = "nodejs";
export const maxDuration = 300;

// maxDuration(300 秒)で強制終了されないよう、各段階に締め切りを設ける。
// 1) アーティスト同期は開始から 150 秒まで新規着手
// 2) 残り時間（〜270 秒）で、収録曲が空のアルバムを補完
const SYNC_PHASE_MS = 150_000;
const TOTAL_BUDGET_MS = 270_000;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const auth = request.headers.get("authorization");
  return auth === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const batchSize = Number(process.env.SPOTIFY_SYNC_BATCH_SIZE ?? 30);

  const startedAt = Date.now();

  try {
    const result = await runSpotifyQueueSync({
      batchSize: Number.isFinite(batchSize) ? batchSize : 30,
      deadline: startedAt + SYNC_PHASE_MS,
    });

    const tracks = result.rateLimited
      ? { success: 0, failed: 0, rateLimited: true, processed: [] as string[] }
      : await backfillAlbumTracksBatch(500, 300, {
          deadline: startedAt + TOTAL_BUDGET_MS,
        });

    return NextResponse.json({
      ok: true,
      ...result,
      tracksFilled: tracks.success,
      tracksFailed: tracks.failed,
      tracksRemaining: await countAlbumsMissingTracks(),
      finishedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    );
  }
}
