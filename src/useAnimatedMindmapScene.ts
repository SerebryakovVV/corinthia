import { useLayoutEffect, useRef, useState } from "react"
import { MINDMAP_NODE_HEIGHT, type MindmapLayout } from "./mindmapLayout"
import { connectMindmapNodes } from "./mindmapScene"

export function useAnimatedMindmapScene(target: MindmapLayout) {
  const [scene, setScene] = useState(target)
  const current = useRef(target)
  useLayoutEffect(() => {
    const previous = current.current
    const oldNodes = new Map(previous.nodes.map(n => [n.task.id, n]))
    const oldDraft = previous.nodes.find(n => n.task.id < 0)
    // Saving replaces the draft's ID, but the card still folds down from the form.
    if (oldDraft && !target.nodes.some(n => n.task.id === oldDraft.task.id)) {
      const saved = target.nodes.find(n => !oldNodes.has(n.task.id) && n.task.parentId === oldDraft.task.parentId)
      if (saved) oldNodes.set(saved.task.id, oldDraft)
    }
    if (!previous.nodes.length || matchMedia("(prefers-reduced-motion: reduce)").matches ||
      target.nodes.every(n => { const old = oldNodes.get(n.task.id); return old && old.x === n.x && old.y === n.y && old.height === n.height })) {
      current.current = target
      setScene(target)
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 220)
      const progress = 1 - Math.pow(1 - t, 3)
      const nodes = target.nodes.map(node => {
        const old = oldNodes.get(node.task.id) ?? { ...node, height: Math.min(MINDMAP_NODE_HEIGHT, node.height),
          y: node.direction === "up" ? node.y + Math.max(0, node.height - MINDMAP_NODE_HEIGHT) : node.y }
        return { ...node, x: old.x + (node.x - old.x) * progress, y: old.y + (node.y - old.y) * progress,
          height: old.height + (node.height - old.height) * progress }
      })
      const value = t === 1 ? target : { ...target, nodes, edges: connectMindmapNodes(target, nodes) }
      current.current = value
      setScene(value)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return scene
}
