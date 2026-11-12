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
  scheduleForDate, taskSchedule, validateRepeatSchedule, weekdayNumber, formatMinutes, formatElapsed, timeMinutes, timeProgress,
  isPeriodTimeSchedule, timePeriodHistory, timePeriodLabel, timerProgress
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

test("time goal drafts round trip minutes and whole hours without changing check-in payloads", () => {
  const original = newRepeatingTaskDraft("Read");
  assert.equal(original.goalType, "check_ins");
  assert.equal(repeatingTaskPayload(original).schedule.durationMinutes, undefined);
  const daily = { ...original, goalType: "time", frequency: "weekdays", days: [7, 5], durationAmount: 40 };
  const payload = repeatingTaskPayload(daily);
  assert.equal(payload.schedule.durationMinutes, 40);
  assert.equal(payload.days, 57);
  assert.deepEqual(payload.schedule.days, [5, 7]);
  assert.equal(repeatingTaskDraft(recurring(payload.schedule)).durationAmount, 40);
  assert.equal(repeatingTaskDraft(recurring(payload.schedule)).durationUnit, "minutes");
  const weekly = repeatingTaskPayload({ ...original, goalType: "time", frequency: "weekly", durationAmount: 6, durationUnit: "hours" });
  assert.equal(weekly.schedule.durationMinutes, 360);
  const draft = repeatingTaskDraft(recurring(weekly.schedule));
  assert.equal(draft.goalType, "time");
  assert.equal(draft.durationAmount, 6);
  assert.equal(draft.durationUnit, "hours");
  assert.equal(repeatingTaskPayload({ ...draft, goalType: "check_ins" }).schedule.durationMinutes, undefined);
  assert.equal(repeatingTaskPayload({ ...draft, durationAmount: 1.5 }).schedule.durationMinutes, 90);
  assert.equal(repeatingTaskPayload({ ...draft, durationAmount: 1.1 }).schedule.durationMinutes, 66);
  assert.equal(repeatingTaskPayload({ ...draft, durationAmount: 4.1 }).schedule.durationMinutes, 246);
  assert.throws(() => repeatingTaskPayload({ ...draft, durationAmount: 1.001 }), /whole minutes/);
});

test("time goals replace dormant check-in fields while retaining active schedule validation", () => {
  const draft = { ...newRepeatingTaskDraft("Read"), goalType: "time", frequency: "weekly", target: 0, timesPerDay: 0 };
  const saved = repeatingTaskPayload(draft).schedule;
  assert.equal(saved.durationMinutes, 40);
  assert.equal(saved.target, 3);
  assert.equal(saved.timesPerDay, 1);
  assert.throws(() => repeatingTaskPayload({ ...draft, interval: 0 }), /interval/);
  assert.throws(() => repeatingTaskPayload({ ...draft, frequency: "weekdays", days: [] }), /weekday/);
  assert.throws(() => repeatingTaskPayload({ ...draft, frequency: "month_dates", monthDays: [] }), /month date/);
  assert.throws(() => repeatingTaskPayload({ ...draft, goalType: "check_ins" }), /Times per day/);
});

test("time goals validate whole-minute amounts against their calendar period", () => {
  for (const frequency of ["daily", "weekdays", "month_dates", "interval", "weekly", "monthly"]) {
    const maximum = frequency === "weekly" ? 10080 : frequency === "monthly" ? 44640 : 1440;
    assert.equal(validateRepeatSchedule(schedule({ frequency, durationMinutes: maximum })).durationMinutes, maximum);
    for (const invalid of [0, -1, .5, maximum + 1, NaN, Infinity, null]) {
      assert.throws(() => validateRepeatSchedule(schedule({ frequency, durationMinutes: invalid })), /whole minutes/);
    }
  }
  assert.throws(() => repeatingTaskPayload({ ...newRepeatingTaskDraft("Read"), goalType: "time", durationAmount: .5 }), /whole minutes/);
  assert.throws(() => repeatingTaskPayload({ ...newRepeatingTaskDraft("Read"), goalType: "time", durationAmount: 25, durationUnit: "hours" }), /whole minutes/);
});

