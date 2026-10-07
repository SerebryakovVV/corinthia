import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { formatDeadline } from "./formatDeadline"
import { Book, useMainStore } from "./store"
import AddRepeatingTask from "./addRepeatingTask";

export default function ActiveTaskScreen() {
  const activeTask = useMainStore(state => state.activeTask)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const activePath = useMainStore(state => state.activePath)
  const setActivePath = useMainStore(state => state.setActivePath)
  const [books, setBooks] = useState<Book[]>([])
  const [bookError, setBookError] = useState<string | null>(null)
  const activeTaskId = activeTask?.id

  useEffect(() => {
    let cancelled = false
    setBooks([])
    setBookError(null)
    if (activeTaskId === undefined) return;

    const loadBooks = async () => {
      try {
        const results = await invoke<Book[]>("get_books_by_task_id", { taskId: activeTaskId })
        if (!cancelled) setBooks(results)
      } catch (e) {
        if (!cancelled) setBookError(String(e))
      }
    }

    loadBooks()
    return () => { cancelled = true }
  }, [activeTaskId])

  // task_id: i64,
  //   parent_id: i64,
  //   position: i64

  const handleDelete = async () => {
    try {
      invoke(
        "delete_task", {
          taskId: activeTask?.id,
          parentId: activeTask?.parentId,
          position: activeTask?.position})
      setActiveTask(null);
      setActivePath(activePath.slice(0, -1))
    } catch (e) {
      console.log(e);
    }
  }

  return(
    <div>
      { activeTask
      ? <div>
          <div>Name: {activeTask.name}</div>
          <div>Description: {activeTask.description}</div>
          <div>Deadline: {activeTask.deadline === null
            ? "None"
            : formatDeadline(activeTask.deadline)}</div>
          <TaskCompletionCheckbox key={activeTask.id} taskId={activeTask.id} isDone={activeTask.isDone} />
          <div>createdAt: {activeTask.createdAt}</div>
          <div>id: {activeTask.id}</div>
          <div>parentId: {activeTask.parentId}</div>
          <div>position: {activeTask.position}</div>

          <AddRepeatingTask key={activeTask.id} taskId={activeTask.id} taskName={activeTask.name} />

          {bookError && <div role="alert">{bookError}</div>}
          {books.filter(book => book.taskId === activeTask.id).map(book => (
            <div key={book.id} className="bookEntry">
              <div>Book: {book.name}</div>
              <div className="bookPath">File: {book.path}</div>
              <div>Pages read: {book.currentPages} / {book.totalPages}</div>
              <progress
                aria-label={`Reading progress for ${book.name}`}
                value={book.currentPages}
                max={book.totalPages} />
            </div>
          ))}
          
          <button onClick={handleDelete}>delete</button>
        </div>
      : <div>No task selected</div>
      }
    </div>
  )
}

function TaskCompletionCheckbox({taskId, isDone}: {taskId: number, isDone: boolean}) {
  const updateTask = useMainStore(state => state.updateTask)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleChange = async (nextIsDone: boolean) => {
    if (isSaving) return;
    setIsSaving(true)
    setError(null)
    try {
      await invoke("set_is_done_value", { taskId, isDone: nextIsDone })
      updateTask(taskId, { isDone: nextIsDone })
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div>
      <label className="taskCompletion" aria-busy={isSaving}>
        <input
          type="checkbox"
          checked={isDone}
          disabled={isSaving}
          onChange={e => { void handleChange(e.target.checked) }} />
        Completed
      </label>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </div>
  )
}
