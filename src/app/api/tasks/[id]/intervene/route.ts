import { NextResponse } from "next/server";
import { interveneManualAssign } from "@/lib/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const contributorId = String(body.contributor_id ?? "");
    if (!contributorId) {
      return NextResponse.json(
        { error: "contributor_id is required." },
        { status: 400 }
      );
    }
    return NextResponse.json(interveneManualAssign(id, contributorId));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 400 }
    );
  }
}
