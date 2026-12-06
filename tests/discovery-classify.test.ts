import { describe, it, expect } from "vitest";
import {
  computePriority,
  isJapaneseByIsrc,
  isJunkArtistName,
  isrcCountry,
  judgeCandidate,
  pickExactNameMatch,
  rotatingSlice,
} from "@/lib/discovery/classify";

describe("ISRC による邦楽判定", () => {
  it("国コードを取り出す", () => {
    expect(isrcCountry("JPB602001633")).toBe("JP");
    expect(isrcCountry("")).toBeNull();
  });
  it("代表曲の過半数が JP なら邦楽", () => {
    // 実データ: betcover!! / Trooper Salute / Oasis
    expect(isJapaneseByIsrc(["JPB602001633", "JPB602001557"])).toBe(true);
    expect(isJapaneseByIsrc(["JPZ922508152", "JP92A2423162"])).toBe(true);
    expect(isJapaneseByIsrc(["GBAAW9500190", "GBQCP1400130"])).toBe(false);
  });
  it("ISRC が無ければ邦楽と判定しない", () => {
    expect(isJapaneseByIsrc([])).toBe(false);
    expect(isJapaneseByIsrc([null, undefined])).toBe(false);
  });
});

describe("isJunkArtistName", () => {
  it("コラボ表記や不明アーティストを除外", () => {
    expect(isJunkArtistName("A feat. B")).toBe(true);
    expect(isJunkArtistName("A x B")).toBe(true);
    expect(isJunkArtistName("[unknown]")).toBe(true);
    expect(isJunkArtistName("Various Artists")).toBe(true);
  });
  it("普通のバンド名は通す", () => {
    expect(isJunkArtistName("Simon & Garfunkel")).toBe(false);
    expect(isJunkArtistName("betcover!!")).toBe(false);
    expect(isJunkArtistName("The xx")).toBe(false);
  });
});

describe("judgeCandidate", () => {
  it("邦楽インディーはファン数百人規模でも採用", () => {
    expect(judgeCandidate({ name: "betcover!!", fans: 1_190, japanese: true })).toEqual({ accept: true });
  });
  it("邦楽でもファンが少なすぎれば不採用", () => {
    expect(judgeCandidate({ name: "無名バンド", fans: 50, japanese: true })).toEqual({
      accept: false,
      reason: "below_jp_min",
    });
  });
  it("洋楽は有名どころだけ採用", () => {
    expect(judgeCandidate({ name: "Oasis", fans: 4_731_019, japanese: false })).toEqual({ accept: true });
    expect(judgeCandidate({ name: "my bloody valentine", fans: 98_355, japanese: false })).toEqual({
      accept: false,
      reason: "below_western_min",
    });
  });
});

describe("computePriority", () => {
  it("既存と関連する邦楽インディーは洋楽の大物より優先", () => {
    const indie = computePriority({ fans: 1_190, japanese: true, relatedHits: 2 });
    const oasis = computePriority({ fans: 4_731_019, japanese: false, relatedHits: 0 });
    expect(indie).toBeGreaterThan(oasis);
  });
  it("0〜100 に収まる", () => {
    expect(computePriority({ fans: 0, japanese: false, relatedHits: 0 })).toBe(0);
    expect(computePriority({ fans: 1e12, japanese: true, relatedHits: 10 })).toBe(100);
  });
});

describe("pickExactNameMatch", () => {
  const items = [
    { id: "1", name: "Oasis Tribute Band" },
    { id: "2", name: "Oasis" },
  ];
  it("表記揺れ込みで完全一致したものを選ぶ", () => {
    expect(pickExactNameMatch(["oasis"], items)?.id).toBe("2");
    expect(pickExactNameMatch(["ＢＥＴＣＯＶＥＲ！！"], [{ id: "b", name: "betcover!!" }])?.id).toBe("b");
  });
  it("一致しなければ先頭にフォールバックせず null", () => {
    expect(pickExactNameMatch(["Blur"], items)).toBeNull();
  });
});

describe("rotatingSlice", () => {
  it("開始位置を回して件数ぶん取り出す", () => {
    expect(rotatingSlice([1, 2, 3, 4, 5], 3, 4)).toEqual([5, 1, 2]);
    expect(rotatingSlice([1, 2], 5, 0)).toEqual([1, 2]);
  });
});
