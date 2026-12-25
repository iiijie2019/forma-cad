import * as THREE from "three";

type GameMode = "ready" | "playing" | "paused" | "crashed";
type ObstacleKind = "log" | "rock" | "snowman" | "barrier";
type TouchAction = "steer" | "jump";

interface TouchLayoutItem {
  x: number;
  y: number;
  size: number;
}

type TouchLayout = Record<TouchAction, TouchLayoutItem>;

interface Obstacle {
  group: THREE.Group;
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  clearance: number;
  label: string;
}

interface Gift {
  group: THREE.Group;
  x: number;
  z: number;
  baseY: number;
  phase: number;
  collected: boolean;
}

const canvas = document.getElementById("ski-canvas") as HTMLCanvasElement;
const host = document.getElementById("ski-game") as HTMLElement;
const overlay = document.getElementById("ski-overlay") as HTMLElement;
const overlayKicker = document.getElementById("ski-overlay-kicker") as HTMLElement;
const overlayTitle = document.getElementById("ski-overlay-title") as HTMLElement;
const overlayCopy = document.getElementById("ski-overlay-copy") as HTMLElement;
const primaryButton = document.getElementById("ski-start") as HTMLButtonElement;
const primaryLabel = document.getElementById("ski-start-label") as HTMLElement;
const scoreText = document.getElementById("ski-score") as HTMLElement;
const timeText = document.getElementById("ski-time") as HTMLElement;
const distanceText = document.getElementById("ski-distance") as HTMLElement;
const speedText = document.getElementById("ski-speed-text") as HTMLElement;
const speedBar = document.getElementById("ski-speed-bar") as HTMLElement;
const stateChip = document.getElementById("ski-state-chip") as HTMLElement;
const toast = document.getElementById("ski-toast") as HTMLElement;
const touchButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".ski-touch-btn"));
const joystick = document.getElementById("ski-touch-steer") as HTMLElement;
const joystickKnob = document.getElementById("ski-joystick-knob") as HTMLElement;
const backToCadButton = document.getElementById("ski-back-cad") as HTMLButtonElement;
const layoutToggle = document.getElementById("ski-layout-toggle") as HTMLButtonElement;
const layoutPanel = document.getElementById("ski-layout-panel") as HTMLElement;
const controlSizeInput = document.getElementById("ski-control-size") as HTMLInputElement;
const controlSizeValue = document.getElementById("ski-control-size-value") as HTMLOutputElement;
const layoutReset = document.getElementById("ski-layout-reset") as HTMLButtonElement;

const START_Z = 16;
const MAX_SPEED = 31;
const MAX_REVERSE_SPEED = 6.5;
const GRAVITY = 18.5;
const JUMP_VELOCITY = 7.8;
const OFF_PISTE_X = 18;
const TERRAIN_WIDTH = 104;
const TERRAIN_TILE_LENGTH = 250;
const TERRAIN_TILE_COUNT = 4;
const TERRAIN_FIRST_CENTER_Z = 75;
const WORLD_SEED = 20261225;
const TOUCH_LAYOUT_STORAGE_KEY = "forma:santa-ski:touch-layout:v2";
const JOYSTICK_DEADZONE = 0.14;
const DEFAULT_TOUCH_LAYOUT: TouchLayout = {
  steer: { x: 0.17, y: 0.72, size: 132 },
  jump: { x: 0.86, y: 0.76, size: 92 },
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function terrainHeight(x: number, z: number): number {
  const valley = Math.pow(Math.abs(x) / 25, 1.65) * 2.25;
  const rolling = Math.sin(z * 0.07) * 0.24 + Math.sin((z + x * 0.7) * 0.031) * 0.16;
  const sideWave = Math.sin(z * 0.021 + x * 0.09) * 0.28 * clamp(Math.abs(x) / 30, 0, 1);
  return z * 0.055 + valley + rolling + sideWave;
}

function isGamePage(): boolean {
  return document.documentElement.dataset.page === "ski";
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color("#bfe5f4");
scene.fog = new THREE.Fog("#d3edf6", 74, 232);

const camera = new THREE.PerspectiveCamera(56, 1, 0.1, 360);
const cameraLook = new THREE.Vector3(0, 1.8, 4);

const skyGeometry = new THREE.SphereGeometry(300, 32, 32);
const skyPositions = skyGeometry.getAttribute("position") as THREE.BufferAttribute;
const skyColors = new Float32Array(skyPositions.count * 3);
const skyHorizon = new THREE.Color("#d8f0f8");
const skyMiddle = new THREE.Color("#96d0ed");
const skyZenith = new THREE.Color("#4b92cc");
const skyColor = new THREE.Color();
for (let i = 0; i < skyPositions.count; i++) {
  const height = skyPositions.getY(i) / 300;
  const u = clamp((height + 0.08) / 0.78, 0, 1);
  const smooth = u * u * (3 - 2 * u);
  if (smooth < 0.48) {
    skyColor.lerpColors(skyHorizon, skyMiddle, smooth / 0.48);
  } else {
    skyColor.lerpColors(skyMiddle, skyZenith, (smooth - 0.48) / 0.52);
  }
  skyColors[i * 3] = skyColor.r;
  skyColors[i * 3 + 1] = skyColor.g;
  skyColors[i * 3 + 2] = skyColor.b;
}
skyGeometry.setAttribute("color", new THREE.BufferAttribute(skyColors, 3));
const skyDome = new THREE.Mesh(
  skyGeometry,
  new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  }),
);
skyDome.renderOrder = -20;
skyDome.frustumCulled = false;
scene.add(skyDome);

const hemisphere = new THREE.HemisphereLight(0xf1fbff, 0x6d8397, 1.7);
scene.add(hemisphere);

const sun = new THREE.DirectionalLight(0xfff2cf, 2.65);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -28;
sun.shadow.camera.right = 28;
sun.shadow.camera.top = 28;
sun.shadow.camera.bottom = -28;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 85;
sun.shadow.bias = -0.00025;
scene.add(sun);
scene.add(sun.target);

const snowMaterial = new THREE.MeshStandardMaterial({
  color: 0xf5fbff,
  roughness: 0.92,
  metalness: 0,
});
const darkSnowMaterial = new THREE.MeshStandardMaterial({
  color: 0xbfd8e5,
  roughness: 1,
  metalness: 0,
  flatShading: true,
});
const woodMaterial = new THREE.MeshStandardMaterial({ color: 0x5b331f, roughness: 0.92 });
const redMaterial = new THREE.MeshStandardMaterial({ color: 0xd73732, roughness: 0.7 });
const deepRedMaterial = new THREE.MeshStandardMaterial({ color: 0xa52027, roughness: 0.72 });
const greenMaterial = new THREE.MeshStandardMaterial({ color: 0x1f6a4d, roughness: 0.9 });
const darkGreenMaterial = new THREE.MeshStandardMaterial({ color: 0x174d3b, roughness: 0.92 });
const goldMaterial = new THREE.MeshStandardMaterial({ color: 0xf3bb43, roughness: 0.42, metalness: 0.38 });
const blackMaterial = new THREE.MeshStandardMaterial({ color: 0x151921, roughness: 0.68 });
const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xf1b68f, roughness: 0.8 });
const rockMaterial = new THREE.MeshStandardMaterial({ color: 0x647687, roughness: 0.96, flatShading: true });

function markShadows(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

const terrainMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.96,
  metalness: 0,
});

function updateTerrainTile(tile: THREE.Mesh): void {
  const geometry = tile.geometry as THREE.BufferGeometry;
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const colors = geometry.getAttribute("color") as THREE.BufferAttribute;

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const worldZ = tile.position.z + positions.getZ(i);
    positions.setY(i, terrainHeight(x, worldZ));

    const shade = clamp(0.88 + Math.sin(worldZ * 0.045 + x * 0.06) * 0.045, 0.8, 0.98);
    colors.setXYZ(i, shade * 0.9, shade * 0.96, shade);
  }

  positions.needsUpdate = true;
  colors.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

const terrainTiles: THREE.Mesh[] = [];
for (let i = 0; i < TERRAIN_TILE_COUNT; i++) {
  const geometry = new THREE.PlaneGeometry(TERRAIN_WIDTH, TERRAIN_TILE_LENGTH, 38, 46);
  geometry.rotateX(-Math.PI / 2);
  const vertexCount = geometry.getAttribute("position").count;
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3));
  const tile = new THREE.Mesh(geometry, terrainMaterial);
  tile.position.z = TERRAIN_FIRST_CENTER_Z - i * TERRAIN_TILE_LENGTH;
  tile.receiveShadow = true;
  updateTerrainTile(tile);
  terrainTiles.push(tile);
  scene.add(tile);
}

