/**
 * 既存アルバムの収録曲を Spotify から取得して DB に保存
 * 実行: npm run backfill:tracks
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { isSpotifyConfigured } from "../lib/spotify/env";
import {
  backfillAlbumTracksBatch,
  countAlbumsMissingTracks,
} from "../lib/spotify/backfill-tracks";

function loadEnvLocal() {
  const envPath = resolve(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return;

  const content = readFileSync(envPath, "utf8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = value;
  }
}

async function main() {
  loadEnvLocal();

  if (!isSpotifyConfigured()) {
    console.error("Spotify が未設定です。");
    process.exit(1);
  }

  const limitArg = process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1];
  const limit = limitArg === "0" ? Number.MAX_SAFE_INTEGER : Number(limitArg ?? "50");
  const delayMs = Number(process.argv.find((a) => a.startsWith("--delay="))?.split("=")[1] ?? "1200");

  const missing = await countAlbumsMissingTracks();
  console.log(`🎵 収録曲バックフィル: 未登録 ${missing} 件（今回最大 ${Math.min(limit, missing)} 件）`);

  let ok = 0;
  let failed = 0;
  let remaining = Math.min(limit, missing);
  // 50 件ずつ。失敗したアルバムで止まらないよう、毎回ランダムな位置から取る
  while (remaining > 0) {
    const chunk = Math.min(50, remaining);
    const result = await backfillAlbumTracksBatch(chunk, delayMs);
    for (const line of result.processed) console.log(`  ✓ ${line}`);
    ok += result.success;
    failed += result.failed;
    remaining -= chunk;
    if (result.rateLimited) {
      console.warn("⏸️ Spotify 429 — 中断します。後で再実行してください。");
      break;
    }
    if (result.success === 0 && result.failed === 0) break;
  }

  console.log(`✅ 完了: 成功 ${ok} 件 / 失敗 ${failed} 件 / 残り ${await countAlbumsMissingTracks()} 件`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
