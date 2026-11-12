import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import RepeatingTaskFields from "./repeatingTaskFields";
import { localDay, RepeatingTask, repeatingScheduleLabel, repeatingTaskDraft, repeatingTaskPayload, scheduleForDate, taskSchedule } from "./repeatingTaskDates";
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
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(() => repeatingTaskDraft(schedule))
  const [isSaving, setIsSaving] = useState(false)
  const [isHistorySaving, setIsHistorySaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const mounted = useMounted()
  const openRepeatingHistory = useMainStore(state => state.openRepeatingHistory)
  const today = useToday()
  useTaskEditorActivity(isSaving || isHistorySaving)
  const scheduleLabel = repeatingScheduleLabel(scheduleForDate(schedule, today) ?? taskSchedule(schedule))
  const pending = schedule.scheduleVersions?.find(version => localDay(version.from) > today)

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving.current || isHistorySaving) return
    saving.current = true
    setIsSaving(true)
    setError(null)
    try {
      const repeating = repeatingTaskPayload(draft)
      await invoke("set_repeating_task_schedule", { repeatingTaskId: schedule.id, schedule: repeating.schedule })
      const schedules = await invoke<RepeatingTask[]>("get_repeating_tasks")
      const updated = schedules.find(value => value.id === schedule.id)
      if (mounted.current) {
        if (updated) onChanged(updated)
        else onRemoved()
        setIsEditing(false)
      }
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
        <span className="taskAttachmentLink">{schedule.name}</span>
        <button className="attachmentIconButton isDanger" type="button" aria-label={`Remove repeating schedule ${schedule.name}`}
          title="Remove repeating schedule" disabled={isSaving || isHistorySaving} onClick={() => { void remove() }}>
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      {isEditing ? (
        <form onSubmit={save}>
          <RepeatingTaskFields draft={draft} onChange={setDraft} disabled={isSaving} hideName hideStartDate />
          <p className="repeatingEditNote">Changes apply from tomorrow. Previous history stays the same.</p>
          <div className="taskFormActions">
            <button className="taskButton isPrimary" type="submit" disabled={isSaving}>Save schedule</button>
            <button className="taskButton" type="button" disabled={isSaving} onClick={() => { setIsEditing(false); setError(null) }}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="attachmentDaysButton" type="button" aria-label={`Edit repeating schedule for ${schedule.name}`} title="Edit schedule" disabled={isSaving || isHistorySaving}
          onClick={() => {
            setDraft(repeatingTaskDraft(schedule)); setError(null); setIsEditing(true)
          }}><span>{scheduleLabel}</span><span className="attachmentScheduleEdit">Edit</span></button>
      )}
      {!isEditing && pending && <p className="repeatingEditNote">
        From {new Date(pending.from * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}: {repeatingScheduleLabel(pending.schedule)}
      </p>}
      {(embedded || (scheduleForDate(schedule, today) ?? taskSchedule(schedule)).durationMinutes !== undefined) && <RepeatingTaskHistory task={schedule} today={today} onChanged={onChanged}
        disabled={isEditing || isSaving} onSavingChange={setIsHistorySaving} />}
      {!isEditing && <button className="taskButton attachmentHistoryButton" type="button"
        disabled={isSaving || isHistorySaving} onClick={() => openRepeatingHistory(schedule.id)}>History</button>}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </fieldset>
  )
}