const peakGeometry = new THREE.ConeGeometry(1, 1, 9, 5);
const peakPositions = peakGeometry.getAttribute("position") as THREE.BufferAttribute;
const peakColors = new Float32Array(peakPositions.count * 3);
const peakLow = new THREE.Color("#7698b3");
const peakMid = new THREE.Color("#bad8e8");
const peakHigh = new THREE.Color("#f8fdff");
const peakColor = new THREE.Color();
for (let i = 0; i < peakPositions.count; i++) {
  const x = peakPositions.getX(i);
  const y = peakPositions.getY(i);
  const z = peakPositions.getZ(i);
  const angle = Math.atan2(z, x);
  const ridge = 1 + Math.sin(angle * 3 + y * 8) * 0.075;
  peakPositions.setXYZ(i, x * ridge, y, z * ridge);

  const heightRatio = clamp(y + 0.5, 0, 1);
  if (heightRatio < 0.52) {
    peakColor.lerpColors(peakLow, peakMid, heightRatio / 0.52);
  } else {
    peakColor.lerpColors(peakMid, peakHigh, (heightRatio - 0.52) / 0.48);
  }
  peakColors[i * 3] = peakColor.r;
  peakColors[i * 3 + 1] = peakColor.g;
  peakColors[i * 3 + 2] = peakColor.b;
}
peakGeometry.setAttribute("color", new THREE.BufferAttribute(peakColors, 3));
peakPositions.needsUpdate = true;
peakGeometry.computeVertexNormals();
peakGeometry.computeBoundingSphere();

const peakMaterialA = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 1,
  vertexColors: true,
  flatShading: true,
});
const peakMaterialB = new THREE.MeshStandardMaterial({
  color: 0xdbeaf2,
  roughness: 1,
  vertexColors: true,
  flatShading: true,
});

interface MountainPeak {
  mesh: THREE.Mesh;
  x: number;
  initialZ: number;
  z: number;
  height: number;
}

const mountainPeaks: MountainPeak[] = [];
[
  [-54, -28, 17, 34, 0],
  [56, -90, 19, 41, 1],
  [-58, -152, 21, 45, 0],
  [53, -214, 18, 38, 1],
  [-63, -276, 23, 49, 0],
  [61, -338, 20, 43, 1],
  [-56, -400, 19, 40, 1],
  [65, -462, 23, 48, 0],
  [-58, -524, 20, 42, 0],
  [59, -586, 22, 46, 1],
  [-64, -648, 22, 47, 1],
  [56, -710, 19, 40, 0],
].forEach(([x, z, radius, height, variant]) => {
  const mesh = new THREE.Mesh(peakGeometry, variant === 0 ? peakMaterialA : peakMaterialB);
  mesh.scale.set(radius, height, radius);
  mesh.rotation.y = (x + z) * 0.07;
  mesh.receiveShadow = true;
  mesh.position.set(x, terrainHeight(x, z) + height * 0.5 - 1.5, z);
  scene.add(mesh);
  mountainPeaks.push({ mesh, x, initialZ: z, z, height });
});

function placePeak(peak: MountainPeak, z: number): void {
  peak.z = z;
  peak.mesh.position.set(peak.x, terrainHeight(peak.x, z) + peak.height * 0.5 - 1.5, z);
}

const sunDiscMaterial = new THREE.MeshBasicMaterial({
  color: 0xfff4c8,
  fog: false,
  depthWrite: false,
});
const sunHaloMaterial = new THREE.MeshBasicMaterial({
  color: 0xfff2bd,
  transparent: true,
  opacity: 0.22,
  fog: false,
  depthWrite: false,
});
const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(5.4, 40), sunDiscMaterial);
const sunHalo = new THREE.Mesh(new THREE.RingGeometry(6.2, 10.5, 48), sunHaloMaterial);
sunDisc.renderOrder = -5;
sunHalo.renderOrder = -6;
scene.add(sunHalo, sunDisc);

const treeTrunkGeometry = new THREE.CylinderGeometry(0.2, 0.28, 1.5, 8);
const treeLowerGeometry = new THREE.ConeGeometry(1.48, 2.65, 9);
const treeMiddleGeometry = new THREE.ConeGeometry(1.08, 2.2, 9);
const treeTopGeometry = new THREE.ConeGeometry(0.72, 1.75, 9);

function createPine(scale: number): THREE.Group {
  const tree = new THREE.Group();

  const trunk = new THREE.Mesh(treeTrunkGeometry, woodMaterial);
  trunk.position.y = 0.75;
  tree.add(trunk);

  const lower = new THREE.Mesh(treeLowerGeometry, darkGreenMaterial);
  lower.position.y = 2.15;
  tree.add(lower);

  const middle = new THREE.Mesh(treeMiddleGeometry, greenMaterial);
  middle.position.y = 3.35;
  middle.rotation.y = 0.35;
  tree.add(middle);

  const top = new THREE.Mesh(treeTopGeometry, snowMaterial);
  top.position.y = 4.45;
  top.rotation.y = -0.22;
  tree.add(top);

  markShadows(tree);
  tree.scale.setScalar(scale);
  return tree;
}

let worldRng = mulberry32(WORLD_SEED);
let nextPineZ = 38;
const pines: THREE.Group[] = [];

function placePine(tree: THREE.Group, side: -1 | 1, z: number): void {
  const x = side * (23 + worldRng() * 20);
  const scale = 0.78 + worldRng() * 1.2;
  tree.userData.side = side;
  tree.position.set(x, terrainHeight(x, z), z);
  tree.rotation.y = worldRng() * Math.PI * 2;
  tree.scale.setScalar(scale);
}

for (let i = 0; i < 64; i++) {
  const tree = createPine(1);
  placePine(tree, i % 2 === 0 ? -1 : 1, nextPineZ);
  nextPineZ -= 10 + worldRng() * 6;
  pines.push(tree);
  scene.add(tree);
}

function createObstacleMesh(kind: ObstacleKind): THREE.Group {
  const group = new THREE.Group();

  if (kind === "log") {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 3.1, 12), woodMaterial);
    log.rotation.z = Math.PI / 2;
    log.position.y = 0.5;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 2.45, 10), snowMaterial);
    cap.rotation.z = Math.PI / 2;
    cap.position.y = 0.93;
    group.add(log, cap);
  } else if (kind === "rock") {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 0), rockMaterial);
    rock.scale.set(1, 0.82, 0.9);
    rock.rotation.set(0.18, 0.4, -0.12);
    rock.position.y = 0.78;
    const snowCap = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 8), snowMaterial);
    snowCap.scale.set(1, 0.32, 0.9);
    snowCap.position.set(-0.05, 1.43, 0.02);
    group.add(rock, snowCap);
  } else if (kind === "snowman") {
    const base = new THREE.Mesh(new THREE.SphereGeometry(0.82, 16, 12), snowMaterial);
    base.position.y = 0.76;
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.58, 16, 12), snowMaterial);
    torso.position.y = 1.72;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), snowMaterial);
    head.position.y = 2.48;
    const eyeLeft = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), blackMaterial);
    eyeLeft.position.set(-0.14, 2.55, -0.38);
    const eyeRight = eyeLeft.clone();
    eyeRight.position.x = 0.14;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.36, 10), redMaterial);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 2.43, -0.52);
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.09, 18), blackMaterial);
    hatBrim.position.y = 2.9;
    const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.48, 18), blackMaterial);
    hatTop.position.y = 3.17;
    group.add(base, torso, head, eyeLeft, eyeRight, nose, hatBrim, hatTop);
  } else {
    const postGeometry = new THREE.BoxGeometry(0.18, 1.55, 0.18);
    const leftPost = new THREE.Mesh(postGeometry, redMaterial);
    leftPost.position.set(-1.42, 0.76, 0);
    const rightPost = new THREE.Mesh(postGeometry, redMaterial);
    rightPost.position.set(1.42, 0.76, 0);
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.18, 0.38, 0.24), snowMaterial);
    board.position.y = 1.02;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.28), redMaterial);
    stripe.position.y = 1.02;
    group.add(leftPost, rightPost, board, stripe);
  }

  markShadows(group);
  return group;
}

const obstacles: Obstacle[] = [];
const lanePositions = [-11.5, -5.75, 0, 5.75, 11.5];
const obstacleKinds: ObstacleKind[] = ["log", "rock", "snowman", "barrier"];
const obstacleLabels: Record<ObstacleKind, string> = {
  log: "圆木",
  rock: "雪岩",
  snowman: "雪人",
  barrier: "护栏",
};
const obstacleSizes: Record<ObstacleKind, [number, number, number]> = {
  log: [1.75, 0.75, 0.64],
  rock: [1.05, 0.9, 0.58],
  snowman: [0.88, 0.85, 0.76],
  barrier: [1.78, 0.52, 0.7],
};

let nextObstacleZ = -20;
let obstaclePlacementCount = 0;
let lastObstacleZ = -38;
let lastObstacleX = 0;

