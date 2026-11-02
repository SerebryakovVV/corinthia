import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/deadlineDates.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext }
}).outputText;
const { deadlineGroup, groupDeadlineTasks, monthDays, startOfMonth, shiftMonth } =
  await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

process.env.TZ = "America/New_York";
const timestamp = value => Math.floor(new Date(value).getTime() / 1000);
const day = value => timestamp(`${value}T00:00:00`);
const task = (id, deadline) => Object.freeze({ id, deadline });

test("today includes every time on the current local day", () => {
  const today = timestamp("2026-10-23T15:30:00");
  assert.equal(deadlineGroup(day("2026-10-23"), today), "today");
  assert.equal(deadlineGroup(timestamp("2026-10-23T23:59:59"), today), "today");
  assert.equal(deadlineGroup(timestamp("2026-10-22T23:59:59"), today), "overdue");
});

test("the next seven days include tomorrow and the entire seventh day", () => {
  const today = day("2026-10-23");
  assert.equal(deadlineGroup(day("2026-10-24"), today), "upcoming");
  assert.equal(deadlineGroup(timestamp("2026-10-30T23:59:59"), today), "upcoming");
  assert.equal(deadlineGroup(day("2026-10-31"), today), "rest");
  assert.equal(deadlineGroup(day("2026-09-30"), today), "overdue");
});

test("upcoming boundaries use local dates across both DST changes", () => {
  assert.equal(deadlineGroup(timestamp("2026-03-14T23:59:59"), day("2026-03-07")), "upcoming");
  assert.equal(deadlineGroup(day("2026-03-15"), day("2026-03-07")), "rest");
  assert.equal(deadlineGroup(timestamp("2026-11-07T23:59:59"), day("2026-10-31")), "upcoming");
  assert.equal(deadlineGroup(day("2026-11-08"), day("2026-10-31")), "rest");
});

test("grouping excludes absent and invalid deadlines without mutating input", () => {
  const tasks = Object.freeze([
    task(9, day("2026-10-24")), task(4, day("2026-10-23") + 3600),
    task(3, day("2026-10-23") + 3600), task(5, day("2026-10-23")),
    task(7, day("2026-12-01")), task(8, day("2026-10-21")),
    task(10, null), task(11, NaN), task(12, Infinity), task(13, 1e20), task(14, undefined)
  ]);
  const groups = groupDeadlineTasks(tasks, day("2026-10-23"));
  assert.deepEqual(Object.keys(groups), ["overdue", "today", "upcoming", "rest"]);
  assert.deepEqual(groups.overdue.map(({ id }) => id), [8]);
  assert.deepEqual(groups.today.map(({ id }) => id), [5, 3, 4]);
  assert.deepEqual(groups.upcoming.map(({ id }) => id), [9]);
  assert.deepEqual(groups.rest.map(({ id }) => id), [7]);
  assert.equal(groups.today[0], tasks[3]);
  assert.deepEqual(tasks.map(({ id }) => id), [9, 4, 3, 5, 7, 8, 10, 11, 12, 13, 14]);
  assert.deepEqual(groupDeadlineTasks([], day("2026-10-23")), { overdue: [], today: [], upcoming: [], rest: [] });
});

test("overdue groups keep chronological order and change at the local day boundary", () => {
  const tasks = [
    task(3, timestamp("2026-11-01T23:59:59")),
    task(2, timestamp("2026-10-31T23:59:59")),
    task(1, timestamp("2026-10-31T23:59:59")),
    task(4, day("2026-11-02"))
  ];
  const beforeMidnight = groupDeadlineTasks(tasks, timestamp("2026-11-01T23:59:59"));
  assert.deepEqual(beforeMidnight.overdue.map(({ id }) => id), [1, 2]);
  assert.deepEqual(beforeMidnight.today.map(({ id }) => id), [3]);
  const afterMidnight = groupDeadlineTasks(tasks, day("2026-11-02"));
  assert.deepEqual(afterMidnight.overdue.map(({ id }) => id), [1, 2, 3]);
  assert.deepEqual(afterMidnight.today.map(({ id }) => id), [4]);
});

test("month starts and navigation discard the day and time without overflowing", () => {
  assert.equal(startOfMonth(timestamp("2026-03-31T17:45:30")), day("2026-03-01"));
  assert.equal(shiftMonth(timestamp("2026-01-31T17:45:30"), 1), day("2026-02-01"));
  assert.equal(shiftMonth(day("2026-03-31"), -1), day("2026-02-01"));
});

test("month navigation crosses December and January in either direction", () => {
  assert.equal(shiftMonth(day("2026-12-31"), 1), day("2027-01-01"));
  assert.equal(shiftMonth(day("2027-01-31"), -1), day("2026-12-01"));
  assert.equal(shiftMonth(day("2026-12-31"), 13), day("2028-01-01"));
});

test("calendar grids align Monday first and use four, five, or six complete weeks", () => {
  const fourWeeks = monthDays(day("2021-02-15"));
  assert.equal(fourWeeks.length, 28);
  assert.equal(fourWeeks[0], day("2021-02-01"));
  assert.equal(fourWeeks[27], day("2021-02-28"));

  const fiveWeeks = monthDays(day("2026-04-15"));
  assert.equal(fiveWeeks.length, 35);
  assert.deepEqual(fiveWeeks.slice(0, 3), [null, null, day("2026-04-01")]);
  assert.deepEqual(fiveWeeks.slice(-4), [day("2026-04-30"), null, null, null]);

  const sixWeeks = monthDays(day("2026-11-15"));
  assert.equal(sixWeeks.length, 42);
  assert.deepEqual(sixWeeks.slice(0, 7), [null, null, null, null, null, null, day("2026-11-01")]);
  assert.deepEqual(sixWeeks.slice(-7), [day("2026-11-30"), null, null, null, null, null, null]);
});

test("February includes leap day only in leap years", () => {
  const leap = monthDays(day("2028-02-15")).filter(value => value !== null);
  const regular = monthDays(day("2027-02-15")).filter(value => value !== null);
  assert.equal(leap.length, 29);
  assert.equal(leap.at(-1), day("2028-02-29"));
  assert.equal(regular.length, 28);
  assert.equal(regular.at(-1), day("2027-02-28"));
});

test("calendar cells retain local midnight across spring and autumn DST", () => {
  const march = monthDays(day("2026-03-15")).filter(value => value !== null);
  const november = monthDays(day("2026-11-15")).filter(value => value !== null);
  assert.equal(march[8] - march[7], 23 * 3600);
  assert.equal(november[1] - november[0], 25 * 3600);
  for (const value of [...march, ...november]) {
    assert.equal(new Date(value * 1000).getHours(), 0);
    assert.equal(new Date(value * 1000).getMinutes(), 0);
  }
  assert.equal(march[0], day("2026-03-01"));
  assert.equal(march.at(-1), day("2026-03-31"));
});
