import { invoke } from "@tauri-apps/api/core";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addCalendarDays, canNavigateWeek, dateInputValue, formatWeekDate, localDay, mondayOfWeek,
  RepeatingTask, repeatingDayState, weekdays
} from "./repeatingTaskDates";
import { useTaskSelection } from "./useTaskSelection";

export function useToday() {
  const [today, setToday] = useState(() => localDay(Date.now() / 1000))
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>
    const update = () => {
      clearTimeout(timeout)
      const now = Date.now() / 1000
      const day = localDay(now)
      setToday(day)
      timeout = setTimeout(update, (addCalendarDays(day, 1) - now) * 1000 + 100)
    }
    update()
    window.addEventListener("focus", update)
    document.addEventListener("visibilitychange", update)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener("focus", update)
      document.removeEventListener("visibilitychange", update)
    }
  }, [])
  return today
}

export default function RepeatingTasks() {
  const [tasks, setTasks] = useState<RepeatingTask[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const { selectTask, selectingTaskId, selectionError, cancelSelection } = useTaskSelection()
  const today = useToday()

  useEffect(() => {
    let cancelled = false
    cancelSelection()
    setIsLoading(true)
    setError(null)
    void invoke<RepeatingTask[]>("get_repeating_tasks").then(results => {
      if (!cancelled) setTasks(results)
    }).catch(e => {
      if (!cancelled) setError(String(e))
    }).finally(() => {
      if (!cancelled) setIsLoading(false)
    })
    return () => { cancelled = true }
  }, [reload, cancelSelection])

  return (
    <div id="repeatingTasksScreen">
      {isLoading && <div className="sidebarMessage" role="status">Loading repeating tasks...</div>}
      {error && <div className="sidebarMessage isError" role="alert">
        {error} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button>
      </div>}
      {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
      {!isLoading && !error && tasks.length === 0 && (
        <div className="sidebarMessage">No repeating tasks yet. Add a repeating schedule when creating a task or from the active task.</div>
      )}
      {tasks.length > 0 && (
        <div className="repeatingLegend" aria-label="Day states">
          <span><i className="repeatingLegendCircle isInactive" />Inactive</span>
          <span><i className="repeatingLegendCircle isActive" />Scheduled</span>
          <span><i className="repeatingLegendCircle isCompleted" />Completed</span>
          <span><i className="repeatingLegendCircle isMissed" />Missed</span>
        </div>
      )}
      <ul className="repeatingTaskList" aria-label="Repeating tasks">
        {tasks.map(task => <RepeatingTaskItem key={task.id} task={task} today={today}
          selecting={selectingTaskId === task.taskId} onSelect={() => { void selectTask(task.taskId) }} />)}
      </ul>
    </div>
  )
}

type WeekTransition = { from: number, to: number, direction: -1 | 1 }

function RepeatingTaskItem({ task, today, selecting, onSelect }: {
  task: RepeatingTask, today: number, selecting: boolean, onSelect: () => void
}) {
  return (
    <li className="repeatingTaskItem" aria-label={task.name}>
      <h3 className="repeatingTaskName">
        <button type="button" aria-label={`Open task for ${task.name}`} disabled={selecting} onClick={onSelect}>{task.name}</button>
      </h3>
      <RepeatingTaskHistory task={task} today={today} />
    </li>
  )
}

export function RepeatingTaskHistory({ task, today, onChanged, disabled = false, onSavingChange }: {
  task: RepeatingTask, today: number, onChanged?: (schedule: RepeatingTask) => void,
  disabled?: boolean, onSavingChange?: (saving: boolean) => void
}) {
  const currentWeek = mondayOfWeek(today)
  const [week, setWeek] = useState(currentWeek)
  const [transition, setTransition] = useState<WeekTransition | null>(null)
  const [completedDates, setCompletedDates] = useState(task.completedDates)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const moving = useRef(false)
  const saving = useRef(false)
  const previousCurrentWeek = useRef(currentWeek)
  const completedDays = useMemo(() => new Set(completedDates.map(localDay)), [completedDates])

  useEffect(() => { setCompletedDates(task.completedDates) }, [task.completedDates])

  useEffect(() => {
    // Follow the new current week at midnight only when already viewing the latest week.
    const previousWeek = previousCurrentWeek.current
    setWeek(value => value === previousWeek ? currentWeek : value)
    previousCurrentWeek.current = currentWeek
    moving.current = false
    setTransition(null)
  }, [currentWeek])

  useEffect(() => {
    if (!transition) return
    // Also settle if animations are disabled or the webview is suspended.
    const timeout = setTimeout(() => {
      setWeek(transition.to)
      setTransition(null)
      moving.current = false
    }, 320)
    return () => clearTimeout(timeout)
  }, [transition])

  const finishTransition = () => {
    if (!transition) return
    setWeek(transition.to)
    setTransition(null)
    moving.current = false
  }

  const navigate = (direction: -1 | 1) => {
    if (disabled || moving.current || saving.current || !canNavigateWeek(week, direction, task.startDate, today)) return
    moving.current = true
    setTransition({ from: week, to: addCalendarDays(week, direction * 7), direction })
  }

  const toggleCompletion = async (date: number) => {
    if (disabled || saving.current || moving.current || date > today
      || repeatingDayState(task, date, today, completedDays) === "inactive") return
    const completed = !completedDays.has(date)
    saving.current = true
    setIsSaving(true)
    onSavingChange?.(true)
    setError(null)
    try {
      await invoke("set_repeating_task_completed", { repeatingTaskId: task.id, date, completed })
      const nextDates = completed
        ? [...completedDates, date]
        : completedDates.filter(value => localDay(value) !== date)
      setCompletedDates(nextDates)
      onChanged?.({ ...task, completedDates: nextDates })
    } catch (e) {
      setError(String(e))
    } finally {
      saving.current = false
      setIsSaving(false)
      onSavingChange?.(false)
    }
  }

  const displayedWeek = transition?.to ?? week
  return (
    <div className="repeatingTaskHistory" aria-label={`Completion history for ${task.name}`}>
      <button type="button" className="repeatingWeekNavigation"
        aria-label={`Previous week for ${task.name}`} title="Previous week"
        disabled={disabled || !!transition || isSaving || !canNavigateWeek(week, -1, task.startDate, today)}
        onClick={() => navigate(-1)}>
        <ChevronUp size={16} aria-hidden="true" />
      </button>
      <div className="repeatingWeekViewport" aria-busy={isSaving}>
        {transition && (
          <div className={`repeatingWeekLayer isOutgoing ${transition.direction === -1 ? "toPrevious" : "toNext"}`}
            aria-hidden="true" inert>
            <WeekRow task={task} week={transition.from} today={today} completedDays={completedDays}
              disabled onToggle={toggleCompletion} />
          </div>
        )}
        <div key={displayedWeek}
          className={`repeatingWeekLayer${transition ? ` isIncoming ${transition.direction === -1 ? "toPrevious" : "toNext"}` : ""}`}
          onAnimationEnd={finishTransition}>
          <WeekRow task={task} week={displayedWeek} today={today} completedDays={completedDays}
            disabled={disabled || isSaving || !!transition} onToggle={toggleCompletion} />
        </div>
      </div>
      <span className="visuallyHidden" aria-live="polite" aria-atomic="true">
        Week of {new Date(displayedWeek * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
      </span>
      <button type="button" className="repeatingWeekNavigation"
        aria-label={`Next week for ${task.name}`} title="Next week"
        disabled={disabled || !!transition || isSaving || !canNavigateWeek(week, 1, task.startDate, today)}
        onClick={() => navigate(1)}>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </div>
  )
}

function WeekRow({ task, week, today, completedDays, disabled, onToggle }: {
  task: RepeatingTask, week: number, today: number, completedDays: ReadonlySet<number>,
  disabled: boolean, onToggle: (date: number) => void
}) {
  const sunday = addCalendarDays(week, 6)
  return (
    <div className="repeatingWeek">
      <time className="repeatingWeekDate" dateTime={dateInputValue(week)}>{formatWeekDate(week)}</time>
      <div className="repeatingDays">
        {weekdays.map((day, index) => {
          const date = addCalendarDays(week, index)
          const state = repeatingDayState(task, date, today, completedDays)
          const dateLabel = new Date(date * 1000).toLocaleDateString(undefined, {
            weekday: "long", day: "numeric", month: "long", year: "numeric"
          })
          const stateLabel = state === "active" ? "scheduled, not completed" : state
          return (
            <div key={date} className="repeatingDay">
              <button type="button" className={`repeatingDayCircle is${state[0].toUpperCase()}${state.slice(1)}`}
                aria-label={`${task.name}, ${dateLabel}: ${stateLabel}`}
                title={`${dateLabel}: ${stateLabel}${state !== "inactive" && date <= today ? ` — click to ${state === "completed" ? "undo completion" : "complete"}` : ""}`}
                aria-pressed={state === "completed"}
                disabled={disabled || state === "inactive" || date > today}
                onClick={() => onToggle(date)}>
                {state === "completed" && <Check size={13} strokeWidth={2.5} aria-hidden="true" />}
                {state === "missed" && <X size={12} strokeWidth={2} aria-hidden="true" />}
              </button>
              <span className="repeatingDayLabel" aria-hidden="true">{day.short}</span>
            </div>
          )
        })}
      </div>
      <time className="repeatingWeekDate" dateTime={dateInputValue(sunday)}>{formatWeekDate(sunday)}</time>
    </div>
  )
}
