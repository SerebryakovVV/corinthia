import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Task, useMainStore } from "./store"
import { invoke } from "@tauri-apps/api/core"
import Column from "./column"
import { useTaskDragDrop } from "./useTaskDragDrop"
import "./taskDragDrop.css"

export default function ColumnsScreen() {
  const columnsScreenRef = useRef<HTMLDivElement>(null)
  const tasks = useMainStore(state => state.tasks)
  const setTasks = useMainStore(state => state.setTasks)
  const activePath = useMainStore(state => state.activePath)
  const tasksChangeBeenHandled = useMainStore(state => state.tasksChangeBeenHandled)
  const setTasksChangeBeenHandled = useMainStore(state => state.setTasksChangeBeenHandled)
  const [loadedPath, setLoadedPath] = useState<(number | null)[]>([])
  const [reloadVersion, setReloadVersion] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const { dragView, isMoving, dragError, startDrag, suppressClick, clearError } = useTaskDragDrop(columnsScreenRef)

  useEffect(() => {
    const columnsScreen = columnsScreenRef.current
    if (!columnsScreen) return

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()

      const column = event.target instanceof Element
        ? event.target.closest<HTMLElement>(".column")
        : null
      const scrollTarget = event.ctrlKey
        ? column?.querySelector<HTMLElement>(".columnTasks")
        : columnsScreen
      if (!scrollTarget) return

      // Wheel movement can be measured in pixels, lines, or pages.
      let scrollAmount = event.deltaY
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        scrollAmount *= 16
      } else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        scrollAmount *= event.ctrlKey ? scrollTarget.clientHeight : scrollTarget.clientWidth
      }

      if (event.ctrlKey) {
        scrollTarget.scrollTop += scrollAmount
      } else {
        scrollTarget.scrollLeft += scrollAmount
      }
    }

    columnsScreen.addEventListener("wheel", handleWheel, { passive: false })
    return () => columnsScreen.removeEventListener("wheel", handleWheel)
  }, [])

  useEffect(() => {
    if (!tasksChangeBeenHandled) {
      setTasksChangeBeenHandled(true)
      setReloadVersion(version => version + 1)
    }
  }, [tasksChangeBeenHandled])

  useEffect(() => {
    let cancelled = false
    setLoadError(null)
    const loadTasks = async () => {
      try {
        const res = await Promise.all(activePath.map(parentId =>
          invoke<Task[]>('get_tasks_by_parent_id', { parentId })))
        if (cancelled) return
        setTasks(res)
        setLoadedPath([...activePath])
      } catch (error) {
        if (!cancelled) setLoadError(String(error))
      }
    }
    void loadTasks()
    return () => { cancelled = true }
  }, [activePath, reloadVersion])

  return (
    <div id="columnsScreen" ref={columnsScreenRef} aria-busy={isMoving}
      onClickCapture={event => {
        if (suppressClick()) { event.preventDefault(); event.stopPropagation() }
      }}>
      {activePath.map((_, index) => {
        const ready = loadedPath[index] === activePath[index] && !!tasks[index]
        return <Column key={index} columnIndex={index} ready={ready}
          siblingTasks={ready ? tasks[index] : []} dragView={dragView} onDragStart={startDrag}/>
      })}
      {(loadError || dragError) && <div className="columnError" role="alert">
        <span>{dragError || loadError}</span>
        <button type="button" className="taskButton" onClick={() => {
          clearError(); setReloadVersion(version => version + 1)
        }}>Retry</button>
      </div>}
      {dragView && createPortal(<>
        {dragView.target?.valid && dragView.target.line && (
          <div className="taskDropIndicator"
            style={{ left: dragView.target.line.left, top: dragView.target.line.top, width: dragView.target.line.width }}/>
        )}
        <div className={`taskDragPreview${dragView.target && !dragView.target.valid ? " isInvalid" : ""}`}
          style={{ left: Math.min(dragView.x + 14, window.innerWidth - 236), top: Math.min(dragView.y + 14, window.innerHeight - 74) }} aria-hidden="true">
          <span className="taskDragPreviewName">{dragView.task.name}</span>
          <span className="taskDragPreviewHint">{dragView.target?.valid ? dragView.target.label
            : dragView.target ? "Cannot move into itself or its children" : "Drop in a column"}</span>
        </div>
      </>, document.body)}
      {isMoving && <div className="taskMoveStatus" role="status">Saving task position...</div>}
    </div>
  )
}
