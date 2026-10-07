import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Task } from "./store";
import { formatDeadline } from "./formatDeadline";
import { useTaskSelection } from "./useTaskSelection";

export default function DeadlinesScreen() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()

  useEffect(() => {
    let cancelled = false
    const loadTasks = async () => {
      try {
        const results = await invoke<Task[]>("get_tasks_with_deadlines")
        if (!cancelled) setTasks(results)
      } catch (e) {
        if (!cancelled) setError(String(e))
      }
    }

    loadTasks()
    return () => { cancelled = true }
  }, [])

  return(
    <div id="deadlinesScreen">
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
      <ul aria-label="Tasks with deadlines">
        {tasks.map(task => (
          <li key={task.id} className="deadlineItem">
            <button type="button" className="deadlineButton" title={task.name}
              disabled={selectingTaskId === task.id} aria-busy={selectingTaskId === task.id}
              onClick={() => { void selectTask(task.id) }}>
              <span className="deadlineName">{task.name}</span>
              {task.deadline !== null && (
                <span className="deadlineDate">{formatDeadline(task.deadline)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
