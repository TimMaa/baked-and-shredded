import { describe, expect, it } from "vitest";
import { computeRecovery } from "./recovery";
import type { Activity, Exercise, Session, SessionSet } from "@/types";

const H = 3600000;
const NOW = Date.parse("2026-12-13T12:00:00Z");

const exercise = (id: number, focusAreas: Record<string, number>): Exercise => ({
  id, name: `ex${id}`, description: null, tip: null, focusAreas, equipment: null, unilateral: false, loadType: "weighted", createdAt: "", archivedAt: null, noSuggest: false,
});
const squat = exercise(1, { Quads: 5, Glutes: 3 });
const calfRaise = exercise(2, { Calves: 5, Quads: 1 });

let nextId = 1;
function session(hoursAgo: number, exerciseId: number, setCount: number) {
  const id = nextId++;
  const at = new Date(NOW - hoursAgo * H).toISOString();
  const s: Session = { id, workoutId: 1, totalSetsPlanned: setCount, setsCompleted: setCount, startedAt: at, completedAt: at, rpe: null, notes: null, readiness: null, feedback: {} };
  const sets: SessionSet[] = Array.from({ length: setCount }, (_, i) => ({
    id: id * 100 + i, sessionId: id, workoutExerciseId: 1, exerciseId, setNumber: i + 1,
    targetReps: 10, targetWeight: 10, targetUnit: "kg", actualReps: 10, actualWeight: 10, status: "expected", completedAt: at,
  }));
  return { s, sets };
}

function recoveryOf(group: string, parts: { s: Session; sets: SessionSet[] }[], activities: Activity[] = []) {
  const result = computeRecovery({
    sessions: parts.map((p) => p.s), sets: parts.flatMap((p) => p.sets),
    exercises: [squat, calfRaise], activities, now: NOW,
  });
  return result.find((r) => r.group === group)!;
}

describe("computeRecovery", () => {
  it("keeps a muscle fatigued after heavy work even if lightly touched later", () => {
    const heavyMonday = session(26, squat.id!, 4); // Quads 4×5 = 20
    const lightTuesday = session(2, calfRaise.id!, 2); // Quads 2×1 = 2
    expect(recoveryOf("Quads", [heavyMonday, lightTuesday]).status).toBe("fatigued");
  });

  it("counts 5 sets as more fatigue than 1", () => {
    const five = recoveryOf("Quads", [session(30, squat.id!, 5)]);
    const one = recoveryOf("Quads", [session(30, squat.id!, 1)]);
    expect(five.load).toBeGreaterThan(one.load * 4);
    expect(five.status).toBe("fatigued");
    expect(one.status).toBe("fresh");
  });

  it("recovers fully about three days after a hard session", () => {
    expect(recoveryOf("Quads", [session(80, squat.id!, 4)]).status).toBe("fresh");
  });

  it("counts Activities by duration", () => {
    const football: Activity = { id: 1, name: "Football", durationMinutes: 90, muscleGroups: { Quads: 4 }, performedAt: new Date(NOW - 12 * H).toISOString(), notes: null };
    expect(recoveryOf("Quads", [], [football]).status).toBe("fatigued");
  });

  it("names what worked a muscle, most recent first", () => {
    const football: Activity = { id: 1, name: "Football", durationMinutes: 60, muscleGroups: { Quads: 4 }, performedAt: new Date(NOW - 50 * H).toISOString(), notes: null };
    expect(recoveryOf("Quads", [session(26, squat.id!, 2), session(2, calfRaise.id!, 1)], [football]).sources).toEqual(["ex2", "ex1", "Football"]);
    expect(recoveryOf("Quads", []).sources).toEqual([]);
  });

  it("ignores Sets from Sessions that aren't completed", () => {
    const active = session(1, squat.id!, 4);
    active.s.completedAt = null;
    expect(recoveryOf("Quads", [active]).hoursSinceWorked).toBeNull();
  });
});