function placeObstacle(obstacle: Obstacle): void {
  const cluster = obstaclePlacementCount > 0 && obstaclePlacementCount % 5 === 0;
  if (!cluster) {
    nextObstacleZ -= 18.5 + worldRng() * 8;
    lastObstacleZ = nextObstacleZ;
  }

  let x = lanePositions[Math.floor(worldRng() * lanePositions.length)] + (worldRng() - 0.5) * 1.2;
  if (cluster && Math.abs(x - lastObstacleX) < 4.5) {
    x = clamp(x + (x >= lastObstacleX ? 5.5 : -5.5), -13, 13);
  }

  const z = cluster ? lastObstacleZ - 0.7 : lastObstacleZ;
  obstacle.x = x;
  obstacle.z = z;
  obstacle.group.visible = true;
  obstacle.group.position.set(x, terrainHeight(x, z), z);
  obstacle.group.rotation.y =
    obstacle.label === "圆木" || obstacle.label === "护栏" ? (worldRng() - 0.5) * 0.16 : 0;
  lastObstacleX = x;
  obstaclePlacementCount++;
}

for (let i = 0; i < 44; i++) {
  const kind = obstacleKinds[i % obstacleKinds.length];
  const group = createObstacleMesh(kind);
  const [halfX, halfZ, clearance] = obstacleSizes[kind];
  obstacles.push({ group, x: 0, z: 0, halfX, halfZ, clearance, label: obstacleLabels[kind] });
  scene.add(group);
}

const giftBodyGeometry = new THREE.BoxGeometry(0.82, 0.72, 0.82);
const giftRibbonVertical = new THREE.BoxGeometry(0.16, 0.76, 0.86);
const giftRibbonHorizontal = new THREE.BoxGeometry(0.86, 0.16, 0.86);
const giftBowGeometry = new THREE.SphereGeometry(0.18, 10, 8);

function createGift(color: "red" | "green"): THREE.Group {
  const group = new THREE.Group();
  const bodyMaterial = color === "red" ? redMaterial : greenMaterial;
  const body = new THREE.Mesh(giftBodyGeometry, bodyMaterial);
  const ribbonA = new THREE.Mesh(giftRibbonVertical, goldMaterial);
  const ribbonB = new THREE.Mesh(giftRibbonHorizontal, goldMaterial);
  const bowLeft = new THREE.Mesh(giftBowGeometry, goldMaterial);
  bowLeft.scale.set(1.2, 0.62, 0.72);
  bowLeft.position.set(-0.18, 0.46, 0);
  const bowRight = bowLeft.clone();
  bowRight.position.x = 0.18;
  group.add(body, ribbonA, ribbonB, bowLeft, bowRight);
  markShadows(group);
  return group;
}

const gifts: Gift[] = [];
let nextGiftZ = -54;

function placeGift(gift: Gift): void {
  const z = nextGiftZ;
  const x = (worldRng() - 0.5) * 24;
  nextGiftZ -= 21 + worldRng() * 13;
  gift.x = x;
  gift.z = z;
  gift.baseY = terrainHeight(x, z) + 1.25;
  gift.phase = worldRng() * Math.PI * 2;
  gift.collected = false;
  gift.group.visible = true;
  gift.group.position.set(x, gift.baseY, z);
  gift.group.rotation.y = gift.phase;
}

for (let i = 0; i < 32; i++) {
  const group = createGift(i % 3 === 0 ? "green" : "red");
  scene.add(group);
  gifts.push({ group, x: 0, z: 0, baseY: 0, phase: 0, collected: false });
}

function createBannerTexture(): THREE.CanvasTexture {
  const drawing = document.createElement("canvas");
  drawing.width = 768;
  drawing.height = 112;
  const context = drawing.getContext("2d") as CanvasRenderingContext2D;
  context.fillStyle = "#b7252f";
  context.fillRect(0, 0, drawing.width, drawing.height);
  context.fillStyle = "#fff6e5";
  context.font = "700 58px Arial, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("SANTA SKI", drawing.width / 2, drawing.height / 2 + 2);

  const texture = new THREE.CanvasTexture(drawing);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

function createArch(z: number): THREE.Group {
  const group = new THREE.Group();
  const baseY = terrainHeight(0, z);
  const poleGeometry = new THREE.CylinderGeometry(0.16, 0.23, 6.2, 10);
  const leftPole = new THREE.Mesh(poleGeometry, redMaterial);
  leftPole.position.set(-12.6, 3.1, 0);
  const rightPole = new THREE.Mesh(poleGeometry, redMaterial);
  rightPole.position.set(12.6, 3.1, 0);

  const bannerMaterial = new THREE.MeshStandardMaterial({
    map: createBannerTexture(),
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(25.2, 1.55), bannerMaterial);
  banner.position.y = 6.05;

  const topBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 25.5, 10), redMaterial);
  topBeam.rotation.z = Math.PI / 2;
  topBeam.position.y = 6.9;

  group.add(leftPole, rightPole, banner, topBeam);
  markShadows(group);
  group.position.set(0, baseY, z);
  return group;
}

scene.add(createArch(21));

const skierRoot = new THREE.Group();
const skierRig = new THREE.Group();
skierRoot.add(skierRig);
scene.add(skierRoot);

function addSkierMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number],
  parent: THREE.Object3D = skierRig,
  rotation: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const scarfMaterial = new THREE.MeshStandardMaterial({ color: 0x2c8660, roughness: 0.78 });
const skiGeometry = new THREE.BoxGeometry(0.27, 0.11, 3.72);
const skiStripeGeometry = new THREE.BoxGeometry(0.07, 0.12, 3.25);
const skiTipGeometry = new THREE.BoxGeometry(0.27, 0.11, 0.62);

function createSki(side: -1 | 1): THREE.Group {
  const ski = new THREE.Group();
  ski.position.x = side * 0.36;
  addSkierMesh(skiGeometry, deepRedMaterial, [0, 0.11, -0.42], ski);
  addSkierMesh(skiStripeGeometry, snowMaterial, [-side * 0.06, 0.115, -0.42], ski);
  addSkierMesh(skiTipGeometry, deepRedMaterial, [0, 0.19, -2.28], ski, [0.22, 0, 0]);
  skierRig.add(ski);
  return ski;
}

const leftSki = createSki(-1);
const rightSki = createSki(1);

const bootGeometry = new THREE.BoxGeometry(0.35, 0.31, 0.68);
const legGeometry = new THREE.CapsuleGeometry(0.17, 0.34, 7, 12);

function createLegRig(side: -1 | 1): THREE.Group {
  const leg = new THREE.Group();
  leg.position.set(side * 0.34, 0.43, 0);
  leg.userData.baseZ = 0;
  addSkierMesh(legGeometry, deepRedMaterial, [0, 0.34, 0], leg);
  addSkierMesh(
    new THREE.TorusGeometry(0.2, 0.052, 7, 18),
    snowMaterial,
    [0, 0.64, 0],
    leg,
    [Math.PI / 2, 0, 0],
  );
  addSkierMesh(bootGeometry, blackMaterial, [0, -0.1, -0.12], leg);
  skierRig.add(leg);
  return leg;
}

const leftLegRig = createLegRig(-1);
const rightLegRig = createLegRig(1);

const coatProfile = [
  new THREE.Vector2(0, 1.02),
  new THREE.Vector2(0.86, 1.03),
  new THREE.Vector2(0.9, 1.14),
  new THREE.Vector2(0.84, 1.3),
  new THREE.Vector2(0.73, 1.47),
  new THREE.Vector2(0.76, 1.7),
  new THREE.Vector2(0.78, 1.9),
  new THREE.Vector2(0.67, 2.06),
  new THREE.Vector2(0.46, 2.17),
  new THREE.Vector2(0, 2.22),
];
const coat = addSkierMesh(new THREE.LatheGeometry(coatProfile, 28), redMaterial, [0, 0, 0]);
coat.scale.z = 0.82;

addSkierMesh(
  new THREE.TorusGeometry(0.855, 0.105, 8, 30),
  snowMaterial,
  [0, 1.06, 0],
  skierRig,
  [Math.PI / 2, 0, 0],
).scale.z = 0.82;

addSkierMesh(
  new THREE.TorusGeometry(0.745, 0.078, 8, 30),
  blackMaterial,
  [0, 1.46, 0],
  skierRig,
  [Math.PI / 2, 0, 0],
).scale.z = 0.82;
addSkierMesh(new THREE.BoxGeometry(0.22, 0.22, 0.1), goldMaterial, [0, 1.46, -0.61]);
addSkierMesh(new THREE.BoxGeometry(0.11, 0.82, 0.07), snowMaterial, [0, 1.68, -0.61]);
for (const y of [1.42, 1.65, 1.88]) {
  addSkierMesh(new THREE.SphereGeometry(0.045, 10, 8), goldMaterial, [0, y, -0.67]);
}

addSkierMesh(
  new THREE.TorusGeometry(0.5, 0.1, 8, 28),
  scarfMaterial,
  [0, 2.1, 0],
  skierRig,
  [Math.PI / 2, 0, 0],
).scale.z = 0.86;

const scarfTail = new THREE.Group();
scarfTail.position.set(0.27, 2.09, 0.42);
skierRig.add(scarfTail);
addSkierMesh(new THREE.BoxGeometry(0.22, 0.94, 0.075), scarfMaterial, [0, -0.43, 0.22], scarfTail, [-0.58, 0, -0.08]);

const armGeometry = new THREE.CapsuleGeometry(0.155, 0.5, 8, 12);

