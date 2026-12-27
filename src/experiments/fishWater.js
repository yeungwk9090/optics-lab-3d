import * as THREE from 'three';
import { BENCH_CONSTANTS } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  radToDeg,
  snellRefract,
} from '../utils/opticsMath.js';

// ─── Tank & Optical Geometry Constants (XY Plane, z = 0) ─────────────
const TANK_LEFT = -5.2;
const TANK_RIGHT = 5.4;
const TANK_WIDTH = TANK_RIGHT - TANK_LEFT; // 10.6
const TANK_CENTER_X = (TANK_LEFT + TANK_RIGHT) / 2; // +0.1
const TANK_DEPTH_Z = 2.8;
const TANK_HALF_Z = TANK_DEPTH_Z / 2; // 1.4

const BASE_HEIGHT = 0.25;
const SAND_TOP_Y = 0.25;
const Y_SURF = 4.6;
const WATER_HEIGHT = Y_SURF - SAND_TOP_Y; // 4.35
const TANK_TOP_Y = 5.0; // Glass rim extends slightly above water surface
const WORLD_PER_M = 0.85; // 4.5 m max depth -> 3.825 world units -> y_fish = 0.775 (> 0.25 sand)
const X_FISH = -2.2;
const N_AIR = 1.0;

const RAY_HALF_SPREAD_DEG = 2.2;
const ARC_SEGMENTS = 28;
const WAVE_SEG_X = 48;
const WAVE_SEG_Z = 8;

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M1.5 5.2C3 4 4.5 4 6 5.2C7.5 6.4 9 6.4 10.5 5.2C12 4 13.5 4 15 5.2C15.8 5.8 16.2 5.9 16.5 5.8" stroke="#38bdf8" />
  <path d="M4.2 12.1C5.8 9.9 8.8 9.7 11.2 11.9C8.8 14.1 5.8 13.9 4.2 12.1Z" fill="rgba(251, 146, 60, 0.28)" stroke="#fb923c" />
  <path d="M11.1 11.9L13.8 10.1V13.7L11.1 11.9Z" fill="rgba(251, 146, 60, 0.22)" stroke="#fb923c" />
  <circle cx="6.6" cy="11.6" r="0.65" fill="currentColor" stroke="none" />
