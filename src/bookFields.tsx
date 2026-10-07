import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useId, useRef, useState } from "react";

export type BookDraft = { name: string, totalPages: string, path: string }

export function newBookDraft(name = ""): BookDraft {
  return { name, totalPages: "", path: "" }
}

export function bookPayload(draft: BookDraft) {
  const totalPages = Number(draft.totalPages)
  if (!draft.name.trim()) throw new Error("Enter a book name.")
  if (!draft.path) throw new Error("Choose a book file.")
  if (!Number.isSafeInteger(totalPages) || totalPages <= 0) {
    throw new Error("Enter a total page count greater than zero.")
  }
  return { name: draft.name.trim(), path: draft.path, totalPages }
}

export default function BookFields({ draft, onChange, disabled = false, onPickingChange }: {
  draft: BookDraft,
  onChange: (draft: BookDraft) => void,
  disabled?: boolean,
  onPickingChange: (picking: boolean) => void
}) {
  const id = useId()
  const [isPicking, setIsPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)
  const picking = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const pickFile = async () => {
    if (picking.current || disabled) return
    picking.current = true
    setIsPicking(true)
    onPickingChange(true)
    setError(null)
    try {
      const path = await open({ title: "Select book file", multiple: false, directory: false })
      if (mounted.current && typeof path === "string") onChange({ ...draft, path })
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      picking.current = false
      if (mounted.current) {
        setIsPicking(false)
        onPickingChange(false)
      }
    }
  }

  return (
    <fieldset className="taskFields bookFields" disabled={disabled || isPicking}>
      <legend>Book</legend>
      <label htmlFor={`${id}-name`}>Book name</label>
      <input id={`${id}-name`} type="text" required value={draft.name}
        onChange={e => onChange({ ...draft, name: e.target.value })} />
      <label htmlFor={`${id}-pages`}>Total pages</label>
      <input id={`${id}-pages`} type="number" min="1" step="1" required value={draft.totalPages}
        onChange={e => onChange({ ...draft, totalPages: e.target.value })} />
      <label htmlFor={`${id}-file`}>Book file</label>
      <input id={`${id}-file`} type="text" readOnly value={draft.path} placeholder="No file selected" />
      <button className="taskButton" type="button" onClick={() => { void pickFile() }}>
        {isPicking ? "Choosing file…" : "Choose file"}
      </button>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </fieldset>
  )
}
