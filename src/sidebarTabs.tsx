import { useMainStore } from "./store"

export default function SidebarTabs() {
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  
  return(
    <div id="sidebarTabs">
      <div className="sidebarTab" onClick={()=>setSidebarTabState("active_task")}>active</div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("deadlines")}>deadlines</div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("repeating_tasks")}>repeating</div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("books")}>books</div>
      <div className="sidebarTab" onClick={()=>setSidebarTabState("search")}>search</div>
    </div>
  )
}


