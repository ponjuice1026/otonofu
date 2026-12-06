/**
 * Deezer を使ったアーティスト自動発見 → Spotify ID 解決 → 同期キュー投入
 *
 * 候補の集め方:
 *   1. related      … DB の既存アーティストを種に Deezer の「関連アーティスト」をたどる
 *                      （有名インディーズの取りこぼし対策の本命）
 *   2. western_seed … 洋楽の定番アーティスト（WESTERN_SEED_ARTISTS）とその関連
 *   3. chart        … Deezer 総合チャート（既定オフ。地域依存でラテン/ポップに偏るため）
 *
 * 1 回の投入数のうち洋楽は westernShare（既定 25%）まで。残りは邦楽に使う。
 *
 * 判定（lib/discovery/classify.ts）:
 *   邦楽（日本語名 or 代表曲 ISRC が JP）はファン 200 人以上、非邦楽は 100 万人以上（＝有名どころだけ）
 *
 * Spotify ID の解決:
 *   名前の完全一致 → だめなら代表曲の ISRC で Spotify の曲を引き、その主アーティストを採用
 *   （Deezer は日本のアーティスト名をローマ字で返すので、ISRC で突き合わせる）
 */
import { searchSpotify } from "@/lib/spotify/api";
import { isSpotifyRateLimitError, spotifyFetch } from "@/lib/spotify/client";
import { enqueueArtists } from "@/lib/spotify/queue";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  artistKey,
  computePriority,
  DEFAULT_THRESHOLDS,
  hasJapaneseChars,
  isJapaneseByIsrc,
  isJunkArtistName,
  judgeCandidate,
  pickExactNameMatch,
  rotatingSlice,
  WESTERN_SEED_ARTISTS,
  type DiscoverySource,
  type DiscoveryThresholds,
} from "@/lib/discovery/classify";
import {
  getDeezerArtist,
  getDeezerChartArtists,
  getDeezerRelated,
  getDeezerTopIsrcs,
  searchDeezerArtists,
  type DeezerArtist,
} from "@/lib/discovery/deezer";

type AdminClient = ReturnType<typeof createAdminClient>;

export type DiscoveryOptions = {
  /** キューに入れる最大件数 */
  budget?: number;
  /** 「関連」の種にする既存アーティスト数 */
  relatedSeeds?: number;
  /** 洋楽の定番から使う種の数 */
  westernSeeds?: number;
  /** ファン数・ISRC を取りに行く最大候補数 */
  infoBudget?: number;
  includeWestern?: boolean;
  includeChart?: boolean;
  /** 1 回の budget のうち洋楽に使ってよい割合（0〜1） */
  westernShare?: number;
  thresholds?: DiscoveryThresholds;
  dryRun?: boolean;
  /** 指定するとこの名前を種にする（DB からの回転選択の代わり） */
  seedNames?: string[];
  /** 種の回転位置（既定は日付） */
  rotationSeed?: number;
  /** この時刻（ms）を過ぎたら新しい API 呼び出しをやめて結果を返す（Cron 用） */
  deadline?: number;
  log?: (message: string) => void;
};

export type DiscoveredArtist = {
  name: string;
  spotifyId: string;
  deezerName: string;
  priority: number;
  japanese: boolean;
  fans: number;
  sources: DiscoverySource[];
  resolvedBy: "name" | "isrc";
};

export type DiscoveryResult = {
  seedsUsed: number;
  candidates: number;
  checked: number;
  accepted: number;
  rejected: Record<string, number>;
  unresolved: string[];
  alreadyKnown: number;
  enqueued: DiscoveredArtist[];
  queue: { added: number; updated: number; skipped: number } | null;
  stoppedEarly: boolean;
  spotifyRateLimited: boolean;
};

type Candidate = {
  id: number;
  name: string;
  fans?: number;
  isrcs?: string[];
  japanese?: boolean;
  sources: Set<DiscoverySource>;
  relatedHits: number;
};

/** Supabase の 1 リクエスト 1000 行制限を超えて全件取る */
async function fetchAllRows<T>(supabase: AdminClient, table: string, columns: string): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(`${table} の取得に失敗: ${error.message}`);
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function findDeezerArtist(names: string[]): Promise<DeezerArtist | null> {
  for (const name of names) {
    const hit = pickExactNameMatch(names, await searchDeezerArtists(name, 5));
    if (hit) return hit;
  }
  return null;
}

type SpotifyTrackSearch = {
  tracks?: { items?: { artists?: { id: string; name: string }[] }[] };
};

