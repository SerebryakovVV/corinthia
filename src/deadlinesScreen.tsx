import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Task, useMainStore } from "./store";
import { formatDeadline } from "./formatDeadline";

export default function DeadlinesScreen() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)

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

  const handleSelect = (task: Task) => {
    setActiveTask(task)
    setSidebarTabState("active_task")
  }

  return(
    <div id="deadlinesScreen">
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      <ul aria-label="Tasks with deadlines">
        {tasks.map(task => (
          <li key={task.id} className="deadlineItem">
            <button type="button" className="deadlineButton" title={task.name} onClick={() => handleSelect(task)}>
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
