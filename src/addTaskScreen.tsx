
    // name: String,
    // description: Option<String>,
    // parent_id: Option<i64>,
    // deadline: Option<i64>

import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { FormEvent, useState } from "react"
import { useMainStore } from "./store";
import RepeatingTaskFields, { newRepeatingTaskDraft, repeatingTaskPayload } from "./repeatingTaskFields";

export default function AddTaskScreen() {

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDeadline, setFormDeadline] = useState("");
  const [isBook, setIsBook] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const [repeatingDraft, setRepeatingDraft] = useState(newRepeatingTaskDraft);
  const [formBookName, setFormBookName] = useState("");
  const [formBookTotalPages, setFormBookTotalPages] = useState("");
  const [formBookPath, setFormBookPath] = useState("");
  const [isPickingBook, setIsPickingBook] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const newTaskParentId = useMainStore(state => state.newTaskParentId)
  const newTaskParentName = useMainStore(state => state.newTaskParentName)
  const setIsAdding = useMainStore(state => state.setIsAdding)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  const setTasksChangeBeenHandled = useMainStore(state => state.setTasksChangeBeenHandled)

  const handleClose = () => {
    setIsAdding(false)
    setSidebarTabState("active_task")
  }

  const handleAdd = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting || isPickingBook) return;
    if (isBook && !formBookPath) {
      setError("Choose a book file")
      return;
    }
    setIsSubmitting(true)
    setError(null)
    try {
      // datetime-local uses local time; SQLite stores Unix seconds.
      const deadline = formDeadline
        ? Math.floor(new Date(formDeadline).getTime() / 1000)
        : null
      await invoke("add_task", {
        name: formName, 
        description: formDescription, 
        parentId: newTaskParentId,
        deadline,
        book: isBook ? {
          name: formBookName.trim(),
          path: formBookPath,
          totalPages: Number(formBookTotalPages)
        } : null,
        repeating: isRepeating ? repeatingTaskPayload(repeatingDraft) : null})
      handleClose()
      setTasksChangeBeenHandled(false)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handlePickBookFile = async () => {
    setIsPickingBook(true)
    setError(null)
    try {
      const path = await open({
        title: "Select book file",
        multiple: false,
        directory: false
      })
      if (typeof path === "string") setFormBookPath(path)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsPickingBook(false)
    }
  }

  return(
    <form onSubmit={handleAdd}>
      <div>Adding to <i>{newTaskParentName}</i></div>


      <input
        type="text" 
        placeholder="Name"
        value={formName}
        onChange={(e)=>setFormName(e.target.value)} />
      <input   
        type="text" 
        placeholder="Description"
        value={formDescription}
        onChange={(e)=>setFormDescription(e.target.value)} />

      <div>
        <label htmlFor="taskDeadline">Deadline (optional)</label>
        <input
          id="taskDeadline"
          type="datetime-local"
          value={formDeadline}
          onChange={(e)=>setFormDeadline(e.target.value)} />
      </div>

      <div>
        <label>
          <input
            type="checkbox"
            checked={isBook}
            disabled={isSubmitting || isPickingBook}
            onChange={(e)=>setIsBook(e.target.checked)} />
          Book
        </label>
      </div>
      {isBook && (
        <fieldset className="bookFields" disabled={isSubmitting || isPickingBook}>
          <legend>Book details</legend>
          <label>
            Book name
            <input
              type="text"
              required
              value={formBookName}
              onChange={(e)=>setFormBookName(e.target.value)} />
          </label>
          <label>
            Total pages
            <input
              type="number"
              min="1"
              step="1"
              required
              value={formBookTotalPages}
              onChange={(e)=>setFormBookTotalPages(e.target.value)} />
          </label>
          <label>
            Book file
            <input type="text" readOnly value={formBookPath} placeholder="No file selected" />
          </label>
          <button type="button" onClick={handlePickBookFile}>choose file</button>
        </fieldset>
      )}

      <label className="taskCompletion">
        <input type="checkbox" checked={isRepeating} disabled={isSubmitting || isPickingBook}
          onChange={e => {
            setIsRepeating(e.target.checked)
            if (e.target.checked && !repeatingDraft.name) {
              setRepeatingDraft({ ...repeatingDraft, name: formName })
            }
          }} />
        Repeating task
      </label>
      {isRepeating && <RepeatingTaskFields draft={repeatingDraft} onChange={setRepeatingDraft}
        disabled={isSubmitting || isPickingBook} />}

      {error && <div role="alert">{error}</div>}
      <button type="submit" disabled={isSubmitting || isPickingBook}>add</button>
      <button type="button" onClick={handleClose} disabled={isSubmitting || isPickingBook}>close</button>
    </form>
  )
}







