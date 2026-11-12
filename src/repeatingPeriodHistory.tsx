import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import {
  isPeriodTimeSchedule, localDay, RepeatingTask, repeatingScheduleLabel, scheduleForDate,
  taskSchedule, timePeriodHistory, timePeriodLabel
} from "./repeatingTaskDates";
import { RepeatingTimeProgress } from "./repeatingTimeProgress";
import { RepeatingTimerControl } from "./repeatingTimer";
import { useTimerTask } from "./repeatingTimerStore";
import { useMainStore } from "./store";
import { useTaskSelection } from "./useTaskSelection";

function useTimePeriods(task: RepeatingTask, today: number) {
  return useMemo(() => timePeriodHistory(task, today), [task.startDate, task.schedule, task.scheduleVersions, today])
}

export function RepeatingPeriodTaskHistory({ task, today, disabled = false }: {
  task: RepeatingTask, today: number, disabled?: boolean
}) {
  const current = useTimerTask(task)
  const periods = useTimePeriods(task, today)
  const [selectedDate, setSelectedDate] = useState<number | null>(null)
  const selectedIndex = selectedDate === null ? periods.length - 1
    : periods.findIndex(period => selectedDate >= period.start && selectedDate <= period.end)
  const index = selectedIndex < 0 ? periods.length - 1 : selectedIndex
  const period = periods[index]
  if (!period) return <p className="repeatSummary">{localDay(task.startDate) > today
    ? `Starts ${new Date(task.startDate * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}`
    : "No time goals scheduled for this period."}</p>
  const isCurrent = today >= period.start && today <= period.end
  return <div className="repeatingPeriodHistory" aria-label={`Period progress for ${task.name}`}>
    <div className="repeatWeekHeading">
      <button type="button" className="repeatNavigation" aria-label={`Previous period for ${task.name}`} title="Previous period"
        disabled={disabled || index <= 0} onClick={() => setSelectedDate(periods[index - 1].date)}>
        <ChevronLeft size={14} aria-hidden="true" />
      </button>
      <span aria-live="polite">{timePeriodLabel(period.start, period.end, period.frequency)}</span>
      <button type="button" className="repeatNavigation" aria-label={`Next period for ${task.name}`} title="Next period"
        disabled={disabled || index >= periods.length - 1} onClick={() => setSelectedDate(index + 1 === periods.length - 1 ? null : periods[index + 1].date)}>
        <ChevronRight size={14} aria-hidden="true" />
      </button>
    </div>
    <RepeatingTimeProgress task={current} date={period.date} />
    {isCurrent && <RepeatingTimerControl task={current} disabled={disabled} hideReadout />}
  </div>
}

export function RepeatingPeriodHistoryDetail({ task, today }: { task: RepeatingTask, today: number }) {
  const current = useTimerTask(task)
  const periods = useTimePeriods(task, today)
  const [visible, setVisible] = useState(12)
  const setTab = useMainStore(state => state.setSidebarTabState)
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()
  const pending = task.scheduleVersions?.find(version => localDay(version.from) > today)
  const history = [...periods].reverse()
  return <section className="repeatHistoryDetail" aria-label={`History for ${task.name}`}>
    <button type="button" className="repeatBack" onClick={() => setTab("repeating_tasks")}>‹ Repeating tasks</button>
    <h2 className="taskScreenHeading">{task.name}</h2>
    <p className="repeatSummary">{repeatingScheduleLabel(scheduleForDate(task, today) ?? taskSchedule(task))}</p>
    {pending && <p className="repeatPending">From {new Date(pending.from * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: {repeatingScheduleLabel(pending.schedule)}</p>}
    <ol className="repeatPeriodList" aria-label="Time goal periods">
      {history.slice(0, visible).map(period => {
        const isCurrent = today >= period.start && today <= period.end && isPeriodTimeSchedule(scheduleForDate(task, today))
        return <li key={`${period.start}-${period.end}`} className={`repeatPeriodCard${isCurrent ? " isCurrent" : ""}`}>
          <div className="repeatPeriodTitle">
            <h3>{timePeriodLabel(period.start, period.end, period.frequency)}</h3>
            {isCurrent && <span>Current</span>}
          </div>
          <RepeatingTimeProgress task={current} date={period.date} />
          {isCurrent && <RepeatingTimerControl task={current} disabled={false} hideReadout />}
        </li>
      })}
    </ol>
    {history.length === 0 && <p className="repeatSummary">No periods to show yet.</p>}
    {history.length > visible && <button className="taskButton repeatEarlierPeriods" type="button" onClick={() => setVisible(value => value + 12)}>Show earlier periods</button>}
    <div className="repeatHistoryFooter">
      <span>Started {new Date(task.startDate * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
      <button type="button" className="taskButton" disabled={selectingTaskId !== null} onClick={() => { void selectTask(task.taskId) }}>Open task</button>
    </div>
    {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
  </section>
}
