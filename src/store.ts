import { create } from "zustand";


export type Task = {
  id: number,
  name: string,
  description: string | null,
  parentId: number | null,
  deadline: number | null,
  isDone: boolean,
  createdAt: number,
  position: number,
  hasChildren: boolean
}


type ActivePath = (number | null)[]

export type Book = {
  id: number,
  name: string,
  path: string,
  totalPages: number,
  currentPages: number,
  taskId: number
}

type SidebarTab = "active_task" | "deadlines" | "repeating_tasks" | "books" | "groups" | "search"

export type DbPath = {
  id: number,
  value: number[]
}


type mainStoreType = {
  activeTask: Task | null,
  tasks: Task[][],
  activePath: ActivePath,   
  savedPaths: DbPath[],
  sidebarTabState: SidebarTab,
  inboxDraft: string,
  inboxSaving: boolean,
  inboxError: string | null,
  setInboxDraft: (draft: string) => void,
  repeatingHistoryId: number | null,
  openRepeatingHistory: (id: number) => void,
  newTaskParentId: number | null,
  newTaskParentName: string,
  tasksChangeBeenHandled: boolean,
  isAdding: boolean,
  isCalendarOpen: boolean,
  openCalendar: () => void,
  closeCalendar: () => void,
  mindmapRootId: number | null,
  mindmapTasks: Task[],
  openMindmap: (taskId: number) => void,
  closeMindmap: () => void,
  setMindmapTasks: (tasks: Task[]) => void,
  setIsAdding: (isAdding: boolean) => void,
  setTasks: (tasks: Task[][]) => void,
  setActivePath: (activePath: ActivePath) => void,
  setSavedPaths: (savedPaths: DbPath[]) => void,
  updateTask: (taskId: number, updates: Partial<Task>) => void,
  updateActiveTask: (updates: Partial<Task>) => void,
  setActiveTask: (activeTask: Task | null) => void,
  setSidebarTabState: (sidebarTabState: SidebarTab) => void,
  setNewTaskParentId: (newTaskParentId: number | null) => void,
  setNewTaskParentName: (newTaskParentName: string) => void,
  setTasksChangeBeenHandled: (tasksChangeBeenHandled: boolean) => void,
}


export const useMainStore = create<mainStoreType>((set) => ({
  activeTask: null,
  tasks: [[]],
  activePath: [null],
  savedPaths: [],
  sidebarTabState: "active_task",
  inboxDraft: "",
  inboxSaving: false,
  inboxError: null,
  setInboxDraft: inboxDraft => set({ inboxDraft }),
  repeatingHistoryId: null,
  openRepeatingHistory: repeatingHistoryId => set({
    repeatingHistoryId, sidebarTabState: "repeating_tasks", isAdding: false,
    mindmapRootId: null, mindmapTasks: [], isCalendarOpen: false
  }),
  newTaskParentId: null,
  newTaskParentName: "",
  tasksChangeBeenHandled: true,
  isAdding: false,
  isCalendarOpen: false,
  openCalendar: () => set({ isCalendarOpen: true, isAdding: false }),
  closeCalendar: () => set({ isCalendarOpen: false }),
  mindmapRootId: null,
  mindmapTasks: [],
  openMindmap: taskId => set({ mindmapRootId: taskId, mindmapTasks: [], isAdding: false }),
  closeMindmap: () => set({ mindmapRootId: null, mindmapTasks: [] }),
  setMindmapTasks: mindmapTasks => set(state => ({
    mindmapTasks,
    activeTask: mindmapTasks.find(task => task.id === state.activeTask?.id) ?? state.activeTask,
  })),
  setIsAdding: isAdding => set({isAdding}),
  setTasks: tasks => set({tasks}),
  setActivePath: activePath => set({activePath}),
  setSavedPaths: savedPaths => set({savedPaths}),
  updateTask: (taskId, updates) =>
    set(state => ({
      activeTask: state.activeTask?.id === taskId
        ? { ...state.activeTask, ...updates }
        : state.activeTask,
      tasks: state.tasks.map(column => column.map(task =>
        task.id === taskId ? { ...task, ...updates } : task
      )),
      mindmapTasks: state.mindmapTasks.map(task =>
        task.id === taskId ? { ...task, ...updates } : task
      ),
    })),
  updateActiveTask: updates =>
    set(state => ({
        activeTask: state.activeTask
            ? { ...state.activeTask, ...updates }
            : null
    })),
  setActiveTask: activeTask => set({activeTask}),
  setSidebarTabState: sidebarTabState => set({sidebarTabState, repeatingHistoryId: null}),
  setNewTaskParentId: newTaskParentId => set({newTaskParentId}),
  setNewTaskParentName: newTaskParentName => set({newTaskParentName}),
  setTasksChangeBeenHandled: tasksChangeBeenHandled => set({tasksChangeBeenHandled}),
}))





export function activePathToString(path: ActivePath): string {
  return path.slice(1).join(" ");
}

export function dbPathExtractConvertToActivePath(dbPath: DbPath): ActivePath {
  return [null, ...dbPath.value]
}
