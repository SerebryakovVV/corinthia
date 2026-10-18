import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function moduleUrl(file, dependencies = {}) {
  let source = ts.transpileModule(await readFile(new URL(`../src/${file}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const [name, url] of Object.entries(dependencies)) source = source.replaceAll(`"./${name}"`, JSON.stringify(url));
  return `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
}
const layoutUrl = await moduleUrl("mindmapLayout");
const { layoutMindmap } = await import(layoutUrl);
const { expandMindmapScene, clearMindmapPath, makeDraftNode, withDraftNode, reconcileMindmapScene, connectMindmapNodes } =
  await import(await moduleUrl("mindmapScene", { mindmapLayout: layoutUrl }));
const { zoomAt, panCamera, clampCamera, fitCamera } = await import(await moduleUrl("mindmapCamera"));

const task = (id, parentId = null) => ({ id, parentId, position: id, name: `Task ${id}`, description: "",
  deadline: null, createdAt: 0, isDone: false, hasChildren: false });
const rect = node => [node.x, node.y, node.width, node.height];
const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
function assertGeometry(scene) {
  for (let i = 0; i < scene.nodes.length; i++) for (const other of scene.nodes.slice(i + 1)) {
    assert.ok(!overlaps(scene.nodes[i], other), `nodes ${scene.nodes[i].task.id} and ${other.task.id} overlap`);
  }
  assert.equal(scene.edges.length, scene.nodes.length - 1);
  for (const edge of scene.edges) {
    assert.ok(edge.points.length >= 2, `edge ${edge.id} disappeared`);
    assert.ok(clearMindmapPath(edge.points, scene.nodes), `edge ${edge.id} crosses a card or is diagonal`);
  }
}
function exampleTree(branchCount = 4) {
  const tasks = [task(1)];
  let next = 2;
  for (let i = 0; i < branchCount; i++) {
    const parent = next++;
    tasks.push(task(parent, 1));
    for (let j = 0; j < 3; j++) {
      const child = next++;
      tasks.push(task(child, parent), task(next++, child));
    }
  }
  return tasks;
}

test("wheel zoom keeps the world point beneath the cursor fixed", () => {
  const camera = { x: -200, y: 135, zoom: 0.6 }, cursor = { x: 850, y: 210 };
  const next = zoomAt(camera, 1.2, cursor);
  assert.equal((cursor.x - next.x) / next.zoom, (cursor.x - camera.x) / camera.zoom);
  assert.equal((cursor.y - next.y) / next.zoom, (cursor.y - camera.y) / camera.zoom);
});

test("outermost cards can be centered with viewport-sized edge space", () => {
  const size = { width: 1000, height: 700 }, bounds = { left: -500, top: -300, right: 2200, bottom: 1800 };
  for (const zoom of [0.1, 0.5, 1.5]) for (const x of [bounds.left, bounds.right]) for (const y of [bounds.top, bounds.bottom]) {
    const camera = { x: size.width / 2 - x * zoom, y: size.height / 2 - y * zoom, zoom };
    assert.deepEqual(clampCamera(camera, size, bounds), camera);
  }
});

test("panning reverses immediately after overshooting every boundary", () => {
  const size = { width: 1000, height: 700 }, bounds = { left: 0, top: 0, right: 2000, bottom: 1600 };
  for (const sign of [-1, 1]) {
    let camera = panCamera({ x: 0, y: 0, zoom: 1 }, sign * 100000, sign * 100000, size, bounds);
    for (let i = 0; i < 10; i++) camera = panCamera(camera, sign * 50, sign * 50, size, bounds);
    const reversed = panCamera(camera, -sign * 7, -sign * 9, size, bounds);
    assert.equal(reversed.x - camera.x, -sign * 7);
    assert.equal(reversed.y - camera.y, -sign * 9);
  }
  assert.ok(fitCamera(size, bounds).zoom <= 1);
});

test("expanding the root preserves its anchor and unrelated arms", () => {
  const base = layoutMindmap(exampleTree(), 1);
  const scene = expandMindmapScene(base, 1);
  assert.deepEqual(rect(scene.nodes[0]), [base.nodes[0].x, base.nodes[0].y, 320, 620]);
  for (const before of base.nodes.filter(n => ["up", "left", "right"].includes(n.direction))) {
    assert.deepEqual(rect(scene.nodes.find(n => n.task.id === before.task.id)), rect(before));
  }
  assertGeometry(scene);
  assert.deepEqual(expandMindmapScene(base, null), base);
});

test("every card can unfold locally without overlaps or obstructed connectors", () => {
  const base = layoutMindmap(exampleTree(8), 1);
  for (const before of base.nodes) {
    const scene = expandMindmapScene(base, before.task.id);
    const after = scene.nodes.find(n => n.task.id === before.task.id);
    assert.equal(after.x, before.x);
    assert.equal(after.direction === "up" ? after.y + after.height : after.y,
      before.direction === "up" ? before.y + before.height : before.y);
    assertGeometry(scene);
  }
});

test("connectors remain orthogonal during intermediate expansion frames", () => {
  const base = layoutMindmap(exampleTree(), 1);
  for (const id of [1, 2, 9, 16, 23]) {
    const target = expandMindmapScene(base, id);
    const original = new Map(base.nodes.map(n => [n.task.id, n]));
    for (const fraction of [0.15, 0.5, 0.85]) {
      const nodes = target.nodes.map(n => {
        const old = original.get(n.task.id);
        return { ...n, x: old.x + (n.x - old.x) * fraction, y: old.y + (n.y - old.y) * fraction,
          height: old.height + (n.height - old.height) * fraction };
      });
      assertGeometry({ nodes, edges: connectMindmapNodes(target, nodes) });
    }
  }
});

test("a connected draft is a separate card and saving keeps existing tasks in place", () => {
  const tasks = exampleTree();
  const base = layoutMindmap(tasks, 1);
  for (const id of [1, 2, 9, 16, 23]) {
    const expanded = expandMindmapScene(base, id);
    const draft = makeDraftNode(expanded, id, base.nodes);
    const withDraft = expandMindmapScene(withDraftNode(base, draft), id);
    for (const before of expanded.nodes) assert.deepEqual(rect(withDraft.nodes.find(n => n.task.id === before.task.id)), rect(before));
    assertGeometry(withDraft);
    const saved = reconcileMindmapScene(base, [...tasks, task(100, id)], 1, draft);
    for (const before of base.nodes) assert.deepEqual(rect(saved.nodes.find(n => n.task.id === before.task.id)), rect(before));
    const added = saved.nodes.find(n => n.task.id === 100);
    assert.equal(added.x, draft.node.x); assert.equal(added.y, draft.node.y);
    assertGeometry(saved);
    assertGeometry(expandMindmapScene(saved, id));
    for (const selected of [null, ...tasks.map(t => t.id)]) {
      assertGeometry(expandMindmapScene(withDraftNode(base, draft), selected));
    }
  }
});

test("uneven trees retain valid geometry through expansion and repeated additions", () => {
  let seed = 71;
  const random = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
  for (let sample = 0; sample < 8; sample++) {
    const tasks = [task(1)];
    for (let id = 2; id <= 45; id++) tasks.push(task(id, random(id - 1) + 1));
    let base = layoutMindmap(tasks, 1);
    for (const selected of tasks) assertGeometry(expandMindmapScene(base, selected.id));
    for (let id = 46; id <= 51; id++) {
      const parentId = random(id - 1) + 1;
      const expanded = expandMindmapScene(base, parentId);
      const draft = makeDraftNode(expanded, parentId, base.nodes);
      const target = expandMindmapScene(withDraftNode(base, draft), parentId);
      assertGeometry(target);
      tasks.push(task(id, parentId));
      base = reconcileMindmapScene(base, tasks, 1, { ...draft, node: target.nodes.find(n => n.task.id === draft.node.task.id) });
      assertGeometry(base);
    }
  }
});

test("removing a subtree preserves the remaining node positions", () => {
  const tasks = exampleTree();
  const base = layoutMindmap(tasks, 1);
  const kept = tasks.filter(t => t.id < 2 || t.id > 8);
  const scene = reconcileMindmapScene(base, kept, 1);
  for (const node of scene.nodes) assert.deepEqual(rect(node), rect(base.nodes.find(n => n.task.id === node.task.id)));
  assertGeometry(scene);
});
