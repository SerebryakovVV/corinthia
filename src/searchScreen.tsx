
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

import { Task, useMainStore } from "./store";

export default function SearchScreen() {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)

  useEffect(() => {
    let cancelled = false
    setResults([])
    setError(null)
    if (!query.trim()) return;

    const loadResults = async () => {
      try {
        const tasks = await invoke<Task[]>("search_tasks", { query })
        if (!cancelled) setResults(tasks)
      } catch (e) {
        if (!cancelled) setError(String(e))
      }
    }

    loadResults()
    return () => { cancelled = true }
  }, [query])

  const handleSelect = (task: Task) => {
    setActiveTask(task)
    setSidebarTabState("active_task")
  }

  return(
    <div id="searchScreen">
      <input
        type="search"
        aria-label="Search tasks"
        placeholder="Search tasks..."
        value={query}
        onChange={e => setQuery(e.target.value)}
      />
      {error && <div role="alert">{error}</div>}
      <ul>
        {results.map(task => (
          <li key={task.id}>
            <button type="button" onClick={() => handleSelect(task)}>
              {task.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
