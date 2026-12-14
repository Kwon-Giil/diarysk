import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  PenLine,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { AccountPanel } from "@/components/account-panel";
import {
  completeTask,
  createPlan,
  createTask,
  deletePlan,
  deleteTask,
  getPlanDetail,
  listPlans,
  revertTask,
  saveReflection,
  updatePlan,
  updateTask,
  type Execution,
  type Plan,
  type Reflection,
  type Revision,
  type Task,
} from "@/lib/pds";

const DESK_KEY = "pds-desk";
const DEFAULT_DESK = "desk-self";
const NOTICE =
  "로그인한 본인 계정의 계획·할 일·회고만 조회·수정할 수 있습니다. 회고 내용은 민감 정보로 관리됩니다.";

const MARK_LABEL: Record<Task["progressMark"], string> = {
  empty: "아예 안 함",
  half_a: "A만 절반",
  half_mine: "내 작업만 절반",
  ai_draft: "AI 초안만 있고 입력은 안 함",
  done: "완료",
};

const STATUS_LABEL: Record<Task["status"], string> = {
  todo: "할 일",
  doing: "진행",
  done: "완료",
};

type Detail = Awaited<ReturnType<typeof getPlanDetail>>;

type TaskDraft = {
  title: string;
  taskDate: string;
  deadline: string;
  deadlineNull: boolean;
  priority: string;
  tags: string;
  expected: string;
  expectedNull: boolean;
  note: string;
  noteMode: "null" | "empty" | "text";
  status: Task["status"];
  progressMark: Task["progressMark"];
};

function today() {
  return new Date().toISOString().slice(0, 10);
}

function blankTask(): TaskDraft {
  return {
    title: "",
    taskDate: today(),
    deadline: "",
    deadlineNull: true,
    priority: "2",
    tags: "",
    expected: "",
    expectedNull: true,
    note: "",
    noteMode: "null",
    status: "todo",
    progressMark: "empty",
  };
}

function draftFromTask(task: Task): TaskDraft {
  return {
    title: task.title,
    taskDate: task.taskDate,
    deadline: task.deadline ?? "",
    deadlineNull: task.deadline === null,
    priority: task.priority,
    tags: task.tags.join(", "),
    expected: task.expectedMinutes === null ? "" : String(task.expectedMinutes),
    expectedNull: task.expectedMinutes === null,
    note: task.note ?? "",
    noteMode: task.note === null ? "null" : task.note === "" ? "empty" : "text",
    status: task.status,
    progressMark: task.progressMark,
  };
}

function shown(value: string | null) {
  if (value === null) return "null";
  if (value === "") return "빈 문자열";
  return value;
}

