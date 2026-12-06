/**
 * アルバムの「聴く・買う」リンクを組み立てる。
 *
 * 商品IDを持っていないため、各ストアの検索結果ページへリンクする。
 * アフィリエイトIDは環境変数で渡し、未設定なら通常のリンクになる
 * （その場合は PR 表記も出さない）。
 */

export type AffiliateConfig = {
  /** Amazon アソシエイトのトラッキングID（例: otonofu-22） */
  amazonTag?: string;
  /** 楽天アフィリエイトID（例: 1a2b3c4d.5e6f7a8b.1a2b3c4e.5e6f7a8c） */
  rakutenAffiliateId?: string;
};

export type PurchaseLink = {
  store: "spotify" | "apple_music" | "amazon" | "rakuten";
  label: string;
  href: string;
  /** アフィリエイトIDが付いたリンクか（rel="sponsored" と PR 表記に使う） */
  sponsored: boolean;
};

type AlbumForLinks = {
  title: string;
  artistName: string;
  spotifyId?: string | null;
};

// Amazon のトラッキングIDは英数字とハイフンのみ。
const AMAZON_TAG_RE = /^[A-Za-z0-9-]{1,64}$/;
// 楽天アフィリエイトIDは 16進の4ブロックをドットでつないだ形式。
const RAKUTEN_ID_RE = /^[0-9a-f]{8}(\.[0-9a-f]{8}){3}$/i;

export function readAffiliateConfig(
  env: Record<string, string | undefined> = process.env,
): AffiliateConfig {
  const amazonTag = env.AMAZON_ASSOCIATE_TAG?.trim();
  const rakutenAffiliateId = env.RAKUTEN_AFFILIATE_ID?.trim();
  return {
    amazonTag: amazonTag && AMAZON_TAG_RE.test(amazonTag) ? amazonTag : undefined,
    rakutenAffiliateId:
      rakutenAffiliateId && RAKUTEN_ID_RE.test(rakutenAffiliateId)
        ? rakutenAffiliateId
        : undefined,
  };
}

export function searchQuery(album: AlbumForLinks): string {
  return [album.artistName, album.title]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ");
}

export function amazonSearchUrl(query: string, tag?: string): string {
  const params = new URLSearchParams({ k: query, i: "popular" });
  if (tag) params.set("tag", tag);
  return `https://www.amazon.co.jp/s?${params.toString()}`;
}

export function rakutenBooksSearchUrl(query: string): string {
  // g=002 は楽天ブックスの「CD」ジャンル。
  const params = new URLSearchParams({ sitem: query, g: "002" });
  return `https://books.rakuten.co.jp/search?${params.toString()}`;
}

export function rakutenAffiliateUrl(target: string, affiliateId?: string): string {
  if (!affiliateId) return target;
  const pc = encodeURIComponent(target);
  return `https://hb.afl.rakuten.co.jp/hgc/${affiliateId}/?pc=${pc}&m=${pc}`;
}

export function appleMusicSearchUrl(query: string): string {
  const params = new URLSearchParams({ term: query });
  return `https://music.apple.com/jp/search?${params.toString()}`;
}

export function buildPurchaseLinks(
  album: AlbumForLinks,
  config: AffiliateConfig,
): PurchaseLink[] {
  const query = searchQuery(album);
  const links: PurchaseLink[] = [];

  if (album.spotifyId) {
    links.push({
      store: "spotify",
      label: "Spotify",
      href: `https://open.spotify.com/album/${encodeURIComponent(album.spotifyId)}`,
      sponsored: false,
    });
  }

  if (!query) return links;

  links.push(
    {
      store: "apple_music",
      label: "Apple Music",
      href: appleMusicSearchUrl(query),
      sponsored: false,
    },
    {
      store: "amazon",
      label: "Amazon",
      href: amazonSearchUrl(query, config.amazonTag),
      sponsored: Boolean(config.amazonTag),
    },
    {
      store: "rakuten",
      label: "楽天ブックス",
      href: rakutenAffiliateUrl(rakutenBooksSearchUrl(query), config.rakutenAffiliateId),
      sponsored: Boolean(config.rakutenAffiliateId),
    },
  );

  return links;
}
