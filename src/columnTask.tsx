import { useMainStore } from "./store"
import { ChevronRight } from 'lucide-react';

type ColumnTaskType = {
  id: number, 
  name: string, 
  parentId: number | null,
  isDone: boolean,
  hasChildren: boolean,
  columnIndex: number,
  taskIndex: number
}


export default function ColumnTask({id, name, parentId, isDone, hasChildren, columnIndex, taskIndex}: ColumnTaskType) {
  const tasks = useMainStore(state => state.tasks)
  const activePath = useMainStore(state => state.activePath)
  const setActivePath = useMainStore(state => state.setActivePath)
  const setActiveTask = useMainStore(state => state.setActiveTask)
  const setIsAdding = useMainStore(state => state.setIsAdding)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  
  const handleSelect = async () => {
    try {
      setActiveTask(tasks[columnIndex][taskIndex]);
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
      className={`columnTask${activePath.includes(id) ? " isSelected" : ""}${isDone ? " isDone" : ""}`}
      title={name}
      aria-current={activePath.includes(id) ? "true" : undefined}
      onClick={()=>handleSelect()}>
        <span className="columnTaskName">{name}</span>
        {hasChildren && (
          <ChevronRight className="columnTaskChildren" size={16} strokeWidth={1.75} aria-hidden="true" />
        )}
    </button>
  )
}

