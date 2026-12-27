import { MASTERY_THRESHOLD, buildGapGroups, buildGapMap, buildWeeklyView, replay } from "@setu/engine";
import type {
  AttemptEvent,
  ClassroomStudent,
  GapGroup,
  GapMap,
  StudentEvent,
  WeeklyStudent,
  WeeklyView,
} from "@setu/engine";
import {
  chapterQuerySchema,
  classroomParamsSchema,
  evidenceParamsSchema,
  evidenceQuerySchema,
  launchRequestSchema,
  teacherEventRequestSchema,
} from "@setu/shared";
import type { ClassroomSummary, LaunchResponse, TeacherEventResponse } from "@setu/shared";
import type { FastifyPluginAsync } from "fastify";
import { claimsOf, teacherClassroom } from "../authz";
import { nowOf } from "../deps";
import type { ApiDeps } from "../deps";
import { ApiError, parseOr400 } from "../errors";
import { newEventProblem } from "../event-check";
import { packFor, replayStudent, replayableEvents } from "../replay";
import type { StoredClassroom } from "../store";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function summary(c: StoredClassroom): ClassroomSummary {
  return { id: c.id, classLevel: c.classLevel, section: c.section, code: c.code, launchedChapters: c.launchedChapters };
}

const isAttempt = (e: StudentEvent): e is AttemptEvent => e.type === "attempt";

/**
 * GET /classrooms, POST /classrooms/:id/launch, GET gapmap, groups, evidence and weekly, and
 * POST /classrooms/:id/events (ARCHITECTURE 8.1). Every view is built by the engine from events.
 */
