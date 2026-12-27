import type { StudentEvent } from "@setu/engine";
import { errorResponseSchema, syncResponseSchema } from "@setu/shared";
import { describe, expect, it } from "vitest";
import { goldenPack } from "../../../packages/engine/test/golden/load";
import { buildApp } from "../src/app";
import { hashSecret } from "../src/auth";
import { correctFutureTimes } from "../src/event-check";
import { MemoryStore } from "../src/memory-store";

const pack = goldenPack();
const CHAPTER = pack.chapterId;
const START = Date.parse("2026-11-01T00:00:00.000Z");

async function setup() {
  const store = new MemoryStore({
    teachers: [
      { id: "t1", schoolId: "sch", name: "Lakshmi", email: "t@school.test", passwordHash: await hashSecret("pw"), role: "teacher" },
    ],
    classrooms: [
      {
        id: "c1",
        schoolId: "sch",
        classLevel: 8,
        section: "B",
        code: "GOLD8B",
        launchedChapters: [{ chapterId: CHAPTER, trimmed: [], launchedAt: "2026-10-27T00:00:00.000Z" }],
      },
    ],
    students: [
      { id: "s1", classroomId: "c1", firstName: "Anjali", rollNo: "1", pinHash: await hashSecret("1111"), lang: "te" },
      { id: "s2", classroomId: "c1", firstName: "Ravi", rollNo: "2", pinHash: await hashSecret("2222"), lang: "te" },
    ],
    assignments: { t1: ["c1"] },
  });
  const clock = { ms: START };
  const app = buildApp(
    {},
    { store, tokenSecret: "test-secret", now: () => new Date(clock.ms), loadPack: async () => pack },
  );
  const post = (url: string, payload: object, headers = {}) => app.inject({ method: "POST", url, payload, headers });
  const studentLogin = (rollNo: string, pin: string) =>
    post("/auth/student/login", { classroomCode: "GOLD8B", rollNo, pin });
  const teacherLogin = (password: string) => post("/auth/teacher/login", { email: "t@school.test", password });
  const bearer = (res: { json: () => { accessToken: string } }) => ({ authorization: `Bearer ${res.json().accessToken}` });
  const s1 = bearer(await studentLogin("1", "1111"));
  const s2 = bearer(await studentLogin("2", "2222"));
  const teacher = bearer(await teacherLogin("pw"));
  const sync = async (headers: object, events: object[]) => {
    const res = await post("/sync", { deviceId: "d", events }, headers);
    expect(res.statusCode).toBe(200);
    return syncResponseSchema.parse(res.json());
  };
  const views = async () => {
    const codes: number[] = [];
    for (const view of ["gapmap", "groups", "weekly", "summary"]) {
      const url = `/classrooms/c1/${view}?chapterId=${CHAPTER}`;
      codes.push((await app.inject({ method: "GET", url, headers: teacher })).statusCode);
    }
    return codes;
  };
  return { app, store, clock, post, studentLogin, teacherLogin, s1, s2, teacher, sync, views };
}

let n = 0;
function attempt(over: object = {}): StudentEvent {
  n += 1;
  return {
    type: "attempt",
    id: `e-${n}`,
    studentId: "s1",
    ts: "2026-10-31T00:00:00.000Z",
    questionId: "M6.G.A.Q1",
    conceptId: "M6.G.A",
    mode: "readiness",
    difficulty: 1,
    correct: true,
    hintsUsed: 0,
    timeMs: 1000,
    source: "device",
    ...over,
  } as StudentEvent;
}

