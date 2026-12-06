import { describe, it, expect } from "vitest";
import {
  averageLiveCriteria,
  canReportLive,
  formatEventDate,
  isCompleteLiveCriteria,
  isHttpUrl,
  isValidEventDate,
  parseLiveCriteria,
  todayInTokyo,
} from "@/lib/lives/criteria";
import { mapLive, summarizeLiveReports, type LiveReport } from "@/lib/data/lives";

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

describe("parseLiveCriteria", () => {
  it("reads all four criteria", () => {
    const criteria = parseLiveCriteria(
      form({ ratingPerformance: "9", ratingSetlist: "8", ratingProduction: "7", ratingEnergy: "10" }),
    );
    expect(criteria).toEqual({ performance: 9, setlist: 8, production: 7, energy: 10 });
    expect(averageLiveCriteria(criteria!)).toBe(8.5);
  });

  it("rejects missing, out-of-range or fractional values", () => {
    expect(parseLiveCriteria(form({ ratingPerformance: "9", ratingSetlist: "8", ratingProduction: "7" }))).toBeNull();
    expect(
      parseLiveCriteria(form({ ratingPerformance: "11", ratingSetlist: "8", ratingProduction: "7", ratingEnergy: "1" })),
    ).toBeNull();
    expect(
      parseLiveCriteria(form({ ratingPerformance: "5.5", ratingSetlist: "8", ratingProduction: "7", ratingEnergy: "1" })),
    ).toBeNull();
  });

  it("treats -1 (unset) as incomplete", () => {
    expect(isCompleteLiveCriteria({ performance: -1, setlist: 5, production: 5, energy: 5 })).toBe(false);
  });
});

describe("dates", () => {
  it("uses the Tokyo calendar day", () => {
    // 2026-12-06 15:30 UTC = 2026-12-07 00:30 JST
    const now = new Date("2026-12-06T15:30:00Z");
    expect(todayInTokyo(now)).toBe("2026-12-07");
    expect(canReportLive("2026-12-07", now)).toBe(true);
    expect(canReportLive("2026-12-08", now)).toBe(false);
  });

  it("validates real calendar dates", () => {
    expect(isValidEventDate("2027-02-28")).toBe(true);
    expect(isValidEventDate("2027-02-30")).toBe(false);
    expect(isValidEventDate("2027/02/01")).toBe(false);
  });

  it("formats with weekday", () => {
    expect(formatEventDate("2026-12-06")).toBe("2026年12月6日（日）");
  });
});

describe("isHttpUrl", () => {
  it("accepts only http(s)", () => {
    expect(isHttpUrl("https://example.com/tour")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
  });
});

describe("summarizeLiveReports", () => {
  const base: Omit<LiveReport, "id" | "criteria" | "rating"> = {
    liveId: "l",
    userId: "u",
    username: "a",
    title: "",
    body: "",
    setlist: "",
    hasSpoiler: false,
    createdAt: "",
    updatedAt: "",
  };

  it("averages overall and per-criterion ratings", () => {
    const summary = summarizeLiveReports([
      { ...base, id: "1", rating: 8.5, criteria: { performance: 9, setlist: 8, production: 7, energy: 10 } },
      { ...base, id: "2", rating: 6, criteria: { performance: 6, setlist: 6, production: 6, energy: 6 } },
    ]);
    expect(summary.count).toBe(2);
    expect(summary.average).toBe(7.3);
    expect(summary.criteria).toEqual({ performance: 7.5, setlist: 7, production: 6.5, energy: 8 });
  });

  it("handles no reports", () => {
    expect(summarizeLiveReports([]).count).toBe(0);
  });
});

describe("mapLive", () => {
  it("flattens the joined artist name", () => {
    const live = mapLive({
      id: "x",
      artist_id: "a1",
      title: "T",
      venue: "V",
      event_date: "2026-12-06",
      official_url: null,
      note: null,
      status: "approved",
      submitted_by: null,
      created_at: "",
      artists: { name: "羊文学" },
    });
    expect(live.artistName).toBe("羊文学");
  });
});
