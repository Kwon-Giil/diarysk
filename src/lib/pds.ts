import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import type { Sql } from "@/lib/db";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const idStr = z.string().uuid();
const desk = z.string().regex(/^[a-z0-9-]{1,64}$/);

const sortFields = [
  "task_date",
  "priority",
  "deadline",
  "expected_minutes",
  "title",
  "status",
  "id",
] as const;

const marks = ["empty", "half_a", "half_mine", "ai_draft", "done"] as const;
const statuses = ["todo", "doing", "done"] as const;

export class ForbiddenError extends Error {
  readonly status = 403;
  constructor(message = "접근 권한이 없습니다.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

async function runUserDb<T>(
  userId: string,
  fn: (sql: Sql) => Promise<T>,
  opts?: { claimLegacy?: boolean },
): Promise<T> {
  const { withUserDb } = await import("@/lib/db");
  return withUserDb(userId, fn, opts);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function asTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "{}") return [];
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    const inner = trimmed.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((part) => part.replace(/^"(.*)"$/, "$1"));
  }
  return [];
}

function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

function asInt(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function asStamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type PlanRow = {
  id: string;
  workspace_key: string;
  title: string;
  period_start: string;
  period_end: string;
  priority: string;
  success_criteria: string;
  expected_minutes: number | null;
  carried_concentration: number | null;
  carried_from_plan_id: string | null;
  task_count?: number;
  done_count?: number;
};

export type Plan = {
  id: string;
  workspaceKey: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  priority: string;
  successCriteria: string;
  expectedMinutes: number | null;
  carriedConcentration: number | null;
  carriedFromPlanId: string | null;
  taskCount: number;
  doneCount: number;
};

function mapPlan(row: PlanRow): Plan {
  return {
    id: row.id,
    workspaceKey: row.workspace_key,
    title: row.title,
    periodStart: String(row.period_start).slice(0, 10),
    periodEnd: String(row.period_end).slice(0, 10),
    priority: row.priority,
    successCriteria: row.success_criteria,
    expectedMinutes: asInt(row.expected_minutes),
    carriedConcentration: asInt(row.carried_concentration),
    carriedFromPlanId: row.carried_from_plan_id,
    taskCount: asInt(row.task_count) ?? 0,
    doneCount: asInt(row.done_count) ?? 0,
  };
}

export type Revision = {
  id: string;
  revisionNo: number;
  title: string;
  periodStart: string;
  periodEnd: string;
  priority: string;
  successCriteria: string;
  expectedMinutes: number | null;
  revisedAt: string;
};

export type Task = {
  id: string;
  planId: string;
  title: string;
  taskDate: string;
  deadline: string | null;
  priority: string;
  tags: string[];
  expectedMinutes: number | null;
  note: string | null;
  status: (typeof statuses)[number];
  progressMark: (typeof marks)[number];
};

export type Execution = {
  id: string;
  taskId: string;
  startedAt: string;
  endedAt: string;
  actualMinutes: number;
  actor: string;
  idempotencyKey: string;
};

export type Reflection = {
  id: string;
  planId: string;
  completedCount: number;
  taskCount: number;
  plannedDayCount: number;
  reflectedDayCount: number;
  unreflectedDayCount: number;
  executionCount: number;
  expectedMinutes: number | null;
  actualMinutes: number | null;
  concentration: number;
  body: string;
  nextPlanNote: string;
};

const planWrite = z.object({
  workspaceKey: desk.optional(),
  title: z.string().min(1).max(200),
  periodStart: dateStr,
  periodEnd: dateStr,
  priority: z.string().max(40),
  successCriteria: z.string().max(1000),
  expectedMinutes: z.number().int().nullable(),
});

export const listPlans = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const userId = context.userId;
    return runUserDb(
      userId,
      async (sql) => {
        // Atomically migrate Assignment 6's 'desk-self' records to the first
        // authenticated user who opens the app (only if unclaimed and user has
        // no plans yet).
        const existingOwn = await sql<{ id: string }>`
          select id from plans where user_id = ${userId} limit 1
        `;
        if (existingOwn.length === 0) {
          const legacy = await sql<{ id: string }>`
            select id from plans where user_id = '__legacy_desk_self__' limit 1
          `;
          if (legacy.length > 0) {
            await sql`update plans set user_id = ${userId} where user_id = '__legacy_desk_self__'`;
            await sql`update plan_revisions set user_id = ${userId} where user_id = '__legacy_desk_self__'`;
            await sql`update tasks set user_id = ${userId} where user_id = '__legacy_desk_self__'`;
            await sql`update execution_records set user_id = ${userId} where user_id = '__legacy_desk_self__'`;
            await sql`update reflections set user_id = ${userId} where user_id = '__legacy_desk_self__'`;
          }
        }

        const rows = await sql<PlanRow>`
          select p.*,
            (select count(*) from tasks t where t.plan_id = p.id and t.user_id = ${userId}) as task_count,
            (select count(*) from tasks t where t.plan_id = p.id and t.user_id = ${userId} and t.status = 'done') as done_count
          from plans p
          where p.user_id = ${userId}
          order by p.period_start, p.id
        `;
        return rows.map(mapPlan);
      },
      { claimLegacy: true },
    );
  });

