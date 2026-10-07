import { invoke } from "@tauri-apps/api/core";
import { FormEvent, useEffect, useRef, useState } from "react";
import RepeatingTaskFields, { newRepeatingTaskDraft, repeatingTaskPayload } from "./repeatingTaskFields";
import { useMainStore } from "./store";
import { CalendarSync, Plus } from "lucide-react";

export default function AddRepeatingTask({ taskId, taskName, disabled = false }: {
  taskId: number, taskName: string, disabled?: boolean
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState(() => newRepeatingTaskDraft(taskName))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useRef(true)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving.current) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("add_repeating_task", { taskId, repeating: repeatingTaskPayload(draft) })
      if (mounted.current) setSidebarTabState("repeating_tasks")
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  return isOpen ? (
    <form className="attachmentForm" onSubmit={handleSubmit}>
      <RepeatingTaskFields draft={draft} onChange={setDraft} disabled={isSaving} />
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      <div className="taskFormActions">
        <button className="taskButton isPrimary" type="submit" disabled={isSaving}>Add schedule</button>
        <button className="taskButton" type="button" disabled={isSaving} onClick={() => setIsOpen(false)}>Cancel</button>
      </div>
    </form>
  ) : (
    <button className="taskButton attachmentAddButton" type="button" disabled={disabled} onClick={() => {
      setDraft(newRepeatingTaskDraft(taskName))
      setError(null)
      setIsOpen(true)
    }}><CalendarSync size={15} aria-hidden="true" /><span>Add repeating schedule</span><Plus size={14} aria-hidden="true" /></button>
  )
}
