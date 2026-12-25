import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { env, dialog, fs } from "potto:sys";

type PrimitiveKind = "box" | "sphere" | "cylinder" | "cone" | "torus" | "plane" | "icosahedron" | "torusKnot";
type ToolMode = "translate" | "rotate" | "scale";

interface SceneNode {
  id: number;
  name: string;
  kind: PrimitiveKind;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

interface NodeSnapshot {
  kind: PrimitiveKind;
  name: string;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: string;
  metalness: number;
  roughness: number;
  opacity: number;
  wireframe: boolean;
  visible: boolean;
}

interface SceneSnapshot {
  format: "forma-cad-scene";
  version: 1;
  nodes: NodeSnapshot[];
}

const KIND_LABEL: Record<PrimitiveKind, string> = {
  box: "BOX",
  sphere: "SPHERE",
  cylinder: "CYL",
  cone: "CONE",
  torus: "TORUS",
  plane: "PLANE",
  icosahedron: "ICO",
  torusKnot: "KNOT",
};

const PALETTE = ["#7c9cf8", "#38bdf8", "#a78bfa", "#34d399", "#fbbf24", "#fb7185", "#22d3ee", "#c084fc"];

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>("viewport");
const wrap = $("viewport-wrap");
const sceneList = $("scene-list");
const sceneCount = $("scene-count");
const inspector = $("inspector");
const inspectorEmpty = $("inspector-empty");
const statusText = $("status-text");
const hudObjects = $("hud-objects");
const hudTris = $("hud-tris");
const hudFps = $("hud-fps");
const hudMode = $("hud-mode");
const fileInput = $<HTMLInputElement>("file-input");

$("env-badge").textContent = env;

const fmt = (n: number): string => String(Math.round(n * 100) / 100);
const deg = (rad: number): number => (rad * 180) / Math.PI;
const rad = (d: number): number => (d * Math.PI) / 180;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

// ---------------------------------------------------------------------------
// Three.js scene setup
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color("#0f131c");
scene.fog = new THREE.Fog("#0f131c", 22, 65);

const perspCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
perspCamera.position.set(6.5, 5.2, 8.2);
const orthoCamera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 200);
orthoCamera.position.copy(perspCamera.position);
let activeCamera: THREE.Camera = perspCamera;
let projection: "perspective" | "orthographic" = "perspective";

const orbit = new OrbitControls(activeCamera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.minDistance = 2;
orbit.maxDistance = 60;
orbit.target.set(0, 0.6, 0);
orbit.update();

const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.1);
scene.add(hemi);
const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.position.set(7, 11, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -12;
keyLight.shadow.camera.right = 12;
keyLight.shadow.camera.top = 12;
keyLight.shadow.camera.bottom = -12;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
fillLight.position.set(-6, 4, -7);
scene.add(fillLight);

const grid = new THREE.GridHelper(24, 24, 0x3b82f6, 0x263248);
grid.material.transparent = true;
grid.material.opacity = 0.55;
scene.add(grid);
const axes = new THREE.AxesHelper(2.6);
scene.add(axes);
const shadowFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(24, 24),
  new THREE.ShadowMaterial({ opacity: 0.28 })
);
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.position.y = -0.005;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

const transform = new TransformControls(activeCamera, canvas);
transform.setSize(0.85);
scene.add(transform.getHelper());

let selectionBox: THREE.BoxHelper | null = null;
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------
let nodes: SceneNode[] = [];
let selectedId: number | null = null;
let nextId = 1;
let tool: ToolMode = "translate";
let globalWireframe = false;
let gridVisible = true;
let history: string[] = [];
let historyIndex = -1;
let statusMessage = "就绪 · 点击左侧按钮添加几何体";

const selectedNode = (): SceneNode | null => nodes.find((n) => n.id === selectedId) ?? null;

function setStatus(text: string): void {
  statusMessage = text;
  statusText.textContent = text;
}

function createGeometry(kind: PrimitiveKind): THREE.BufferGeometry {
  switch (kind) {
    case "box": return new THREE.BoxGeometry(1, 1, 1);
    case "sphere": return new THREE.SphereGeometry(0.65, 28, 18);
    case "cylinder": return new THREE.CylinderGeometry(0.5, 0.5, 1.2, 28);
    case "cone": return new THREE.ConeGeometry(0.6, 1.3, 28);
    case "torus": return new THREE.TorusGeometry(0.55, 0.2, 16, 36);
    case "plane": return new THREE.PlaneGeometry(1.4, 1.4);
    case "icosahedron": return new THREE.IcosahedronGeometry(0.75, 0);
    case "torusKnot": return new THREE.TorusKnotGeometry(0.5, 0.16, 80, 12);
  }
}

