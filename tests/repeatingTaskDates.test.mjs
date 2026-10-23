import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Use the existing compiler so tests also work on Vite's supported Node 20 runtime.
const source = await readFile(new URL("../src/repeatingTaskDates.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext }
}).outputText;
const {
  addCalendarDays, canNavigateWeek, dateInputValue, formatWeekDate,
  completionCount, isScheduled, localDay, mondayOfWeek, newRepeatingTaskDraft, parseDateInput,
  periodProgress, repeatingDayState, repeatingScheduleLabel, repeatingTaskDraft, repeatingTaskPayload,
  scheduleForDate, taskSchedule, validateRepeatSchedule, weekdayNumber
} = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

// Exercise calendar arithmetic across DST, including 23- and 25-hour days.
process.env.TZ = "America/New_York";
const day = value => Math.floor(new Date(`${value}T00:00:00`).getTime() / 1000);
const task = { startDate: day("2026-10-05"), days: 356 };
const empty = new Set();

test("356 selects Wednesday, Friday, Saturday in Monday-to-Sunday order", () => {
  assert.deepEqual(Array.from({ length: 7 }, (_, index) => repeatingDayState(
    task, addCalendarDays(task.startDate, index), day("2026-10-08"), empty
  )), ["inactive", "inactive", "missed", "inactive", "active", "active", "inactive"]);
});

test("dates before a midweek start stay inactive, even with history", () => {
  const startsWednesday = { startDate: day("2026-10-07") + 12 * 3600, days: 1234567 };
  assert.equal(repeatingDayState(startsWednesday, day("2026-10-06"), day("2026-10-08"),
    new Set([day("2026-10-06")])), "inactive");
  assert.equal(repeatingDayState(startsWednesday, day("2026-10-07"), day("2026-10-08"), empty), "missed");
});

test("history wins over missed, while today and future scheduled days stay active", () => {
  const everyDay = { ...task, days: 1234567 };
  assert.equal(repeatingDayState(everyDay, day("2026-10-07"), day("2026-10-08"),
    new Set([day("2026-10-07")])), "completed");
  assert.equal(repeatingDayState(everyDay, day("2026-10-08"), day("2026-10-08") + 23 * 3600, empty), "active");
  assert.equal(repeatingDayState(everyDay, day("2026-10-09"), day("2026-10-08"), empty), "active");
});

test("history containing a time of day can be matched by local day", () => {
  const completed = new Set([day("2026-10-07") + 15 * 3600].map(localDay));
  assert.equal(repeatingDayState(task, day("2026-10-07"), day("2026-10-08"), completed), "completed");
  assert.equal(repeatingDayState(task, day("2026-10-06"), day("2026-10-08"),
    new Set([day("2026-10-06")])), "completed");
});

test("Sunday belongs to the preceding Monday and weeks cross year boundaries", () => {
  assert.equal(weekdayNumber(day("2026-10-11")), 7);
  assert.equal(mondayOfWeek(day("2026-10-11")), day("2026-10-05"));
  assert.equal(mondayOfWeek(day("2027-01-01")), day("2026-12-28"));
  assert.equal(addCalendarDays(day("2026-12-28"), 6), day("2027-01-03"));
});

test("navigation stops at the start week and current week", () => {
  const start = day("2026-09-23");
  const today = day("2026-10-08");
  assert.equal(canNavigateWeek(day("2026-09-21"), -1, start, today), false);
  assert.equal(canNavigateWeek(day("2026-09-21"), 1, start, today), true);
  assert.equal(canNavigateWeek(day("2026-10-05"), 1, start, today), false);
  assert.equal(canNavigateWeek(day("2026-10-05"), -1, start, today), true);
});

test("a task starting this week has no other week to navigate to", () => {
  const today = day("2026-10-08");
  assert.equal(canNavigateWeek(mondayOfWeek(today), -1, today, today), false);
  assert.equal(canNavigateWeek(mondayOfWeek(today), 1, today, today), false);
});

test("future starts cannot unlock future or earlier weeks", () => {
  const today = day("2026-10-08");
  const futureStart = day("2026-10-21");
  assert.equal(repeatingDayState({ startDate: futureStart, days: 1234567 }, today, today, empty), "inactive");
  assert.equal(canNavigateWeek(mondayOfWeek(today), -1, futureStart, today), false);
  assert.equal(canNavigateWeek(mondayOfWeek(today), 1, futureStart, today), false);
});

