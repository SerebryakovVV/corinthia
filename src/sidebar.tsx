import ActiveTaskScreen from "./activeTaskScreen";
import AddTaskScreen from "./addTaskScreen";
import BooksScreen from "./booksScreen";
import DeadlinesScreen from "./deadlinesScreen";
import RepeatingTasks from "./repeatingTasks";
import SearchScreen from "./searchScreen";
import SidebarPathsBlock from "./sidebarPathsBlock";
import SidebarTabs from "./sidebarTabs";
import { useMainStore } from "./store";
import { useLayoutEffect, useRef } from "react";
import "./savedPaths.css";



const sidebarScreens = {
  active_task: <ActiveTaskScreen/>,
  deadlines: <DeadlinesScreen/>,
  repeating_tasks: <RepeatingTasks/>,
  books: <BooksScreen/>,
  search: <SearchScreen/>
}


export default function Sidebar() {
  const sidebarRef = useRef<HTMLDivElement>(null)
  const sidebarTabState = useMainStore(state => state.sidebarTabState)
  const isAdding = useMainStore(state => state.isAdding)
  const activeTaskId = useMainStore(state => state.activeTask?.id)

  useLayoutEffect(() => {
    if (sidebarRef.current) sidebarRef.current.scrollTop = 0
  }, [sidebarTabState, isAdding, activeTaskId])
  
  return(
    <div id="sidebar">
      <div className="sidebarScroll" ref={sidebarRef}>
        { isAdding
        ? <div className="sidebarContent"><AddTaskScreen/></div>
        : <div>
            <SidebarTabs/>
            <div className="sidebarContent">{ sidebarScreens[sidebarTabState] }</div>
          </div>
        }
      </div>
      <SidebarPathsBlock/>
    </div>
  )
}
