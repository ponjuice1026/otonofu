/**
 * Deezer でアーティストを発見し、Spotify ID を解決して同期キューに入れる
 *
 * 実行例:
 *   npm run discover:deezer -- --dry                    … 書き込みなしで結果だけ表示
 *   npm run discover:deezer -- --budget=200             … 最大 200 組をキューへ
 *   npm run discover:deezer -- --seed=羊文学 --seed=betcover!!   … 種を指定
 *   npm run discover:deezer -- --no-western             … 洋楽を入れない（--chart で総合チャートも使う）
 *   npm run discover:deezer -- --seeds=80               … 関連の種にする既存アーティスト数
 *
 * 必要な環境変数: SPOTIFY_CLIENT_ID/SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * （Deezer API はキー不要）
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvLocal() {
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

function numberFlag(flag: string): number | undefined {
  const arg = process.argv.find((a) => a.startsWith(`--${flag}=`));
  if (!arg) return undefined;
  const value = Number(arg.slice(flag.length + 3));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function listFlag(flag: string): string[] {
  return process.argv
    .filter((a) => a.startsWith(`--${flag}=`))
    .map((a) => a.slice(flag.length + 3).trim())
    .filter(Boolean);
}

async function main() {
  loadEnvLocal();

  const { createAdminClient } = await import("../lib/supabase/admin");
  const { runArtistDiscovery } = await import("../lib/discovery/run-discovery");

  const dryRun = process.argv.includes("--dry");
  const result = await runArtistDiscovery(createAdminClient(), {
    budget: numberFlag("budget") ?? 100,
    relatedSeeds: numberFlag("seeds"),
    westernSeeds: numberFlag("western-seeds"),
    infoBudget: numberFlag("info"),
    includeWestern: !process.argv.includes("--no-western"),
    includeChart: process.argv.includes("--chart"),
    seedNames: listFlag("seed"),
    dryRun,
    log: (m) => console.log(`  ${m}`),
  });

  console.log("");
  console.log(dryRun ? "🔎 dry run（キューには書き込んでいません）" : "📥 キュー投入結果");
  for (const a of result.enqueued) {
    const tag = a.japanese ? "邦" : "洋";
    const alias = a.deezerName !== a.name ? ` ← ${a.deezerName}` : "";
    console.log(
      `  [${tag}] p${String(a.priority).padStart(3)}  ${a.name}${alias}  (${a.fans.toLocaleString("ja-JP")} fans, ${a.sources.join("+")}, ${a.resolvedBy})`,
    );
  }
  console.log("");
  console.log(
    `候補 ${result.candidates} / 詳細取得 ${result.checked} / 採用 ${result.accepted} / 既に登録済み ${result.alreadyKnown} / キュー対象 ${result.enqueued.length}`,
  );
  if (result.queue) {
    console.log(`キュー: 追加 ${result.queue.added} / 更新 ${result.queue.updated} / スキップ ${result.queue.skipped}`);
  }
  if (result.unresolved.length > 0) {
    console.log(`Spotify で見つからず見送り (${result.unresolved.length}): ${result.unresolved.slice(0, 30).join(", ")}`);
  }
  if (result.spotifyRateLimited) console.log("⚠️ Spotify のレート制限で途中終了しました。時間をおいて再実行してください。");
}

main().catch((err) => {
  console.error("❌", err);
  process.exit(1);
});