function createArmRig(side: -1 | 1): { rig: THREE.Group; pole: THREE.Group } {
  const arm = new THREE.Group();
  arm.position.set(side * 0.66, 2.02, 0);
  arm.rotation.z = side * 0.34;
  skierRig.add(arm);

  addSkierMesh(armGeometry, redMaterial, [0, -0.42, -0.04], arm);
  addSkierMesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 14), snowMaterial, [0, -0.79, -0.05], arm);
  const mitten = addSkierMesh(new THREE.SphereGeometry(0.185, 14, 10), blackMaterial, [0, -0.93, -0.08], arm);
  mitten.scale.set(1, 0.88, 1.1);

  const pole = new THREE.Group();
  pole.position.set(0, -0.94, -0.08);
  pole.rotation.x = 0.48;
  arm.add(pole);
  addSkierMesh(new THREE.CylinderGeometry(0.027, 0.035, 1.56, 8), blackMaterial, [0, -0.78, 0], pole);
  addSkierMesh(
    new THREE.TorusGeometry(0.12, 0.025, 6, 14),
    goldMaterial,
    [0, -1.44, 0],
    pole,
    [Math.PI / 2, 0, 0],
  );

  return { rig: arm, pole };
}

const leftArm = createArmRig(-1);
const rightArm = createArmRig(1);
const leftArmRig = leftArm.rig;
const rightArmRig = rightArm.rig;
const leftPole = leftArm.pole;
const rightPole = rightArm.pole;

addSkierMesh(new THREE.SphereGeometry(0.41, 24, 18), skinMaterial, [0, 2.56, -0.04]);
addSkierMesh(new THREE.SphereGeometry(0.105, 12, 10), skinMaterial, [-0.405, 2.57, 0]);
addSkierMesh(new THREE.SphereGeometry(0.105, 12, 10), skinMaterial, [0.405, 2.57, 0]);

const hairBack = addSkierMesh(new THREE.SphereGeometry(0.37, 20, 14), snowMaterial, [0, 2.7, 0.17]);
hairBack.scale.set(1.02, 0.84, 0.66);
addSkierMesh(new THREE.SphereGeometry(0.18, 14, 10), snowMaterial, [-0.37, 2.56, 0.02]);
addSkierMesh(new THREE.SphereGeometry(0.18, 14, 10), snowMaterial, [0.37, 2.56, 0.02]);

const beardParts: Array<[number, number, number, number]> = [
  [0, 2.28, -0.29, 0.25],
  [-0.21, 2.35, -0.29, 0.21],
  [0.21, 2.35, -0.29, 0.21],
  [-0.33, 2.48, -0.2, 0.18],
  [0.33, 2.48, -0.2, 0.18],
  [0, 2.13, -0.21, 0.18],
];
for (const [x, y, z, radius] of beardParts) {
  addSkierMesh(new THREE.SphereGeometry(radius, 16, 12), snowMaterial, [x, y, z]);
}
const moustacheLeft = addSkierMesh(new THREE.SphereGeometry(0.12, 14, 10), snowMaterial, [-0.13, 2.47, -0.41]);
moustacheLeft.scale.set(1.28, 0.58, 0.72);
const moustacheRight = addSkierMesh(new THREE.SphereGeometry(0.12, 14, 10), snowMaterial, [0.13, 2.47, -0.41]);
moustacheRight.scale.set(1.28, 0.58, 0.72);

addSkierMesh(new THREE.SphereGeometry(0.095, 12, 10), new THREE.MeshStandardMaterial({ color: 0xe98470, roughness: 0.72 }), [0, 2.57, -0.45]);
addSkierMesh(new THREE.SphereGeometry(0.052, 10, 8), blackMaterial, [-0.135, 2.7, -0.392]);
addSkierMesh(new THREE.SphereGeometry(0.052, 10, 8), blackMaterial, [0.135, 2.7, -0.392]);
addSkierMesh(new THREE.SphereGeometry(0.09, 12, 10), snowMaterial, [-0.14, 2.82, -0.36]).scale.set(1.25, 0.35, 0.6);
addSkierMesh(new THREE.SphereGeometry(0.09, 12, 10), snowMaterial, [0.14, 2.82, -0.36]).scale.set(1.25, 0.35, 0.6);

const hatProfile = [
  new THREE.Vector2(0.46, 0),
  new THREE.Vector2(0.47, 0.16),
  new THREE.Vector2(0.43, 0.34),
  new THREE.Vector2(0.35, 0.53),
  new THREE.Vector2(0.24, 0.7),
  new THREE.Vector2(0.12, 0.84),
  new THREE.Vector2(0.02, 0.95),
];
const hatGeometry = new THREE.LatheGeometry(hatProfile, 28);
const hatPositions = hatGeometry.getAttribute("position") as THREE.BufferAttribute;
for (let i = 0; i < hatPositions.count; i++) {
  const t = hatPositions.getY(i) / 0.95;
  hatPositions.setX(i, hatPositions.getX(i) + t * t * 0.21);
  hatPositions.setZ(i, hatPositions.getZ(i) + t * t * 0.055);
}
hatPositions.needsUpdate = true;
hatGeometry.computeVertexNormals();
hatGeometry.computeBoundingSphere();

const hatGroup = new THREE.Group();
hatGroup.position.set(0, 2.89, 0.02);
hatGroup.rotation.z = -0.05;
skierRig.add(hatGroup);
addSkierMesh(hatGeometry, redMaterial, [0, 0, 0], hatGroup);
addSkierMesh(
  new THREE.TorusGeometry(0.47, 0.115, 9, 30),
  snowMaterial,
  [0, 0, 0],
  hatGroup,
  [Math.PI / 2, 0, 0],
);
addSkierMesh(new THREE.SphereGeometry(0.17, 14, 12), snowMaterial, [0.22, 0.96, 0.055], hatGroup);

const sack = addSkierMesh(new THREE.SphereGeometry(0.47, 18, 14), woodMaterial, [0.48, 1.67, 0.52]);
sack.scale.set(0.76, 0.95, 0.66);
addSkierMesh(new THREE.TorusGeometry(0.15, 0.052, 8, 18), goldMaterial, [0.48, 2.11, 0.5], skierRig, [Math.PI / 2, 0, 0]);

function createSnowflakeTexture(): THREE.CanvasTexture {
  const drawing = document.createElement("canvas");
  drawing.width = 64;
  drawing.height = 64;
  const context = drawing.getContext("2d") as CanvasRenderingContext2D;
  context.translate(32, 32);
  context.strokeStyle = "rgba(255, 255, 255, 0.98)";
  context.fillStyle = "rgba(255, 255, 255, 0.98)";
  context.lineCap = "round";

  for (let i = 0; i < 6; i++) {
    context.save();
    context.rotate((i * Math.PI) / 3);
    context.lineWidth = 3.4;
    context.beginPath();
    context.moveTo(0, -4);
    context.lineTo(0, -26);
    context.stroke();

    context.lineWidth = 2.2;
    context.beginPath();
    context.moveTo(0, -14);
    context.lineTo(-5, -19);
    context.moveTo(0, -14);
    context.lineTo(5, -19);
    context.moveTo(0, -21);
    context.lineTo(-3.5, -25);
    context.moveTo(0, -21);
    context.lineTo(3.5, -25);
    context.stroke();
    context.restore();
  }

  context.beginPath();
  context.arc(0, 0, 3.5, 0, Math.PI * 2);
  context.fill();

  const texture = new THREE.CanvasTexture(drawing);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

const snowCount = 940;
const snowPositions = new Float32Array(snowCount * 3);
const snowSpeeds = new Float32Array(snowCount);
const snowRng = mulberry32(19861225);
for (let i = 0; i < snowCount; i++) {
  snowPositions[i * 3] = -34 + snowRng() * 68;
  snowPositions[i * 3 + 1] = -8 + snowRng() * 38;
  snowPositions[i * 3 + 2] = -68 + snowRng() * 60;
  snowSpeeds[i] = 1.4 + snowRng() * 3.1;
}
const snowGeometry = new THREE.BufferGeometry();
snowGeometry.setAttribute("position", new THREE.BufferAttribute(snowPositions, 3));
const snowPoints = new THREE.Points(
  snowGeometry,
  new THREE.PointsMaterial({
    color: 0xffffff,
    map: createSnowflakeTexture(),
    size: 0.36,
    transparent: true,
    opacity: 0.92,
    alphaTest: 0.08,
    depthWrite: false,
    sizeAttenuation: true,
  }),
);
scene.add(snowPoints);

let mode: GameMode = "ready";
let speed = 0;
let yaw = 0;
let jumpOffset = 0;
let jumpVelocity = 0;
let airborne = false;
let bonusScore = 0;
let jumpCount = 0;
let elapsedTime = 0;
let distance = 0;
let furthestZ = START_Z;
let hudTimer = 0;
let offPiste = false;
let toastTimer = 0;
let skiPower = 0;
let skiPhase = 0;
let rhythmBoost = 0;
let currentCadence = 1.6;
const pressedKeys = new Set<string>();
let touchUiEnabled = false;
let touchLayout: TouchLayout = {
  steer: { ...DEFAULT_TOUCH_LAYOUT.steer },
  jump: { ...DEFAULT_TOUCH_LAYOUT.jump },
};
const activePointers = new Map<number, TouchAction>();
const touchState = {
  forward: false,
  backward: false,
  steer: 0,
};
let layoutEditing = false;
let selectedTouchAction: TouchAction = "steer";
let layoutDrag: {
  pointerId: number;
  action: TouchAction;
  offsetX: number;
  offsetY: number;
} | null = null;
let joystickPointerId: number | null = null;
let joystickTarget = 0;
let joystickSteer = 0;
let pseudoFullscreen = false;
let orientationLocked = false;
let exitingFullscreen = false;
let orientationHintShown = false;
let fullscreenAttemptedByNavigation = false;
const forward = new THREE.Vector3();
const desiredCamera = new THREE.Vector3();
const desiredLook = new THREE.Vector3();
const sunOffset = new THREE.Vector3(-18, 30, 14);
const sunAhead = new THREE.Vector3();
const sunScreenOffset = new THREE.Vector3(-64, 58, -150);
const sunHaloOffset = new THREE.Vector3(0, 0, 1);

function touchControlElement(action: TouchAction): HTMLElement {
  if (action === "steer") return joystick;
  return touchButtons.find((button) => button.dataset.touchAction === "jump") as HTMLElement;
}

function touchSizeLimits(action: TouchAction): [number, number] {
  return action === "steer" ? [96, 168] : [56, 112];
}

function loadTouchLayout(): void {
  try {
    const stored = window.localStorage.getItem(TOUCH_LAYOUT_STORAGE_KEY);
    if (!stored) return;
    const data = JSON.parse(stored) as Partial<Record<TouchAction, Partial<TouchLayoutItem>>>;
    for (const action of ["steer", "jump"] as const) {
      const item = data[action];
      if (!item) continue;
      const x = Number(item.x);
      const y = Number(item.y);
      const size = Number(item.size);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size)) continue;
      const [minSize, maxSize] = touchSizeLimits(action);
      touchLayout[action] = {
        x: clamp(x, 0.04, 0.96),
        y: clamp(y, 0.06, 0.94),
        size: clamp(size, minSize, maxSize),
      };
    }
  } catch {
    // Private browsing or invalid local data falls back to the default layout.
  }
}

