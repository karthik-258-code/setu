/**
 * Checks an event against the content graph. The engine's `replay` throws on an unknown concept
 * or chapter, so one bad stored event would break every view of the classroom.
 */
import type { ContentPack, StudentEvent } from "@setu/engine";

/** How far ahead of the server a phone's clock may run before its times are corrected. */
export const CLOCK_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/** Why the engine cannot replay `event` with `pack`, or null when it can. */
export function replayProblem(pack: ContentPack, event: StudentEvent): string | null {
  const unknown = (ids: readonly string[]) =>
    ids.find((id) => !Object.hasOwn(pack.graph.concepts, id));
  switch (event.type) {
    case "attempt":
    case "learn_viewed":
    case "teacher_override":
    case "mark_taught":
    case "assign": {
      const id = unknown([event.conceptId]);
      return id === undefined ? null : `unknown concept ${id}`;
    }
    case "readiness_completed": {
      if (!Object.hasOwn(pack.graph.chapters, event.chapterId)) {
        return `unknown chapter ${event.chapterId}`;
      }
      const { cleared, failed, uncertain, pending } = event.summary;
      const id = unknown([...cleared, ...failed, ...uncertain, ...pending]);
      return id === undefined ? null : `unknown concept ${id}`;
    }
    case "extension_lock":
    case "group_edit":
      return null;
  }
}

/** Why a new event must not be stored, or null when it is fine. */
export function newEventProblem(pack: ContentPack, event: StudentEvent): string | null {
  const problem = replayProblem(pack, event);
  if (problem !== null) return problem;
  // Question ids start with their concept id (ARCHITECTURE 6.1). The id is not looked up in the
  // pack: a phone that was offline may still send answers to a question a newer pack dropped.
  if (event.type === "attempt" && !event.questionId.startsWith(`${event.conceptId}.`)) {
    return `question ${event.questionId} does not belong to concept ${event.conceptId}`;
  }
  return null;
}

/**
 * Events dated more than a day ahead come from a phone with a wrong clock. The work is kept, but
 * its times are moved to just before `now`, one millisecond apart, in their original order.
 */
export function correctFutureTimes(events: readonly StudentEvent[], now: Date): StudentEvent[] {
  const limit = now.getTime() + CLOCK_TOLERANCE_MS;
  const ahead = events
    .filter((e) => Date.parse(e.ts) > limit)
    .sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts) || (a.id < b.id ? -1 : 1));
  if (ahead.length === 0) return [...events];
  const corrected = new Map(
    ahead.map((e, i) => [e, new Date(now.getTime() - (ahead.length - i)).toISOString()]),
  );
  return events.map((e) => {
    const ts = corrected.get(e);
    return ts === undefined ? e : { ...e, ts };
  });
}