export async function runArtistDiscovery(
  supabase: AdminClient,
  options: DiscoveryOptions = {},
): Promise<DiscoveryResult> {
  const budget = options.budget ?? 100;
  const relatedSeeds = options.relatedSeeds ?? 40;
  const westernSeeds = options.westernSeeds ?? 10;
  const infoBudget = options.infoBudget ?? Math.max(budget * 4, 120);
  const includeWestern = options.includeWestern ?? true;
  const includeChart = options.includeChart ?? false;
  const westernBudget = Math.floor(budget * Math.min(1, Math.max(0, options.westernShare ?? 0.25)));
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
  const log = options.log ?? (() => {});
  const rotationSeed = options.rotationSeed ?? Math.floor(Date.now() / 86_400_000);

  let stoppedEarly = false;
  const timeUp = () => {
    if (options.deadline && Date.now() > options.deadline) {
      stoppedEarly = true;
      return true;
    }
    return false;
  };

  // ── 既知（DB・キュー）────────────────────────────────
  const artists = await fetchAllRows<{ name: string; name_en: string | null; spotify_id: string | null }>(
    supabase,
    "artists",
    "id, name, name_en, spotify_id",
  );
  const queueRows = await fetchAllRows<{ name: string; spotify_id: string | null }>(
    supabase,
    "artist_sync_queue",
    "id, name, spotify_id",
  );
  const knownKeys = new Set<string>();
  const knownSpotifyIds = new Set<string>();
  for (const a of artists) {
    knownKeys.add(artistKey(a.name));
    if (a.name_en) knownKeys.add(artistKey(a.name_en));
    if (a.spotify_id) knownSpotifyIds.add(a.spotify_id);
  }
  for (const q of queueRows) {
    knownKeys.add(artistKey(q.name));
    if (q.spotify_id) knownSpotifyIds.add(q.spotify_id);
  }
  log(`既知: DB ${artists.length} 組 / キュー ${queueRows.length} 組`);

  // ── 候補を集める ─────────────────────────────────────
  const candidates = new Map<number, Candidate>();
  const addCandidate = (a: DeezerArtist, source: DiscoverySource) => {
    if (isJunkArtistName(a.name)) return;
    const key = artistKey(a.name);
    if (!key || knownKeys.has(key)) return;
    let c = candidates.get(a.id);
    if (!c) {
      c = { id: a.id, name: a.name, sources: new Set(), relatedHits: 0 };
      candidates.set(a.id, c);
    }
    c.sources.add(source);
    if (a.nb_fan !== undefined) c.fans = a.nb_fan;
    if (source === "related") c.relatedHits += 1;
  };

  // 1. DB の既存アーティストの関連
  const seeds: string[][] =
    options.seedNames && options.seedNames.length > 0
      ? options.seedNames.map((n) => [n])
      : rotatingSlice(
          artists.map((a) => [a.name_en, a.name].filter((n): n is string => Boolean(n))),
          relatedSeeds,
          rotationSeed * relatedSeeds,
        );
  let seedsUsed = 0;
  for (const names of seeds) {
    if (timeUp()) break;
    const seed = await findDeezerArtist(names);
    if (!seed) continue;
    seedsUsed += 1;
    for (const a of await getDeezerRelated(seed.id)) addCandidate(a, "related");
  }
  log(`関連: 種 ${seedsUsed} 組 → 候補 ${candidates.size} 組`);

  // 2. 洋楽の定番とその関連（有名どころだけ）
  if (includeWestern) {
    for (const name of rotatingSlice(WESTERN_SEED_ARTISTS, westernSeeds, rotationSeed * westernSeeds)) {
      if (timeUp()) break;
      const seed = await findDeezerArtist([name]);
      if (!seed) continue;
      addCandidate(seed, "western_seed");
      for (const a of await getDeezerRelated(seed.id)) {
        if ((a.nb_fan ?? 0) >= thresholds.westernMinFans) addCandidate(a, "western_seed");
      }
    }
  }

  // 3. 総合チャート
  if (includeChart && !timeUp()) {
    for (const a of await getDeezerChartArtists(100)) addCandidate(a, "chart");
  }
  log(`候補合計: ${candidates.size} 組`);

  // ── ファン数・ISRC を補う（有望な順に infoBudget 件まで）────────
  const provisional = (c: Candidate) =>
    c.relatedHits * 2 + (hasJapaneseChars(c.name) ? 1 : 0) + Math.log10((c.fans ?? 1) + 1) / 3;
  const ordered = Array.from(candidates.values()).sort((a, b) => provisional(b) - provisional(a));

  let checked = 0;
  for (const c of ordered) {
    if (checked >= infoBudget || timeUp()) break;
    if (c.fans === undefined) {
      const detail = await getDeezerArtist(c.id);
      c.fans = detail?.nb_fan ?? 0;
    }
    // どちらの閾値にも届かないものは ISRC を取るまでもなく不採用
    if (c.fans < thresholds.jpMinFans) continue;
    c.isrcs = (await getDeezerTopIsrcs(c.id, 2)).map((t) => t.isrc);
    c.japanese = hasJapaneseChars(c.name) || isJapaneseByIsrc(c.isrcs);
    checked += 1;
  }

  // ── 判定・優先度付け ──────────────────────────────────
  const rejected: Record<string, number> = {};
  const accepted: { c: Candidate; japanese: boolean; priority: number }[] = [];
  for (const c of candidates.values()) {
    if (c.fans === undefined || (c.japanese === undefined && c.fans >= thresholds.jpMinFans)) {
      rejected.unchecked = (rejected.unchecked ?? 0) + 1;
      continue;
    }
    const japanese = c.japanese ?? false;
    const verdict = judgeCandidate({ name: c.name, fans: c.fans, japanese }, thresholds);
    if (!verdict.accept) {
      rejected[verdict.reason] = (rejected[verdict.reason] ?? 0) + 1;
      continue;
    }
    if (!japanese && !includeWestern) {
      rejected.western_disabled = (rejected.western_disabled ?? 0) + 1;
      continue;
    }
    accepted.push({
      c,
      japanese,
      priority: computePriority({ fans: c.fans, japanese, relatedHits: c.relatedHits }),
    });
  }
  accepted.sort((a, b) => b.priority - a.priority);
  log(`判定: 採用 ${accepted.length} 組 / 不採用 ${JSON.stringify(rejected)}`);

  // ── Spotify ID を解決 ─────────────────────────────────
  const enqueued: DiscoveredArtist[] = [];
  const unresolved: string[] = [];
  let alreadyKnown = 0;
  let spotifyRateLimited = false;
  const maxResolveAttempts = budget * 4;
  let resolveAttempts = 0;

  let westernCount = 0;
  for (const { c, japanese, priority } of accepted) {
    if (enqueued.length >= budget || resolveAttempts >= maxResolveAttempts || timeUp()) break;
    if (!japanese && westernCount >= westernBudget) continue;
    resolveAttempts += 1;
    try {
      let match: { id: string; name: string } | null = null;
      let resolvedBy: DiscoveredArtist["resolvedBy"] = "name";

      const byName = await searchSpotify(c.name, "artist", 10);
      match = pickExactNameMatch([c.name], byName.artists?.items ?? []);

      if (!match && c.isrcs && c.isrcs.length > 0) {
        const byIsrc = await spotifyFetch<SpotifyTrackSearch>(
          `/search?q=${encodeURIComponent(`isrc:${c.isrcs[0]}`)}&type=track&limit=1&market=JP`,
        );
        const artist = byIsrc.tracks?.items?.[0]?.artists?.[0];
        if (artist) {
          match = { id: artist.id, name: artist.name };
          resolvedBy = "isrc";
        }
      }

      if (!match) {
        unresolved.push(c.name);
        continue;
      }
      if (knownSpotifyIds.has(match.id) || knownKeys.has(artistKey(match.name))) {
        alreadyKnown += 1;
        continue;
      }
      knownSpotifyIds.add(match.id);
      if (!japanese) westernCount += 1;
      enqueued.push({
        name: match.name,
        spotifyId: match.id,
        deezerName: c.name,
        priority,
        japanese,
        fans: c.fans ?? 0,
        sources: Array.from(c.sources),
        resolvedBy,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isSpotifyRateLimitError(message)) {
        spotifyRateLimited = true;
        log("Spotify のレート制限に達したため解決を中断");
        break;
      }
      throw err;
    }
  }

  let queue: DiscoveryResult["queue"] = null;
  if (!options.dryRun && enqueued.length > 0) {
    queue = await enqueueArtists(
      supabase,
      enqueued.map((a) => ({ name: a.name, spotify_id: a.spotifyId, priority: a.priority })),
    );
  }

  return {
    seedsUsed,
    candidates: candidates.size,
    checked,
    accepted: accepted.length,
    rejected,
    unresolved,
    alreadyKnown,
    enqueued,
    queue,
    stoppedEarly,
    spotifyRateLimited,
  };
}