test("calendar days and weeks retain local midnight through both DST changes", () => {
  assert.equal(addCalendarDays(day("2026-03-08"), 1), day("2026-03-09"));
  assert.equal(day("2026-03-09") - day("2026-03-08"), 23 * 3600);
  assert.equal(addCalendarDays(day("2026-11-01"), 1), day("2026-11-02"));
  assert.equal(day("2026-11-02") - day("2026-11-01"), 25 * 3600);
  assert.equal(addCalendarDays(day("2026-03-02"), 7), day("2026-03-09"));
  assert.equal(addCalendarDays(day("2026-11-02"), -7), day("2026-10-26"));
});

test("week date labels and inputs use local dates and zero padding", () => {
  assert.equal(formatWeekDate(day("2026-10-05")), "05.10");
  assert.equal(dateInputValue(day("2026-01-02")), "2026-01-02");
});

test("schedule creation uses the local date at submission, including after midnight", () => {
  const draft = newRepeatingTaskDraft(" Exercise ");
  draft.frequency = "weekdays";
  draft.days = [6, 3, 5];
  assert.equal(draft.startDate, "");
  assert.deepEqual(repeatingTaskPayload(draft, day("2026-11-02") + 12 * 3600), {
    name: "Exercise", days: 356, startDate: day("2026-11-02"),
    schedule: { frequency: "weekdays", days: [3, 5, 6], monthDays: [1], target: 3, interval: 1, timesPerDay: 1 }
  });
  assert.equal(repeatingTaskPayload(draft, day("2026-11-03") + 3600).startDate, day("2026-11-03"));
});

test("schedule creation requires a name and validates the active recurrence selection", () => {
  const draft = newRepeatingTaskDraft("Exercise");
  assert.equal(repeatingTaskPayload(draft).schedule.frequency, "daily");
  assert.throws(() => repeatingTaskPayload({ ...draft, frequency: "weekdays", days: [] }), /weekday/);
  assert.throws(() => repeatingTaskPayload({ name: " ", days: [1] }), /name/);
});

const schedule = (overrides = {}) => ({ frequency: "daily", days: [1, 2, 3, 4, 5], monthDays: [1],
  target: 3, interval: 1, timesPerDay: 1, ...overrides });
const recurring = (settings = {}, overrides = {}) => ({ id: 1, taskId: 2, name: "Read",
  startDate: day("2026-10-05"), days: 1234567, completedDates: [], schedule: schedule(settings), ...overrides });

test("daily and every-N-days schedules use local calendar differences across both DST changes", () => {
  for (const start of ["2026-03-07", "2026-10-31"]) {
    const intervalTask = recurring({ frequency: "interval", interval: 2 }, { startDate: day(start) });
    for (let offset = 0; offset < 8; offset++) {
      assert.equal(isScheduled(intervalTask, addCalendarDays(intervalTask.startDate, offset)), offset % 2 === 0);
      assert.equal(isScheduled({ ...intervalTask, schedule: schedule() }, addCalendarDays(intervalTask.startDate, offset)), true);
    }
  }
});

test("selected weekdays and weekly quotas support planned alternating weeks", () => {
  const selected = recurring({ frequency: "weekdays", days: [1, 3], interval: 2 });
  assert.equal(isScheduled(selected, day("2026-10-05")), true);
  assert.equal(isScheduled(selected, day("2026-10-06")), false);
  assert.equal(isScheduled(selected, day("2026-10-07")), true);
  assert.equal(isScheduled(selected, day("2026-10-12")), false);
  assert.equal(isScheduled(selected, day("2026-10-19")), true);
  const quota = recurring({ frequency: "weekly", interval: 2 });
  assert.equal(periodProgress(quota, day("2026-10-12")), null);
  assert.equal(repeatingDayState(quota, day("2026-10-12"), day("2026-10-26")), "inactive");
  assert.equal(periodProgress(quota, day("2026-10-19")).target, 3);
});

test("month dates skip unavailable dates and support last day in leap and short months", () => {
  const fixed = recurring({ frequency: "month_dates", monthDays: [31] }, { startDate: day("2024-01-01") });
  assert.equal(isScheduled(fixed, day("2024-01-31")), true);
  assert.equal(isScheduled(fixed, day("2024-02-29")), false);
  const last = { ...fixed, schedule: schedule({ frequency: "month_dates", monthDays: [31, 32] }) };
  assert.equal(isScheduled(last, day("2024-02-29")), true);
  assert.equal(isScheduled(last, day("2025-02-28")), true);
  assert.equal(isScheduled(last, day("2024-04-30")), true);
  assert.equal(isScheduled(last, day("2024-04-29")), false);
  const alternating = { ...last, schedule: { ...last.schedule, interval: 2 } };
  assert.equal(isScheduled(alternating, day("2024-02-29")), false);
  assert.equal(isScheduled(alternating, day("2024-03-31")), true);
});

