import { describe, it, expect } from "vitest";
import {
  buildPurchaseLinks,
  readAffiliateConfig,
  rakutenAffiliateUrl,
} from "@/lib/affiliate/links";

const album = { title: "光るとき", artistName: "羊文学", spotifyId: "abc123" };
const RAKUTEN_ID = "1a2b3c4d.5e6f7a8b.1a2b3c4e.5e6f7a8c";

describe("readAffiliateConfig", () => {
  it("accepts well-formed IDs", () => {
    expect(
      readAffiliateConfig({
        AMAZON_ASSOCIATE_TAG: " otonofu-22 ",
        RAKUTEN_AFFILIATE_ID: RAKUTEN_ID,
      }),
    ).toEqual({ amazonTag: "otonofu-22", rakutenAffiliateId: RAKUTEN_ID });
  });

  it("drops missing or malformed IDs", () => {
    expect(readAffiliateConfig({})).toEqual({
      amazonTag: undefined,
      rakutenAffiliateId: undefined,
    });
    expect(
      readAffiliateConfig({
        AMAZON_ASSOCIATE_TAG: "bad tag&x=1",
        RAKUTEN_AFFILIATE_ID: "not-an-id",
      }),
    ).toEqual({ amazonTag: undefined, rakutenAffiliateId: undefined });
  });
});

describe("buildPurchaseLinks", () => {
  it("builds plain links when no affiliate IDs are set", () => {
    const links = buildPurchaseLinks(album, {});
    expect(links.map((l) => l.store)).toEqual([
      "spotify",
      "apple_music",
      "amazon",
      "rakuten",
    ]);
    expect(links.every((l) => !l.sponsored)).toBe(true);
    const amazon = new URL(links[2].href);
    expect(amazon.hostname).toBe("www.amazon.co.jp");
    expect(amazon.searchParams.get("k")).toBe("羊文学 光るとき");
    expect(amazon.searchParams.has("tag")).toBe(false);
    expect(links[3].href.startsWith("https://books.rakuten.co.jp/search?")).toBe(true);
  });

  it("adds tracking IDs and marks those links as sponsored", () => {
    const links = buildPurchaseLinks(album, {
      amazonTag: "otonofu-22",
      rakutenAffiliateId: RAKUTEN_ID,
    });
    const amazon = links.find((l) => l.store === "amazon")!;
    const rakuten = links.find((l) => l.store === "rakuten")!;
    expect(new URL(amazon.href).searchParams.get("tag")).toBe("otonofu-22");
    expect(amazon.sponsored).toBe(true);
    expect(rakuten.href.startsWith(`https://hb.afl.rakuten.co.jp/hgc/${RAKUTEN_ID}/`)).toBe(true);
    expect(rakuten.sponsored).toBe(true);
    expect(links.find((l) => l.store === "spotify")!.sponsored).toBe(false);
  });

  it("omits Spotify when the album has no Spotify ID", () => {
    const links = buildPurchaseLinks({ ...album, spotifyId: null }, {});
    expect(links.some((l) => l.store === "spotify")).toBe(false);
  });
});

describe("rakutenAffiliateUrl", () => {
  it("wraps the target URL so it round-trips", () => {
    const target = "https://books.rakuten.co.jp/search?sitem=a%20b&g=002";
    const wrapped = new URL(rakutenAffiliateUrl(target, RAKUTEN_ID));
    expect(wrapped.searchParams.get("pc")).toBe(target);
  });
});
