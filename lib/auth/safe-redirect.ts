/**
 * ログイン後・メール確認後などの遷移先（`redirect` / `next` パラメータ）を
 * サイト内パスに限定する。
 *
 * 外部サイトへ飛ばせてしまうと、正規ドメインのリンクを踏ませてから
 * 偽サイトへ誘導するフィッシング（オープンリダイレクト）に悪用される。
 * 次の形はブラウザが外部 URL として解釈するため拒否する:
 *   - `//evil.com`（プロトコル相対 URL）
 *   - `/\evil.com`（ブラウザは `\` を `/` とみなす）
 *   - タブ・改行などの制御文字入り（URL パーサが除去して `//` になる）
 *   - `@evil.com` など `/` で始まらないもの（`${origin}${next}` で
 *     `https://site@evil.com` になる）
 * 最後に URL として解決し、同一オリジンに留まることを確かめる。
 */
const BASE = "http://localhost";

export function safeRedirectPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  const path = value.trim();

  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  if (path.includes("\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(path)) return fallback;

  try {
    const url = new URL(path, BASE);
    if (url.origin !== BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
