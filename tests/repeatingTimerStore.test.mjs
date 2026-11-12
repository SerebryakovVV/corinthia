import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const compile = source => ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext }
}).outputText;
const asModule = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const datesUrl = asModule(compile(await readFile(new URL("../src/repeatingTaskDates.ts", import.meta.url), "utf8")));
const source = await readFile(new URL("../src/repeatingTimerStore.ts", import.meta.url), "utf8");
const compiled = compile(source)
  .replace('"@tauri-apps/api/core"', JSON.stringify(asModule("export const invoke = async () => { throw new Error('Unexpected native command in test'); };")))
  .replace('"zustand"', JSON.stringify(import.meta.resolve("zustand")))
  .replace('"./repeatingTaskDates"', JSON.stringify(datesUrl));
const { createRepeatingTimerStore, taskWithTimerTime } = await import(asModule(compiled));
const { addCalendarDays, localDay, timeMinutes, timerProgress } = await import(datesUrl);

process.env.TZ = "America/New_York";
const day = value => Math.floor(new Date(`${value}T00:00:00`).getTime() / 1000);
const date = day("2026-10-05");
const noon = date + 12 * 3600;
const schedule = { frequency: "daily", days: [], monthDays: [], target: 3, interval: 1, timesPerDay: 1, durationMinutes: 40 };
const task = (overrides = {}) => ({
  id: 1, taskId: 10, name: "Practice", startDate: date, days: 1234567,
  completedDates: [], schedule, timeEntries: [], ...overrides
});
const timer = (overrides = {}) => ({
  repeatingTaskId: 1, taskId: 10, name: "Practice", startedAt: noon, checkpointAt: noon, ...overrides
});
const snapshot = (overrides = {}) => ({ timer: null, tasks: [task()], now: noon, ...overrides });
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => { resolve = accept; reject = decline; });
  return { promise, resolve, reject };
};

test("screen subscribers can unmount and remount without stopping or duplicating the shared timer", async () => {
  let now = noon;
  const calls = [];
  const store = createRepeatingTimerStore(async (command, args) => {
    calls.push({ command, args });
    return snapshot({ timer: timer() });
  }, () => now);
  await store.getState().start(1);
  const firstScreen = store.getState();
  const unsubscribe = store.subscribe(() => {});
  unsubscribe();
  now += 17;
  store.getState().tick();
  const nextScreen = store.getState();
  assert.equal(nextScreen.timer, firstScreen.timer);
  assert.equal(nextScreen.start, firstScreen.start);
  assert.equal(nextScreen.pause, firstScreen.pause);
  assert.equal(nextScreen.now, now);
  assert.equal(timeMinutes(taskWithTimerTime(task(), nextScreen.entries[1], nextScreen.timer, now), date), 17 / 60);
  assert.deepEqual(calls, [{ command: "start_repeating_task_timer", args: { repeatingTaskId: 1 } }]);
});

test("an in-flight poll finishes before a queued start so its stale snapshot cannot overwrite the new timer", async () => {
  const poll = deferred();
  const start = deferred();
  const commands = [];
  const store = createRepeatingTimerStore((command, args) => {
    commands.push({ command, args });
    return command === "get_repeating_timer_state" ? poll.promise : start.promise;
  }, () => noon);
  const pollRequest = store.getState().refresh();
  const startRequest = store.getState().start(1);
  assert.equal(store.getState().busy, true);
  assert.deepEqual(commands.map(entry => entry.command), ["get_repeating_timer_state"]);
  poll.resolve(snapshot());
  await pollRequest;
  assert.deepEqual(commands.map(entry => entry.command), ["get_repeating_timer_state", "start_repeating_task_timer"]);
  const started = timer({ startedAt: noon + 2, checkpointAt: noon + 2 });
  start.resolve(snapshot({ timer: started, now: noon + 2 }));
  await startRequest;
  assert.equal(store.getState().timer, started);
  assert.equal(store.getState().now, noon + 2);
  assert.equal(store.getState().busy, false);
  assert.equal(store.getState().ready, true);
});

test("rapid repeated mutations and polls share the pending operation instead of sending duplicate commands", async () => {
  const response = deferred();
  const commands = [];
  const store = createRepeatingTimerStore((command, args) => {
    commands.push({ command, args });
    return response.promise;
  }, () => noon);
  const first = store.getState().start(1);
  const second = store.getState().start(1);
  const other = store.getState().start(2);
  const pause = store.getState().pause(1);
  const poll = store.getState().refresh(true);
  assert.equal(first, second);
  assert.equal(first, other);
  assert.equal(first, pause);
  assert.equal(first, poll);
  assert.equal(commands.length, 1);
  response.resolve(snapshot({ timer: timer() }));
  await Promise.all([first, second, other, pause, poll]);
  assert.deepEqual(commands, [{ command: "start_repeating_task_timer", args: { repeatingTaskId: 1 } }]);
  assert.equal(store.getState().timer.repeatingTaskId, 1);
  assert.equal(store.getState().busy, false);
});

