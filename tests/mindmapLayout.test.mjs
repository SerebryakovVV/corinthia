import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/mindmapLayout.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
}).outputText;
const {
  layoutMindmap, MINDMAP_NODE_WIDTH, MINDMAP_NODE_HEIGHT,
  MINDMAP_EXPANDED_NODE_HEIGHT, MINDMAP_PADDING,
} = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);

const task = (id, parentId = null, position = id) => ({
  id, parentId, position, name: `Task ${id}`, description: null,
  deadline: null, isDone: false, createdAt: 0, hasChildren: false,
});

const overlaps = (left, right) =>
  left.x < right.x + right.width && left.x + left.width > right.x &&
  left.y < right.y + right.height && left.y + left.height > right.y;

function segmentCrossesCard(start, end, node) {
  if (start.x === end.x) {
    return start.x > node.x && start.x < node.x + node.width &&
      Math.max(start.y, end.y) > node.y && Math.min(start.y, end.y) < node.y + node.height;
  }
  return start.y > node.y && start.y < node.y + node.height &&
    Math.max(start.x, end.x) > node.x && Math.min(start.x, end.x) < node.x + node.width;
}

function assertGeometry(layout, rootId) {
  const root = layout.nodes.find(node => node.task.id === rootId);
  assert.equal(root.x + root.width / 2, layout.width / 2, "root horizontally centered");
  assert.equal(root.y + root.height / 2, layout.height / 2, "root vertically centered");
  for (let index = 0; index < layout.nodes.length; index += 1) {
    const node = layout.nodes[index];
    assert.ok(node.x >= MINDMAP_PADDING && node.y >= MINDMAP_PADDING, "positive padded coordinates");
    assert.ok(node.x + node.width <= layout.width - MINDMAP_PADDING, "right padding");
    assert.ok(node.y + node.height <= layout.height - MINDMAP_PADDING, "bottom padding");
    for (const other of layout.nodes.slice(index + 1)) {
      assert.equal(overlaps(node, other), false, `cards ${node.task.id} and ${other.task.id} overlap`);
    }
  }
  for (const edge of layout.edges) {
    assert.ok(edge.path.startsWith("M "));
    assert.ok(edge.points.length >= 2);
    for (let index = 1; index < edge.points.length; index += 1) {
      const start = edge.points[index - 1];
      const end = edge.points[index];
      assert.ok(start.x === end.x || start.y === end.y, `edge ${edge.id} has a diagonal`);
      for (const node of layout.nodes) {
        // Even source/target cards must only be touched at their boundaries.
        assert.equal(segmentCrossesCard(start, end, node), false,
          `edge ${edge.id} passes through card ${node.task.id}`);
      }
    }
  }
}

test("empty data and a missing root return an empty layout", () => {
  const empty = { nodes: [], edges: [], width: 0, height: 0 };
  assert.deepEqual(layoutMindmap([], 1), empty);
  assert.deepEqual(layoutMindmap([task(1)], 20), empty);
});

test("a single card is centered and respects expanded editor dimensions", () => {
  for (const expanded of [null, 1]) {
    const layout = layoutMindmap([task(1)], 1, expanded);
    assert.equal(layout.nodes.length, 1);
    assert.equal(layout.edges.length, 0);
    assert.equal(layout.nodes[0].width, MINDMAP_NODE_WIDTH);
    assert.equal(layout.nodes[0].height,
      expanded ? MINDMAP_EXPANDED_NODE_HEIGHT : MINDMAP_NODE_HEIGHT);
    assertGeometry(layout, 1);
  }
});