function saveTouchLayout(): void {
  try {
    window.localStorage.setItem(TOUCH_LAYOUT_STORAGE_KEY, JSON.stringify(touchLayout));
  } catch {
    // Layout persistence is optional; controls still work for the current session.
  }
}

function clampTouchLayoutItem(action: TouchAction, item: TouchLayoutItem): void {
  const [minSize, maxSize] = touchSizeLimits(action);
  item.size = clamp(item.size, minSize, maxSize);
  const rect = host.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;

  const marginX = (item.size * 0.5 + 8) / rect.width;
  const marginY = (item.size * 0.5 + 8) / rect.height;
  item.x = clamp(item.x, Math.min(marginX, 0.5), Math.max(1 - marginX, 0.5));
  item.y = clamp(item.y, Math.min(marginY, 0.5), Math.max(1 - marginY, 0.5));
}

function applyTouchLayout(): void {
  for (const action of ["steer", "jump"] as const) {
    const item = touchLayout[action];
    clampTouchLayoutItem(action, item);
    const element = touchControlElement(action);
    element.style.left = `${item.x * 100}%`;
    element.style.top = `${item.y * 100}%`;
    element.style.width = `${item.size}px`;
    element.style.height = `${item.size}px`;
  }

  const selected = touchLayout[selectedTouchAction];
  const [minSize, maxSize] = touchSizeLimits(selectedTouchAction);
  controlSizeInput.min = String(minSize);
  controlSizeInput.max = String(maxSize);
  controlSizeInput.value = String(Math.round(selected.size));
  controlSizeValue.textContent = String(Math.round(selected.size));
}

function selectTouchAction(action: TouchAction): void {
  selectedTouchAction = action;
  joystick.classList.toggle("is-selected", action === "steer");
  for (const button of touchButtons) {
    button.classList.toggle("is-selected", button.dataset.touchAction === action);
  }
  applyTouchLayout();
}

function resetJoystick(): void {
  joystickPointerId = null;
  joystickTarget = 0;
  joystickSteer = 0;
  touchState.forward = false;
  touchState.backward = false;
  touchState.steer = 0;
  joystickKnob.style.transform = "translate(-50%, -50%)";
  joystick.setAttribute("aria-valuenow", "0");
}

function syncTouchState(): void {
  const joystickActive = joystickPointerId !== null && activePointers.get(joystickPointerId) === "steer";
  joystick.classList.toggle("is-active", joystickActive);
  for (const button of touchButtons) {
    const action = button.dataset.touchAction as TouchAction | undefined;
    button.classList.toggle("is-pressed", action ? activePointers.has(action) : false);
  }

  host.dataset.touchForward = String(touchState.forward);
  host.dataset.touchBackward = String(touchState.backward);
  host.dataset.touchSteer = joystickTarget.toFixed(3);
}

function updateJoystickFromPointer(event: PointerEvent): void {
  const rect = joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width * 0.5;
  const centerY = rect.top + rect.height * 0.5;
  const maxTravel = Math.max(24, rect.width * 0.32);
  let dx = (event.clientX - centerX) / maxTravel;
  let dy = (event.clientY - centerY) / maxTravel;
  const length = Math.hypot(dx, dy);
  if (length > 1) {
    dx /= length;
    dy /= length;
  }

  const normalizeAxis = (value: number): number => {
    const magnitude = Math.abs(value);
    if (magnitude <= JOYSTICK_DEADZONE) return 0;
    return Math.sign(value) * ((magnitude - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE));
  };
  const steer = -normalizeAxis(dx);
  const vertical = normalizeAxis(dy);
  const forward = vertical < -0.02;
  if (forward && !touchState.forward) {
    rhythmBoost = clamp(rhythmBoost + 0.18, 0, 1.15);
  }

  joystickTarget = steer;
  touchState.steer = steer;
  touchState.forward = forward;
  touchState.backward = vertical > 0.02;
  joystickKnob.style.transform = `translate(calc(-50% + ${dx * maxTravel}px), calc(-50% + ${dy * maxTravel}px))`;
  joystick.setAttribute("aria-valuenow", steer.toFixed(2));
  host.dataset.touchForward = String(touchState.forward);
  host.dataset.touchBackward = String(touchState.backward);
  host.dataset.touchSteer = steer.toFixed(3);
}

function updateTouchUiMode(): void {
  const forced = document.documentElement.dataset.forceTouchUi === "1";
  const coarsePointer =
    window.matchMedia("(pointer: coarse)").matches ||
    window.matchMedia("(any-pointer: coarse)").matches ||
    window.matchMedia("(hover: none)").matches ||
    navigator.maxTouchPoints > 0;
  touchUiEnabled = forced || coarsePointer || window.innerWidth <= 820;
  document.documentElement.classList.toggle("touch-ui", touchUiEnabled);
}

function nativeFullscreenElement(): Element | null {
  const legacyDocument = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitCurrentFullScreenElement?: Element | null;
  };
  return (
    document.fullscreenElement ??
    legacyDocument.webkitFullscreenElement ??
    legacyDocument.webkitCurrentFullScreenElement ??
    null
  );
}

function syncFullscreenUi(): void {
  const active = pseudoFullscreen || nativeFullscreenElement() !== null;
  document.documentElement.classList.toggle("mobile-game-fullscreen", pseudoFullscreen);
  host.dataset.fullscreen = String(active);
}

