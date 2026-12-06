import {
  buildPurchaseLinks,
  readAffiliateConfig,
} from "@/lib/affiliate/links";

type Props = {
  title: string;
  artistName: string;
  spotifyId?: string | null;
};

/**
 * アルバム詳細の「聴く・買う」リンク。
 * アフィリエイトIDが設定されたストアのリンクには rel="sponsored" を付け、
 * ステマ規制（景品表示法）対応として PR 表記を出す。
 */
export function PurchaseLinks({ title, artistName, spotifyId }: Props) {
  const config = readAffiliateConfig();
  const links = buildPurchaseLinks({ title, artistName, spotifyId }, config);
  if (links.length === 0) return null;

  const hasSponsored = links.some((l) => l.sponsored);

  return (
    <section className="mt-4" aria-labelledby="purchase-links-heading">
      <h2
        id="purchase-links-heading"
        className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]"
      >
        このアルバムを聴く・買う
        {hasSponsored && (
          <span className="rounded border border-[var(--muted)] px-1.5 py-px text-[10px] font-normal text-[var(--muted)]">
            PR
          </span>
        )}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={link.store}>
            <a
              href={link.href}
              target="_blank"
              rel={link.sponsored ? "sponsored noopener noreferrer" : "noopener noreferrer"}
              className="inline-block rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--foreground)] hover:border-amber-300 hover:text-amber-300"
            >
              {link.label} →
            </a>
          </li>
        ))}
      </ul>
      {hasSponsored && (
        <p className="mt-2 text-xs text-[var(--muted)]">
          ※ 一部のリンクはアフィリエイトリンクです。リンク経由で購入されると、オトノフに紹介料が入ることがあります。
          {config.amazonTag && " Amazonのアソシエイトとして、オトノフは適格販売により収入を得ています。"}
        </p>
      )}
    </section>
  );
}
