import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { LiveCriteriaRatings } from "@/lib/lives/criteria";

export type LiveStatus = "pending" | "approved" | "rejected";

export type Live = {
  id: string;
  artistId: string;
  artistName: string;
  title: string;
  venue: string;
  eventDate: string;
  officialUrl: string | null;
  note: string | null;
  status: LiveStatus;
  submittedBy: string | null;
  createdAt: string;
};

export type LiveReport = {
  id: string;
  liveId: string;
  userId: string;
  username: string;
  title: string;
  body: string;
  setlist: string;
  hasSpoiler: boolean;
  criteria: LiveCriteriaRatings;
  rating: number;
  createdAt: string;
  updatedAt: string;
};

export type LiveRatingSummary = {
  count: number;
  average: number;
  criteria: LiveCriteriaRatings;
};

type DbLive = {
  id: string;
  artist_id: string;
  title: string;
  venue: string;
  event_date: string;
  official_url: string | null;
  note: string | null;
  status: LiveStatus;
  submitted_by: string | null;
  created_at: string;
  artists?: { name: string } | { name: string }[] | null;
};

type DbLiveReport = {
  id: string;
  live_id: string;
  user_id: string;
  username: string;
  title: string;
  body: string;
  setlist: string;
  has_spoiler: boolean;
  rating_performance: number;
  rating_setlist: number;
  rating_production: number;
  rating_energy: number;
  rating: number | string;
  created_at: string;
  updated_at: string;
};

const LIVE_COLUMNS =
  "id, artist_id, title, venue, event_date, official_url, note, status, submitted_by, created_at, artists(name)";

export function mapLive(row: DbLive): Live {
  const artist = Array.isArray(row.artists) ? row.artists[0] : row.artists;
  return {
    id: row.id,
    artistId: row.artist_id,
    artistName: artist?.name ?? "",
    title: row.title,
    venue: row.venue,
    eventDate: row.event_date,
    officialUrl: row.official_url,
    note: row.note,
    status: row.status,
    submittedBy: row.submitted_by,
    createdAt: row.created_at,
  };
}

export function mapLiveReport(row: DbLiveReport): LiveReport {
  return {
    id: row.id,
    liveId: row.live_id,
    userId: row.user_id,
    username: row.username,
    title: row.title,
    body: row.body,
    setlist: row.setlist,
    hasSpoiler: row.has_spoiler,
    criteria: {
      performance: row.rating_performance,
      setlist: row.rating_setlist,
      production: row.rating_production,
      energy: row.rating_energy,
    },
    rating: Number(row.rating),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function summarizeLiveReports(reports: LiveReport[]): LiveRatingSummary {
  const count = reports.length;
  if (count === 0) {
    return {
      count: 0,
      average: 0,
      criteria: { performance: 0, setlist: 0, production: 0, energy: 0 },
    };
  }
  const avg = (pick: (r: LiveReport) => number) =>
    round1(reports.reduce((sum, r) => sum + pick(r), 0) / count);
  return {
    count,
    average: avg((r) => r.rating),
    criteria: {
      performance: avg((r) => r.criteria.performance),
      setlist: avg((r) => r.criteria.setlist),
      production: avg((r) => r.criteria.production),
      energy: avg((r) => r.criteria.energy),
    },
  };
}

export async function getLiveById(id: string): Promise<Live | null> {
  if (!isSupabaseConfigured()) return null;
  // uuid 以外は DB エラーになるので先に弾く
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("lives")
      .select(LIVE_COLUMNS)
      .eq("id", id)
      .maybeSingle();
    if (error || !data) {
      if (error) console.error("[Supabase] getLiveById:", error.message);
      return null;
    }
    return mapLive(data as unknown as DbLive);
  } catch (err) {
    console.error("[Supabase] getLiveById:", err);
    return null;
  }
}

/** 承認済みの公演（新しい順）。 */
export async function getLivesByArtistId(artistId: string): Promise<Live[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("lives")
      .select(LIVE_COLUMNS)
      .eq("artist_id", artistId)
      .eq("status", "approved")
      .order("event_date", { ascending: false })
      .limit(100);
    if (error || !data) {
      if (error) console.error("[Supabase] getLivesByArtistId:", error.message);
      return [];
    }
    return (data as unknown as DbLive[]).map(mapLive);
  } catch (err) {
    console.error("[Supabase] getLivesByArtistId:", err);
    return [];
  }
}

export async function getLiveReports(liveId: string): Promise<LiveReport[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("live_reports")
      .select("*")
      .eq("live_id", liveId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error || !data) {
      if (error) console.error("[Supabase] getLiveReports:", error.message);
      return [];
    }
    return (data as DbLiveReport[]).map(mapLiveReport);
  } catch (err) {
    console.error("[Supabase] getLiveReports:", err);
    return [];
  }
}

/** 管理画面の承認待ち（service role）。 */
export async function getPendingLives(limit = 50): Promise<Live[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("lives")
      .select(LIVE_COLUMNS)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(limit);
    if (error || !data) {
      if (error) console.error("[Supabase] getPendingLives:", error.message);
      return [];
    }
    return (data as unknown as DbLive[]).map(mapLive);
  } catch (err) {
    console.error("[Supabase] getPendingLives:", err);
    return [];
  }
}
