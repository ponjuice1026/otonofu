import Link from "next/link";
import type { Live } from "@/lib/data/lives";
import { formatEventDate, todayInTokyo } from "@/lib/lives/criteria";

type Props = {
  artistId: string;
  lives: Live[];
};

function LiveRow({ live, upcoming }: { live: Live; upcoming: boolean }) {
  return (
    <li>
      <Link
        href={`/lives/${live.id}`}
        className="flex flex-col gap-0.5 rounded-lg border border-[var(--border)] px-4 py-3 transition hover:border-amber-300/60 sm:flex-row sm:items-center sm:justify-between"
      >
        <span className="font-medium text-[var(--foreground)]">{live.title}</span>
        <span className="text-sm text-[var(--muted)]">
          {formatEventDate(live.eventDate)} · {live.venue}
          {!upcoming && <span className="ml-2 text-amber-300">レポートを見る・書く →</span>}
        </span>
      </Link>
    </li>
  );
}

export function ArtistLivesSection({ artistId, lives }: Props) {
  const today = todayInTokyo();
  // getLivesByArtistId は新しい順。今後のライブは近い順に並べ直す。
  const upcoming = lives.filter((l) => l.eventDate > today).reverse();
  const past = lives.filter((l) => l.eventDate <= today).slice(0, 20);

  return (
    <section className="mb-12">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">ライブ</h2>
        <Link
          href={`/lives/new?artist=${artistId}`}
          className="text-sm text-[var(--muted)] hover:text-amber-300 hover:underline"
        >
          ライブ情報を追加 →
        </Link>
      </div>

      {lives.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">
          まだライブ情報はありません。行ったライブや今後の公演を追加すると、みんなでレポートや感想を書けるようになります。
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {upcoming.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-[var(--muted-foreground)]">今後のライブ</h3>
              <ul className="flex flex-col gap-2">
                {upcoming.map((live) => (
                  <LiveRow key={live.id} live={live} upcoming />
                ))}
              </ul>
            </div>
          )}
          {past.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-[var(--muted-foreground)]">過去のライブ</h3>
              <ul className="flex flex-col gap-2">
                {past.map((live) => (
                  <LiveRow key={live.id} live={live} upcoming={false} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
