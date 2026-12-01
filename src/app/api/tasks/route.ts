import { NextResponse } from "next/server";
import { createAndRouteTask } from "@/lib/tasks";
import { EXPERTISE_AREAS, type ExpertiseArea, type Priority, type RoutingScenario } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const title = String(body.title ?? "").trim();
    const description = String(body.description ?? "").trim();
    const expertise = body.expertise as ExpertiseArea;
    const priority = (body.priority ?? "normal") as Priority;
    const scenario = (body.scenario ?? "random") as RoutingScenario;

    if (!title || !description) {
      return NextResponse.json(
        { error: "Title and description are required." },
        { status: 400 }
      );
    }
    if (!EXPERTISE_AREAS.includes(expertise)) {
      return NextResponse.json({ error: "Invalid expertise." }, { status: 400 });
    }

    const task = createAndRouteTask({
      title,
      description,
      expertise,
      priority,
      scenario,
    });
    return NextResponse.json(task, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
