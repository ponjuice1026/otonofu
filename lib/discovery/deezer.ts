/**
 * Deezer API クライアント（アーティスト発見用・認証不要）
 * https://developers.deezer.com/api
 *
 * Spotify の Development Mode では 2026 年以降フォロワー数・人気度が取れず、
 * 関連アーティストもたどれない。Last.fm は 2026-12 から API に有料プランが必要。
 * そのため「関連」と「有名さ（ファン数）」は Deezer で判断する。
 * レート制限は 50 リクエスト / 5 秒。
 */

const API_ROOT = "https://api.deezer.com";
const MIN_INTERVAL_MS = 120;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRIES = 4;

let lastRequestAt = 0;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DeezerError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "DeezerError";
  }
}

async function deezerGet<T>(path: string): Promise<T> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const wait = MIN_INTERVAL_MS - (Date.now() - lastRequestAt);
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();

    let res: Response;
    try {
      res = await fetch(`${API_ROOT}${path}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt === MAX_RETRIES) throw err;
      await sleep(1000 * (attempt + 1));
      continue;
    }

    if (res.status === 429 || res.status >= 500) {
      if (attempt === MAX_RETRIES) throw new DeezerError(`Deezer HTTP ${res.status}`);
      await sleep(2000 * (attempt + 1));
      continue;
    }

    const json = (await res.json()) as T & { error?: { code?: number; message?: string } };
    if (json.error) {
      // 4 = Quota limit exceeded（5 秒あたりの上限）
      if (json.error.code === 4 && attempt < MAX_RETRIES) {
        await sleep(5500);
        continue;
      }
      throw new DeezerError(`Deezer error ${json.error.code}: ${json.error.message ?? ""}`, json.error.code);
    }
    return json;
  }
  throw new DeezerError("Deezer リトライ上限");
}

export type DeezerArtist = {
  id: number;
  name: string;
  /** /chart の結果には含まれない */
  nb_fan?: number;
};

type ListResponse<T> = { data?: T[] };

function isNotFound(err: unknown): boolean {
  // 800 = no data
  return err instanceof DeezerError && err.code === 800;
}

export async function searchDeezerArtists(name: string, limit = 5): Promise<DeezerArtist[]> {
  const json = await deezerGet<ListResponse<DeezerArtist>>(
    `/search/artist?limit=${limit}&q=${encodeURIComponent(name)}`,
  );
  return json.data ?? [];
}

export async function getDeezerArtist(id: number): Promise<DeezerArtist | null> {
  try {
    return await deezerGet<DeezerArtist>(`/artist/${id}`);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** 関連アーティスト（nb_fan 付き。Deezer は最大 20 件程度返す） */
export async function getDeezerRelated(id: number, limit = 25): Promise<DeezerArtist[]> {
  try {
    const json = await deezerGet<ListResponse<DeezerArtist>>(`/artist/${id}/related?limit=${limit}`);
    return json.data ?? [];
  } catch (err) {
    if (isNotFound(err)) return [];
    throw err;
  }
}

/** 総合チャートのアーティスト（nb_fan なし） */
export async function getDeezerChartArtists(limit = 100): Promise<DeezerArtist[]> {
  const json = await deezerGet<ListResponse<DeezerArtist>>(`/chart/0/artists?limit=${limit}`);
  return json.data ?? [];
}

export type DeezerTrackIsrc = { isrc: string; title: string };

/** 代表曲（人気順）の ISRC。/top には ISRC が無いので /track を個別に引く */
export async function getDeezerTopIsrcs(artistId: number, count = 2): Promise<DeezerTrackIsrc[]> {
  try {
    const top = await deezerGet<ListResponse<{ id: number; artist?: { id: number } }>>(
      `/artist/${artistId}/top?limit=${count + 2}`,
    );
    // feat. 曲などで別アーティスト名義の曲を除く
    const own = (top.data ?? []).filter((t) => !t.artist || t.artist.id === artistId).slice(0, count);
    const out: DeezerTrackIsrc[] = [];
    for (const t of own) {
      const detail = await deezerGet<{ isrc?: string; title?: string }>(`/track/${t.id}`);
      if (detail.isrc) out.push({ isrc: detail.isrc, title: detail.title ?? "" });
    }
    return out;
  } catch (err) {
    if (isNotFound(err)) return [];
    throw err;
  }
}
