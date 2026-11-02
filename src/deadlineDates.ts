import type { Task } from "./store"

export type DeadlineGroup = "overdue" | "today" | "upcoming" | "rest"

function localDay(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  date.setHours(0, 0, 0, 0)
  return Math.floor(date.getTime() / 1000)
}

function addDays(timestamp: number, days: number): number {
  const date = new Date(timestamp * 1000)
  date.setDate(date.getDate() + days)
  return localDay(date.getTime() / 1000)
}

// Calendar arithmetic keeps day boundaries correct across daylight saving changes.
export function deadlineGroup(deadline: number, today: number): DeadlineGroup {
  const day = localDay(deadline)
  const currentDay = localDay(today)
  if (day < currentDay) return "overdue"
  if (day === currentDay) return "today"
  if (day > currentDay && day <= addDays(currentDay, 7)) return "upcoming"
  return "rest"
}

export function groupDeadlineTasks(tasks: readonly Task[], today: number): Record<DeadlineGroup, Task[]> {
  const groups: Record<DeadlineGroup, Task[]> = { overdue: [], today: [], upcoming: [], rest: [] }
  for (const task of tasks) {
    if (task.deadline === null || !Number.isFinite(task.deadline)
      || !Number.isFinite(new Date(task.deadline * 1000).getTime())) continue
    groups[deadlineGroup(task.deadline, today)].push(task)
  }
  for (const group of Object.values(groups)) {
    group.sort((first, second) => first.deadline! - second.deadline! || first.id - second.id)
  }
  return groups
}

export function startOfMonth(timestamp: number): number {
  const date = new Date(timestamp * 1000)
  date.setDate(1)
  date.setHours(0, 0, 0, 0)
  return Math.floor(date.getTime() / 1000)
}

export function shiftMonth(timestamp: number, offset: number): number {
  const date = new Date(startOfMonth(timestamp) * 1000)
  date.setMonth(date.getMonth() + offset)
  return startOfMonth(date.getTime() / 1000)
}

// Monday-first, with empty slots outside this month and complete calendar weeks.
export function monthDays(month: number): (number | null)[] {
  const first = new Date(startOfMonth(month) * 1000)
  if (!Number.isFinite(first.getTime())) return []
  const last = new Date(first)
  last.setMonth(last.getMonth() + 1)
  last.setDate(0)
  const days: (number | null)[] = Array((first.getDay() + 6) % 7).fill(null)
  for (let day = 1; day <= last.getDate(); day++) {
    const date = new Date(first)
    date.setDate(day)
    days.push(Math.floor(date.getTime() / 1000))
  }
  while (days.length % 7 !== 0) days.push(null)
  return days
}
