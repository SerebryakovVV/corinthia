import { invoke } from "@tauri-apps/api/core";
import { Network, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Book, DbPath, Task, useMainStore } from "./store";
import { RepeatingTask } from "./repeatingTaskDates";
import AddRepeatingTask from "./addRepeatingTask";
import EditableTaskText from "./editableTaskText";
import { AddBook, TaskDeadline } from "./taskAttachmentForms";
import { TaskBookCard, TaskScheduleCard } from "./taskAttachmentCards";
import { useTaskEditorActivity } from "./taskEditorActivity";
import TaskGroupMembership from "./taskGroupMembership";

export default function ActiveTaskScreen() {
  const activeTask = useMainStore(state => state.activeTask)
  return activeTask
    ? <TaskDetails key={activeTask.id} task={activeTask} />
    : <div className="sidebarMessage">Select a task to view its details.</div>
}

export function TaskDetails({ task, embedded = false, onDeleted }: {
  task: Task, embedded?: boolean, onDeleted?: () => void
}) {
  const [books, setBooks] = useState<Book[]>([])
  const [schedules, setSchedules] = useState<RepeatingTask[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const deleting = useRef(false)
  useTaskEditorActivity(isDeleting)

  useEffect(() => {
    let cancelled = false
    void Promise.allSettled([
      invoke<Book[]>("get_books_by_task_id", { taskId: task.id }),
      invoke<RepeatingTask[]>("get_repeating_tasks")
    ]).then(([bookResult, scheduleResult]) => {
      if (cancelled) return
      const errors: string[] = []
      if (bookResult.status === "fulfilled") setBooks(bookResult.value)
      else errors.push(String(bookResult.reason))
      if (scheduleResult.status === "fulfilled") setSchedules(scheduleResult.value.filter(schedule => schedule.taskId === task.id))
      else errors.push(String(scheduleResult.reason))
      setAttachmentError(errors.length ? errors.join(" · ") : null)
      setIsLoading(false)
    })
    return () => { cancelled = true }
  }, [task.id])

  const handleDelete = async () => {
    if (deleting.current) return
    deleting.current = true
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await invoke("delete_task", { taskId: task.id, parentId: task.parentId, position: task.position })
      const state = useMainStore.getState()
      const index = state.activePath.indexOf(task.id)
      if (index >= 0) {
        useMainStore.setState({ activeTask: null, activePath: state.activePath.slice(0, index), tasksChangeBeenHandled: false })
      } else {
        if (state.activeTask?.id === task.id) state.setActiveTask(null)
        state.setTasksChangeBeenHandled(false)
      }
      onDeleted?.()
      // Removing a task also removes any saved routes ending in its subtree.
      const paths = await invoke<DbPath[]>("get_paths")
      useMainStore.getState().setSavedPaths(paths)
    } catch (e) {
      setDeleteError(String(e))
    } finally {
      deleting.current = false
      setIsDeleting(false)
    }
  }

  return (
    <div className="activeTaskDetails">
      {!embedded && <button className="taskButton attachmentAddButton" type="button"
        onClick={() => { void useMainStore.getState().openMindmap(task.id) }}>
        <Network size={15} aria-hidden="true" /><span>Open mindmap</span>
      </button>}
      <fieldset className="taskFields taskDetailsCard">
        <legend>Task</legend>
        <EditableTaskText taskId={task.id} field="name" value={task.name} />
        <div className="taskDescriptionLabel">Description</div>
        <EditableTaskText taskId={task.id} field="description" value={task.description ?? ""} />
        <TaskCompletionCheckbox taskId={task.id} isDone={task.isDone} />
        <div className="taskCreatedDate">Created {new Date(task.createdAt * 1000).toLocaleDateString(undefined, {
          day: "numeric", month: "short", year: "numeric"
        })}</div>
      </fieldset>
      <TaskGroupMembership taskId={task.id} />
      <h3 className="taskSectionHeading">Attachments</h3>
      <TaskDeadline task={task} />
      {isLoading && <div className="sidebarMessage" role="status">Loading attachments…</div>}
      {attachmentError && <div className="sidebarMessage isError" role="alert">{attachmentError}</div>}
      {books.map(book => <TaskBookCard key={book.id} book={book}
        onChanged={updated => setBooks(current => current.map(value => value.id === updated.id ? updated : value))}
        onRemoved={() => setBooks(current => current.filter(value => value.id !== book.id))} />)}
      <AddBook taskId={task.id} taskName={task.name} disabled={isLoading}
        onAdded={book => setBooks(current => [...current, book])} />
      {schedules.map(schedule => <TaskScheduleCard key={schedule.id} schedule={schedule}
        embedded={embedded}
        onChanged={updated => setSchedules(current => current.map(value => value.id === updated.id ? updated : value))}
        onRemoved={() => setSchedules(current => current.filter(value => value.id !== schedule.id))} />)}
      {schedules.length === 0 && <AddRepeatingTask taskId={task.id} taskName={task.name} disabled={isLoading || !!attachmentError}
        onAdded={embedded ? schedule => setSchedules(current => [...current, schedule]) : undefined} />}
      <div className="taskDeleteAction">
        <button className="taskButton isDanger" type="button" disabled={isDeleting} onClick={() => { void handleDelete() }}>
          <Trash2 size={14} aria-hidden="true" />{isDeleting ? "Deleting…" : "Delete task"}
        </button>
        {deleteError && <div className="sidebarMessage isError" role="alert">{deleteError}</div>}
      </div>
    </div>
  )
}

export function TaskCompletionCheckbox({ taskId, isDone }: { taskId: number, isDone: boolean }) {
  const updateTask = useMainStore(state => state.updateTask)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  useTaskEditorActivity(isSaving)

  const handleChange = async (nextIsDone: boolean) => {
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("set_is_done_value", { taskId, isDone: nextIsDone })
      updateTask(taskId, { isDone: nextIsDone })
    } catch (e) {
      setError(String(e))
    } finally {
      saving.current = false
      setIsSaving(false)
    }
  }

  return (
    <div>
      <label className="taskCompletion" aria-busy={isSaving}>
        <input type="checkbox" checked={isDone} disabled={isSaving}
          onChange={e => { void handleChange(e.target.checked) }} />
        Completed
      </label>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </div>
  )
}