function makeMaterial(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.15,
    roughness: 0.45,
    opacity: 1,
    transparent: false,
    side: THREE.DoubleSide,
    wireframe: false,
    flatShading: false,
  });
}

function addNode(kind: PrimitiveKind, snap: NodeSnapshot | null = null): SceneNode {
  const index = nodes.length;
  const color = snap ? snap.color : PALETTE[index % PALETTE.length];
  const material = makeMaterial(color);
  const mesh = new THREE.Mesh(createGeometry(kind), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.nodeId = nextId;
  const node: SceneNode = { id: nextId++, name: snap ? snap.name : `${KIND_LABEL[kind]} ${index + 1}`, kind, mesh };
  scene.add(mesh);
  nodes.push(node);

  if (snap) {
    mesh.position.set(...snap.pos);
    mesh.rotation.set(rad(snap.rot[0]), rad(snap.rot[1]), rad(snap.rot[2]));
    mesh.scale.set(...snap.scale);
    material.metalness = snap.metalness;
    material.roughness = snap.roughness;
    material.opacity = snap.opacity;
    material.transparent = snap.opacity < 1;
    material.wireframe = snap.wireframe || globalWireframe;
    mesh.visible = snap.visible;
  } else {
    const column = (index % 5) - 2;
    const row = Math.floor(index / 5) - 1;
    mesh.position.set(column * 1.7, 0, row * 1.7);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    mesh.position.y = -box.min.y + 0.001;
    material.wireframe = globalWireframe;
  }
  return node;
}

function clearSelectionBox(): void {
  if (selectionBox) {
    scene.remove(selectionBox);
    selectionBox.dispose();
    selectionBox = null;
  }
}

function selectNode(id: number | null): void {
  selectedId = id;
  const node = selectedNode();
  clearSelectionBox();
  if (node) {
    transform.attach(node.mesh);
    selectionBox = new THREE.BoxHelper(node.mesh, 0x38bdf8);
    scene.add(selectionBox);
  } else {
    transform.detach();
  }
  renderSceneList();
  renderInspector();
  updateActionStates();
}

function disposeAll(): void {
  transform.detach();
  clearSelectionBox();
  for (const node of nodes) {
    scene.remove(node.mesh);
    node.mesh.geometry.dispose();
    node.mesh.material.dispose();
  }
  nodes = [];
  selectedId = null;
}

function serialize(): SceneSnapshot {
  return {
    format: "forma-cad-scene",
    version: 1,
    nodes: nodes.map((n) => {
      const m = n.mesh.material;
      return {
        kind: n.kind,
        name: n.name,
        pos: [n.mesh.position.x, n.mesh.position.y, n.mesh.position.z],
        rot: [deg(n.mesh.rotation.x), deg(n.mesh.rotation.y), deg(n.mesh.rotation.z)],
        scale: [n.mesh.scale.x, n.mesh.scale.y, n.mesh.scale.z],
        color: "#" + m.color.getHexString(),
        metalness: m.metalness,
        roughness: m.roughness,
        opacity: m.opacity,
        wireframe: m.wireframe && !globalWireframe,
        visible: n.mesh.visible,
      };
    }),
  };
}

function loadSnapshot(snap: SceneSnapshot): void {
  disposeAll();
  for (const item of snap.nodes) {
    if (!(item.kind in KIND_LABEL)) continue;
    addNode(item.kind, item);
  }
  renderSceneList();
  renderInspector();
  updateHud();
  updateActionStates();
}

function snapshotString(): string {
  return JSON.stringify(serialize());
}

function pushHistory(): void {
  const current = snapshotString();
  if (history[historyIndex] === current) return;
  history = history.slice(0, historyIndex + 1);
  history.push(current);
  if (history.length > 80) history.shift();
  historyIndex = history.length - 1;
  updateActionStates();
}

function undo(): void {
  if (historyIndex <= 0) return;
  historyIndex--;
  const keepId = selectedId;
  loadSnapshot(JSON.parse(history[historyIndex]) as SceneSnapshot);
  if (keepId !== null && nodes.some((n) => n.id === keepId)) selectNode(keepId);
  setStatus("已撤销上一步操作");
  updateActionStates();
}

function redo(): void {
  if (historyIndex >= history.length - 1) return;
  historyIndex++;
  const keepId = selectedId;
  loadSnapshot(JSON.parse(history[historyIndex]) as SceneSnapshot);
  if (keepId !== null && nodes.some((n) => n.id === keepId)) selectNode(keepId);
  setStatus("已重做操作");
  updateActionStates();
}

// ---------------------------------------------------------------------------
// UI rendering
// ---------------------------------------------------------------------------
function renderSceneList(): void {
  sceneCount.textContent = String(nodes.length);
  sceneList.innerHTML = "";
  if (nodes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "scene-empty";
    empty.textContent = "场景为空，添加几何体开始建模";
    sceneList.appendChild(empty);
    return;
  }
  for (const node of nodes) {
    const row = document.createElement("div");
    row.className = "scene-item" + (node.id === selectedId ? " selected" : "");
    row.id = `scene-item-${node.id}`;
    row.setAttribute("role", "option");

    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "eye-btn" + (node.mesh.visible ? "" : " hidden-node");
    eye.textContent = node.mesh.visible ? "◉" : "○";
    eye.title = "切换显示";
    eye.addEventListener("click", (e) => {
      e.stopPropagation();
      node.mesh.visible = !node.mesh.visible;
      if (!node.mesh.visible && selectedId === node.id) selectNode(null);
      renderSceneList();
      pushHistory();
      setStatus(node.mesh.visible ? `显示 ${node.name}` : `隐藏 ${node.name}`);
    });

    const name = document.createElement("span");
    name.className = "scene-name";
    name.textContent = node.name;
    const type = document.createElement("span");
    type.className = "scene-type";
    type.textContent = KIND_LABEL[node.kind];

    row.append(eye, name, type);
    row.addEventListener("click", () => selectNode(node.id));
    sceneList.appendChild(row);
  }
}

function renderInspector(): void {
  const node = selectedNode();
  inspector.hidden = !node;
  inspectorEmpty.hidden = !!node;
  if (!node) return;
  const m = node.mesh.material;
  $<HTMLInputElement>("prop-name").value = node.name;
  $<HTMLInputElement>("prop-pos-x").value = fmt(node.mesh.position.x);
  $<HTMLInputElement>("prop-pos-y").value = fmt(node.mesh.position.y);
  $<HTMLInputElement>("prop-pos-z").value = fmt(node.mesh.position.z);
  $<HTMLInputElement>("prop-rot-x").value = fmt(deg(node.mesh.rotation.x));
  $<HTMLInputElement>("prop-rot-y").value = fmt(deg(node.mesh.rotation.y));
  $<HTMLInputElement>("prop-rot-z").value = fmt(deg(node.mesh.rotation.z));
  $<HTMLInputElement>("prop-scale-x").value = fmt(node.mesh.scale.x);
  $<HTMLInputElement>("prop-scale-y").value = fmt(node.mesh.scale.y);
  $<HTMLInputElement>("prop-scale-z").value = fmt(node.mesh.scale.z);
  $<HTMLInputElement>("prop-color").value = "#" + m.color.getHexString();
  $<HTMLInputElement>("prop-metalness").value = String(m.metalness);
  $<HTMLInputElement>("prop-roughness").value = String(m.roughness);
  $<HTMLInputElement>("prop-opacity").value = String(m.opacity);
  $<HTMLInputElement>("prop-wireframe").checked = m.wireframe && !globalWireframe;
  $("val-metalness").textContent = m.metalness.toFixed(2);
  $("val-roughness").textContent = m.roughness.toFixed(2);
  $("val-opacity").textContent = m.opacity.toFixed(2);
}

function updateHud(): void {
  let triangles = 0;
  for (const node of nodes) {
    if (!node.mesh.visible) continue;
    const geo = node.mesh.geometry;
    const index = geo.getIndex();
    const pos = geo.getAttribute("position");
    if (pos) triangles += index ? index.count / 3 : pos.count / 3;
  }
  hudObjects.textContent = `${nodes.length} 对象`;
  hudTris.textContent = `${Math.round(triangles)} 面`;
  hudMode.textContent = `${projection === "perspective" ? "透视" : "正交"} · ${tool === "translate" ? "移动" : tool === "rotate" ? "旋转" : "缩放"}`;
}

function updateActionStates(): void {
  const hasSel = selectedNode() !== null;
  $<HTMLButtonElement>("btn-delete").disabled = !hasSel;
  $<HTMLButtonElement>("btn-duplicate").disabled = !hasSel;
  $<HTMLButtonElement>("btn-undo").disabled = historyIndex <= 0;
  $<HTMLButtonElement>("btn-redo").disabled = historyIndex >= history.length - 1;
}

function setTool(mode: ToolMode): void {
  tool = mode;
  transform.setMode(mode);
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".seg-btn")) {
    btn.classList.toggle("active", btn.dataset.tool === mode);
  }
  updateHud();
  setStatus(`工具已切换：${mode === "translate" ? "移动" : mode === "rotate" ? "旋转" : "缩放"}`);
}

