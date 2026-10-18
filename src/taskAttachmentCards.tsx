import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { WeekdayPicker } from "./repeatingTaskFields";
import { RepeatingTask, weekdays } from "./repeatingTaskDates";
import { Book, useMainStore } from "./store";
import { RepeatingTaskHistory, useToday } from "./repeatingTasks";
import { useTaskEditorActivity } from "./taskEditorActivity";

function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  return mounted
}

export function TaskBookCard({ book, onChanged, onRemoved }: {
  book: Book, onChanged: (book: Book) => void, onRemoved: () => void
}) {
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(book.name)
  const [isEditingPages, setIsEditingPages] = useState(false)
  const [pagesDraft, setPagesDraft] = useState(String(book.currentPages))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const cancelEdit = useRef(false)
  const cancelPagesEdit = useRef(false)
  const mounted = useMounted()
  const pageCountWidth = `${String(book.totalPages).length}ch`
  useTaskEditorActivity(isSaving)

  const rename = async () => {
    if (saving.current) return
    if (cancelEdit.current) { setIsEditing(false); setError(null); return }
    const name = draft.trim()
    if (!name) { setError("Book name cannot be empty."); return }
    if (name === book.name) { setIsEditing(false); return }
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("rename_book", { bookId: book.id, newName: name })
      if (mounted.current) { onChanged({ ...book, name }); setIsEditing(false) }
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  const remove = async () => {
    if (saving.current || isEditing || isEditingPages) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("delete_book", { bookId: book.id })
      if (mounted.current) onRemoved()
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  const handleOpen = async () => {
    setError(null)
    try { await openPath(book.path) } catch (e) {
      if (mounted.current) setError(String(e))
    }
  }

  const savePages = async () => {
    setIsEditingPages(false)
    if (cancelPagesEdit.current || saving.current) return
    const pages = Number(pagesDraft)
    if (!/^\d+$/.test(pagesDraft) || !Number.isSafeInteger(pages) || pages > book.totalPages) {
      setError(`Enter a page number from 0 to ${book.totalPages}.`)
      return
    }
    if (pages === book.currentPages) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("set_book_current_pages", { bookId: book.id, currentPages: pages })
      if (mounted.current) onChanged({ ...book, currentPages: pages })
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  return (
    <fieldset className="taskFields attachmentCard" aria-busy={isSaving}>
      <legend>Book</legend>
      <div className="attachmentHeader">
        <div className="attachmentEditableName">
          {isEditing ? (
            <input className="taskInlineInput" aria-label="Book name" autoFocus value={draft} disabled={isSaving}
              onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.target.value)}
              onBlur={() => { void rename() }} onKeyDown={e => {
                if (e.nativeEvent.isComposing) return
                if (e.key === "Enter" || e.key === "Escape") {
                  e.preventDefault()
                  cancelEdit.current = e.key === "Escape"
                  e.currentTarget.blur()
                }
              }} />
          ) : (
            <button className="taskTextButton" type="button" aria-label={`Edit book name for ${book.name}`}
              disabled={isSaving || isEditingPages} onClick={() => {
                setDraft(book.name); setError(null); cancelEdit.current = false; setIsEditing(true)
              }}>{book.name}</button>
          )}
        </div>
        <button className="attachmentIconButton" type="button" aria-label={`Open ${book.name}`} title="Open book file"
          onClick={() => { void handleOpen() }}><ExternalLink size={15} aria-hidden="true" /></button>
        <button className="attachmentIconButton isDanger" type="button" aria-label={`Remove book ${book.name}`} title="Remove book"
          disabled={isSaving || isEditing || isEditingPages} onClick={() => { void remove() }}><Trash2 size={15} aria-hidden="true" /></button>
      </div>
      <div className="attachmentMeta bookPath" title={book.path}>{book.path.split(/[\\/]/).pop()}</div>
      <progress className="bookProgress" aria-label={`Reading progress for ${book.name}`} value={book.currentPages} max={book.totalPages} />
      <div className="bookPageCount" aria-label="Pages read" aria-busy={isSaving}>
        {isEditingPages ? (
          <input className="bookPagesInput" style={{ width: pageCountWidth }} type="text" inputMode="numeric"
            pattern="[0-9]*" aria-label={`Pages read for ${book.name}`} autoFocus value={pagesDraft} disabled={isSaving}
            onFocus={e => e.currentTarget.select()} onChange={e => {
              if (/^\d*$/.test(e.target.value)) setPagesDraft(e.target.value)
            }} onBlur={() => { void savePages() }} onKeyDown={e => {
              if (e.nativeEvent.isComposing) return
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault()
                cancelPagesEdit.current = e.key === "Escape"
                e.currentTarget.blur()
              }
            }} />
        ) : (
          <button className="bookCurrentPages" style={{ width: pageCountWidth }} type="button" title="Edit pages read"
            aria-label={`Edit pages read for ${book.name}: ${book.currentPages}`} disabled={isSaving || isEditing}
            onClick={() => {
              setPagesDraft(String(book.currentPages)); setError(null); cancelPagesEdit.current = false; setIsEditingPages(true)
            }}>{book.currentPages}</button>
        )}
        <span className="bookPageSeparator">/</span><span>{book.totalPages} pages read</span>
      </div>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </fieldset>
  )
}

