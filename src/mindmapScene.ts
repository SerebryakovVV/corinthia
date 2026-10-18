import { layoutMindmap, MINDMAP_EXPANDED_NODE_HEIGHT, MINDMAP_NODE_HEIGHT, MINDMAP_NODE_WIDTH,
  MindmapDirection, MindmapEdge, MindmapLayout, MindmapNode, MindmapPoint } from "./mindmapLayout"
import type { MapBounds } from "./mindmapCamera"
import type { Task } from "./store"

export type DraftNode = { parentId: number, node: MindmapNode }
const GAP = 36
const ROUTE_GAP = 20

export function nodeBounds(node: MindmapNode): MapBounds {
  return { left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height }
}

export function sceneBounds(nodes: readonly MindmapNode[]): MapBounds {
  if (!nodes.length) return { left: 0, top: 0, right: 320, bottom: 208 }
  return nodes.reduce((bounds, node) => ({ left: Math.min(bounds.left, node.x), top: Math.min(bounds.top, node.y),
    right: Math.max(bounds.right, node.x + node.width), bottom: Math.max(bounds.bottom, node.y + node.height) }), nodeBounds(nodes[0]))
}

const overlaps = (a: MindmapNode, b: MindmapNode, gap = 0) =>
  a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
  a.y < b.y + b.height + gap && a.y + a.height + gap > b.y
const sameRect = (a: MindmapNode, b: MindmapNode) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

export function clearMindmapPath(points: readonly MindmapPoint[], nodes: readonly MindmapNode[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (a.x !== b.x && a.y !== b.y) return false
    for (const node of nodes) {
      if (a.x === b.x ? a.x > node.x && a.x < node.x + node.width &&
        Math.max(a.y, b.y) > node.y && Math.min(a.y, b.y) < node.y + node.height
        : a.y > node.y && a.y < node.y + node.height &&
        Math.max(a.x, b.x) > node.x && Math.min(a.x, b.x) < node.x + node.width) return false
    }
  }
  return true
}

function simplify(points: MindmapPoint[]) {
  const result: MindmapPoint[] = []
  for (const p of points) {
    const last = result[result.length - 1]
    if (last && p.x === last.x && p.y === last.y) continue
    while (result.length > 1) {
      const a = result[result.length - 2], b = result[result.length - 1]
      if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) result.pop()
      else break
    }
    result.push(p)
  }
  return result
}

const pathLength = (points: MindmapPoint[]) => points.slice(1).reduce((length, p, i) =>
  length + Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y), 0)

type Side = "left" | "right" | "up" | "down"
function sideOf(point: MindmapPoint, node: MindmapNode): Side {
  if (point.x === node.x) return "left"
  if (point.x === node.x + node.width) return "right"
  return point.y === node.y ? "up" : "down"
}
function port(node: MindmapNode, side: Side): MindmapPoint {
  // Horizontal ports stay at the compact card's center while its editor unfolds.
  const y = node.direction === "up" ? node.y + node.height - MINDMAP_NODE_HEIGHT / 2 : node.y + MINDMAP_NODE_HEIGHT / 2
  if (side === "left" || side === "right") return { x: node.x + (side === "right" ? node.width : 0), y }
  return { x: node.x + node.width / 2, y: node.y + (side === "down" ? node.height : 0) }
}
function outside(point: MindmapPoint, side: Side): MindmapPoint {
  return { x: point.x + (side === "left" ? -ROUTE_GAP : side === "right" ? ROUTE_GAP : 0),
    y: point.y + (side === "up" ? -ROUTE_GAP : side === "down" ? ROUTE_GAP : 0) }
}