test("only the selected subtree appears, in deterministic sibling order", () => {
  const tasks = [task(1), task(2, 1, 2), task(3, 1, 1), task(4, 2),
    task(5, 4), task(6), task(7, 6), task(8, 900)];
  const layout = layoutMindmap(tasks, 1);
  assert.deepEqual(layout.nodes.map(node => node.task.id).sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(layoutMindmap([...tasks].reverse(), 1), layout);
  assert.equal(layout.edges.length, 4);
  const subtree = layoutMindmap(tasks, 2);
  assert.deepEqual(subtree.nodes.map(node => node.task.id).sort(), [2, 4, 5]);
  assertGeometry(layout, 1);
  assertGeometry(subtree, 2);
});

test("equal subtrees spread evenly across all four compass directions", () => {
  const tasks = [task(1)];
  for (let id = 2; id <= 13; id += 1) {
    tasks.push(task(id, 1), task(id + 100, id), task(id + 200, id + 100));
  }
  const layout = layoutMindmap(tasks, 1);
  const counts = { right: 0, down: 0, left: 0, up: 0 };
  const root = layout.nodes[0];
  for (const node of layout.nodes.slice(1)) {
    counts[node.direction] += 1;
    if (node.direction === "right") assert.ok(node.x > root.x + root.width);
    if (node.direction === "left") assert.ok(node.x + node.width < root.x);
    if (node.direction === "down") assert.ok(node.y > root.y + root.height);
    if (node.direction === "up") assert.ok(node.y + node.height < root.y);
  }
  assert.deepEqual(counts, { right: 9, down: 9, left: 9, up: 9 });
  assertGeometry(layout, 1);
});

test("descendant counts balance branches, including uneven sibling sizes", () => {
  const tasks = [task(1)];
  let nextId = 2;
  for (const size of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const branchId = nextId++;
    tasks.push(task(branchId, 1));
    for (let index = 1; index < size; index += 1) tasks.push(task(nextId++, branchId));
  }
  const layout = layoutMindmap(tasks, 1);
  const counts = { right: 0, down: 0, left: 0, up: 0 };
  for (const node of layout.nodes.slice(1)) counts[node.direction] += 1;
  assert.deepEqual(counts, { right: 9, down: 9, left: 9, up: 9 });
  assertGeometry(layout, 1);
});

test("broad, deep and expanded branches have clear orthogonal routes", () => {
  const tasks = [task(1)];
  let nextId = 2;
  for (let branchIndex = 0; branchIndex < 8; branchIndex += 1) {
    const branch = nextId++;
    tasks.push(task(branch, 1));
    for (let childIndex = 0; childIndex < 5; childIndex += 1) {
      const child = nextId++;
      tasks.push(task(child, branch));
      if (childIndex % 2 === 0) {
        tasks.push(task(nextId++, child), task(nextId++, child));
      }
    }
  }
  const collapsed = layoutMindmap(tasks, 1);
  assertGeometry(collapsed, 1);
  // Exercise one expanded card in every arm, plus the root and a deeper node.
  const expandedIds = [1, ...["right", "down", "left", "up"].map(direction =>
    collapsed.nodes.find(node => node.direction === direction).task.id), tasks.at(-1).id];
  for (const expandedId of expandedIds) {
    const layout = layoutMindmap(tasks, 1, expandedId);
    assert.equal(layout.nodes.length, tasks.length);
    assert.equal(layout.nodes.find(node => node.task.id === expandedId).height,
      MINDMAP_EXPANDED_NODE_HEIGHT);
    assertGeometry(layout, 1);
  }
});

test("cycle handling visits every reachable task once", () => {
  const tasks = [task(1, 3), task(2, 1), task(3, 2), task(4, 3), task(8, 9), task(9, 8)];
  const layout = layoutMindmap(tasks, 1);
  assert.deepEqual(layout.nodes.map(node => node.task.id).sort(), [1, 2, 3, 4]);
  assert.equal(layout.edges.length, 3);
  assertGeometry(layout, 1);
});

test("very deep subtrees have no recursion limit or arbitrary depth cutoff", () => {
  const tasks = Array.from({ length: 12_000 }, (_, index) => task(index + 1, index || null));
  const layout = layoutMindmap(tasks, 1, 6000);
  assert.equal(layout.nodes.length, tasks.length);
  assert.equal(layout.edges.length, tasks.length - 1);
  assert.ok(layout.nodes.some(node => node.task.id === 12_000));
  assert.ok(Number.isFinite(layout.width) && Number.isFinite(layout.height));
});
