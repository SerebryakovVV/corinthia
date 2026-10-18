import { invoke } from "@tauri-apps/api/core";
import { BookOpenText, CalendarClock, Plus, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import BookFields, { bookPayload, newBookDraft } from "./bookFields";
import DeadlineFields, { deadlineInputValue, deadlinePayload } from "./deadlineFields";
import { formatDeadline } from "./formatDeadline";
import { Book, Task, useMainStore } from "./store";
import { useTaskEditorActivity } from "./taskEditorActivity";

function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  return mounted
}

export function TaskDeadline({ task }: { task: Task }) {
  const [isEditing, setIsEditing] = useState(false)
  const [value, setValue] = useState("")
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useMounted()
  const updateTask = useMainStore(state => state.updateTask)
  useTaskEditorActivity(isSaving)

  const edit = () => {
    setValue(task.deadline === null ? "" : deadlineInputValue(task.deadline))
    setError(null)
    setIsEditing(true)
  }

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      const deadline = deadlinePayload(value)
      await invoke("set_task_deadline", { taskId: task.id, deadline })
      updateTask(task.id, { deadline })
      if (mounted.current) setIsEditing(false)
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  const remove = async () => {
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("remove_task_deadline", { taskId: task.id })
      updateTask(task.id, { deadline: null })
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  if (isEditing) return (
    <form className="attachmentForm" onSubmit={save}>
      <DeadlineFields value={value} onChange={setValue} disabled={isSaving} />
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      <div className="taskFormActions">
        <button className="taskButton isPrimary" type="submit" disabled={isSaving}>Save deadline</button>
        <button className="taskButton" type="button" disabled={isSaving} onClick={() => setIsEditing(false)}>Cancel</button>
      </div>
    </form>
  )
  return task.deadline === null ? (
    <button className="taskButton attachmentAddButton" type="button" onClick={edit}>
      <CalendarClock size={15} aria-hidden="true" /><span>Add deadline</span><Plus size={14} aria-hidden="true" />
    </button>
  ) : (
    <fieldset className="taskFields attachmentCard">
      <legend>Deadline</legend>
      <div className="attachmentHeader" aria-busy={isSaving}>
        <button className="taskAttachmentLink" type="button" aria-label="Edit deadline" disabled={isSaving} onClick={edit}>
          <CalendarClock size={15} aria-hidden="true" />{formatDeadline(task.deadline)}
        </button>
        <button className="attachmentIconButton isDanger" type="button" aria-label="Remove deadline" title="Remove deadline"
          disabled={isSaving} onClick={() => { void remove() }}><Trash2 size={15} aria-hidden="true" /></button>
      </div>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </fieldset>
  )
}

export function AddBook({ taskId, taskName, disabled, onAdded }: {
  taskId: number, taskName: string, disabled: boolean, onAdded: (book: Book) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState(() => newBookDraft(taskName))
  const [isSaving, setIsSaving] = useState(false)
  const [isPicking, setIsPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useMounted()
  useTaskEditorActivity(isSaving || isPicking)

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving.current || isPicking) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      const result = await invoke<Book>("add_book", { taskId, book: bookPayload(draft) })
      if (mounted.current) {
        onAdded(result)
        setIsOpen(false)
      }
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  return isOpen ? (
    <form className="attachmentForm" onSubmit={save}>
      <BookFields draft={draft} onChange={setDraft} disabled={isSaving} onPickingChange={setIsPicking} />
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      <div className="taskFormActions">
        <button className="taskButton isPrimary" type="submit" disabled={isSaving || isPicking}>Add book</button>
        <button className="taskButton" type="button" disabled={isSaving || isPicking} onClick={() => setIsOpen(false)}>Cancel</button>
      </div>
    </form>
  ) : (
    <button className="taskButton attachmentAddButton" type="button" disabled={disabled} onClick={() => {
      setDraft(newBookDraft(taskName))
      setError(null)
      setIsOpen(true)
    }}>
      <BookOpenText size={15} aria-hidden="true" /><span>Add book</span><Plus size={14} aria-hidden="true" />
    </button>
  )
}
