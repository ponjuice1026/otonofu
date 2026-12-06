import { isSpotifyRateLimitError, spotifyFetch } from "@/lib/spotify/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapSpotifyTracksToDb } from "@/lib/spotify/tracks";
import type { SpotifyAlbumDetail } from "@/lib/spotify/types";

export type BackfillTracksResult = {
  success: number;
  failed: number;
  rateLimited: boolean;
  processed: string[];
};

type AlbumTarget = {
  id: string;
  title: string;
  spotify_id: string;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** tracks が null か空配列のアルバム（PostgREST の既定 1000 行上限に掛からないよう DB 側で絞る） */
const MISSING_TRACKS_FILTER = "tracks.is.null,tracks.eq.[]";

export async function countAlbumsMissingTracks(): Promise<number> {
  const supabase = createAdminClient();
  const { count, error } = await supabase
    .from("albums")
    .select("id", { count: "exact", head: true })
    .not("spotify_id", "is", null)
    .or(MISSING_TRACKS_FILTER);

  if (error) return 0;
  return count ?? 0;
}

export type BackfillTracksOptions = {
  /** この時刻（epoch ms）を過ぎたら打ち切る */
  deadline?: number;
  /**
   * 取得開始位置。未指定ならランダム。
   * 取得に失敗し続けるアルバムが先頭に溜まって他が永遠に処理されない、を防ぐ。
   */
  offset?: number;
};

export async function backfillAlbumTracksBatch(
  limit: number,
  delayMs: number,
  options: BackfillTracksOptions = {},
): Promise<BackfillTracksResult> {
  const supabase = createAdminClient();
  const missing = await countAlbumsMissingTracks();
  const maxOffset = Math.max(0, missing - limit);
  const offset = Math.min(
    maxOffset,
    Math.max(0, options.offset ?? Math.floor(Math.random() * (maxOffset + 1))),
  );

  const { data: albums, error } = await supabase
    .from("albums")
    .select("id, title, spotify_id")
    .not("spotify_id", "is", null)
    .or(MISSING_TRACKS_FILTER)
    .order("year", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + Math.max(1, limit) - 1);

  if (error) {
    throw new Error(error.message);
  }

  const targets = (albums ?? []) as AlbumTarget[];

  let success = 0;
  let failed = 0;
  let rateLimited = false;
  const processed: string[] = [];

  for (const album of targets) {
    if (options.deadline !== undefined && Date.now() >= options.deadline) break;
    try {
      const detail = await spotifyFetch<SpotifyAlbumDetail>(
        `/albums/${album.spotify_id}`,
        0,
        { maxRetries: 3, maxRetryWaitSec: 90 },
      );
      const tracks = mapSpotifyTracksToDb(detail.tracks.items);

      const { error: updateError } = await supabase
        .from("albums")
        .update({ tracks })
        .eq("id", album.id);

      if (updateError) {
        failed += 1;
        continue;
      }

      success += 1;
      processed.push(`${album.title} (${tracks.length} 曲)`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed += 1;
      if (isSpotifyRateLimitError(message)) {
        rateLimited = true;
        break;
      }
    }

    await sleep(delayMs);
  }

  return { success, failed, rateLimited, processed };
}