describe("events that do not fit the content", () => {
  it("rejects them one by one and keeps the good ones", async () => {
    const { sync, s1, views } = await setup();
    const good = attempt();
    const summary = { chapterId: CHAPTER, cleared: ["NOPE"], failed: [], uncertain: [], pending: [], itemsUsed: 1, advancedEntry: false, misconceptions: {}, completedAt: "2026-10-31T00:00:00.000Z" };
    const readiness = { type: "readiness_completed", studentId: "s1", ts: "2026-10-31T00:00:00.000Z" };
    const body = await sync(s1, [
      attempt({ conceptId: "NOPE", questionId: "NOPE.Q1" }),
      attempt({ conceptId: "toString", questionId: "toString.Q1" }),
      attempt({ questionId: "M7.G.B.Q2" }),
      { ...readiness, id: "r1", chapterId: "CH.NOPE", summary },
      { ...readiness, id: "r2", chapterId: CHAPTER, summary },
      good,
    ]);
    expect(body.accepted).toEqual([good.id]);
    expect(body.rejected.map((r) => r.reason)).toEqual([
      "unknown concept NOPE",
      "unknown concept toString",
      "question M7.G.B.Q2 does not belong to concept M6.G.A",
      "unknown chapter CH.NOPE",
      "unknown concept NOPE",
    ]);
    expect(await views()).toEqual([200, 200, 200, 200]);
  });

  it("skips a bad event that is already stored, so the class still loads and the student can sync", async () => {
    const { store, sync, s1, views, app } = await setup();
    await store.insertEvents([attempt({ conceptId: "NOPE" })], { deviceId: "old" });
    expect(await views()).toEqual([200, 200, 200, 200]);
    const good = attempt();
    expect((await sync(s1, [good])).accepted).toEqual([good.id]);
    const state = await app.inject({ method: "GET", url: "/me/state", headers: s1 });
    expect(state.json()).toMatchObject({ eventCount: 1 });
  });

  it("refuses a teacher event for an unknown concept", async () => {
    const { post, teacher, store } = await setup();
    const event = { type: "mark_taught", id: "m1", studentId: "s1", ts: "2026-10-31T00:00:00.000Z", teacherId: "t1", conceptId: "NOPE" };
    const res = await post("/classrooms/c1/events", event, teacher);
    expect(res.statusCode).toBe(400);
    expect(store.events.size).toBe(0);
  });
});

describe("event ids", () => {
  it("rejects an id another student already used, and accepts a resend of your own", async () => {
    const { sync, s1, s2, store, post, teacher } = await setup();
    const mine = attempt({ id: "same" });
    expect((await sync(s1, [mine])).accepted).toEqual(["same"]);
    expect((await sync(s1, [mine])).accepted).toEqual(["same"]);
    const theirs = await sync(s2, [attempt({ id: "same", studentId: "s2" })]);
    expect(theirs.accepted).toEqual([]);
    expect(theirs.rejected).toEqual([{ id: "same", reason: "event id is already in use" }]);
    const paper = await post("/classrooms/c1/events", attempt({ id: "same", studentId: "s2", source: "paper" }), teacher);
    expect(paper.statusCode).toBe(409);
    expect(store.events.size).toBe(1);
  });
});

describe("phones with a wrong clock", () => {
  it("keeps work dated far ahead but moves it to now, in order", async () => {
    const { sync, s1, store } = await setup();
    const late = attempt({ ts: "2099-01-01T00:00:01.000Z" });
    const early = attempt({ ts: "2099-01-01T00:00:00.000Z" });
    const normal = attempt();
    expect((await sync(s1, [late, early, normal])).accepted).toHaveLength(3);
    const stored = await store.eventsForStudent("s1");
    expect(stored.map((e) => e.id)).toEqual([normal.id, early.id, late.id]);
    expect(stored.every((e) => Date.parse(e.ts) < START)).toBe(true);
  });

  it("leaves a clock that is less than a day ahead alone", () => {
    const e = attempt({ ts: "2026-11-01T23:00:00.000Z" });
    expect(correctFutureTimes([e], new Date(START))).toEqual([e]);
  });
});

describe("guessing a PIN or password", () => {
  it("makes an account wait after five wrong tries, longer each time, without affecting others", async () => {
    const { studentLogin, clock } = await setup();
    for (let i = 0; i < 5; i++) expect((await studentLogin("1", "9999")).statusCode).toBe(401);
    const blocked = await studentLogin("1", "1111");
    expect(blocked.statusCode).toBe(429);
    expect(errorResponseSchema.parse(blocked.json()).error.code).toBe("TOO_MANY_ATTEMPTS");
    expect((await studentLogin("2", "2222")).statusCode).toBe(200);

    clock.ms += 61_000;
    expect((await studentLogin("1", "9999")).statusCode).toBe(401);
    clock.ms += 61_000;
    expect((await studentLogin("1", "1111")).statusCode).toBe(429);
    clock.ms += 60_000;
    expect((await studentLogin("1", "1111")).statusCode).toBe(200);
    expect((await studentLogin("1", "9999")).statusCode).toBe(401);
  });

  it("counts tries sent at the same time", async () => {
    const { studentLogin } = await setup();
    const codes = (await Promise.all(Array.from({ length: 12 }, () => studentLogin("1", "9999")))).map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401)).toHaveLength(5);
    expect(codes.filter((c) => c === 429)).toHaveLength(7);
  });

  it("protects teacher passwords too", async () => {
    const { teacherLogin } = await setup();
    for (let i = 0; i < 5; i++) await teacherLogin("nope");
    expect((await teacherLogin("pw")).statusCode).toBe(429);
  });
});
