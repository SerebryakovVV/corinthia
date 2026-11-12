export type RepeatFrequency = "daily" | "weekdays" | "weekly" | "month_dates" | "monthly" | "interval"

export type RepeatSchedule = {
  frequency: RepeatFrequency,
  days: number[],
  monthDays: number[],
  target: number,
  interval: number,
  timesPerDay: number,
  durationMinutes?: number
}

export type RepeatingTask = {
  id: number,
  name: string,
  taskId: number,
  startDate: number,
  days: number,
  completedDates: number[],
  schedule?: RepeatSchedule,
  scheduleVersions?: { from: number, schedule: RepeatSchedule }[],
  completionCounts?: { date: number, count: number }[],
  timeEntries?: { date: number, minutes: number, seconds?: number }[]
}

type ScheduleTask = Pick<RepeatingTask, "startDate" | "days"> & Partial<Pick<RepeatingTask,
  "schedule" | "scheduleVersions" | "completedDates" | "completionCounts" | "timeEntries">>

export type RepeatingDayState = "inactive" | "active" | "partial" | "completed" | "missed"

export type RepeatingTaskDraft = {
  name: string,
  days: number[],
  frequency: RepeatFrequency,
  monthDays: number[],
  target: number,
  interval: number,
  timesPerDay: number,
  goalType: "check_ins" | "time",
  durationAmount: number,
  durationUnit: "minutes" | "hours",
  startDate: string
}

export function newRepeatingTaskDraft(name = ""): RepeatingTaskDraft {
  return { name, frequency: "daily", days: [1, 2, 3, 4, 5], monthDays: [1], target: 3,
    interval: 1, timesPerDay: 1, goalType: "check_ins", durationAmount: 40, durationUnit: "minutes", startDate: "" }
}

export function repeatingTaskDraft(task: RepeatingTask): RepeatingTaskDraft {
  const schedule = taskSchedule(task)
  const minutes = schedule.durationMinutes
  const wholeHours = minutes !== undefined && minutes % 60 === 0
  return { name: task.name, ...schedule, days: [...schedule.days], monthDays: [...schedule.monthDays],
    goalType: minutes === undefined ? "check_ins" : "time",
    durationAmount: minutes === undefined ? 40 : wholeHours ? minutes / 60 : minutes,
    durationUnit: wholeHours ? "hours" : "minutes",
    startDate: dateInputValue(task.startDate) }
}

const frequencies: RepeatFrequency[] = ["daily", "weekdays", "weekly", "month_dates", "monthly", "interval"]
const integerIn = (value: number, minimum: number, maximum: number) =>
  Number.isInteger(value) && value >= minimum && value <= maximum
const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)

export function validateRepeatSchedule(schedule: RepeatSchedule): RepeatSchedule {
  if (!frequencies.includes(schedule.frequency)) throw new Error("Choose a repeat schedule.")
  if (!integerIn(schedule.interval, 1, 365)) throw new Error("Repeat interval must be between 1 and 365.")
  if (!integerIn(schedule.timesPerDay, 1, 100)) throw new Error("Times per day must be between 1 and 100.")
  const maximumMinutes = schedule.frequency === "weekly" ? 10080 : schedule.frequency === "monthly" ? 44640 : 1440
  if (schedule.durationMinutes !== undefined && !integerIn(schedule.durationMinutes, 1, maximumMinutes)) {
    throw new Error(`Time goal must be between 1 and ${maximumMinutes} whole minutes.`)
  }
  if (!integerIn(schedule.target, 1, schedule.frequency === "weekly" ? 7 : 31)) {
    throw new Error(schedule.frequency === "weekly"
      ? "Choose between 1 and 7 days per week." : "Choose between 1 and 31 days per month.")
  }
  if ((schedule.frequency === "weekdays" && !schedule.days.length) ||
    schedule.days.some(day => !integerIn(day, 1, 7))) {
    throw new Error("Choose at least one weekday.")
  }
  if ((schedule.frequency === "month_dates" && !schedule.monthDays.length) ||
    schedule.monthDays.some(day => !integerIn(day, 1, 32))) {
    throw new Error("Choose at least one month date.")
  }
  return { ...schedule, days: sortedUnique(schedule.days), monthDays: sortedUnique(schedule.monthDays) }
}

