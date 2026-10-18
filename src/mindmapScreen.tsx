import { invoke } from "@tauri-apps/api/core"
import { ArrowLeft, Focus, Maximize, Minus, Network, Plus, RotateCw } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { MindmapLayout } from "./mindmapLayout"
import MindmapTaskNode from "./mindmapNode"
import { DraftNode, expandMindmapScene, makeDraftNode, nodeBounds, reconcileMindmapScene, sceneBounds, withDraftNode } from "./mindmapScene"
import { useAnimatedMindmapScene } from "./useAnimatedMindmapScene"
import { useMindmapCamera } from "./useMindmapCamera"
import { Task, useMainStore } from "./store"
import { TaskEditorActivityProvider } from "./taskEditorActivity"
import "./mindmap.css"

const EMPTY_SCENE: MindmapLayout = { nodes: [], edges: [], width: 0, height: 0 }

export default function MindmapScreen({ rootId }: { rootId: number }) {
  const tasks = useMainStore(state => state.mindmapTasks)
  const closeMindmap = useMainStore(state => state.closeMindmap)
  const [base, setBase] = useState<MindmapLayout>(EMPTY_SCENE)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [draft, setDraft] = useState<DraftNode | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [editorBusy, setEditorBusy] = useState(false)
  const pendingAddition = useRef<DraftNode | null>(null)
  const revealDraft = useRef(false)

  const hydrated = useMemo(() => {
    const byId = new Map(tasks.map(task => [task.id, task]))
    return { ...base, nodes: base.nodes.filter(n => byId.has(n.task.id)).map(n => ({ ...n, task: byId.get(n.task.id)! })) }
  }, [base, tasks])
  const target = useMemo(() => expandMindmapScene(withDraftNode(hydrated, draft), expandedId), [hydrated, expandedId, draft])
  const scene = useAnimatedMindmapScene(target)
  const bounds = useMemo(() => sceneBounds(target.nodes), [target])
  const camera = useMindmapCamera(bounds, target.nodes.length > 0)
  const root = tasks.find(task => task.id === rootId)
  const completedCount = tasks.filter(task => task.isDone).length
  const draftParent = tasks.find(task => task.id === draft?.parentId)

  useLayoutEffect(() => {
    if (!draft || !revealDraft.current) return
    revealDraft.current = false
    // The camera must see the new map bounds before revealing the extra card.
    const newNode = target.nodes.find(n => n.task.id === draft.node.task.id)!
    camera.focus(sceneBounds(target.nodes.filter(n => n.task.id === draft.parentId || n.task.id === newNode.task.id)), true, nodeBounds(newNode))
  }, [draft, target, camera.focus])

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setError(null)
    void invoke<Task[]>("get_task_subtree", { taskId: rootId }).then(result => {
      if (cancelled) return
      if (!result.some(task => task.id === rootId)) throw new Error("This task no longer exists.")
      const placement = pendingAddition.current
      setBase(previous => reconcileMindmapScene(previous, result, rootId, placement))
      useMainStore.getState().setMindmapTasks(result)
      if (placement) { setDraft(null); pendingAddition.current = null }
    }).catch(reason => {
      if (!cancelled) setError(String(reason))
    }).finally(() => {
      if (!cancelled) setIsLoading(false)
    })
    return () => { cancelled = true }
  }, [rootId, reload])

  const openNode = useCallback((taskId: number) => {
    if (!editorBusy && !isLoading) setExpandedId(taskId)
  }, [editorBusy, isLoading])
  const collapseNode = useCallback(() => {
    if (!editorBusy) setExpandedId(null)
  }, [editorBusy])

  const startAdd = useCallback((parentId: number) => {
    if (editorBusy || isLoading || draft) return
    const next = makeDraftNode(target, parentId, hydrated.nodes)
    revealDraft.current = true
    setDraft(next)
  }, [editorBusy, isLoading, draft, target, hydrated])
  const cancelAdd = useCallback(() => {
    if (!editorBusy && !pendingAddition.current) setDraft(null)
  }, [editorBusy])
  const added = useCallback(() => {
    pendingAddition.current = draft ? { ...draft, node: target.nodes.find(n => n.task.id === draft.node.task.id)! } : null
    setIsLoading(true)
    setReload(value => value + 1)
  }, [draft, target])

  const deleted = useCallback((taskId: number) => {
    if (taskId === rootId) { closeMindmap(); return }
    const currentTasks = useMainStore.getState().mindmapTasks
    const removedTask = currentTasks.find(task => task.id === taskId)
    const removed = new Set([taskId])
    const children = new Map<number, number[]>()
    for (const task of currentTasks) {
      if (task.parentId === null) continue
      const siblings = children.get(task.parentId) ?? []
      siblings.push(task.id); children.set(task.parentId, siblings)
    }
    const queue = [taskId]
    for (let index = 0; index < queue.length; index++) {
      for (const child of children.get(queue[index]) ?? []) {
        if (!removed.has(child)) { removed.add(child); queue.push(child) }
      }
    }
    const remaining = currentTasks.filter(task => !removed.has(task.id)).map(task => ({ ...task,
      position: removedTask && task.parentId === removedTask.parentId && task.position > removedTask.position ? task.position - 1 : task.position,
      hasChildren: (children.get(task.id) ?? []).some(id => !removed.has(id)),
    }))
    useMainStore.getState().setMindmapTasks(remaining)
    setBase(previous => reconcileMindmapScene(previous, remaining, rootId))
    if (draft && removed.has(draft.parentId)) setDraft(null)
    setExpandedId(null)
    setIsLoading(true)
    setReload(value => value + 1)
  }, [rootId, closeMindmap, draft])

  const jumpTo = (taskId: number) => {
    if (editorBusy || isLoading) return
    openNode(taskId)
    const next = expandMindmapScene(withDraftNode(hydrated, draft), taskId).nodes.find(n => n.task.id === taskId)
    if (next) camera.focus(nodeBounds(next), true)
  }

  return <TaskEditorActivityProvider onBusyChange={setEditorBusy}><main className="mindmapScreen" aria-label="Task subtree mindmap">
    <header className="mindmapToolbar">
      <button type="button" className="taskButton mindmapBack" disabled={editorBusy} onClick={closeMindmap}>
        <ArrowLeft size={16} aria-hidden="true" />Back to tasks
      </button>
      <div className="mindmapHeading">
        <div><Network size={16} aria-hidden="true" /><h1>{root?.name ?? "Task mindmap"}</h1></div>
        <span>{tasks.length} {tasks.length === 1 ? "task" : "tasks"} · {completedCount} completed</span>
      </div>
      <div className="mindmapControls" aria-label="Mindmap controls">
        <select className="mindmapJump" aria-label="Jump to task" value="" disabled={!tasks.length || isLoading || editorBusy}
          onChange={event => jumpTo(Number(event.target.value))}>
          <option value="" disabled>Jump to task…</option>
          {tasks.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
        </select>
        <button type="button" className="taskButton" aria-label="Zoom out" title="Zoom out" onClick={() => camera.changeZoom(1 / 1.25)}><Minus size={15} /></button>
        <button type="button" className="taskButton mindmapZoom" aria-label="Reset zoom to 100 percent" title="Reset zoom" onClick={() => camera.changeZoom(1, true)}>{Math.round(camera.zoom * 100)}%</button>
        <button type="button" className="taskButton" aria-label="Zoom in" title="Zoom in" onClick={() => camera.changeZoom(1.25)}><Plus size={15} /></button>
        <button type="button" className="taskButton" onClick={() => camera.fit()} disabled={!tasks.length} title="Fit all tasks"><Maximize size={15} aria-hidden="true" />Fit</button>
        <button type="button" className="taskButton" aria-label="Center root task" title="Center root task" disabled={!tasks.length}
          onClick={() => { const node = target.nodes.find(n => n.task.id === rootId); if (node) camera.focus(nodeBounds(node), true) }}><Focus size={16} /></button>
        <button type="button" className="taskButton" aria-label="Reload mindmap" title="Reload mindmap" disabled={isLoading || editorBusy || expandedId !== null || !!draft}
          onClick={() => setReload(value => value + 1)}><RotateCw size={15} /></button>
      </div>
    </header>
    <div className={`mindmapViewport${camera.isPanning ? " isPanning" : ""}`} ref={camera.viewport} tabIndex={0}
      aria-label="Mindmap canvas. Drag the background to pan. Scroll to zoom."
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        if (event.key === "+" || event.key === "=") { event.preventDefault(); camera.changeZoom(1.25) }
        if (event.key === "-") { event.preventDefault(); camera.changeZoom(1 / 1.25) }
        if (event.key.toLowerCase() === "f") { event.preventDefault(); camera.fit() }
        const panKeys: Record<string, [number, number]> = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }
        if (panKeys[event.key]) { event.preventDefault(); camera.panBy(...panKeys[event.key]) }
        if (event.key === "Escape" && !editorBusy) {
          if (draft) cancelAdd()
          else if (expandedId !== null) collapseNode()
          else closeMindmap()
        }
      }}
      onPointerDown={camera.onPointerDown} onPointerMove={camera.onPointerMove}
      onPointerUp={camera.endPan} onPointerCancel={camera.endPan} onLostPointerCapture={camera.endPan}>
      {(error || isLoading) && <div className="mindmapNotices" onPointerDown={event => event.stopPropagation()}>
        {error && <div className="mindmapNotice isError" role="alert">{error}
          <button className="taskButton" type="button" disabled={isLoading || editorBusy}
            onClick={() => setReload(value => value + 1)}>Retry</button>
        </div>}
        {isLoading && <div className="mindmapNotice" role="status">Loading subtree…</div>}
      </div>}
      <div className="mindmapCanvas" ref={camera.canvas}>
        <svg className="mindmapEdges" width="1" height="1" aria-hidden="true">
          {scene.edges.map(edge => <path key={edge.id} d={edge.path} className={edge.to === draft?.node.task.id ? "isDraft" : undefined} />)}
        </svg>
        {scene.nodes.map(node => <MindmapTaskNode key={node.task.id} node={node}
          expanded={expandedId === node.task.id} draftParent={node.task.id === draft?.node.task.id ? draftParent : undefined}
          loading={isLoading || (!!pendingAddition.current && node.task.id === draft?.node.task.id)} busy={editorBusy} draftOpen={!!draft}
          onOpen={openNode} onCollapse={collapseNode} onAdd={startAdd} onCancelAdd={cancelAdd} onAdded={added} onDeleted={deleted} />)}
      </div>
    </div>
    <div className="mindmapHint">Drag the background to pan <span>·</span> Scroll to zoom <span>·</span> Scroll inside an open card to read its details</div>
  </main></TaskEditorActivityProvider>
}
