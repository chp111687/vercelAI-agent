import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, getAuthToken } from "@/lib/auth";

export async function POST(req: Request) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    return NextResponse.json({ error: "未配置 APP_PASSWORD" }, { status: 500 });
  }
  const { password: input } = (await req.json()) as { password?: string };
  if (input !== password) {
    return NextResponse.json({ error: "口令错误" }, { status: 401 });
  }
  const token = await getAuthToken(password);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 天
  });
  return res;
}
