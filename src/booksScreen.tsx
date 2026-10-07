import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Book, Task, useMainStore } from "./store";

export default function BooksScreen() {
  const [books, setBooks] = useState<Book[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const selectRequest = useRef(0)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)

  useEffect(() => {
    let cancelled = false
    const loadBooks = async () => {
      try {
        const results = await invoke<Book[]>("get_books")
        if (!cancelled) setBooks(results)
      } catch (e) {
        if (!cancelled) setError(String(e))
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    loadBooks()
    return () => {
      cancelled = true
      selectRequest.current += 1
    }
  }, [])

  const handleSelect = async (book: Book) => {
    const request = ++selectRequest.current
    setError(null)
    try {
      const task = await invoke<Task>("get_task", { id: book.taskId })
      if (request !== selectRequest.current) return;
      setActiveTask(task)
      setSidebarTabState("active_task")
    } catch (e) {
      if (request === selectRequest.current) setError(String(e))
    }
  }

  return(
    <div id="booksScreen">
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      {isLoading
        ? <div className="sidebarMessage" role="status">Loading books...</div>
        : !error && books.length === 0 && <div className="sidebarMessage">No books yet.</div>}
      <ul>
        {books.map(book => <BookItem key={book.id} book={book} onSelect={() => handleSelect(book)} />)}
      </ul>
    </div>
  )
}

function BookItem({book, onSelect}: {book: Book, onSelect: () => void}) {
  const [currentPages, setCurrentPages] = useState(book.currentPages)
  const [formCurrentPages, setFormCurrentPages] = useState(String(book.currentPages))
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancelEdit = useRef(false)
  const pendingSave = useRef<Promise<boolean> | null>(null)
  const pageCountWidth = `${String(book.totalPages).length}ch`

  const handleOpen = async () => {
    setError(null)
    try {
      await openPath(book.path)
    } catch (e) {
      setError(String(e))
    }
  }

  const handleEdit = () => {
    cancelEdit.current = false
    setFormCurrentPages(String(currentPages))
    setError(null)
    setIsEditing(true)
  }

  const handleSave = async () => {
    setIsEditing(false)
    if (cancelEdit.current) return true;
    if (isSaving) return false;
    const pages = Number(formCurrentPages)
    if (!/^\d+$/.test(formCurrentPages) || !Number.isSafeInteger(pages) || pages > book.totalPages) {
      setError(`Enter a page number from 0 to ${book.totalPages}.`)
      return false;
    }
    if (pages === currentPages) return true;
    setIsSaving(true)
    setError(null)
    try {
      await invoke("set_book_current_pages", { bookId: book.id, currentPages: pages })
      setCurrentPages(pages)
      return true;
    } catch (e) {
      setError(String(e))
      return false;
    } finally {
      setIsSaving(false)
    }
  }

  const handleBlur = () => {
    const request = handleSave()
    pendingSave.current = request
    void request.then(() => {
      if (pendingSave.current === request) pendingSave.current = null
    })
  }

  const handleSelect = async () => {
    // Finish a click-away save before the task screen loads its book progress.
    const saved = await pendingSave.current
    if (saved !== false) onSelect()
  }

  return(
    <li className="bookItem">
      <div className="bookHeader">
        <button type="button" className="bookName" title={book.name} onClick={handleSelect}>
          {book.name}
        </button>
        <button
          type="button"
          className="bookOpenButton"
          title="Open book file"
          aria-label={`Open ${book.name}`}
          onClick={handleOpen}>
          <ExternalLink size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <progress
        className="bookProgress"
        aria-label={`Reading progress for ${book.name}`}
        value={currentPages}
        max={book.totalPages} />
      <div className="bookPageCount" aria-label="Pages read" aria-busy={isSaving}>
        {isEditing ? (
          <input
            className="bookPagesInput"
            style={{ width: pageCountWidth }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            aria-label={`Pages read for ${book.name}`}
            autoFocus
            value={formCurrentPages}
            onFocus={e => e.currentTarget.select()}
            onChange={e => {
              if (/^\d*$/.test(e.target.value)) setFormCurrentPages(e.target.value)
            }}
            onBlur={handleBlur}
            onKeyDown={e => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault()
                cancelEdit.current = e.key === "Escape"
                e.currentTarget.blur()
              }
            }} />
        ) : (
          <button
            type="button"
            className="bookCurrentPages"
            style={{ width: pageCountWidth }}
            title="Edit pages read"
            aria-label={`Edit pages read for ${book.name}: ${currentPages}`}
            disabled={isSaving}
            onClick={handleEdit}>
            {currentPages}
          </button>
        )}
        <span className="bookPageSeparator">/</span>
        <span>{book.totalPages}</span>
      </div>
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
    </li>
  )
}
