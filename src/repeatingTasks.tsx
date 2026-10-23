import { invoke } from "@tauri-apps/api/core";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addCalendarDays, canNavigateWeek, completionCount, formatWeekDate,
  isScheduled, localDay, mondayOfWeek, periodProgress, RepeatingTask,
  repeatingDayState, repeatingScheduleLabel, scheduleForDate, taskSchedule, weekdays
} from "./repeatingTaskDates";
import { monthDays, shiftMonth, startOfMonth } from "./deadlineDates";
import { useMainStore } from "./store";
import { useTaskSelection } from "./useTaskSelection";
import { useTaskEditorActivity } from "./taskEditorActivity";
import "./repeatingTasks.css";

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
  const [savingTasks, setSavingTasks] = useState<Set<number>>(() => new Set())
  const historyId = useMainStore(state => state.repeatingHistoryId)
  const openHistory = useMainStore(state => state.openRepeatingHistory)
  const today = useToday()
  useEffect(() => {
    let cancelled = false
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
  }, [reload])
  const changed = (updated: RepeatingTask) => setTasks(current => current.map(task => task.id === updated.id ? updated : task))
  const selected = tasks.find(task => task.id === historyId)
  return <div id="repeatingTasksScreen">
    {isLoading && <div className="sidebarMessage" role="status">Loading repeating tasks…</div>}
    {error && <div className="sidebarMessage isError" role="alert">
      {error} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button>
    </div>}
    {!isLoading && !error && (selected ? (
      <RepeatingHistoryDetail key={selected.id} task={selected} today={today} onChanged={changed} />
    ) : <>
      {tasks.length === 0 ? <div className="sidebarMessage">Add a repeating schedule from a task or when creating one.</div> : <>
        <ul className="repeatingTaskList" aria-label="Repeating tasks">
          {tasks.map(task => <li className="repeatingTaskItem" key={task.id}>
            <h3 className="repeatingTaskName">
              <button type="button" aria-label={`View history for ${task.name}`} disabled={savingTasks.has(task.id)} onClick={() => openHistory(task.id)}>{task.name}</button>
            </h3>
            <p className="repeatSummary">{repeatingScheduleLabel(scheduleForDate(task, today) ?? taskSchedule(task))}</p>
            <RepeatingTaskHistory task={task} today={today} onChanged={changed} onSavingChange={saving => setSavingTasks(current => {
              const next = new Set(current)
              if (saving) next.add(task.id)
              else next.delete(task.id)
              return next
            })} />
          </li>)}
        </ul>
      </>}
    </>)}
  </div>
}

function HistoryLegend() {
  return <div className="repeatingLegend" aria-label="Day states">
    <span><i className="repeatingLegendCircle isActive" />Scheduled</span>
    <span><i className="repeatingLegendCircle isPartial" />Partial</span>
    <span><i className="repeatingLegendCircle isCompleted" />Done</span>
    <span><i className="repeatingLegendCircle isMissed" />Missed</span>
  </div>
}

function dateLabel(date: number) {
  return new Date(date * 1000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
}

function dayDescription(task: RepeatingTask, date: number, today: number) {
  const state = repeatingDayState(task, date, today, new Set(task.completedDates.map(localDay)))
  const count = completionCount(task, date)
  const target = scheduleForDate(task, date)?.timesPerDay ?? 1
  const label = state === "active" ? "scheduled" : state === "inactive" ? "rest day" : state
  return `${dateLabel(date)}: ${label}${target > 1 || count > 0 ? `, ${count} of ${target} check-ins` : ""}`
}

function withCount(task: RepeatingTask, date: number, count: number): RepeatingTask {
  const target = scheduleForDate(task, date)?.timesPerDay ?? 1
  const completedDates = task.completedDates.filter(value => localDay(value) !== date)
  if (count >= target) completedDates.push(date)
  const completionCounts = (task.completionCounts ?? task.completedDates.map(value => ({ date: localDay(value), count: completionCount(task, value) })))
    .filter(value => localDay(value.date) !== date)
  if (count > 0) completionCounts.push({ date, count })
  return { ...task, completedDates, completionCounts }
}

function useCompletion(task: RepeatingTask, onChanged?: (task: RepeatingTask) => void, onSavingChange?: (saving: boolean) => void) {
  const [current, setCurrent] = useState(task)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { setCurrent(task) }, [task])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useTaskEditorActivity(isSaving)
  const save = async (date: number, count: number) => {
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    onSavingChange?.(true)
    try {
      await invoke("set_repeating_task_count", { repeatingTaskId: current.id, date, count })
      const updated = withCount(current, date, count)
      if (mounted.current) setCurrent(updated)
      onChanged?.(updated)
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
      onSavingChange?.(false)
    }
  }
  return { current, isSaving, error, save }
}

