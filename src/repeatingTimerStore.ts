import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { isScheduled, localDay, RepeatingTask, timeMinutes } from "./repeatingTaskDates";

export type RunningRepeatingTimer = {
  repeatingTaskId: number, taskId: number, name: string, startedAt: number, checkpointAt: number
}
export type RepeatingTimerSnapshot = { timer: RunningRepeatingTimer | null, tasks: RepeatingTask[], now: number }
type TimerState = {
  timer: RunningRepeatingTimer | null,
  tasks: Record<number, RepeatingTask>,
  entries: Record<number, NonNullable<RepeatingTask["timeEntries"]>>,
  now: number, busy: boolean, ready: boolean, error: string | null,
  refresh: (silent?: boolean) => Promise<void>,
  start: (id: number) => Promise<void>,
  pause: (id: number) => Promise<void>,
  updateTask: (task: RepeatingTask) => void,
  tick: () => void
}
type TimerInvoke = (command: string, args?: Record<string, unknown>) => Promise<RepeatingTimerSnapshot>

// A single store and request queue live above all task screens. A late poll can never
// overwrite a start/pause response, and remounting a view never creates a second timer.
export function createRepeatingTimerStore(
  command: TimerInvoke = (name, args) => invoke<RepeatingTimerSnapshot>(name, args),
  clock = () => Math.floor(Date.now() / 1000)
) {
  let pending: Promise<void> | null = null
  const manualVersions: Record<number, number> = {}
  return create<TimerState>((set, get) => {
    const request = (name: string, args?: Record<string, unknown>, mutation = false, silent = false): Promise<void> => {
      if (mutation && get().busy) return pending ?? Promise.resolve()
      if (!mutation && pending) return pending
      if (mutation) set({ busy: true, error: null })
      else if (!silent) set({ error: null })
      const previous = pending
      const operation = (async () => {
        if (previous) await previous
        try {
          const versions = { ...manualVersions }
          const snapshot = await command(name, args)
          const entries = { ...get().entries }
          const tasks = { ...get().tasks }
          for (const task of snapshot.tasks) {
            if (versions[task.id] === manualVersions[task.id]) {
              entries[task.id] = task.timeEntries ?? []
              tasks[task.id] = task
            }
          }
          set({ timer: snapshot.timer, tasks, entries, now: snapshot.now, ready: true })
        } catch (error) {
          set({ error: String(error) })
        } finally {
          if (mutation) set({ busy: false })
        }
      })()
      pending = operation
      void operation.then(() => { if (pending === operation) pending = null })
      return operation
    }
    return {
      timer: null, tasks: {}, entries: {}, now: clock(), busy: false, ready: false, error: null,
      refresh: (silent = false) => request("get_repeating_timer_state", undefined, false, silent),
      start: id => request("start_repeating_task_timer", { repeatingTaskId: id }, true),
      pause: id => request("pause_repeating_task_timer", { repeatingTaskId: id }, true),
      updateTask: task => {
        manualVersions[task.id] = (manualVersions[task.id] ?? 0) + 1
        set(state => ({ tasks: { ...state.tasks, [task.id]: task }, entries: { ...state.entries, [task.id]: task.timeEntries ?? [] } }))
      },
      tick: () => set({ now: clock() })
    }
  })
}

export const useRepeatingTimerStore = createRepeatingTimerStore()

export function taskWithTimerTime(task: RepeatingTask, entries: RepeatingTask["timeEntries"], timer: RunningRepeatingTimer | null, now: number): RepeatingTask {
  const saved = entries ? { ...task, timeEntries: entries } : task
  if (timer?.repeatingTaskId !== task.id || now <= timer.checkpointAt) return saved
  const day = localDay(now)
  // Midnight allocation and schedule changes are authoritative in SQLite. Do not
  // project yesterday's unfinished checkpoint onto the next calendar day.
  if (localDay(timer.checkpointAt) !== day || !isScheduled(saved, day)) return saved
  const seconds = Math.min(86400, Math.round(timeMinutes(saved, day) * 60) + now - timer.checkpointAt)
  return { ...saved, timeEntries: [
    ...(saved.timeEntries ?? []).filter(entry => localDay(entry.date) !== day),
    { date: day, minutes: Math.floor(seconds / 60), seconds }
  ] }
}

export function useTimerTask(task: RepeatingTask) {
  const entries = useRepeatingTimerStore(state => state.entries[task.id])
  const timer = useRepeatingTimerStore(state => state.timer?.repeatingTaskId === task.id ? state.timer : null)
  const now = useRepeatingTimerStore(state => state.timer?.repeatingTaskId === task.id ? state.now : 0)
  return taskWithTimerTime(task, entries, timer, now)
}

export function startRepeatingTimerService() {
  const store = useRepeatingTimerStore
  void store.getState().refresh(true)
  let ticks = 0
  const interval = window.setInterval(() => {
    store.getState().tick()
    if (++ticks % 5 === 0 && store.getState().timer) void store.getState().refresh(true)
  }, 1000)
  const refresh = () => { store.getState().tick(); void store.getState().refresh(true) }
  window.addEventListener("focus", refresh)
  document.addEventListener("visibilitychange", refresh)
  return () => {
    window.clearInterval(interval)
    window.removeEventListener("focus", refresh)
    document.removeEventListener("visibilitychange", refresh)
  }
}
