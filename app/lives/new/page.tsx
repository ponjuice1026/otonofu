import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LiveSubmitForm } from "@/components/live/LiveSubmitForm";
import { getUser } from "@/lib/auth/session";
import { getArtistById } from "@/lib/data/artists";
import { pageTitle } from "@/lib/site";

export const metadata = {
  title: pageTitle("ライブ情報を追加"),
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ artist?: string }>;
};

export default async function NewLivePage({ searchParams }: PageProps) {
  const { artist: artistId } = await searchParams;
  if (!artistId) notFound();

  const user = await getUser();
  if (!user) {
    redirect(`/login?redirect=${encodeURIComponent(`/lives/new?artist=${artistId}`)}`);
  }

  const artist = await getArtistById(artistId);
  if (!artist) notFound();

  return (
    <div className="page-shell max-w-2xl">
      <Link href={`/artists/${artist.id}`} className="link-accent mb-6 inline-block text-sm hover:underline">
        ← {artist.name}
      </Link>
      <h1 className="mb-6 text-2xl font-bold text-[var(--foreground)]">ライブ情報を追加</h1>
      <LiveSubmitForm artistId={artist.id} artistName={artist.name} />
    </div>
  );
}
