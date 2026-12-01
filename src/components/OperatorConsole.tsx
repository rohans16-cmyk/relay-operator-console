"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  Contributor,
  DashboardData,
  ExpertiseArea,
  Priority,
  RoutingScenario,
  TaskDetail,
} from "@/lib/types";
import { EXPERTISE_AREAS } from "@/lib/types";
import { formatAge, formatExpertise, formatStatus, formatTime } from "@/lib/format";

type TaskRow = DashboardData["tasks"][number];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

export default function OperatorConsole() {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expertise, setExpertise] = useState<ExpertiseArea>("finance");
  const [priority, setPriority] = useState<Priority>("normal");
  const [scenario, setScenario] = useState<RoutingScenario>("random");
  const [manualContributorId, setManualContributorId] = useState("");
  const [requeueScenario, setRequeueScenario] =
    useState<RoutingScenario>("random");

  const refresh = useCallback(async () => {
    try {
      const data = await api<DashboardData>("/api/dashboard");
      setDashboard(data);
      setError(null);
      if (!selectedId && data.tasks.length > 0) {
        setSelectedId(data.tasks[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    }
  }, [selectedId]);

  const refreshDetail = useCallback(async (id: string) => {
    try {
      const data = await api<TaskDetail>(`/api/tasks/${id}`);
      setDetail(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load task");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = setInterval(() => void refresh(), 2000);
    return () => clearInterval(poll);
  }, [refresh]);

  useEffect(() => {
    if (!selectedId) return;
    void refreshDetail(selectedId);
    const poll = setInterval(() => void refreshDetail(selectedId), 2000);
    return () => clearInterval(poll);
  }, [selectedId, refreshDetail]);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const contributorsById = useMemo(() => {
    const map = new Map<string, Contributor>();
    dashboard?.contributors.forEach((c) => map.set(c.id, c));
    return map;
  }, [dashboard]);

  const liveAge = useCallback(
    (task: TaskRow) => {
      void tick;
      return Math.max(
        0,
        Math.floor((Date.now() - new Date(task.created_at).getTime()) / 1000)
      );
    },
    [tick]
  );

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh();
      if (selectedId) await refreshDetail(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  async function createTask(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      const created = await api<TaskDetail>("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          expertise,
          priority,
          scenario,
        }),
      });
      setTitle("");
      setDescription("");
      setScenario("random");
      setSelectedId(created.id);
      setDetail(created);
    });
  }

  const eligibleForManual = useMemo(() => {
    if (!detail || !dashboard) return [];
    return dashboard.contributors.filter((c) =>
      c.expertise.includes(detail.expertise)
    );
  }, [detail, dashboard]);

  useEffect(() => {
    if (eligibleForManual.length === 0) {
      setManualContributorId("");
      return;
    }
    if (!eligibleForManual.some((c) => c.id === manualContributorId)) {
      setManualContributorId(eligibleForManual[0].id);
    }
  }, [eligibleForManual, manualContributorId]);

  return (
    <div className="mx-auto flex min-h-screen max-w-[1400px] flex-col gap-5 px-4 py-6 md:px-8">
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="mono text-xs uppercase tracking-[0.18em] text-[var(--muted)]">
            Operator console
          </p>
          <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold tracking-tight text-[var(--ink)] md:text-5xl">
            Relay
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--muted)] md:text-base">
            Route expertise-matched work to contributors. Watch pending
            routing, intervene when needed, and recover from declines or
            failures — without pretending the engine is always honest about
            being stuck.
          </p>
        </div>
        <div className="panel rounded-xl px-4 py-3 text-sm text-[var(--muted)]">
          <div className="mono text-xs uppercase tracking-wider">Live</div>
          <div className="mt-1 text-[var(--ink)]">
            {dashboard ? `${dashboard.tasks.length} tasks` : "Loading…"}
            {dashboard ? ` · ${dashboard.contributors.length} contributors` : ""}
          </div>
          <div className="mono mt-1 text-xs">poll 2s · local SQLite</div>
        </div>
      </header>

      {error ? (
        <div className="rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          {error}
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)_360px]">
        <section className="panel rounded-2xl p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            Create task
          </h2>
          <form className="mt-3 space-y-3" onSubmit={createTask}>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--muted)]">Title</span>
              <input
                className="w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="e.g. Audit reimbursement codes"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--muted)]">Description</span>
              <textarea
                className="min-h-[88px] w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-[var(--muted)]">Expertise</span>
                <select
                  className="w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 capitalize"
                  value={expertise}
                  onChange={(e) =>
                    setExpertise(e.target.value as ExpertiseArea)
                  }
                >
                  {EXPERTISE_AREAS.map((area) => (
                    <option key={area} value={area}>
                      {formatExpertise(area)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-[var(--muted)]">Priority</span>
                <select
                  className="w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                >
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--muted)]">
                Routing scenario (demo control)
              </span>
              <select
                className="w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2"
                value={scenario}
                onChange={(e) =>
                  setScenario(e.target.value as RoutingScenario)
                }
              >
                <option value="random">Random (5–20s, 20% hang)</option>
                <option value="force_fast">Force fast match (~2s)</option>
                <option value="force_match">Force match (5–20s)</option>
                <option value="force_no_match">Force no match</option>
                <option value="force_hang">Force hang forever</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              Submit for assignment
            </button>
          </form>

          <div className="mt-6">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
              Contributors
            </h3>
            <ul className="mt-2 max-h-64 space-y-2 overflow-auto pr-1">
              {(dashboard?.contributors ?? []).map((c) => (
                <li
                  key={c.id}
                  className="rounded-lg border border-[var(--line)] bg-white/70 px-3 py-2"
                >
                  <div className="text-sm font-medium">{c.name}</div>
                  <div className="mono mt-1 text-[11px] capitalize text-[var(--muted)]">
                    {c.expertise.map(formatExpertise).join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="panel overflow-hidden rounded-2xl">
          <div className="border-b border-[var(--line)] px-4 py-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
              Tasks
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
                <tr className="border-b border-[var(--line)]">
                  <th className="px-4 py-2 font-medium">Task</th>
                  <th className="px-3 py-2 font-medium">Age</th>
                  <th className="px-3 py-2 font-medium">State</th>
                  <th className="px-3 py-2 font-medium">Assignee</th>
                </tr>
              </thead>
              <tbody>
                {(dashboard?.tasks ?? []).map((task) => {
                  const assignee = task.active_assignment?.contributor?.name;
                  return (
                    <tr
                      key={task.id}
                      className={`task-row cursor-pointer border-b border-[var(--line)]/70 ${
                        selectedId === task.id ? "active" : ""
                      }`}
                      onClick={() => setSelectedId(task.id)}
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium leading-snug">
                          {task.priority === "high" ? (
                            <span className="mr-2 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-800">
                              High
                            </span>
                          ) : null}
                          {task.title}
                        </div>
                        <div className="mono mt-1 text-[11px] capitalize text-[var(--muted)]">
                          {formatExpertise(task.expertise)}
                        </div>
                      </td>
                      <td className="mono px-3 py-3 align-top text-[var(--muted)]">
                        {formatAge(liveAge(task))}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <span className={`status-pill status-${task.status}`}>
                          {task.status === "routing" ? (
                            <span className="pulse-dot" />
                          ) : null}
                          {formatStatus(task.status)}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top text-[var(--muted)]">
                        {assignee ??
                          (task.pending_routing ? "routing…" : "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!dashboard ? (
              <div className="px-4 py-8 text-sm text-[var(--muted)]">
                Loading…
              </div>
            ) : null}
          </div>
        </section>

        <section className="panel rounded-2xl p-4">
          {!detail ? (
            <p className="text-sm text-[var(--muted)]">Select a task.</p>
          ) : (
            <div className="space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`status-pill status-${detail.status}`}>
                    {detail.status === "routing" ? (
                      <span className="pulse-dot" />
                    ) : null}
                    {formatStatus(detail.status)}
                  </span>
                  {detail.priority === "high" ? (
                    <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-800">
                      High
                    </span>
                  ) : null}
                </div>
                <h2 className="mt-2 text-xl font-semibold leading-snug">
                  {detail.title}
                </h2>
                <p className="mt-2 text-sm text-[var(--muted)]">
                  {detail.description}
                </p>
                <p className="mono mt-2 text-[11px] capitalize text-[var(--muted)]">
                  {formatExpertise(detail.expertise)} · created{" "}
                  {formatTime(detail.created_at)}
                </p>
              </div>

              {detail.pending_routing ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-3 text-sm text-blue-950">
                  <div className="font-semibold">Routing pending</div>
                  <p className="mt-1 text-blue-900/80">
                    Started {formatTime(detail.pending_routing.started_at)}.
                    The console cannot tell whether this request is slow or
                    will never return.
                  </p>
                  <p className="mono mt-2 text-[11px]">
                    scenario={detail.pending_routing.scenario}
                    {detail.pending_routing.resolve_at
                      ? ` · resolve_at persisted`
                      : " · no resolve_at (hang)"}
                  </p>
                </div>
              ) : null}

              {detail.active_assignment ? (
                <div className="rounded-xl border border-[var(--line)] bg-white px-3 py-3 text-sm">
                  <div className="font-semibold">
                    Active assignment · {detail.active_assignment.status}
                  </div>
                  <p className="mt-1 text-[var(--muted)]">
                    {detail.active_assignment.contributor.name} via{" "}
                    {detail.active_assignment.source}
                  </p>
                  {detail.active_assignment.status === "pending" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        disabled={busy}
                        className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                        onClick={() =>
                          run(async () => {
                            await api(
                              `/api/assignments/${detail.active_assignment!.id}/accept`,
                              { method: "POST" }
                            );
                          })
                        }
                      >
                        Simulate accept
                      </button>
                      <button
                        disabled={busy}
                        className="rounded-lg border border-[var(--line)] bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                        onClick={() =>
                          run(async () => {
                            await api(
                              `/api/assignments/${detail.active_assignment!.id}/decline`,
                              { method: "POST" }
                            );
                          })
                        }
                      >
                        Simulate decline
                      </button>
                      <button
                        disabled={busy}
                        className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-900 disabled:opacity-60"
                        onClick={() =>
                          run(async () => {
                            await api(
                              `/api/assignments/${detail.active_assignment!.id}/fail`,
                              { method: "POST" }
                            );
                          })
                        }
                      >
                        Simulate fail
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {detail.status !== "assigned" ? (
                <div className="space-y-3 rounded-xl border border-[var(--line)] bg-white px-3 py-3">
                  <div className="text-sm font-semibold">Intervene / recover</div>
                  <div className="space-y-2">
                    <label className="block text-xs text-[var(--muted)]">
                      Manual assign (supersedes pending routing)
                      <select
                        className="mt-1 w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-sm"
                        value={manualContributorId}
                        onChange={(e) => setManualContributorId(e.target.value)}
                      >
                        {eligibleForManual.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      disabled={busy || !manualContributorId}
                      className="w-full rounded-lg bg-[var(--ink)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                      onClick={() =>
                        run(async () => {
                          await api(`/api/tasks/${detail.id}/intervene`, {
                            method: "POST",
                            body: JSON.stringify({
                              contributor_id: manualContributorId,
                            }),
                          });
                        })
                      }
                    >
                      Assign manually
                    </button>
                  </div>

                  <div className="border-t border-[var(--line)] pt-3">
                    <label className="block text-xs text-[var(--muted)]">
                      Re-queue routing
                      <select
                        className="mt-1 w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-sm"
                        value={requeueScenario}
                        onChange={(e) =>
                          setRequeueScenario(e.target.value as RoutingScenario)
                        }
                      >
                        <option value="random">Random</option>
                        <option value="force_fast">Force fast</option>
                        <option value="force_match">Force match</option>
                        <option value="force_no_match">Force no match</option>
                        <option value="force_hang">Force hang</option>
                      </select>
                    </label>
                    <button
                      disabled={busy}
                      className="mt-2 w-full rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold disabled:opacity-60"
                      onClick={() =>
                        run(async () => {
                          await api(`/api/tasks/${detail.id}/requeue`, {
                            method: "POST",
                            body: JSON.stringify({ scenario: requeueScenario }),
                          });
                        })
                      }
                    >
                      Re-queue for routing
                    </button>
                  </div>

                  {detail.pending_routing ? (
                    <button
                      disabled={busy}
                      className="w-full rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-900 disabled:opacity-60"
                      onClick={() =>
                        run(async () => {
                          await api(
                            `/api/tasks/${detail.id}/mark-unresolved`,
                            { method: "POST" }
                          );
                        })
                      }
                    >
                      Operator judgment: mark routing unresolved
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl border border-green-200 bg-green-50 px-3 py-3 text-sm text-green-950">
                  Routing complete. Accepted assignee is locked for this task.
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
                  History
                </h3>
                <ol className="mt-2 max-h-72 space-y-2 overflow-auto pr-1">
                  {detail.events.map((event) => (
                    <li
                      key={event.id}
                      className="rounded-lg border border-[var(--line)] bg-white/80 px-3 py-2"
                    >
                      <div className="mono text-[10px] uppercase tracking-wide text-[var(--muted)]">
                        {event.type} · {formatTime(event.created_at)}
                      </div>
                      <div className="mt-1 text-sm">{event.message}</div>
                    </li>
                  ))}
                </ol>
              </div>

              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Routing requests
                </h3>
                <ul className="mt-2 space-y-2">
                  {detail.routing_requests.map((req) => (
                    <li
                      key={req.id}
                      className="mono rounded-lg border border-[var(--line)] bg-white/80 px-3 py-2 text-[11px] text-[var(--muted)]"
                    >
                      <div>
                        {req.status}
                        {req.outcome ? ` / ${req.outcome}` : ""} ·{" "}
                        {req.scenario}
                      </div>
                      <div>
                        started {formatTime(req.started_at)}
                        {req.completed_at
                          ? ` · done ${formatTime(req.completed_at)}`
                          : ""}
                      </div>
                      {req.selected_contributor_id ? (
                        <div>
                          matched{" "}
                          {contributorsById.get(req.selected_contributor_id)
                            ?.name ?? req.selected_contributor_id}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
