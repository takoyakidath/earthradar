import { NextResponse } from "next/server";
import { fetchSnapshot, P2PQuakeFetchError } from "@/lib/p2pquake/rest";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { messages, partial } = await fetchSnapshot();
    return NextResponse.json(messages, {
      headers: {
        // s-maxage で CDN に共有させ、利用者が増えても P2PQuake のレート制限に達しないようにする
        "Cache-Control": "public, max-age=0, s-maxage=3, stale-while-revalidate=3",
        ...(partial && { "X-Partial": "1" }),
      },
    });
  } catch (error) {
    const cause = error instanceof P2PQuakeFetchError ? error.cause : undefined;
    console.error("[api/earthquakes] upstream fetch failed", error, cause);
    return NextResponse.json(
      { error: "地震情報の取得に失敗しました。しばらくしてから再度お試しください。" },
      { status: 502 }
    );
  }
}
