import { invoke } from "@tauri-apps/api/core"
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react"
import { FormEvent, useEffect, useRef, useState } from "react"
import { useMainStore } from "./store"
import type { TaskGroup } from "./taskGroups"
import { useTaskSelection } from "./useTaskSelection"
import UnsortedTasks from "./unsortedTasks"
import "./groups.css"

export default function GroupsScreen() {
  const [groups, setGroups] = useState<TaskGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [addingGroup, setAddingGroup] = useState(false)
  const [groupName, setGroupName] = useState("")
  const [busyGroups, setBusyGroups] = useState<number[]>([])
  const pendingGroups = useRef(new Set<number>())
  const loadRequest = useRef(0)
  const adding = useRef(false)
  const { selectTask, selectingTaskId, selectionError } = useTaskSelection()
  const tasks = useMainStore(state => state.tasks)

  useEffect(() => {
    const request = ++loadRequest.current
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    void invoke<TaskGroup[]>("get_task_groups").then(loadedGroups => {
      if (!cancelled && request === loadRequest.current) setGroups(loadedGroups)
    }).catch(error => {
      if (!cancelled && request === loadRequest.current) setLoadError(String(error))
    }).finally(() => {
      if (!cancelled && request === loadRequest.current) setLoading(false)
    })
    return () => { cancelled = true }
  }, [tasks, version])

  const addGroup = async (event: FormEvent) => {
    event.preventDefault()
    if (!groupName.trim() || loading || loadError || adding.current) return
    adding.current = true
    setAddingGroup(true)
    setError(null)
    try {
      const group = await invoke<TaskGroup>("create_task_group", { name: groupName.trim() })
      setGroups(current => [...current, group])
      setVersion(value => value + 1)
      setGroupName("")
    } catch (error) {
      setError(String(error))
    } finally {
      adding.current = false
      setAddingGroup(false)
    }
  }

  const toggleGroup = async (group: TaskGroup) => {
    if (pendingGroups.current.has(group.id)) return
    pendingGroups.current.add(group.id)
    setBusyGroups([...pendingGroups.current])
    setError(null)
    const isCollapsed = !group.isCollapsed
    setGroups(current => current.map(value => value.id === group.id ? { ...value, isCollapsed } : value))
    try {
      await invoke("set_task_group_collapsed", { groupId: group.id, isCollapsed })
      setGroups(current => current.map(value => value.id === group.id ? { ...value, isCollapsed } : value))
      setVersion(value => value + 1)
    } catch (error) {
      setGroups(current => current.map(value => value.id === group.id ? { ...value, isCollapsed: group.isCollapsed } : value))
      setError(String(error))
    } finally {
      pendingGroups.current.delete(group.id)
      setBusyGroups([...pendingGroups.current])
    }
  }

  const deleteGroup = async (groupId: number) => {
    if (pendingGroups.current.has(groupId)) return
    pendingGroups.current.add(groupId)
    setBusyGroups([...pendingGroups.current])
    setError(null)
    try {
      await invoke("delete_task_group", { groupId })
      setGroups(current => current.filter(group => group.id !== groupId))
      setVersion(value => value + 1)
    } catch (error) {
      setError(String(error))
    } finally {
      pendingGroups.current.delete(groupId)
      setBusyGroups([...pendingGroups.current])
    }
  }

  return <div id="groupsScreen">
    <UnsortedTasks />
    <section className="taskGroupsBlock" aria-labelledby="groups-heading">
      <h2 id="groups-heading" className="groupsHeading">Groups</h2>
      <form className="groupCreate" onSubmit={event => { void addGroup(event) }}>
        <input aria-label="New group name" placeholder="New group…" value={groupName} disabled={addingGroup}
          onChange={event => setGroupName(event.target.value)} />
        <button type="submit" className="taskButton" aria-label="Create group" title="Create group"
          disabled={loading || !!loadError || addingGroup || !groupName.trim()}><Plus size={16} aria-hidden="true" /></button>
      </form>
      {loading && <div className="sidebarMessage" role="status">Loading groups…</div>}
      {loadError && <div className="sidebarMessage isError" role="alert">{loadError}
        <button type="button" className="taskButton" onClick={() => setVersion(value => value + 1)}>Retry</button>
      </div>}
      {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
      {selectionError && <div className="sidebarMessage isError" role="alert">{selectionError}</div>}
      {!loading && !loadError && groups.map(group => <section className="taskGroup" key={group.id}>
        <h3 className="taskGroupHeading">
          <button type="button" className="taskGroupToggle" aria-expanded={!group.isCollapsed}
            aria-controls={`task-group-${group.id}`} disabled={busyGroups.includes(group.id)}
            onClick={() => { void toggleGroup(group) }}>
            {group.isCollapsed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
            <span className="taskGroupName">{group.name}</span><span className="taskGroupCount">{group.tasks.length}</span>
          </button>
          <button type="button" className="attachmentIconButton isDanger taskGroupDelete"
            title="Delete group (tasks are kept)" aria-label={`Delete group: ${group.name}`}
            disabled={busyGroups.includes(group.id)} onClick={() => { void deleteGroup(group.id) }}>
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </h3>
        <div id={`task-group-${group.id}`} hidden={group.isCollapsed}>
          {group.tasks.length > 0 && <ul className="groupTaskList" aria-label={`${group.name} tasks`}>
            {group.tasks.map(task => <li key={task.id}>
              <button type="button" className="groupTaskLink" title={task.name}
                disabled={selectingTaskId === task.id} aria-busy={selectingTaskId === task.id}
                onClick={() => { void selectTask(task.id) }}>{task.name}</button>
            </li>)}
          </ul>}
        </div>
      </section>)}
    </section>
  </div>
}
