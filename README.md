# Relay — Operator Task Routing Console

Relay helps coordinate work across people and automation. Research and operations teams often need contributors with specific knowledge; doing that well means routing tasks automatically while giving operators the context and control to handle cases that do not go as planned.

This repository is a small **full-stack system that assigns tasks to people who work on them**, with a simulated routing engine and an operator console you can run locally and interact with in the browser.

## The challenge

Each task requires an area of expertise. Each contributor has one or more areas of expertise. An automatic routing engine tries to make assignments, while an operator monitors the system and intervenes when necessary.

### What the operator can do

- **See tasks** with their time since created, contributors, and the current state of the operation
- **Create a task** and submit it for assignment
- **Intervene** in an assignment whenever they want
- **Recover** a task from an assignment that failed or was declined
- **Inspect history** to understand what happened
- Work against a **seeded** set of tasks and contributors (finance, healthcare, data analysis, operations, legal)

### Constraints

- Each task can have **at most one active assignee**
- Once a contributor **accepts** an assignment, routing for that task is complete

## How routing behaves

Submitting a task starts a routing request in the background. The engine receives the task and the contributors whose areas of expertise match it.

| Behavior | Implementation |
| --- | --- |
| Latency | A routing request normally takes **5–20 seconds** to return |
| Outcome | When it returns, it selects one eligible contributor **or** reports that no match was found |
| Hang rate | **~20%** of random routing requests **never return** — no error, no “stuck” announcement; they simply remain unresolved |
| Operator visibility | The operator **cannot know** whether a particular pending request is slow or will never return |
| Matching | Simple expertise intersection + busy-check + random pick among free matches (recommendation sophistication is not the focus) |
| Demo controls | Scenarios such as `force_fast`, `force_match`, `force_no_match`, and `force_hang` make behavior easy to test |

Several tasks may be routed around the same time. An operator may intervene while routing is still pending, and the application may be refreshed or restarted while work is active.

### Visible product decisions for those situations

1. **Intervene while routing is pending** — the outstanding request is marked `superseded`. If it returns later, the result is **ignored** and recorded in history (`routing_late_ignored`).
2. **Concurrent routing** — supported; each task has its own request lifecycle; the UI polls every 2 seconds.
3. **Refresh / restart** — SQLite is the source of truth. Pending non-hang requests store `resolve_at` and resume after process restart. Hang requests stay pending until the operator intervenes or marks them unresolved.
4. **Unresolved routing** — operators can wait, manually assign, re-queue, or use **Mark routing unresolved** as an explicit judgment call (there is no silent auto-timeout that pretends the engine reported failure).

## Use cases covered

| Use case | How to try it in the UI |
| --- | --- |
| **Routine assignment** | Create a task with **Force fast match** → wait for assignee → **Simulate accept** |
| **Unresolved routing** | Create with **Force hang forever**, or open the seeded hanging clinic task |
| **Human intervention** | While status is `routing`, **Assign manually** (pending routing is superseded) |
| **Recovery** | Open the seeded declined finance task, or **Simulate decline/fail** then **Re-queue** / assign manually |

These situations describe the operating environment. The implementation makes deliberate product and technical choices (documented below and in `DECISIONS.md`) rather than claiming production completeness.

## Run it (interactive)

### Requirements

- Node.js 20+ recommended
- npm

### Start the console

```bash
git clone https://github.com/rohans16-cmyk/relay-operator-console.git
cd relay-operator-console
npm install
npm run dev
```

Open **[http://localhost:3000](http://localhost:3000)**.

Reset seeded data:

```bash
npm run reset-db
npm run dev
```

### Stack

- **Next.js** (App Router) + TypeScript
- **SQLite** via `better-sqlite3` (`data/task-router.db`)
- **Tailwind CSS** for the operator UI

Local persistence is intentional: you can restart the server, refresh the browser, and keep task/routing history.

## Task states

| State | Meaning |
| --- | --- |
| `routing` | Waiting on a routing request (may be slow or stuck) |
| `awaiting_acceptance` | One active pending assignee; not accepted yet |
| `assigned` | Contributor accepted; routing complete for this task |
| `needs_attention` | No match, declined, failed, or operator marked routing unresolved |

## Project layout

```
src/
  app/                 # UI shell + API routes
  components/          # Operator console
  lib/
    db.ts              # SQLite schema, seed data
    routing-engine.ts  # Simulated engine + restart bootstrap
    tasks.ts           # Operator actions
    types.ts           # Domain types
DECISIONS.md           # Assumptions, tradeoffs, omissions
```

## Agent session map

The required session map (initial planning, most important correction, final verification) is documented in [`docs/SESSION-MAP.md`](./docs/SESSION-MAP.md).

Reproduce the final verification gate:

```bash
npm run dev   # terminal 1
npm run verify  # terminal 2
```

## Intentional omissions

An incomplete but coherent product was preferred over a large fragile one. Left out on purpose:

- Authentication / multi-operator presence
- A real contributor-facing client (accept / decline / fail are simulated in the operator UI)
- Sophisticated ranking or load-balancing beyond busy-check + random eligible pick
- WebSockets (2s polling is enough for the demo)
- Production deployment, observability stack, or automated SLA failure policies

## What I would work on next

1. Contributor-facing accept/decline surface with timeouts
2. Operator SLA *suggestions* that still avoid silent auto-fail of hung requests
3. Stronger DB transaction locking around concurrent assignment races
4. Streaming updates and richer filters (priority, stalled-only)

## License

Private exercise / portfolio code unless otherwise noted. Not affiliated with any employer brand.