// Empty start dates use the local date on submission, including forms left open overnight.
export function repeatingTaskPayload(
  draft: Pick<RepeatingTaskDraft, "name" | "days"> & Partial<RepeatingTaskDraft>,
  now = Date.now() / 1000
) {
  if (!draft.name.trim()) throw new Error("Enter a repeating task name.")
  const duration = (draft.durationAmount ?? 40) * (draft.durationUnit === "hours" ? 60 : 1)
  // Decimal hours can produce floating-point noise despite representing whole minutes.
  const durationMinutes = Math.abs(duration - Math.round(duration)) < 1e-9 ? Math.round(duration) : duration
  const timeGoal = draft.goalType === "time"
  const schedule = validateRepeatSchedule({
    frequency: draft.frequency ?? "weekdays", days: draft.days, monthDays: draft.monthDays ?? [1],
    target: timeGoal ? 3 : draft.target ?? 3, interval: draft.interval ?? 1,
    timesPerDay: timeGoal ? 1 : draft.timesPerDay ?? 1,
    ...(timeGoal ? { durationMinutes } : {})
  })
  return {
    name: draft.name.trim(),
    startDate: draft.startDate ? parseDateInput(draft.startDate) : localDay(now),
    days: schedule.frequency === "weekdays" ? Number(schedule.days.join("")) : 1234567,
    schedule
  }
}

export const weekdays = [
  { short: "M", name: "Monday" },
  { short: "T", name: "Tuesday" },
  { short: "W", name: "Wednesday" },
  { short: "T", name: "Thursday" },
  { short: "F", name: "Friday" },
  { short: "S", name: "Saturday" },
  { short: "S", name: "Sunday" }
] as const

// Dates in SQLite are Unix seconds. Compare local calendar days, not instants.
export function localDay(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  date.setHours(0, 0, 0, 0)
  return Math.floor(date.getTime() / 1000)
}

export function addCalendarDays(timestamp: number, days: number): number {
  const date = new Date(timestamp * 1000)
  date.setDate(date.getDate() + days)
  return localDay(date.getTime() / 1000)
}

export function mondayOfWeek(timestamp: number): number {
  const weekday = new Date(timestamp * 1000).getDay()
  return addCalendarDays(timestamp, -((weekday + 6) % 7))
}

export function weekdayNumber(timestamp: number): number {
  return new Date(timestamp * 1000).getDay() || 7
}

