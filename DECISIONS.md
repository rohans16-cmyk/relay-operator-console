# Product & technical decisions

## Assumptions

1. An “operator” is a trusted internal user; authentication is out of scope.
2. Contributor accept / decline / fail behavior is simulated from the operator console so a single person can demonstrate the full loop.
3. Expertise matching is exact area membership (one required area per task).
4. Local SQLite persistence is acceptable and preferred for inspectability during review.
5. “Routing complete” means a contributor has **accepted**. Pending assignment is still reversible.

## Tradeoffs

### Persist routing intent, not only UI pending flags
Storing `will_hang` + `resolve_at` makes restart behavior deterministic and demoable. A pure in-memory timer would lose hang/slow distinction after restart and would make the “unresolved routing” story flaky.

### Late results are ignored, not applied
When an operator intervenes, outstanding automation must not silently overwrite human judgment. History still records the late return so the operator can see what happened.

### Mark-unresolved is explicit
Because hung requests never announce themselves, the product does not auto-timeout into failure. Instead, the operator makes a judgment call. That mirrors the prompt’s requirement that operators cannot know whether a pending request is slow or stuck.

### Polling over websockets
2s polling keeps the stack small and reliable for a local demo. Realtime would be nicer, but not the focus.

### Simple matcher
The exercise de-emphasizes recommendation quality. Busy-check + random eligible pick is enough to support the operational workflow.

## Architecture

```
UI (OperatorConsole)
  └─ REST API routes (Node runtime)
       └─ tasks service
            ├─ SQLite (tasks, contributors, assignments, routing_requests, events)
            └─ routing engine (timers + restart bootstrap)
```

## What I would do next

1. Contributor-facing accept/decline surface with timeouts
2. Operator SLA timers that only *suggest* intervention (still no silent auto-fail)
3. Audit of concurrent assignment races with DB transactions / locks
4. Streaming updates and richer filters (priority, stalled-only)