test("daily time goals on Friday and Sunday use independent progress and ignore check-ins", () => {
  const timed = recurring({ frequency: "weekdays", days: [5, 7], durationMinutes: 40 }, {
    timeEntries: [{ date: day("2026-10-09"), minutes: 25 }, { date: day("2026-10-11"), minutes: 45 }],
    completionCounts: [{ date: day("2026-10-09"), count: 1 }],
    completedDates: [day("2026-10-09")]
  });
  assert.deepEqual(timeProgress(timed, day("2026-10-09")), {
    start: day("2026-10-09"), end: day("2026-10-09"), done: 25, target: 40, complete: false
  });
  assert.equal(timeProgress(timed, day("2026-10-10")), null);
  assert.equal(timeProgress(timed, day("2026-10-11")).done, 45);
  assert.equal(timeProgress(timed, day("2026-10-11")).complete, true);
  assert.equal(repeatingDayState(timed, day("2026-10-09"), day("2026-10-12"), new Set(timed.completedDates)), "partial");
  assert.equal(repeatingDayState(timed, day("2026-10-11"), day("2026-10-12")), "completed");
  assert.equal(repeatingDayState(timed, day("2026-10-16"), day("2026-10-17")), "missed");
  assert.equal(repeatingDayState(timed, day("2026-10-17"), day("2026-10-17")), "inactive");
  assert.equal(repeatingDayState(timed, day("2026-10-18"), day("2026-10-18")), "active");
});

test("weekly time accumulates over days, preserves extra time and resets on Monday", () => {
  const timed = recurring({ frequency: "weekly", durationMinutes: 360 }, {
    timeEntries: [{ date: day("2026-10-05"), minutes: 120 }, { date: day("2026-10-07"), minutes: 150 }]
  });
  assert.deepEqual(timeProgress(timed, day("2026-10-08")), {
    start: day("2026-10-05"), end: day("2026-10-11"), done: 270, target: 360, complete: false
  });
  assert.equal(periodProgress(timed, day("2026-10-08")), null);
  assert.equal(repeatingDayState(timed, day("2026-10-05"), day("2026-10-08")), "partial");
  assert.equal(repeatingDayState(timed, day("2026-10-06"), day("2026-10-08")), "active");
  assert.equal(repeatingDayState(timed, day("2026-10-06"), day("2026-10-12")), "missed");
  const completed = { ...timed, timeEntries: [...timed.timeEntries, { date: day("2026-10-09"), minutes: 100 }] };
  assert.equal(timeProgress(completed, day("2026-10-09")).done, 370);
  assert.equal(timeProgress(completed, day("2026-10-09")).complete, true);
  assert.equal(repeatingDayState(completed, day("2026-10-05"), day("2026-10-12")), "completed");
  assert.equal(repeatingDayState(completed, day("2026-10-06"), day("2026-10-12")), "inactive");
  assert.equal(timeProgress(completed, day("2026-10-12")).done, 0);
});

test("time period boundaries respect starts, alternating weeks, leap months and DST", () => {
  const weekly = recurring({ frequency: "weekly", durationMinutes: 360, interval: 2 }, {
    startDate: day("2026-03-07"),
    timeEntries: [{ date: day("2026-03-07"), minutes: 100 }, { date: day("2026-03-08"), minutes: 120 }]
  });
  assert.deepEqual(timeProgress(weekly, day("2026-03-08")), {
    start: day("2026-03-07"), end: day("2026-03-08"), done: 220, target: 360, complete: false
  });
  assert.equal(timeProgress(weekly, day("2026-03-09")), null);
  assert.equal(timeProgress(weekly, day("2026-03-16")).done, 0);
  const monthly = recurring({ frequency: "monthly", durationMinutes: 600 }, {
    startDate: day("2024-02-27"),
    timeEntries: [{ date: day("2024-02-27"), minutes: 300 }, { date: day("2024-02-29"), minutes: 300 }]
  });
  assert.deepEqual(timeProgress(monthly, day("2024-02-28")), {
    start: day("2024-02-27"), end: day("2024-02-29"), done: 600, target: 600, complete: true
  });
  assert.equal(timeProgress(monthly, day("2024-03-01")).done, 0);
});