function setView(view: string): void {
  const dirs: Record<string, [number, number, number]> = {
    iso: [1, 0.85, 1],
    front: [0, 0.18, 1],
    top: [0, 1, 0.001],
    right: [1, 0.18, 0],
  };
  const dir = dirs[view];
  if (!dir) return;
  const v = new THREE.Vector3(...dir).normalize().multiplyScalar(9);
  activeCamera.position.copy(orbit.target).add(v);
  orbit.update();
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".view-btn")) {
    btn.classList.toggle("active", btn.dataset.view === view);
  }
  setStatus(`视角：${view === "iso" ? "等轴" : view === "front" ? "前视" : view === "top" ? "顶视" : "右视"}`);
}

function focusSelected(): void {
  const node = selectedNode();
  if (!node) {
    setStatus("请先选中一个对象再聚焦");
    return;
  }
  const box = new THREE.Box3().setFromObject(node.mesh);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  const radius = Math.max(size.x, size.y, size.z, 1);
  const direction = activeCamera.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(center);
  activeCamera.position.copy(center).add(direction.multiplyScalar(radius * 3.4));
  orbit.update();
  setStatus(`聚焦：${node.name}`);
}

// ---------------------------------------------------------------------------
// Edit actions
// ---------------------------------------------------------------------------
function deleteSelected(): void {
  const node = selectedNode();
  if (!node) return;
  selectNode(null);
  scene.remove(node.mesh);
  node.mesh.geometry.dispose();
  node.mesh.material.dispose();
  nodes = nodes.filter((n) => n.id !== node.id);
  renderSceneList();
  updateHud();
  pushHistory();
  setStatus(`已删除 ${node.name}`);
}