test("weekly quotas count completed days, not check-ins, and preserve partial progress", () => {
  const quota = recurring({ frequency: "weekly", target: 2, timesPerDay: 3 }, {
    completionCounts: [
      { date: day("2026-10-05"), count: 5 },
      { date: day("2026-10-06") + 3600, count: 2 },
      { date: day("2026-10-07"), count: 3 }
    ]
  });
  assert.equal(completionCount(quota, day("2026-10-06")), 2);
  assert.deepEqual(periodProgress(quota, day("2026-10-08")), {
    done: 2, target: 2, start: day("2026-10-05"), end: day("2026-10-11"), complete: true
  });
  assert.equal(repeatingDayState(quota, day("2026-10-05"), day("2026-10-12")), "completed");
  assert.equal(repeatingDayState(quota, day("2026-10-06"), day("2026-10-12")), "partial");
  assert.equal(repeatingDayState(quota, day("2026-10-08"), day("2026-10-12")), "inactive");
});

test("unmet quota days are not missed until the whole period closes", () => {
  const quota = recurring({ frequency: "weekly", target: 2 });
  assert.equal(repeatingDayState(quota, day("2026-10-05"), day("2026-10-08")), "active");
  assert.equal(repeatingDayState(quota, day("2026-10-05"), day("2026-10-12")), "missed");
});

test("targets are clamped to the days available after a midperiod start", () => {
  const weekly = recurring({ frequency: "weekly", target: 7 }, { startDate: day("2026-10-10") });
  assert.deepEqual(periodProgress(weekly, day("2026-10-10")), {
    done: 0, target: 2, start: day("2026-10-10"), end: day("2026-10-11"), complete: false
  });
  const monthly = recurring({ frequency: "monthly", target: 31 }, { startDate: day("2024-02-27") });
  assert.deepEqual(periodProgress(monthly, day("2024-02-28")), {
    done: 0, target: 3, start: day("2024-02-27"), end: day("2024-02-29"), complete: false
  });
});

test("schedule revisions retain past frequencies, reset interval anchors and split quota periods", () => {
  const weekly = schedule({ frequency: "weekly", target: 7 });
  const interval = schedule({ frequency: "interval", interval: 3 });
  const revised = recurring({}, { schedule: interval, scheduleVersions: [
    { from: day("2026-10-08"), schedule: interval },
    { from: day("2026-10-05"), schedule: weekly }
  ], completionCounts: [{ date: day("2026-10-05"), count: 1 }] });
  assert.equal(taskSchedule(revised), interval);
  assert.equal(scheduleForDate(revised, day("2026-10-07")), weekly);
  assert.equal(scheduleForDate(revised, day("2026-10-08")), interval);
  assert.equal(scheduleForDate(revised, day("2026-10-04")), null);
  assert.equal(isScheduled(revised, day("2026-10-08")), true);
  assert.equal(isScheduled(revised, day("2026-10-09")), false);
  assert.equal(isScheduled(revised, day("2026-10-11")), true);
  assert.deepEqual(periodProgress(revised, day("2026-10-06")), {
    done: 1, target: 3, start: day("2026-10-05"), end: day("2026-10-07"), complete: false
  });
});

test("a revision during a quota period starts a separate clipped target", () => {
  const before = schedule({ frequency: "monthly", target: 31 });
  const after = schedule({ frequency: "monthly", target: 31 });
  const revised = recurring({}, { startDate: day("2026-10-01"), scheduleVersions: [
    { from: day("2026-10-01"), schedule: before },
    { from: day("2026-10-30"), schedule: after }
  ] });
  assert.equal(periodProgress(revised, day("2026-10-10")).target, 29);
  assert.deepEqual(periodProgress(revised, day("2026-10-31")), {
    done: 0, target: 2, start: day("2026-10-30"), end: day("2026-10-31"), complete: false
  });
});

test("legacy completion timestamps stay readable and counts explicitly override legacy records", () => {
  const legacy = { ...task, completedDates: [day("2026-10-07") + 9 * 3600] };
  assert.equal(completionCount(legacy, day("2026-10-07")), 1);
  assert.equal(taskSchedule(legacy).frequency, "weekdays");
  assert.deepEqual(taskSchedule(legacy).days, [3, 5, 6]);
  assert.equal(completionCount({ ...legacy, completionCounts: [{ date: day("2026-10-07"), count: 0 }] },
    day("2026-10-07")), 0);
  const offDayCompletion = { ...legacy, completedDates: [day("2026-10-06")] };
  assert.equal(isScheduled(offDayCompletion, day("2026-10-06")), false);
  assert.equal(repeatingDayState(offDayCompletion, day("2026-10-06"), day("2026-10-08")), "completed");
});