export const getPlanDetail = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      planId: idStr,
      q: z.string().max(120).default(""),
      status: z.enum(["", ...statuses]).default(""),
      priority: z.string().max(40).default(""),
      sort: z.enum(sortFields).default("task_date"),
      dir: z.enum(["asc", "desc"]).default("asc"),
    }),
  )
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const plans = await sql<PlanRow>`
        select p.*,
          (select count(*) from tasks t where t.plan_id = p.id and t.user_id = ${userId}) as task_count,
          (select count(*) from tasks t where t.plan_id = p.id and t.user_id = ${userId} and t.status = 'done') as done_count
        from plans p
        where p.id = ${data.planId}::uuid and p.user_id = ${userId}
      `;
      const plan = plans[0];
      if (!plan) throw new ForbiddenError("계획을 찾을 수 없거나 접근 권한이 없습니다.");

      const revisions = await sql<{
        id: string;
        revision_no: number;
        title: string;
        period_start: string;
        period_end: string;
        priority: string;
        success_criteria: string;
        expected_minutes: number | null;
        revised_at: unknown;
      }>`
        select id, revision_no, title, period_start, period_end, priority,
               success_criteria, expected_minutes, revised_at
        from plan_revisions
        where plan_id = ${data.planId}::uuid and user_id = ${userId}
        order by revision_no desc
      `;

      const sortColumn: Record<(typeof sortFields)[number], string> = {
        task_date: "task_date",
        priority: "priority",
        deadline: "deadline",
        expected_minutes: "expected_minutes",
        title: "title",
        status: "status",
        id: "id",
      };
      const column = sortColumn[data.sort];
      const direction = data.dir === "desc" ? "desc" : "asc";
      const params: unknown[] = [data.planId, userId];
      const filters = ["plan_id = $1::uuid", "user_id = $2"];
      if (data.q.trim()) {
        params.push(`%${escapeLike(data.q.trim())}%`);
        const i = params.length;
        filters.push(
          `(title ilike $${i} escape '\\' or exists (select 1 from unnest(tags) tag where tag ilike $${i} escape '\\'))`,
        );
      }
      if (data.status) {
        params.push(data.status);
        filters.push(`status = $${params.length}`);
      }
      if (data.priority) {
        params.push(data.priority);
        filters.push(`priority = $${params.length}`);
      }
      const taskRows = await sql.query<{
        id: string;
        plan_id: string;
        title: string;
        task_date: string;
        deadline: string | null;
        priority: string;
        tags: unknown;
        expected_minutes: number | null;
        note: string | null;
        status: Task["status"];
        progress_mark: Task["progressMark"];
      }>(
        `select id, plan_id, title, task_date, deadline, priority, tags,
                expected_minutes, note, status, progress_mark
         from tasks
         where ${filters.join(" and ")}
         order by ${column} ${direction} nulls last, id asc`,
        params,
      );

      const executions = await sql<{
        id: string;
        task_id: string;
        started_at: unknown;
        ended_at: unknown;
        actual_minutes: number;
        actor: string;
        idempotency_key: string;
      }>`
        select id, task_id, started_at, ended_at, actual_minutes, actor, idempotency_key
        from execution_records
        where plan_id = ${data.planId}::uuid and user_id = ${userId}
        order by started_at, id
      `;

      const reflections = await sql<{
        id: string;
        plan_id: string;
        completed_count: number;
        task_count: number;
        planned_day_count: number;
        reflected_day_count: number;
        unreflected_day_count: number;
        execution_count: number;
        expected_minutes: number | null;
        actual_minutes: number | null;
        concentration: number;
        body: string;
        next_plan_note: string;
      }>`
        select id, plan_id, completed_count, task_count, planned_day_count,
               reflected_day_count, unreflected_day_count, execution_count,
               expected_minutes, actual_minutes, concentration, body, next_plan_note
        from reflections
        where plan_id = ${data.planId}::uuid and user_id = ${userId}
      `;
      const reflection = reflections[0];

      return {
        plan: mapPlan(plan),
        revisions: revisions.map(
          (row): Revision => ({
            id: row.id,
            revisionNo: asInt(row.revision_no) ?? 0,
            title: row.title,
            periodStart: String(row.period_start).slice(0, 10),
            periodEnd: String(row.period_end).slice(0, 10),
            priority: row.priority,
            successCriteria: row.success_criteria,
            expectedMinutes: asInt(row.expected_minutes),
            revisedAt: asStamp(row.revised_at),
          }),
        ),
        tasks: taskRows.map(
          (row): Task => ({
            id: row.id,
            planId: row.plan_id,
            title: row.title,
            taskDate: String(row.task_date).slice(0, 10),
            deadline: row.deadline ? String(row.deadline).slice(0, 10) : null,
            priority: row.priority,
            tags: asTags(row.tags),
            expectedMinutes: asInt(row.expected_minutes),
            note: asText(row.note),
            status: row.status,
            progressMark: row.progress_mark,
          }),
        ),
        executions: executions.map(
          (row): Execution => ({
            id: row.id,
            taskId: row.task_id,
            startedAt: asStamp(row.started_at),
            endedAt: asStamp(row.ended_at),
            actualMinutes: asInt(row.actual_minutes) ?? 0,
            actor: row.actor,
            idempotencyKey: row.idempotency_key,
          }),
        ),
        reflection: reflection
          ? ({
              id: reflection.id,
              planId: reflection.plan_id,
              completedCount: asInt(reflection.completed_count) ?? 0,
              taskCount: asInt(reflection.task_count) ?? 0,
              plannedDayCount: asInt(reflection.planned_day_count) ?? 0,
              reflectedDayCount: asInt(reflection.reflected_day_count) ?? 0,
              unreflectedDayCount: asInt(reflection.unreflected_day_count) ?? 0,
              executionCount: asInt(reflection.execution_count) ?? 0,
              expectedMinutes: asInt(reflection.expected_minutes),
              actualMinutes: asInt(reflection.actual_minutes),
              concentration: asInt(reflection.concentration) ?? 0,
              body: reflection.body,
              nextPlanNote: reflection.next_plan_note,
            } satisfies Reflection)
          : null,
        sort: { field: data.sort, dir: direction, tieBreak: "id" as const },
      };
    });
  });

