import { invoke } from "@tauri-apps/api/core";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addCalendarDays, canNavigateWeek, completionCount, formatWeekDate,
  formatMinutes, isPeriodTimeSchedule, isScheduled, localDay, mondayOfWeek, periodProgress, RepeatingTask,
  repeatingDayState, repeatingScheduleLabel, scheduleForDate, taskSchedule, timeMinutes, weekdays
} from "./repeatingTaskDates";
import { RepeatingTimeEditor, RepeatingTimeProgress } from "./repeatingTimeProgress";
import { useRepeatingTimerStore, useTimerTask } from "./repeatingTimerStore";
import { RepeatingPeriodHistoryDetail, RepeatingPeriodTaskHistory } from "./repeatingPeriodHistory";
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
  if (scheduleForDate(task, date)?.durationMinutes) return `${dateLabel(date)}: ${label}, ${formatMinutes(timeMinutes(task, date))} logged`
  return `${dateLabel(date)}: ${label}${target > 1 || count > 0 ? `, ${count} of ${target} check-ins` : ""}`
}

function withMinutes(task: RepeatingTask, date: number, minutes: number): RepeatingTask {
  const timeEntries = (task.timeEntries ?? []).filter(entry => localDay(entry.date) !== date)
  if (minutes > 0) timeEntries.push({ date, minutes })
  const schedule = scheduleForDate(task, date)
  const completedDates = task.completedDates.filter(value => localDay(value) !== date)
  if (schedule?.durationMinutes && schedule.frequency !== "weekly" && schedule.frequency !== "monthly" && minutes >= schedule.durationMinutes) completedDates.push(date)
  return { ...task, timeEntries, completedDates }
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
  const [savedTask, setCurrent] = useState(task)
  const current = useTimerTask(savedTask)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { setCurrent(task) }, [task])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useTaskEditorActivity(isSaving)
  const saveValue = async (date: number, value: number, time: boolean) => {
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    onSavingChange?.(true)
    try {
      await invoke(time ? "set_repeating_task_minutes" : "set_repeating_task_count", {
        repeatingTaskId: current.id, date, ...(time ? { minutes: value } : { count: value })
      })
      const updated = time ? withMinutes(current, date, value) : withCount(current, date, value)
      if (time) useRepeatingTimerStore.getState().updateTask(updated)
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
  const save = (date: number, count: number) => saveValue(date, count, false)
  const saveMinutes = (date: number, minutes: number) => saveValue(date, minutes, true)
  return { current, isSaving, error, save, saveMinutes }
}

export function RepeatingTaskHistory({ task, today, onChanged, disabled = false, onSavingChange }: {
  task: RepeatingTask, today: number, onChanged?: (schedule: RepeatingTask) => void,
  disabled?: boolean, onSavingChange?: (saving: boolean) => void
}) {
  if (isPeriodTimeSchedule(scheduleForDate(task, today) ?? taskSchedule(task))) {
    return <RepeatingPeriodTaskHistory task={task} today={today} disabled={disabled} />
  }
  return <RepeatingDailyTaskHistory task={task} today={today} onChanged={onChanged} disabled={disabled} onSavingChange={onSavingChange} />
}

function RepeatingDailyTaskHistory({ task, today, onChanged, disabled = false, onSavingChange }: {
  task: RepeatingTask, today: number, onChanged?: (schedule: RepeatingTask) => void,
  disabled?: boolean, onSavingChange?: (saving: boolean) => void
}) {
  const currentWeek = mondayOfWeek(today)
  const [week, setWeek] = useState(currentWeek)
  const [selectedDate, setSelectedDate] = useState(today)
  const previousWeek = useRef(currentWeek)
  const { current, isSaving, error, save, saveMinutes } = useCompletion(task, onChanged, onSavingChange)
  useEffect(() => {
    setWeek(value => value === previousWeek.current ? currentWeek : value)
    previousWeek.current = currentWeek
  }, [currentWeek])
  useEffect(() => {
    const anchor = Math.min(Math.max(week, today), addCalendarDays(week, 6))
    if (scheduleForDate(current, anchor)?.durationMinutes && !isScheduled(current, anchor)) {
      const scheduled = Array.from({ length: 7 }, (_, index) => addCalendarDays(week, index))
        .filter(date => isScheduled(current, date) && scheduleForDate(current, date)?.durationMinutes)
      const past = scheduled.filter(date => date <= today)
      setSelectedDate(past[past.length - 1] ?? scheduled[0] ?? anchor)
    } else setSelectedDate(anchor)
  }, [week, today, current.schedule, current.scheduleVersions])
  const progress = periodProgress(current, week === currentWeek ? today : week)
  const timeGoal = !!scheduleForDate(current, selectedDate)?.durationMinutes
  const canLogTime = selectedDate <= today && (isScheduled(current, selectedDate) || timeMinutes(current, selectedDate) > 0)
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
        const time = !!scheduleForDate(current, date)?.durationMinutes
        const logged = timeMinutes(current, date)
        const next = !isScheduled(current, date) || count >= target ? 0 : count + 1
        const available = date <= today && (isScheduled(current, date) || (time ? logged : count) > 0)
        return <div key={date} className="repeatingDay">
          <span className="repeatingDayLabel" aria-hidden="true">{day.short}</span>
          <button type="button" className={`repeatingDayCircle is${state[0].toUpperCase()}${state.slice(1)}${time && date === selectedDate ? " isSelected" : ""}`}
            aria-label={`${task.name}, ${dayDescription(current, date, today)}`}
            title={`${dayDescription(current, date, today)}${available ? time ? " — edit logged time" : next === 0 ? " — undo completion" : " — add check-in" : ""}`}
            aria-pressed={time ? date === selectedDate : state === "completed"} disabled={busy || !available}
            onClick={() => { if (time) setSelectedDate(date); else void save(date, next) }}>
            {time ? state === "completed" ? <Check size={13} strokeWidth={2.5} aria-hidden="true" /> : logged > 0 ? <span className="repeatTimeDot" /> : null
              : target > 1 && count > 0 ? count : state === "completed" ? <Check size={13} strokeWidth={2.5} aria-hidden="true" /> : null}
          </button>
        </div>
      })}
    </div>
    {timeGoal && <>
      <RepeatingTimeProgress task={current} date={selectedDate} />
      {canLogTime && <RepeatingTimeEditor key={`${current.id}-${selectedDate}`} task={current} date={selectedDate} disabled={busy} onSave={saveMinutes} />}
    </>}
    {progress && <p className="repeatPeriodProgress">{progress.done} / {progress.target} days this {scheduleForDate(current, week === currentWeek ? today : week)?.frequency === "weekly" ? "week" : "month"}</p>}
    {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
  </div>
}

