/**
 * アーティスト自動発見の判定ロジック（純粋関数のみ。テスト対象）
 *
 * 方針:
 * - 邦楽は Deezer のファン数が jpMinFans 以上なら候補にする（インディーズも拾う）
 * - 洋楽などの非邦楽は「有名どころだけ」= westernMinFans 以上に限定する
 * - 邦楽かどうかは「名前に日本語がある」か「代表曲の ISRC の国コードが JP」で判定
 *   （Deezer は日本のアーティスト名をローマ字で返すことが多いため ISRC が頼り）
 * - 優先度はファン数の対数 + 邦楽ボーナス + 「DB の既存アーティストと関連」ボーナス
 */
import { normalizeText } from "@/lib/spotify/match";

const JAPANESE_CHAR_RE = /[぀-ゟ゠-ヿ一-鿿ｦ-ﾟ]/;

export type DiscoverySource = "related" | "western_seed" | "chart";

export type DiscoveryThresholds = {
  /** 邦楽の最低ファン数（Deezer nb_fan）。Deezer は日本では小さいので低めにする */
  jpMinFans: number;
  /** 非邦楽の最低ファン数。「有名どころだけ」に絞るための高い閾値 */
  westernMinFans: number;
};

// 参考（2026-12 時点の Deezer nb_fan）: Trooper Salute 545 / betcover!! 1,190 / 羊文学 3,766
//   （関連には Lovely Summer chan 180 / kurayamisaka 274 のような層もいる）
//   Oasis 4.7M / Radiohead 4.1M / Blur 1.5M / The Smiths 1.5M / My Bloody Valentine 98K
export const DEFAULT_THRESHOLDS: DiscoveryThresholds = {
  jpMinFans: 200,
  westernMinFans: 1_000_000,
};

export function hasJapaneseChars(text: string): boolean {
  return JAPANESE_CHAR_RE.test(text);
}

/** ISRC 先頭 2 文字は登録者の国コード */
export function isrcCountry(isrc: string | null | undefined): string | null {
  if (!isrc || isrc.length < 2) return null;
  return isrc.slice(0, 2).toUpperCase();
}

/** 代表曲の過半数が日本登録なら邦楽 */
export function isJapaneseByIsrc(isrcs: readonly (string | null | undefined)[]): boolean {
  const countries = isrcs.map(isrcCountry).filter((c): c is string => c !== null);
  if (countries.length === 0) return false;
  const jp = countries.filter((c) => c === "JP").length;
  return jp * 2 > countries.length;
}

/** コラボ表記・不明アーティストなど、アーティスト単体として扱えない名前 */
export function isJunkArtistName(name: string): boolean {
  const n = name.trim();
  if (!n || n.length > 80) return true;
  if (/^\[.*\]$/.test(n)) return true;
  if (/^(various artists|va|v\.a\.|unknown|unknown artist)$/i.test(n)) return true;
  if (/\b(feat\.?|ft\.|featuring)\s/i.test(n)) return true;
  if (/\s(x|×)\s/i.test(n)) return true;
  return false;
}

/** 重複判定キー（表記揺れを吸収） */
export function artistKey(name: string): string {
  return normalizeText(name);
}

export type CandidateVerdict =
  | { accept: true }
  | { accept: false; reason: "junk" | "below_jp_min" | "below_western_min" };

export function judgeCandidate(
  input: { name: string; fans: number; japanese: boolean },
  thresholds: DiscoveryThresholds = DEFAULT_THRESHOLDS,
): CandidateVerdict {
  if (isJunkArtistName(input.name)) return { accept: false, reason: "junk" };
  if (input.japanese) {
    return input.fans >= thresholds.jpMinFans
      ? { accept: true }
      : { accept: false, reason: "below_jp_min" };
  }
  return input.fans >= thresholds.westernMinFans
    ? { accept: true }
    : { accept: false, reason: "below_western_min" };
}

/**
 * キュー優先度（0〜100）。キューは priority 降順で同期される。
 * Deezer は日本での利用者が少なく邦楽のファン数が桁違いに小さいので、邦楽ボーナスを大きくとる。
 * 例: betcover!!（1,190 人・既存 2 組と関連）→ 31 + 40 + 10 = 81
 *     Oasis（470 万人）→ 67
 */
export function computePriority(input: {
  fans: number;
  japanese: boolean;
  /** 既存 DB アーティストの「関連」に何回登場したか */
  relatedHits: number;
}): number {
  const base = input.fans > 0 ? Math.round(10 * Math.log10(input.fans)) : 0;
  const jpBonus = input.japanese ? 40 : 0;
  const relatedBonus = Math.min(15, input.relatedHits * 5);
  return Math.max(0, Math.min(100, base + jpBonus + relatedBonus));
}

/**
 * 検索結果から、名前が表記揺れ込みで完全一致するものだけを選ぶ。
 * 一致しなければ null（別人を同期してしまうのを防ぐため、先頭結果へのフォールバックはしない）
 */
export function pickExactNameMatch<T extends { name: string }>(
  names: readonly string[],
  items: readonly T[],
): T | null {
  const keys = new Set(names.map(artistKey).filter(Boolean));
  if (keys.size === 0) return null;
  return items.find((item) => keys.has(artistKey(item.name))) ?? null;
}

/** 開始位置を回して count 件取り出す（毎回違う既存アーティストを種にする） */
export function rotatingSlice<T>(items: readonly T[], count: number, seed: number): T[] {
  if (items.length === 0 || count <= 0) return [];
  if (count >= items.length) return [...items];
  const start = ((seed % items.length) + items.length) % items.length;
  const out: T[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(items[(start + i) % items.length]);
  }
  return out;
}

/** 洋楽の「有名どころ」を広げる起点。ここから Deezer の関連をたどり、閾値で絞る */
export const WESTERN_SEED_ARTISTS = [
  "The Beatles",
  "Oasis",
  "Radiohead",
  "Blur",
  "Nirvana",
  "The Smiths",
  "Arctic Monkeys",
  "The Strokes",
  "Coldplay",
  "Queen",
  "Led Zeppelin",
  "Pink Floyd",
  "The Rolling Stones",
  "David Bowie",
  "Red Hot Chili Peppers",
  "Green Day",
  "Foo Fighters",
  "The Cure",
  "Joy Division",
  "Sonic Youth",
  "Pixies",
  "The Velvet Underground",
  "Talking Heads",
  "R.E.M.",
  "U2",
  "Daft Punk",
  "Björk",
  "Portishead",
  "Massive Attack",
  "The Stone Roses",
  "Weezer",
  "The Killers",
  "Muse",
  "Bob Dylan",
  "Fleetwood Mac",
  "The Beach Boys",
  "Linkin Park",
  "Metallica",
  "Tame Impala",
  "Frank Ocean",
];