export const createPlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(planWrite.extend({ id: idStr }))
  .handler(async ({ data, context }) => {
    if (data.periodEnd < data.periodStart) {
      throw new Error("기간의 끝은 시작보다 빠를 수 없습니다.");
    }
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      // Ignore any client-supplied workspaceKey for ownership; bind to verified userId.
      await sql`
        insert into plans (
          id, user_id, workspace_key, title, period_start, period_end, priority,
          success_criteria, expected_minutes
        ) values (
          ${data.id}::uuid, ${userId}, 'desk-self', ${data.title}, ${data.periodStart}::date,
          ${data.periodEnd}::date, ${data.priority}, ${data.successCriteria},
          ${data.expectedMinutes}
        )
      `;
      return { id: data.id };
    });
  });

export const updatePlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(planWrite.extend({ planId: idStr }))
  .handler(async ({ data, context }) => {
    if (data.periodEnd < data.periodStart) {
      throw new Error("기간의 끝은 시작보다 빠를 수 없습니다.");
    }
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql.query<{ id: string }>(
        `with snap as (
           select * from plans where id = $1::uuid and user_id = $9
         ),
         rev as (
           insert into plan_revisions (
             id, user_id, plan_id, revision_no, title, period_start, period_end, priority,
             success_criteria, expected_minutes
           )
           select $8::uuid, $9, id,
             coalesce((select max(revision_no) from plan_revisions r where r.plan_id = snap.id and r.user_id = $9), 0) + 1,
             title, period_start, period_end, priority, success_criteria, expected_minutes
           from snap
           returning plan_id
         )
         update plans set
           title = $2,
           period_start = $3::date,
           period_end = $4::date,
           priority = $5,
           success_criteria = $6,
           expected_minutes = $7,
           updated_at = now()
         where id = $1::uuid
           and user_id = $9
           and exists (select 1 from snap)
         returning id`,
        [
          data.planId,
          data.title,
          data.periodStart,
          data.periodEnd,
          data.priority,
          data.successCriteria,
          data.expectedMinutes,
          crypto.randomUUID(),
          userId,
        ],
      );
      if (!rows[0]) throw new ForbiddenError("계획을 찾을 수 없거나 접근 권한이 없습니다.");
      return { id: rows[0].id };
    });
  });