/** A small visibility grid is only needed when a card blocks the usual elbow. */
function gridRoute(start: MindmapPoint, end: MindmapPoint, nodes: readonly MindmapNode[]): MindmapPoint[] {
  for (const padding of [400, 1000, 2400]) {
    const area = { left: Math.min(start.x, end.x) - padding, right: Math.max(start.x, end.x) + padding,
      top: Math.min(start.y, end.y) - padding, bottom: Math.max(start.y, end.y) + padding }
    const local = nodes.filter(n => n.x < area.right && n.x + n.width > area.left && n.y < area.bottom && n.y + n.height > area.top)
    const xs = [...new Set([start.x, end.x, area.left, area.right, ...local.flatMap(n => [n.x - ROUTE_GAP, n.x + n.width + ROUTE_GAP])])].sort((a, b) => a - b)
    const ys = [...new Set([start.y, end.y, area.top, area.bottom, ...local.flatMap(n => [n.y - ROUTE_GAP, n.y + n.height + ROUTE_GAP])])].sort((a, b) => a - b)
    const width = xs.length
    const point = (id: number) => ({ x: xs[id % width], y: ys[Math.floor(id / width)] })
    const first = ys.indexOf(start.y) * width + xs.indexOf(start.x)
    const goal = ys.indexOf(end.y) * width + xs.indexOf(end.x)
    const distances = new Map([[first, 0]])
    const previous = new Map<number, number>()
    const visited = new Set<number>()
    const heap: { id: number, score: number }[] = []
    const push = (entry: { id: number, score: number }) => {
      heap.push(entry)
      let i = heap.length - 1
      while (i > 0) {
        const parent = (i - 1) >> 1
        if (heap[parent].score <= entry.score) break
        heap[i] = heap[parent]; i = parent
      }
      heap[i] = entry
    }
    const pop = () => {
      const first = heap[0], last = heap.pop()!
      if (heap.length) {
        let i = 0
        while (i * 2 + 1 < heap.length) {
          let child = i * 2 + 1
          if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++
          if (heap[child].score >= last.score) break
          heap[i] = heap[child]; i = child
        }
        heap[i] = last
      }
      return first.id
    }
    push({ id: first, score: 0 })
    while (heap.length) {
      const id = pop()
      if (visited.has(id)) continue
      if (id === goal) {
        const route = [point(id)]
        let next = id
        while (previous.has(next)) { next = previous.get(next)!; route.push(point(next)) }
        route.reverse()
        if (clearMindmapPath(route, nodes)) return simplify(route)
        break
      }
      visited.add(id)
      const x = id % width, y = Math.floor(id / width), a = point(id)
      const neighbors = [x > 0 ? id - 1 : -1, x + 1 < width ? id + 1 : -1,
        y > 0 ? id - width : -1, y + 1 < ys.length ? id + width : -1]
      for (const neighbor of neighbors) {
        if (neighbor < 0 || visited.has(neighbor)) continue
        const b = point(neighbor)
        const distance = distances.get(id)! + Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
        if (distance >= (distances.get(neighbor) ?? Infinity) || !clearMindmapPath([a, b], local)) continue
        distances.set(neighbor, distance); previous.set(neighbor, id)
        push({ id: neighbor, score: distance + Math.abs(b.x - end.x) + Math.abs(b.y - end.y) })
      }
    }
  }
  return []
}

function route(from: MindmapNode, to: MindmapNode, fromSide: Side, toSide: Side, nodes: readonly MindmapNode[]) {
  const a = port(from, fromSide), b = port(to, toSide)
  const start = outside(a, fromSide), end = outside(b, toSide)
  const candidates = [
    [a, start, { x: end.x, y: start.y }, end, b],
    [a, start, { x: start.x, y: end.y }, end, b],
    [a, start, { x: (start.x + end.x) / 2, y: start.y }, { x: (start.x + end.x) / 2, y: end.y }, end, b],
    [a, start, { x: start.x, y: (start.y + end.y) / 2 }, { x: end.x, y: (start.y + end.y) / 2 }, end, b],
  ]
  for (const candidate of candidates.sort((a, b) => pathLength(a) - pathLength(b))) {
    if (clearMindmapPath(candidate, nodes)) return simplify(candidate)
  }
  const detour = gridRoute(start, end, nodes)
  return detour.length ? simplify([a, ...detour, b]) : []
}

