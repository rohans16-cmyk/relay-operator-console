# Agent session map

This document identifies the three required points from the project-specific Cursor agent session used to build Relay. Full sanitized exports live in the submission package (`agent-sessions/`); this file is the map you can read in-repo.

**Agent setup:** Cursor IDE agent (Composer), dedicated session for this project only. Stack chosen under direction: Next.js App Router + TypeScript + SQLite (`better-sqlite3`) + Tailwind. Submission artifacts were staged under a local folder; the interactive app is this repository.

**Primary session file (submission attach):** `01-relay-build-session.jsonl` / `.md`  
**Transcript id (sanitized):** `12798fde-bda6-4aa8-8eca-ff5e96d4d3c3`

---

## 1. Initial planning or decomposition

**Where in the session:** entries **1–8** of `01-relay-build-session`  
- Entry 1 = exercise prompt  
- Entries 2–3 = kickoff + scaffolding Next.js into the submission folder  
- Entries 6–8 = explicit decomposition into persistence, domain model, routing engine, APIs, then UI

**What was decided (and then implemented):**

| Decision | Why | Where it landed in code |
| --- | --- | --- |
| Product name **Relay** (not sponsor branding) | Keep the public/private repo portable and compliant | UI title, README |
| Operator console + simulated engine, not a recommender | Prompt de-emphasizes matching sophistication | `src/lib/routing-engine.ts` |
| SQLite local persistence | Survive refresh/restart; inspectable history | `src/lib/db.ts`, `data/` |
| Persist `will_hang` + `resolve_at` | Restart-safe hang vs slow distinction without telling the operator | `routing_requests` table |
| States: `routing` → `awaiting_acceptance` → `assigned` / `needs_attention` | Covers routine, unresolved, intervene, recover | `src/lib/types.ts`, task service |
| Demo scenarios (`force_fast`, `force_hang`, …) | Make non-happy paths demonstrable | create/requeue API + UI controls |
| Intervene supersedes pending routing; late results ignored | Human judgment wins over late automation | `cancelPendingRouting`, `resolveRequest` |
| Build order | Scaffold → DB/seed → engine → APIs → operator UI → docs/export | Session tool sequence |

**Planning note captured in-session:** “persistence that survives restarts is the key design choice.”

---

## 2. Most important correction or change of direction

**Where in the session:** entries **19–26** of `01-relay-build-session`  
- Entry 19: first live API exercise — dashboard seed OK, `POST /api/tasks` failed  
- Entry 21: reproduced `RangeError: Too few parameter values were provided`  
- Entries 23–26: root-cause fix and the sibling bug in cancel/requeue

**What went wrong**

Creating a task called `startRouting()`, which queried pending routing requests with a bound placeholder but **did not pass `taskId`**:

```ts
// broken
.prepare(`SELECT … WHERE task_id = ? AND status = 'pending'`).all()

// fixed
.prepare(`SELECT … WHERE task_id = ? AND status = 'pending'`).all(taskId)
```

The same mistake existed in `cancelPendingRouting` (used by intervene / requeue). Seeded dashboard reads still worked, so the bug only appeared on the interactive create path — exactly the kind of agent error verification is meant to catch.

**Change of direction:** not a product pivot. The architecture stayed the same; direction shifted from “feature complete, package for submit” back to **stop and verify correctness**, then re-run the use-case script before exporting sessions.

**Code:** `src/lib/routing-engine.ts` (`startRouting`, `cancelPendingRouting`)

**Follow-up hardening for the verification gate:** when encoding final tests as `npm run verify`, `force_fast` could still land on `needs_attention` if every eligible contributor was already `pending`/`accepted`. Demo controls `force_match` / `force_fast` were updated to ignore the busy-check so those scenarios stay deterministic (random routing still prefers free contributors).

---

## 3. Final testing and verification

**Where in the session:** entries **17** (production build) and **29–30** (post-fix HTTP verification + packaging)

**Checks performed**

1. `npm run build` — Next.js compile + typecheck succeeded (all API routes + console page).
2. `npm run dev` against `http://localhost:3000`
3. End-to-end HTTP script covering the four operating situations:

| Scenario | Result observed |
| --- | --- |
| Routine: `force_fast` → simulate accept | `routing` → `awaiting_acceptance` → `assigned` |
| Unresolved + intervene: `force_hang` → manual assign | Pending routing `superseded`; task `awaiting_acceptance`; history shows `routing_superseded` + `manual_intervention` |
| Recovery: accept path declined → requeue `force_no_match` | `needs_attention` after decline; after requeue eventually `routing_no_match` → `needs_attention` |
| Seed data | 8 contributors, 4 seeded tasks including hang + declined recovery |

**Reproduce verification locally**

```bash
npm install
npm run reset-db
npm run build
npm run dev
# then in another terminal:
npm run verify
```

`npm run verify` replays the same three interactive paths the session used for final sign-off.

---

## How this maps to the submission form

```
Session map:
- Initial planning or decomposition: 01-relay-build-session, entries 1–8
  (stack + state model + restart/intervene decisions)
- Most important correction or change of direction: 01-relay-build-session, entries 19–26
  (SQLite .all(taskId) binding fix in routing-engine)
- Final testing and verification: 01-relay-build-session, entries 17 and 29–30
  (next build + HTTP use-case script; npm run verify)
```
