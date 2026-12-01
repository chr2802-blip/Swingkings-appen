import type { ActivityKind, Prisma, Venue } from "@prisma/client";
import { prisma } from "./prisma";
import { teamDb } from "./team-db";
import { distribute, type Candidate } from "./distribution";
import { notify as notifyTeam } from "./notifications";
import { kickoffLabel, startOfDayInZone } from "./time";

/**
 * "Still to do" as a where clause; every query meaning that uses it. Nobody ticks a job
 * off: it is done once its activity's day is over (on the team's clock, so the kit washed
 * after the match is still a job that evening). A job with no activity is done once its
 * deadline's day is over, and one with neither never is. Jobs ticked off back when that
 * could be done (`doneAt`) stay done.
 */
export function openTask(now: Date = new Date()) {
  const today = startOfDayInZone(now);
  return {
    doneAt: null,
    AND: [
      {
        OR: [
          { match: { startsAt: { gte: today } } },
          { matchId: null, OR: [{ dueAt: null }, { dueAt: { gte: today } }] },
        ],
      },
    ],
  } satisfies Prisma.TaskWhereInput;
}

/** The same as `openTask`, for a job already read: `dueAt` and its activity's start. */
export function isTaskOpen(
  task: { doneAt: Date | null; dueAt: Date | null; match: { startsAt: Date } | null },
  now: Date = new Date(),
) {
  if (task.doneAt) return false;
  const today = startOfDayInZone(now);
  if (task.match) return task.match.startsAt >= today;
  return task.dueAt === null || task.dueAt >= today;
}

/** How far back a job counts towards somebody's share: one season and a bit. */
const LOAD_WINDOW_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Everybody on the team the distribution may pick, with how many jobs each has had in
 * the window and when they last got one.
 *
 * Reads `TaskAssignee` through `prisma` with the team named in the relation filter:
 * assignees carry no `teamId` of their own, so `teamDb` refuses them.
 */
export async function taskCandidates(teamId: string, now: Date = new Date()): Promise<Candidate[]> {
  const members = await teamDb(teamId).teamMember.findMany({
    where: { takesTasks: true },
    select: { userId: true },
  });
  const since = new Date(now.getTime() - LOAD_WINDOW_MS);
  const loads = await prisma.taskAssignee.groupBy({
    by: ["userId"],
    where: { userId: { in: members.map((m) => m.userId) }, task: { teamId, createdAt: { gte: since } } },
    _count: { _all: true },
    _max: { createdAt: true },
  });
  const byUser = new Map(loads.map((row) => [row.userId, row]));
  return members.map(({ userId }) => ({
    userId,
    load: byUser.get(userId)?._count._all ?? 0,
    lastAssignedAt: byUser.get(userId)?._max.createdAt ?? null,
  }));
}

export type Job = {
  title: string;
  description: string | null;
  matchId: string | null;
  dueAt: Date | null;
  /** How many people to hand it to. 0 leaves it unassigned for somebody to take. */
  people: number;
};

/**
 * Creates the jobs and hands each one out fairly. Returns the tasks with who got them.
 * `notify: false` hands them out without a push: the KampKlar sync does that, so a
 * morning's new matches do not wake the team.
 */
export async function createDistributedTasks(
  teamId: string,
  jobs: Job[],
  createdById: string | null,
  { notify = true }: { notify?: boolean } = {},
) {
  if (jobs.length === 0) return [];
  const picks = distribute(await taskCandidates(teamId), jobs);
  const db = teamDb(teamId);
  const tasks = await db.$transaction(
    jobs.map((job, index) =>
      db.task.create({
        data: {
          teamId,
          title: job.title,
          description: job.description,
          matchId: job.matchId,
          dueAt: job.dueAt,
          createdById,
          assignees: { create: picks[index]!.map((userId) => ({ userId })) },
        },
        select: { id: true, title: true, matchId: true, assignees: { select: { userId: true } } },
      }),
    ),
  );
  // Everybody hears about the job they were handed, except whoever handed it out.
  for (const task of notify ? tasks : []) {
    await notifyTeam(
      teamId,
      task.assignees.map((a) => a.userId),
      createdById,
      {
        category: "TASKS",
        title: `Ny opgave: ${task.title}`,
        body: "Du er blevet valgt til en opgave på holdet.",
        url: taskUrl(task),
        tag: `task-${task.id}`,
        taskId: task.id,
      },
    );
  }
  return tasks;
}

export type ActivityRef = { id: string; startsAt: Date; isHome?: boolean | null };

/**
 * The automatic standard jobs that go on a match: those for every match, plus those for
 * home or away matches when it is that. When the feed does not say which side the team
 * is, every automatic job goes on — one too many is deleted, one missing is found on
 * match day.
 */
export function venuesFor(isHome: boolean | null | undefined): Venue[] {
  if (isHome === true) return ["ALL", "HOME"];
  if (isHome === false) return ["ALL", "AWAY"];
  return ["ALL", "HOME", "AWAY"];
}

/** The query parameter that opens a job's sheet on its activity's "Opgaver" tab. */
export const OPEN_TASK_PARAM = "opgave";

/**
 * Where a job is opened: its sheet, over its activity's "Opgaver" tab. An old job with
 * no activity has its own page.
 */
export function taskUrl(task: { id: string; matchId: string | null }) {
  return task.matchId ? `/aktiviteter/${task.matchId}/opgaver?${OPEN_TASK_PARAM}=${task.id}` : `/opgaver/${task.id}`;
}