const taskWrite = z.object({
  planId: idStr,
  title: z.string().min(1).max(300),
  taskDate: dateStr,
  deadline: dateStr.nullable(),
  priority: z.string().max(40),
  tags: z.array(z.string().min(1).max(40)).max(8),
  expectedMinutes: z.number().int().nullable(),
  note: z.string().max(1000).nullable(),
  status: z.enum(statuses),
  progressMark: z.enum(marks),
});

export const createTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(taskWrite.extend({ id: idStr }))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const plans = await sql<{ workspace_key: string }>`
        select workspace_key from plans where id = ${data.planId}::uuid and user_id = ${userId}
      `;
      const plan = plans[0];
      if (!plan) throw new ForbiddenError("계획을 찾을 수 없거나 접근 권한이 없습니다.");
      await sql.query(
        `insert into tasks (
           id, user_id, plan_id, workspace_key, title, task_date, deadline, priority, tags,
           expected_minutes, note, status, progress_mark
         ) values (
           $1::uuid, $13, $2::uuid, $3, $4, $5::date, $6::date, $7, $8::text[], $9, $10, $11, $12
         )`,
        [
          data.id,
          data.planId,
          plan.workspace_key,
          data.title,
          data.taskDate,
          data.deadline,
          data.priority,
          data.tags,
          data.expectedMinutes,
          data.note,
          data.status,
          data.progressMark,
          userId,
        ],
      );
      return { id: data.id };
    });
  });

export const updateTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(taskWrite.extend({ taskId: idStr }))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql.query<{ id: string }>(
        `update tasks set
           title = $2,
           task_date = $3::date,
           deadline = $4::date,
           priority = $5,
           tags = $6::text[],
           expected_minutes = $7,
           note = $8,
           status = $9,
           progress_mark = $10
         where id = $1::uuid and plan_id = $11::uuid and user_id = $12
         returning id`,
        [
          data.taskId,
          data.title,
          data.taskDate,
          data.deadline,
          data.priority,
          data.tags,
          data.expectedMinutes,
          data.note,
          data.status,
          data.progressMark,
          data.planId,
          userId,
        ],
      );
      if (!rows[0]) throw new ForbiddenError("할 일을 찾을 수 없거나 접근 권한이 없습니다.");
      return { id: rows[0].id };
    });
  });

export const deleteTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ taskId: idStr }))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql<{ id: string }>`
        delete from tasks where id = ${data.taskId}::uuid and user_id = ${userId} returning id
      `;
      if (!rows[0]) throw new ForbiddenError("할 일을 찾을 수 없거나 접근 권한이 없습니다.");
      return { id: rows[0].id };
    });
  });

export const revertTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ taskId: idStr }))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql<{ id: string }>`
        update tasks
        set status = 'doing',
            progress_mark = case when progress_mark = 'done' then 'half_mine' else progress_mark end
        where id = ${data.taskId}::uuid and user_id = ${userId}
        returning id
      `;
      if (!rows[0]) throw new ForbiddenError("할 일을 찾을 수 없거나 접근 권한이 없습니다.");
      return { id: rows[0].id };
    });
  });

