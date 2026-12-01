import { NextResponse } from "next/server";
import { requeueTask } from "@/lib/tasks";
import type { RoutingScenario } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const scenario = (body.scenario ?? "random") as RoutingScenario;
    return NextResponse.json(requeueTask(id, scenario));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 400 }
    );
  }
}
