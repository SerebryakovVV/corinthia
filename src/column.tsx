import ColumnAddTaskButton from "./columnAddTaskButton"
import ColumnTask from "./columnTask"
import type { Task } from "./store"
import type { PointerEvent } from "react"
import type { TaskDragView } from "./useTaskDragDrop"


type ColumnProps = {
  columnIndex: number,
  siblingTasks: Task[],
  ready: boolean,
  dragView: TaskDragView | null,
  onDragStart: (event: PointerEvent<HTMLButtonElement>, task: Task) => void
}

export default function Column({columnIndex, siblingTasks, ready, dragView, onDragStart}: ColumnProps) {
  return (
    <div className="column" data-column-index={columnIndex} data-ready={ready}>
       <div className="columnTasks" aria-busy={!ready}>
        {!ready && <div className="columnLoading">Loading...</div>}
        {siblingTasks.map(task =>(
          <ColumnTask 
            key={task.id} 
            task={task}
            columnIndex={columnIndex}
            onDragStart={onDragStart}
            isDragging={dragView?.task.id === task.id}
            isDragHover={dragView?.target?.valid === true && dragView.target.intoTaskId === task.id}
            />
        ))}  
      </div>
     {ready && <ColumnAddTaskButton columnIndex={columnIndex}/>}
    </div>
  )
}





