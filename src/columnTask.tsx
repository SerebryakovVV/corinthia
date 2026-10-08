import { Task, useMainStore } from "./store"
import { ChevronRight } from 'lucide-react';
import type { PointerEvent } from "react"
import { beginTaskNavigation } from "./taskNavigation"

type ColumnTaskType = {
  task: Task,
  columnIndex: number,
  onDragStart: (event: PointerEvent<HTMLButtonElement>, task: Task) => void,
  isDragging: boolean,
  isDragHover: boolean
}


export default function ColumnTask({task, columnIndex, onDragStart, isDragging, isDragHover}: ColumnTaskType) {
  const { id, name, isDone, hasChildren } = task
  const activePath = useMainStore(state => state.activePath)
  const setActivePath = useMainStore(state => state.setActivePath)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setIsAdding = useMainStore(state => state.setIsAdding)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  
  const handleSelect = async () => {
    try {
      beginTaskNavigation()
      setActiveTask(task);
      setActivePath([...activePath.slice(0, columnIndex+1), id]);
      setIsAdding(false)
      setSidebarTabState("active_task");
    } catch(e) {
      console.log(e);
    }
  }

  return (
    <button
      type="button"
      className={`columnTask${activePath.includes(id) ? " isSelected" : ""}${isDone ? " isDone" : ""}${isDragging ? " isDragging" : ""}${isDragHover ? " isDragHover" : ""}`}
      data-task-id={id}
      title={name}
      draggable={false}
      onPointerDown={event => onDragStart(event, task)}
      onDragStart={event => event.preventDefault()}
      aria-current={activePath.includes(id) ? "true" : undefined}
      onClick={()=>handleSelect()}>
        <span className="columnTaskName">{name}</span>
        {(hasChildren || isDragHover) && (
          <ChevronRight className="columnTaskChildren" size={16} strokeWidth={1.75} aria-hidden="true" />
        )}
    </button>
  )
}