test("time revisions split periods and retain the previous measurement type", () => {
  const before = schedule({ frequency: "weekly", durationMinutes: 360 });
  const after = schedule({ frequency: "weekly", durationMinutes: 120 });
  const revised = recurring({}, { scheduleVersions: [
    { from: day("2026-10-05"), schedule: before },
    { from: day("2026-10-08"), schedule: after },
    { from: day("2026-10-12"), schedule: schedule() }
  ], timeEntries: [
    { date: day("2026-10-06"), minutes: 200 },
    { date: day("2026-10-08"), minutes: 120 },
    { date: day("2026-10-12"), minutes: 120 }
  ], completionCounts: [{ date: day("2026-10-06"), count: 1 }] });
  assert.deepEqual(timeProgress(revised, day("2026-10-06")), {
    start: day("2026-10-05"), end: day("2026-10-07"), done: 200, target: 360, complete: false
  });
  assert.deepEqual(timeProgress(revised, day("2026-10-09")), {
    start: day("2026-10-08"), end: day("2026-10-11"), done: 120, target: 120, complete: true
  });
  assert.equal(timeProgress(revised, day("2026-10-12")), null);
  assert.equal(timeProgress(revised, day("2026-10-04")), null);
  assert.equal(repeatingDayState(revised, day("2026-10-06"), day("2026-10-12")), "partial");
  assert.equal(repeatingDayState(revised, day("2026-10-12"), day("2026-10-12")), "active");
});

test("daily time totals normalize timestamps, avoid duplication and support old tasks", () => {
  const timed = recurring({ durationMinutes: 40 }, { timeEntries: [
    { date: day("2026-10-05"), minutes: 20 },
    { date: day("2026-10-05") + 3600, minutes: 40 },
    { date: day("2026-10-06"), minutes: -2 },
    { date: day("2026-10-06"), minutes: NaN }
  ] });
  assert.equal(timeMinutes(timed, day("2026-10-05") + 7200), 40);
  assert.equal(timeMinutes(timed, day("2026-10-06")), 0);
  assert.equal(timeMinutes(recurring(), day("2026-10-05")), 0);
  assert.equal(timeProgress(recurring(), day("2026-10-05")), null);
});

test("duration labels cover all recurrence types without check-in text", () => {
  assert.equal(formatMinutes(0), "0m");
  assert.equal(formatMinutes(40), "40m");
  assert.equal(formatMinutes(60), "1h");
  assert.equal(formatMinutes(80), "1h 20m");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 40 })), "40m a day");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 40, frequency: "weekdays", days: [5, 7] })), "40m a day · Fri, Sun");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 360, frequency: "weekly", timesPerDay: 5 })), "6h a week");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 360, frequency: "weekly", interval: 2 })), "6h a week · every 2 weeks");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 600, frequency: "monthly" })), "10h a month");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 600, frequency: "monthly", interval: 3 })), "10h a month · every 3 months");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 40, frequency: "month_dates", monthDays: [1, 32] })), "40m a day · 1, last of each month");
  assert.equal(repeatingScheduleLabel(schedule({ durationMinutes: 80, frequency: "interval", interval: 3 })), "1h 20m every 3 days");
});

test("timer seconds preserve partial minutes and require the full daily goal", () => {
  const date = day("2026-10-05");
  const timed = recurring({ durationMinutes: 1 }, { timeEntries: [{ date, minutes: 0, seconds: 35 }] });
  assert.equal(timeMinutes(timed, date), 35 / 60);
  assert.equal(timeProgress(timed, date).done, 35 / 60);
  assert.equal(timeProgress(timed, date).complete, false);
  assert.equal(repeatingDayState(timed, date, date), "partial");
  timed.timeEntries[0].seconds = 59;
  assert.equal(timeProgress(timed, date).complete, false);
  timed.timeEntries[0].seconds = 60;
  assert.equal(timeProgress(timed, date).done, 1);
  assert.equal(repeatingDayState(timed, date, date), "completed");
});

test("weekly timer totals add integer seconds without losing a goal boundary to rounding", () => {
  const date = day("2026-10-05");
  const timed = recurring({ frequency: "weekly", durationMinutes: 1 }, { timeEntries: [
    { date, minutes: 0, seconds: 11 },
    { date: addCalendarDays(date, 1), minutes: 0, seconds: 11 },
    { date: addCalendarDays(date, 2), minutes: 0, seconds: 11 },
    { date: addCalendarDays(date, 3), minutes: 0, seconds: 11 },
    { date: addCalendarDays(date, 4), minutes: 0, seconds: 15 }
  ] });
  assert.equal(timeProgress(timed, date).done, 59 / 60);
  assert.equal(timeProgress(timed, date).complete, false);
  timed.timeEntries.push({ date: addCalendarDays(date, 5), minutes: 0, seconds: 1 });
  assert.equal(timeProgress(timed, date).done, 1);
  assert.equal(timeProgress(timed, date).complete, true);
  assert.equal(timeProgress(timed, addCalendarDays(date, 7)).done, 0);
});