function duplicateSelected(): void {
  const node = selectedNode();
  if (!node) return;
  const snap: NodeSnapshot = {
    kind: node.kind,
    name: `${node.name} 副本`,
    pos: [node.mesh.position.x + 0.6, node.mesh.position.y, node.mesh.position.z + 0.6],
    rot: [deg(node.mesh.rotation.x), deg(node.mesh.rotation.y), deg(node.mesh.rotation.z)],
    scale: [node.mesh.scale.x, node.mesh.scale.y, node.mesh.scale.z],
    color: "#" + node.mesh.material.color.getHexString(),
    metalness: node.mesh.material.metalness,
    roughness: node.mesh.material.roughness,
    opacity: node.mesh.material.opacity,
    wireframe: node.mesh.material.wireframe && !globalWireframe,
    visible: node.mesh.visible,
  };
  const copy = addNode(node.kind, snap);
  selectNode(copy.id);
  renderSceneList();
  updateHud();
  pushHistory();
  setStatus(`已复制 ${node.name}`);
}

function createPrimitive(kind: PrimitiveKind): void {
  const node = addNode(kind);
  selectNode(node.id);
  renderSceneList();
  updateHud();
  pushHistory();
  setStatus(`已添加 ${node.name}`);
}

function newScene(): void {
  disposeAll();
  renderSceneList();
  renderInspector();
  updateHud();
  pushHistory();
  setStatus("已新建空白场景");
}