test("a failed pause retains the timer and elapsed time until a successful retry saves its exact seconds", async () => {
  let now = noon;
  let pauseAttempts = 0;
  const running = timer();
  const store = createRepeatingTimerStore(async command => {
    if (command === "get_repeating_timer_state") return snapshot({ timer: running });
    if (++pauseAttempts === 1) throw new Error("Disk unavailable");
    return snapshot({ now, tasks: [task({ timeEntries: [{ date, minutes: 0, seconds: now - noon }] })] });
  }, () => now);
  await store.getState().refresh();
  now += 7;
  store.getState().tick();
  await store.getState().pause(1);
  const failed = store.getState();
  assert.equal(failed.timer, running);
  assert.equal(failed.now, now);
  assert.equal(failed.busy, false);
  assert.match(failed.error, /Disk unavailable/);
  assert.equal(timeMinutes(taskWithTimerTime(task(), failed.entries[1], failed.timer, now), date), 7 / 60);
  now += 6;
  store.getState().tick();
  await store.getState().pause(1);
  const paused = store.getState();
  assert.equal(paused.timer, null);
  assert.equal(paused.error, null);
  assert.equal(paused.entries[1][0].seconds, 13);
  assert.equal(paused.now, now);
  assert.equal(pauseAttempts, 2);
});

test("timer projections add exact seconds to the matching task and retain all other logged days", () => {
  const yesterday = addCalendarDays(date, -1);
  const savedEntries = [{ date: yesterday, minutes: 3, seconds: 183 }, { date, minutes: 2, seconds: 123 }];
  const original = task({ timeEntries: [{ date, minutes: 90 }] });
  const projected = taskWithTimerTime(original, savedEntries, timer(), noon + 17);
  assert.deepEqual(projected.timeEntries, [savedEntries[0], { date, minutes: 2, seconds: 140 }]);
  assert.equal(timeMinutes(projected, date), 140 / 60);
  assert.deepEqual(savedEntries, [{ date: yesterday, minutes: 3, seconds: 183 }, { date, minutes: 2, seconds: 123 }]);
  assert.deepEqual(original.timeEntries, [{ date, minutes: 90 }]);
  const otherTask = task({ id: 2, timeEntries: savedEntries });
  assert.equal(taskWithTimerTime(otherTask, undefined, timer(), noon + 17), otherTask);
  assert.equal(taskWithTimerTime(original, undefined, null, noon + 17), original);
});

test("a checkpoint does not get counted twice, and a backward clock never subtracts saved time", () => {
  const saved = task({ timeEntries: [{ date, minutes: 0, seconds: 17 }] });
  const checkpoint = timer({ checkpointAt: noon + 17 });
  assert.equal(taskWithTimerTime(saved, undefined, checkpoint, noon + 17), saved);
  assert.equal(taskWithTimerTime(saved, undefined, checkpoint, noon + 10), saved);
  const projected = taskWithTimerTime(saved, undefined, checkpoint, noon + 25);
  assert.equal(projected.timeEntries[0].seconds, 25);
  assert.equal(projected.timeEntries[0].minutes, 0);
});

test("midnight allocation waits for the backend instead of putting yesterday's elapsed seconds into today", () => {
  const tomorrow = addCalendarDays(date, 1);
  const saved = task({ timeEntries: [{ date, minutes: 10, seconds: 600 }] });
  const beforeMidnight = timer({ startedAt: tomorrow - 20, checkpointAt: tomorrow - 5 });
  assert.equal(taskWithTimerTime(saved, undefined, beforeMidnight, tomorrow + 10), saved);
  assert.equal(timeMinutes(saved, tomorrow), 0);
  const checkpointedEntries = [{ date, minutes: 10, seconds: 605 }, { date: tomorrow, minutes: 0, seconds: 10 }];
  const afterCheckpoint = taskWithTimerTime(saved, checkpointedEntries,
    timer({ startedAt: tomorrow - 20, checkpointAt: tomorrow + 10 }), tomorrow + 13);
  assert.equal(timeMinutes(afterCheckpoint, date), 605 / 60);
  assert.equal(timeMinutes(afterCheckpoint, tomorrow), 13 / 60);
  assert.equal(localDay(afterCheckpoint.timeEntries[1].date), tomorrow);
});

test("unscheduled days are not projected and a day's timer total stays within 24 hours", () => {
  const fridayOnly = task({ schedule: { ...schedule, frequency: "weekdays", days: [5] } });
  assert.equal(taskWithTimerTime(fridayOnly, undefined, timer(), noon + 20), fridayOnly);
  const nearlyFull = task({ timeEntries: [{ date, minutes: 1439, seconds: 86395 }] });
  const projected = taskWithTimerTime(nearlyFull, undefined, timer(), noon + 20);
  assert.equal(projected.timeEntries[0].seconds, 86400);
  assert.equal(projected.timeEntries[0].minutes, 1440);
});

