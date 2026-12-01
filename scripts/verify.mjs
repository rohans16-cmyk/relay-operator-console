/**
 * Final verification script — same paths exercised at the end of the agent session:
 * 1) force_fast → accept → assigned
 * 2) force_hang → intervene → superseded
 * 3) decline → requeue force_no_match → needs_attention
 */
import { setTimeout as sleep } from "node:timers/promises";

const BASE = process.env.BASE_URL || "http://localhost:3000";

async function req(path, data, method) {
  const init = { method: method || (data ? "POST" : "GET"), headers: {} };
  if (data) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(data);
  }
  const res = await fetch(`${BASE}${path}`, init);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || `${res.status} ${path}`);
  return json;
}

async function waitFor(taskId, predicate, label, attempts = 25) {
  for (let i = 1; i <= attempts; i++) {
    await sleep(1000);
    const t = await req(`/api/tasks/${taskId}`);
    if (predicate(t)) return t;
    if (i === attempts) {
      throw new Error(`${label}: timed out in status=${t.status}`);
    }
  }
}

async function main() {
  console.log("Relay verification against", BASE);

  // 1. Routine assignment
  let t = await req("/api/tasks", {
    title: "Verify fast path",
    description: "Automated verification",
    expertise: "legal",
    priority: "normal",
    scenario: "force_fast",
  });
  t = await waitFor(
    t.id,
    (x) => x.status === "awaiting_acceptance" && x.active_assignment,
    "fast match"
  );
  t = await req(`/api/assignments/${t.active_assignment.id}/accept`, {});
  if (t.status !== "assigned") throw new Error("expected assigned");
  console.log("✓ routine assignment →", t.active_assignment.contributor.name);

  // 2. Hang + human intervention
  t = await req("/api/tasks", {
    title: "Verify hang intervene",
    description: "Automated verification",
    expertise: "finance",
    priority: "high",
    scenario: "force_hang",
  });
  if (!t.pending_routing) throw new Error("expected pending routing");
  const dash = await req("/api/dashboard");
  const cid = dash.contributors.find((c) => c.expertise.includes("finance")).id;
  t = await req(`/api/tasks/${t.id}/intervene`, { contributor_id: cid });
  const types = t.events.map((e) => e.type);
  if (!types.includes("routing_superseded") || !types.includes("manual_intervention")) {
    throw new Error("expected supersede + intervention events");
  }
  console.log("✓ hang + intervene →", t.status, t.active_assignment.contributor.name);

  // 3. Recovery: decline then no-match requeue
  t = await req("/api/tasks", {
    title: "Verify decline recovery",
    description: "Automated verification",
    expertise: "operations",
    priority: "normal",
    scenario: "force_fast",
  });
  t = await waitFor(
    t.id,
    (x) => x.status === "awaiting_acceptance" && x.active_assignment,
    "ops match"
  );
  t = await req(`/api/assignments/${t.active_assignment.id}/decline`, {});
  if (t.status !== "needs_attention") throw new Error("expected needs_attention after decline");
  t = await req(`/api/tasks/${t.id}/requeue`, { scenario: "force_no_match" });
  t = await waitFor(t.id, (x) => x.status === "needs_attention" && !x.pending_routing, "no match", 25);
  if (!t.events.some((e) => e.type === "routing_no_match")) {
    throw new Error("expected routing_no_match event");
  }
  console.log("✓ decline + requeue no-match →", t.status);

  const seeded = await req("/api/dashboard");
  console.log(
    `✓ dashboard: ${seeded.tasks.length} tasks, ${seeded.contributors.length} contributors`
  );
  console.log("\nALL VERIFICATION CHECKS PASSED");
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err.message);
  process.exit(1);
});