function edgeWithPoints(edge: MindmapEdge, points: MindmapPoint[]): MindmapEdge {
  return { ...edge, points, path: points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ") }
}

export function connectMindmapNodes(reference: MindmapLayout, nodes: MindmapNode[]): MindmapEdge[] {
  const originals = new Map(reference.nodes.map(n => [n.task.id, n]))
  const byId = new Map(nodes.map(n => [n.task.id, n]))
  const changed = nodes.filter(n => !originals.has(n.task.id) || !sameRect(n, originals.get(n.task.id)!))
  return reference.edges.flatMap(edge => {
    const from = byId.get(edge.from), to = byId.get(edge.to)
    const oldFrom = originals.get(edge.from), oldTo = originals.get(edge.to)
    if (!from || !to || !oldFrom || !oldTo) return []
    if (sameRect(from, oldFrom) && sameRect(to, oldTo) && clearMindmapPath(edge.points, changed)) return [edge]
    return [edgeWithPoints(edge, route(from, to, sideOf(edge.points[0], oldFrom),
      sideOf(edge.points[edge.points.length - 1], oldTo), nodes))]
  })
}

function childDirection(parent: MindmapNode, nodes: readonly MindmapNode[]): MindmapDirection {
  if (parent.direction !== "root") return parent.direction
  const directions: MindmapDirection[] = ["right", "down", "left", "up"]
  return directions.reduce((best, direction) => nodes.filter(n => n.direction === direction).length <
    nodes.filter(n => n.direction === best).length ? direction : best)
}

function placeChild(parent: MindmapNode, task: Task, nodes: readonly MindmapNode[], height: number): MindmapNode {
  const direction = childDirection(parent, nodes)
  const horizontal = direction === "left" || direction === "right"
  const origin = { x: horizontal ? (direction === "right" ? parent.x + parent.width + 96 : parent.x - MINDMAP_NODE_WIDTH - 96) : parent.x,
    y: horizontal ? parent.y : (direction === "down" ? parent.y + parent.height + 96 : parent.y - height - 96) }
  // Share the existing child corridor, which can be wider around the root.
  const siblings = nodes.filter(n => n.task.parentId === parent.task.id && n.direction === direction)
  if (siblings.length) {
    if (direction === "right") origin.x = Math.max(origin.x, Math.min(...siblings.map(n => n.x)))
    if (direction === "left") origin.x = Math.min(origin.x, Math.max(...siblings.map(n => n.x)))
    if (direction === "down") origin.y = Math.max(origin.y, Math.min(...siblings.map(n => n.y)))
    if (direction === "up") origin.y = Math.min(origin.y, Math.max(...siblings.map(n => n.y + n.height)) - height)
  }
  const start = horizontal ? origin.y : origin.x
  const positions = [...new Set([start, ...nodes.flatMap(n => horizontal
    ? [n.y - height - GAP, n.y + n.height + GAP]
    : [n.x - MINDMAP_NODE_WIDTH - GAP, n.x + n.width + GAP])])]
    .sort((a, b) => Math.abs(a - start) - Math.abs(b - start) || b - a)
  // Candidate boundaries include the space beyond all cards, so one always fits.
  const candidates = positions.map(position => ({ task, direction, x: horizontal ? origin.x : position,
    y: horizontal ? position : origin.y, width: MINDMAP_NODE_WIDTH, height }))
  return candidates.find(candidate => !nodes.some(n => overlaps(candidate, n, GAP)))!
}

function childEdge(parent: MindmapNode, child: MindmapNode, nodes: MindmapNode[]): MindmapEdge {
  const direction = child.direction === "root" ? "right" : child.direction
  const opposite: Record<Side, Side> = { left: "right", right: "left", up: "down", down: "up" }
  const points = route(parent, child, direction, opposite[direction], nodes)
  return edgeWithPoints({ id: `${parent.task.id}-${child.task.id}`, from: parent.task.id, to: child.task.id, points: [], path: "" }, points)
}

/** Persist existing coordinates when children are added or removed. */
export function reconcileMindmapScene(previous: MindmapLayout | null, tasks: Task[], rootId: number, draft?: DraftNode | null): MindmapLayout {
  if (!previous?.nodes.length) return layoutMindmap(tasks, rootId)
  const byId = new Map(tasks.map(t => [t.id, t]))
  const nodes = previous.nodes.filter(n => byId.has(n.task.id)).map(n => ({ ...n, task: byId.get(n.task.id)! }))
  const present = new Set(nodes.map(n => n.task.id))
  const pending = tasks.filter(t => !present.has(t.id))
  const edges = previous.edges.filter(e => present.has(e.from) && present.has(e.to))
  while (pending.length) {
    const index = pending.findIndex(t => present.has(t.parentId!))
    if (index < 0) break
    const task = pending.splice(index, 1)[0]
    const parent = nodes.find(n => n.task.id === task.parentId)!
    const node = draft && task.parentId === draft.parentId
      ? { ...draft.node, task, height: MINDMAP_NODE_HEIGHT }
      : placeChild(parent, task, nodes, MINDMAP_NODE_HEIGHT)
    nodes.push(node); present.add(task.id)
    edges.push(childEdge(parent, node, nodes))
    draft = null
  }
  // New cards can occupy an old connector's route, so validate retained edges too.
  const routed = edges.map(edge => {
    if (clearMindmapPath(edge.points, nodes)) return edge
    const from = nodes.find(n => n.task.id === edge.from)!, to = nodes.find(n => n.task.id === edge.to)!
    return edgeWithPoints(edge, route(from, to, sideOf(edge.points[0], from), sideOf(edge.points[edge.points.length - 1], to), nodes))
  })
  return { ...previous, nodes, edges: routed }
}

export function makeDraftNode(scene: MindmapLayout, parentId: number, reserved: readonly MindmapNode[] = []): DraftNode {
  const parent = scene.nodes.find(n => n.task.id === parentId)!
  const id = Math.min(0, ...scene.nodes.map(n => n.task.id)) - 1
  const task: Task = { id, parentId, name: "New child task", description: "", deadline: null, isDone: false,
    createdAt: 0, position: 0, hasChildren: false }
  return { parentId, node: placeChild(parent, task, [...scene.nodes, ...reserved], MINDMAP_EXPANDED_NODE_HEIGHT) }
}

export function withDraftNode(scene: MindmapLayout, draft: DraftNode | null): MindmapLayout {
  if (!draft) return scene
  const parent = scene.nodes.find(n => n.task.id === draft.parentId)
  if (!parent) return scene
  const nodes = [...scene.nodes, draft.node]
  const edge = childEdge(parent, draft.node, nodes)
  // Keep an explicit parent connection even if an editor is open on that parent.
  const edges = scene.edges.map(e => clearMindmapPath(e.points, [draft.node]) ? e
    : childEdge(nodes.find(n => n.task.id === e.from)!, nodes.find(n => n.task.id === e.to)!, nodes))
  return { ...scene, nodes, edges: [...edges, edge] }
}

/** Unfold one card in place; move only cards obstructing its growth. */
export function expandMindmapScene(scene: MindmapLayout, expandedId: number | null): MindmapLayout {
  const nodes = scene.nodes.map(n => ({ ...n }))
  const expanded = nodes.find(n => n.task.id === expandedId)
  if (!expanded) return scene
  const up = expanded.direction === "up"
  if (up) expanded.y -= MINDMAP_EXPANDED_NODE_HEIGHT - expanded.height
  expanded.height = MINDMAP_EXPANDED_NODE_HEIGHT
  const queue = [expanded]
  for (let i = 0; i < queue.length; i++) {
    const blocker = queue[i]
    for (const node of nodes) {
      if (node === blocker || node === expanded || !overlaps(blocker, node, 24)) continue
      node.y = up ? blocker.y - node.height - GAP : blocker.y + blocker.height + GAP
      queue.push(node)
    }
  }
  return { ...scene, nodes, edges: connectMindmapNodes(scene, nodes) }
}