</svg>`;

const COLORS = Object.freeze({
  waterRay: 0x38bdf8,
  airRay: 0xfde047,
  secondRay: 0x7dd3fc,
  virtualExt: 0x22d3ee,
  tirRay: 0xfb7185,
  normal: 0x94a3b8,
  critCone: 0x67e8f9,
  realBracket: 0xfb923c,
  appBracket: 0x22d3ee,
  shiftLine: 0xfbbf24,
  arcWater: 0x38bdf8,
  arcAir: 0xfde047,
  arcCrit: 0x67e8f9,
  arcTir: 0xfb7185,
  fishBody: 0xf97316,
  fishBelly: 0xfdba74,
  fishFin: 0xfb923c,
  ghostFish: 0x22d3ee,
});

// ─── Module Runtime State ────────────────────────────────────────────
let state = null;

// Reusable scratch vectors (avoid per-frame allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _normDown = new THREE.Vector3(0, -1, 0);
const _upY = new THREE.Vector3(0, 1, 0);

// ─── Math & Physics Helpers ──────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Exact analytic apparent depth & lateral shift along the caustic evolute
 * for a narrow bundle of rays around viewing angle thetaAirRad in air.
 *
 *   d' = d * (cos θ_air / cos θ_water)^3 / n
 *   Δx = d * tan θ_water * [1 - (cos θ_air / cos θ_water)^2]
 */
function analyticApparent(dMeters, thetaAirRad, nWater) {
  const n = Math.max(1.0, nWater);
  if (n <= 1.0005) {
    return {
      dApp: dMeters,
      dxShift: 0,
      thetaWater: thetaAirRad,
    };
  }
  const sinA = Math.sin(thetaAirRad);
  const cosA = Math.max(1e-4, Math.cos(thetaAirRad));
  const sinW = clamp(sinA / n, 0, 0.9999);
  const thetaW = Math.asin(sinW);
  const cosW = Math.max(1e-4, Math.cos(thetaW));
  const ratio = cosA / cosW;
  const dApp = dMeters * (ratio * ratio * ratio) / n;
  const dxShift = dMeters * Math.tan(thetaW) * (1 - ratio * ratio);
  return { dApp, dxShift, thetaWater: thetaW };
}

/**
 * 2D intersection of two backward ray extensions from (x1, Y_SURF) and (x2, Y_SURF)
 * heading downward with angles a1, a2 measured from the -Y normal toward -X.
 *
 * Line k: x(y) = xk - (Y_SURF - y) * tan(ak)
 */
function intersectBackwardExtensions(x1, a1Rad, x2, a2Rad) {
  const t1 = Math.tan(a1Rad);
  const t2 = Math.tan(a2Rad);
  const denom = t2 - t1;
  if (Math.abs(denom) < 1e-6) {
    return null;
  }
  const dAppWorld = (x2 - x1) / denom;
  const xApp = x1 - dAppWorld * t1;
  const yApp = Y_SURF - dAppWorld;
  return { xApp, yApp, dAppWorld };
}

/**
 * Clip a ray starting at (ox, oy) with unit direction (dx, dy) against a box region.
 */
function clipRayToBox(ox, oy, dx, dy, xMin, xMax, yMin, yMax, maxLen = 14) {
  let tBest = maxLen;
  if (dx > 1e-6) tBest = Math.min(tBest, (xMax - ox) / dx);
  else if (dx < -1e-6) tBest = Math.min(tBest, (xMin - ox) / dx);
  if (dy > 1e-6) tBest = Math.min(tBest, (yMax - oy) / dy);
  else if (dy < -1e-6) tBest = Math.min(tBest, (yMin - oy) / dy);
  tBest = Math.max(0.05, tBest);
  return { x: ox + dx * tBest, y: oy + dy * tBest, t: tBest };
}

// ─── Procedural Textures & Geometry Builders ─────────────────────────
function createSandTexture() {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#c29b61');
  grad.addColorStop(0.5, '#a9824c');
  grad.addColorStop(1, '#8c6a3c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Deterministic subtle sand ripples & mineral grains
  for (let i = 0; i < 6; i += 1) {
    const ry = 18 + i * 19;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 232, 185, 0.22)' : 'rgba(92, 62, 30, 0.2)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const y = ry + Math.sin((x / w) * Math.PI * 6 + i * 1.1) * 4;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 900; i += 1) {
    const px = rand() * w;
    const py = rand() * h;
    const r = 0.7 + rand() * 1.8;
    ctx.fillStyle = rand() > 0.48 ? 'rgba(255, 240, 200, 0.26)' : 'rgba(72, 48, 22, 0.24)';
    ctx.fillRect(px, py, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1);
  return tex;
}

function buildWaterTank() {
  const tankGroup = new THREE.Group();
  tankGroup.name = 'cutawayWaterTank';

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x162032,
    roughness: 0.38,
    metalness: 0.8,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.28,
    metalness: 0.88,
  });

  // Heavy anodized base plinth resting directly on bench rail top (y = 0)
  const basePad = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + 0.38, BASE_HEIGHT, TANK_DEPTH_Z + 0.38),
    frameMat
  );
  basePad.position.set(TANK_CENTER_X, BASE_HEIGHT / 2, 0);
  basePad.receiveShadow = true;
  basePad.castShadow = true;
  tankGroup.add(basePad);

  // Sandy bottom strip sitting cleanly inside tank at y = 0.25
  const sandTex = createSandTexture();
  const sandMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    roughness: 0.92,
    metalness: 0.02,
  });
  const sandHeight = 0.14;
  const sandMesh = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH - 0.12, sandHeight, TANK_DEPTH_Z - 0.12),
    sandMat
  );
  sandMesh.position.set(TANK_CENTER_X, SAND_TOP_Y - sandHeight / 2 + 0.03, 0);
  sandMesh.receiveShadow = true;
  tankGroup.add(sandMesh);

  // Subtle decorative background pebbles & kelp kept near z = -0.95 (well away from z = 0 ray plane)
  const pebbleColors = [0x64748b, 0x927c61, 0x475569, 0x7c6a56];
  const pebblePositions = [
    [-4.1, -0.82, 0.26],
    [-3.6, -0.96, 0.18],
    [-0.7, -0.88, 0.22],
    [1.8, -0.92, 0.25],
    [3.5, -0.78, 0.2],
    [4.2, -0.95, 0.28],
  ];
  pebblePositions.forEach(([px, pz, pr], idx) => {
    const peb = new THREE.Mesh(
      new THREE.SphereGeometry(pr, 12, 8),
      new THREE.MeshStandardMaterial({
        color: pebbleColors[idx % pebbleColors.length],
        roughness: 0.85,
        metalness: 0.05,
      })
    );
    peb.scale.set(1.35, 0.55, 0.9);
    peb.position.set(px, SAND_TOP_Y + 0.05, pz);
    tankGroup.add(peb);
  });

  // Back-wall kelp accents
  const kelpMat = new THREE.MeshStandardMaterial({
    color: 0x0f766e,
    roughness: 0.72,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const kelpSpecs = [
    [-4.4, -1.0, 1.5],
    [-4.0, -1.06, 1.05],
    [4.45, -1.0, 1.8],
    [4.15, -1.08, 1.2],
  ];
  const kelpFronds = [];
  kelpSpecs.forEach(([kx, kz, kh], idx) => {
    const shape = new THREE.Shape();
    shape.moveTo(-0.08, 0);
    shape.quadraticCurveTo(-0.18, kh * 0.4, -0.05, kh * 0.72);
    shape.quadraticCurveTo(0.06, kh * 0.92, 0.0, kh);
    shape.quadraticCurveTo(0.16, kh * 0.68, 0.08, kh * 0.35);
    shape.quadraticCurveTo(0.14, kh * 0.14, 0.08, 0);
    const frond = new THREE.Mesh(new THREE.ShapeGeometry(shape, 10), kelpMat);
    frond.position.set(kx, SAND_TOP_Y + 0.02, kz);
    frond.userData.phase = idx * 1.4;
    tankGroup.add(frond);
    kelpFronds.push(frond);
  });

  // Corner aluminum vertical posts & top rim bars (cutaway front stays wide open for crystal clarity)
  const postGeom = new THREE.BoxGeometry(0.11, TANK_TOP_Y - BASE_HEIGHT, 0.11);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(postGeom, rimMat);
      post.position.set(
        sx < 0 ? TANK_LEFT : TANK_RIGHT,
        BASE_HEIGHT + (TANK_TOP_Y - BASE_HEIGHT) / 2,
        sz * TANK_HALF_Z
      );
      tankGroup.add(post);
    }
    // Side top rims
    const sideTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, TANK_DEPTH_Z + 0.12), rimMat);
    sideTop.position.set(sx < 0 ? TANK_LEFT : TANK_RIGHT, TANK_TOP_Y, 0);
    tankGroup.add(sideTop);
  }
  // Back top rim + subtle front waterline bezel (kept thin so 2D schematic is clean)
  const backTop = new THREE.Mesh(new THREE.BoxGeometry(TANK_WIDTH + 0.12, 0.08, 0.1), rimMat);
  backTop.position.set(TANK_CENTER_X, TANK_TOP_Y, -TANK_HALF_Z);
  tankGroup.add(backTop);

  // Thin glowing ruler bar behind back glass inside tank indicating meters of depth
  const depthScaleCanvas = document.createElement('canvas');
  depthScaleCanvas.width = 128;
  depthScaleCanvas.height = 512;
  const dCtx = depthScaleCanvas.getContext('2d');
  dCtx.clearRect(0, 0, 128, 512);
  dCtx.font = "600 22px 'JetBrains Mono', monospace";
  dCtx.textAlign = 'left';
  dCtx.textBaseline = 'middle';
  for (let m = 0; m <= 5; m += 0.5) {
    const wy = Y_SURF - m * WORLD_PER_M;
    if (wy < SAND_TOP_Y + 0.04) continue;
    const py = ((TANK_TOP_Y - wy) / (TANK_TOP_Y - SAND_TOP_Y)) * 512;
    const isMajor = Math.abs(m - Math.round(m)) < 1e-4;
    dCtx.strokeStyle = isMajor ? 'rgba(125, 211, 252, 0.55)' : 'rgba(148, 163, 184, 0.3)';
    dCtx.lineWidth = isMajor ? 2.5 : 1.5;
    dCtx.beginPath();
    dCtx.moveTo(0, py);
    dCtx.lineTo(isMajor ? 26 : 14, py);
    dCtx.stroke();
    if (isMajor) {
      dCtx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      dCtx.fillText(`${m.toFixed(0)} m`, 32, py);
    }
  }
  const scaleTex = new THREE.CanvasTexture(depthScaleCanvas);
  scaleTex.colorSpace = THREE.SRGBColorSpace;
  const scaleStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, TANK_TOP_Y - SAND_TOP_Y),
    new THREE.MeshBasicMaterial({ map: scaleTex, transparent: true, depthWrite: false })
  );
  scaleStrip.position.set(TANK_RIGHT - 0.55, (TANK_TOP_Y + SAND_TOP_Y) / 2, -TANK_HALF_Z + 0.04);
  tankGroup.add(scaleStrip);

  // Translucent glass side/back panes
  const glassPaneMat = new THREE.MeshPhysicalMaterial({
    color: 0xbce8ff,
    roughness: 0.06,
    metalness: 0.05,
    transparent: true,
    opacity: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const backPane = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK_WIDTH, TANK_TOP_Y - BASE_HEIGHT),
    glassPaneMat
  );
  backPane.position.set(TANK_CENTER_X, BASE_HEIGHT + (TANK_TOP_Y - BASE_HEIGHT) / 2, -TANK_HALF_Z);
  tankGroup.add(backPane);

  for (const sx of [-1, 1]) {
    const sidePane = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK_DEPTH_Z, TANK_TOP_Y - BASE_HEIGHT),
      glassPaneMat
    );
    sidePane.rotation.y = Math.PI / 2;
    sidePane.position.set(
      sx < 0 ? TANK_LEFT : TANK_RIGHT,
      BASE_HEIGHT + (TANK_TOP_Y - BASE_HEIGHT) / 2,
      0
    );
    tankGroup.add(sidePane);
  }

  // Translucent cyan-blue water volume body (depthWrite: false keeps internal fish & rays vivid)
  const waterBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.14,
    roughness: 0.12,
    metalness: 0.02,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const waterBody = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH - 0.04, WATER_HEIGHT, TANK_DEPTH_Z - 0.04),
    waterBodyMat
  );
  waterBody.position.set(TANK_CENTER_X, SAND_TOP_Y + WATER_HEIGHT / 2, 0);
  waterBody.renderOrder = 2;
  tankGroup.add(waterBody);

  // Subtle horizontal wireframe edge outline of water volume for crisp 2D schematic reading
  const waterEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK_WIDTH - 0.02, WATER_HEIGHT, TANK_DEPTH_Z - 0.02)),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.26 })
  );
  waterEdges.position.copy(waterBody.position);
  tankGroup.add(waterEdges);

  // Animated water surface plane at y = Y_SURF
  const surfGeom = new THREE.PlaneGeometry(TANK_WIDTH - 0.04, TANK_DEPTH_Z - 0.04, WAVE_SEG_X, WAVE_SEG_Z);
  surfGeom.rotateX(-Math.PI / 2);
  const surfMat = new THREE.MeshPhysicalMaterial({
    color: 0x67e8f9,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.25,
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const waterSurface = new THREE.Mesh(surfGeom, surfMat);
  waterSurface.position.set(TANK_CENTER_X, Y_SURF, 0);
  waterSurface.renderOrder = 3;
  tankGroup.add(waterSurface);

  // Crisp glowing horizontal surface wave line at the front edge & z = 0 ray plane
  const frontWavePts = [];
  for (let i = 0; i <= WAVE_SEG_X; i += 1) {
    const x = TANK_LEFT + 0.02 + (i / WAVE_SEG_X) * (TANK_WIDTH - 0.04);
    frontWavePts.push(new THREE.Vector3(x, Y_SURF, 0));
  }
  const frontWaveGeom = new THREE.BufferGeometry().setFromPoints(frontWavePts);
  const frontWaveMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.92,
  });
  const surfaceLine = new THREE.Line(frontWaveGeom, frontWaveMat);
  surfaceLine.renderOrder = 10;
  tankGroup.add(surfaceLine);

  const frontEdgeGeom = frontWaveGeom.clone();
  const frontEdgeLine = new THREE.Line(
    frontEdgeGeom,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  frontEdgeLine.position.z = TANK_HALF_Z - 0.02;
  frontEdgeLine.renderOrder = 10;
  tankGroup.add(frontEdgeLine);

  // Subtle medium labels ('Air (n = 1.00)' and liquid label updated dynamically)
  const airLabel = createTextSprite('Air (n = 1.00)', {
    fontSize: 24,
    color: '#cbd5e1',
    bg: 'rgba(15, 23, 42, 0.55)',
    borderColor: 'rgba(148, 163, 184, 0.25)',
    scale: 0.0095,
  });
  airLabel.position.set(TANK_RIGHT - 1.35, Y_SURF + 0.62, 0);
  tankGroup.add(airLabel);

  return {
    tankGroup,
    waterBody,
    waterBodyMat,
    waterSurface,
    surfMat,
    surfaceLine,
    frontEdgeLine,
    kelpFronds,
  };
}

/**
 * Stylized cute 3D Coral-Orange Fish mesh (or translucent ghosted virtual fish).
 * Faces right (+X) slightly angled upward toward the water surface.
 */
function buildFishMesh({ ghost = false } = {}) {
  const fish = new THREE.Group();
  fish.name = ghost ? 'virtualGhostFish' : 'realCoralFish';

  const bodyMat = ghost
    ? new THREE.MeshStandardMaterial({
        color: COLORS.ghostFish,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.52,
        roughness: 0.3,
        metalness: 0.05,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: COLORS.fishBody,
        emissive: 0x9a3412,
        emissiveIntensity: 0.18,
        roughness: 0.34,
        metalness: 0.05,
      });

  const stripeMat = ghost
    ? new THREE.MeshBasicMaterial({
        color: 0xa5f3fc,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xffedd5,
        roughness: 0.5,
      });

  const finMat = ghost
    ? new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    : new THREE.MeshStandardMaterial({
        color: COLORS.fishFin,
        emissive: 0xc2410c,
        emissiveIntensity: 0.16,
        roughness: 0.45,
        side: THREE.DoubleSide,
      });

  // Ellipsoid body centered at origin so the fish's center marks exact optical position
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 22, 16), bodyMat);
  body.scale.set(1.38, 0.88, 0.62);
  body.renderOrder = ghost ? 12 : 6;
  fish.add(body);

  // Cute decorative pale clownfish-like band
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.12, 18), stripeMat);
  band.rotation.z = Math.PI / 2;
  band.scale.set(1.0, 1.0, 0.72);
  band.position.set(0.06, 0, 0);
  band.renderOrder = ghost ? 12 : 6;
  fish.add(band);

  // Triangular tail fin (pivots at back edge of body for gentle animated wag)
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.36, 0, 0);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.34, 0.26);
  tailShape.quadraticCurveTo(-0.24, 0, -0.34, -0.26);
  tailShape.closePath();
  const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailShape, 8), finMat);
  tail.renderOrder = ghost ? 12 : 6;
  tailPivot.add(tail);
  fish.add(tailPivot);

  // Top dorsal fin
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(-0.18, 0.22);
  dorsalShape.quadraticCurveTo(0.02, 0.48, 0.18, 0.2);
  dorsalShape.closePath();
  const dorsal = new THREE.Mesh(new THREE.ShapeGeometry(dorsalShape, 8), finMat);
  dorsal.renderOrder = ghost ? 12 : 6;
  fish.add(dorsal);

  // Tiny pectoral side fins
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.lineTo(-0.2, -0.06);
  pecShape.lineTo(-0.14, -0.18);
  pecShape.closePath();
  for (const sz of [-1, 1]) {
    const pec = new THREE.Mesh(new THREE.ShapeGeometry(pecShape), finMat);
    pec.position.set(0.08, -0.06, sz * 0.2);
    pec.rotation.y = sz * 0.42;
    pec.renderOrder = ghost ? 12 : 6;
    fish.add(pec);
  }

  // Tiny expressive eye dots (front + back so orbiting 3D looks great!)
  const scleraMat = new THREE.MeshBasicMaterial({
    color: ghost ? 0xe0f2fe : 0xf8fafc,
    transparent: ghost,
    opacity: ghost ? 0.55 : 1,
  });
  const pupilMat = new THREE.MeshBasicMaterial({
    color: ghost ? 0x0e7490 : 0x0f172a,
    transparent: ghost,
    opacity: ghost ? 0.65 : 1,
  });
  for (const sz of [-1, 1]) {
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), scleraMat);
    sclera.position.set(0.25, 0.08, sz * 0.145);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), pupilMat);
    pupil.position.set(0.278, 0.088, sz * 0.175);
    fish.add(sclera, pupil);
  }

  // Ghosted fish gets a crisp dashed-style cyan halo ring so virtual nature pops in 2D & 3D
  if (ghost) {
    const ringPts = [];
    for (let i = 0; i <= 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a) * 0.62, Math.sin(a) * 0.42, 0.02));
    }
    const ringGeom = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringLine = new THREE.Line(
      ringGeom,
      new THREE.LineDashedMaterial({
        color: 0x22d3ee,
        dashSize: 0.12,
        gapSize: 0.08,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    ringLine.computeLineDistances();
    ringLine.renderOrder = 14;
    fish.add(ringLine);
  }

  // Exact center dot marker for textbook intersection clarity
  const centerDot = new THREE.Mesh(
    new THREE.SphereGeometry(ghost ? 0.075 : 0.06, 12, 12),
    new THREE.MeshBasicMaterial({
      color: ghost ? 0x67e8f9 : 0xfef08a,
      toneMapped: false,
      depthTest: false,
    })
  );
  centerDot.position.z = 0.22;
  centerDot.renderOrder = 18;
  fish.add(centerDot);

  fish.userData.tailPivot = tailPivot;
  return fish;
}

/**
 * Stylized side-view observer eye oriented so local -X looks toward the object.
 */
function buildObserverEye() {
  const g = new THREE.Group();
  g.name = 'observerEye';

  const outlineMat = new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95 });
  const lidPts = [];
  for (let i = 0; i <= 20; i += 1) {
    const t = i / 20;
    const ang = -0.78 + t * 1.56;
    lidPts.push(new THREE.Vector3(-Math.cos(ang) * 0.56 + 0.18, Math.sin(ang) * 0.42, 0));
  }
  // Upper & lower eyelid curves meeting at left apex
  const upperPts = [];
  const lowerPts = [];
  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    const x = -0.3 + t * 0.72;
    const y = Math.sin(t * Math.PI * 0.72) * 0.34;
    upperPts.push(new THREE.Vector3(x, y, 0.02));
    lowerPts.push(new THREE.Vector3(x, -y, 0.02));
  }
  const upperLid = new THREE.Line(new THREE.BufferGeometry().setFromPoints(upperPts), outlineMat);
  const lowerLid = new THREE.Line(new THREE.BufferGeometry().setFromPoints(lowerPts), outlineMat);
  const backArc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(lidPts), outlineMat);
  backArc.visible = false;
  g.add(upperLid, lowerLid, backArc);

  // Subtle sclera dome
  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 16, 12),
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  sclera.scale.set(0.85, 0.92, 0.7);
  sclera.position.set(0.14, 0, 0);
  g.add(sclera);

  // Iris & pupil facing local -X toward the incoming air ray
  const iris = new THREE.Mesh(
    new THREE.SphereGeometry(0.115, 14, 12),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  iris.scale.set(0.45, 1, 1);
  iris.position.set(-0.04, 0, 0);
  g.add(iris);

  const pupil = new THREE.Mesh(
    new THREE.SphereGeometry(0.062, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0x0f172a })
  );
  pupil.scale.set(0.5, 1, 1);
  pupil.position.set(-0.075, 0, 0);
  g.add(pupil);

  return g;
}

function createDirCone(color = 0x38bdf8, r = 0.08, h = 0.22) {
  const geom = new THREE.ConeGeometry(r, h, 10);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const cone = new THREE.Mesh(geom, mat);
  cone.renderOrder = 15;
  return cone;
}

function placeDirCone(cone, p1, p2, frac = 0.52, hexColor = null) {
  _vDir.subVectors(p2, p1);
  const len = _vDir.length();
  if (len < 0.35) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.position.copy(p1).addScaledVector(_vDir, frac);
  _vDir.normalize();
  cone.quaternion.setFromUnitVectors(_upY, _vDir);
  if (hexColor !== null) cone.material.color.set(hexColor);
}

function createArcLine(color = 0x38bdf8, opacity = 0.9) {
  const positions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.renderOrder = 18;
  return line;
}

function updateArcXY(line, center, radius, angStart, angEnd, z = 0.08) {
  let diff = angEnd - angStart;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) < 0.015) {
    line.visible = false;
    return;
  }
  line.visible = true;
  const pos = line.geometry.attributes.position;
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const a = angStart + (i / ARC_SEGMENTS) * diff;
    pos.setXYZ(i, center.x + Math.cos(a) * radius, center.y + Math.sin(a) * radius, z);
  }
  pos.needsUpdate = true;
}

/**
 * Dynamic vertical measurement bracket with top & bottom horizontal end ticks.
 */
function createBracket(color) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geom, mat);
  lines.renderOrder = 17;
  lines.setSpan = (x, yTop, yBot, tickHalf = 0.14, z = 0.07) => {
    const pos = lines.geometry.attributes.position;
    // Vertical spine
    pos.setXYZ(0, x, yTop, z);
    pos.setXYZ(1, x, yBot, z);
    // Top tick
    pos.setXYZ(2, x - tickHalf, yTop, z);
    pos.setXYZ(3, x + tickHalf, yTop, z);
    // Bottom tick
    pos.setXYZ(4, x - tickHalf, yBot, z);
    pos.setXYZ(5, x + tickHalf, yBot, z);
    pos.needsUpdate = true;
  };
  return lines;
}

function createHitDot(radius = 0.07, color = 0xffffff) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 14, 14),
    new THREE.MeshBasicMaterial({ color, toneMapped: false })
  );
  mesh.renderOrder = 19;
  mesh.setColor = (c) => mesh.material.color.set(c);
  return mesh;
}

function buildSnellWindowObjects() {
  const group = new THREE.Group();
  group.name = 'snellWindowGroup';

  // Translucent upward cone mesh spanning ±θ_c from fish to surface
  const coneGeom = new THREE.ConeGeometry(1, 1, 40, 1, true);
  // Rotate so apex points down at bottom (-Y) and circular base faces water surface (+Y)
  coneGeom.rotateX(Math.PI);
  const coneMat = new THREE.MeshBasicMaterial({
    color: COLORS.critCone,
    transparent: true,
    opacity: 0.13,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const coneMesh = new THREE.Mesh(coneGeom, coneMat);
  coneMesh.renderOrder = 7;
  group.add(coneMesh);

  // Glowing circular window disc sitting right on the water surface (y = Y_SURF)
  const discGeom = new THREE.CircleGeometry(1, 48);
  discGeom.rotateX(-Math.PI / 2);
  const discMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const windowDisc = new THREE.Mesh(discGeom, discMat);
  windowDisc.renderOrder = 8;
  group.add(windowDisc);

  // Rim ring around Snell's window
  const rimGeom = new THREE.RingGeometry(0.955, 1.0, 48);
  rimGeom.rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const windowRim = new THREE.Mesh(rimGeom, rimMat);
  windowRim.renderOrder = 9;
  group.add(windowRim);

  // Subtle dark TIR mirror strips on surface outside ±R_win
  const tirMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const tirLeft = new THREE.Mesh(new THREE.PlaneGeometry(1, TANK_DEPTH_Z - 0.14), tirMat);
  tirLeft.rotation.x = -Math.PI / 2;
  tirLeft.position.y = Y_SURF + 0.012;
  tirLeft.renderOrder = 8;
  const tirRight = new THREE.Mesh(new THREE.PlaneGeometry(1, TANK_DEPTH_Z - 0.14), tirMat);
  tirRight.rotation.x = -Math.PI / 2;
  tirRight.position.y = Y_SURF + 0.012;
  tirRight.renderOrder = 8;
  group.add(tirLeft, tirRight);

  // Left & right dashed boundary rays at ±θ_c
  const edgeLeft = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    COLORS.critCone,
    0.16,
    0.12,
    0.85
  );
  const edgeRight = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    COLORS.critCone,
    0.16,
    0.12,
    0.85
  );
  edgeLeft.renderOrder = 16;
  edgeRight.renderOrder = 16;
  group.add(edgeLeft, edgeRight);

  return { group, coneMesh, windowDisc, windowRim, tirLeft, tirRight, edgeLeft, edgeRight };
}

function replaceSprite(parent, text, opts, pos) {
  const s = createTextSprite(text, opts);
  s.position.copy(pos);
  parent.add(s);
  return s;
}

// ─── Image Preview Canvas Renderers ──────────────────────────────────
function drawDepthGaugePreview(ctx, w, h, info) {
  const { realDepth, dApp, dParaxial, nWater, thetaAirDeg } = info;
  ctx.clearRect(0, 0, w, h);

  // Background
  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, w, h);

  const surfY = 30;
  const bottomY = h - 22;
  const maxD = 4.6;
  const toY = (d) => surfY + (clamp(d, 0, maxD) / maxD) * (bottomY - surfY);

  // Sky strip above water
  const skyGrad = ctx.createLinearGradient(0, 0, 0, surfY);
  skyGrad.addColorStop(0, '#0f172a');
  skyGrad.addColorStop(1, '#1e3a5f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, surfY);

  // Underwater gradient
  const waterGrad = ctx.createLinearGradient(0, surfY, 0, h);
  waterGrad.addColorStop(0, 'rgba(14, 165, 233, 0.28)');
  waterGrad.addColorStop(1, 'rgba(12, 74, 110, 0.42)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, surfY, w, h - surfY);

  // Depth grid lines (1m, 2m, 3m, 4m)
  ctx.font = "9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let m = 1; m <= 4; m += 1) {
    const gy = toY(m);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, gy);
    ctx.lineTo(w - 8, gy);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillText(`${m}m`, 6, gy);
  }

  // Water surface wave line
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 6) {
    const wy = surfY + Math.sin(x * 0.09) * 1.4;
    if (x === 0) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();
  ctx.fillStyle = '#bae6fd';
  ctx.font = "600 9.5px 'Inter', sans-serif";
  ctx.textAlign = 'center';
  ctx.fillText(`Water Surface (n = ${nWater.toFixed(2)})`, w / 2, 14);

  const leftX = w * 0.34;
  const rightX = w * 0.72;
  const realY = toY(realDepth);
  const appY = toY(dApp);
  const parY = toY(dParaxial);

  // Paraxial d/n dashed reference tick mark
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(rightX - 38, parY);
  ctx.lineTo(rightX + 38, parY);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#fcd34d';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`d/n = ${dParaxial.toFixed(2)}m`, w - 6, parY - 2);

  // Left vertical bar (Real Depth)
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(leftX, surfY + 1);
  ctx.lineTo(leftX, realY);
  ctx.stroke();

  // Right vertical bar (Apparent Depth)
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rightX, surfY + 1);
  ctx.lineTo(rightX, appY);
  ctx.stroke();

  // Tiny canvas fish icon helper
  const drawMiniFish = (fx, fy, fill, stroke, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fx, fy);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(-19, -5.5);
    ctx.lineTo(-19, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(6.5, -1.2, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawMiniFish(leftX, realY, '#f97316', '#ffedd5', 1.0);
  drawMiniFish(rightX, appY, '#22d3ee', '#cffafe', 0.85);

  // Column labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = "600 10px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#fdba74';
  ctx.fillText(`Real d = ${realDepth.toFixed(1)}m`, leftX, bottomY + 5);
  ctx.fillStyle = '#67e8f9';
  ctx.fillText(`App d' = ${dApp.toFixed(2)}m`, rightX, bottomY + 5);

  // Subtle corner angle readout
  ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`θ_air = ${thetaAirDeg.toFixed(0)}°`, w - 8, h - 24);
}