export function TaskScheduleCard({ schedule, onChanged, onRemoved, embedded = false }: {
  schedule: RepeatingTask, onChanged: (schedule: RepeatingTask) => void, onRemoved: () => void, embedded?: boolean
}) {
  const id = useId()
  const [isEditing, setIsEditing] = useState(false)
  const [days, setDays] = useState<number[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [isHistorySaving, setIsHistorySaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useMounted()
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  const today = useToday()
  useTaskEditorActivity(isSaving || isHistorySaving)
  const dayNames = weekdays.filter((_, index) => String(schedule.days).includes(String(index + 1)))
    .map(day => day.name.slice(0, 3)).join(" · ")

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving.current || isHistorySaving) return
    if (days.length === 0) { setError("Choose at least one weekday."); return }
    saving.current = true
    setIsSaving(true)
    setError(null)
    const encodedDays = Number([...days].sort((a, b) => a - b).join(""))
    try {
      await invoke("set_repeating_task_days", { repeatingTaskId: schedule.id, days: encodedDays })
      if (mounted.current) { onChanged({ ...schedule, days: encodedDays }); setIsEditing(false) }
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  const remove = async () => {
    if (saving.current || isHistorySaving) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      await invoke("delete_repeating_task", { repeatingTaskId: schedule.id })
      if (mounted.current) onRemoved()
    } catch (e) {
      if (mounted.current) setError(String(e))
    } finally {
      saving.current = false
      if (mounted.current) setIsSaving(false)
    }
  }

  return (
    <fieldset className="taskFields attachmentCard" aria-busy={isSaving || isHistorySaving}>
      <legend>Repeating schedule</legend>
      <div className="attachmentHeader">
        {embedded ? <span className="taskAttachmentLink">{schedule.name}</span> : (
          <button className="taskAttachmentLink" type="button" aria-label={`View history for ${schedule.name}`}
            disabled={isSaving || isHistorySaving} onClick={() => setSidebarTabState("repeating_tasks")}>{schedule.name}</button>
        )}
        <button className="attachmentIconButton isDanger" type="button" aria-label={`Remove repeating schedule ${schedule.name}`}
          title="Remove repeating schedule" disabled={isSaving || isHistorySaving} onClick={() => { void remove() }}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      {isEditing ? (
        <form onSubmit={save}>
          <div id={`${id}-days`} className="attachmentMeta">Repeat on</div>
          <WeekdayPicker days={days} onChange={setDays} labelledBy={`${id}-days`} disabled={isSaving} />
          <div className="taskFormActions">
            <button className="taskButton isPrimary" type="submit" disabled={isSaving}>Save days</button>
            <button className="taskButton" type="button" disabled={isSaving} onClick={() => { setIsEditing(false); setError(null) }}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="attachmentDaysButton" type="button" aria-label={`Edit active days for ${schedule.name}`} disabled={isSaving || isHistorySaving}
          onClick={() => {
            setDays(String(schedule.days).split("").map(Number)); setError(null); setIsEditing(true)
          }}><span>{dayNames}</span><Pencil size={13} aria-hidden="true" /></button>
      )}
      {embedded && <RepeatingTaskHistory task={schedule} today={today} onChanged={onChanged}
        disabled={isEditing || isSaving} onSavingChange={setIsHistorySaving} />}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </fieldset>
  )
}
