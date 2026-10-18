import { invoke } from "@tauri-apps/api/core";
import { BookOpenText, CalendarSync } from "lucide-react";
import { FormEvent, useId, useRef, useState } from "react";
import { Task, useMainStore } from "./store";
import BookFields, { bookPayload, newBookDraft } from "./bookFields";
import DeadlineFields, { deadlinePayload } from "./deadlineFields";
import RepeatingTaskFields, { newRepeatingTaskDraft, repeatingTaskPayload } from "./repeatingTaskFields";
import { useTaskEditorActivity } from "./taskEditorActivity";

export default function AddTaskScreen({ parent, onAdded, onCancel, autoFocus = true }: {
  parent?: Task, onAdded?: () => void, onCancel?: () => void, autoFocus?: boolean
} = {}) {
  const id = useId()
  const [formName, setFormName] = useState("")
  const [formDescription, setFormDescription] = useState("")
  const [formDeadline, setFormDeadline] = useState("")
  const [isBook, setIsBook] = useState(false)
  const [isRepeating, setIsRepeating] = useState(false)
  const [bookDraft, setBookDraft] = useState(newBookDraft)
  const [repeatingDraft, setRepeatingDraft] = useState(newRepeatingTaskDraft)
  const [isPickingBook, setIsPickingBook] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const newTaskParentId = useMainStore(state => state.newTaskParentId)
  const newTaskParentName = useMainStore(state => state.newTaskParentName)
  const setTasksChangeBeenHandled = useMainStore(state => state.setTasksChangeBeenHandled)

  const handleClose = () => {
    if (onCancel) { onCancel(); return }
    useMainStore.setState({ isAdding: false, sidebarTabState: "active_task" })
  }

  const handleAdd = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saving.current || isPickingBook) return
    saving.current = true
    setIsSubmitting(true)
    setError(null)
    try {
      if (!formName.trim()) throw new Error("Enter a task name.")
      await invoke("add_task", {
        name: formName.trim(), description: formDescription, parentId: parent?.id ?? newTaskParentId,
        deadline: formDeadline ? deadlinePayload(formDeadline) : null,
        book: isBook ? bookPayload(bookDraft) : null,
        repeating: isRepeating ? repeatingTaskPayload(repeatingDraft) : null
      })
      setTasksChangeBeenHandled(false)
      if (onAdded) onAdded()
      else handleClose()
    } catch (e) {
      setError(String(e))
    } finally {
      saving.current = false
      setIsSubmitting(false)
    }
  }

  const busy = isSubmitting || isPickingBook
  useTaskEditorActivity(busy)
  return (
    <form className="taskForm" onSubmit={handleAdd}>
      <h2 className="taskScreenHeading">Add task</h2>
      <p className="taskScreenContext">In <span>{parent?.name ?? newTaskParentName}</span></p>
      <fieldset className="taskFields" disabled={busy}>
        <legend>Task details</legend>
        <label htmlFor={id + "-name"}>Name</label>
        <input id={id + "-name"} type="text" placeholder="Task name" required autoFocus={autoFocus}
          value={formName} onChange={e => setFormName(e.target.value)} />
        <label htmlFor={id + "-description"}>Description <span className="optionalField">· optional</span></label>
        <textarea id={id + "-description"} placeholder="Add a description…" rows={3}
          value={formDescription} onChange={e => setFormDescription(e.target.value)} />
      </fieldset>
      <DeadlineFields value={formDeadline} onChange={setFormDeadline} disabled={busy} optional />
      <label className="attachmentToggle">
        <input type="checkbox" checked={isBook} disabled={busy} onChange={e => {
          setIsBook(e.target.checked)
          if (e.target.checked && !bookDraft.name) setBookDraft({ ...bookDraft, name: formName })
        }} />
        <BookOpenText size={15} aria-hidden="true" />Attach a book
      </label>
      {isBook && <BookFields draft={bookDraft} onChange={setBookDraft} disabled={isSubmitting}
        onPickingChange={setIsPickingBook} />}
      <label className="attachmentToggle">
        <input type="checkbox" checked={isRepeating} disabled={busy} onChange={e => {
          setIsRepeating(e.target.checked)
          if (e.target.checked && !repeatingDraft.name) setRepeatingDraft({ ...repeatingDraft, name: formName })
        }} />
        <CalendarSync size={15} aria-hidden="true" />Repeating task
      </label>
      {isRepeating && <RepeatingTaskFields draft={repeatingDraft} onChange={setRepeatingDraft} disabled={busy} />}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      <div className="taskFormActions">
        <button className="taskButton isPrimary" type="submit" disabled={busy}>{isSubmitting ? "Adding…" : "Add task"}</button>
        <button className="taskButton" type="button" disabled={busy} onClick={handleClose}>Cancel</button>
      </div>
    </form>
  )
}
