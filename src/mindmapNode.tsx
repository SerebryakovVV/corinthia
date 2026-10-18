import { memo } from "react"
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react"
import { TaskCompletionCheckbox, TaskDetails } from "./activeTaskScreen"
import AddTaskScreen from "./addTaskScreen"
import { formatDeadline } from "./formatDeadline"
import type { MindmapNode as Node } from "./mindmapLayout"
import type { Task } from "./store"

type Props = {
  node: Node, expanded: boolean, draftParent?: Task, loading: boolean, busy: boolean, draftOpen: boolean,
  onOpen: (id: number) => void, onCollapse: () => void, onAdd: (id: number) => void,
  onCancelAdd: () => void, onAdded: () => void, onDeleted: (id: number) => void,
}

export default memo(function MindmapTaskNode({ node, expanded, draftParent, loading, busy, draftOpen,
  onOpen, onCollapse, onAdd, onCancelAdd, onAdded, onDeleted }: Props) {
  const task = node.task
  return <article data-task-id={task.id} aria-label={draftParent ? `New child of ${draftParent.name}` : `Task: ${task.name}`}
    draggable={false} inert={loading} onDragStart={event => event.preventDefault()}
    className={`mindmapNode ${node.direction}${expanded ? " isExpanded" : ""}${task.isDone ? " isDone" : ""}${draftParent ? " isDraft" : ""}`}
    style={{ left: node.x, top: node.y, width: node.width, height: node.height }}>
    <div className="mindmapNodeHeader">
      <span><i aria-hidden="true" />{draftParent ? "New child task" : node.direction === "root" ? "Root task" : "Task"}</span>
      {draftParent ? <button className="attachmentIconButton" type="button" aria-label="Cancel new child task" disabled={busy}
        onClick={onCancelAdd}><X size={16} /></button>
        : expanded && <button type="button" className="attachmentIconButton" aria-label={`Collapse ${task.name}`}
          disabled={busy} title="Collapse details" onClick={onCollapse}><ChevronUp size={16} /></button>}
    </div>
    {draftParent ? <div className="mindmapNodeEditor">
      <AddTaskScreen parent={draftParent} autoFocus={false} onCancel={onCancelAdd} onAdded={onAdded} />
    </div> : expanded ? <div className="mindmapNodeEditor">
      <TaskDetails task={task} embedded onDeleted={() => onDeleted(task.id)} />
      <button className="taskButton mindmapAddChild" type="button" disabled={busy || draftOpen} onClick={() => onAdd(task.id)}>
        <Plus size={14} aria-hidden="true" />Add child task
      </button>
    </div> : <>
      <button type="button" className="mindmapNodeName" title={task.name} aria-label={`Edit task ${task.name}`}
        disabled={busy} onClick={() => onOpen(task.id)}>{task.name}</button>
      <p className={`mindmapNodeDescription${task.description ? "" : " isEmpty"}`} title={task.description ?? undefined}>
        {task.description || "No description"}
      </p>
      <div className="mindmapNodeMeta">
        <TaskCompletionCheckbox taskId={task.id} isDone={task.isDone} />
        {task.deadline !== null && <span className="mindmapDeadline" title={formatDeadline(task.deadline)}>{formatDeadline(task.deadline)}</span>}
      </div>
      <div className="mindmapNodeActions">
        <button type="button" className="taskButton" aria-label={`Details and attachments for ${task.name}`} aria-expanded={false}
          disabled={busy} onClick={() => onOpen(task.id)}><ChevronDown size={14} aria-hidden="true" />Details & attachments</button>
        <button type="button" className="taskButton" aria-label={`Add child to ${task.name}`} title="Add child task"
          disabled={busy || draftOpen} onClick={() => onAdd(task.id)}><Plus size={15} /></button>
      </div>
    </>}
  </article>
})