export const teacherRoutes: FastifyPluginAsync<{ deps: ApiDeps }> = async (app, { deps }) => {
  async function chapterView(
    request: Parameters<typeof teacherClassroom>[1],
    chapterId: string,
    classroomId: string,
    scope: "individual" | "aggregate" = "individual",
  ) {
    const { classroom, teacherId } = await teacherClassroom(deps, request, classroomId, scope);
    const pack = await packFor(deps, chapterId);
    const students = await deps.store.studentsInClassroom(classroom.id);
    const rows = await Promise.all(
      students.map(async (s) => {
        const events = await replayableEvents(deps, pack, s.id);
        return { student: s, events, state: replay(pack, events, s.id) };
      }),
    );
    return { classroom, teacherId, pack, rows };
  }

  app.get("/classrooms", async (request): Promise<ClassroomSummary[]> => {
    const { sub } = claimsOf(deps, request, "teacher");
    return (await deps.store.classroomsForTeacher(sub)).map(summary);
  });

  app.post("/classrooms/:id/launch", async (request): Promise<LaunchResponse> => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const body = parseOr400(launchRequestSchema, request.body);
    const { classroom } = await teacherClassroom(deps, request, id);
    const pack = await packFor(deps, body.chapterId);
    if (!pack.graph.chapters[body.chapterId]) {
      throw new ApiError(404, "NOT_FOUND", `Unknown chapter ${body.chapterId}`);
    }
    const launch: LaunchResponse = {
      chapterId: body.chapterId,
      trimmed: [...new Set(body.trimmed)],
      launchedAt: nowOf(deps).toISOString(),
    };
    await deps.store.setLaunchedChapters(classroom.id, [
      ...classroom.launchedChapters.filter((l) => l.chapterId !== body.chapterId),
      launch,
    ]);
    return launch;
  });

  app.get("/classrooms/:id/gapmap", async (request): Promise<GapMap> => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const { chapterId } = parseOr400(chapterQuerySchema, request.query);
    const { pack, rows } = await chapterView(request, chapterId, id);
    const students: ClassroomStudent[] = rows.map((r) => ({
      studentId: r.student.id,
      displayName: r.student.firstName,
      rollNo: r.student.rollNo,
      state: r.state,
    }));
    return buildGapMap(pack, chapterId, students);
  });

  // Aggregates only (no names, ids or answers): for coordinators, and teachers may use it too.
  app.get("/classrooms/:id/summary", async (request) => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const { chapterId } = parseOr400(chapterQuerySchema, request.query);
    const { pack, rows } = await chapterView(request, chapterId, id, "aggregate");
    const students: ClassroomStudent[] = rows.map((r) => ({
      studentId: r.student.id,
      displayName: r.student.firstName,
      rollNo: r.student.rollNo,
      state: r.state,
    }));
    const map = buildGapMap(pack, chapterId, students);
    const attempts = Object.fromEntries(rows.map((r) => [r.student.id, r.events.filter(isAttempt)]));
    const groups = buildGapGroups(pack, chapterId, students, attempts);
    return {
      chapterId,
      students: map.rows.length,
      readinessDone: map.rows.filter((r) => r.readinessDone).length,
      concepts: [...map.columns.prerequisites, ...map.columns.chapter].map((conceptId) => {
        const values = map.rows
          .map((r) => r.mastery[conceptId])
          .filter((v): v is number => typeof v === "number");
        return {
          conceptId,
          started: values.length,
          mastered: values.filter((v) => v >= MASTERY_THRESHOLD).length,
          averagePKnown: values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length,
        };
      }),
      groups: groups.map((g) => ({
        id: g.id,
        kind: g.kind,
        ...(g.conceptId !== undefined ? { conceptId: g.conceptId } : {}),
        students: g.studentIds.length,
      })),
    };
  });

  app.get("/classrooms/:id/groups", async (request): Promise<GapGroup[]> => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const { chapterId } = parseOr400(chapterQuerySchema, request.query);
    const { pack, rows } = await chapterView(request, chapterId, id);
    const students: ClassroomStudent[] = rows.map((r) => ({
      studentId: r.student.id,
      displayName: r.student.firstName,
      rollNo: r.student.rollNo,
      state: r.state,
    }));
    const attempts = Object.fromEntries(rows.map((r) => [r.student.id, r.events.filter(isAttempt)]));
    return buildGapGroups(pack, chapterId, students, attempts);
  });

  app.get("/classrooms/:id/students/:sid/evidence", async (request): Promise<AttemptEvent[]> => {
    const { id, sid } = parseOr400(evidenceParamsSchema, request.params);
    const { conceptId } = parseOr400(evidenceQuerySchema, request.query);
    const { classroom } = await teacherClassroom(deps, request, id);
    const student = await deps.store.studentById(sid);
    if (!student || student.classroomId !== classroom.id) {
      throw new ApiError(404, "NOT_FOUND", `Student ${sid} is not in this classroom`);
    }
    return (await deps.store.eventsForStudent(sid)).filter(isAttempt).filter((a) => a.conceptId === conceptId);
  });

  app.get("/classrooms/:id/weekly", async (request): Promise<WeeklyView> => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const { chapterId } = parseOr400(chapterQuerySchema, request.query);
    const { pack, rows } = await chapterView(request, chapterId, id);
    const to = nowOf(deps);
    const students: WeeklyStudent[] = rows.map((r) => ({
      studentId: r.student.id,
      displayName: r.student.firstName,
      rollNo: r.student.rollNo,
      events: r.events,
    }));
    return buildWeeklyView(pack, chapterId, students, new Date(to.getTime() - WEEK_MS).toISOString(), to.toISOString());
  });

  app.post("/classrooms/:id/events", async (request): Promise<TeacherEventResponse> => {
    const { id } = parseOr400(classroomParamsSchema, request.params);
    const event = parseOr400(teacherEventRequestSchema, request.body) as StudentEvent;
    const { classroom, teacherId } = await teacherClassroom(deps, request, id);
    const student = await deps.store.studentById(event.studentId);
    if (!student || student.classroomId !== classroom.id) {
      throw new ApiError(403, "FORBIDDEN", "The student is not in this classroom");
    }
    if ("teacherId" in event && event.teacherId !== teacherId) {
      throw new ApiError(403, "FORBIDDEN", "teacherId must be the signed-in teacher");
    }
    if (event.type === "attempt" && event.source !== "paper") {
      throw new ApiError(400, "BAD_REQUEST", "Teachers can only enter paper attempts");
    }
    const latest = classroom.launchedChapters[classroom.launchedChapters.length - 1];
    const pack = latest ? await packFor(deps, latest.chapterId) : undefined;
    const problem = pack ? newEventProblem(pack, event) : null;
    if (problem !== null) throw new ApiError(400, "BAD_REQUEST", problem);
    await deps.store.insertEvents([event], { teacherId });
    if ((await deps.store.eventOwners([event.id])).get(event.id) !== student.id) {
      throw new ApiError(409, "CONFLICT", "event id is already in use");
    }
    if (pack) {
      await deps.store.saveMaterialised(student.id, await replayStudent(deps, pack, student.id));
    }
    return { id: event.id, serverTime: nowOf(deps).toISOString() };
  });
};
