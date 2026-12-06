import { StarRating } from "@/components/ui/StarRating";
import type { LiveReport } from "@/lib/data/lives";
import { LIVE_RATING_CRITERIA } from "@/lib/lives/criteria";
import { formatRating } from "@/lib/ratings";

type Props = {
  report: LiveReport;
};

function ReportBody({ report }: Props) {
  return (
    <>
      {report.body && (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--foreground)]">
          {report.body}
        </p>
      )}
      {report.setlist && (
        <div className="mt-3">
          <p className="mb-1 text-xs font-semibold text-[var(--muted)]">セットリスト</p>
          <ol className="list-inside list-decimal text-sm text-[var(--muted-foreground)]">
            {report.setlist
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, i) => (
                <li key={`${i}-${line}`}>{line}</li>
              ))}
          </ol>
        </div>
      )}
    </>
  );
}

export function LiveReportCard({ report }: Props) {
  const hasContent = Boolean(report.body || report.setlist);
  return (
    <article className="rounded-lg border border-[var(--border)] p-4">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          {report.title && (
            <h3 className="font-semibold text-[var(--foreground)]">{report.title}</h3>
          )}
          <p className="text-xs text-[var(--muted)]">
            {report.username} ·{" "}
            {new Date(report.createdAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" })}
          </p>
        </div>
        <StarRating value={report.rating} />
      </header>

      <dl className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
        {LIVE_RATING_CRITERIA.map(({ key, label }) => (
          <div key={key}>
            <dt className="inline">{label} </dt>
            <dd className="inline text-[var(--muted-foreground)]">
              {formatRating(report.criteria[key])}
            </dd>
          </div>
        ))}
      </dl>

      {hasContent &&
        (report.hasSpoiler ? (
          <details className="group">
            <summary className="cursor-pointer text-sm text-amber-300 hover:underline">
              ネタバレを含むレポートを表示
            </summary>
            <div className="mt-3">
              <ReportBody report={report} />
            </div>
          </details>
        ) : (
          <ReportBody report={report} />
        ))}
    </article>
  );
}
