import type { Task } from "./store";

export const MINDMAP_NODE_WIDTH = 320;
export const MINDMAP_NODE_HEIGHT = 208;
export const MINDMAP_EXPANDED_NODE_HEIGHT = 620;
export const MINDMAP_PADDING = 80;

const LEVEL_GAP = 96;
const SIBLING_GAP = 36;
const DIRECTIONS = ["right", "down", "left", "up"] as const;

export type MindmapDirection = typeof DIRECTIONS[number];
export type MindmapPoint = { x: number; y: number };
export type MindmapNode = {
  task: Task;
  x: number;
  y: number;
  width: number;
  height: number;
  direction: MindmapDirection | "root";
};
export type MindmapEdge = {
  id: string;
  from: number;
  to: number;
  points: MindmapPoint[];
  path: string;
};
export type MindmapLayout = {
  nodes: MindmapNode[];
  edges: MindmapEdge[];
  width: number;
  height: number;
};

type Branch = {
  task: Task;
  children: Branch[];
  size: number;
  horizontalSpan: number;
  verticalSpan: number;
};

type Arm = {
  direction: MindmapDirection;
  branches: Branch[];
  weight: number;
  span: number;
};

const compareTasks = (left: Task, right: Task) =>
  left.position - right.position || left.id - right.id;

/**
 * Build a read-only compass map. Coordinates describe the cards' top-left corners.
 * Each arm has its own empty routing corridors between generations. Horizontal
 * arms start outside the full width of the vertical arms, so even broad or tall
 * subtrees cannot collide across quadrants. Traversals are iterative so long
 * chains are not limited by the JavaScript call stack.
 */
