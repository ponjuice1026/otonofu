import { RATING_MAX, RATING_MIN, RATING_UNSET } from "@/lib/ratings/color";

/** ライブ批評の4項目（DB の rating_* 列と対応）。 */
export type LiveCriteriaKey = "performance" | "setlist" | "production" | "energy";

export type LiveCriteriaRatings = Record<LiveCriteriaKey, number>;

export const LIVE_RATING_CRITERIA: {
  key: LiveCriteriaKey;
  label: string;
  formField: string;
  dbColumn: string;
}[] = [
  {
    key: "performance",
    label: "演奏・歌",
    formField: "ratingPerformance",
    dbColumn: "rating_performance",
  },
  { key: "setlist", label: "セットリスト", formField: "ratingSetlist", dbColumn: "rating_setlist" },
  {
    key: "production",
    label: "演出・空間",
    formField: "ratingProduction",
    dbColumn: "rating_production",
  },
  { key: "energy", label: "熱量", formField: "ratingEnergy", dbColumn: "rating_energy" },
];

export function emptyLiveCriteria(): LiveCriteriaRatings {
  return {
    performance: RATING_UNSET,
    setlist: RATING_UNSET,
    production: RATING_UNSET,
    energy: RATING_UNSET,
  };
}

function isValid(value: number): boolean {
  return Number.isInteger(value) && value >= RATING_MIN && value <= RATING_MAX;
}

export function isCompleteLiveCriteria(criteria: LiveCriteriaRatings): boolean {
  return LIVE_RATING_CRITERIA.every(({ key }) => isValid(criteria[key]));
}

export function averageLiveCriteria(criteria: LiveCriteriaRatings): number {
  const sum = LIVE_RATING_CRITERIA.reduce((total, { key }) => total + criteria[key], 0);
  return Math.round((sum / LIVE_RATING_CRITERIA.length) * 10) / 10;
}

/** フォームから4項目を読み取る。1つでも不正なら null。 */
export function parseLiveCriteria(formData: FormData): LiveCriteriaRatings | null {
  const criteria = {} as LiveCriteriaRatings;
  for (const { key, formField } of LIVE_RATING_CRITERIA) {
    const raw = formData.get(formField);
    if (raw === null || raw === "") return null;
    const value = Number(raw);
    if (!isValid(value)) return null;
    criteria[key] = value;
  }
  return criteria;
}

/** 日本時間の今日（YYYY-MM-DD）。 */
export function todayInTokyo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** 公演日（YYYY-MM-DD）を過ぎていればレポートを書ける（当日を含む）。 */
export function canReportLive(eventDate: string, now: Date = new Date()): boolean {
  return eventDate <= todayInTokyo(now);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD として実在する日付か。 */
export function isValidEventDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function formatEventDate(value: string): string {
  if (!isValidEventDate(value)) return value;
  const [y, m, d] = value.split("-").map(Number);
  const weekday = ["日", "月", "火", "水", "木", "金", "土"][
    new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  ];
  return `${y}年${m}月${d}日（${weekday}）`;
}
