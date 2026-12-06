import { describe, it, expect } from "vitest";
import { safeRedirectPath } from "@/lib/auth/safe-redirect";

describe("safeRedirectPath", () => {
  it("サイト内パスはそのまま通す", () => {
    expect(safeRedirectPath("/")).toBe("/");
    expect(safeRedirectPath("/threads/new")).toBe("/threads/new");
    expect(safeRedirectPath("/auth/reset")).toBe("/auth/reset");
    expect(safeRedirectPath("/search?q=a&type=album#top")).toBe(
      "/search?q=a&type=album#top",
    );
  });

  it("前後の空白は除去する", () => {
    expect(safeRedirectPath("  /profile  ")).toBe("/profile");
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "/\\/evil.com",
    "\\\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "@evil.com",
    ".evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "evil.com",
    "",
  ])("外部へ飛びうる値 %j はフォールバックにする", (value) => {
    expect(safeRedirectPath(value)).toBe("/");
  });

  it("文字列以外・null はフォールバックにする", () => {
    expect(safeRedirectPath(null)).toBe("/");
    expect(safeRedirectPath(undefined)).toBe("/");
    expect(safeRedirectPath(123)).toBe("/");
  });

  it("フォールバック値を指定できる", () => {
    expect(safeRedirectPath("//evil.com", "/login")).toBe("/login");
  });
});