export function layoutMindmap(
  tasks: readonly Task[],
  rootId: number,
  expandedId: number | null = null,
): MindmapLayout {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const rootTask = byId.get(rootId);
  if (!rootTask) return { nodes: [], edges: [], width: 0, height: 0 };

  const childrenByParent = new Map<number, Task[]>();
  for (const task of byId.values()) {
    if (task.parentId === null) continue;
    const siblings = childrenByParent.get(task.parentId) ?? [];
    siblings.push(task);
    childrenByParent.set(task.parentId, siblings);
  }
  for (const siblings of childrenByParent.values()) siblings.sort(compareTasks);

  const heightOf = (task: Task) => task.id === expandedId
    ? MINDMAP_EXPANDED_NODE_HEIGHT
    : MINDMAP_NODE_HEIGHT;
  const makeBranch = (task: Task): Branch => ({
    task, children: [], size: 1,
    horizontalSpan: heightOf(task), verticalSpan: MINDMAP_NODE_WIDTH,
  });
  const root = makeBranch(rootTask);
  const traversal = [root];
  const visited = new Set([rootId]);
  for (let index = 0; index < traversal.length; index += 1) {
    const branch = traversal[index];
    for (const child of childrenByParent.get(branch.task.id) ?? []) {
      // Corrupt cyclic data must never duplicate a card or loop indefinitely.
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const childBranch = makeBranch(child);
      branch.children.push(childBranch);
      traversal.push(childBranch);
    }
  }
  for (let index = traversal.length - 1; index >= 0; index -= 1) {
    const branch = traversal[index];
    if (!branch.children.length) continue;
    const gaps = (branch.children.length - 1) * SIBLING_GAP;
    branch.size += branch.children.reduce((sum, child) => sum + child.size, 0);
    branch.horizontalSpan = Math.max(branch.horizontalSpan,
      branch.children.reduce((sum, child) => sum + child.horizontalSpan, gaps));
    branch.verticalSpan = Math.max(branch.verticalSpan,
      branch.children.reduce((sum, child) => sum + child.verticalSpan, gaps));
  }

  const arms: Arm[] = DIRECTIONS.map(direction => ({
    direction, branches: [], weight: 0, span: 0,
  }));
  // Place large branches first to balance actual descendant counts, not merely
  // the number of immediate children. Ordering within each arm stays stable.
  for (const branch of [...root.children].sort((left, right) =>
    right.size - left.size || compareTasks(left.task, right.task))) {
    const arm = arms.reduce((best, candidate) =>
      candidate.weight < best.weight ||
      (candidate.weight === best.weight && candidate.branches.length < best.branches.length)
        ? candidate : best);
    arm.branches.push(branch);
    arm.weight += branch.size;
  }
  for (const arm of arms) {
    arm.branches.sort((left, right) => compareTasks(left.task, right.task));
    const horizontal = arm.direction === "left" || arm.direction === "right";
    arm.span = arm.branches.reduce((sum, branch) =>
      sum + (horizontal ? branch.horizontalSpan : branch.verticalSpan),
    Math.max(0, arm.branches.length - 1) * SIBLING_GAP);
  }

  const rootHeight = heightOf(rootTask);
  const rootNode: MindmapNode = {
    task: rootTask, x: -MINDMAP_NODE_WIDTH / 2, y: -rootHeight / 2,
    width: MINDMAP_NODE_WIDTH, height: rootHeight, direction: "root",
  };
  const nodes = [rootNode];
  const edges: MindmapEdge[] = [];
  const verticalHalfWidth = Math.max(MINDMAP_NODE_WIDTH,
    ...arms.filter(arm => arm.direction === "up" || arm.direction === "down")
      .map(arm => arm.span)) / 2;

  const addEdge = (from: number, to: number, points: MindmapPoint[]) => {
    const distinct = points.filter((point, index) => index === 0 ||
      point.x !== points[index - 1].x || point.y !== points[index - 1].y);
    edges.push({ id: `${from}-${to}`, from, to, points: distinct, path: "" });
  };

  for (const arm of arms) {
    if (!arm.branches.length) continue;
    const horizontal = arm.direction === "right" || arm.direction === "left";
    const positive = arm.direction === "right" || arm.direction === "down";
    const sign = positive ? 1 : -1;
    const spanOf = (branch: Branch) => horizontal ? branch.horizontalSpan : branch.verticalSpan;
    const growthSize = (branch: Branch) => horizontal ? MINDMAP_NODE_WIDTH : heightOf(branch.task);
    const entry = (horizontal ? verticalHalfWidth : rootHeight / 2) + LEVEL_GAP;

    // Align each generation on its leading edge. The largest card at that depth
    // determines the next corridor, including an expanded editor when present.
    const levelSizes: number[] = [];
    const levels = arm.branches.map(branch => ({ branch, depth: 0 }));
    for (let index = 0; index < levels.length; index += 1) {
      const { branch, depth } = levels[index];
      levelSizes[depth] = Math.max(levelSizes[depth] ?? 0, growthSize(branch));
      for (const child of branch.children) levels.push({ branch: child, depth: depth + 1 });
    }
    const levelStarts = [entry];
    for (let depth = 1; depth < levelSizes.length; depth += 1) {
      levelStarts[depth] = levelStarts[depth - 1] + levelSizes[depth - 1] + LEVEL_GAP;
    }

    // Use (growth, breadth) coordinates until the final compass transformation.
    const pointAt = (growth: number, breadth: number): MindmapPoint => horizontal
      ? { x: sign * growth, y: breadth }
      : { x: breadth, y: sign * growth };
    type Placement = { branch: Branch; depth: number; start: number; parent: Branch | null; parentBreadth: number };
    const placements: Placement[] = [];
    let start = -arm.span / 2;
    for (const branch of arm.branches) {
      placements.push({ branch, depth: 0, start, parent: null, parentBreadth: 0 });
      start += spanOf(branch) + SIBLING_GAP;
    }
    for (let index = 0; index < placements.length; index += 1) {
      const placement = placements[index];
      const { branch, depth, parent, parentBreadth } = placement;
      const breadth = placement.start + spanOf(branch) / 2;
      const growth = levelStarts[depth];
      const height = heightOf(branch.task);
      const center = pointAt(growth + growthSize(branch) / 2, breadth);
      nodes.push({
        task: branch.task, x: center.x - MINDMAP_NODE_WIDTH / 2,
        y: center.y - height / 2, width: MINDMAP_NODE_WIDTH, height,
        direction: arm.direction,
      });

      const parentEnd = parent
        ? levelStarts[depth - 1] + growthSize(parent)
        : horizontal ? MINDMAP_NODE_WIDTH / 2 : rootHeight / 2;
      const corridor = growth - LEVEL_GAP / 2;
      addEdge(parent?.task.id ?? rootId, branch.task.id, [
        pointAt(parentEnd, parentBreadth), pointAt(corridor, parentBreadth),
        pointAt(corridor, breadth), pointAt(growth, breadth),
      ]);

      const childrenSpan = branch.children.reduce((sum, child) => sum + spanOf(child),
        Math.max(0, branch.children.length - 1) * SIBLING_GAP);
      let childStart = breadth - childrenSpan / 2;
      for (const child of branch.children) {
        placements.push({
          branch: child, depth: depth + 1, start: childStart,
          parent: branch, parentBreadth: breadth,
        });
        childStart += spanOf(child) + SIBLING_GAP;
      }
    }
  }

  // Symmetric bounds keep the selected task at the exact center of the canvas.
  let halfWidth = MINDMAP_NODE_WIDTH / 2;
  let halfHeight = rootHeight / 2;
  for (const node of nodes) {
    halfWidth = Math.max(halfWidth, Math.abs(node.x), Math.abs(node.x + node.width));
    halfHeight = Math.max(halfHeight, Math.abs(node.y), Math.abs(node.y + node.height));
  }
  const offsetX = halfWidth + MINDMAP_PADDING;
  const offsetY = halfHeight + MINDMAP_PADDING;
  for (const node of nodes) {
    node.x += offsetX;
    node.y += offsetY;
  }
  for (const edge of edges) {
    edge.points = edge.points.map(point => ({ x: point.x + offsetX, y: point.y + offsetY }));
    edge.path = edge.points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  }
  return { nodes, edges, width: offsetX * 2, height: offsetY * 2 };
}
