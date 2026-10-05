import { useEffect, useRef } from "react"
import { Task, useMainStore } from "./store"
import { invoke } from "@tauri-apps/api/core"
import Column from "./column"

export default function ColumnsScreen() {
  const columnsScreenRef = useRef<HTMLDivElement>(null)
  const tasks = useMainStore(state => state.tasks)
  const setTasks = useMainStore(state => state.setTasks)
  const activePath = useMainStore(state => state.activePath)
  const tasksChangeBeenHandled = useMainStore(state => state.tasksChangeBeenHandled)
  const setTasksChangeBeenHandled = useMainStore(state => state.setTasksChangeBeenHandled)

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
    loadTasks();
  }, [activePath])

  useEffect(() => {
    if (!tasksChangeBeenHandled) {
      loadTasks()
      setTasksChangeBeenHandled(true)
    }
  }, [tasksChangeBeenHandled])

  const loadTasks = async () => {
    try {
      const res = await Promise.all(
        activePath.map(parentId => invoke<Task[]>('get_tasks_by_parent_id', { parentId })))
      setTasks(res)
      } catch (e) {
        console.log(e);
      }
  }

  return (
    <div id="columnsScreen" ref={columnsScreenRef}>
      {tasks.map((_, index: number) => (
        <Column key={index} columnIndex={index}/>
      ))} 
    </div>
  )
}