/**
 * The team's standard jobs, added to one activity and handed out. `which` picks them:
 * a list of template ids (anything not the team's is ignored, being read through the
 * team), or "auto" for the ones the KampKlar sync adds by itself — those for every
 * match, and those for home or away when the activity is that (`venuesFor`).
 */
export async function addTemplatesToActivity(
  teamId: string,
  activity: ActivityRef,
  createdById: string | null,
  which: string[] | "auto",
  options: { notify?: boolean } = {},
) {
  if (Array.isArray(which) && which.length === 0) return [];
  const templates = await teamDb(teamId).taskTemplate.findMany({
    where: { ...(which === "auto" ? { autoAdd: true, autoVenue: { in: venuesFor(activity.isHome) } } : { id: { in: which } }) },
    orderBy: { createdAt: "asc" },
  });
  return createDistributedTasks(
    teamId,
    templates.map((template) => ({
      title: template.title,
      description: template.description,
      matchId: activity.id,
      dueAt: activity.startsAt,
      people: template.people,
    })),
    createdById,
    options,
  );
}

/**
 * Copies another activity's jobs onto this one — "the same as last year's
 * afslutningsfest". Each copy goes to as many people as the original had (at least one),
 * chosen afresh by the fair distribution, and keeps its deadline's distance from the
 * start: due two days before then is due two days before now. Who did what, and whether
 * it was done, is not copied. `fromId` is looked up on the team, so another team's
 * activity copies nothing.
 */
export async function copyTasksFromActivity(
  teamId: string,
  fromId: string,
  to: ActivityRef,
  createdById: string | null,
) {
  if (fromId === to.id) return [];
  const source = await teamDb(teamId).match.findFirst({
    where: { id: fromId },
    select: {
      startsAt: true,
      tasks: {
        orderBy: { createdAt: "asc" },
        select: { title: true, description: true, dueAt: true, _count: { select: { assignees: true } } },
      },
    },
  });
  if (!source) return [];
  return createDistributedTasks(
    teamId,
    source.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      matchId: to.id,
      dueAt: task.dueAt ? new Date(to.startsAt.getTime() + (task.dueAt.getTime() - source.startsAt.getTime())) : to.startsAt,
      people: Math.max(1, task._count.assignees),
    })),
    createdById,
  );
}

/**
 * An activity got a new start time: its open jobs keep their distance from the start, so
 * a job due at kickoff is still due at kickoff. The reminder may come again, since the
 * deadline is new. Done jobs and jobs with no deadline are left as they were.
 */
export async function moveTaskDeadlines(teamId: string, matchId: string, from: Date, to: Date) {
  const moves = await taskDeadlineMoves(teamId, matchId, from, to);
  if (moves.length > 0) await teamDb(teamId).$transaction(moves);
  return moves.length;
}

/**
 * The writes that move an activity's open jobs along with it, unsent, for a transaction of
 * the caller's (`moveTaskDeadlines`, the KampKlar sync).
 */
export async function taskDeadlineMoves(teamId: string, matchId: string, from: Date, to: Date) {
  const shift = to.getTime() - from.getTime();
  if (shift === 0) return [];
  const db = teamDb(teamId);
  const tasks = await db.task.findMany({
    where: { matchId, doneAt: null, dueAt: { not: null } },
    select: { id: true, dueAt: true },
  });
  return tasks.map((task) =>
    db.task.update({
      where: { id: task.id },
      data: { dueAt: new Date(task.dueAt!.getTime() + shift), lastNotifiedAt: null },
    }),
  );
}

export type ActivityMove = {
  id: string;
  kind: ActivityKind;
  title: string;
  opponent: string | null;
  from: Date;
  to: Date;
};

const MOVED_TITLE: Record<ActivityKind, string> = {
  MATCH: "Kampen er flyttet 📅",
  TRAINING: "Træningen er flyttet 📅",
  OTHER: "Aktiviteten er flyttet 📅",
};

/** Past this many moves at once, the team hears one summary rather than one push each. */
export const MAX_SEPARATE_MOVE_PUSHES = 3;

/**
 * Tells the team (but not whoever made the change) that upcoming activities got a new
 * time. Many at once — KampKlar shuffling a training plan — become one push.
 */
export async function announceActivityMoves(teamId: string, moves: ActivityMove[], actorId: string | null) {
  if (moves.length === 0) return;
  const members = await teamDb(teamId).teamMember.findMany({ select: { userId: true } });
  const to = members.map((m) => m.userId);
  if (moves.length > MAX_SEPARATE_MOVE_PUSHES) {
    await notifyTeam(teamId, to, actorId, {
      category: "ACTIVITIES",
      title: "Nye tidspunkter 📅",
      body: `${moves.length} aktiviteter har fået nyt tidspunkt.`,
      url: "/aktiviteter",
      tag: "activity-moves",
    });
    return;
  }
  for (const move of moves) {
    const name = move.kind === "MATCH" && move.opponent ? `Mod ${move.opponent}` : move.title;
    await notifyTeam(teamId, to, actorId, {
      category: "ACTIVITIES",
      matchId: move.id,
      title: MOVED_TITLE[move.kind],
      body: `${name}: nu ${kickoffLabel(move.to)} (før ${kickoffLabel(move.from)}).`,
      url: `/aktiviteter/${move.id}`,
      tag: `activity-${move.id}`,
    });
  }
}
