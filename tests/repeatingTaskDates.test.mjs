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
  localDay, mondayOfWeek, newRepeatingTaskDraft, repeatingDayState, repeatingTaskPayload, weekdayNumber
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
    new Set([day("2026-10-06")])), "inactive");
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
  draft.days = [6, 3, 5];
  assert.equal("startDate" in draft, false);
  assert.deepEqual(repeatingTaskPayload(draft, day("2026-11-02") + 12 * 3600), {
    name: "Exercise", days: 356, startDate: day("2026-11-02")
  });
  assert.equal(repeatingTaskPayload(draft, day("2026-11-03") + 3600).startDate, day("2026-11-03"));
});

test("schedule creation still requires a name and at least one weekday", () => {
  assert.throws(() => repeatingTaskPayload(newRepeatingTaskDraft("Exercise")), /weekday/);
  assert.throws(() => repeatingTaskPayload({ name: " ", days: [1] }), /name/);
});
