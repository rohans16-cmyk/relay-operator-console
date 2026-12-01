import { v4 as uuid } from "uuid";
import {
  addEvent,
  getDb,
  nowIso,
  parseContributor,
  type Contributor,
  type RoutingScenario,
} from "./db";
import type {
  ExpertiseArea,
  RoutingOutcome,
  RoutingRequest,
  Task,
} from "./types";

/**
 * Routing engine simulation.
 *
 * Product decisions encoded here:
 * - Delay is 5–20s (or forced shorter for demos).
 * - ~20% of random requests hang forever (no error callback).
 * - will_hang + resolve_at are persisted so restarts can resume correctly.
 * - Late results from superseded requests are ignored.
 * - Matching is expertise intersection; pick first available eligible
 *   contributor who does not already have a pending/accepted assignment.
 */

const timers = new Map<string, NodeJS.Timeout>();
let bootstrapped = false;

function randomBetween(minMs: number, maxMs: number) {
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

function decideHang(scenario: RoutingScenario): boolean {
  if (scenario === "force_hang") return true;
  if (
    scenario === "force_match" ||
    scenario === "force_no_match" ||
    scenario === "force_fast"
  ) {
    return false;
  }
  return Math.random() < 0.2;
}

function decideDelayMs(scenario: RoutingScenario, willHang: boolean): number | null {
  if (willHang) return null;
  if (scenario === "force_fast") return randomBetween(1500, 3000);
  return randomBetween(5000, 20000);
}

export function getEligibleContributors(expertise: ExpertiseArea): Contributor[] {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM contributors").all() as Array<
    Contributor & { expertise: string }
  >;
  return rows
    .map(parseContributor)
    .filter((c) => c.expertise.includes(expertise));
}

function contributorIsBusy(contributorId: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM assignments
       WHERE contributor_id = ? AND status IN ('pending', 'accepted')`
    )
    .get(contributorId) as { c: number };
  return row.c > 0;
}

function chooseContributor(
  eligibleIds: string[],
  scenario: RoutingScenario
): { outcome: RoutingOutcome; contributorId: string | null } {
  if (scenario === "force_no_match") {
    return { outcome: "no_match", contributorId: null };
  }

  // Demo force_* match controls are deterministic: ignore busy-check so
  // "Force match / Force fast" always return a match when anyone is eligible.
  // Random routing still prefers contributors without pending/accepted work.
  const pool =
    scenario === "force_match" || scenario === "force_fast"
      ? eligibleIds
      : eligibleIds.filter((id) => !contributorIsBusy(id));

  if (pool.length === 0) {
    return { outcome: "no_match", contributorId: null };
  }

  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { outcome: "match", contributorId: pick };
}

export function startRouting(
  taskId: string,
  scenario: RoutingScenario = "random"
): RoutingRequest {
  const db = getDb();
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
    | Task
    | undefined;
  if (!task) throw new Error("Task not found");

  // Supersede any outstanding pending request for this task.
  const pending = db
    .prepare(
      `SELECT * FROM routing_requests WHERE task_id = ? AND status = 'pending'`
    )
    .all(taskId) as RoutingRequest[];
  for (const req of pending) {
    supersedeRequest(req.id, "Replaced by a new routing request.");
  }

  const eligible = getEligibleContributors(task.expertise as ExpertiseArea);
  const willHang = decideHang(scenario) ? 1 : 0;
  const delayMs = decideDelayMs(scenario, willHang === 1);
  const startedAt = nowIso();
  const resolveAt =
    delayMs == null ? null : new Date(Date.now() + delayMs).toISOString();

  const request: RoutingRequest = {
    id: uuid(),
    task_id: taskId,
    status: "pending",
    scenario,
    will_hang: willHang,
    resolve_at: resolveAt,
    outcome: null,
    selected_contributor_id: null,
    eligible_contributor_ids: JSON.stringify(eligible.map((c) => c.id)),
    started_at: startedAt,
    completed_at: null,
  };

  db.prepare(
    `INSERT INTO routing_requests
      (id, task_id, status, scenario, will_hang, resolve_at, outcome, selected_contributor_id, eligible_contributor_ids, started_at, completed_at)
     VALUES
      (@id, @task_id, @status, @scenario, @will_hang, @resolve_at, @outcome, @selected_contributor_id, @eligible_contributor_ids, @started_at, @completed_at)`
  ).run(request);

  db.prepare(
    `UPDATE tasks SET status = 'routing', active_assignment_id = NULL, updated_at = ? WHERE id = ?`
  ).run(startedAt, taskId);

  addEvent(taskId, "routing_started", `Routing started (${scenario}).`, {
    routing_request_id: request.id,
    scenario,
    eligible_count: eligible.length,
    will_hang: willHang === 1,
  });

  scheduleRequest(request.id);
  return request;
}

function supersedeRequest(requestId: string, reason: string) {
  const db = getDb();
  const req = db
    .prepare("SELECT * FROM routing_requests WHERE id = ?")
    .get(requestId) as RoutingRequest | undefined;
  if (!req || req.status !== "pending") return;

  clearTimer(requestId);
  db.prepare(
    `UPDATE routing_requests SET status = 'superseded', completed_at = ? WHERE id = ?`
  ).run(nowIso(), requestId);
  addEvent(req.task_id, "routing_superseded", reason, {
    routing_request_id: requestId,
  });
}

export function cancelPendingRouting(taskId: string, reason: string) {
  const db = getDb();
  const pending = db
    .prepare(
      `SELECT * FROM routing_requests WHERE task_id = ? AND status = 'pending'`
    )
    .all(taskId) as RoutingRequest[];
  for (const req of pending) {
    supersedeRequest(req.id, reason);
  }
}

function clearTimer(requestId: string) {
  const t = timers.get(requestId);
  if (t) {
    clearTimeout(t);
    timers.delete(requestId);
  }
}

function scheduleRequest(requestId: string) {
  clearTimer(requestId);
  const db = getDb();
  const req = db
    .prepare("SELECT * FROM routing_requests WHERE id = ?")
    .get(requestId) as RoutingRequest | undefined;
  if (!req || req.status !== "pending") return;

  if (req.will_hang === 1 || !req.resolve_at) {
    // Intentionally never resolves. Mark as hung in DB for operator visibility
    // only after an explicit "mark unresolved" action — until then it stays pending
    // so the operator cannot distinguish slow vs stuck.
    return;
  }

  const delay = Math.max(0, new Date(req.resolve_at).getTime() - Date.now());
  const timer = setTimeout(() => {
    resolveRequest(requestId);
  }, delay);
  // Prevent keeping the process alive solely for demo timers in some environments.
  if (typeof timer.unref === "function") timer.unref();
  timers.set(requestId, timer);
}

export function resolveRequest(requestId: string) {
  const db = getDb();
  const req = db
    .prepare("SELECT * FROM routing_requests WHERE id = ?")
    .get(requestId) as RoutingRequest | undefined;
  if (!req) return;
  if (req.status !== "pending") {
    // Late return after intervention — ignore.
    addEvent(
      req.task_id,
      "routing_late_ignored",
      "A superseded or finished routing request returned late and was ignored.",
      { routing_request_id: requestId, status: req.status }
    );
    return;
  }

  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(req.task_id) as
    | Task
    | undefined;
  if (!task || task.status !== "routing") {
    db.prepare(
      `UPDATE routing_requests SET status = 'superseded', completed_at = ? WHERE id = ?`
    ).run(nowIso(), requestId);
    addEvent(
      req.task_id,
      "routing_late_ignored",
      "Routing returned after the task was no longer waiting on it; result ignored.",
      { routing_request_id: requestId }
    );
    return;
  }

  const eligibleIds = JSON.parse(req.eligible_contributor_ids) as string[];
  const { outcome, contributorId } = chooseContributor(
    eligibleIds,
    req.scenario as RoutingScenario
  );
  const completedAt = nowIso();

  db.prepare(
    `UPDATE routing_requests
     SET status = 'completed', outcome = ?, selected_contributor_id = ?, completed_at = ?
     WHERE id = ?`
  ).run(outcome, contributorId, completedAt, requestId);

  if (outcome === "no_match" || !contributorId) {
    db.prepare(
      `UPDATE tasks SET status = 'needs_attention', updated_at = ? WHERE id = ?`
    ).run(completedAt, req.task_id);
    addEvent(
      req.task_id,
      "routing_no_match",
      "Routing completed with no available matching contributor.",
      { routing_request_id: requestId }
    );
    return;
  }

  const contributor = parseContributor(
    db.prepare("SELECT * FROM contributors WHERE id = ?").get(contributorId) as Contributor & {
      expertise: string;
    }
  );

  const assignmentId = uuid();
  db.prepare(
    `INSERT INTO assignments
      (id, task_id, contributor_id, source, status, routing_request_id, created_at, resolved_at)
     VALUES (?, ?, ?, 'routing', 'pending', ?, ?, NULL)`
  ).run(assignmentId, req.task_id, contributorId, requestId, completedAt);

  db.prepare(
    `UPDATE tasks
     SET status = 'awaiting_acceptance', active_assignment_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(assignmentId, completedAt, req.task_id);

  addEvent(
    req.task_id,
    "routing_matched",
    `Routing matched ${contributor.name}. Waiting for acceptance.`,
    {
      routing_request_id: requestId,
      assignment_id: assignmentId,
      contributor_id: contributorId,
    }
  );
}

export function bootstrapRoutingEngine() {
  if (bootstrapped) return;
  bootstrapped = true;
  const db = getDb();

  // Resume pending non-hanging requests after restart.
  const pending = db
    .prepare(`SELECT * FROM routing_requests WHERE status = 'pending'`)
    .all() as RoutingRequest[];

  for (const req of pending) {
    if (req.will_hang === 1 || !req.resolve_at) {
      continue;
    }
    const due = new Date(req.resolve_at).getTime();
    if (due <= Date.now()) {
      resolveRequest(req.id);
    } else {
      scheduleRequest(req.id);
    }
  }
}

/** Demo helper: explicitly mark a pending hang as visibly hung (still no auto-resolve). */
export function markHungVisible(requestId: string) {
  const db = getDb();
  const req = db
    .prepare("SELECT * FROM routing_requests WHERE id = ?")
    .get(requestId) as RoutingRequest | undefined;
  if (!req || req.status !== "pending") return;
  db.prepare(
    `UPDATE routing_requests SET status = 'hung', outcome = 'hung', completed_at = ? WHERE id = ?`
  ).run(nowIso(), requestId);
  db.prepare(
    `UPDATE tasks SET status = 'needs_attention', updated_at = ? WHERE id = ?`
  ).run(nowIso(), req.task_id);
  addEvent(
    req.task_id,
    "routing_marked_unresolved",
    "Operator marked the pending routing request as unresolved.",
    { routing_request_id: requestId }
  );
}