async function requestNativeFullscreen(): Promise<boolean> {
  const legacyHost = host as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
    webkitRequestFullScreen?: () => Promise<void> | void;
  };
  try {
    if (typeof host.requestFullscreen === "function") {
      await host.requestFullscreen({ navigationUI: "hide" });
      return true;
    }
    if (typeof legacyHost.webkitRequestFullscreen === "function") {
      await legacyHost.webkitRequestFullscreen();
      return true;
    }
    if (typeof legacyHost.webkitRequestFullScreen === "function") {
      await legacyHost.webkitRequestFullScreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function lockLandscapeOrientation(): Promise<void> {
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  const legacyScreen = screen as Screen & {
    mozLockOrientation?: (orientation: string) => boolean;
  };
  try {
    if (orientation && typeof orientation.lock === "function") {
      await orientation.lock("landscape");
      orientationLocked = true;
    } else if (typeof legacyScreen.mozLockOrientation === "function") {
      orientationLocked = legacyScreen.mozLockOrientation("landscape");
    }
  } catch {
    orientationLocked = false;
  }
}

async function enterFullscreenMode(): Promise<void> {
  const native = await requestNativeFullscreen();
  pseudoFullscreen = !native;
  if (native) await lockLandscapeOrientation();
  syncFullscreenUi();
  resizeGame();
  window.setTimeout(resizeGame, 180);
  if (
    touchUiEnabled &&
    !orientationLocked &&
    window.innerHeight > window.innerWidth &&
    !orientationHintShown
  ) {
    orientationHintShown = true;
    window.setTimeout(() => showToast("请将手机旋转到横屏"), 220);
  }
}

async function exitFullscreenMode(): Promise<void> {
  exitingFullscreen = true;
  const legacyDocument = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    webkitCancelFullScreen?: () => Promise<void> | void;
    mozCancelFullScreen?: () => Promise<void> | void;
  };
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
      await document.exitFullscreen();
    } else if (legacyDocument.webkitFullscreenElement && typeof legacyDocument.webkitExitFullscreen === "function") {
      await legacyDocument.webkitExitFullscreen();
    } else if (
      legacyDocument.webkitCurrentFullScreenElement &&
      typeof legacyDocument.webkitCancelFullScreen === "function"
    ) {
      await legacyDocument.webkitCancelFullScreen();
    } else if (typeof legacyDocument.mozCancelFullScreen === "function") {
      await legacyDocument.mozCancelFullScreen();
    }
  } catch {
    // The fallback class is still removed below.
  }

  const orientation = screen.orientation as ScreenOrientation & { unlock?: () => void };
  const legacyScreen = screen as Screen & { mozUnlockOrientation?: () => void };
  try {
    if (orientation && typeof orientation.unlock === "function") {
      orientation.unlock();
    } else if (typeof legacyScreen.mozUnlockOrientation === "function") {
      legacyScreen.mozUnlockOrientation();
    }
  } catch {
    // Orientation unlock support varies between browsers.
  }
  orientationLocked = false;
  orientationHintShown = false;
  pseudoFullscreen = false;
  exitingFullscreen = false;
  syncFullscreenUi();
  resizeGame();
}

function setLayoutEditing(enabled: boolean): void {
  layoutEditing = enabled;
  host.classList.toggle("layout-editing", enabled);
  layoutToggle.classList.toggle("active", enabled);
  layoutToggle.setAttribute("aria-pressed", String(enabled));
  layoutToggle.textContent = enabled ? "完成" : "布局";
  layoutPanel.hidden = !enabled;

  if (enabled) {
    if (mode === "playing") pauseRun();
    activePointers.clear();
    layoutDrag = null;
    resetJoystick();
    syncTouchState();
    selectTouchAction(selectedTouchAction);
  } else {
    layoutDrag = null;
    saveTouchLayout();
  }

  updateOverlay();
}

function handleTouchPointerDown(event: PointerEvent): void {
  const element = event.currentTarget as HTMLElement;
  const action = element.dataset.touchAction as TouchAction | undefined;
  if (!action) return;
  event.preventDefault();

  try {
    element.setPointerCapture(event.pointerId);
  } catch {
    // Synthetic verification events do not always own an active pointer.
  }

  if (layoutEditing) {
    selectTouchAction(action);
    const elementRect = element.getBoundingClientRect();
    layoutDrag = {
      pointerId: event.pointerId,
      action,
      offsetX: event.clientX - (elementRect.left + elementRect.width * 0.5),
      offsetY: event.clientY - (elementRect.top + elementRect.height * 0.5),
    };
    return;
  }

  if (action === "jump") {
    activePointers.set(event.pointerId, "jump");
    tryJump();
    syncTouchState();
    return;
  }

  if (joystickPointerId !== null) return;
  activePointers.set(event.pointerId, "steer");
  joystickPointerId = event.pointerId;
  updateJoystickFromPointer(event);
  syncTouchState();
}

function handleTouchPointerMove(event: PointerEvent): void {
  if (layoutEditing && layoutDrag && layoutDrag.pointerId === event.pointerId) {
    event.preventDefault();
    const rect = host.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const item = touchLayout[layoutDrag.action];
    item.x = (event.clientX - rect.left - layoutDrag.offsetX) / rect.width;
    item.y = (event.clientY - rect.top - layoutDrag.offsetY) / rect.height;
    applyTouchLayout();
    return;
  }

  if (!layoutEditing && event.pointerId === joystickPointerId) {
    event.preventDefault();
    updateJoystickFromPointer(event);
  }
}

function releaseTouchPointer(event: PointerEvent): void {
  if (layoutDrag && layoutDrag.pointerId === event.pointerId) {
    layoutDrag = null;
    applyTouchLayout();
    saveTouchLayout();
    return;
  }

  if (activePointers.get(event.pointerId) === "steer") {
    activePointers.delete(event.pointerId);
    resetJoystick();
    syncTouchState();
    return;
  }

  if (activePointers.delete(event.pointerId)) {
    syncTouchState();
  }
}

for (const element of [joystick, ...touchButtons]) {
  element.addEventListener("pointerdown", handleTouchPointerDown);
  element.addEventListener("pointermove", handleTouchPointerMove);
  element.addEventListener("pointerup", releaseTouchPointer);
  element.addEventListener("pointercancel", releaseTouchPointer);
  element.addEventListener("lostpointercapture", releaseTouchPointer);
  element.addEventListener("contextmenu", (event) => event.preventDefault());
}

backToCadButton.addEventListener("click", () => {
  void exitFullscreenMode().then(() => {
    document.getElementById("nav-cad")?.click();
  });
});
layoutToggle.addEventListener("click", () => setLayoutEditing(!layoutEditing));

layoutReset.addEventListener("click", () => {
  touchLayout = {
    steer: { ...DEFAULT_TOUCH_LAYOUT.steer },
    jump: { ...DEFAULT_TOUCH_LAYOUT.jump },
  };
  selectTouchAction("steer");
  resetJoystick();
  saveTouchLayout();
  showToast("按键布局已恢复默认");
});

controlSizeInput.addEventListener("input", () => {
  const item = touchLayout[selectedTouchAction];
  const [minSize, maxSize] = touchSizeLimits(selectedTouchAction);
  item.size = clamp(Number(controlSizeInput.value), minSize, maxSize);
  controlSizeValue.textContent = String(Math.round(item.size));
  applyTouchLayout();
});

controlSizeInput.addEventListener("change", () => saveTouchLayout());

const handleFullscreenChange = (): void => {
  if (!exitingFullscreen && isGamePage() && touchUiEnabled && nativeFullscreenElement() === null) {
    pseudoFullscreen = true;
  }
  syncFullscreenUi();
  resizeGame();
};
document.addEventListener("fullscreenchange", handleFullscreenChange);
document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
document.addEventListener("mozfullscreenchange", handleFullscreenChange);
window.addEventListener("orientationchange", () => window.setTimeout(resizeGame, 120));
window.addEventListener("resize", resizeGame);
window.visualViewport?.addEventListener("resize", resizeGame);

loadTouchLayout();
updateTouchUiMode();
applyTouchLayout();
syncFullscreenUi();
syncTouchState();

function currentForward(target = forward): THREE.Vector3 {
  return target.set(-Math.sin(yaw), 0, -Math.cos(yaw));
}

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function currentScore(): number {
  return Math.max(0, Math.floor(distance * 0.8) + bonusScore + jumpCount * 30);
}

function updateHud(): void {
  scoreText.textContent = String(currentScore()).padStart(4, "0");
  timeText.textContent = formatTime(elapsedTime);
  distanceText.textContent = `${Math.floor(distance)} M`;
  speedText.textContent = String(Math.round(speed * 3.6));
  speedBar.style.width = `${clamp((Math.abs(speed) / MAX_SPEED) * 100, 0, 100)}%`;
  host.dataset.jumps = String(jumpCount);
  host.dataset.distance = String(Math.floor(distance));
  host.dataset.speed = speed.toFixed(2);
  host.dataset.yaw = yaw.toFixed(4);
  host.dataset.skiPower = skiPower.toFixed(2);
  host.dataset.cadence = currentCadence.toFixed(2);
  host.dataset.reverse = String(speed < -0.05);
  host.dataset.joystickSteer = joystickSteer.toFixed(3);

  const drivingForward = pressedKeys.has("KeyW") || touchState.forward;
  const drivingBackward = pressedKeys.has("KeyS") || touchState.backward;

  const state =
    mode === "ready"
      ? "等待出发"
      : mode === "playing"
        ? airborne
          ? "腾空"
          : drivingBackward && speed > 0.3
            ? "刹车"
            : speed < -0.3
              ? "倒滑"
              : drivingForward
            ? `蹬雪 ${currentCadence.toFixed(1)}`
            : "滑行中"
        : mode === "paused"
          ? "已暂停"
          : "摔倒";
  stateChip.textContent = state;
}

function showToast(message: string): void {
  toast.textContent = message;
  toast.classList.remove("show");
  void toast.offsetWidth;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 900);
}