function RepeatingHistoryDetail({ task, today, onChanged }: {
  task: RepeatingTask, today: number, onChanged: (task: RepeatingTask) => void
}) {
  if (isPeriodTimeSchedule(scheduleForDate(task, today) ?? taskSchedule(task))) {
    return <RepeatingPeriodHistoryDetail task={task} today={today} />
  }
  return <RepeatingDailyHistoryDetail task={task} today={today} onChanged={onChanged} />
}

function RepeatingDailyHistoryDetail({ task, today, onChanged }: {
  task: RepeatingTask, today: number, onChanged: (task: RepeatingTask) => void
}) {
  const [month, setMonth] = useState(() => startOfMonth(today))
  const [selectedDate, setSelectedDate] = useState(today)
  const { current, isSaving, error, save, saveMinutes } = useCompletion(task, onChanged)
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()
  const setTab = useMainStore(state => state.setSidebarTabState)
  const firstMonth = startOfMonth(task.startDate)
  const latestMonth = startOfMonth(today)
  const label = new Date(month * 1000).toLocaleDateString(undefined, { month: "long", year: "numeric" })
  const target = scheduleForDate(current, selectedDate)?.timesPerDay ?? 1
  const count = completionCount(current, selectedDate)
  const timeGoal = !!scheduleForDate(current, selectedDate)?.durationMinutes
  const editable = selectedDate <= today && (isScheduled(current, selectedDate) || (timeGoal ? timeMinutes(current, selectedDate) : count) > 0)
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
        disabled={isSaving || month <= firstMonth} onClick={() => changeMonth(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
      <button type="button" className="repeatNavigation" aria-label="Next month" title="Next month"
        disabled={isSaving || month >= latestMonth} onClick={() => changeMonth(1)}><ChevronRight size={16} aria-hidden="true" /></button>
    </div>
    <div className="repeatMonthGrid" aria-label={label}>
      {weekdays.map((day, index) => <span key={`label-${index}`} className="repeatMonthWeekday" aria-hidden="true">{day.short}</span>)}
      {monthDays(month).map((date, index) => {
        if (date === null) return <span key={`empty-${index}`} />
        const state = repeatingDayState(current, date, today, new Set(current.completedDates.map(localDay)))
        const available = date >= localDay(task.startDate) && date <= today
        const dayCount = completionCount(current, date)
        const dayTarget = scheduleForDate(current, date)?.timesPerDay ?? 1
        const time = !!scheduleForDate(current, date)?.durationMinutes
        const logged = timeMinutes(current, date)
        return <button key={date} type="button"
          className={`repeatMonthDay is${state[0].toUpperCase()}${state.slice(1)}${date === today ? " isToday" : ""}`}
          aria-label={dayDescription(current, date, today)} title={dayDescription(current, date, today)}
          aria-pressed={selectedDate === date} aria-current={date === today ? "date" : undefined}
          disabled={isSaving || !available} onClick={() => setSelectedDate(date)}>
          <span>{new Date(date * 1000).getDate()}</span>{time ? logged > 0 && <small>{formatMinutes(logged)}</small> : dayTarget > 1 && <small>{dayCount}/{dayTarget}</small>}
        </button>
      })}
    </div>
    <HistoryLegend />
    <div className="repeatDayEditor" aria-busy={isSaving}>
      <h3>{new Date(selectedDate * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long" })}</h3>
      {editable ? <>
        {timeGoal ? <>
          <RepeatingTimeProgress task={current} date={selectedDate} />
          <RepeatingTimeEditor key={`${current.id}-${selectedDate}`} task={current} date={selectedDate} disabled={isSaving} onSave={saveMinutes} />
        </> : target === 1 ? <button type="button" className={`taskButton${count > 0 ? "" : " isPrimary"}`} disabled={isSaving}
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
