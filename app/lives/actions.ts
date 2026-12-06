"use server";

import { revalidatePath } from "next/cache";
import { isCurrentUserAdmin } from "@/lib/auth/admin";
import { ensureProfile } from "@/lib/auth/profile";
import { getUser } from "@/lib/auth/session";
import { getArtistById } from "@/lib/data/artists";
import { getLiveById } from "@/lib/data/lives";
import {
  averageLiveCriteria,
  canReportLive,
  isHttpUrl,
  isValidEventDate,
  parseLiveCriteria,
} from "@/lib/lives/criteria";
import { checkContent } from "@/lib/moderation";
import { checkRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export type LiveActionState = {
  error?: string;
  success?: string;
  liveId?: string;
};

async function requireUser() {
  if (!isSupabaseConfigured()) throw new Error("Supabase が未設定です。");
  const user = await getUser();
  if (!user) throw new Error("ログインが必要です。");
  const profile = await ensureProfile(user.id, user.email);
  if (!profile) throw new Error("プロフィールの作成に失敗しました。");
  return { user, profile };
}

function text(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "エラーが発生しました。";
}

/** ライブ情報の投稿（管理者の承認後に公開）。 */
export async function submitLive(
  _prev: LiveActionState,
  formData: FormData,
): Promise<LiveActionState> {
  try {
    const { user } = await requireUser();

    const artistId = text(formData, "artistId");
    const title = text(formData, "title");
    const venue = text(formData, "venue");
    const eventDate = text(formData, "eventDate");
    const officialUrl = text(formData, "officialUrl");
    const note = text(formData, "note");

    if (!artistId) return { error: "アーティストが指定されていません。" };
    if (!title || title.length > 120) return { error: "公演名を120字以内で入力してください。" };
    if (!venue || venue.length > 120) return { error: "会場を120字以内で入力してください。" };
    if (!isValidEventDate(eventDate)) return { error: "公演日を正しく入力してください。" };
    if (officialUrl && (!isHttpUrl(officialUrl) || officialUrl.length > 500)) {
      return { error: "リンクは http(s):// から始まるURLを入力してください。" };
    }
    if (note.length > 500) return { error: "補足は500字以内で入力してください。" };

    const moderationError = checkContent(`${title}\n${venue}\n${note}`);
    if (moderationError) return { error: moderationError };

    const artist = await getArtistById(artistId);
    if (!artist) return { error: "アーティストが見つかりません。" };

    const allowed = await checkRateLimit("live_submit");
    if (!allowed) return { error: RATE_LIMIT_MESSAGE };

    const supabase = await createClient();
    const { error } = await supabase.from("lives").insert({
      artist_id: artist.id,
      title,
      venue,
      event_date: eventDate,
      official_url: officialUrl || null,
      note: note || null,
      submitted_by: user.id,
    });
    if (error) {
      console.error("[lives] submitLive:", error.message);
      return { error: "投稿に失敗しました。時間をおいて再度お試しください。" };
    }

    return {
      success: "ライブ情報を受け付けました。運営の確認後に公開されます。",
    };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** ライブレポート・批評の投稿／更新（1ユーザー1公演1件）。 */
export async function submitLiveReport(
  _prev: LiveActionState,
  formData: FormData,
): Promise<LiveActionState> {
  try {
    const { user, profile } = await requireUser();

    const liveId = text(formData, "liveId");
    const title = text(formData, "title");
    const body = text(formData, "body");
    const setlist = text(formData, "setlist");
    const hasSpoiler = formData.get("hasSpoiler") === "on";
    const criteria = parseLiveCriteria(formData);

    if (!liveId) return { error: "ライブが指定されていません。" };
    if (!criteria) {
      return { error: "演奏・歌、セットリスト、演出・空間、熱量の4項目すべてを0〜10で評価してください。" };
    }
    if (title.length > 100) return { error: "タイトルは100字以内で入力してください。" };
    if (body.length > 10000) return { error: "本文は10000字以内で入力してください。" };
    if (setlist.length > 3000) return { error: "セットリストは3000字以内で入力してください。" };

    const moderationError = checkContent(`${title}\n${body}\n${setlist}`);
    if (moderationError) return { error: moderationError };

    const live = await getLiveById(liveId);
    if (!live || live.status !== "approved") return { error: "ライブが見つかりません。" };
    if (!canReportLive(live.eventDate)) {
      return { error: "レポートは公演日以降に書けます。" };
    }

    const allowed = await checkRateLimit("live_report");
    if (!allowed) return { error: RATE_LIMIT_MESSAGE };

    const supabase = await createClient();
    const payload = {
      title,
      body,
      setlist,
      has_spoiler: hasSpoiler,
      rating_performance: criteria.performance,
      rating_setlist: criteria.setlist,
      rating_production: criteria.production,
      rating_energy: criteria.energy,
      rating: averageLiveCriteria(criteria),
      username: profile.display_name ?? profile.username,
      updated_at: new Date().toISOString(),
    };

    const { data: existing } = await supabase
      .from("live_reports")
      .select("id")
      .eq("live_id", live.id)
      .eq("user_id", user.id)
      .maybeSingle();

    const { error } = existing
      ? await supabase.from("live_reports").update(payload).eq("id", existing.id)
      : await supabase
          .from("live_reports")
          .insert({ ...payload, live_id: live.id, user_id: user.id });

    if (error) {
      console.error("[lives] submitLiveReport:", error.message);
      return { error: "保存に失敗しました。時間をおいて再度お試しください。" };
    }

    revalidatePath(`/lives/${live.id}`);
    return { success: existing ? "レポートを更新しました。" : "レポートを投稿しました。" };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteLiveReport(liveId: string): Promise<LiveActionState> {
  try {
    const { user } = await requireUser();
    const supabase = await createClient();
    const { error } = await supabase
      .from("live_reports")
      .delete()
      .eq("live_id", liveId)
      .eq("user_id", user.id);
    if (error) return { error: "削除に失敗しました。" };
    revalidatePath(`/lives/${liveId}`);
    return { success: "レポートを削除しました。" };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

async function resolveLive(
  liveId: string,
  status: "approved" | "rejected",
): Promise<LiveActionState> {
  if (!isSupabaseConfigured()) return { error: "Supabase が未設定です。" };
  const user = await getUser();
  if (!user) return { error: "ログインが必要です。" };
  if (!(await isCurrentUserAdmin())) return { error: "管理者権限が必要です。" };
  if (!liveId) return { error: "ライブ ID が不正です。" };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("lives")
    .update({ status, resolved_at: new Date().toISOString() })
    .eq("id", liveId)
    .eq("status", "pending")
    .select("artist_id")
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "すでに処理済みか、見つかりません。" };

  revalidatePath("/admin");
  revalidatePath(`/lives/${liveId}`);
  revalidatePath(`/artists/${data.artist_id}`);
  return { success: status === "approved" ? "公開しました。" : "却下しました。" };
}

export async function approveLive(liveId: string): Promise<LiveActionState> {
  return resolveLive(liveId, "approved");
}

export async function rejectLive(liveId: string): Promise<LiveActionState> {
  return resolveLive(liveId, "rejected");
}
