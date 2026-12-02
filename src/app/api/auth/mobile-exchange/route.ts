import { NextResponse } from "next/server";
import { exchangeMobileCode, mobileSecretPattern } from "@/lib/mobile-auth";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (typeof body?.code !== "string" || typeof body.verifier !== "string" ||
      !mobileSecretPattern.test(body.code) || !mobileSecretPattern.test(body.verifier)) {
    return NextResponse.json({ error: "Invalid sign-in request." }, { status: 400 });
  }
  return (await exchangeMobileCode(body.code, body.verifier)) ??
    NextResponse.json({ error: "This sign-in expired. Start again from the GitGud app." }, { status: 401 });
}