function shownNum(value: number | null) {
  if (value === null) return "null";
  return String(value);
}

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function planKey(id: string) {
  return `PDS-${id.replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

function when(stamp: string) {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return stamp;
  return new Intl.DateTimeFormat("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function DiaryApp() {
  const [desk, setDesk] = useState(DEFAULT_DESK);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailPending, setDetailPending] = useState(false);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [sort, setSort] = useState<
    "task_date" | "priority" | "deadline" | "expected_minutes" | "title" | "status" | "id"
  >("priority");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [editingPlan, setEditingPlan] = useState(false);
  const [taskEditor, setTaskEditor] = useState<"new" | string | null>(null);
  const [taskDraft, setTaskDraft] = useState<TaskDraft>(blankTask());
  const [actualMinutes, setActualMinutes] = useState(25);
  const [syncing, setSyncing] = useState(false);
  const inflight = useRef(new Set<string>());
  const completeKeys = useRef<Record<string, string>>({});
  const ticket = useRef(0);
  const skipFetch = useRef<string | null>(null);
  const toastTicket = useRef(0);

  useEffect(() => {
    const stored = localStorage.getItem(DESK_KEY);
    if (stored) setDesk(stored);
    else localStorage.setItem(DESK_KEY, DEFAULT_DESK);
  }, []);

  useEffect(() => {
    const handle = window.setTimeout(() => setQ(qInput), 280);
    return () => window.clearTimeout(handle);
  }, [qInput]);

  function say(message: string) {
    const token = ++toastTicket.current;
    setToast(message);
    window.setTimeout(() => {
      if (toastTicket.current === token) setToast("");
    }, 2800);
  }

  function commit(work: () => Promise<void>, undo: () => void) {
    const token = ++ticket.current;
    setError("");
    setSyncing(true);
    void work()
      .catch((err: unknown) => {
        if (token !== ticket.current) return;
        undo();
        setError(err instanceof Error ? err.message : "저장하지 못했습니다. 방금 화면은 되돌렸습니다.");
      })
      .finally(() => {
        if (token === ticket.current) setSyncing(false);
      });
  }

  async function settle(planId: string) {
    const token = ticket.current;
    const [rows, next] = await Promise.all([
      listPlans(),
      getPlanDetail({
        data: {
          planId,
          q,
          status: status as "" | Task["status"],
          priority: priorityFilter,
          sort,
          dir,
        },
      }),
    ]);
    if (token !== ticket.current) return;
    setPlans(rows);
    setDetail((current) => (current?.plan.id === planId ? next : current));
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listPlans()
      .then((rows) => {
        if (cancelled) return;
        setPlans(rows);
        const stored = localStorage.getItem(DESK_KEY) || DEFAULT_DESK;
        const first = rows.find((row) => row.workspaceKey === stored)?.id ?? rows[0]?.id ?? null;
        setSelectedId(first);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "불러오지 못했습니다.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    if (skipFetch.current === selectedId) {
      setDetailPending(false);
      return;
    }
    let cancelled = false;
    setDetailPending(true);
    getPlanDetail({
      data: {
        planId: selectedId,
        q,
        status: status as "" | Task["status"],
        priority: priorityFilter,
        sort,
        dir,
      },
    })
      .then((next) => {
        if (!cancelled) setDetail(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "계획을 열지 못했습니다.");
      })
      .finally(() => {
        if (!cancelled) setDetailPending(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, q, status, priorityFilter, sort, dir]);

  const mine = plans.filter((plan) => plan.workspaceKey === desk && !plan.carriedFromPlanId);
  const carried = plans.filter((plan) => plan.workspaceKey === desk && plan.carriedFromPlanId);
  const others = plans.filter((plan) => plan.workspaceKey !== desk);
  const desks = useMemo(() => {
    const keys = new Set(plans.map((plan) => plan.workspaceKey));
    keys.add(desk);
    return [...keys];
  }, [plans, desk]);

  const open = detail && detail.plan.id === selectedId ? detail : null;
  const selectedPlan = plans.find((plan) => plan.id === selectedId) ?? null;

  return (
    <main className="min-h-screen lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="space-y-4 border-line bg-rail px-3 py-4 lg:min-h-screen lg:border-r">
        <div className="px-2">
          <p className="text-xs font-semibold tracking-wide text-muted">PLAN–DO–SEE</p>
          <p className="mt-1 text-sm text-ink">계정별 보호 기록</p>
        </div>
        <AccountPanel />
        <label className="block px-2">
          <span className="text-xs font-medium text-muted">책상</span>
          <select
            className="mt-1 h-9 w-full rounded border border-line bg-bg px-2 text-sm text-ink"
            value={desk}
            onChange={(event) => {
              const next = event.target.value;
              setDesk(next);
              localStorage.setItem(DESK_KEY, next);
              const owned = plans.find((plan) => plan.workspaceKey === next);
              if (owned) setSelectedId(owned.id);
            }}
          >
            {desks.map((key) => (
              <option key={key} value={key}>
                {key === "desk-self" ? "내 책상" : key === "desk-other" ? "다른 책상" : key}
              </option>
            ))}
          </select>
        </label>

        <PlanGroup title="내 계획" plans={mine} selectedId={selectedId} onSelect={setSelectedId} />
        <PlanGroup title="회고에서 넘긴 다음 계획" plans={carried} selectedId={selectedId} onSelect={setSelectedId} />
        <PlanGroup title="다른 사람 기록" plans={others} selectedId={selectedId} onSelect={setSelectedId} />

          <NewPlanForm
            onCreate={(title) => {
              const start = today();
              const id = crypto.randomUUID();
              const plan: Plan = {
                id,
                workspaceKey: desk,
                title,
                periodStart: start,
                periodEnd: start,
                priority: "2",
                successCriteria: "",
                expectedMinutes: null,
                carriedConcentration: null,
                carriedFromPlanId: null,
                taskCount: 0,
                doneCount: 0,
              };
              const snap = { plans, selectedId, detail };
              skipFetch.current = id;
              setPlans((rows) => [...rows, plan]);
              setSelectedId(id);
              setDetail({
                plan,
                revisions: [],
                tasks: [],
                executions: [],
                reflection: null,
                sort: { field: sort, dir, tieBreak: "id" },
              });
              setEditingPlan(false);
              setTaskEditor(null);
              say("계획을 올려 두었습니다");
              commit(
                async () => {
                  await createPlan({
                    data: {
                      id,
                      workspaceKey: desk,
                      title,
                      periodStart: start,
                      periodEnd: start,
                      priority: "2",
                      successCriteria: "",
                      expectedMinutes: null,
                    },
                  });
                  if (skipFetch.current === id) skipFetch.current = null;
                  try {
                    await settle(id);
                  } catch {
                    /* already on screen */
                  }
                },
                () => {
                  if (skipFetch.current === id) skipFetch.current = null;
                  setPlans(snap.plans);
                  setSelectedId(snap.selectedId);
                  setDetail(snap.detail);
                },
              );
            }}
          />
        </aside>

        <div className="min-w-0 px-4 py-4 sm:px-6">
          <header className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
            <div>
              <p className="text-xs text-muted">백로그</p>
              <h1 className="text-xl font-semibold text-ink">계획 · 할 일 · 회고</h1>
            </div>
            <p className="max-w-md text-xs leading-relaxed text-muted">
              로그인한 본인 계정의 기록만 서버·DB(RLS)에서 격리되어 조회됩니다.
            </p>
          </header>
          {error ? (
            <p className="mb-4 rounded border border-line bg-warn px-3 py-2 text-sm text-ink" role="alert">
              {error}
            </p>
          ) : null}
          {loading && plans.length === 0 ? <p className="text-muted">기록을 불러오는 중</p> : null}
          {!open && selectedPlan ? (
            <p className="text-muted">{selectedPlan.title} 기록을 여는 중</p>
          ) : null}
          {open ? (
            <article className={"space-y-5 transition-opacity duration-200 " + (detailPending ? "opacity-70" : "opacity-100")}>
              <PlanCard
                plan={open.plan}
                revisions={open.revisions}
                editing={editingPlan}
                mine={open.plan.workspaceKey === desk}
                onEdit={() => setEditingPlan((value) => !value)}
                onDelete={() => {
                  const title = open.plan.title;
                  if (!window.confirm(`「${title}」과 그 할 일, 실행, 회고를 삭제합니다. 되돌릴 수 없습니다.`)) return;
                  const snap = { plans, selectedId, detail, editingPlan };
                  const next =
                    plans.find((row) => row.id !== open.plan.id && row.workspaceKey === desk)?.id ??
                    plans.find((row) => row.id !== open.plan.id)?.id ??
                    null;
                  setPlans((rows) => rows.filter((row) => row.id !== open.plan.id));
                  setEditingPlan(false);
                  setTaskEditor(null);
                  setSelectedId(next);
                  if (!next) setDetail(null);
                  say(`「${title}」을 치웠습니다`);
                  commit(
                    async () => {
                      await deletePlan({ data: { planId: open.plan.id } });
                    },
                    () => {
                      setPlans(snap.plans);
                      setSelectedId(snap.selectedId);
                      setDetail(snap.detail);
                      setEditingPlan(snap.editingPlan);
                    },
                  );
                }}
                onSave={(input) => {
                  const previous = open.plan;
                  const snap = { plans, detail, editingPlan };
                  const nextPlan: Plan = { ...previous, ...input };
                  const revision: Revision = {
                    id: crypto.randomUUID(),
                    revisionNo: (open.revisions[0]?.revisionNo ?? 0) + 1,
                    title: previous.title,
                    periodStart: previous.periodStart,
                    periodEnd: previous.periodEnd,
                    priority: previous.priority,
                    successCriteria: previous.successCriteria,
                    expectedMinutes: previous.expectedMinutes,
                    revisedAt: new Date().toISOString(),
                  };
                  setEditingPlan(false);
                  setDetail({ ...open, plan: nextPlan, revisions: [revision, ...open.revisions] });
                  setPlans((rows) => rows.map((row) => (row.id === nextPlan.id ? { ...row, ...nextPlan } : row)));
                  say("고친 내용을 올려 두었습니다");
                  commit(
                    async () => {
                      await updatePlan({ data: { ...input, planId: previous.id } });
                      try {
                        await settle(previous.id);
                      } catch {
                        /* already on screen */
                      }
                    },
                    () => {
                      setPlans(snap.plans);
                      setDetail(snap.detail);
                      setEditingPlan(true);
                    },
                  );
                }}
              />

              <TaskBoard
                tasks={open.tasks}
                sortLabel={`${open.sort.field} ${open.sort.dir}, 동률은 ${open.sort.tieBreak}`}
                q={qInput}
                status={status}
                priority={priorityFilter}
                sort={sort}
                dir={dir}
                onQ={setQInput}
                onStatus={setStatus}
                onPriority={setPriorityFilter}
                onSort={setSort}
                onDir={setDir}
                editor={taskEditor}
                draft={taskDraft}
                actualMinutes={actualMinutes}
                onActual={setActualMinutes}
                onDraft={setTaskDraft}
                onNew={() => {
                  setTaskEditor("new");
                  setTaskDraft(blankTask());
                }}
                onEdit={(task) => {
                  setTaskEditor(task.id);
                  setTaskDraft(draftFromTask(task));
                }}
                onCancel={() => setTaskEditor(null)}
                onSave={() => {
                  if (!taskEditor) return;
                  const editor = taskEditor;
                  const snap = { detail, plans, taskEditor, taskDraft };
                  const payload = {
                    planId: open.plan.id,
                    title: taskDraft.title,
                    taskDate: taskDraft.taskDate,
                    deadline: taskDraft.deadlineNull ? null : taskDraft.deadline,
                    priority: taskDraft.priority,
                    tags: taskDraft.tags
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                    expectedMinutes: taskDraft.expectedNull ? null : Number(taskDraft.expected || 0),
                    note: taskDraft.noteMode === "null" ? null : taskDraft.noteMode === "empty" ? "" : taskDraft.note,
                    status: taskDraft.status,
                    progressMark: taskDraft.progressMark,
                  };
                  const task: Task = {
                    id: editor === "new" ? crypto.randomUUID() : editor,
                    planId: open.plan.id,
                    title: payload.title,
                    taskDate: payload.taskDate,
                    deadline: payload.deadline,
                    priority: payload.priority,
                    tags: payload.tags,
                    expectedMinutes: payload.expectedMinutes,
                    note: payload.note,
                    status: payload.status,
                    progressMark: payload.progressMark,
                  };
                  const was = editor === "new" ? null : open.tasks.find((row) => row.id === task.id);
                  setTaskEditor(null);
                  setDetail({
                    ...open,
                    plan: {
                      ...open.plan,
                      taskCount: open.plan.taskCount + (editor === "new" ? 1 : 0),
                      doneCount:
                        open.plan.doneCount +
                        (task.status === "done" ? 1 : 0) -
                        (was?.status === "done" ? 1 : 0),
                    },
                    tasks: editor === "new" ? [...open.tasks, task] : open.tasks.map((row) => (row.id === task.id ? task : row)),
                  });
                  setPlans((rows) =>
                    rows.map((row) =>
                      row.id === open.plan.id
                        ? {
                            ...row,
                            taskCount: row.taskCount + (editor === "new" ? 1 : 0),
                            doneCount: row.doneCount + (task.status === "done" ? 1 : 0) - (was?.status === "done" ? 1 : 0),
                          }
                        : row,
                    ),
                  );
                  say(editor === "new" ? "할 일을 올려 두었습니다" : "할 일을 고쳐 두었습니다");
                  commit(
                    async () => {
                      if (editor === "new") await createTask({ data: { ...payload, id: task.id } });
                      else await updateTask({ data: { ...payload, taskId: task.id } });
                      try {
                        await settle(open.plan.id);
                      } catch {
                        /* already on screen */
                      }
                    },
                    () => {
                      setDetail(snap.detail);
                      setPlans(snap.plans);
                      setTaskEditor(snap.taskEditor);
                      setTaskDraft(snap.taskDraft);
                    },
                  );
                }}
                onDelete={(taskId) => {
                  const snap = { detail, plans };
                  const task = open.tasks.find((row) => row.id === taskId);
                  setDetail({
                    ...open,
                    tasks: open.tasks.filter((row) => row.id !== taskId),
                    plan: {
                      ...open.plan,
                      taskCount: Math.max(0, open.plan.taskCount - 1),
                      doneCount: task?.status === "done" ? Math.max(0, open.plan.doneCount - 1) : open.plan.doneCount,
                    },
                  });
                  setPlans((rows) =>
                    rows.map((row) =>
                      row.id === open.plan.id
                        ? {
                            ...row,
                            taskCount: Math.max(0, row.taskCount - 1),
                            doneCount: task?.status === "done" ? Math.max(0, row.doneCount - 1) : row.doneCount,
                          }
                        : row,
                    ),
                  );
                  if (taskEditor === taskId) setTaskEditor(null);
                  say("할 일을 치웠습니다");
                  commit(
                    async () => {
                      await deleteTask({ data: { taskId } });
                      try {
                        await settle(open.plan.id);
                      } catch {
                        /* already on screen */
                      }
                    },
                    () => {
                      setDetail(snap.detail);
                      setPlans(snap.plans);
                    },
                  );
                }}
                onRevert={(taskId) => {
                  const snap = { detail, plans };
                  setDetail({
                    ...open,
                    tasks: open.tasks.map((row) =>
                      row.id === taskId
                        ? { ...row, status: "doing", progressMark: row.progressMark === "done" ? "half_mine" : row.progressMark }
                        : row,
                    ),
                    plan: {
                      ...open.plan,
                      doneCount: Math.max(0, open.plan.doneCount - 1),
                    },
                  });
                  say("다시 진행으로 돌려 두었습니다");
                  commit(
                    async () => {
                      await revertTask({ data: { taskId } });
                      try {
                        await settle(open.plan.id);
                      } catch {
                        /* already on screen */
                      }
                    },
                    () => {
                      setDetail(snap.detail);
                      setPlans(snap.plans);
                    },
                  );
                }}
                onComplete={(taskId) => {
                  if (inflight.current.has(taskId)) return;
                  inflight.current.add(taskId);
                  const key = completeKeys.current[taskId] ?? crypto.randomUUID();
                  completeKeys.current[taskId] = key;
                  const started = new Date();
                  const ended = new Date(started.getTime() + actualMinutes * 60_000);
                  const snap = { detail, plans };
                  const task = open.tasks.find((row) => row.id === taskId);
                  setDetail({
                    ...open,
                    tasks: open.tasks.map((row) =>
                      row.id === taskId ? { ...row, status: "done", progressMark: "done" } : row,
                    ),
                    plan: {
                      ...open.plan,
                      doneCount: open.plan.doneCount + (task?.status === "done" ? 0 : 1),
                    },
                    executions: [
                      ...open.executions,
                      {
                        id: key,
                        taskId,
                        startedAt: started.toISOString(),
                        endedAt: ended.toISOString(),
                        actualMinutes,
                        actor: "본인",
                        idempotencyKey: key,
                      },
                    ],
                  });
                  say("완료로 남겨 두었습니다");
                  commit(
                    async () => {
                      try {
                        await completeTask({
                          data: {
                            taskId,
                            idempotencyKey: key,
                            startedAt: started.toISOString(),
                            endedAt: ended.toISOString(),
                            actualMinutes,
                            actor: "본인",
                          },
                        });
                        try {
                          await settle(open.plan.id);
                        } catch {
                          /* already on screen */
                        }
                      } finally {
                        inflight.current.delete(taskId);
                      }
                    },
                    () => {
                      inflight.current.delete(taskId);
                      setDetail(snap.detail);
                      setPlans(snap.plans);
                    },
                  );
                }}
              />

              <ExecutionList executions={open.executions} tasks={open.tasks} planExpected={open.plan.expectedMinutes} />
              <ReflectionPanel
                plan={open.plan}
                reflection={open.reflection}
                carried={plans.find((plan) => plan.carriedFromPlanId === open.plan.id) ?? null}
                onOpen={setSelectedId}
                onSave={(input) => {
                  const plan = open.plan;
                  const snap = { detail, plans };
                  const nextStart = addDays(plan.periodEnd, 1);
                  const nextEnd = addDays(plan.periodEnd, 7);
                  const carriedTitle = input.nextPlanNote.slice(0, 80);
                  const reflection: Reflection = {
                    ...(open.reflection ?? {
                      id: crypto.randomUUID(),
                      planId: plan.id,
                      completedCount: open.tasks.filter((task) => task.status === "done").length,
                      taskCount: open.tasks.length,
                      plannedDayCount: 1,
                      reflectedDayCount: 0,
                      unreflectedDayCount: 0,
                      executionCount: open.executions.length,
                      expectedMinutes: null,
                      actualMinutes: null,
                    }),
                    concentration: input.concentration,
                    body: input.body,
                    nextPlanNote: input.nextPlanNote,
                  };
                  setDetail({ ...open, reflection });
                  setPlans((rows) => {
                    const existing = rows.find((row) => row.carriedFromPlanId === plan.id);
                    if (existing) {
                      return rows.map((row) =>
                        row.id === existing.id
                          ? {
                              ...row,
                              title: carriedTitle,
                              periodStart: nextStart,
                              periodEnd: nextEnd,
                              successCriteria: input.nextPlanNote,
                              carriedConcentration: input.concentration,
                            }
                          : row,
                      );
                    }
                    const created: Plan = {
                      id: crypto.randomUUID(),
                      workspaceKey: plan.workspaceKey,
                      title: carriedTitle,
                      periodStart: nextStart,
                      periodEnd: nextEnd,
                      priority: plan.priority,
                      successCriteria: input.nextPlanNote,
                      expectedMinutes: null,
                      carriedConcentration: input.concentration,
                      carriedFromPlanId: plan.id,
                      taskCount: 0,
                      doneCount: 0,
                    };
                    return [...rows, created];
                  });
                  say("회고를 남기고, 다음 주 계획에도 올려 두었습니다");
                  commit(
                    async () => {
                      await saveReflection({ data: { planId: plan.id, ...input } });
                      try {
                        await settle(plan.id);
                      } catch {
                        /* already on screen */
                      }
                    },
                    () => {
                      setDetail(snap.detail);
                      setPlans(snap.plans);
                    },
                  );
                }}
              />
            </article>
          ) : null}
        </div>
      {syncing || toast ? (
        <p
          className="fixed bottom-4 left-1/2 z-20 max-w-sm -translate-x-1/2 rounded-full border border-line bg-surface px-4 py-2 text-center text-sm text-ink shadow-sm"
          role="status"
        >
          {syncing ? "화면에 먼저 반영했습니다. 서버에 남기는 중" : toast}
        </p>
      ) : null}
    </main>
  );
}

function PlanGroup({
  title,
  plans,
  selectedId,
  onSelect,
}: {
  title: string;
  plans: Plan[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button type="button" className="flex w-full items-center gap-1 px-2 py-1 text-left text-xs font-semibold text-muted" onClick={() => setOpen((value) => !value)}>
        <ChevronDown className={"size-3.5 " + (open ? "" : "-rotate-90")} aria-hidden="true" />
        {title}
        <span className="ml-auto">{plans.length}</span>
      </button>
      {open ? (
        <ul>
          {plans.length === 0 ? <li className="px-2 py-1 text-xs text-muted">없음</li> : null}
          {plans.map((plan) => (
            <li key={plan.id}>
              <button
                type="button"
                onClick={() => onSelect(plan.id)}
                className={
                  "flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm " +
                  (plan.id === selectedId ? "bg-mine text-ink" : "text-ink hover:bg-surface")
                }
              >
                <span className="mt-0.5 shrink-0 font-mono text-[11px] text-seal">{planKey(plan.id)}</span>
                <span className="min-w-0">
                  <span className="block truncate">{plan.title}</span>
                  <span className="block text-[11px] text-muted">
                    {plan.periodStart.slice(5)}–{plan.periodEnd.slice(5)} · {plan.taskCount}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function NewPlanForm({ onCreate }: { onCreate: (title: string) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      {open ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            const next = title;
            setTitle("");
            setOpen(false);
            onCreate(next);
          }}
        >
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="계획 이름"
            className="h-11 w-full rounded-lg border border-line bg-bg px-3"
          />
          <div className="flex gap-2">
            <button type="submit" className="h-11 flex-1 rounded-lg bg-seal px-3 font-medium text-seal-fg">
              저장
            </button>
            <button type="button" className="h-11 rounded-lg border border-line px-3" onClick={() => setOpen(false)}>
              취소
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="h-11 w-full rounded-lg bg-seal font-medium text-seal-fg" onClick={() => setOpen(true)}>
          새 계획
        </button>
      )}
    </div>
  );
}

function PlanCard({
  plan,
  revisions,
  editing,
  mine,
  onEdit,
  onDelete,
  onSave,
}: {
  plan: Plan;
  revisions: Revision[];
  editing: boolean;
  mine: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onSave: (input: {
    workspaceKey: string;
    title: string;
    periodStart: string;
    periodEnd: string;
    priority: string;
    successCriteria: string;
    expectedMinutes: number | null;
  }) => void;
}) {
  const [title, setTitle] = useState(plan.title);
  const [periodStart, setPeriodStart] = useState(plan.periodStart);
  const [periodEnd, setPeriodEnd] = useState(plan.periodEnd);
  const [priority, setPriority] = useState(plan.priority);
  const [successCriteria, setSuccessCriteria] = useState(plan.successCriteria);
  const [expected, setExpected] = useState(plan.expectedMinutes === null ? "" : String(plan.expectedMinutes));
  const [expectedNull, setExpectedNull] = useState(plan.expectedMinutes === null);

  useEffect(() => {
    if (editing) return;
    setTitle(plan.title);
    setPeriodStart(plan.periodStart);
    setPeriodEnd(plan.periodEnd);
    setPriority(plan.priority);
    setSuccessCriteria(plan.successCriteria);
    setExpected(plan.expectedMinutes === null ? "" : String(plan.expectedMinutes));
    setExpectedNull(plan.expectedMinutes === null);
  }, [editing, plan.id, plan.title, plan.periodStart, plan.periodEnd, plan.priority, plan.successCriteria, plan.expectedMinutes]);

  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-5" data-plan-id={plan.id}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs text-muted">
            <BookOpen className="size-3.5 text-seal" aria-hidden="true" />
            <span className="font-mono text-seal">{planKey(plan.id)}</span>
            {mine ? "내 계획" : "다른 사람 계획"} · 고쳐도 이 키는 유지
          </p>
          <h2 className="mt-1 break-words text-2xl font-semibold">{plan.title}</h2>
        </div>
        <div className="flex shrink-0 gap-2">
          {mine ? (
            <button
              type="button"
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-line px-3"
              onClick={onDelete}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              삭제
            </button>
          ) : null}
          <button type="button" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line px-3" onClick={onEdit}>
            <PenLine className="size-4" aria-hidden="true" />
            수정
          </button>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        <Fact label="기간" value={`${plan.periodStart} – ${plan.periodEnd}`} />
        <Fact label="우선순위" value={plan.priority || "빈 문자열"} />
        <Fact
          label={plan.carriedFromPlanId ? "회고에서 넘긴 문장" : "성공 기준"}
          value={plan.successCriteria || "빈 문자열"}
        />
        <Fact label="예상 시간" value={plan.expectedMinutes === null ? "null" : `${plan.expectedMinutes}분`} />
      </dl>
      {plan.carriedFromPlanId ? (
        <p className="mt-3 rounded-lg bg-mine px-3 py-2 text-sm leading-relaxed">
          이전 회고에서 넘어왔습니다. 집중도 {plan.carriedConcentration ?? "없음"}. 넘긴 문장은 위 「회고에서 넘긴 문장」입니다.
        </p>
      ) : null}

      {editing ? (
        <form
          className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSave({
              workspaceKey: plan.workspaceKey,
              title,
              periodStart,
              periodEnd,
              priority,
              successCriteria,
              expectedMinutes: expectedNull ? null : Number(expected || 0),
            });
          }}
        >
          <Field label="이름">
            <input className="field" value={title} onChange={(event) => setTitle(event.target.value)} required />
          </Field>
          <Field label="우선순위">
            <input className="field" value={priority} onChange={(event) => setPriority(event.target.value)} />
          </Field>
          <Field label="시작">
            <input className="field" type="date" value={periodStart} onChange={(event) => setPeriodStart(event.target.value)} required />
          </Field>
          <Field label="끝">
            <input className="field" type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} required />
          </Field>
          <Field label="성공 기준" wide>
            <textarea className="field min-h-20" value={successCriteria} onChange={(event) => setSuccessCriteria(event.target.value)} />
          </Field>
          <Field label="예상 분 (비우면 null, 0은 0)">
            <input
              className="field"
              inputMode="numeric"
              value={expected}
              disabled={expectedNull}
              onChange={(event) => setExpected(event.target.value)}
            />
            <label className="mt-2 flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={expectedNull} onChange={(event) => setExpectedNull(event.target.checked)} />
              null로 저장
            </label>
          </Field>
          <div className="sm:col-span-2">
            <button type="submit" className="h-11 rounded-lg bg-seal px-4 font-medium text-seal-fg">
              이전 값을 남기고 저장
            </button>
          </div>
        </form>
      ) : null}

      <RevisionLog plan={plan} revisions={revisions} />
    </section>
  );
}

function TaskBoard(props: {
  tasks: Task[];
  sortLabel: string;
  q: string;
  status: string;
  priority: string;
  sort: string;
  dir: "asc" | "desc";
  onQ: (value: string) => void;
  onStatus: (value: string) => void;
  onPriority: (value: string) => void;
  onSort: (value: "task_date" | "priority" | "deadline" | "expected_minutes" | "title" | "status" | "id") => void;
  onDir: (value: "asc" | "desc") => void;
  editor: "new" | string | null;
  draft: TaskDraft;
  actualMinutes: number;
  onActual: (value: number) => void;
  onDraft: (draft: TaskDraft) => void;
  onNew: () => void;
  onEdit: (task: Task) => void;
  onCancel: () => void;
  onSave: () => void;
  onDelete: (id: string) => void;
  onRevert: (id: string) => void;
  onComplete: (id: string) => void;
}) {
  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">할 일</h2>
          <p className="text-sm text-muted">검색·필터·정렬은 서버에서 처리합니다. {props.sortLabel}</p>
        </div>
        <button type="button" className="h-11 rounded-lg bg-seal px-4 font-medium text-seal-fg" onClick={props.onNew}>
          할 일 추가
        </button>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <label className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted" aria-hidden="true" />
          <input
            value={props.q}
            onChange={(event) => props.onQ(event.target.value)}
            placeholder="제목 또는 태그"
            className="h-11 w-full rounded-lg border border-line bg-bg pr-3 pl-9"
          />
        </label>
        <select className="h-11 rounded-lg border border-line bg-bg px-3" value={props.status} onChange={(event) => props.onStatus(event.target.value)}>
          <option value="">상태 전체</option>
          <option value="todo">할 일</option>
          <option value="doing">진행</option>
          <option value="done">완료</option>
        </select>
        <select className="h-11 rounded-lg border border-line bg-bg px-3" value={props.priority} onChange={(event) => props.onPriority(event.target.value)}>
          <option value="">우선순위 전체</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </select>
        <select
          className="h-11 rounded-lg border border-line bg-bg px-3"
          value={props.sort}
          onChange={(event) => props.onSort(event.target.value as "priority")}
        >
          <option value="task_date">날짜</option>
          <option value="priority">우선순위</option>
          <option value="deadline">마감</option>
          <option value="expected_minutes">예상 분</option>
          <option value="title">이름</option>
          <option value="status">상태</option>
          <option value="id">id</option>
        </select>
        <select className="h-11 rounded-lg border border-line bg-bg px-3" value={props.dir} onChange={(event) => props.onDir(event.target.value as "asc")}>
          <option value="asc">오름차순</option>
          <option value="desc">내림차순</option>
        </select>
        <label className="flex h-11 items-center gap-2 text-sm text-muted sm:col-span-2">
          실제 분
          <input
            className="h-11 w-20 rounded-lg border border-line bg-bg px-2"
            inputMode="numeric"
            value={props.actualMinutes}
            onChange={(event) => props.onActual(Number(event.target.value || 0))}
          />
        </label>
      </div>

      {props.editor ? (
        <TaskForm
          draft={props.draft}
          onDraft={props.onDraft}
          onCancel={props.onCancel}
          onSave={props.onSave}
          title={props.editor === "new" ? "새 할 일" : "할 일 수정"}
        />
      ) : null}

      <ul className="mt-2 divide-y divide-line overflow-hidden rounded border border-line">
        {props.tasks.length === 0 ? <li className="px-3 py-3 text-sm text-muted">조건에 맞는 할 일이 없습니다.</li> : null}
        {props.tasks.map((task) => (
          <li key={task.id} className="bg-bg px-3 py-2" data-task-id={task.id}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-seal">{planKey(task.id)}</span>
              <p className="min-w-0 flex-1 truncate text-sm">{task.title}</p>
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">{task.priority || "빈"}</span>
              <span className="rounded bg-mine px-1.5 py-0.5 text-[11px]">{STATUS_LABEL[task.status]}</span>
              <span className="text-[11px] text-muted">{task.taskDate.slice(5)}</span>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {task.deadline ? `마감 ${task.deadline}` : "마감 null"} · {MARK_LABEL[task.progressMark]} · expected {shownNum(task.expectedMinutes)} · note {shown(task.note)} · tags {JSON.stringify(task.tags)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {task.status === "done" ? (
                <button type="button" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3" onClick={() => props.onRevert(task.id)}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  진행으로
                </button>
              ) : (
                <button type="button" className="inline-flex h-11 items-center gap-2 rounded-lg bg-seal px-3 font-medium text-seal-fg" onClick={() => props.onComplete(task.id)}>
                  <Check className="size-4" aria-hidden="true" />
                  완료
                </button>
              )}
              <button type="button" className="h-11 rounded-lg border border-line bg-surface px-3" onClick={() => props.onEdit(task)}>
                수정
              </button>
              <button type="button" className="inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3" onClick={() => props.onDelete(task.id)}>
                <Trash2 className="size-4" aria-hidden="true" />
                삭제
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">완료를 연달아 눌러도 같은 멱등 키라 실행 기록은 한 건만 늘고, 계획의 예상 시간은 바뀌지 않습니다.</p>
    </section>
  );
}

function TaskForm({
  draft,
  onDraft,
  onCancel,
  onSave,
  title,
}: {
  draft: TaskDraft;
  onDraft: (draft: TaskDraft) => void;
  onCancel: () => void;
  onSave: () => void;
  title: string;
}) {
  function patch(partial: Partial<TaskDraft>) {
    onDraft({ ...draft, ...partial });
  }
  return (
    <form
      className="mt-4 grid gap-3 rounded-lg border border-line bg-bg p-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <h3 className="font-medium sm:col-span-2">{title}</h3>
      <Field label="이름" wide>
        <input className="field" required value={draft.title} onChange={(event) => patch({ title: event.target.value })} />
      </Field>
      <Field label="날짜">
        <input className="field" type="date" required value={draft.taskDate} onChange={(event) => patch({ taskDate: event.target.value })} />
      </Field>
      <Field label="마감">
        <input className="field" type="date" disabled={draft.deadlineNull} value={draft.deadline} onChange={(event) => patch({ deadline: event.target.value })} />
        <label className="mt-2 flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={draft.deadlineNull} onChange={(event) => patch({ deadlineNull: event.target.checked })} />
          마감 null
        </label>
      </Field>
      <Field label="우선순위">
        <input className="field" value={draft.priority} onChange={(event) => patch({ priority: event.target.value })} />
      </Field>
      <Field label="태그 (쉼표, 없으면 [])">
        <input className="field" value={draft.tags} onChange={(event) => patch({ tags: event.target.value })} />
      </Field>
      <Field label="예상 분">
        <input className="field" inputMode="numeric" disabled={draft.expectedNull} value={draft.expected} onChange={(event) => patch({ expected: event.target.value })} />
        <label className="mt-2 flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={draft.expectedNull} onChange={(event) => patch({ expectedNull: event.target.checked })} />
          null (0과 다름)
        </label>
      </Field>
      <Field label="메모 저장 형태">
        <select className="field" value={draft.noteMode} onChange={(event) => patch({ noteMode: event.target.value as TaskDraft["noteMode"] })}>
          <option value="null">null</option>
          <option value="empty">빈 문자열</option>
          <option value="text">텍스트</option>
        </select>
        {draft.noteMode === "text" ? (
          <textarea className="field mt-2 min-h-16" value={draft.note} onChange={(event) => patch({ note: event.target.value })} />
        ) : null}
      </Field>
      <Field label="상태">
        <select className="field" value={draft.status} onChange={(event) => patch({ status: event.target.value as Task["status"] })}>
          <option value="todo">할 일</option>
          <option value="doing">진행</option>
          <option value="done">완료</option>
        </select>
      </Field>
      <Field label="진행 구분">
        <select className="field" value={draft.progressMark} onChange={(event) => patch({ progressMark: event.target.value as Task["progressMark"] })}>
          <option value="empty">아예 안 함</option>
          <option value="half_a">A만 절반</option>
          <option value="half_mine">내 작업만 절반</option>
          <option value="ai_draft">AI 초안만 있고 입력은 안 함</option>
          <option value="done">완료</option>
        </select>
      </Field>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" className="h-11 rounded-lg bg-seal px-4 font-medium text-seal-fg">
          저장
        </button>
        <button type="button" className="h-11 rounded-lg border border-line px-4" onClick={onCancel}>
          취소
        </button>
      </div>
    </form>
  );
}

function ExecutionList({
  executions,
  tasks,
  planExpected,
}: {
  executions: Execution[];
  tasks: Task[];
  planExpected: number | null;
}) {
  const names = new Map(tasks.map((task) => [task.id, task.title]));
  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-5" data-execution-count={executions.length}>
      <h2 className="font-display text-2xl font-semibold">실행 기록</h2>
      <p className="mt-1 text-sm text-muted">
        시작·종료·실제 소요·수행자를 따로 저장합니다. 계획 예상 시간은 {shownNum(planExpected)}분으로 그대로입니다.
      </p>
      <ul className="mt-3 space-y-2">
        {executions.length === 0 ? <li className="text-sm text-muted">아직 없습니다.</li> : null}
        {executions.map((row) => (
          <li key={row.id} className="rounded-lg border border-line bg-bg px-3 py-3 text-sm">
            <p className="break-words font-medium">{names.get(row.taskId) ?? row.taskId}</p>
            <p className="mt-1 text-muted">
              {row.startedAt} → {row.endedAt} · 실제 {row.actualMinutes}분 · {row.actor}
            </p>
            <p className="mt-1 break-all font-mono text-xs text-muted">멱등 키 {row.idempotencyKey}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReflectionPanel({
  plan,
  reflection,
  carried,
  onOpen,
  onSave,
}: {
  plan: Plan;
  reflection: Reflection | null;
  carried: Plan | null;
  onOpen: (id: string) => void;
  onSave: (input: { concentration: number; body: string; nextPlanNote: string }) => void;
}) {
  const [concentration, setConcentration] = useState(reflection?.concentration ?? 70);
  const [body, setBody] = useState(reflection?.body ?? "");
  const [nextPlanNote, setNextPlanNote] = useState(reflection?.nextPlanNote ?? "다음 계획에 이 집계를 넘긴다");

  useEffect(() => {
    if (!reflection) return;
    setConcentration(reflection.concentration);
    setBody(reflection.body);
    setNextPlanNote(reflection.nextPlanNote);
  }, [reflection?.id, reflection?.body, reflection?.concentration, reflection?.nextPlanNote]);

  const gap =
    reflection && reflection.expectedMinutes !== null && reflection.actualMinutes !== null
      ? reflection.expectedMinutes - reflection.actualMinutes
      : null;

  return (
    <section className="rounded-card border border-line bg-surface p-4 sm:p-5">
      <h2 className="text-lg font-semibold">회고 · {planKey(plan.id)}</h2>
      <p className="mt-3 rounded-lg bg-warn px-3 py-3 text-sm leading-relaxed" data-public-notice>
        {NOTICE}
      </p>
      {reflection ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-3" data-concentration={reflection.concentration}>
          <Fact label="계획 ID" value={reflection.planId} />
          <Fact label="집중도 (공개)" value={String(reflection.concentration)} />
          <Fact label="완료 / 할 일" value={`${reflection.completedCount} / ${reflection.taskCount}`} />
          <Fact label="계획 일수" value={String(reflection.plannedDayCount)} />
          <Fact label="반영한 날" value={String(reflection.reflectedDayCount)} />
          <Fact label="미반영 날" value={String(reflection.unreflectedDayCount)} />
          <Fact label="실행 건수" value={String(reflection.executionCount)} />
          <Fact label="예상 합" value={shownNum(reflection.expectedMinutes)} />
          <Fact label="실제 합" value={shownNum(reflection.actualMinutes)} />
          <Fact label="차이 (예상−실제)" value={gap === null ? "둘 중 하나가 null" : String(gap)} />
          <div className="rounded border border-seal bg-warn px-3 py-2 sm:col-span-3">
            <p className="text-sm font-medium text-seal">민감 · 회고 문장</p>
            <p className="mt-1 break-words text-sm">{reflection.body || "빈 문자열"}</p>
            <p className="mt-2 text-sm text-muted">넘기려 적어 둔 문장: {reflection.nextPlanNote}</p>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">아직 이 계획의 회고가 없습니다. 집계는 저장 시점에 서버가 다시 셉니다.</p>
      )}

      {carried ? (
        <div className="mt-4 rounded border border-seal bg-mine p-3" data-carried-to={carried.id}>
          <p className="text-sm font-medium text-seal">다음 주로 반영됨</p>
          <p className="mt-1 text-sm text-muted">이 회고의 문장과 집중도가 아래 계획에 들어가 있습니다. 열어서 확인할 수 있습니다.</p>
          <button type="button" className="mt-2 w-full rounded border border-line bg-bg px-3 py-2 text-left" onClick={() => onOpen(carried.id)}>
            <span className="font-mono text-xs text-seal">{planKey(carried.id)}</span>
            <span className="mt-1 block font-medium">{carried.title}</span>
            <span className="mt-1 block text-sm text-muted">
              {carried.periodStart} – {carried.periodEnd} · 집중도 {carried.carriedConcentration ?? "없음"}
            </span>
            <span className="mt-1 block text-sm">넘긴 문장: {carried.successCriteria || "빈 문자열"}</span>
          </button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">아직 다음 주 계획에 연결되어 있지 않습니다. 아래 버튼으로 넘기면 여기에 그 계획이 남습니다.</p>
      )}

      <form
        className="mt-4 grid gap-3 border-t border-line pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ concentration, body, nextPlanNote });
        }}
      >
        <Field label="집중도 1–100">
          <input
            className="field"
            inputMode="numeric"
            min={1}
            max={100}
            value={concentration}
            onChange={(event) => setConcentration(Number(event.target.value || 1))}
          />
        </Field>
        <Field label="회고 문장 (민감으로 표시, 숨기지는 않음)">
          <textarea className="field min-h-20" value={body} onChange={(event) => setBody(event.target.value)} />
        </Field>
        <Field label="다음 주로 넘길 문장">
          <input className="field" required value={nextPlanNote} onChange={(event) => setNextPlanNote(event.target.value)} />
        </Field>
        <p className="text-sm leading-relaxed text-muted">
          저장하면 이 계획의 회고 문장·집중도·집계가 바뀌고, 기간이 끝난 다음 날부터 7일짜리 계획의 이름과 넘긴 문장·집중도도 같이 고쳐집니다.
        </p>
        <button type="submit" className="h-11 rounded-lg bg-seal px-4 font-medium text-seal-fg">
          회고 저장하고 다음 주로 넘기기
        </button>
      </form>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="break-words font-medium">{value}</dd>
    </div>
  );
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={wide ? "block sm:col-span-2" : "block"}>
      <span className="mb-1 block text-sm text-muted">{label}</span>
      {children}
    </label>
  );
}

function RevisionLog({ plan, revisions }: { plan: Plan; revisions: Revision[] }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const ordered = [...revisions].sort((a, b) => b.revisionNo - a.revisionNo);

  return (
    <div className="mt-4 border-t border-line pt-3">
      <button
        type="button"
        className="flex items-center gap-2 text-sm text-muted"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <ChevronDown className={"size-4 " + (open ? "" : "-rotate-90")} aria-hidden="true" />
        수정 이력 {ordered.length}
      </button>
      {open ? (
        ordered.length === 0 ? (
          <p className="mt-2 text-sm text-muted">아직 없습니다. 계획을 고치면 이전 값이 여기에 쌓입니다.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line rounded border border-line">
            {ordered.map((revision, index) => {
              const after = index === 0 ? plan : ordered[index - 1];
              const rows = diffRows(revision, after);
              const selected = picked === revision.id;
              return (
                <li key={revision.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-bg"
                    onClick={() => setPicked(selected ? null : revision.id)}
                  >
                    <span className="font-mono text-xs text-seal">#{revision.revisionNo}</span>
                    <span className="text-muted">{when(revision.revisedAt)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {rows.length === 0 ? "값 변화 없음" : rows.map((row) => row.label).join(", ")}
                    </span>
                  </button>
                  {selected ? (
                    rows.length === 0 ? (
                      <p className="px-3 pb-3 text-sm text-muted">이 시점과 그 다음 상태가 같습니다.</p>
                    ) : (
                      <div className="overflow-x-auto px-3 pb-3">
                        {/* 모바일: 세로 카드 / 데스크탑: 가로 테이블 */}
                        <div className="space-y-2 sm:hidden">
                          {rows.map((row) => (
                            <div key={row.label} className="rounded border border-line bg-bg p-3 text-sm">
                              <div className="mb-1 text-xs font-medium text-muted">{row.label}</div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <div className="text-[11px] text-muted">고치기 전</div>
                                  <div className="break-words">{row.before}</div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-muted">고친 뒤</div>
                                  <div className="break-words">{row.after}</div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                        <table className="mb-2 hidden w-full min-w-[36rem] text-left text-sm sm:table">
                          <thead className="text-xs text-muted">
                            <tr>
                              <th className="w-24 px-3 py-1 font-medium">항목</th>
                              <th className="px-3 py-1 font-medium">고치기 전</th>
                              <th className="px-3 py-1 font-medium">고친 뒤</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row) => (
                              <Compare key={row.label} label={row.label} before={row.before} after={row.after} />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}
    </div>
  );
}

function diffRows(before: Revision, after: Revision | Plan) {
  const rows = [
    { label: "이름", before: before.title, after: after.title },
    {
      label: "기간",
      before: `${before.periodStart} – ${before.periodEnd}`,
      after: `${after.periodStart} – ${after.periodEnd}`,
    },
    { label: "우선순위", before: before.priority || "빈 문자열", after: after.priority || "빈 문자열" },
    {
      label: "성공 기준",
      before: before.successCriteria || "빈 문자열",
      after: after.successCriteria || "빈 문자열",
    },
    { label: "예상 분", before: shownNum(before.expectedMinutes), after: shownNum(after.expectedMinutes) },
  ];
  return rows.filter((row) => row.before !== row.after);
}

function Compare({ label, before, after }: { label: string; before: string; after: string }) {
  return (
    <tr className="border-t border-line">
      <th className="py-2 pr-3 font-medium">{label}</th>
      <td className="py-2 pr-3 break-words">{before}</td>
      <td className="py-2 break-words">{after}</td>
    </tr>
  );
}
