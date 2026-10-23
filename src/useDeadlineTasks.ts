import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { Task } from "./store";
import { localDay } from "./repeatingTaskDates";

export function useLocalToday() {
  const [today, setToday] = useState(() => localDay(Date.now() / 1000))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const now = new Date()
      setToday(localDay(now.getTime() / 1000))
      const tomorrow = new Date(now)
      tomorrow.setHours(24, 0, 0, 50)
      timer = setTimeout(refresh, tomorrow.getTime() - now.getTime())
    }
    refresh()
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])

  return today
}

export function useDeadlineTasks() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setError(null)
    invoke<Task[]>("get_tasks_with_deadlines").then(results => {
      if (!cancelled) setTasks(results)
    }).catch(error => {
      if (!cancelled) setError(String(error))
    }).finally(() => {
      if (!cancelled) setIsLoading(false)
    })
    return () => { cancelled = true }
  }, [version])

  return { tasks, error, isLoading, reload: () => setVersion(value => value + 1) }
}