function updateOverlay(): void {
  const visible = mode !== "playing" && !layoutEditing;
  overlay.hidden = !visible;
  host.dataset.mode = mode;

  if (!visible) return;

  if (mode === "ready") {
    overlayKicker.textContent = "ENDLESS POLAR RUN";
    overlayTitle.textContent = "Santa Ski";
    overlayCopy.textContent = "无尽雪道没有终点。保持节奏，越过障碍，刷新最远距离。";
    primaryLabel.textContent = "开始滑行";
  } else if (mode === "paused") {
    overlayKicker.textContent = "RUN PAUSED";
    overlayTitle.textContent = "雪道已暂停";
    overlayCopy.textContent = touchUiEnabled
      ? "点击继续，或使用右上角布局按钮调整操作区域。"
      : "按 Enter，或点击按钮继续当前滑行。";
    primaryLabel.textContent = "继续滑行";
  } else if (mode === "crashed") {
    overlayKicker.textContent = "WIPEOUT";
    overlayTitle.textContent = "撞上障碍了";
    overlayCopy.textContent = touchUiEnabled
      ? "接近障碍时点击跳跃，再倾斜手机调整落点。"
      : "接近障碍时按空格腾空，再调整方向落回雪道。";
    primaryLabel.textContent = "重新出发";
  }
}

function setMode(nextMode: GameMode): void {
  mode = nextMode;
  updateOverlay();
  updateHud();
}

function resetInfiniteWorld(): void {
  worldRng = mulberry32(WORLD_SEED);

  terrainTiles.forEach((tile, index) => {
    tile.position.z = TERRAIN_FIRST_CENTER_Z - index * TERRAIN_TILE_LENGTH;
    updateTerrainTile(tile);
  });

  for (const peak of mountainPeaks) placePeak(peak, peak.initialZ);

  nextPineZ = 38;
  pines.forEach((tree, index) => {
    const side: -1 | 1 = index % 2 === 0 ? -1 : 1;
    placePine(tree, side, nextPineZ);
    nextPineZ -= 10 + worldRng() * 6;
  });

  nextObstacleZ = -20;
  obstaclePlacementCount = 0;
  lastObstacleZ = -38;
  lastObstacleX = 0;
  for (const obstacle of obstacles) placeObstacle(obstacle);

  nextGiftZ = -54;
  for (const gift of gifts) placeGift(gift);
}

function updateInfiniteWorld(): void {
  const pz = skierRoot.position.z;
  let farthestTileZ = Math.min(...terrainTiles.map((tile) => tile.position.z));
  for (const tile of terrainTiles) {
    if (tile.position.z - TERRAIN_TILE_LENGTH * 0.5 > pz + 80) {
      tile.position.z = farthestTileZ - TERRAIN_TILE_LENGTH;
      farthestTileZ = tile.position.z;
      updateTerrainTile(tile);
    }
  }

  let farthestPeakZ = Math.min(...mountainPeaks.map((peak) => peak.z));
  for (const peak of mountainPeaks) {
    if (peak.z > pz + 130) {
      farthestPeakZ -= 62;
      placePeak(peak, farthestPeakZ);
    }
  }

  for (const tree of pines) {
    if (tree.position.z <= pz + 48) continue;
    const nextSide: -1 | 1 = tree.userData.side === -1 ? 1 : -1;
    placePine(tree, nextSide, nextPineZ);
    nextPineZ -= 10 + worldRng() * 6;
  }

  for (const obstacle of obstacles) {
    if (obstacle.z <= pz + 42) continue;
    placeObstacle(obstacle);
  }

  for (const gift of gifts) {
    if (gift.group.position.z <= pz + 42) continue;
    placeGift(gift);
  }
}

function resetRun(): void {
  speed = 0;
  yaw = 0;
  jumpOffset = 0;
  jumpVelocity = 0;
  airborne = false;
  bonusScore = 0;
  jumpCount = 0;
  elapsedTime = 0;
  distance = 0;
  furthestZ = START_Z;
  offPiste = false;
  skiPower = 0;
  skiPhase = 0;
  rhythmBoost = 0;
  currentCadence = 1.6;
  pressedKeys.clear();
  activePointers.clear();
  resetJoystick();
  syncTouchState();
  resetInfiniteWorld();

  skierRoot.position.set(0, terrainHeight(0, START_Z), START_Z);
  skierRoot.rotation.y = 0;
  skierRig.rotation.set(0, 0, 0);
  skierRig.position.y = 0;
  leftLegRig.position.set(-0.34, 0.43, 0);
  rightLegRig.position.set(0.34, 0.43, 0);
  leftSki.rotation.set(0, 0, 0);
  rightSki.rotation.set(0, 0, 0);
  leftArmRig.rotation.x = 0;
  rightArmRig.rotation.x = 0;
  leftPole.rotation.x = 0.48;
  rightPole.rotation.x = 0.48;
  scarfTail.rotation.set(0, 0, 0);
  hatGroup.rotation.z = -0.05;
  hatGroup.rotation.x = 0;

  currentForward();
  desiredCamera.copy(skierRoot.position).addScaledVector(forward, -8.8);
  desiredCamera.y += 4.55;
  camera.position.copy(desiredCamera);
  desiredLook.copy(skierRoot.position).addScaledVector(forward, 8);
  desiredLook.y += 1.75;
  cameraLook.copy(desiredLook);
  camera.lookAt(cameraLook);
  camera.fov = 56;
  camera.updateProjectionMatrix();

  updateHud();
}

function startOrRestart(): void {
  if (touchUiEnabled && nativeFullscreenElement() === null && !fullscreenAttemptedByNavigation) {
    void enterFullscreenMode();
  }

  if (layoutEditing) setLayoutEditing(false);

  if (mode === "paused") {
    setMode("playing");
    return;
  }

  if (mode === "crashed") {
    resetRun();
  }

  speed = 8.5;
  elapsedTime = 0;
  setMode("playing");
  showToast("出发!");
}

function pauseRun(): void {
  if (mode !== "playing") return;
  pressedKeys.clear();
  activePointers.clear();
  resetJoystick();
  syncTouchState();
  setMode("paused");
}

function crashInto(obstacle: Obstacle): void {
  if (mode !== "playing") return;
  pressedKeys.clear();
  speed = 0;
  skierRig.rotation.z = 0.58;
  setMode("crashed");
  overlayTitle.textContent = `撞上${obstacle.label}`;
}

function tryJump(): void {
  if (mode !== "playing" || airborne) return;
  airborne = true;
  jumpCount++;
  jumpVelocity = JUMP_VELOCITY;
  jumpOffset = 0.02;
  showToast("腾空!");
  updateHud();
}

function collectGift(gift: Gift): void {
  gift.collected = true;
  gift.group.visible = false;
  bonusScore += 100;
  showToast("礼物 +100");
}

function checkCourseObjects(): void {
  const px = skierRoot.position.x;
  const pz = skierRoot.position.z;

  for (const obstacle of obstacles) {
    if (Math.abs(pz - obstacle.z) > obstacle.halfZ + 0.72) continue;
    if (Math.abs(px - obstacle.x) > obstacle.halfX + 0.5) continue;
    if (jumpOffset < obstacle.clearance) {
      crashInto(obstacle);
      return;
    }
  }

  for (const gift of gifts) {
    if (gift.collected) continue;
    if (Math.hypot(px - gift.x, pz - gift.z) < 1.45) collectGift(gift);
  }
}