export const completeTask = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      taskId: idStr,
      idempotencyKey: z.string().min(8).max(80),
      startedAt: z.string().min(8),
      endedAt: z.string().min(8),
      actualMinutes: z.number().int().min(0).max(24 * 60),
      actor: z.string().min(1).max(40),
    }),
  )
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const tasks = await sql<{ id: string; plan_id: string }>`
        select id::text as id, plan_id::text as plan_id
        from tasks
        where id = ${data.taskId}::uuid and user_id = ${userId}
      `;
      const task = tasks[0];
      if (!task) throw new ForbiddenError("할 일을 찾을 수 없거나 접근 권한이 없습니다.");
      const inserted = await sql.query<{ id: string }>(
        `insert into execution_records (
           id, user_id, task_id, plan_id, started_at, ended_at, actual_minutes, actor, idempotency_key
         ) values ($1::uuid, $9, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6, $7, $8)
         on conflict (idempotency_key) do nothing
         returning id::text`,
        [
          crypto.randomUUID(),
          task.id,
          task.plan_id,
          data.startedAt,
          data.endedAt,
          data.actualMinutes,
          data.actor,
          data.idempotencyKey,
          userId,
        ],
      );
      await sql.query(
        "update tasks set status = 'done', progress_mark = 'done' where id = $1::uuid and user_id = $2",
        [task.id, userId],
      );
      const rows = await sql<{ id: string }>`
        select id::text as id from execution_records
        where idempotency_key = ${data.idempotencyKey} and user_id = ${userId}
      `;
      const id = rows[0]?.id;
      if (!id) throw new Error("실행 기록을 남기지 못했습니다.");
      return { id, inserted: inserted.length > 0 };
    });
  });

export const deletePlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ planId: idStr }))
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql.query<{ id: string }>(
        "delete from plans where id = $1::uuid and user_id = $2 returning id::text",
        [data.planId, userId],
      );
      if (!rows[0]) throw new ForbiddenError("계획을 찾을 수 없거나 접근 권한이 없습니다.");
      return { id: rows[0].id };
    });
  });

export const saveReflection = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      planId: idStr,
      concentration: z.number().int().min(1).max(100),
      body: z.string().max(2000),
      nextPlanNote: z.string().min(1).max(500),
    }),
  )
  .handler(async ({ data, context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const rows = await sql.query<{ id: string; next_plan_id: string }>(
        `with src as (
           select p.*,
             (p.period_end - p.period_start + 1) as planned_day_count,
             (select count(*) from tasks t where t.plan_id = p.id and t.user_id = $8) as task_count,
             (select count(*) from tasks t where t.plan_id = p.id and t.user_id = $8 and t.status = 'done') as completed_count,
             (select count(distinct t.task_date) from tasks t where t.plan_id = p.id and t.user_id = $8 and t.status = 'done') as reflected_day_count,
             (select count(*) from execution_records e where e.plan_id = p.id and e.user_id = $8) as execution_count,
             (select sum(t.expected_minutes) from tasks t where t.plan_id = p.id and t.user_id = $8) as expected_minutes,
             (select sum(e.actual_minutes) from execution_records e where e.plan_id = p.id and e.user_id = $8) as actual_minutes
           from plans p
           where p.id = $1::uuid and p.user_id = $8
         ),
         saved as (
           insert into reflections (
             id, user_id, plan_id, workspace_key, completed_count, task_count, planned_day_count,
             reflected_day_count, unreflected_day_count, execution_count, expected_minutes,
             actual_minutes, concentration, body, next_plan_note, updated_at
           )
           select $5::uuid, $8, id, workspace_key, completed_count, task_count,
             planned_day_count, reflected_day_count,
             planned_day_count - reflected_day_count,
             execution_count, expected_minutes, actual_minutes,
             $2, $3, $4, now()
           from src
           on conflict (plan_id) do update set
             completed_count = excluded.completed_count,
             task_count = excluded.task_count,
             planned_day_count = excluded.planned_day_count,
             reflected_day_count = excluded.reflected_day_count,
             unreflected_day_count = excluded.unreflected_day_count,
             execution_count = excluded.execution_count,
             expected_minutes = excluded.expected_minutes,
             actual_minutes = excluded.actual_minutes,
             concentration = excluded.concentration,
             body = excluded.body,
             next_plan_note = excluded.next_plan_note,
             updated_at = now()
           returning id, plan_id
         ),
         nxt as (
           insert into plans (
             id, user_id, workspace_key, title, period_start, period_end, priority,
             success_criteria, expected_minutes, carried_concentration, carried_from_plan_id
           )
           select $6::uuid, $8, workspace_key,
             left($4, 80),
             period_end + 1,
             period_end + 7,
             priority,
             $4,
             null,
             $2,
             id
           from src
           on conflict (carried_from_plan_id) do update set
             title = excluded.title,
             period_start = excluded.period_start,
             period_end = excluded.period_end,
             carried_concentration = excluded.carried_concentration,
             success_criteria = excluded.success_criteria,
             priority = excluded.priority,
             updated_at = now()
           returning id
         ),
         carry_rev as (
           insert into plan_revisions (
             id, user_id, plan_id, revision_no, title, period_start, period_end, priority,
             success_criteria, expected_minutes
           )
           select $7::uuid, $8, p.id,
             coalesce((select max(revision_no) from plan_revisions r where r.plan_id = p.id and r.user_id = $8), 0) + 1,
             p.title, p.period_start, p.period_end, p.priority, p.success_criteria, p.expected_minutes
           from plans p
           where p.carried_from_plan_id = $1::uuid
             and p.user_id = $8
             and exists (select 1 from nxt)
             and (
               p.title is distinct from left($4, 80)
               or p.success_criteria is distinct from $4
               or p.carried_concentration is distinct from $2
               or p.period_start is distinct from (select period_end + 1 from src)
               or p.period_end is distinct from (select period_end + 7 from src)
             )
           returning plan_id
         )
         select (select id from saved) as id, (select id from nxt) as next_plan_id`,
        [
          data.planId,
          data.concentration,
          data.body,
          data.nextPlanNote,
          crypto.randomUUID(),
          crypto.randomUUID(),
          crypto.randomUUID(),
          userId,
        ],
      );
      if (!rows[0]?.id) throw new ForbiddenError("계획을 찾을 수 없거나 접근 권한이 없습니다.");
      return rows[0];
    });
  });

