import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { v4 as uuid } from "uuid";
import type {
  Assignment,
  Contributor,
  ExpertiseArea,
  EventRecord,
  Priority,
  RoutingRequest,
  RoutingScenario,
  Task,
  TaskStatus,
} from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "task-router.db");

let dbInstance: Database.Database | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  ensureDir();
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  seedIfEmpty(db);
  dbInstance = db;
  return db;
}

function migrate(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS contributors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      expertise TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      expertise TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      active_assignment_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS routing_requests (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      status TEXT NOT NULL,
      scenario TEXT NOT NULL,
      will_hang INTEGER NOT NULL,
      resolve_at TEXT,
      outcome TEXT,
      selected_contributor_id TEXT,
      eligible_contributor_ids TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (task_id) REFERENCES tasks(id)
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      contributor_id TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      routing_request_id TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (task_id) REFERENCES tasks(id),
      FOREIGN KEY (contributor_id) REFERENCES contributors(id)
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id)
    );
  `);
}

function seedIfEmpty(db: Database.Database) {
  const count = db.prepare("SELECT COUNT(*) AS c FROM contributors").get() as {
    c: number;
  };
  if (count.c > 0) return;

  const now = new Date().toISOString();

  const contributors: Array<{
    name: string;
    expertise: ExpertiseArea[];
  }> = [
    { name: "Ava Chen", expertise: ["finance", "data_analysis"] },
    { name: "Marcus Webb", expertise: ["healthcare", "operations"] },
    { name: "Priya Nair", expertise: ["data_analysis", "operations"] },
    { name: "Jordan Lee", expertise: ["finance", "legal"] },
    { name: "Sofia Alvarez", expertise: ["healthcare", "finance"] },
    { name: "Sam Okonkwo", expertise: ["operations"] },
    { name: "Nina Patel", expertise: ["legal", "healthcare"] },
    { name: "Chris Dalton", expertise: ["data_analysis"] },
  ];

  const insertContributor = db.prepare(
    `INSERT INTO contributors (id, name, expertise, created_at)
     VALUES (@id, @name, @expertise, @created_at)`
  );

  for (const c of contributors) {
    insertContributor.run({
      id: uuid(),
      name: c.name,
      expertise: JSON.stringify(c.expertise),
      created_at: now,
    });
  }

  const seedTasks: Array<{
    title: string;
    description: string;
    expertise: ExpertiseArea;
    priority: Priority;
    status: TaskStatus;
    ageMinutes: number;
  }> = [
    {
      title: "Review quarterly burn vs runway",
      description:
        "Finance needs a contributor to sanity-check burn assumptions before board prep.",
      expertise: "finance",
      priority: "high",
      status: "needs_attention",
      ageMinutes: 95,
    },
    {
      title: "Label clinic intake transcripts",
      description:
        "Healthcare SME review of de-identified intake notes for model evaluation.",
      expertise: "healthcare",
      priority: "normal",
      status: "routing",
      ageMinutes: 2,
    },
    {
      title: "Validate cohort funnel metrics",
      description:
        "Data analysis help reconciling weekly activation numbers with warehouse exports.",
      expertise: "data_analysis",
      priority: "normal",
      status: "awaiting_acceptance",
      ageMinutes: 18,
    },
    {
      title: "Map vendor onboarding checklist",
      description:
        "Operations contributor to tighten handoffs between sourcing and compliance.",
      expertise: "operations",
      priority: "normal",
      status: "assigned",
      ageMinutes: 140,
    },
  ];

  const insertTask = db.prepare(
    `INSERT INTO tasks
      (id, title, description, expertise, priority, status, active_assignment_id, created_at, updated_at)
     VALUES
      (@id, @title, @description, @expertise, @priority, @status, @active_assignment_id, @created_at, @updated_at)`
  );
  const insertEvent = db.prepare(
    `INSERT INTO events (id, task_id, type, message, metadata, created_at)
     VALUES (@id, @task_id, @type, @message, @metadata, @created_at)`
  );
  const insertAssignment = db.prepare(
    `INSERT INTO assignments
      (id, task_id, contributor_id, source, status, routing_request_id, created_at, resolved_at)
     VALUES
      (@id, @task_id, @contributor_id, @source, @status, @routing_request_id, @created_at, @resolved_at)`
  );
  const insertRouting = db.prepare(
    `INSERT INTO routing_requests
      (id, task_id, status, scenario, will_hang, resolve_at, outcome, selected_contributor_id, eligible_contributor_ids, started_at, completed_at)
     VALUES
      (@id, @task_id, @status, @scenario, @will_hang, @resolve_at, @outcome, @selected_contributor_id, @eligible_contributor_ids, @started_at, @completed_at)`
  );

  const allContributors = db
    .prepare("SELECT * FROM contributors")
    .all() as Array<Contributor & { expertise: string }>;

  const findByExpertise = (area: ExpertiseArea) =>
    allContributors.filter((c) =>
      (JSON.parse(c.expertise) as ExpertiseArea[]).includes(area)
    );

  for (const seed of seedTasks) {
    const created = new Date(Date.now() - seed.ageMinutes * 60_000).toISOString();
    const taskId = uuid();

    insertTask.run({
      id: taskId,
      title: seed.title,
      description: seed.description,
      expertise: seed.expertise,
      priority: seed.priority,
      status: seed.status,
      active_assignment_id: null,
      created_at: created,
      updated_at: created,
    });

    insertEvent.run({
      id: uuid(),
      task_id: taskId,
      type: "task_created",
      message: "Task seeded into the operator console.",
      metadata: null,
      created_at: created,
    });

    if (seed.status === "needs_attention") {
      const declinedAt = new Date(
        Date.now() - (seed.ageMinutes - 20) * 60_000
      ).toISOString();
      const eligible = findByExpertise(seed.expertise);
      const declinedContributor = eligible[0];
      const assignmentId = uuid();
      const routingId = uuid();

      insertRouting.run({
        id: routingId,
        task_id: taskId,
        status: "completed",
        scenario: "force_match",
        will_hang: 0,
        resolve_at: declinedAt,
        outcome: "match",
        selected_contributor_id: declinedContributor.id,
        eligible_contributor_ids: JSON.stringify(eligible.map((c) => c.id)),
        started_at: created,
        completed_at: declinedAt,
      });

      insertAssignment.run({
        id: assignmentId,
        task_id: taskId,
        contributor_id: declinedContributor.id,
        source: "routing",
        status: "declined",
        routing_request_id: routingId,
        created_at: declinedAt,
        resolved_at: new Date(
          Date.now() - (seed.ageMinutes - 10) * 60_000
        ).toISOString(),
      });

      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "routing_matched",
        message: `Routing matched ${declinedContributor.name}.`,
        metadata: JSON.stringify({ contributor_id: declinedContributor.id }),
        created_at: declinedAt,
      });
      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "assignment_declined",
        message: `${declinedContributor.name} declined the assignment.`,
        metadata: JSON.stringify({ assignment_id: assignmentId }),
        created_at: new Date(
          Date.now() - (seed.ageMinutes - 10) * 60_000
        ).toISOString(),
      });
      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "needs_attention",
        message: "Task needs operator recovery after a declined assignment.",
        metadata: null,
        created_at: new Date(
          Date.now() - (seed.ageMinutes - 10) * 60_000
        ).toISOString(),
      });
    }

    if (seed.status === "routing") {
      const eligible = findByExpertise(seed.expertise);
      insertRouting.run({
        id: uuid(),
        task_id: taskId,
        status: "pending",
        scenario: "force_hang",
        will_hang: 1,
        resolve_at: null,
        outcome: null,
        selected_contributor_id: null,
        eligible_contributor_ids: JSON.stringify(eligible.map((c) => c.id)),
        started_at: created,
        completed_at: null,
      });
      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "routing_started",
        message:
          "Routing request started (seeded as an unresolved / hanging request).",
        metadata: JSON.stringify({ scenario: "force_hang" }),
        created_at: created,
      });
    }

    if (seed.status === "awaiting_acceptance") {
      const eligible = findByExpertise(seed.expertise);
      const contributor = eligible[0];
      const matchedAt = new Date(
        Date.now() - (seed.ageMinutes - 5) * 60_000
      ).toISOString();
      const routingId = uuid();
      const assignmentId = uuid();

      insertRouting.run({
        id: routingId,
        task_id: taskId,
        status: "completed",
        scenario: "force_match",
        will_hang: 0,
        resolve_at: matchedAt,
        outcome: "match",
        selected_contributor_id: contributor.id,
        eligible_contributor_ids: JSON.stringify(eligible.map((c) => c.id)),
        started_at: created,
        completed_at: matchedAt,
      });
      insertAssignment.run({
        id: assignmentId,
        task_id: taskId,
        contributor_id: contributor.id,
        source: "routing",
        status: "pending",
        routing_request_id: routingId,
        created_at: matchedAt,
        resolved_at: null,
      });
      db.prepare(
        "UPDATE tasks SET active_assignment_id = ?, updated_at = ? WHERE id = ?"
      ).run(assignmentId, matchedAt, taskId);

      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "routing_started",
        message: "Routing request started.",
        metadata: null,
        created_at: created,
      });
      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "routing_matched",
        message: `Routing matched ${contributor.name}. Waiting for acceptance.`,
        metadata: JSON.stringify({ contributor_id: contributor.id }),
        created_at: matchedAt,
      });
    }

    if (seed.status === "assigned") {
      const eligible = findByExpertise(seed.expertise);
      const contributor = eligible[0];
      const matchedAt = new Date(
        Date.now() - (seed.ageMinutes - 30) * 60_000
      ).toISOString();
      const acceptedAt = new Date(
        Date.now() - (seed.ageMinutes - 20) * 60_000
      ).toISOString();
      const routingId = uuid();
      const assignmentId = uuid();

      insertRouting.run({
        id: routingId,
        task_id: taskId,
        status: "completed",
        scenario: "force_match",
        will_hang: 0,
        resolve_at: matchedAt,
        outcome: "match",
        selected_contributor_id: contributor.id,
        eligible_contributor_ids: JSON.stringify(eligible.map((c) => c.id)),
        started_at: created,
        completed_at: matchedAt,
      });
      insertAssignment.run({
        id: assignmentId,
        task_id: taskId,
        contributor_id: contributor.id,
        source: "routing",
        status: "accepted",
        routing_request_id: routingId,
        created_at: matchedAt,
        resolved_at: acceptedAt,
      });
      db.prepare(
        "UPDATE tasks SET active_assignment_id = ?, updated_at = ? WHERE id = ?"
      ).run(assignmentId, acceptedAt, taskId);

      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "routing_matched",
        message: `Routing matched ${contributor.name}.`,
        metadata: JSON.stringify({ contributor_id: contributor.id }),
        created_at: matchedAt,
      });
      insertEvent.run({
        id: uuid(),
        task_id: taskId,
        type: "assignment_accepted",
        message: `${contributor.name} accepted. Routing complete for this task.`,
        metadata: JSON.stringify({ assignment_id: assignmentId }),
        created_at: acceptedAt,
      });
    }
  }
}

export function parseContributor(row: Contributor & { expertise: string }): Contributor {
  return {
    ...row,
    expertise: JSON.parse(row.expertise) as ExpertiseArea[],
  };
}

export function nowIso() {
  return new Date().toISOString();
}

export function addEvent(
  taskId: string,
  type: string,
  message: string,
  metadata?: Record<string, unknown>
) {
  const db = getDb();
  db.prepare(
    `INSERT INTO events (id, task_id, type, message, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    uuid(),
    taskId,
    type,
    message,
    metadata ? JSON.stringify(metadata) : null,
    nowIso()
  );
}

export type {
  Assignment,
  Contributor,
  EventRecord,
  RoutingRequest,
  RoutingScenario,
  Task,
};
