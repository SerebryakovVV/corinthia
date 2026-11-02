import { CalendarDays } from "lucide-react";
import { useMainStore } from "./store";
import { formatDeadline } from "./formatDeadline";
import { groupDeadlineTasks, type DeadlineGroup } from "./deadlineDates";
import { useTaskSelection } from "./useTaskSelection";
import { useDeadlineTasks, useLocalToday } from "./useDeadlineTasks";
import { localDay } from "./repeatingTaskDates";
import "./deadlines.css";

const groups: { id: DeadlineGroup, label: string }[] = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Next 7 days" },
  { id: "rest", label: "The rest" }
]

export default function DeadlinesScreen() {
  const { tasks, error, isLoading, reload } = useDeadlineTasks()
  const today = useLocalToday()
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()
  const openCalendar = useMainStore(state => state.openCalendar)
  const grouped = groupDeadlineTasks(tasks, today)

  return <div id="deadlinesScreen">
    <button type="button" className="taskButton deadlineCalendarButton" onClick={openCalendar}>
      <CalendarDays size={16} aria-hidden="true" /><span>Open calendar</span>
    </button>
    {error && <div className="sidebarMessage isError" role="alert">{error}
      <button type="button" className="taskButton" onClick={reload}>Retry</button>
    </div>}
    {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
    {isLoading && <div className="sidebarMessage" role="status">Loading deadlines…</div>}
    {!isLoading && !error && groups.map(group => <section key={group.id}
      className={`deadlineGroup ${group.id}`} aria-labelledby={`deadline-group-${group.id}`}>
      <h2 id={`deadline-group-${group.id}`} className="deadlineGroupHeading">
        <span className="deadlineGroupDot" aria-hidden="true" />{group.label}
        <span className="deadlineGroupCount">{grouped[group.id].length}</span>
      </h2>
      {grouped[group.id].length === 0 ? <p className="deadlineEmpty">No tasks</p> :
        <ul aria-label={`${group.label} tasks`}>
          {grouped[group.id].map(task => <li key={task.id} className="deadlineItem">
            <button type="button" className={`deadlineButton${task.isDone ? " isDone" : ""}`} title={task.name}
              disabled={selectingTaskId === task.id} aria-busy={selectingTaskId === task.id}
              onClick={() => { void selectTask(task.id) }}>
              <span className="deadlineName">{task.name}</span>
              <span className="deadlineDate">
                {task.deadline !== null && localDay(task.deadline) < today && <span className="deadlineOverdue">Overdue · </span>}
                {formatDeadline(task.deadline!)}
              </span>
            </button>
          </li>)}
        </ul>}
    </section>)}
  </div>
}
