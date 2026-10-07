export type RepeatingTask = {
  id: number,
  name: string,
  taskId: number,
  startDate: number,
  days: number,
  completedDates: number[]
}

export type RepeatingDayState = "inactive" | "active" | "completed" | "missed"

export type RepeatingTaskDraft = { name: string, days: number[] }

export function newRepeatingTaskDraft(name = ""): RepeatingTaskDraft {
  return { name, days: [] }
}

export function repeatingTaskPayload(draft: RepeatingTaskDraft, now = Date.now() / 1000) {
  if (!draft.name.trim()) throw new Error("Enter a repeating task name.")
  if (draft.days.length === 0) throw new Error("Choose at least one weekday.")
  return {
    name: draft.name.trim(),
    // Evaluate today on submission, including forms left open overnight.
    startDate: localDay(now),
    days: Number([...draft.days].sort((a, b) => a - b).join(""))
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

export function repeatingDayState(
  task: Pick<RepeatingTask, "startDate" | "days">,
  timestamp: number,
  today: number,
  completedDays: ReadonlySet<number>
): RepeatingDayState {
  const date = localDay(timestamp)
  if (date < localDay(task.startDate) || !String(task.days).includes(String(weekdayNumber(date)))) {
    return "inactive"
  }
  if (completedDays.has(date)) return "completed"
  return date < localDay(today) ? "missed" : "active"
}

export function canNavigateWeek(
  week: number,
  direction: -1 | 1,
  startDate: number,
  today: number
): boolean {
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