// ---------------------------------------------------------------------------
// Export / persistence
// ---------------------------------------------------------------------------
function exportOBJ(): string {
  const lines: string[] = ["# Forma CAD OBJ export", "o Scene"];
  let offset = 1;
  const v = new THREE.Vector3();
  for (const node of nodes) {
    if (!node.mesh.visible) continue;
    node.mesh.updateMatrixWorld(true);
    const geo = node.mesh.geometry;
    const pos = geo.getAttribute("position");
    const index = geo.getIndex();
    if (!pos) continue;
    lines.push(`o ${node.name.replace(/\s+/g, "_")}`);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(node.mesh.matrixWorld);
      lines.push(`v ${fmt(v.x)} ${fmt(v.y)} ${fmt(v.z)}`);
    }
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const a = (index ? index.getX(i) : i) + offset;
      const b = (index ? index.getX(i + 1) : i + 1) + offset;
      const c = (index ? index.getX(i + 2) : i + 2) + offset;
      lines.push(`f ${a} ${b} ${c}`);
    }
    offset += pos.count;
  }
  return lines.join("\n") + "\n";
}

function exportSTL(): string {
  const lines: string[] = ["solid FormaCAD"];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const node of nodes) {
    if (!node.mesh.visible) continue;
    node.mesh.updateMatrixWorld(true);
    const geo = node.mesh.geometry;
    const pos = geo.getAttribute("position");
    const index = geo.getIndex();
    if (!pos) continue;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(node.mesh.matrixWorld);
      b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(node.mesh.matrixWorld);
      c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(node.mesh.matrixWorld);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      n.crossVectors(ab, ac).normalize();
      lines.push(`  facet normal ${fmt(n.x)} ${fmt(n.y)} ${fmt(n.z)}`);
      lines.push("    outer loop");
      lines.push(`      vertex ${fmt(a.x)} ${fmt(a.y)} ${fmt(a.z)}`);
      lines.push(`      vertex ${fmt(b.x)} ${fmt(b.y)} ${fmt(b.z)}`);
      lines.push(`      vertex ${fmt(c.x)} ${fmt(c.y)} ${fmt(c.z)}`);
      lines.push("    endloop");
      lines.push("  endfacet");
    }
  }
  lines.push("endsolid FormaCAD");
  return lines.join("\n") + "\n";
}

