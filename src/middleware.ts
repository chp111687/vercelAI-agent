import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, getAuthToken } from "@/lib/auth";

export async function middleware(req: NextRequest) {
  const password = process.env.APP_PASSWORD;
  // 未配置口令时放行（本地开发便利；上线必须在 Vercel 配置 APP_PASSWORD）
  if (!password) return NextResponse.next();

  const token = await getAuthToken(password);
  if (req.cookies.get(AUTH_COOKIE)?.value === token) {
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // 排除登录页、鉴权接口与静态资源，其余全部需要口令
    "/((?!login|api/auth|_next/static|_next/image|favicon.ico|.*\\.svg).*)",
  ],
};
