import { useMainStore } from "./store"
import { Search, BookOpenText, CalendarSync, ClipboardClock, ScrollText  } from 'lucide-react';

export default function SidebarTabs() {
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  
  return(
    <div id="sidebarTabs">
      <div className="sidebarTab" onClick={()=>setSidebarTabState("active_task")}><ScrollText/></div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("deadlines")}><ClipboardClock/></div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("repeating_tasks")}><CalendarSync/></div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("books")}><BookOpenText/></div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("search")}><Search/></div>
    </div>
  )
}


