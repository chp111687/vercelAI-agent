// 全站口令鉴权：cookie 中只存口令的 SHA-256 摘要，不存明文
export const AUTH_COOKIE = "app_auth";

export async function getAuthToken(password: string): Promise<string> {
  const data = new TextEncoder().encode(`app-auth:${password}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
