import { v4 as uuid } from "uuid";
import {
  addEvent,
  getDb,
  nowIso,
  parseContributor,
  type Contributor,
} from "./db";
import {
  bootstrapRoutingEngine,
  cancelPendingRouting,
  getEligibleContributors,
  markHungVisible,
  startRouting,
} from "./routing-engine";
import type {
  Assignment,
  DashboardData,
  ExpertiseArea,
  EventRecord,
  Priority,
  RoutingRequest,
  RoutingScenario,
  Task,
  TaskDetail,
} from "./types";

function getContributor(id: string): Contributor {
  const row = getDb()
    .prepare("SELECT * FROM contributors WHERE id = ?")
    .get(id) as (Contributor & { expertise: string }) | undefined;
  if (!row) throw new Error("Contributor not found");
  return parseContributor(row);
}

function getAssignment(id: string | null) {
  if (!id) return null;
  const row = getDb()
    .prepare("SELECT * FROM assignments WHERE id = ?")
    .get(id) as Assignment | undefined;
  if (!row) return null;
  return { ...row, contributor: getContributor(row.contributor_id) };
}

function getPendingRouting(taskId: string): RoutingRequest | null {
  return (
    (getDb()
      .prepare(
        `SELECT * FROM routing_requests
         WHERE task_id = ? AND status = 'pending'
         ORDER BY started_at DESC LIMIT 1`
      )
      .get(taskId) as RoutingRequest | undefined) ?? null
  );
}

export function getDashboard(): DashboardData {
  bootstrapRoutingEngine();
  const db = getDb();
  const tasks = db
    .prepare(`SELECT * FROM tasks ORDER BY created_at DESC`)
    .all() as Task[];
  const contributors = (
    db.prepare(`SELECT * FROM contributors ORDER BY name`).all() as Array<
      Contributor & { expertise: string }
    >
  ).map(parseContributor);

  const serverNow = nowIso();
  const now = Date.now();

  return {
    server_now: serverNow,
    contributors,
    tasks: tasks.map((task) => ({
      ...task,
      active_assignment: getAssignment(task.active_assignment_id),
      pending_routing: getPendingRouting(task.id),
      age_seconds: Math.max(
        0,
        Math.floor((now - new Date(task.created_at).getTime()) / 1000)
      ),
    })),
  };
}

export function getTaskDetail(taskId: string): TaskDetail {
  bootstrapRoutingEngine();
  const db = getDb();
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
    | Task
    | undefined;
  if (!task) throw new Error("Task not found");

  const events = db
    .prepare(
      `SELECT * FROM events WHERE task_id = ? ORDER BY created_at DESC, rowid DESC`
    )
    .all(taskId) as EventRecord[];

  const assignments = (
    db
      .prepare(
        `SELECT * FROM assignments WHERE task_id = ? ORDER BY created_at DESC`
      )
      .all(taskId) as Assignment[]
  ).map((a) => ({ ...a, contributor: getContributor(a.contributor_id) }));

  const routing_requests = db
    .prepare(
      `SELECT * FROM routing_requests WHERE task_id = ? ORDER BY started_at DESC`
    )
    .all(taskId) as RoutingRequest[];

  return {
    ...task,
    active_assignment: getAssignment(task.active_assignment_id),
    pending_routing: getPendingRouting(task.id),
    events,
    assignments,
    routing_requests,
  };
}

export function createAndRouteTask(input: {
  title: string;
  description: string;
  expertise: ExpertiseArea;
  priority?: Priority;
  scenario?: RoutingScenario;
}) {
  bootstrapRoutingEngine();
  const db = getDb();
  const id = uuid();
  const created = nowIso();

  db.prepare(
    `INSERT INTO tasks
      (id, title, description, expertise, priority, status, active_assignment_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'routing', NULL, ?, ?)`
  ).run(
    id,
    input.title.trim(),
    input.description.trim(),
    input.expertise,
    input.priority ?? "normal",
    created,
    created
  );

  addEvent(id, "task_created", "Operator created and submitted the task.", {
    expertise: input.expertise,
    priority: input.priority ?? "normal",
  });

  startRouting(id, input.scenario ?? "random");
  return getTaskDetail(id);
}

