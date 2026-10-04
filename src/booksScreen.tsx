import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import { FormEvent, useEffect, useRef, useState } from "react";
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
      {error && <div role="alert">{error}</div>}
      {isLoading
        ? <div>Loading books...</div>
        : !error && books.length === 0 && <div>No books yet.</div>}
      <ul>
        {books.map(book => <BookItem key={book.id} book={book} onSelect={() => handleSelect(book)} />)}
      </ul>
    </div>
  )
}

function BookItem({book, onSelect}: {book: Book, onSelect: () => void}) {
  const [currentPages, setCurrentPages] = useState(book.currentPages)
  const [formCurrentPages, setFormCurrentPages] = useState(String(book.currentPages))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleOpen = async () => {
    setError(null)
    try {
      await openPath(book.path)
    } catch (e) {
      setError(String(e))
    }
  }

  const handleSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSaving) return;
    const pages = Number(formCurrentPages)
    if (!Number.isInteger(pages) || pages < 0 || pages > book.totalPages) {
      setError("Pages read must be between zero and the total pages")
      return;
    }
    setIsSaving(true)
    setError(null)
    try {
      await invoke("set_book_current_pages", { bookId: book.id, currentPages: pages })
      setCurrentPages(pages)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  return(
    <li className="bookEntry">
      <button type="button" className="bookName" onClick={onSelect}>{book.name}</button>
      <button type="button" onClick={handleOpen}>open</button>
      <progress
        aria-label={`Reading progress for ${book.name}`}
        value={currentPages}
        max={book.totalPages} />
      <div>{currentPages} / {book.totalPages} pages</div>
      <form onSubmit={handleSave}>
        <label>
          Pages read
          <input
            type="number"
            min="0"
            max={book.totalPages}
            step="1"
            required
            disabled={isSaving}
            value={formCurrentPages}
            onChange={(e)=>setFormCurrentPages(e.target.value)} />
        </label>
        <button type="submit" disabled={isSaving}>save</button>
      </form>
      {error && <div role="alert">{error}</div>}
    </li>
  )
}
