import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useMainStore } from "./store";
import { deadlineGroup, groupDeadlineTasks, monthDays, shiftMonth, startOfMonth } from "./deadlineDates";
import { dateInputValue, localDay } from "./repeatingTaskDates";
import { formatDeadline } from "./formatDeadline";
import { useDeadlineTasks, useLocalToday } from "./useDeadlineTasks";
import { useTaskSelection } from "./useTaskSelection";
import "./deadlines.css";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

export default function DeadlineCalendar() {
  const today = useLocalToday()
  const [month, setMonth] = useState(() => startOfMonth(today))
  const { tasks, error, isLoading, reload } = useDeadlineTasks()
  const { selectTask, selectingTaskId, selectionError, cancelSelection } = useTaskSelection()
  const closeCalendar = useMainStore(state => state.closeCalendar)
  const days = monthDays(month)
  const monthLabel = new Date(month * 1000).toLocaleDateString(undefined, { month: "long", year: "numeric" })
  const byDay = useMemo(() => {
    const grouped = groupDeadlineTasks(tasks, today)
    const result = new Map<number, typeof tasks>()
    for (const task of [...grouped.overdue, ...grouped.today, ...grouped.upcoming, ...grouped.rest]) {
      const day = localDay(task.deadline!)
      const entries = result.get(day) ?? []
      entries.push(task)
      result.set(day, entries)
    }
    return result
  }, [tasks, today])
  const changeMonth = (next: number) => {
    cancelSelection()
    setMonth(next)
  }

  return <main className="deadlineCalendar" aria-label="Deadline calendar" onKeyDown={event => {
    if (event.key === "Escape") { cancelSelection(); closeCalendar() }
  }}>
    <header className="calendarToolbar">
      <button type="button" className="taskButton" autoFocus onClick={() => { cancelSelection(); closeCalendar() }}>
        <ArrowLeft size={15} aria-hidden="true" />Back to tasks
      </button>
      <div className="calendarHeading">
        <CalendarDays size={17} aria-hidden="true" /><h1>Deadline calendar</h1>
      </div>
      <div className="calendarControls" aria-label="Calendar controls">
        <button type="button" className="taskButton" onClick={() => changeMonth(startOfMonth(today))}>Today</button>
        <button type="button" className="taskButton calendarArrow" aria-label="Previous month"
          onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft size={17} aria-hidden="true" /></button>
        <input type="month" className="calendarMonthInput" aria-label="Choose month"
          value={dateInputValue(month).slice(0, 7)} onChange={event => {
            if (!event.target.value) return
            const selected = new Date(`${event.target.value}-01T00:00:00`)
            if (Number.isFinite(selected.getTime())) changeMonth(selected.getTime() / 1000)
          }} />
        <button type="button" className="taskButton calendarArrow" aria-label="Next month"
          onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight size={17} aria-hidden="true" /></button>
      </div>
    </header>
    <div className="visuallyHidden" aria-live="polite">{monthLabel}</div>
    {(isLoading || error || selectionError) && <div className="calendarNotices">
      {isLoading && <div className="sidebarMessage" role="status">Loading deadlines…</div>}
      {error && <div className="sidebarMessage isError" role="alert">{error}
        <button type="button" className="taskButton" onClick={reload}>Retry</button>
      </div>}
      {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
    </div>}
    <div className="calendarWeekdays" aria-hidden="true">{weekdays.map(day => <span key={day}>{day}</span>)}</div>
    <div className="calendarBody">
      <div className="calendarGrid" aria-label={monthLabel} style={{ gridTemplateRows: `repeat(${days.length / 7}, minmax(104px, 1fr))` }}>
        {days.map((day, index) => {
          if (day === null) return <div key={`empty-${index}`} className="calendarDay isOutsideMonth" aria-hidden="true" />
          const entries = byDay.get(day) ?? []
          const date = new Date(day * 1000)
          const dateLabel = date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
          return <section key={day} className={`calendarDay${day === today ? " isToday" : ""}`} aria-label={dateLabel}>
            <div className="calendarDayHeading">
              <time dateTime={dateInputValue(day)} aria-current={day === today ? "date" : undefined}>{date.getDate()}</time>
              {entries.length > 0 && <span className="calendarDayCount" aria-label={`${entries.length} tasks`}>{entries.length}</span>}
            </div>
            <ul className="calendarTasks" aria-label={`Tasks for ${dateLabel}`}>
              {entries.map(task => <li key={task.id}>
                <button type="button" className={`calendarTask ${deadlineGroup(task.deadline!, today)}${task.isDone ? " isDone" : ""}`}
                  title={`${task.name} · ${formatDeadline(task.deadline!)}`} aria-label={`Open task ${task.name}`}
                  disabled={selectingTaskId === task.id} aria-busy={selectingTaskId === task.id}
                  onClick={async () => { if (await selectTask(task.id)) closeCalendar() }}>
                  <span className="calendarTaskDot" aria-hidden="true" /><span className="calendarTaskName">{task.name}</span>
                </button>
              </li>)}
            </ul>
          </section>
        })}
      </div>
    </div>
  </main>
}
