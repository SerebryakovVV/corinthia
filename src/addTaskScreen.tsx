
    // name: String,
    // description: Option<String>,
    // parent_id: Option<i64>,
    // deadline: Option<i64>

import { invoke } from "@tauri-apps/api/core";
import { FormEvent, useState } from "react"
import { useMainStore } from "./store";

export default function AddTaskScreen() {

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formDeadline, setFormDeadline] = useState("");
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
        deadline})
      handleClose()
      setTasksChangeBeenHandled(false)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSubmitting(false)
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

      {error && <div role="alert">{error}</div>}
      <button type="submit" disabled={isSubmitting}>add</button>
      <button type="button" onClick={handleClose} disabled={isSubmitting}>close</button>
    </form>
  )
}







