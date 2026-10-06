import ActiveTaskScreen from "./activeTaskScreen";
import AddTaskScreen from "./addTaskScreen";
import BooksScreen from "./booksScreen";
import DeadlinesScreen from "./deadlinesScreen";
import RepeatingTasks from "./repeatingTasks";
import SearchScreen from "./searchScreen";
import SidebarPathsBlock from "./sidebarPathsBlock";
import SidebarTabs from "./sidebarTabs";
import { useMainStore } from "./store";



const sidebarScreens = {
  active_task: <ActiveTaskScreen/>,
  deadlines: <DeadlinesScreen/>,
  repeating_tasks: <RepeatingTasks/>,
  books: <BooksScreen/>,
  search: <SearchScreen/>
}


export default function Sidebar() {
  const sidebarTabState = useMainStore(state => state.sidebarTabState)
  const isAdding = useMainStore(state => state.isAdding)
  
  return(
    <div id="sidebar">     
      { isAdding 
      ? <div className="sidebarContent"><AddTaskScreen/></div>
      : <div>
          <SidebarTabs/>
          <div className="sidebarContent">{ sidebarScreens[sidebarTabState] }</div>
        </div>
      }
      <SidebarPathsBlock/>
    </div>
  )
}
