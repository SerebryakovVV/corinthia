import ActiveTaskScreen from "./activeTaskScreen";
import AddTaskScreen from "./addTaskScreen";
import BooksScreen from "./booksScreen";
import DeadlinesScreen from "./deadlinesScreen";
import RepeatingTasks from "./repeatingTasks";
import SearchScreen from "./searchScreen";
import GroupsScreen from "./groupsScreen";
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
  groups: <GroupsScreen/>,
  search: <SearchScreen/>
}


export default function Sidebar() {
  const sidebarRef = useRef<HTMLDivElement>(null)
  const sidebarTabState = useMainStore(state => state.sidebarTabState)
  const isAdding = useMainStore(state => state.isAdding)
  const activeTaskId = useMainStore(state => state.activeTask?.id)
  const displayedTaskId = sidebarTabState === "active_task" ? activeTaskId : null
  const repeatingHistoryId = useMainStore(state => state.repeatingHistoryId)

  useLayoutEffect(() => {
    if (sidebarRef.current) sidebarRef.current.scrollTop = 0
  }, [sidebarTabState, isAdding, displayedTaskId, repeatingHistoryId])
  
  return(
    <div id="sidebar">
      {!isAdding && <SidebarTabs/>}
      <div className="sidebarScroll" ref={sidebarRef}>
        <div className="sidebarContent">
          {isAdding ? <AddTaskScreen/> : sidebarScreens[sidebarTabState]}
        </div>
      </div>
      <SidebarPathsBlock/>
    </div>
  )
}
