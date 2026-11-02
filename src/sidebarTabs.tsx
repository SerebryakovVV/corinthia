import { useMainStore } from "./store"
import { Search, BookOpenText, CalendarSync, ClipboardClock, ScrollText, Layers } from 'lucide-react';

const tabs = [
  { value: "active_task", label: "Active task", Icon: ScrollText },
  { value: "deadlines", label: "Deadlines", Icon: ClipboardClock },
  { value: "repeating_tasks", label: "Repeating tasks", Icon: CalendarSync },
  { value: "books", label: "Books", Icon: BookOpenText },
  { value: "groups", label: "Inbox & groups", Icon: Layers },
  { value: "search", label: "Search", Icon: Search }
] as const

export default function SidebarTabs() {
  const sidebarTabState = useMainStore(state => state.sidebarTabState)
  const setSidebarTabState = useMainStore(state => state.setSidebarTabState)
  
  return(
    <nav id="sidebarTabs" aria-label="Sidebar views">
      {tabs.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          className="sidebarTab"
          title={label}
          aria-label={label}
          aria-pressed={sidebarTabState === value}
          onClick={() => setSidebarTabState(value)}>
          <Icon size={18} strokeWidth={1.5} aria-hidden="true"/>
        </button>
      ))}
    </nav>
  )
}