export function interveneManualAssign(taskId: string, contributorId: string) {
  bootstrapRoutingEngine();
  const db = getDb();
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
    | Task
    | undefined;
  if (!task) throw new Error("Task not found");
  if (task.status === "assigned") {
    throw new Error("Task already has an accepted assignee.");
  }

  cancelPendingRouting(
    taskId,
    "Operator intervened; pending routing was superseded."
  );

  // Cancel any pending assignment.
  if (task.active_assignment_id) {
    const active = db
      .prepare("SELECT * FROM assignments WHERE id = ?")
      .get(task.active_assignment_id) as Assignment | undefined;
    if (active && active.status === "pending") {
      db.prepare(
        `UPDATE assignments SET status = 'cancelled', resolved_at = ? WHERE id = ?`
      ).run(nowIso(), active.id);
      addEvent(
        taskId,
        "assignment_cancelled",
        "Pending assignment cancelled during operator intervention.",
        { assignment_id: active.id }
      );
    }
  }

  const contributor = getContributor(contributorId);
  const assignmentId = uuid();
  const created = nowIso();

  db.prepare(
    `INSERT INTO assignments
      (id, task_id, contributor_id, source, status, routing_request_id, created_at, resolved_at)
     VALUES (?, ?, ?, 'manual', 'pending', NULL, ?, NULL)`
  ).run(assignmentId, taskId, contributorId, created);

  db.prepare(
    `UPDATE tasks
     SET status = 'awaiting_acceptance', active_assignment_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(assignmentId, created, taskId);

  addEvent(
    taskId,
    "manual_intervention",
    `Operator manually assigned ${contributor.name}.`,
    { contributor_id: contributorId, assignment_id: assignmentId }
  );

  return getTaskDetail(taskId);
}

export function requeueTask(taskId: string, scenario: RoutingScenario = "random") {
  bootstrapRoutingEngine();
  const db = getDb();
  const task = db.prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
    | Task
    | undefined;
  if (!task) throw new Error("Task not found");
  if (task.status === "assigned") {
    throw new Error("Accepted assignments cannot be re-routed.");
  }

  cancelPendingRouting(taskId, "Operator re-queued routing.");

  if (task.active_assignment_id) {
    const active = db
      .prepare("SELECT * FROM assignments WHERE id = ?")
      .get(task.active_assignment_id) as Assignment | undefined;
    if (active && active.status === "pending") {
      db.prepare(
        `UPDATE assignments SET status = 'cancelled', resolved_at = ? WHERE id = ?`
      ).run(nowIso(), active.id);
      addEvent(
        taskId,
        "assignment_cancelled",
        "Pending assignment cancelled so the task can be re-routed.",
        { assignment_id: active.id }
      );
    }
  }

  addEvent(taskId, "recovery_requeue", "Operator re-queued the task for routing.", {
    scenario,
  });
  startRouting(taskId, scenario);
  return getTaskDetail(taskId);
}

export function acceptAssignment(assignmentId: string) {
  bootstrapRoutingEngine();
  const db = getDb();
  const assignment = db
    .prepare("SELECT * FROM assignments WHERE id = ?")
    .get(assignmentId) as Assignment | undefined;
  if (!assignment) throw new Error("Assignment not found");
  if (assignment.status !== "pending") {
    throw new Error("Only pending assignments can be accepted.");
  }

  const resolved = nowIso();
  db.prepare(
    `UPDATE assignments SET status = 'accepted', resolved_at = ? WHERE id = ?`
  ).run(resolved, assignmentId);
  db.prepare(
    `UPDATE tasks SET status = 'assigned', active_assignment_id = ?, updated_at = ? WHERE id = ?`
  ).run(assignmentId, resolved, assignment.task_id);

  const contributor = getContributor(assignment.contributor_id);
  addEvent(
    assignment.task_id,
    "assignment_accepted",
    `${contributor.name} accepted. Routing is complete for this task.`,
    { assignment_id: assignmentId }
  );
  return getTaskDetail(assignment.task_id);
}

export function declineAssignment(assignmentId: string) {
  bootstrapRoutingEngine();
  const db = getDb();
  const assignment = db
    .prepare("SELECT * FROM assignments WHERE id = ?")
    .get(assignmentId) as Assignment | undefined;
  if (!assignment) throw new Error("Assignment not found");
  if (assignment.status !== "pending") {
    throw new Error("Only pending assignments can be declined.");
  }

  const resolved = nowIso();
  db.prepare(
    `UPDATE assignments SET status = 'declined', resolved_at = ? WHERE id = ?`
  ).run(resolved, assignmentId);
  db.prepare(
    `UPDATE tasks SET status = 'needs_attention', active_assignment_id = NULL, updated_at = ? WHERE id = ?`
  ).run(resolved, assignment.task_id);

  const contributor = getContributor(assignment.contributor_id);
  addEvent(
    assignment.task_id,
    "assignment_declined",
    `${contributor.name} declined the assignment.`,
    { assignment_id: assignmentId }
  );
  addEvent(
    assignment.task_id,
    "needs_attention",
    "Task needs recovery after a declined assignment.",
    { assignment_id: assignmentId }
  );
  return getTaskDetail(assignment.task_id);
}

export function failAssignment(assignmentId: string) {
  bootstrapRoutingEngine();
  const db = getDb();
  const assignment = db
    .prepare("SELECT * FROM assignments WHERE id = ?")
    .get(assignmentId) as Assignment | undefined;
  if (!assignment) throw new Error("Assignment not found");
  if (assignment.status !== "pending") {
    throw new Error("Only pending assignments can fail before work begins.");
  }

  const resolved = nowIso();
  db.prepare(
    `UPDATE assignments SET status = 'failed', resolved_at = ? WHERE id = ?`
  ).run(resolved, assignmentId);
  db.prepare(
    `UPDATE tasks SET status = 'needs_attention', active_assignment_id = NULL, updated_at = ? WHERE id = ?`
  ).run(resolved, assignment.task_id);

  const contributor = getContributor(assignment.contributor_id);
  addEvent(
    assignment.task_id,
    "assignment_failed",
    `Assignment to ${contributor.name} failed before work began.`,
    { assignment_id: assignmentId }
  );
  addEvent(
    assignment.task_id,
    "needs_attention",
    "Task needs recovery after a failed assignment.",
    { assignment_id: assignmentId }
  );
  return getTaskDetail(assignment.task_id);
}

export function markRoutingUnresolved(taskId: string) {
  bootstrapRoutingEngine();
  const pending = getPendingRouting(taskId);
  if (!pending) throw new Error("No pending routing request for this task.");
  markHungVisible(pending.id);
  return getTaskDetail(taskId);
}

export function listEligible(taskId: string) {
  const task = getDb().prepare("SELECT * FROM tasks WHERE id = ?").get(taskId) as
    | Task
    | undefined;
  if (!task) throw new Error("Task not found");
  return getEligibleContributors(task.expertise as ExpertiseArea);
}