test("a manual saved total becomes the new projection baseline without retaining an old cached value", () => {
  const store = createRepeatingTimerStore(async () => snapshot(), () => noon);
  const updated = task({ timeEntries: [{ date, minutes: 2, seconds: 120 }] });
  store.getState().updateTask(updated);
  assert.equal(store.getState().entries[1], updated.timeEntries);
  assert.equal(store.getState().tasks[1], updated);
  const projected = taskWithTimerTime(task(), store.getState().entries[1], timer(), noon + 3);
  assert.equal(projected.timeEntries[0].seconds, 123);
  store.getState().updateTask(task({ timeEntries: [] }));
  assert.deepEqual(store.getState().entries[1], []);
  assert.deepEqual(store.getState().tasks[1].timeEntries, []);
});

test("a late poll cannot overwrite a newer manual save while other tasks still refresh", async () => {
  const pending = deferred();
  let polls = 0;
  const manualEntries = [{ date, minutes: 4, seconds: 240 }];
  const otherEntries = [{ date, minutes: 2, seconds: 123 }];
  const store = createRepeatingTimerStore(() => {
    if (++polls === 1) return pending.promise;
    return Promise.resolve(snapshot({ tasks: [task({ timeEntries: manualEntries })] }));
  }, () => noon);
  const poll = store.getState().refresh();
  store.getState().updateTask(task({ name: "Updated name", timeEntries: manualEntries,
    schedule: { ...schedule, frequency: "weekly", durationMinutes: 360 } }));
  pending.resolve(snapshot({ tasks: [
    task({ timeEntries: [{ date, minutes: 1, seconds: 60 }] }),
    task({ id: 2, timeEntries: otherEntries })
  ] }));
  await poll;
  assert.equal(store.getState().entries[1], manualEntries);
  assert.equal(store.getState().entries[2], otherEntries);
  assert.equal(store.getState().tasks[1].name, "Updated name");
  assert.equal(store.getState().tasks[1].schedule.frequency, "weekly");
  assert.equal(store.getState().tasks[2].timeEntries, otherEntries);
  await store.getState().refresh();
  assert.equal(store.getState().entries[1], manualEntries);
  assert.equal(polls, 2);
});

test("the floating timer keeps the entire weekly total through pause and resume instead of restarting its display", async () => {
  const today = addCalendarDays(date, 2);
  let now = today + 12 * 3600;
  let active = null;
  let entries = [
    { date, minutes: 2, seconds: 120 },
    { date: addCalendarDays(date, 1), minutes: 3, seconds: 180 },
    { date: today, minutes: 0, seconds: 30 }
  ];
  const weekly = () => task({ schedule: { ...schedule, frequency: "weekly", durationMinutes: 360 }, timeEntries: entries });
  const store = createRepeatingTimerStore(async command => {
    if (command === "start_repeating_task_timer") active = timer({ startedAt: now, checkpointAt: now });
    if (command === "pause_repeating_task_timer") {
      entries = entries.map(entry => entry.date === today
        ? { ...entry, seconds: entry.seconds + now - active.checkpointAt } : entry);
      active = null;
    }
    return snapshot({ now, timer: active, tasks: [weekly()] });
  }, () => now);
  const readout = () => {
    const state = store.getState();
    return timerProgress(taskWithTimerTime(state.tasks[1], state.entries[1], state.timer, state.now), state.now);
  };
  await store.getState().start(1);
  assert.deepEqual(readout(), { seconds: 330, targetSeconds: 21600, period: "week" });
  now += 7;
  store.getState().tick();
  assert.equal(readout().seconds, 337);
  await store.getState().pause(1);
  assert.equal(readout().seconds, 337);
  now += 120;
  store.getState().tick();
  assert.equal(readout().seconds, 337);
  await store.getState().start(1);
  assert.equal(store.getState().timer.startedAt, now);
  assert.equal(readout().seconds, 337);
  now += 3;
  store.getState().tick();
  assert.equal(readout().seconds, 340);
});

test("a monthly timer snapshot retains its goal metadata and includes earlier weeks in the accumulated display", async () => {
  const today = day("2026-10-22");
  const now = today + 12 * 3600;
  const monthlyTask = task({
    startDate: day("2026-10-01"),
    schedule: { ...schedule, frequency: "monthly", durationMinutes: 1200 },
    timeEntries: [
      { date: day("2026-09-30"), minutes: 200, seconds: 12000 },
      { date: day("2026-10-01"), minutes: 120, seconds: 7200 },
      { date: day("2026-10-08"), minutes: 30, seconds: 1800 },
      { date: today, minutes: 2, seconds: 123 }
    ]
  });
  const store = createRepeatingTimerStore(async () => snapshot({
    now, timer: timer({ startedAt: now, checkpointAt: now }), tasks: [monthlyTask]
  }), () => now);
  await store.getState().start(1);
  const state = store.getState();
  assert.equal(state.tasks[1], monthlyTask);
  assert.deepEqual(timerProgress(taskWithTimerTime(state.tasks[1], state.entries[1], state.timer, now + 17), now + 17), {
    seconds: 9140, targetSeconds: 72000, period: "month"
  });
});
