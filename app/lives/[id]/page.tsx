import Link from "next/link";
import { notFound } from "next/navigation";
import { LiveReportCard } from "@/components/live/LiveReportCard";
import { LiveReportForm } from "@/components/live/LiveReportForm";
import { StarRating } from "@/components/ui/StarRating";
import { getUser } from "@/lib/auth/session";
import { getLiveById, getLiveReports, summarizeLiveReports } from "@/lib/data/lives";
import { LIVE_RATING_CRITERIA, canReportLive, formatEventDate } from "@/lib/lives/criteria";
import { formatRating } from "@/lib/ratings";
import { pageTitle, siteUrl } from "@/lib/site";

type PageProps = {
  params: Promise<{ id: string }>;
};

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  const live = await getLiveById(id);
  if (!live || live.status !== "approved") return { title: pageTitle("ライブ") };

  const title = pageTitle(`${live.title}（${live.artistName}）のライブレポート・感想`);
  const description = `${live.artistName}「${live.title}」${formatEventDate(live.eventDate)}・${live.venue} のライブレポートと評価。オトノフで感想を共有しよう。`;
  return {
    title,
    description,
    openGraph: { title, description, url: siteUrl(`/lives/${live.id}`) },
    alternates: { canonical: siteUrl(`/lives/${live.id}`) },
  };
}

export default async function LivePage({ params }: PageProps) {
  const { id } = await params;
  const live = await getLiveById(id);
  if (!live) notFound();

  const user = await getUser();
  const isPending = live.status !== "approved";

  // 承認前は投稿者本人と管理者にだけ見える（RLS）。プレビューとして表示する。
  if (isPending) {
    return (
      <div className="page-shell max-w-3xl">
        <p className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          {live.status === "pending"
            ? "このライブ情報は運営の確認待ちです。公開されるまで他の人には表示されません。"
            : "このライブ情報は公開されませんでした。"}
        </p>
        <h1 className="text-2xl font-bold text-[var(--foreground)]">{live.title}</h1>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {live.artistName} · {formatEventDate(live.eventDate)} · {live.venue}
        </p>
      </div>
    );
  }

  const reports = await getLiveReports(live.id);
  const summary = summarizeLiveReports(reports);
  const userReport = user ? reports.find((r) => r.userId === user.id) ?? null : null;
  const reportable = canReportLive(live.eventDate);

  const eventJsonLd = {
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: live.title,
    startDate: live.eventDate,
    url: siteUrl(`/lives/${live.id}`),
    location: { "@type": "Place", name: live.venue },
    performer: {
      "@type": "MusicGroup",
      name: live.artistName,
      url: siteUrl(`/artists/${live.artistId}`),
    },
    ...(summary.count > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: summary.average.toFixed(1),
            bestRating: 10,
            worstRating: 0,
            ratingCount: summary.count,
          },
        }
      : {}),
  };

  return (
    <div className="page-shell">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(eventJsonLd) }}
      />
      <Link href={`/artists/${live.artistId}`} className="link-accent mb-6 inline-block text-sm hover:underline">
        ← {live.artistName}
      </Link>

      <header className="mb-8 border-b border-[var(--border)] pb-6">
        <p className="text-sm text-[var(--muted)]">ライブ</p>
        <h1 className="mt-1 text-3xl font-bold text-[var(--foreground)]">{live.title}</h1>
        <p className="mt-2 text-lg">
          <Link href={`/artists/${live.artistId}`} className="text-[var(--muted-foreground)] hover:underline">
            {live.artistName}
          </Link>
        </p>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          {formatEventDate(live.eventDate)} · {live.venue}
        </p>
        {live.note && (
          <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--muted)]">{live.note}</p>
        )}
        {live.officialUrl && (
          <a
            href={live.officialUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="link-accent mt-3 inline-block text-sm hover:underline"
          >
            公式ページ・チケット →
          </a>
        )}

        {summary.count > 0 && (
          <div className="mt-4 flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <StarRating value={summary.average} showBar size="lg" />
              <span className="text-sm text-[var(--muted)]">
                平均 · {summary.count.toLocaleString("ja-JP")} 件のレポート
              </span>
            </div>
            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--muted)]">
              {LIVE_RATING_CRITERIA.map(({ key, label }) => (
                <div key={key}>
                  <dt className="inline">{label} </dt>
                  <dd className="inline text-[var(--foreground)]">
                    {formatRating(summary.criteria[key])}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <section className="lg:col-span-2">
          <h2 className="mb-4 text-lg font-semibold text-[var(--foreground)]">
            ライブレポート
            {summary.count > 0 && (
              <span className="ml-2 text-sm font-normal text-[var(--muted)]">
                （全{summary.count.toLocaleString("ja-JP")}件）
              </span>
            )}
          </h2>
          {reports.length > 0 ? (
            <div className="flex flex-col gap-4">
              {reports.map((report) => (
                <LiveReportCard key={report.id} report={report} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-[var(--muted)]">
              {reportable
                ? "まだレポートはありません。最初のレポートを書いてみましょう。"
                : "公演日を過ぎるとレポートを書けるようになります。"}
            </p>
          )}
        </section>

        <aside className="lg:col-span-1">
          {reportable ? (
            <LiveReportForm liveId={live.id} isLoggedIn={Boolean(user)} existingReport={userReport} />
          ) : (
            <div className="rounded-lg border border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
              このライブは {formatEventDate(live.eventDate)} 開催予定です。終演後にレポートと評価を書けます。
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