test("exact timer entries normalize duplicate dates and preserve legacy minute fallback", () => {
  const date = day("2026-10-05");
  const timed = recurring({ durationMinutes: 40 }, { timeEntries: [
    { date, minutes: 1, seconds: 65 },
    { date: date + 3600, minutes: 1, seconds: 90 }
  ] });
  assert.equal(timeMinutes(timed, date), 1.5);
  assert.equal(timeMinutes({ ...timed, timeEntries: [{ date, minutes: 3.9 }] }, date), 3);
  assert.equal(timeMinutes({ ...timed, timeEntries: [{ date, minutes: NaN, seconds: 10 }] }, date), 10 / 60);
  for (const seconds of [-1, .5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(timeMinutes({ ...timed, timeEntries: [{ date, minutes: 3.9, seconds }] }, date), 3);
  }
  assert.equal(timeMinutes({ ...timed, timeEntries: [{ date, minutes: 5, seconds: 0 }] }, date), 0);
});

test("elapsed timers show hours minutes and seconds with safe invalid fallbacks", () => {
  assert.equal(formatElapsed(0), "00:00:00");
  assert.equal(formatElapsed(7), "00:00:07");
  assert.equal(formatElapsed(59.9), "00:00:59");
  assert.equal(formatElapsed(60), "00:01:00");
  assert.equal(formatElapsed(4984), "01:23:04");
  assert.equal(formatElapsed(100 * 3600), "100:00:00");
  for (const seconds of [-1, NaN, Infinity, -Infinity]) assert.equal(formatElapsed(seconds), "00:00:00");
});

test("only weekly and monthly time goals use period progress views", () => {
  assert.equal(isPeriodTimeSchedule(schedule({ frequency: "weekly", durationMinutes: 360 })), true);
  assert.equal(isPeriodTimeSchedule(schedule({ frequency: "monthly", durationMinutes: 600 })), true);
  for (const value of [null, undefined, schedule({ frequency: "weekly" }), schedule({ durationMinutes: 40 }),
    schedule({ frequency: "weekdays", durationMinutes: 40 })]) assert.equal(isPeriodTimeSchedule(value), false);
});

test("weekly period history skips inactive intervals and stays local across year and DST boundaries", () => {
  const alternating = recurring({ frequency: "weekly", durationMinutes: 360, interval: 2 }, {
    startDate: day("2026-12-30")
  });
  assert.deepEqual(timePeriodHistory(alternating, day("2027-01-20")), [
    { date: day("2027-01-03"), start: day("2026-12-30"), end: day("2027-01-03"), frequency: "weekly" },
    { date: day("2027-01-17"), start: day("2027-01-11"), end: day("2027-01-17"), frequency: "weekly" }
  ]);
  const daylight = recurring({ frequency: "weekly", durationMinutes: 360 }, { startDate: day("2026-03-02") });
  const periods = timePeriodHistory(daylight, day("2026-03-10"));
  assert.equal(periods.length, 2);
  assert.deepEqual(periods[1], { date: day("2026-03-10"), start: day("2026-03-09"), end: day("2026-03-15"), frequency: "weekly" });
  for (const period of periods) {
    assert.equal(new Date(period.start * 1000).getHours(), 0);
    assert.equal(new Date(period.end * 1000).getHours(), 0);
  }
});

test("monthly period history advances by calendar months including leap February", () => {
  const monthly = recurring({ frequency: "monthly", durationMinutes: 600 }, { startDate: day("2024-01-31") });
  assert.deepEqual(timePeriodHistory(monthly, day("2024-04-15")), [
    { date: day("2024-01-31"), start: day("2024-01-31"), end: day("2024-01-31"), frequency: "monthly" },
    { date: day("2024-02-29"), start: day("2024-02-01"), end: day("2024-02-29"), frequency: "monthly" },
    { date: day("2024-03-31"), start: day("2024-03-01"), end: day("2024-03-31"), frequency: "monthly" },
    { date: day("2024-04-15"), start: day("2024-04-01"), end: day("2024-04-30"), frequency: "monthly" }
  ]);
  assert.equal(timePeriodHistory(recurring({ durationMinutes: 40 }), day("2026-10-20")).length, 0);
  assert.equal(timePeriodHistory(recurring({ frequency: "weekly", durationMinutes: 360 }, {
    startDate: day("2026-11-01")
  }), day("2026-10-20")).length, 0);
});

test("period history retains clipped goals through measurement and period revisions", () => {
  const revised = recurring({}, { startDate: day("2026-10-01"), scheduleVersions: [
    { from: day("2026-10-01"), schedule: schedule() },
    { from: day("2026-10-05"), schedule: schedule({ frequency: "weekly", durationMinutes: 360 }) },
    { from: day("2026-10-08"), schedule: schedule({ frequency: "weekly", durationMinutes: 120 }) },
    { from: day("2026-10-12"), schedule: schedule({ frequency: "monthly", durationMinutes: 600 }) },
    { from: day("2026-11-10"), schedule: schedule() },
    { from: day("2026-12-01"), schedule: schedule({ frequency: "monthly", durationMinutes: 900 }) }
  ] });
  const periods = timePeriodHistory(revised, day("2026-11-12"));
  assert.deepEqual(periods, [
    { date: day("2026-10-07"), start: day("2026-10-05"), end: day("2026-10-07"), frequency: "weekly" },
    { date: day("2026-10-11"), start: day("2026-10-08"), end: day("2026-10-11"), frequency: "weekly" },
    { date: day("2026-10-31"), start: day("2026-10-12"), end: day("2026-10-31"), frequency: "monthly" },
    { date: day("2026-11-09"), start: day("2026-11-01"), end: day("2026-11-09"), frequency: "monthly" }
  ]);
  assert.deepEqual(periods.map(period => timeProgress(revised, period.date).target), [360, 120, 600, 600]);
});

test("period labels name whole months and distinguish clipped and cross-year periods", () => {
  assert.equal(timePeriodLabel(day("2026-11-09"), day("2026-11-15"), "weekly"), "9–15 Nov 2026");
  assert.equal(timePeriodLabel(day("2026-11-30"), day("2026-12-06"), "weekly"), "30 Nov – 6 Dec 2026");
  assert.equal(timePeriodLabel(day("2026-12-28"), day("2027-01-03"), "weekly"), "28 Dec 2026 – 3 Jan 2027");
  assert.equal(timePeriodLabel(day("2026-11-01"), day("2026-11-30"), "monthly"), "November 2026");
  assert.equal(timePeriodLabel(day("2024-02-01"), day("2024-02-29"), "monthly"), "February 2024");
  assert.equal(timePeriodLabel(day("2026-11-12"), day("2026-11-30"), "monthly"), "12–30 Nov 2026");
  assert.equal(timePeriodLabel(day("2026-11-12"), day("2026-11-12"), "weekly"), "12 Nov 2026");
});

test("timer progress reads cumulative period seconds across days and resumes", () => {
  const weekly = recurring({ frequency: "weekly", durationMinutes: 360 }, { timeEntries: [
    { date: day("2026-10-05"), minutes: 120 },
    { date: day("2026-10-07"), minutes: 0, seconds: 43 }
  ] });
  const expected = { seconds: 7243, targetSeconds: 21600, period: "week" };
  assert.deepEqual(timerProgress(weekly, day("2026-10-07")), expected);
  assert.deepEqual(timerProgress(weekly, day("2026-10-08")), expected);
  weekly.timeEntries[1].seconds += 8;
  assert.equal(timerProgress(weekly, day("2026-10-08")).seconds, 7251);
  assert.deepEqual(timerProgress(weekly, day("2026-10-12")), { seconds: 0, targetSeconds: 21600, period: "week" });
  const monthly = recurring({ frequency: "monthly", durationMinutes: 600 }, {
    startDate: day("2026-10-01"), timeEntries: weekly.timeEntries
  });
  assert.deepEqual(timerProgress(monthly, day("2026-10-31")), { seconds: 7251, targetSeconds: 36000, period: "month" });
  assert.deepEqual(timerProgress(monthly, day("2026-11-01")), { seconds: 0, targetSeconds: 36000, period: "month" });
  const daily = recurring({ frequency: "weekdays", days: [1], durationMinutes: 40 }, {
    timeEntries: [{ date: day("2026-10-05"), minutes: 0, seconds: 123 }]
  });
  assert.deepEqual(timerProgress(daily, day("2026-10-05")), { seconds: 123, targetSeconds: 2400, period: "day" });
  assert.deepEqual(timerProgress(daily, day("2026-10-06")), { seconds: 0, targetSeconds: null, period: "day" });
});
