import { invoke } from "@tauri-apps/api/core";
import { KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { useMainStore } from "./store";
import { useTaskEditorActivity } from "./taskEditorActivity";

export default function EditableTaskText({ taskId, field, value }: {
  taskId: number, field: "name" | "description", value: string
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const cancelEdit = useRef(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const updateTask = useMainStore(state => state.updateTask)
  const isName = field === "name"
  useTaskEditorActivity(isSaving)

  useLayoutEffect(() => {
    if (!textarea.current) return
    textarea.current.style.height = "auto"
    textarea.current.style.height = `${textarea.current.scrollHeight + 2}px`
  }, [draft, isEditing])

  const save = async () => {
    if (saving.current) return
    if (cancelEdit.current) {
      setIsEditing(false)
      setError(null)
      return
    }
    const nextValue = isName ? draft.trim() : draft
    if (isName && !nextValue) {
      setError("Task name cannot be empty.")
      return
    }
    if (nextValue === value) { setIsEditing(false); return }
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      const changed = await invoke<number>(isName ? "rename_task" : "set_task_description", isName
        ? { taskId, newName: nextValue }
        : { taskId, description: nextValue })
      if (changed === 0) throw new Error("Task no longer exists.")
      updateTask(taskId, { [field]: nextValue })
      setIsEditing(false)
    } catch (e) {
      setError(String(e))
    } finally {
      saving.current = false
      setIsSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape" || (event.key === "Enter" && (isName || event.ctrlKey || event.metaKey))) {
      event.preventDefault()
      cancelEdit.current = event.key === "Escape"
      event.currentTarget.blur()
    }
  }

  return (
    <div className={`editableTaskText ${isName ? "isName" : "isDescription"}`} aria-busy={isSaving}>
      {isEditing ? isName ? (
        <input className="taskInlineInput" aria-label="Task name" autoFocus disabled={isSaving}
          value={draft} onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value)}
          onBlur={() => { void save() }} onKeyDown={onKeyDown} />
      ) : (
        <textarea ref={textarea} className="taskInlineInput" aria-label="Task description" autoFocus
          rows={2} disabled={isSaving} value={draft} onChange={e => setDraft(e.target.value)}
          onBlur={() => { void save() }} onKeyDown={onKeyDown} />
      ) : (
        <button className={`taskTextButton${!value ? " isPlaceholder" : ""}`} type="button"
          aria-label={`Edit task ${field}`} onClick={() => {
            cancelEdit.current = false
            setDraft(value)
            setError(null)
            setIsEditing(true)
          }}>
          {value || "Add a description…"}
        </button>
      )}
      {(isSaving || (isEditing && !isName)) && <span className="taskEditHint" role={isSaving ? "status" : undefined}>
        {isSaving ? "Saving…" : "Ctrl+Enter to save · Esc to cancel"}
      </span>}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </div>
  )
}