export const exportMyData = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const userId = context.userId;
    return runUserDb(userId, async (sql) => {
      const plans = await sql`
        select id, title, period_start, period_end, priority, success_criteria,
               expected_minutes, carried_concentration, carried_from_plan_id, created_at, updated_at
        from plans
        where user_id = ${userId}
        order by period_start, id
      `;
      const revisions = await sql`
        select id, plan_id, revision_no, title, period_start, period_end, priority,
               success_criteria, expected_minutes, revised_at
        from plan_revisions
        where user_id = ${userId}
        order by revised_at, revision_no
      `;
      const tasks = await sql`
        select id, plan_id, title, task_date, deadline, priority, tags,
               expected_minutes, note, status, progress_mark, created_at
        from tasks
        where user_id = ${userId}
        order by task_date, id
      `;
      const executions = await sql`
        select id, task_id, plan_id, started_at, ended_at, actual_minutes, actor, created_at
        from execution_records
        where user_id = ${userId}
        order by started_at, id
      `;
      const reflections = await sql`
        select id, plan_id, completed_count, task_count, planned_day_count,
               reflected_day_count, unreflected_day_count, execution_count,
               expected_minutes, actual_minutes, concentration, body, next_plan_note,
               created_at, updated_at
        from reflections
        where user_id = ${userId}
        order by created_at, id
      `;
      return {
        json: JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            plans,
            planRevisions: revisions,
            tasks,
            executionRecords: executions,
            reflections,
          },
          null,
          2,
        ),
      };
    });
  });

export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ confirm: z.literal(true) }))
  .handler(async ({ context }) => {
    const userId = context.userId;
    await runUserDb(userId, async (sql) => {
      await sql`delete from reflections where user_id = ${userId}`;
      await sql`delete from execution_records where user_id = ${userId}`;
      await sql`delete from tasks where user_id = ${userId}`;
      await sql`delete from plan_revisions where user_id = ${userId}`;
      await sql`delete from plans where user_id = ${userId}`;
      await sql`delete from "user" where id = ${userId}`;
    });
    return { deleted: true };
  });