function calendarOrdinal(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

function monthStart(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  date.setDate(1)
  return localDay(date.getTime() / 1000)
}

function monthEnd(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  date.setMonth(date.getMonth() + 1, 0)
  return localDay(date.getTime() / 1000)
}

function legacySchedule(task: Pick<RepeatingTask, "days">): RepeatSchedule {
  return { frequency: "weekdays", days: sortedUnique(String(task.days).split("").map(Number)
    .filter(day => integerIn(day, 1, 7))), monthDays: [1], target: 3, interval: 1, timesPerDay: 1 }
}

function versions(task: ScheduleTask) {
  return [...(task.scheduleVersions ?? [])]
    .map(version => ({ ...version, from: localDay(version.from) }))
    .sort((a, b) => a.from - b.from)
}

function versionForDate(task: ScheduleTask, timestamp: number) {
  const date = localDay(timestamp)
  if (date < localDay(task.startDate)) return null
  const history = versions(task)
  if (!history.length) return { from: localDay(task.startDate), schedule: task.schedule ?? legacySchedule(task) }
  for (let index = history.length - 1; index >= 0; index--) {
    if (history[index].from <= date) return history[index]
  }
  return null
}

export function taskSchedule(task: ScheduleTask): RepeatSchedule {
  const history = versions(task)
  return history[history.length - 1]?.schedule ?? task.schedule ?? legacySchedule(task)
}

export function scheduleForDate(task: ScheduleTask, timestamp: number): RepeatSchedule | null {
  return versionForDate(task, timestamp)?.schedule ?? null
}

export function completionCount(task: ScheduleTask, timestamp: number): number {
  const date = localDay(timestamp)
  const counts = (task.completionCounts ?? []).filter(entry => localDay(entry.date) === date)
  if (counts.length) return Math.max(0, ...counts.map(entry => Math.floor(entry.count)))
  return (task.completedDates ?? []).some(completed => localDay(completed) === date)
    ? scheduleForDate(task, date)?.timesPerDay ?? 1 : 0
}

// Entries store the total for a local day, so duplicate timestamps must not add time twice.
export function timeMinutes(task: ScheduleTask, timestamp: number): number {
  const date = localDay(timestamp)
  const minutes = (task.timeEntries ?? [])
    .filter(entry => localDay(entry.date) === date)
    .map(entry => entry.seconds !== undefined && Number.isSafeInteger(entry.seconds) && entry.seconds >= 0
      ? entry.seconds / 60 : Number.isFinite(entry.minutes) ? Math.floor(entry.minutes) : 0)
  return Math.max(0, ...minutes)
}

export function isScheduled(task: ScheduleTask, timestamp: number): boolean {
  const date = localDay(timestamp)
  const version = versionForDate(task, date)
  if (!version) return false
  const { schedule, from } = version
  const interval = Math.max(1, schedule.interval)
  const weeks = (calendarOrdinal(mondayOfWeek(date)) - calendarOrdinal(mondayOfWeek(from))) / 7
  const dateValue = new Date(date * 1000)
  const anchorValue = new Date(from * 1000)
  const months = (dateValue.getFullYear() - anchorValue.getFullYear()) * 12 + dateValue.getMonth() - anchorValue.getMonth()
  switch (schedule.frequency) {
    case "daily": return true
    case "weekdays": return weeks % interval === 0 && schedule.days.includes(weekdayNumber(date))
    case "weekly": return weeks % interval === 0
    case "month_dates": return months % interval === 0 &&
      (schedule.monthDays.includes(dateValue.getDate()) || (schedule.monthDays.includes(32) && date === monthEnd(date)))
    case "monthly": return months % interval === 0
    case "interval": return (calendarOrdinal(date) - calendarOrdinal(from)) % interval === 0
  }
}

export type RepeatPeriodProgress = { done: number, target: number, start: number, end: number, complete: boolean }

export function periodProgress(task: ScheduleTask, timestamp: number): RepeatPeriodProgress | null {
  const date = localDay(timestamp)
  const version = versionForDate(task, date)
  if (!version || !isScheduled(task, date)) return null
  const { schedule } = version
  if (schedule.durationMinutes !== undefined) return null
  if (schedule.frequency !== "weekly" && schedule.frequency !== "monthly") return null
  const start = Math.max(schedule.frequency === "weekly" ? mondayOfWeek(date) : monthStart(date),
    localDay(task.startDate), version.from)
  const nextRevision = versions(task).find(revision => revision.from > date)
  const naturalEnd = schedule.frequency === "weekly" ? addCalendarDays(mondayOfWeek(date), 6) : monthEnd(date)
  const end = nextRevision ? Math.min(naturalEnd, addCalendarDays(nextRevision.from, -1)) : naturalEnd
  let available = 0
  let done = 0
  for (let cursor = start; cursor <= end; cursor = addCalendarDays(cursor, 1)) {
    if (isScheduled(task, cursor)) {
      available++
      if (completionCount(task, cursor) >= schedule.timesPerDay) done++
    }
  }
  const target = Math.min(schedule.target, available)
  return { done, target, start, end, complete: done >= target }
}

export function timeProgress(task: ScheduleTask, timestamp: number): RepeatPeriodProgress | null {
  const date = localDay(timestamp)
  const version = versionForDate(task, date)
  if (!version || !isScheduled(task, date) || version.schedule.durationMinutes === undefined) return null
  const { schedule } = version
  const target = version.schedule.durationMinutes
  const weekly = schedule.frequency === "weekly"
  const monthly = schedule.frequency === "monthly"
  if (!weekly && !monthly) {
    const done = timeMinutes(task, date)
    return { done, target, start: date, end: date, complete: done >= target }
  }
  const start = Math.max(weekly ? mondayOfWeek(date) : monthStart(date), localDay(task.startDate), version.from)
  const nextRevision = versions(task).find(revision => revision.from > date)
  const naturalEnd = weekly ? addCalendarDays(mondayOfWeek(date), 6) : monthEnd(date)
  const end = nextRevision ? Math.min(naturalEnd, addCalendarDays(nextRevision.from, -1)) : naturalEnd
  let doneSeconds = 0
  for (let cursor = start; cursor <= end; cursor = addCalendarDays(cursor, 1)) {
    if (isScheduled(task, cursor)) doneSeconds += Math.round(timeMinutes(task, cursor) * 60)
  }
  const done = doneSeconds / 60
  return { done, target, start, end, complete: done >= target }
}

export function isPeriodTimeSchedule(schedule: RepeatSchedule | null | undefined): schedule is RepeatSchedule & {
  frequency: "weekly" | "monthly", durationMinutes: number
} {
  return schedule?.durationMinutes !== undefined && (schedule.frequency === "weekly" || schedule.frequency === "monthly")
}

export type TimePeriodHistoryEntry = { date: number, start: number, end: number, frequency: "weekly" | "monthly" }

// Navigate the schedule's actual periods, rather than assuming that a month can
// be represented by one of its weeks. Revisions retain their own historical goal.
export function timePeriodHistory(task: ScheduleTask, timestamp: number): TimePeriodHistoryEntry[] {
  const today = localDay(timestamp)
  const history = versions(task)
  // History navigation only needs boundaries, not totals for every past period.
  const calendarTask = { ...task, timeEntries: [] }
  const periods: TimePeriodHistoryEntry[] = []
  let cursor = localDay(task.startDate)
  while (cursor <= today) {
    const schedule = scheduleForDate(task, cursor)
    const nextRevision = history.find(version => version.from > cursor)?.from
    if (!isPeriodTimeSchedule(schedule)) {
      if (nextRevision === undefined) break
      cursor = nextRevision
      continue
    }
    const progress = timeProgress(calendarTask, cursor)
    if (progress) periods.push({ date: Math.min(progress.end, today), start: progress.start, end: progress.end,
      frequency: schedule.frequency })
    const end = progress?.end ?? (schedule.frequency === "weekly"
      ? addCalendarDays(mondayOfWeek(cursor), 6) : monthEnd(cursor))
    cursor = Math.min(addCalendarDays(end, 1), nextRevision ?? Infinity)
  }
  return periods
}

export function timePeriodLabel(start: number, end: number, frequency: "weekly" | "monthly"): string {
  const first = new Date(start * 1000)
  const last = new Date(end * 1000)
  if (frequency === "monthly" && localDay(start) === monthStart(start) && localDay(end) === monthEnd(start)) {
    return first.toLocaleDateString("en-GB", { month: "long", year: "numeric" })
  }
  const shortMonth = (date: Date) => date.toLocaleDateString("en-GB", { month: "short" })
  const fullDate = (date: Date) => `${date.getDate()} ${shortMonth(date)} ${date.getFullYear()}`
  if (localDay(start) === localDay(end)) return fullDate(first)
  if (first.getFullYear() !== last.getFullYear()) return `${fullDate(first)} – ${fullDate(last)}`
  if (first.getMonth() !== last.getMonth()) return `${first.getDate()} ${shortMonth(first)} – ${fullDate(last)}`
  return `${first.getDate()}–${last.getDate()} ${shortMonth(last)} ${last.getFullYear()}`
}

// The task control and floating timer use the same cumulative total. A new
// session changes the running clock, never the amount already logged this period.
export function timerProgress(task: ScheduleTask, timestamp: number): {
  seconds: number, targetSeconds: number | null, period: "day" | "week" | "month"
} {
  const progress = timeProgress(task, timestamp)
  const schedule = scheduleForDate(task, timestamp)
  return {
    seconds: Math.round((progress?.done ?? timeMinutes(task, timestamp)) * 60),
    targetSeconds: progress ? Math.round(progress.target * 60) : null,
    period: progress && schedule?.frequency === "weekly" ? "week"
      : progress && schedule?.frequency === "monthly" ? "month" : "day"
  }
}

export function repeatingDayState(
  task: ScheduleTask,
  timestamp: number,
  today: number,
  completedDays: ReadonlySet<number> = new Set()
): RepeatingDayState {
  const date = localDay(timestamp)
  if (date < localDay(task.startDate)) return "inactive"
  const schedule = scheduleForDate(task, date)
  if (schedule?.durationMinutes !== undefined) {
    const minutes = timeMinutes(task, date)
    const progress = timeProgress(task, date)
    if (minutes > 0) return (progress?.complete ||
      (!progress && schedule.frequency !== "weekly" && schedule.frequency !== "monthly" && minutes >= schedule.durationMinutes))
      ? "completed" : "partial"
    if (!progress || progress.complete) return "inactive"
    return progress.end < localDay(today) ? "missed" : "active"
  }
  const count = completionCount(task, date)
  // Saved completions remain part of history even when the date is no longer due.
  if (completedDays.has(date) || count >= (schedule?.timesPerDay ?? 1)) return "completed"
  if (count > 0) return "partial"
  if (!isScheduled(task, date)) return "inactive"
  const period = periodProgress(task, date)
  if (period?.complete) return "inactive"
  if (period) return period.end < localDay(today) ? "missed" : "active"
  return date < localDay(today) ? "missed" : "active"
}

export function repeatingScheduleLabel(schedule: RepeatSchedule): string {
  const interval = schedule.interval
  if (schedule.durationMinutes !== undefined) {
    const duration = formatMinutes(schedule.durationMinutes)
    switch (schedule.frequency) {
      case "daily": return `${duration} a day`
      case "weekdays": return `${duration} a day · ` +
        schedule.days.map(day => weekdays[day - 1]?.name.slice(0, 3)).join(", ") +
        (interval > 1 ? ` · every ${interval} weeks` : "")
      case "weekly": return `${duration} a week` + (interval > 1 ? ` · every ${interval} weeks` : "")
      case "month_dates": return `${duration} a day · ` +
        schedule.monthDays.map(day => day === 32 ? "last" : String(day)).join(", ") +
        (interval > 1 ? ` · every ${interval} months` : " of each month")
      case "monthly": return `${duration} a month` + (interval > 1 ? ` · every ${interval} months` : "")
      case "interval": return interval === 1 ? `${duration} a day` : `${duration} every ${interval} days`
    }
  }
  let label: string
  switch (schedule.frequency) {
    case "daily": label = "Every day"; break
    case "weekdays": label = schedule.days.map(day => weekdays[day - 1]?.name.slice(0, 3)).join(", ") +
      (interval > 1 ? ` · every ${interval} weeks` : ""); break
    case "weekly": label = `${schedule.target} ${schedule.target === 1 ? "day" : "days"} a week` +
      (interval > 1 ? ` · every ${interval} weeks` : ""); break
    case "month_dates": label = schedule.monthDays.map(day => day === 32 ? "last" : String(day)).join(", ") +
      (interval > 1 ? ` · every ${interval} months` : " of each month"); break
    case "monthly": label = `${schedule.target} ${schedule.target === 1 ? "day" : "days"} a month` +
      (interval > 1 ? ` · every ${interval} months` : ""); break
    case "interval": label = interval === 1 ? "Every day" : `Every ${interval} days`; break
  }
  return label + (schedule.timesPerDay > 1 ? ` · ${schedule.timesPerDay} times a day` : "")
}

export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.floor(minutes))
  const hours = Math.floor(total / 60)
  const remainder = total % 60
  return hours > 0 ? `${hours}h${remainder > 0 ? ` ${remainder}m` : ""}` : `${remainder}m`
}

export function formatElapsed(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(seconds))) : 0
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(value => String(value).padStart(2, "0")).join(":")
}

export function canNavigateWeek(week: number, direction: -1 | 1, startDate: number, today: number): boolean {
  const target = addCalendarDays(week, direction * 7)
  return target >= mondayOfWeek(startDate) && target <= mondayOfWeek(today)
}

export function formatWeekDate(timestamp: number): string {
  const date = new Date(timestamp * 1000)
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}`
}

export function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp * 1000)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export function parseDateInput(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Choose a valid start date.")
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(0, 0, 0, 0)
  const timestamp = Math.floor(date.getTime() / 1000)
  if (dateInputValue(timestamp) !== value) throw new Error("Choose a valid start date.")
  return timestamp
}
