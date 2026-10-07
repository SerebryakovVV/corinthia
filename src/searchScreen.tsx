
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";

import { Task, useMainStore } from "./store";

export default function SearchScreen() {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)

  useEffect(() => {
    let cancelled = false
    setResults([])
    setError(null)
    setIsSearching(Boolean(query.trim()))
    if (!query.trim()) return;

    const loadResults = async () => {
      try {
        const tasks = await invoke<Task[]>("search_tasks", { query })
        if (!cancelled) setResults(tasks)
      } catch (e) {
        if (!cancelled) setError(String(e))
      } finally {
        if (!cancelled) setIsSearching(false)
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
      <div className="searchField">
        <Search size={16} strokeWidth={1.5} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search tasks"
          placeholder="Search tasks..."
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      {!error && (
        <div className="sidebarMessage" role="status">
          {!query.trim() ? "Search by task name."
            : isSearching ? "Searching..."
            : results.length === 0 ? "No tasks found." : null}
        </div>
      )}
      <ul className="searchResults" aria-label="Matching tasks">
        {results.map(task => (
          <li key={task.id}>
            <button type="button" className="searchResult" title={task.name} onClick={() => handleSelect(task)}>
              {task.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