function drawSnellWindowPreview(ctx, w, h, info) {
  const { thetaCritDeg, thetaWaterDeg, isTir, nWater } = info;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#040a14';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2 - 4;
  const outerR = Math.min(w, h) * 0.39;
  const winR = outerR * clamp(thetaCritDeg / 90, 0.08, 1.0);

  // Outer underwater TIR mirror zone (dark blue-teal reflective ceiling)
  const mirrorGrad = ctx.createRadialGradient(cx, cy, winR * 0.9, cx, cy, outerR);
  mirrorGrad.addColorStop(0, '#0f2942');
  mirrorGrad.addColorStop(0.55, '#091829');
  mirrorGrad.addColorStop(1, '#040b14');
  ctx.fillStyle = mirrorGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fill();

  // Bright fisheye Snell's Window sky dome (θ < θ_c)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, winR, 0, Math.PI * 2);
  ctx.clip();
  const skyGrad = ctx.createRadialGradient(cx, cy - winR * 0.18, 4, cx, cy, winR);
  skyGrad.addColorStop(0, '#f0f9ff');
  skyGrad.addColorStop(0.32, '#7dd3fc');
  skyGrad.addColorStop(0.82, '#0ea5e9');
  skyGrad.addColorStop(1, '#0284c7');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(cx - winR, cy - winR, winR * 2, winR * 2);

  // Subtle zenith sun glow & horizon cloud arcs for instant sky intuition
  ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy - winR * 0.25, Math.max(4, winR * 0.14), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i += 1) {
    const a = i * (Math.PI / 2) + 0.35;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * winR * 0.52, cy + Math.sin(a) * winR * 0.52, winR * 0.24, 0.3, 2.2);
    ctx.stroke();
  }
  ctx.restore();

  // Critical circle ring
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, winR, 0, Math.PI * 2);
  ctx.stroke();

  // Outer 90° horizon border + crosshairs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(cx - outerR, cy);
  ctx.lineTo(cx + outerR, cy);
  ctx.moveTo(cx, cy - outerR);
  ctx.lineTo(cx, cy + outerR);
  ctx.stroke();
  ctx.setLineDash([]);

  // Current ray viewing angle marker along +X axis
  const rayR = outerR * clamp(thetaWaterDeg / 90, 0, 1);
  const mx = cx + rayR;
  const my = cy;
  ctx.fillStyle = isTir ? 'rgba(251, 113, 133, 0.35)' : 'rgba(52, 211, 153, 0.35)';
  ctx.beginPath();
  ctx.arc(mx, my, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isTir ? '#fb7185' : '#34d399';
  ctx.beginPath();
  ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#070c16';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Labels
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#67e8f9';
  ctx.fillText(`θc = ${thetaCritDeg.toFixed(1)}° (n = ${nWater.toFixed(2)})`, cx, cy + outerR + 5);

  ctx.fillStyle = isTir ? '#fda4af' : '#0f172a';
  ctx.font = "700 9px 'Inter', sans-serif";
  ctx.textBaseline = 'middle';
  if (isTir) {
    ctx.fillText('TIR', cx - outerR * 0.72, cy - 10);
  } else {
    ctx.fillText('SKY', cx, cy + winR * 0.45);
  }
}