function updateSkier(dt: number): void {
  const accelerating = pressedKeys.has("KeyW") || touchState.forward;
  const reversing = pressedKeys.has("KeyS") || touchState.backward;
  const keySteer = (pressedKeys.has("KeyA") ? 1 : 0) - (pressedKeys.has("KeyD") ? 1 : 0);
  joystickSteer = damp(joystickSteer, joystickTarget, 12, dt);
  const steer = clamp(Math.abs(keySteer) > 0.01 ? keySteer : joystickSteer, -1, 1);

  if (accelerating) speed += 11.5 * dt;
  if (reversing) speed -= (speed > 0.2 ? 24 : 7.5) * dt;
  const reversePower = reversing && speed <= 0.2;
  const drag = reversing ? (reversePower ? 0.14 : 2.1) : accelerating ? 0.08 : 0.32;
  speed *= Math.exp(-drag * dt);
  speed = clamp(speed, -MAX_REVERSE_SPEED, MAX_SPEED);
  if (Math.abs(speed) < 0.025) speed = 0;

  const speedRatio = Math.abs(speed) / MAX_SPEED;
  const powering = accelerating || reversePower;
  skiPower = damp(skiPower, powering ? 1 : 0, powering ? 4.2 : 2.4, dt);
  rhythmBoost = damp(rhythmBoost, 0, 2.7, dt);
  currentCadence = 1.5 + skiPower * (5.2 + speedRatio * 1.5) + rhythmBoost * 2.3;
  if (Math.abs(speed) > 0.18 && !(reversing && speed > 0.2)) {
    skiPhase += currentCadence * dt * (speed < 0 ? -0.7 : 1);
  }
  host.dataset.cadence = currentCadence.toFixed(2);
  host.dataset.skiPower = skiPower.toFixed(2);
  host.dataset.joystickSteer = joystickSteer.toFixed(3);

  if (Math.abs(speed) > 0.08) {
    const turnRate = 0.42 + speedRatio * 0.92;
    const movementSteer = speed < -0.2 ? -steer : steer;
    yaw += movementSteer * turnRate * dt * (airborne ? 0.56 : 1) * (speed < 0 ? 0.72 : 1);
  }

  currentForward();
  skierRoot.position.x += forward.x * speed * dt;
  skierRoot.position.z += forward.z * speed * dt;
  if (speed < 0 && skierRoot.position.z > furthestZ + 36) {
    skierRoot.position.z = furthestZ + 36;
    speed = 0;
  }
  furthestZ = Math.min(furthestZ, skierRoot.position.z);

  if (Math.abs(skierRoot.position.x) > OFF_PISTE_X) {
    skierRoot.position.x = clamp(skierRoot.position.x, -OFF_PISTE_X, OFF_PISTE_X);
    speed *= Math.exp(-1.3 * dt);
    if (!offPiste && Math.abs(speed) > 3) {
      offPiste = true;
      showToast("回到雪道");
    }
  } else {
    offPiste = false;
  }

  if (airborne) {
    jumpVelocity -= GRAVITY * dt;
    jumpOffset += jumpVelocity * dt;
    if (jumpOffset <= 0) {
      jumpOffset = 0;
      jumpVelocity = 0;
      airborne = false;
    }
  }

  skierRoot.position.y = terrainHeight(skierRoot.position.x, skierRoot.position.z) + jumpOffset;
  skierRoot.rotation.y = yaw;

  const leanTarget = steer * 0.25 * clamp(speedRatio * 1.35, 0, 1);
  skierRig.rotation.z = damp(skierRig.rotation.z, leanTarget, 7.5, dt);
  skierRig.rotation.x = damp(skierRig.rotation.x, airborne ? -0.16 : -0.045 * speedRatio, 7, dt);

  const stroke = Math.sin(skiPhase);
  const stride = skiPower * (0.35 + clamp(speedRatio * 1.4, 0, 1) * 0.65) * (airborne ? 0.4 : 1);
  const legTravel = stroke * 0.34 * stride;
  leftLegRig.position.z = legTravel;
  rightLegRig.position.z = -legTravel;
  leftLegRig.position.y = 0.43 + Math.max(0, -stroke) * 0.06 * stride;
  rightLegRig.position.y = 0.43 + Math.max(0, stroke) * 0.06 * stride;
  leftLegRig.rotation.x = -stroke * 0.1 * stride;
  rightLegRig.rotation.x = stroke * 0.1 * stride;

  leftSki.rotation.y = steer * 0.06 * clamp(speedRatio + 0.25, 0, 1);
  rightSki.rotation.y = steer * 0.06 * clamp(speedRatio + 0.25, 0, 1);
  leftSki.rotation.z = damp(leftSki.rotation.z, -stroke * 0.025 * stride, 10, dt);
  rightSki.rotation.z = damp(rightSki.rotation.z, stroke * 0.025 * stride, 10, dt);

  leftArmRig.rotation.x = damp(leftArmRig.rotation.x, stroke * 0.62 * stride, 11, dt);
  rightArmRig.rotation.x = damp(rightArmRig.rotation.x, -stroke * 0.62 * stride, 11, dt);
  leftPole.rotation.x = damp(leftPole.rotation.x, 0.48 + stroke * 0.26 * stride, 12, dt);
  rightPole.rotation.x = damp(rightPole.rotation.x, 0.48 - stroke * 0.26 * stride, 12, dt);

  skierRig.position.y = airborne ? 0 : Math.abs(stroke) * 0.055 * stride;
  scarfTail.rotation.x = damp(
    scarfTail.rotation.x,
    -0.18 * speedRatio + Math.sin(skiPhase + 0.7) * 0.16 * stride,
    8,
    dt,
  );
  scarfTail.rotation.z = damp(
    scarfTail.rotation.z,
    Math.sin(skiPhase * 0.62) * 0.13 * stride + steer * 0.08,
    8,
    dt,
  );
  hatGroup.rotation.z = damp(
    hatGroup.rotation.z,
    -0.05 - steer * 0.035 + Math.sin(skiPhase + 0.5) * 0.025 * stride,
    7,
    dt,
  );
  hatGroup.rotation.x = damp(hatGroup.rotation.x, -0.035 * speedRatio - 0.02 * stride, 7, dt);
}

function updateCamera(dt: number): void {
  currentForward();
  const speedRatio = Math.abs(speed) / MAX_SPEED;

  desiredCamera.copy(skierRoot.position).addScaledVector(forward, -8.8);
  desiredCamera.y += 4.55;
  camera.position.lerp(desiredCamera, 1 - Math.exp(-4.7 * dt));

  desiredLook.copy(skierRoot.position).addScaledVector(forward, 8);
  desiredLook.y += 1.75;
  cameraLook.lerp(desiredLook, 1 - Math.exp(-6.8 * dt));
  camera.lookAt(cameraLook);

  const targetFov = 56 + speedRatio * 6.5;
  camera.fov = damp(camera.fov, targetFov, 3.6, dt);
  camera.updateProjectionMatrix();
  skyDome.position.copy(camera.position);

  sun.position.copy(skierRoot.position).add(sunOffset);
  sunAhead.copy(skierRoot.position).addScaledVector(forward, 14);
  sun.target.position.copy(sunAhead);
  sun.target.updateMatrixWorld();

  sunDisc.position.copy(camera.position).add(sunScreenOffset);
  sunHalo.position.copy(sunDisc.position).add(sunHaloOffset);
  sunDisc.lookAt(camera.position);
  sunHalo.lookAt(camera.position);
}

function updateSnow(dt: number): void {
  const positions = snowGeometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < snowCount; i++) {
    let x = positions.getX(i) + dt * (0.32 + snowSpeeds[i] * 0.09);
    let y = positions.getY(i) - dt * snowSpeeds[i];
    const z = positions.getZ(i);
    if (x > 34) x = -34;
    if (y < -8) y = 32;
    positions.setXYZ(i, x, y, z);
  }
  positions.needsUpdate = true;
  snowPoints.position.copy(camera.position);
}

function updateGifts(now: number): void {
  for (const gift of gifts) {
    if (gift.collected) continue;
    gift.group.rotation.y = now * 0.00105 + gift.phase;
    gift.group.position.y = gift.baseY + Math.sin(now * 0.0024 + gift.phase) * 0.12;
  }
}

function updateGame(dt: number): void {
  elapsedTime += dt;
  updateSkier(dt);
  distance = Math.max(distance, Math.max(0, START_Z - skierRoot.position.z));
  updateInfiniteWorld();
  checkCourseObjects();

  hudTimer += dt;
  if (hudTimer >= 0.08) {
    hudTimer = 0;
    updateHud();
  }
}

function resizeGame(): void {
  updateTouchUiMode();
  const rect = host.getBoundingClientRect();
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  applyTouchLayout();
}

primaryButton.addEventListener("click", startOrRestart);

window.addEventListener("keydown", (event) => {
  if (!isGamePage()) return;

  const gameKey = ["KeyW", "KeyA", "KeyS", "KeyD", "Space", "Enter", "KeyR", "Escape"].includes(event.code);
  if (!gameKey) return;
  event.preventDefault();

  if (event.code === "Escape" && layoutEditing) {
    setLayoutEditing(false);
    return;
  }

  if (layoutEditing) return;

  if (event.code === "Enter" && mode !== "playing" && !event.repeat) {
    startOrRestart();
    return;
  }

  if (event.code === "KeyR" && mode !== "ready" && !event.repeat) {
    resetRun();
    speed = 8.5;
    setMode("playing");
    return;
  }

  pressedKeys.add(event.code);

  if (event.code === "KeyW" && !event.repeat) {
    rhythmBoost = clamp(rhythmBoost + 0.22, 0, 1.15);
  }

  if (event.code === "Space" && !event.repeat) tryJump();
});

window.addEventListener("keyup", (event) => {
  pressedKeys.delete(event.code);
});

window.addEventListener("blur", () => {
  pressedKeys.clear();
  activePointers.clear();
  resetJoystick();
  syncTouchState();
});

window.addEventListener("forma:pagechange", (event) => {
  const page = (event as CustomEvent<{ page: string }>).detail.page;
  if (page === "ski") {
    resizeGame();
    if (touchUiEnabled && nativeFullscreenElement() === null) {
      fullscreenAttemptedByNavigation = true;
      void enterFullscreenMode();
    }
    return;
  }

  fullscreenAttemptedByNavigation = false;
  if (nativeFullscreenElement() !== null || pseudoFullscreen) void exitFullscreenMode();
  if (layoutEditing) setLayoutEditing(false);
  if (mode === "playing") pauseRun();
});

window.addEventListener("pagehide", () => {
  if (nativeFullscreenElement() !== null || pseudoFullscreen) void exitFullscreenMode();
});

new ResizeObserver(resizeGame).observe(host);
resizeGame();
resetRun();
setMode("ready");
if (isGamePage() && touchUiEnabled) void enterFullscreenMode();

let previousFrame = performance.now();
function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min((now - previousFrame) / 1000, 0.04);
  previousFrame = now;

  if (!isGamePage()) return;

  updateSnow(dt);
  updateGifts(now);

  if (mode === "playing") updateGame(dt);
  updateCamera(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
