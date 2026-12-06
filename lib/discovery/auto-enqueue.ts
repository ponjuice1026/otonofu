import { pickExactNameMatch } from "@/lib/discovery/classify";
import { searchSpotify } from "@/lib/spotify/api";
import { isSpotifyConfigured } from "@/lib/spotify/env";
import { enqueueArtists } from "@/lib/spotify/queue";
import { createAdminClient } from "@/lib/supabase/admin";

/** ユーザーの追加依頼は、人気度に関係なく早めに同期する */
const REQUEST_PRIORITY = 95;

/**
 * アーティスト追加依頼を、Spotify に同名のアーティストがいれば同期キューへ自動投入する。
 * 名前が完全一致しない場合は何もしない（管理者の確認に回す）。
 * 失敗しても申請自体は成立させたいので、例外は投げずに false を返す。
 */
export async function tryAutoEnqueueArtistRequest(
  names: string[],
): Promise<{ queued: boolean; spotifyName?: string }> {
  const candidates = names.map((n) => n.trim()).filter(Boolean);
  if (candidates.length === 0 || !isSpotifyConfigured()) return { queued: false };

  try {
    for (const name of candidates) {
      const result = await searchSpotify(name, "artist", 10);
      const match = pickExactNameMatch(candidates, result.artists?.items ?? []);
      if (!match) continue;

      const supabase = createAdminClient();
      const { data: existing } = await supabase
        .from("artists")
        .select("id")
        .eq("spotify_id", match.id)
        .maybeSingle();
      if (existing) return { queued: false, spotifyName: match.name };

      await enqueueArtists(supabase, [
        { name: match.name, spotify_id: match.id, priority: REQUEST_PRIORITY },
      ]);
      return { queued: true, spotifyName: match.name };
    }
  } catch (err) {
    console.error("[auto-enqueue] artist request:", err instanceof Error ? err.message : err);
  }
  return { queued: false };
}