test("completedDates without explicit counts still denotes a fully completed day", () => {
  const quota = recurring({ frequency: "weekly", timesPerDay: 3, target: 1 }, {
    completedDates: [day("2026-10-05")]
  });
  assert.equal(completionCount(quota, day("2026-10-05")), 3);
  assert.equal(periodProgress(quota, day("2026-10-06")).complete, true);
});

test("tomorrow's revision appears in the editor while today retains its historical target", () => {
  const old = schedule({ frequency: "daily", timesPerDay: 1 });
  const pending = schedule({ frequency: "interval", interval: 2, timesPerDay: 3 });
  const revised = recurring({}, { scheduleVersions: [
    { from: day("2026-10-05"), schedule: old },
    { from: day("2026-10-09"), schedule: pending }
  ], completionCounts: [{ date: day("2026-10-08"), count: 1 }] });
  assert.equal(taskSchedule(revised), pending);
  assert.equal(repeatingTaskDraft(revised).timesPerDay, 3);
  assert.equal(scheduleForDate(revised, day("2026-10-08")).timesPerDay, 1);
  assert.equal(repeatingDayState(revised, day("2026-10-08"), day("2026-10-08")), "completed");
  assert.equal(isScheduled(revised, day("2026-10-09")), true);
  assert.equal(isScheduled(revised, day("2026-10-10")), false);
  assert.equal(isScheduled(revised, day("2026-10-11")), true);
});

test("editing drafts use the latest revision and copy selection arrays", () => {
  const latest = schedule({ frequency: "month_dates", monthDays: [5, 32], timesPerDay: 4 });
  const task = recurring({}, { scheduleVersions: [{ from: day("2026-10-20"), schedule: latest }] });
  const draft = repeatingTaskDraft(task);
  assert.equal(draft.startDate, "2026-10-05");
  assert.equal(draft.frequency, "month_dates");
  assert.equal(draft.timesPerDay, 4);
  draft.monthDays.push(12);
  assert.deepEqual(latest.monthDays, [5, 32]);
});

test("explicit start dates validate real calendar days and round trip through DST", () => {
  const draft = { ...newRepeatingTaskDraft("Read"), startDate: "2026-03-08" };
  assert.equal(repeatingTaskPayload(draft).startDate, day("2026-03-08"));
  assert.equal(parseDateInput("2024-02-29"), day("2024-02-29"));
  for (const invalid of ["2026-02-29", "2026-13-01", "2026-04-31", "2026-1-01", "no date"]) {
    assert.throws(() => parseDateInput(invalid), /valid start date/);
  }
});

test("validation rejects invalid quotas, intervals, selections and daily counts", () => {
  for (const invalid of [
    { interval: 0 }, { interval: 366 }, { interval: 1.5 }, { timesPerDay: 0 }, { timesPerDay: 101 },
    { frequency: "weekly", target: 8 }, { frequency: "monthly", target: 32 },
    { frequency: "weekdays", days: [8] }, { frequency: "month_dates", monthDays: [] },
    { frequency: "month_dates", monthDays: [33] }
  ]) assert.throws(() => validateRepeatSchedule(schedule(invalid)));
  assert.deepEqual(validateRepeatSchedule(schedule({ days: [3, 1, 3], monthDays: [32, 1, 32] })).monthDays, [1, 32]);
});

test("labels describe all schedule types and combined daily counts", () => {
  assert.equal(repeatingScheduleLabel(schedule()), "Every day");
  assert.equal(repeatingScheduleLabel(schedule({ frequency: "weekdays", days: [1, 3], interval: 2 })), "Mon, Wed · every 2 weeks");
  assert.equal(repeatingScheduleLabel(schedule({ frequency: "weekly", target: 1 })), "1 day a week");
  assert.equal(repeatingScheduleLabel(schedule({ frequency: "month_dates", monthDays: [1, 32] })), "1, last of each month");
  assert.equal(repeatingScheduleLabel(schedule({ frequency: "monthly", target: 5, interval: 3 })), "5 days a month · every 3 months");
  assert.equal(repeatingScheduleLabel(schedule({ frequency: "interval", interval: 4, timesPerDay: 2 })), "Every 4 days · 2 times a day");
});