// ─── Experiment Module Definition ────────────────────────────────────
export default {
  id: 'fishWater',
  title: 'Apparent Depth (Fish in Water)',
  shortTitle: 'Fish in Water',
  formulaPreview: 'd′ ≈ d / n',
  description:
    'Trace refracted rays from a fish through a water surface to see why it looks shallower (d′ ≈ d/n) — and flip underwater to view Snell’s Window and total internal reflection.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [0.6, 4.6, 15.8],
    target3D: [0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
    view2D: 'side',
    orthoHeight: 10.6,
    target2D: [0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
  },
  defaultParams: {
    viewMode: 'airToFish',
    realDepth: 3.2,
    viewAngle: 26,
    nWater: 1.33,
    showCone: true,
  },
  controls: [
    {
      key: 'viewMode',
      type: 'segmented',
      label: 'Viewing Direction',
      options: [
        { label: 'Air → Fish (Apparent Depth)', value: 'airToFish' },
        { label: 'Fish → Air (Snell Window)', value: 'fishToAir' },
      ],
    },
    {
      key: 'realDepth',
      type: 'range',
      label: 'Real Depth d',
      min: 1.0,
      max: 4.5,
      step: 0.1,
      unit: 'm',
      decimals: 1,
    },
    {
      key: 'viewAngle',
      type: 'range',
      label: 'Viewing Angle θ',
      min: 0,
      max: 76,
      step: 1,
      unit: '°',
      hint: 'Near 0° obeys d′ ≈ d/n · Larger angles shift fish shallower!',
    },
    {
      key: 'nWater',
      type: 'range',
      label: 'Liquid Index n',
      min: 1.0,
      max: 1.6,
      step: 0.01,
      decimals: 2,
      hint: 'Water ≈ 1.33 · Glycerol ≈ 1.47',
    },
    {
      key: 'showCone',
      type: 'toggle',
      label: 'Show 2nd Ray & Depth Guides',
      hint: 'Display narrow ray pair locating exact virtual image intersection',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'fishWaterExperiment';
    scene.add(root);

    // 1. Cutaway translucent water tank + sand bed + surface
    const tank = buildWaterTank();
    root.add(tank.tankGroup);

    // 2. Real coral-orange fish & ghosted virtual apparent fish
    const realFish = buildFishMesh({ ghost: false });
    const ghostFish = buildFishMesh({ ghost: true });
    root.add(realFish, ghostFish);

    // 3. Stylized observer eye (airToFish mode)
    const eyeObj = buildObserverEye();
    root.add(eyeObj);

    // 4. Snell's window cone & surface disc (fishToAir mode)
    const snellWin = buildSnellWindowObjects();
    root.add(snellWin.group);

    // 5. Primary & secondary laser rays
    const rayWater1 = createLaserRay(COLORS.waterRay, 0.036, 0.095);
    const rayAir1 = createLaserRay(COLORS.airRay, 0.036, 0.095);
    const rayWater2 = createLaserRay(COLORS.secondRay, 0.024, 0.062);
    const rayAir2 = createLaserRay(COLORS.airRay, 0.024, 0.062);
    const rayRefl = createLaserRay(COLORS.tirRay, 0.032, 0.088);
    const rayBounce2 = createLaserRay(COLORS.tirRay, 0.028, 0.078);
    root.add(rayWater1, rayAir1, rayWater2, rayAir2, rayRefl, rayBounce2);

    // Direction cones
    const coneW1 = createDirCone(COLORS.waterRay, 0.075, 0.2);
    const coneA1 = createDirCone(COLORS.airRay, 0.075, 0.2);
    const coneRefl = createDirCone(COLORS.tirRay, 0.075, 0.2);
    root.add(coneW1, coneA1, coneRefl);

    // Surface hit markers & intersection marker
    const hitDot1 = createHitDot(0.068, 0xffffff);
    const hitDot2 = createHitDot(0.052, COLORS.secondRay);
    const appDot = createHitDot(0.072, COLORS.virtualExt);
    root.add(hitDot1, hitDot2, appDot);

    // 6. Dashed virtual extensions, surface normal, horizontal guides & shift indicator
    const extLine1 = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.virtualExt,
      0.16,
      0.11,
      0.92
    );
    const extLine2 = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.virtualExt,
      0.14,
      0.11,
      0.78
    );
    const normalLine = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.normal,
      0.15,
      0.11,
      0.88
    );
    const guideReal = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.realBracket,
      0.12,
      0.1,
      0.65
    );
    const guideApp = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.appBracket,
      0.12,
      0.1,
      0.72
    );
    const shiftLine = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.shiftLine,
      0.12,
      0.09,
      0.75
    );
    extLine1.renderOrder = 16;
    extLine2.renderOrder = 16;
    normalLine.renderOrder = 16;
    guideReal.renderOrder = 15;
    guideApp.renderOrder = 15;
    shiftLine.renderOrder = 15;
    root.add(extLine1, extLine2, normalLine, guideReal, guideApp, shiftLine);

    // 7. Depth comparison brackets
    const realBracket = createBracket(COLORS.realBracket);
    const appBracket = createBracket(COLORS.appBracket);
    root.add(realBracket, appBracket);

    // 8. Angle arcs
    const arcWater = createArcLine(COLORS.arcWater, 0.92);
    const arcAir = createArcLine(COLORS.arcAir, 0.92);
    const arcCrit = createArcLine(COLORS.arcCrit, 0.85);
    const arcTir = createArcLine(COLORS.arcTir, 0.92);
    root.add(arcWater, arcAir, arcCrit, arcTir);

    // Dynamic text label container (cleanly rebuilt & disposed on update)
    const labelGroup = new THREE.Group();
    root.add(labelGroup);

    // Store base Y positions of water surface vertices for smooth wave animation
    const surfPosAttr = tank.waterSurface.geometry.attributes.position;
    const baseSurfX = new Float32Array(surfPosAttr.count);
    const baseSurfZ = new Float32Array(surfPosAttr.count);
    for (let i = 0; i < surfPosAttr.count; i += 1) {
      baseSurfX[i] = surfPosAttr.getX(i);
      baseSurfZ[i] = surfPosAttr.getZ(i);
    }

    state = {
      root,
      ui,
      tank,
      baseSurfX,
      baseSurfZ,
      realFish,
      ghostFish,
      eyeObj,
      snellWin,
      rayWater1,
      rayAir1,
      rayWater2,
      rayAir2,
      rayRefl,
      rayBounce2,
      coneW1,
      coneA1,
      coneRefl,
      hitDot1,
      hitDot2,
      appDot,
      extLine1,
      extLine2,
      normalLine,
      guideReal,
      guideApp,
      shiftLine,
      realBracket,
      appBracket,
      arcWater,
      arcAir,
      arcCrit,
      arcTir,
      labelGroup,
      fishBaseY: Y_SURF - 3.2 * WORLD_PER_M,
      ghostBaseY: Y_SURF - (3.2 / 1.33) * WORLD_PER_M,
      ghostVisible: true,
    };
  },

  update(params) {
    if (!state) return;

    const viewMode = params.viewMode === 'fishToAir' ? 'fishToAir' : 'airToFish';
    const realDepth = clamp(Number(params.realDepth ?? 3.2), 1.0, 4.5);
    const viewAngleDeg = clamp(Number(params.viewAngle ?? 26), 0, 76);
    const nWater = clamp(Number(params.nWater ?? 1.33), 1.0, 1.6);
    const showCone = Boolean(params.showCone ?? true);

    const dWorld = realDepth * WORLD_PER_M;
    const yFish = Y_SURF - dWorld;
    const dParaxial = realDepth / nWater;
    const critRad = nWater > 1.0005 ? Math.asin(1 / nWater) : Math.PI / 2;
    const critDeg = radToDeg(critRad);

    // Subtle visual tint shift with refractive index (clearer near 1.0, richer aqua-blue near 1.6)
    const idxFrac = clamp((nWater - 1.0) / 0.6, 0, 1);
    state.tank.waterBodyMat.opacity = 0.08 + idxFrac * 0.22;
    state.tank.surfMat.opacity = 0.2 + idxFrac * 0.22;

    // Position real fish at exact (X_FISH, yFish, 0)
    state.fishBaseY = yFish;
    state.realFish.position.set(X_FISH, yFish, 0);
    state.realFish.rotation.z = viewMode === 'fishToAir' ? 0.35 : 0.1;

    // Clear previous dynamic labels safely
    while (state.labelGroup.children.length > 0) {
      const child = state.labelGroup.children[0];
      state.labelGroup.remove(child);
      disposeObject3D(child);
    }

    // Dynamic liquid refractive index label inside bottom-right of tank
    const liquidText =
      Math.abs(nWater - 1.33) < 0.02
        ? `Water (n = ${nWater.toFixed(2)})`
        : Math.abs(nWater - 1.47) < 0.02
          ? `Glycerol (n = ${nWater.toFixed(2)})`
          : `Liquid (n = ${nWater.toFixed(2)})`;
    replaceSprite(
      state.labelGroup,
      liquidText,
      {
        fontSize: 22,
        color: '#bae6fd',
        bg: 'rgba(8, 47, 73, 0.68)',
        borderColor: 'rgba(56, 189, 248, 0.35)',
        scale: 0.0095,
      },
      new THREE.Vector3(TANK_RIGHT - 1.55, SAND_TOP_Y + 0.42, 0)
    );

    // Reset visibility across modes
    state.ghostFish.visible = false;
    state.eyeObj.visible = false;
    state.snellWin.group.visible = false;
    state.rayWater1.visible = false;
    state.rayAir1.visible = false;
    state.rayWater2.visible = false;
    state.rayAir2.visible = false;
    state.rayRefl.visible = false;
    state.rayBounce2.visible = false;
    state.coneW1.visible = false;
    state.coneA1.visible = false;
    state.coneRefl.visible = false;
    state.hitDot1.visible = false;
    state.hitDot2.visible = false;
    state.appDot.visible = false;
    state.extLine1.visible = false;
    state.extLine2.visible = false;
    state.normalLine.visible = false;
    state.guideReal.visible = false;
    state.guideApp.visible = false;
    state.shiftLine.visible = false;
    state.realBracket.visible = false;
    state.appBracket.visible = false;
    state.arcWater.visible = false;
    state.arcAir.visible = false;
    state.arcCrit.visible = false;
    state.arcTir.visible = false;
    state.ghostVisible = false;

    if (viewMode === 'airToFish') {
      // ── MODE 1: Looking AT the fish from air (Apparent Depth) ────────
      const thetaAirRad = degToRad(viewAngleDeg);
      const analytic = analyticApparent(realDepth, thetaAirRad, nWater);
      const thetaWaterRad = analytic.thetaWater;
      const thetaWaterDeg = radToDeg(thetaWaterRad);

      // Exact Snell's law check via opticsMath.snellRefract
      const dirW = new THREE.Vector3(Math.sin(thetaWaterRad), Math.cos(thetaWaterRad), 0);
      const snell = snellRefract(dirW, _normDown, nWater, N_AIR);
      const dirAir = snell.refracted
        ? snell.refracted
        : new THREE.Vector3(Math.sin(thetaAirRad), Math.cos(thetaAirRad), 0);

      const xHit1 = X_FISH + dWorld * Math.tan(thetaWaterRad);

      // Primary ray: Fish -> Surface -> Observer Eye
      _vA.set(X_FISH, yFish, 0);
      _vB.set(xHit1, Y_SURF, 0);
      state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
      placeDirCone(state.coneW1, _vA, _vB, 0.56, COLORS.waterRay);
      state.hitDot1.visible = true;
      state.hitDot1.position.copy(_vB);

      const eyeDist = 2.65;
      const eyeClip = clipRayToBox(xHit1, Y_SURF, dirAir.x, dirAir.y, -7.8, 7.6, Y_SURF, 6.9, eyeDist);
      _vC.set(eyeClip.x, eyeClip.y, 0);
      state.rayAir1.setEndpoints(_vB, _vC, 1.0, COLORS.airRay);
      placeDirCone(state.coneA1, _vB, _vC, 0.5, COLORS.airRay);

      // Stylized Observer Eye placed cleanly at end of refracted air ray
      state.eyeObj.visible = true;
      state.eyeObj.position.set(eyeClip.x + dirAir.x * 0.14, eyeClip.y + dirAir.y * 0.14, 0);
      // Local -X of eye should point back along -dirAir
      state.eyeObj.rotation.z = Math.atan2(dirAir.y, dirAir.x);

      // 2nd closely-spaced ray (±2.2° pair clamped cleanly inside critical angle)
      // Intersect backward air extensions of the ray pair to locate exact virtual fish!
      let xApp = X_FISH;
      let yApp = yFish;
      let dAppMeters = realDepth;
      let dxShiftMeters = 0;

      if (nWater <= 1.0005) {
        xApp = X_FISH;
        yApp = yFish;
        dAppMeters = realDepth;
        dxShiftMeters = 0;
      } else {
        const margin = Math.max(0.008, (critRad - thetaWaterRad) * 0.72);
        const step = Math.min(degToRad(RAY_HALF_SPREAD_DEG), margin);
        const tW1 = thetaWaterRad;
        // Pick +step unless too close to critical angle, so both rays refract cleanly into air
        const secW =
          thetaWaterRad + step < critRad - 0.003
            ? thetaWaterRad + step
            : Math.max(0, thetaWaterRad - step);

        const tA1 = Math.asin(clamp(nWater * Math.sin(tW1), -0.9999, 0.9999));
        const tA2 = Math.asin(clamp(nWater * Math.sin(secW), -0.9999, 0.9999));
        const x1 = X_FISH + dWorld * Math.tan(tW1);
        const x2 = X_FISH + dWorld * Math.tan(secW);

        const ix = intersectBackwardExtensions(x1, tA1, x2, tA2);
        if (ix && Number.isFinite(ix.yApp) && ix.dAppWorld > 0.05) {
          xApp = ix.xApp;
          yApp = ix.yApp;
          dAppMeters = ix.dAppWorld / WORLD_PER_M;
          dxShiftMeters = (xApp - X_FISH) / WORLD_PER_M;
        } else {
          dAppMeters = analytic.dApp;
          dxShiftMeters = analytic.dxShift;
          xApp = X_FISH + dxShiftMeters * WORLD_PER_M;
          yApp = Y_SURF - dAppMeters * WORLD_PER_M;
        }

        if (showCone) {
          const xHit2 = x2;
          _vD.set(xHit2, Y_SURF, 0.02);
          state.rayWater2.setEndpoints(new THREE.Vector3(X_FISH, yFish, 0.02), _vD, 0.72, COLORS.secondRay);
          state.hitDot2.visible = true;
          state.hitDot2.position.copy(_vD);

          const air2Clip = clipRayToBox(
            xHit2,
            Y_SURF,
            Math.sin(tA2),
            Math.cos(tA2),
            -7.8,
            7.6,
            Y_SURF,
            6.9,
            eyeDist * 0.94
          );
          state.rayAir2.setEndpoints(_vD, new THREE.Vector3(air2Clip.x, air2Clip.y, 0.02), 0.72, COLORS.airRay);

          // Dashed backward air extensions are strictly collinear with rayAir1 & rayAir2
          // and cross pixel-perfectly right at the ghosted virtual apparent fish (xApp, yApp)!
          state.extLine1.visible = true;
          state.extLine1.setEndpoints(
            new THREE.Vector3(xHit1, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
          state.extLine2.visible = true;
          state.extLine2.setEndpoints(
            new THREE.Vector3(xHit2, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
        } else {
          // Primary dashed backward extension still shown cleanly to virtual image
          state.extLine1.visible = true;
          state.extLine1.setEndpoints(
            new THREE.Vector3(xHit1, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
        }
      }

      // Position ghosted virtual apparent fish at exact virtual image intersection
      state.ghostVisible = true;
      state.ghostBaseY = yApp;
      state.ghostFish.visible = true;
      state.ghostFish.position.set(xApp, yApp, 0.01);
      state.ghostFish.rotation.z = 0.1;

      state.appDot.visible = true;
      state.appDot.position.set(xApp, yApp, 0.06);

      // Dashed vertical normal at primary surface hit point
      state.normalLine.visible = true;
      state.normalLine.setEndpoints(
        new THREE.Vector3(xHit1, Math.max(SAND_TOP_Y + 0.1, Y_SURF - 1.5), 0.05),
        new THREE.Vector3(xHit1, Y_SURF + 1.55, 0.05)
      );

      // Angle arcs for θ_water (below normal) & θ_air (above normal)
      if (viewAngleDeg >= 2) {
        const hitCenter = new THREE.Vector3(xHit1, Y_SURF, 0.06);
        // θ_water measured from -Y (-π/2) toward fish (-X): -π/2 - θ_w
        updateArcXY(state.arcWater, hitCenter, 0.85, -Math.PI / 2 - thetaWaterRad, -Math.PI / 2, 0.08);
        // θ_air measured from +Y (+π/2) toward eye (+X): π/2 - θ_a
        updateArcXY(state.arcAir, hitCenter, 0.92, Math.PI / 2 - thetaAirRad, Math.PI / 2, 0.08);

        replaceSprite(
          state.labelGroup,
          `θw = ${thetaWaterDeg.toFixed(1)}°`,
          {
            fontSize: 21,
            color: '#7dd3fc',
            bg: 'rgba(8, 13, 24, 0.8)',
            borderColor: 'rgba(56, 189, 248, 0.45)',
            scale: 0.0086,
          },
          new THREE.Vector3(xHit1 - 0.82, Y_SURF - 1.08, 0.1)
        );
        replaceSprite(
          state.labelGroup,
          `θa = ${viewAngleDeg.toFixed(0)}°`,
          {
            fontSize: 21,
            color: '#fde047',
            bg: 'rgba(8, 13, 24, 0.8)',
            borderColor: 'rgba(253, 224, 71, 0.45)',
            scale: 0.0086,
          },
          new THREE.Vector3(xHit1 + 0.78, Y_SURF + 1.16, 0.1)
        );
      }

      // Vertical depth comparison brackets & guide lines
      if (showCone) {
        const xBracketReal = -4.6;
        const xBracketApp = -3.45;
        state.realBracket.visible = true;
        state.realBracket.setSpan(xBracketReal, Y_SURF, yFish, 0.13, 0.07);
        state.appBracket.visible = true;
        state.appBracket.setSpan(xBracketApp, Y_SURF, yApp, 0.13, 0.07);

        state.guideReal.visible = true;
        state.guideReal.setEndpoints(
          new THREE.Vector3(xBracketReal, yFish, 0.04),
          new THREE.Vector3(X_FISH, yFish, 0.04)
        );
        state.guideApp.visible = true;
        state.guideApp.setEndpoints(
          new THREE.Vector3(xBracketApp, yApp, 0.04),
          new THREE.Vector3(xApp, yApp, 0.04)
        );

        // Label brackets cleanly
        replaceSprite(
          state.labelGroup,
          `d = ${realDepth.toFixed(1)} m`,
          {
            fontSize: 22,
            color: '#fdba74',
            bg: 'rgba(67, 20, 7, 0.82)',
            borderColor: 'rgba(251, 146, 60, 0.55)',
            scale: 0.0088,
          },
          new THREE.Vector3(xBracketReal - 0.15, (Y_SURF + yFish) / 2, 0.12)
        );
        replaceSprite(
          state.labelGroup,
          `d′ = ${dAppMeters.toFixed(2)} m`,
          {
            fontSize: 22,
            color: '#67e8f9',
            bg: 'rgba(8, 51, 68, 0.86)',
            borderColor: 'rgba(34, 211, 238, 0.58)',
            scale: 0.0088,
          },
          new THREE.Vector3(xBracketApp + 0.05, Math.min(Y_SURF - 0.35, (Y_SURF + yApp) / 2), 0.12)
        );

        // Lateral caustic shift indicator when noticeably displaced
        if (Math.abs(xApp - X_FISH) > 0.18) {
          state.shiftLine.visible = true;
          state.shiftLine.setEndpoints(
            new THREE.Vector3(X_FISH, yApp, 0.05),
            new THREE.Vector3(xApp, yApp, 0.05)
          );
          replaceSprite(
            state.labelGroup,
            `Δx = +${dxShiftMeters.toFixed(2)} m`,
            {
              fontSize: 19,
              color: '#fde68a',
              bg: 'rgba(15, 23, 42, 0.78)',
              borderColor: 'rgba(251, 191, 36, 0.4)',
              scale: 0.008,
            },
            new THREE.Vector3((X_FISH + xApp) / 2, yApp - 0.56, 0.12)
          );
        }
      }

      // Labels for Real & Virtual fish
      replaceSprite(
        state.labelGroup,
        'Real Fish',
        {
          fontSize: 20,
          color: '#ffedd5',
          bg: 'rgba(124, 45, 18, 0.76)',
          borderColor: 'rgba(251, 146, 60, 0.45)',
          scale: 0.008,
        },
        new THREE.Vector3(X_FISH + 0.08, yFish - 0.54, 0.12)
      );
      if (nWater > 1.005) {
        replaceSprite(
          state.labelGroup,
          'Apparent Image',
          {
            fontSize: 20,
            color: '#cffafe',
            bg: 'rgba(8, 51, 68, 0.78)',
            borderColor: 'rgba(34, 211, 238, 0.5)',
            scale: 0.008,
          },
          new THREE.Vector3(xApp + 0.18, yApp + 0.56, 0.12)
        );
      }

      // Live Image Preview (Depth Gauge)
      if (typeof state.ui.setImagePreview === 'function') {
        const isNearNormal = viewAngleDeg <= 15;
        state.ui.setImagePreview({
          title: 'Depth Comparison Gauge',
          badge: nWater <= 1.005 ? 'No Refraction' : isNearNormal ? 'd′ ≈ d / n' : 'Oblique Shift',
          badgeTone: isNearNormal ? '' : 'infinity',
          caption:
            nWater <= 1.005
              ? 'With n = 1.00 (no boundary), the apparent depth equals the real depth.'
              : isNearNormal
                ? `Near normal incidence, apparent depth matches paraxial d/n = ${dParaxial.toFixed(2)} m.`
                : `At θ = ${viewAngleDeg.toFixed(0)}°, exact ray intersection shifts fish ${((1 - dAppMeters / dParaxial) * 100).toFixed(0)}% shallower than d/n!`,
          draw: (ctx, w, h) =>
            drawDepthGaugePreview(ctx, w, h, {
              realDepth,
              dApp: dAppMeters,
              dParaxial,
              nWater,
              thetaAirDeg: viewAngleDeg,
            }),
        });
      }

      // Lab Graph (2 modes: d' vs d, and d' vs θ_air)
      if (typeof state.ui.setGraph === 'function') {
        const ptsMode0Exact = [];
        const ptsMode0Paraxial = [];
        const ptsMode0NoRef = [];
        for (let d = 1.0; d <= 4.5 + 1e-6; d += 0.25) {
          ptsMode0Exact.push({ x: d, y: analyticApparent(d, thetaAirRad, nWater).dApp });
          ptsMode0Paraxial.push({ x: d, y: d / nWater });
          ptsMode0NoRef.push({ x: d, y: d });
        }

        const ptsMode1 = [];
        for (let a = 0; a <= 76; a += 1) {
          ptsMode1.push({ x: a, y: analyticApparent(realDepth, degToRad(a), nWater).dApp });
        }

        const slopeNow = analyticApparent(1.0, thetaAirRad, nWater).dApp;

        state.ui.setGraph({
          modes: [
            {
              tabLabel: "d′ vs d",
              title: 'Apparent Depth d′ vs Real Depth d',
              subtitle: `Slope 1/n = ${(1 / nWater).toFixed(3)} (paraxial) · Active θ = ${viewAngleDeg.toFixed(0)}°`,
              xLabel: 'Real Depth d (m)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 1.0,
              xMax: 4.5,
              yMin: 0,
              yMax: 4.5,
              xTicks: 7,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(1)}`,
              formatY: (v) => `${v.toFixed(1)}`,
              series: [
                { points: ptsMode0NoRef, color: 'rgba(148, 163, 184, 0.35)', width: 1.2, dash: [2, 3] },
                { points: ptsMode0Paraxial, color: 'rgba(251, 191, 36, 0.85)', width: 1.6, dash: [5, 3] },
                { points: ptsMode0Exact, color: '#22d3ee', width: 2.3 },
              ],
              currentPoint: {
                x: realDepth,
                y: analytic.dApp,
                color: '#67e8f9',
              },
              badgeText: `d′/d = ${slopeNow.toFixed(3)} · 1/n = ${(1 / nWater).toFixed(3)}`,
            },
            {
              tabLabel: "d′ vs θ_air",
              title: 'Apparent Depth d′ vs Viewing Angle θ_air',
              subtitle: `Exact caustic intersection at d = ${realDepth.toFixed(1)} m, n = ${nWater.toFixed(2)}`,
              xLabel: 'Viewing Angle θ_air (°)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 0,
              xMax: 76,
              yMin: 0,
              yMax: Math.max(1.2, realDepth * 1.15),
              xTicks: 4,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(0)}°`,
              formatY: (v) => `${v.toFixed(2)}`,
              guides: [
                {
                  y: dParaxial,
                  color: 'rgba(251, 191, 36, 0.85)',
                  dash: [5, 3],
                  label: `Paraxial d/n = ${dParaxial.toFixed(2)} m`,
                },
                {
                  y: realDepth,
                  color: 'rgba(251, 146, 60, 0.55)',
                  dash: [2, 3],
                  label: `Real d = ${realDepth.toFixed(1)} m`,
                },
              ],
              series: [
                {
                  points: ptsMode1,
                  color: '#22d3ee',
                  width: 2.3,
                  fill: 'rgba(34, 211, 238, 0.1)',
                },
              ],
              currentPoint: {
                x: viewAngleDeg,
                y: analytic.dApp,
                color: viewAngleDeg > 20 ? '#fde047' : '#67e8f9',
              },
              badgeText: `d′(${viewAngleDeg.toFixed(0)}°) = ${analytic.dApp.toFixed(2)} m`,
            },
          ],
        });
      }

      // HUD Readout
      const badge =
        nWater <= 1.005
          ? { text: 'No Refraction (n = 1.00)', tone: 'info' }
          : viewAngleDeg <= 15
            ? { text: 'Paraxial Regime (d′ ≈ d/n)', tone: 'good' }
            : { text: 'Oblique Viewing (Shallower!)', tone: 'warn' };

      const note =
        nWater <= 1.005
          ? 'Same refractive index on both sides of the surface: rays pass straight through and d′ = d.'
          : viewAngleDeg <= 15
            ? `Near normal incidence, d′ ≈ d/n = ${realDepth.toFixed(1)} / ${nWater.toFixed(2)} = ${dParaxial.toFixed(2)} m. Drag Viewing Angle higher to watch the fish shoot upward!`
            : `At θ_air = ${viewAngleDeg.toFixed(0)}°, intersecting the refracted ray pair places the virtual image much shallower (${dAppMeters.toFixed(2)} m) than paraxial d/n (${dParaxial.toFixed(2)} m).`;

      state.ui.setHUD({
        formulaLatex: "d' \\approx \\frac{d}{n} \\quad (\\text{near normal})",
        formulaText: "d′ ≈ d / n   (near normal)",
        badge,
        metrics: [
          { label: 'Real d', value: `${realDepth.toFixed(2)} m`, tone: 'amber' },
          { label: 'Apparent d′', value: `${dAppMeters.toFixed(2)} m`, tone: 'accent' },
          { label: 'Paraxial d/n', value: `${dParaxial.toFixed(2)} m` },
          { label: 'Shift Δx', value: `+${dxShiftMeters.toFixed(2)} m` },
          { label: 'θ_water', value: `${thetaWaterDeg.toFixed(1)}°`, tone: 'accent' },
          { label: 'θ_air', value: `${viewAngleDeg.toFixed(0)}°`, tone: 'amber' },
        ],
        note,
      });
    } else {
      // ── MODE 2: Looking UP from the fish (Snell's Window & TIR) ──────
      const thetaWaterRad = degToRad(viewAngleDeg);
      const dirW = new THREE.Vector3(Math.sin(thetaWaterRad), Math.cos(thetaWaterRad), 0);
      const snell = snellRefract(dirW, _normDown, nWater, N_AIR);
      const isTir = snell.tir;
      const thetaAirDeg = !isTir && snell.theta2 !== null ? radToDeg(snell.theta2) : null;

      // Snell's Window cone & glowing circular surface aperture
      const hasWindow = nWater > 1.0005;
      state.snellWin.group.visible = showCone && hasWindow;
      if (state.snellWin.group.visible) {
        const winR = Math.min(7.2, dWorld * Math.tan(critRad));
        state.snellWin.coneMesh.scale.set(winR, dWorld, winR);
        state.snellWin.coneMesh.position.set(X_FISH, yFish + dWorld / 2, 0);
        state.snellWin.windowDisc.scale.set(winR, 1, Math.min(winR, TANK_HALF_Z - 0.08));
        state.snellWin.windowDisc.position.set(X_FISH, Y_SURF + 0.015, 0);
        state.snellWin.windowRim.scale.set(winR, 1, Math.min(winR, TANK_HALF_Z - 0.08));
        state.snellWin.windowRim.position.set(X_FISH, Y_SURF + 0.018, 0);

        // Dark TIR mirror ceiling strips outside ±winR
        const leftSpan = Math.max(0.01, X_FISH - winR - TANK_LEFT);
        const rightSpan = Math.max(0.01, TANK_RIGHT - (X_FISH + winR));
        state.snellWin.tirLeft.visible = leftSpan > 0.08;
        state.snellWin.tirLeft.scale.set(leftSpan, 1, 1);
        state.snellWin.tirLeft.position.x = TANK_LEFT + leftSpan / 2;

        state.snellWin.tirRight.visible = rightSpan > 0.08;
        state.snellWin.tirRight.scale.set(rightSpan, 1, 1);
        state.snellWin.tirRight.position.x = TANK_RIGHT - rightSpan / 2;

        // ±θ_c critical boundary dashed rays
        const edgeLen = Math.min(8.5, dWorld / Math.max(0.15, Math.cos(critRad)));
        const exL = X_FISH - Math.sin(critRad) * edgeLen;
        const eyL = yFish + Math.cos(critRad) * edgeLen;
        const exR = X_FISH + Math.sin(critRad) * edgeLen;
        const eyR = yFish + Math.cos(critRad) * edgeLen;
        state.snellWin.edgeLeft.setEndpoints(
          new THREE.Vector3(X_FISH, yFish, 0.03),
          new THREE.Vector3(Math.max(TANK_LEFT, exL), Math.min(Y_SURF, eyL), 0.03)
        );
        state.snellWin.edgeRight.setEndpoints(
          new THREE.Vector3(X_FISH, yFish, 0.03),
          new THREE.Vector3(Math.min(TANK_RIGHT, exR), Math.min(Y_SURF, eyR), 0.03)
        );

        replaceSprite(
          state.labelGroup,
          `Snell's Window (±${critDeg.toFixed(1)}°)`,
          {
            fontSize: 21,
            color: '#e0f2fe',
            bg: 'rgba(8, 51, 68, 0.85)',
            borderColor: 'rgba(103, 232, 249, 0.55)',
            scale: 0.0086,
          },
          new THREE.Vector3(X_FISH, Y_SURF + 0.45, 0.12)
        );
      }

      // Active ray leaving fish upward-right at viewAngle = θ_water
      const dxSurf = dWorld * Math.tan(thetaWaterRad);
      const xHit = X_FISH + dxSurf;
      const hitsTopSurface = xHit <= TANK_RIGHT;

      if (hitsTopSurface) {
        _vA.set(X_FISH, yFish, 0);
        _vB.set(xHit, Y_SURF, 0);
        state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
        placeDirCone(state.coneW1, _vA, _vB, 0.54, COLORS.waterRay);
        state.hitDot1.visible = true;
        state.hitDot1.position.copy(_vB);
        state.hitDot1.setColor(isTir ? COLORS.tirRay : COLORS.airRay);

        // Dashed normal at xHit
        state.normalLine.visible = true;
        state.normalLine.setEndpoints(
          new THREE.Vector3(xHit, Math.max(SAND_TOP_Y + 0.1, Y_SURF - 1.45), 0.05),
          new THREE.Vector3(xHit, Y_SURF + 1.55, 0.05)
        );

        const hitCenter = new THREE.Vector3(xHit, Y_SURF, 0.06);
        if (viewAngleDeg >= 2) {
          updateArcXY(state.arcWater, hitCenter, 0.78, -Math.PI / 2 - thetaWaterRad, -Math.PI / 2, 0.08);
        }

        if (!isTir && snell.refracted) {
          // Bright transmitted ray into air
          const dirA = snell.refracted;
          const airClip = clipRayToBox(xHit, Y_SURF, dirA.x, dirA.y, -7.8, 7.6, Y_SURF, 6.9, 3.2);
          _vC.set(airClip.x, airClip.y, 0);
          state.rayAir1.setEndpoints(_vB, _vC, 1.0, COLORS.airRay);
          placeDirCone(state.coneA1, _vB, _vC, 0.52, COLORS.airRay);

          // Faint partial Fresnel reflected ray back down into water
          const refDir = snell.reflected;
          const reflClip = clipRayToBox(xHit, Y_SURF, refDir.x, refDir.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 5.2);
          state.rayRefl.setEndpoints(
            _vB,
            new THREE.Vector3(reflClip.x, reflClip.y, 0.02),
            Math.max(0.22, snell.fresnelR * 0.9),
            COLORS.tirRay
          );

          if (thetaAirDeg !== null && thetaAirDeg >= 2) {
            updateArcXY(state.arcAir, hitCenter, 0.9, Math.PI / 2 - degToRad(thetaAirDeg), Math.PI / 2, 0.08);
            replaceSprite(
              state.labelGroup,
              `θa = ${thetaAirDeg.toFixed(1)}°`,
              {
                fontSize: 21,
                color: '#fde047',
                bg: 'rgba(8, 13, 24, 0.82)',
                borderColor: 'rgba(253, 224, 71, 0.45)',
                scale: 0.0086,
              },
              new THREE.Vector3(Math.min(6.4, xHit + 0.82), Y_SURF + 1.15, 0.1)
            );
          }

          replaceSprite(
            state.labelGroup,
            `θw = ${viewAngleDeg.toFixed(0)}° < θc`,
            {
              fontSize: 20,
              color: '#7dd3fc',
              bg: 'rgba(8, 13, 24, 0.82)',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              scale: 0.0084,
            },
            new THREE.Vector3(xHit - 0.95, Y_SURF - 1.05, 0.1)
          );
        } else {
          // TOTAL INTERNAL REFLECTION back into the tank!
          const refDir = snell.reflected;
          const reflClip = clipRayToBox(xHit, Y_SURF, refDir.x, refDir.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 8.0);
          _vC.set(reflClip.x, reflClip.y, 0);
          state.rayRefl.setEndpoints(_vB, _vC, 1.0, COLORS.tirRay);
          placeDirCone(state.coneRefl, _vB, _vC, 0.5, COLORS.tirRay);

          // Clean secondary bounce if TIR ray strikes the sandy tank bottom before the wall
          if (reflClip.y <= SAND_TOP_Y + 0.015 && reflClip.x < TANK_RIGHT - 0.08) {
            const b2Clip = clipRayToBox(
              reflClip.x,
              SAND_TOP_Y,
              refDir.x,
              -refDir.y,
              TANK_LEFT,
              TANK_RIGHT,
              SAND_TOP_Y,
              Y_SURF,
              6.0
            );
            state.rayBounce2.setEndpoints(_vC, new THREE.Vector3(b2Clip.x, b2Clip.y, 0), 0.72, COLORS.tirRay);
          }

          // θ_r reflection arc
          updateArcXY(state.arcTir, hitCenter, 0.88, -Math.PI / 2, -Math.PI / 2 + thetaWaterRad, 0.08);
          replaceSprite(
            state.labelGroup,
            `TIR! θw = θr = ${viewAngleDeg.toFixed(0)}°`,
            {
              fontSize: 21,
              color: '#fecdd3',
              bg: 'rgba(136, 19, 55, 0.88)',
              borderColor: 'rgba(251, 113, 133, 0.72)',
              scale: 0.009,
            },
            new THREE.Vector3(Math.min(TANK_RIGHT - 0.4, xHit + 0.1), Y_SURF + 0.62, 0.14)
          );
        }
      } else {
        // Extreme oblique angle reaches right tank wall before surface
        const wallClip = clipRayToBox(X_FISH, yFish, dirW.x, dirW.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 10.0);
        _vA.set(X_FISH, yFish, 0);
        _vB.set(wallClip.x, wallClip.y, 0);
        state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
        placeDirCone(state.coneW1, _vA, _vB, 0.55, COLORS.waterRay);
        replaceSprite(
          state.labelGroup,
          'Hits tank wall',
          {
            fontSize: 20,
            color: '#fde68a',
            bg: 'rgba(15, 23, 42, 0.84)',
            borderColor: 'rgba(251, 191, 36, 0.5)',
            scale: 0.0085,
          },
          new THREE.Vector3(wallClip.x - 0.9, wallClip.y + 0.35, 0.12)
        );
      }

      // Fish label
      replaceSprite(
        state.labelGroup,
        'Fish (Observer)',
        {
          fontSize: 20,
          color: '#ffedd5',
          bg: 'rgba(124, 45, 18, 0.78)',
          borderColor: 'rgba(251, 146, 60, 0.48)',
          scale: 0.008,
        },
        new THREE.Vector3(X_FISH + 0.05, yFish - 0.54, 0.12)
      );

      // Compute apparent depth if ray exits into air (for consistent readout)
      const dAppFish =
        !isTir && thetaAirDeg !== null ? analyticApparent(realDepth, degToRad(thetaAirDeg), nWater) : null;

      // Live Image Preview: Circular fisheye Snell's Window looking straight up
      if (typeof state.ui.setImagePreview === 'function') {
        state.ui.setImagePreview({
          title: "Fisheye Snell's Window",
          badge: isTir ? 'TIR (Mirror)' : 'Sky Window',
          badgeTone: isTir ? 'real' : '',
          caption: isTir
            ? `θ = ${viewAngleDeg.toFixed(0)}° exceeds critical angle θc = ${critDeg.toFixed(1)}° — water surface acts as a total mirror!`
            : `All sky from horizon to horizon fits inside a bright cone of half-angle θc = ${critDeg.toFixed(1)}°.`,
          draw: (ctx, w, h) =>
            drawSnellWindowPreview(ctx, w, h, {
              thetaCritDeg: critDeg,
              thetaWaterDeg: viewAngleDeg,
              isTir,
              nWater,
            }),
        });
      }

      // Lab Graph (keep both useful modes available!)
      if (typeof state.ui.setGraph === 'function') {
        const refAirRad = !isTir && thetaAirDeg !== null ? degToRad(Math.min(76, thetaAirDeg)) : 0;
        const ptsMode0Exact = [];
        const ptsMode0Paraxial = [];
        for (let d = 1.0; d <= 4.5 + 1e-6; d += 0.25) {
          ptsMode0Exact.push({ x: d, y: analyticApparent(d, refAirRad, nWater).dApp });
          ptsMode0Paraxial.push({ x: d, y: d / nWater });
        }

        const ptsMode1 = [];
        for (let a = 0; a <= 76; a += 1) {
          ptsMode1.push({ x: a, y: analyticApparent(realDepth, degToRad(a), nWater).dApp });
        }

        state.ui.setGraph({
          modes: [
            {
              tabLabel: "d′ vs d",
              title: 'Apparent Depth d′ vs Real Depth d',
              subtitle: `Classic slope 1/n = ${(1 / nWater).toFixed(3)} · Critical angle θc = ${critDeg.toFixed(1)}°`,
              xLabel: 'Real Depth d (m)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 1.0,
              xMax: 4.5,
              yMin: 0,
              yMax: 4.5,
              xTicks: 7,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(1)}`,
              formatY: (v) => `${v.toFixed(1)}`,
              series: [
                { points: ptsMode0Paraxial, color: 'rgba(251, 191, 36, 0.85)', width: 1.6, dash: [5, 3] },
                { points: ptsMode0Exact, color: '#22d3ee', width: 2.3 },
              ],
              currentPoint: {
                x: realDepth,
                y: dAppFish ? dAppFish.dApp : dParaxial,
                color: isTir ? '#fb7185' : '#67e8f9',
              },
              badgeText: `θc = ${critDeg.toFixed(1)}° · 1/n = ${(1 / nWater).toFixed(3)}`,
            },
            {
              tabLabel: "d′ vs θ_air",
              title: 'Apparent Depth d′ vs Viewing Angle θ_air',
              subtitle: `Exact oblique curve at d = ${realDepth.toFixed(1)} m, n = ${nWater.toFixed(2)}`,
              xLabel: 'Viewing Angle θ_air (°)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 0,
              xMax: 76,
              yMin: 0,
              yMax: Math.max(1.2, realDepth * 1.15),
              xTicks: 4,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(0)}°`,
              formatY: (v) => `${v.toFixed(2)}`,
              guides: [
                {
                  y: dParaxial,
                  color: 'rgba(251, 191, 36, 0.85)',
                  dash: [5, 3],
                  label: `Paraxial d/n = ${dParaxial.toFixed(2)} m`,
                },
              ],
              series: [{ points: ptsMode1, color: '#22d3ee', width: 2.3 }],
              currentPoint:
                !isTir && thetaAirDeg !== null && thetaAirDeg <= 76 && dAppFish
                  ? { x: thetaAirDeg, y: dAppFish.dApp, color: '#34d399' }
                  : null,
              badgeText: isTir
                ? `TIR (θw = ${viewAngleDeg.toFixed(0)}° > θc)`
                : `θa = ${thetaAirDeg.toFixed(1)}°`,
            },
          ],
        });
      }

      // HUD Readout
      const badge = isTir
        ? { text: 'Total Internal Reflection!', tone: 'alert' }
        : { text: `Inside Snell's Window (θc = ${critDeg.toFixed(1)}°)`, tone: 'good' };
      const note = isTir
        ? `Because θ_water = ${viewAngleDeg.toFixed(0)}° ≥ θc (${critDeg.toFixed(1)}°), zero light escapes to air—100% reflects back down off the surface!`
        : `Ray hits inside Snell’s Window (|θ_water| < ${critDeg.toFixed(1)}°): ${(snell.fresnelT * 100).toFixed(0)}% transmits to air at θ_air = ${thetaAirDeg.toFixed(1)}°.`;

      state.ui.setHUD({
        formulaLatex: '\\sin\\theta_c = \\frac{1}{n_{\\text{water}}}',
        formulaText: 'sin θc = 1 / n_water',
        badge,
        metrics: [
          { label: 'Real d', value: `${realDepth.toFixed(2)} m`, tone: 'amber' },
          {
            label: 'Apparent d′',
            value: dAppFish ? `${dAppFish.dApp.toFixed(2)} m` : 'TIR',
            tone: isTir ? 'rose' : 'accent',
          },
          { label: 'Paraxial d/n', value: `${dParaxial.toFixed(2)} m` },
          {
            label: 'Shift Δx',
            value: dAppFish ? `+${dAppFish.dxShift.toFixed(2)} m` : '—',
          },
          {
            label: 'θ_water',
            value: `${viewAngleDeg.toFixed(0)}°`,
            tone: isTir ? 'rose' : 'accent',
          },
          {
            label: 'Critical θc',
            value: hasWindow ? `${critDeg.toFixed(1)}°` : 'None',
            tone: 'emerald',
          },
        ],
        note,
      });
    }
  },

  tick(elapsed) {
    if (!state) return;

    // Gentle living water surface shimmer (zero heap allocations)
    const surfPos = state.tank.waterSurface.geometry.attributes.position;
    const { baseSurfX, baseSurfZ } = state;
    for (let i = 0; i < surfPos.count; i += 1) {
      const bx = baseSurfX[i];
      const bz = baseSurfZ[i];
      const wave =
        Math.sin(bx * 1.45 + elapsed * 2.1) * 0.022 +
        Math.cos(bz * 2.2 - elapsed * 1.6) * 0.014;
      surfPos.setY(i, wave);
    }
    surfPos.needsUpdate = true;

    const linePos = state.tank.surfaceLine.geometry.attributes.position;
    const frontPos = state.tank.frontEdgeLine.geometry.attributes.position;
    for (let i = 0; i < linePos.count; i += 1) {
      const lx = linePos.getX(i);
      const wy = Y_SURF + Math.sin(lx * 1.45 + elapsed * 2.1) * 0.024;
      linePos.setY(i, wy);
      frontPos.setY(i, wy);
    }
    linePos.needsUpdate = true;
    frontPos.needsUpdate = true;

    // Gentle fish tail wag & tiny breathing bob
    const wag = Math.sin(elapsed * 5.2) * 0.24;
    state.realFish.userData.tailPivot.rotation.y = wag;
    state.realFish.position.y = state.fishBaseY + Math.sin(elapsed * 2.0) * 0.022;

    if (state.ghostVisible) {
      state.ghostFish.userData.tailPivot.rotation.y = wag;
      state.ghostFish.position.y = state.ghostBaseY + Math.sin(elapsed * 2.0) * 0.022;
    }

    // Subtle kelp sway in background
    for (const frond of state.tank.kelpFronds) {
      frond.rotation.z = Math.sin(elapsed * 1.4 + frond.userData.phase) * 0.06;
    }
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