async function saveTextFile(defaultName: string, content: string, ext: string): Promise<void> {
  if (env === "desktop") {
    const res = await dialog.saveFile({
      title: "保存文件",
      defaultName,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (!res.path) {
      setStatus("已取消保存");
      return;
    }
    await fs.writeText(res.path, content);
    setStatus(`已保存：${res.path}`);
  } else {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = defaultName;
    link.click();
    URL.revokeObjectURL(url);
    setStatus(`已下载：${defaultName}`);
  }
}

async function openProject(): Promise<void> {
  if (env === "desktop") {
    const res = await dialog.openFile({
      title: "打开 Forma CAD 项目",
      filters: [{ name: "JSON 项目", extensions: ["json"] }],
    });
    if (!res.path) {
      setStatus("已取消打开");
      return;
    }
    const text = await fs.readText(res.path);
    applyProjectText(text, res.path);
  } else {
    fileInput.value = "";
    fileInput.click();
  }
}

function applyProjectText(text: string, label: string): void {
  try {
    const data = JSON.parse(text) as SceneSnapshot;
    if (data.format !== "forma-cad-scene" || !Array.isArray(data.nodes)) {
      setStatus("文件格式不正确，需要 forma-cad-scene JSON");
      return;
    }
    loadSnapshot(data);
    selectNode(null);
    pushHistory();
    setStatus(`已加载项目：${label}（${nodes.length} 个对象）`);
  } catch {
    setStatus("项目解析失败：JSON 格式错误");
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
for (const btn of document.querySelectorAll<HTMLButtonElement>(".primitive-btn")) {
  btn.addEventListener("click", () => createPrimitive(btn.dataset.kind as PrimitiveKind));
}
for (const btn of document.querySelectorAll<HTMLButtonElement>(".seg-btn")) {
  btn.addEventListener("click", () => setTool(btn.dataset.tool as ToolMode));
}
for (const btn of document.querySelectorAll<HTMLButtonElement>(".view-btn")) {
  btn.addEventListener("click", () => setView(btn.dataset.view || "iso"));
}

$("btn-new").addEventListener("click", newScene);
$("btn-open").addEventListener("click", () => void openProject());
$("btn-save").addEventListener("click", () => void saveTextFile("forma-scene.json", JSON.stringify(serialize(), null, 2), "json"));
$("btn-export-obj").addEventListener("click", () => void saveTextFile("forma-scene.obj", exportOBJ(), "obj"));
$("btn-export-stl").addEventListener("click", () => void saveTextFile("forma-scene.stl", exportSTL(), "stl"));
$("btn-undo").addEventListener("click", undo);
$("btn-redo").addEventListener("click", redo);
$("btn-duplicate").addEventListener("click", duplicateSelected);
$("btn-delete").addEventListener("click", deleteSelected);
$("btn-focus").addEventListener("click", focusSelected);

$("btn-projection").addEventListener("click", () => {
  const other = activeCamera === perspCamera ? orthoCamera : perspCamera;
  other.position.copy(activeCamera.position);
  other.quaternion.copy(activeCamera.quaternion);
  activeCamera = other;
  projection = activeCamera === perspCamera ? "perspective" : "orthographic";
  orbit.object = activeCamera;
  transform.camera = activeCamera;
  orbit.update();
  const btn = $("btn-projection");
  btn.classList.toggle("active", projection === "orthographic");
  btn.setAttribute("aria-pressed", String(projection === "orthographic"));
  btn.textContent = projection === "perspective" ? "透视投影" : "正交投影";
  updateHud();
  setStatus(`已切换：${projection === "perspective" ? "透视投影" : "正交投影"}`);
});

$("btn-grid").addEventListener("click", () => {
  gridVisible = !gridVisible;
  grid.visible = gridVisible;
  axes.visible = gridVisible;
  const btn = $("btn-grid");
  btn.classList.toggle("active", gridVisible);
  btn.setAttribute("aria-pressed", String(gridVisible));
  setStatus(gridVisible ? "已显示参考网格" : "已隐藏参考网格");
});

$("btn-wireframe").addEventListener("click", () => {
  globalWireframe = !globalWireframe;
  for (const node of nodes) node.mesh.material.wireframe = globalWireframe;
  const btn = $("btn-wireframe");
  btn.classList.toggle("active", globalWireframe);
  btn.setAttribute("aria-pressed", String(globalWireframe));
  renderInspector();
  setStatus(globalWireframe ? "已开启全局线框" : "已关闭全局线框");
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => applyProjectText(String(reader.result || ""), file.name);
  reader.readAsText(file);
});

// Inspector inputs
const num = (id: string): number => {
  const v = Number($<HTMLInputElement>(id).value);
  return Number.isFinite(v) ? v : 0;
};

$<HTMLInputElement>("prop-name").addEventListener("change", () => {
  const node = selectedNode();
  if (!node) return;
  const value = $<HTMLInputElement>("prop-name").value.trim() || node.name;
  node.name = value;
  $<HTMLInputElement>("prop-name").value = value;
  renderSceneList();
  pushHistory();
  setStatus(`已重命名为 ${value}`);
});

for (const axis of ["x", "y", "z"] as const) {
  $(`prop-pos-${axis}`).addEventListener("change", () => {
    const node = selectedNode();
    if (!node) return;
    node.mesh.position[axis] = num(`prop-pos-${axis}`);
    if (selectionBox) selectionBox.update();
    pushHistory();
  });
  $(`prop-rot-${axis}`).addEventListener("change", () => {
    const node = selectedNode();
    if (!node) return;
    node.mesh.rotation[axis] = rad(num(`prop-rot-${axis}`));
    if (selectionBox) selectionBox.update();
    pushHistory();
  });
  $(`prop-scale-${axis}`).addEventListener("change", () => {
    const node = selectedNode();
    if (!node) return;
    node.mesh.scale[axis] = clamp(num(`prop-scale-${axis}`), 0.05, 20);
    renderInspector();
    if (selectionBox) selectionBox.update();
    pushHistory();
  });
}

$<HTMLInputElement>("prop-color").addEventListener("change", () => {
  const node = selectedNode();
  if (!node) return;
  node.mesh.material.color.set($<HTMLInputElement>("prop-color").value);
  pushHistory();
});

for (const prop of ["metalness", "roughness", "opacity"] as const) {
  $(`prop-${prop}`).addEventListener("input", () => {
    const node = selectedNode();
    if (!node) return;
    const value = num(`prop-${prop}`);
    node.mesh.material[prop] = value;
    if (prop === "opacity") node.mesh.material.transparent = value < 1;
    $(`val-${prop}`).textContent = value.toFixed(2);
  });
  $(`prop-${prop}`).addEventListener("change", () => pushHistory());
}

$<HTMLInputElement>("prop-wireframe").addEventListener("change", () => {
  const node = selectedNode();
  if (!node) return;
  node.mesh.material.wireframe = $<HTMLInputElement>("prop-wireframe").checked || globalWireframe;
  pushHistory();
});

// Transform controls events
transform.addEventListener("dragging-changed", (event: { value: boolean }) => {
  orbit.enabled = !event.value;
  if (!event.value) {
    pushHistory();
    setStatus("变换已应用");
  }
});
transform.addEventListener("objectChange", () => {
  if (selectionBox) selectionBox.update();
  renderInspector();
  updateHud();
});

// Picking on canvas
let downX = 0;
let downY = 0;
canvas.addEventListener("pointerdown", (e) => {
  downX = e.clientX;
  downY = e.clientY;
});
canvas.addEventListener("pointerup", (e) => {
  if (e.button !== 0 || transform.dragging) return;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) return;
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, activeCamera);
  const hits = raycaster.intersectObjects(nodes.filter((n) => n.mesh.visible).map((n) => n.mesh), false);
  if (hits.length > 0) {
    const id = hits[0].object.userData.nodeId as number;
    selectNode(id);
    const node = selectedNode();
    if (node) setStatus(`已选中 ${node.name}`);
  } else {
    selectNode(null);
    setStatus("已取消选择");
  }
});

// Keyboard shortcuts
window.addEventListener("keydown", (e) => {
  const tag = (document.activeElement?.tagName || "").toUpperCase();
  const editing = tag === "INPUT" || tag === "TEXTAREA";
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
    return;
  }
  if (mod && e.key.toLowerCase() === "y") {
    e.preventDefault();
    redo();
    return;
  }
  if (mod && e.key.toLowerCase() === "d") {
    e.preventDefault();
    duplicateSelected();
    return;
  }
  if (editing) return;
  const key = e.key.toLowerCase();
  if (key === "w") setTool("translate");
  else if (key === "e") setTool("rotate");
  else if (key === "r") setTool("scale");
  else if (key === "g") $("btn-grid").click();
  else if (key === "f") focusSelected();
  else if (key === "delete" || key === "backspace") deleteSelected();
  else if (key === "escape") selectNode(null);
  else if (key === "1") setView("iso");
  else if (key === "2") setView("front");
  else if (key === "3") setView("top");
  else if (key === "0") setView("right");
});

// Responsive viewport
function resizeViewport(): void {
  const rect = wrap.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  const aspect = width / height;
  perspCamera.aspect = aspect;
  perspCamera.updateProjectionMatrix();
  const half = 5.5;
  orthoCamera.left = -half * aspect;
  orthoCamera.right = half * aspect;
  orthoCamera.top = half;
  orthoCamera.bottom = -half;
  orthoCamera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}
new ResizeObserver(resizeViewport).observe(wrap);
resizeViewport();

// Default showcase scene
addNode("box", {
  kind: "box", name: "Base Cube", pos: [-1.6, 0.5, 0], rot: [0, 0, 0], scale: [1, 1, 1],
  color: "#7c9cf8", metalness: 0.15, roughness: 0.4, opacity: 1, wireframe: false, visible: true,
});
addNode("sphere", {
  kind: "sphere", name: "Orb", pos: [0, 0.65, 0], rot: [0, 0, 0], scale: [1, 1, 1],
  color: "#38bdf8", metalness: 0.35, roughness: 0.25, opacity: 1, wireframe: false, visible: true,
});
addNode("torus", {
  kind: "torus", name: "Ring", pos: [1.7, 0.75, 0], rot: [25, 0, 0], scale: [1, 1, 1],
  color: "#a78bfa", metalness: 0.5, roughness: 0.3, opacity: 1, wireframe: false, visible: true,
});
renderSceneList();
selectNode(1);
updateHud();
pushHistory();
setStatus("就绪 · 已载入示例场景，可添加几何体或拖拽轴向手柄编辑");

// Render loop
let frames = 0;
let lastFps = performance.now();
function animate(): void {
  requestAnimationFrame(animate);
  if (document.documentElement.dataset.page !== "ski") {
    orbit.update();
    if (selectionBox && selectedNode()) selectionBox.update();
    renderer.render(scene, activeCamera);
    frames++;
    const now = performance.now();
    if (now - lastFps >= 500) {
      hudFps.textContent = `${Math.round((frames * 1000) / (now - lastFps))} FPS`;
      frames = 0;
      lastFps = now;
    }
  } else {
    frames = 0;
    lastFps = performance.now();
  }
}
animate();