export function RepeatingTaskHistory({ task, today, onChanged, disabled = false, onSavingChange }: {
  task: RepeatingTask, today: number, onChanged?: (schedule: RepeatingTask) => void,
  disabled?: boolean, onSavingChange?: (saving: boolean) => void
}) {
  const currentWeek = mondayOfWeek(today)
  const [week, setWeek] = useState(currentWeek)
  const previousWeek = useRef(currentWeek)
  const { current, isSaving, error, save } = useCompletion(task, onChanged, onSavingChange)
  useEffect(() => {
    setWeek(value => value === previousWeek.current ? currentWeek : value)
    previousWeek.current = currentWeek
  }, [currentWeek])
  const progress = periodProgress(current, week === currentWeek ? today : week)
  const busy = disabled || isSaving
  return <div className="repeatingTaskHistory" aria-label={`Completion history for ${task.name}`} aria-busy={isSaving}>
    <div className="repeatWeekHeading">
      <button type="button" className="repeatNavigation" aria-label={`Previous week for ${task.name}`} title="Previous week"
        disabled={busy || !canNavigateWeek(week, -1, task.startDate, today)} onClick={() => setWeek(value => addCalendarDays(value, -7))}>
        <ChevronLeft size={14} aria-hidden="true" />
      </button>
      <span aria-live="polite">{formatWeekDate(week)} – {formatWeekDate(addCalendarDays(week, 6))}</span>
      <button type="button" className="repeatNavigation" aria-label={`Next week for ${task.name}`} title="Next week"
        disabled={busy || !canNavigateWeek(week, 1, task.startDate, today)} onClick={() => setWeek(value => addCalendarDays(value, 7))}>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </div>
    <div className="repeatWeekDays">
      {weekdays.map((day, index) => {
        const date = addCalendarDays(week, index)
        const state = repeatingDayState(current, date, today, new Set(current.completedDates.map(localDay)))
        const count = completionCount(current, date)
        const target = scheduleForDate(current, date)?.timesPerDay ?? 1
        const next = !isScheduled(current, date) || count >= target ? 0 : count + 1
        const available = date <= today && (isScheduled(current, date) || count > 0)
        return <div key={date} className="repeatingDay">
          <span className="repeatingDayLabel" aria-hidden="true">{day.short}</span>
          <button type="button" className={`repeatingDayCircle is${state[0].toUpperCase()}${state.slice(1)}`}
            aria-label={`${task.name}, ${dayDescription(current, date, today)}`}
            title={`${dayDescription(current, date, today)}${available ? next === 0 ? " — undo completion" : " — add check-in" : ""}`}
            aria-pressed={state === "completed"} disabled={busy || !available}
            onClick={() => { void save(date, next) }}>
            {target > 1 && count > 0 ? count : state === "completed" ? <Check size={13} strokeWidth={2.5} aria-hidden="true" /> : null}
          </button>
        </div>
      })}
    </div>
    {progress && <p className="repeatPeriodProgress">{progress.done} / {progress.target} days this {scheduleForDate(current, week === currentWeek ? today : week)?.frequency === "weekly" ? "week" : "month"}</p>}
    {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
  </div>
}

function RepeatingHistoryDetail({ task, today, onChanged }: {
  task: RepeatingTask, today: number, onChanged: (task: RepeatingTask) => void
}) {
  const [month, setMonth] = useState(() => startOfMonth(today))
  const [selectedDate, setSelectedDate] = useState(today)
  const { current, isSaving, error, save } = useCompletion(task, onChanged)
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()
  const setTab = useMainStore(state => state.setSidebarTabState)
  const firstMonth = startOfMonth(task.startDate)
  const latestMonth = startOfMonth(today)
  const label = new Date(month * 1000).toLocaleDateString(undefined, { month: "long", year: "numeric" })
  const target = scheduleForDate(current, selectedDate)?.timesPerDay ?? 1
  const count = completionCount(current, selectedDate)
  const editable = selectedDate <= today && (isScheduled(current, selectedDate) || count > 0)
  const progress = periodProgress(current, selectedDate)
  const pending = current.scheduleVersions?.find(version => localDay(version.from) > today)
  const changeMonth = (offset: number) => {
    const nextMonth = shiftMonth(month, offset)
    const firstDay = Math.max(nextMonth, localDay(task.startDate))
    const lastDay = Math.min(addCalendarDays(shiftMonth(nextMonth, 1), -1), today)
    const selected = new Date(selectedDate * 1000)
    const next = new Date(nextMonth * 1000)
    next.setDate(Math.min(selected.getDate(), new Date(lastDay * 1000).getDate()))
    setMonth(nextMonth)
    setSelectedDate(Math.max(firstDay, Math.min(localDay(next.getTime() / 1000), lastDay)))
  }
  return <section className="repeatHistoryDetail" aria-label={`History for ${task.name}`}>
    <button type="button" className="repeatBack" disabled={isSaving} onClick={() => setTab("repeating_tasks")}>‹ Repeating tasks</button>
    <h2 className="taskScreenHeading">{task.name}</h2>
    <p className="repeatSummary">{repeatingScheduleLabel(scheduleForDate(current, today) ?? taskSchedule(current))}</p>
    {pending && <p className="repeatPending">From {new Date(pending.from * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: {repeatingScheduleLabel(pending.schedule)}</p>}
    <div className="repeatMonthHeading">
      <h3 aria-live="polite">{label}</h3>
      <button type="button" className="repeatNavigation" aria-label="Previous month" title="Previous month"
        disabled={month <= firstMonth} onClick={() => changeMonth(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
      <button type="button" className="repeatNavigation" aria-label="Next month" title="Next month"
        disabled={month >= latestMonth} onClick={() => changeMonth(1)}><ChevronRight size={16} aria-hidden="true" /></button>
    </div>
    <div className="repeatMonthGrid" aria-label={label}>
      {weekdays.map((day, index) => <span key={`label-${index}`} className="repeatMonthWeekday" aria-hidden="true">{day.short}</span>)}
      {monthDays(month).map((date, index) => {
        if (date === null) return <span key={`empty-${index}`} />
        const state = repeatingDayState(current, date, today, new Set(current.completedDates.map(localDay)))
        const available = date >= localDay(task.startDate) && date <= today
        const dayCount = completionCount(current, date)
        const dayTarget = scheduleForDate(current, date)?.timesPerDay ?? 1
        return <button key={date} type="button"
          className={`repeatMonthDay is${state[0].toUpperCase()}${state.slice(1)}${date === today ? " isToday" : ""}`}
          aria-label={dayDescription(current, date, today)} title={dayDescription(current, date, today)}
          aria-pressed={selectedDate === date} aria-current={date === today ? "date" : undefined}
          disabled={!available} onClick={() => setSelectedDate(date)}>
          <span>{new Date(date * 1000).getDate()}</span>{dayTarget > 1 && <small>{dayCount}/{dayTarget}</small>}
        </button>
      })}
    </div>
    <HistoryLegend />
    <div className="repeatDayEditor" aria-busy={isSaving}>
      <h3>{new Date(selectedDate * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long" })}</h3>
      {editable ? <>
        {target === 1 ? <button type="button" className={`taskButton${count > 0 ? "" : " isPrimary"}`} disabled={isSaving}
          onClick={() => { void save(selectedDate, count > 0 ? 0 : 1) }}>{count > 0 ? "Undo completion" : "Mark complete"}</button>
          : <div className="repeatCountControl">
            <button className="taskButton" type="button" aria-label="Remove check-in" disabled={isSaving || count === 0}
              onClick={() => { void save(selectedDate, Math.max(0, count - 1)) }}>−</button>
            <span aria-live="polite">{count} / {target} check-ins</span>
            <button className="taskButton" type="button" aria-label="Add check-in" disabled={isSaving || count >= target || !isScheduled(current, selectedDate)}
              onClick={() => { void save(selectedDate, count + 1) }}>+</button>
          </div>}
        {progress && <p className="repeatPeriodProgress">{progress.done} / {progress.target} days this {scheduleForDate(current, selectedDate)?.frequency === "weekly" ? "week" : "month"}{progress.complete ? " · target met" : ""}</p>}
      </> : <p className="repeatSummary">{selectedDate < localDay(task.startDate) ? "Before the start date." : selectedDate > today ? "This date is in the future." : "Rest day. Nothing scheduled."}</p>}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </div>
    <div className="repeatHistoryFooter">
      <span>Started {new Date(task.startDate * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
      <button type="button" className="taskButton" disabled={selectingTaskId !== null || isSaving} onClick={() => { void selectTask(task.taskId) }}>Open task</button>
    </div>
    {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
  </section>
}
