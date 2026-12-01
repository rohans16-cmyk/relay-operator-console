# Relay — Operator Task Routing Console

A small full-stack system for assigning expertise-matched tasks to contributors. An automatic routing engine proposes assignees in the background; an operator monitors state, intervenes while routing is pending, and recovers work after declines or failures.

> Product name in this repo is **Relay**. It is an exercise implementation and is not affiliated with any employer brand.

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Reset seeded data:

```bash
npm run reset-db
npm run dev
```

Stack: **Next.js (App Router) + TypeScript + SQLite (`better-sqlite3`) + Tailwind**. Persistence lives in `data/task-router.db`.

## What you can do

- See tasks with **age since created**, expertise, assignee, and operational state
- **Create a task** and submit it for background routing
- **Intervene** with a manual assignment while routing is still pending
- **Recover** after decline / failure / no-match by re-queueing or assigning manually
- Inspect **event history** and routing-request records for a task
- Use **demo scenario controls** (`force_hang`, `force_fast`, etc.) to demonstrate non-happy paths reliably

## Task states

| State | Meaning |
| --- | --- |
| `routing` | Waiting on a routing request (may be slow or stuck) |
| `awaiting_acceptance` | One active pending assignee; contributor has not accepted yet |
| `assigned` | Contributor accepted; routing is complete for this task |
| `needs_attention` | No match, declined, failed, or operator marked routing unresolved |

Constraint: **at most one active assignee** per task. Acceptance finishes routing for that task.

## Routing engine simulation

Submitting / re-queueing starts a background routing request:

- Normal latency: **5–20 seconds**
- **20%** of `random` requests **never return** (no error callback)
- Matching rule: contributors whose expertise includes the task area and who are not already on a `pending`/`accepted` assignment; pick randomly among free matches
- Demo scenarios: `force_match`, `force_no_match`, `force_hang`, `force_fast`

Important persistence choice: each request stores `will_hang` and `resolve_at` in SQLite. After a process restart, non-hanging requests resume (or resolve immediately if due). Hanging requests stay pending forever until the operator intervenes or marks them unresolved.

## Concurrent / restart behavior (visible choices)

1. **Intervene while routing is pending**  
   Pending routing is marked `superseded`. If that request later “returns,” the result is **ignored** and recorded in history as `routing_late_ignored`.

2. **Several tasks routing at once**  
   Supported. Each task owns its own request timers; the UI polls every 2s.

3. **Refresh / restart while work is active**  
   UI state is ephemeral; **DB state is source of truth**. Server bootstrap re-attaches timers for pending non-hang requests.

4. **Unresolved routing**  
   Operators cannot distinguish slow vs hung from the pending state alone. They can wait, intervene, re-queue, or use **Mark routing unresolved** as an explicit judgment call (moves task to `needs_attention`).

## Seed data

Eight contributors across finance, healthcare, data analysis, operations, and legal. Four seeded tasks cover:

- declined assignment needing recovery
- unresolved / hanging routing on a live task
- awaiting acceptance
- accepted / complete

## Intentional omissions

- No auth / multi-operator presence
- No real contributor client app (accept/decline/fail are operator-facing simulations)
- No sophisticated ranking / load balancing beyond busy-check + random pick
- No websockets (polling is enough for the exercise)
- No production deployment, observability stack, or SLA policy automation
- No public remote repository naming the exercise sponsor

## Design notes

See `DECISIONS.md` for assumptions, tradeoffs, and architecture rationale.
