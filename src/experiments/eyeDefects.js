import * as THREE from 'three';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
} from '../utils/opticsMath.js';

// ─── Optical & Anatomical Constants ──────────────────────────────────
const AXIS_Y = 2.5;
const MM_TO_WORLD = 0.22; // 24.0 mm normal eyeball -> 5.28 world units
const L_REF_MM = 24.0;
const L_REF_WORLD = L_REF_MM * MM_TO_WORLD; // 5.28
const P_BASE = 1 / 0.024; // 41.6667 D relaxed eye focusing ∞ onto 24.0 mm retina
const D_VERTEX_M = 0.015; // 1.5 cm spectacle-to-eye-lens vertex distance
const R_PUPIL_M = 0.0025; // 2.5 mm pupil half-radius
const R_PUPIL_MM = R_PUPIL_M * 1000;
const CYL_POWER_Y = 3.0; // Astigmatism extra +3.0 D power on vertical Y meridian vs Z

const X_EYE_LENS = 0.0;
const X_SPEC = -1.65;
const X_RAY_START = -6.8;
const X_PIN_NEAREST = -2.55; // Compact visual scale in front of X_SPEC (d = 8 cm)
const X_PIN_FARTHEST = -6.45; // Far end of visual scale inside X_RAY_START (d = 600 cm)
const D_SCALE_MIN_CM = 8;
const D_SCALE_MAX_CM = 600;
const VIRT_RAY_INDICES = [0, 1, 3, 4];
const R_SPEC_FRAME = 1.38;
const R_RAY_PUPIL = 0.56; // Visual half-height of ray bundle inside pupil
const R_RAY_PUPIL_Z = 0.52; // Visual half-width of XZ ray bundle (astigmatism)
const XY_FRACS = [-1.0, -0.5, 0.0, 0.5, 1.0];
const XZ_FRACS = [-1.0, 0.0, 1.0];

const SHARP_THRESHOLD_MM = 0.14;
const MAX_BLUR_DISPLAY_MM = 2.6;
const MAX_FOCUS_EXT_WORLD = 3.5;

const BEADS_PER_RAY = 2;

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M5.6 9C7.6 5.4 13.8 5.2 16 9C13.8 12.8 7.6 12.6 5.6 9Z" />
  <circle cx="9.6" cy="9" r="1.8" fill="rgba(56, 189, 248, 0.25)" stroke="#38bdf8" />
  <path d="M2.6 5.4C1.8 7.2 1.8 10.8 2.6 12.6" stroke="#a78bfa" stroke-width="1.5" />
  <line x1="0.8" y1="9" x2="5.6" y2="9" stroke="#38bdf8" stroke-opacity="0.7" />
</svg>`;

const CONDITION_PRESETS = Object.freeze({
  normal: { eyeballLenMm: 24.0, objectMode: 'near', lensType: 'none' },
  myopia: { eyeballLenMm: 26.2, objectMode: 'distant', lensType: 'none' },
  hypermetropia: { eyeballLenMm: 21.8, objectMode: 'near', lensType: 'none' },
  presbyopia: { eyeballLenMm: 24.0, objectMode: 'near', lensType: 'none' },
  astigmatism: { eyeballLenMm: 24.0, objectMode: 'distant', lensType: 'none' },
});

const CONDITION_LABELS = Object.freeze({
  normal: 'Normal Eye',
  myopia: 'Myopia',
  hypermetropia: 'Hypermetropia',
  presbyopia: 'Presbyopia',
  astigmatism: 'Astigmatism',
});

const COLORS = Object.freeze({
  rayY: 0x38bdf8,
  rayZ: 0xfbbf24,
  rayBehind: 0xfb7185,
  focusSharp: 0x34d399,
  focusMiss: 0xfb7185,
  focusZ: 0xfbbf24,
  retinaGold: 0xf59e0b,
  choroid: 0x6b1d2f,
  sclera: 0xeef2f7,
  iris: 0x38bdf8,
  glassSpec: 0xbae6fd,
});

// ─── Module State ────────────────────────────────────────────────────
let state = null;

// Scratch vectors to avoid per-update & per-frame allocations
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pD = new THREE.Vector3();
const _pE = new THREE.Vector3();
const _vTop1 = new THREE.Vector3();
const _vBot1 = new THREE.Vector3();
const _vTop2 = new THREE.Vector3();
const _vBot2 = new THREE.Vector3();
const _vPulse = new THREE.Vector3();

// ─── Deterministic PRNG for Clean Procedural Medical Textures ────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Optical Physics Helpers (Dioptre / Metre Model) ─────────────────
function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function formatDioptre(val, digits = 2) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.005 ? 0 : val;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(digits)} D`;
}

function formatDistCm(cm) {
  if (!Number.isFinite(cm)) return '∞';
  if (cm >= 1000) return '> 10 m';
  if (cm >= 100) return `${Math.round(cm)} cm`;
  return `${cm.toFixed(1)} cm`;
}

/**
 * Compact logarithmic mapping for distances in front of the spectacle lens (x < X_SPEC).
 * Keeps 10–40 cm (Myopia Far Pt / Near Obj) and 75–350+ cm (Presbyopia / Hypermetropia Near Pt)
 * both crisply readable inside [-6.45, -2.55] while preserving exact alignment when distances match.
 */
function distCmToWorldX(distCm) {
  if (!Number.isFinite(distCm) || distCm <= 0) return X_PIN_FARTHEST;
  const d = clamp(distCm, D_SCALE_MIN_CM, D_SCALE_MAX_CM);
  const t = Math.log(d / D_SCALE_MIN_CM) / Math.log(D_SCALE_MAX_CM / D_SCALE_MIN_CM);
  return X_PIN_NEAREST + t * (X_PIN_FARTHEST - X_PIN_NEAREST);
}

function propagateVergenceToEye(V0, P_spec) {
  const V1 = V0 + P_spec;
  const denom = 1 - D_VERTEX_M * V1;
  if (Math.abs(denom) < 1e-4) {
    return denom >= 0 ? 1e4 : -1e4;
  }
  return V1 / denom;
}

function backPropagateToSpec(V_in) {
  const denom = 1 + D_VERTEX_M * V_in;
  if (Math.abs(denom) < 1e-4) {
    return denom >= 0 ? 1e4 : -1e4;
  }
  return V_in / denom;
}

function blurForVergence(V_out, L_m) {
  const v_m = V_out > 0.5 ? 1 / V_out : 10.0;
  const blurMm = clamp(R_PUPIL_MM * Math.abs(1 - L_m / v_m), 0, MAX_BLUR_DISPLAY_MM);
  return { v_m, v_mm: v_m * 1000, blurMm };
}

function solveEyePhysics(params) {
  const condition = params.eyeCondition || 'myopia';
  const isAstig = condition === 'astigmatism';
  const objectMode = params.objectMode || 'distant';
  const eyeballLenMm = clamp(Number(params.eyeballLenMm) || 24.0, 20.0, 28.5);
  const L_m = eyeballLenMm / 1000;
  const V_target = 1 / L_m;

  const u_m =
    objectMode === 'distant'
      ? Infinity
      : objectMode === 'near'
        ? 0.25
        : clamp((Number(params.objectDist) || 25) / 100, 0.12, 2.0);
  const V0 = Number.isFinite(u_m) ? -1 / u_m : 0;

  const lensType = params.lensType || 'none';
  const lensFocalCm = clamp(Number(params.lensFocalCm) || 35, 10, 120);
  const P_spec =
    lensType === 'concave'
      ? -100 / lensFocalCm
      : lensType === 'convex'
        ? 100 / lensFocalCm
        : 0;

  const maxAcc = condition === 'presbyopia' ? 1.25 : 4.5;
  const P_eyeY = P_BASE + (isAstig ? CYL_POWER_Y : 0);
  const P_eyeZ = P_BASE; // Vertical Y has +3.0 D extra cylindrical power vs horizontal Z

  // Current vergence entering the eye lens
  const V_in = propagateVergenceToEye(V0, P_spec);

  // Automatic accommodation within physiological range [0, maxAcc]
  const accNeed = V_target - (V_in + P_eyeY);
  const accActual = clamp(accNeed, 0, maxAcc);

  const V_outY = V_in + P_eyeY + accActual;
  const resY = blurForVergence(V_outY, L_m);

  // Horizontal Z meridian (distinct focal line in astigmatism)
  const V_outZ = V_in + P_eyeZ + accActual;
  const resZ = isAstig ? blurForVergence(V_outZ, L_m) : resY;

  const blurMm = isAstig ? Math.max(resY.blurMm, resZ.blurMm) : resY.blurMm;

  // Fixed accommodation state for the clean V-shaped Blur vs Power Lab Graph
  // (anchored to uncorrected eye demand so minimum sits squarely at exact P_ideal)
  const V_in0 = propagateVergenceToEye(V0, 0);
  const accGraph = clamp(V_target - (V_in0 + P_eyeY), 0, maxAcc);

  const V_in_idealY = V_target - P_eyeY - accGraph;
  const P_idealY = backPropagateToSpec(V_in_idealY) - V0;

  const V_in_idealZ = V_target - P_eyeZ - accGraph;
  const P_idealZ = backPropagateToSpec(V_in_idealZ) - V0;

  // ─── Uncorrected Far Point & Near Point (measured from spectacle plane) ──
  // Far point: relaxed eye focuses d_far_eye = 1 / (P_BASE - 1/L_m) onto retina;
  // shifting by vertex distance D_VERTEX_M matches the exact spectacle virtual-image plane
  // (e.g., 26.2 mm myopic eyeball -> 28.6 cm from eye = 27.1 cm in front of spectacle lens).
  const farDeficitD = P_BASE - V_target;
  const hasFiniteFarPoint = farDeficitD > 0.05;
  const d_far_eye_m = hasFiniteFarPoint ? 1 / farDeficitD : Infinity;
  const d_far_m = hasFiniteFarPoint ? Math.max(0.02, d_far_eye_m - D_VERTEX_M) : Infinity;
  const d_far_cm = Number.isFinite(d_far_m) ? d_far_m * 100 : Infinity;

  // Near point: max accommodated eye focuses d_near_eye = 1 / (P_BASE + maxAcc - 1/L_m)
  const nearPowerExcessD = P_BASE + maxAcc - V_target;
  const isNearPointUnreachable = nearPowerExcessD <= 0.05;
  const d_near_eye_m = isNearPointUnreachable ? Infinity : 1 / nearPowerExcessD;
  const d_near_m = isNearPointUnreachable ? Infinity : Math.max(0.02, d_near_eye_m - D_VERTEX_M);
  const d_near_cm = Number.isFinite(d_near_m) ? d_near_m * 100 : Infinity;
  const isNearPointReceded = isNearPointUnreachable || d_near_eye_m > 0.255;

  // ─── Virtual Image formed by Spectacle Lens alone: 1/v_spec = 1/f_spec - 1/u ──
  const V1_spec = V0 + P_spec;
  const hasSpecActive = lensType !== 'none';
  const isSpecParallel = hasSpecActive && Math.abs(V1_spec) <= 1e-4;
  const hasVirtualImage = hasSpecActive && V1_spec < -1e-4;
  const v_spec_m = !hasSpecActive ? null : isSpecParallel ? Infinity : 1 / V1_spec;
  const v_spec_cm = v_spec_m !== null && Number.isFinite(v_spec_m) ? v_spec_m * 100 : v_spec_m;
  const d_virt_m = hasVirtualImage ? -v_spec_m : null;
  const d_virt_cm = hasVirtualImage ? d_virt_m * 100 : null;

  // Alignment check: does the spectacle lens's virtual image land on the defective Far/Near Point?
  const isNearTargetMatch = (dVirtM, dTargetM) => {
    if (!Number.isFinite(dVirtM) || !Number.isFinite(dTargetM) || dVirtM <= 0 || dTargetM <= 0) {
      return false;
    }
    const vergErr = Math.abs(1 / dVirtM - 1 / dTargetM);
    const relErr = Math.abs(dVirtM - dTargetM) / dTargetM;
    return vergErr <= 0.11 || relErr <= 0.06;
  };
  const isAlignedFar =
    hasSpecActive && hasVirtualImage && hasFiniteFarPoint && isNearTargetMatch(d_virt_m, d_far_m);
  const isAlignedNear =
    hasSpecActive &&
    hasVirtualImage &&
    isNearPointReceded &&
    !isNearPointUnreachable &&
    isNearTargetMatch(d_virt_m, d_near_m);
  const isAlignedAny = isAlignedFar || isAlignedNear;

  return {
    condition,
    isAstig,
    objectMode,
    u_m,
    eyeballLenMm,
    L_m,
    V0,
    P_spec,
    lensType,
    lensFocalCm,
    maxAcc,
    P_eyeY,
    P_eyeZ,
    accActual,
    accGraph,
    V_outY,
    V_outZ,
    v_mmY: resY.v_mm,
    v_mmZ: resZ.v_mm,
    blurMmY: resY.blurMm,
    blurMmZ: resZ.blurMm,
    blurMm,
    P_ideal: P_idealY,
    P_idealZ,
    isSharp: !isAstig && blurMm < SHARP_THRESHOLD_MM,
    d_far_m,
    d_far_cm,
    hasFiniteFarPoint,
    d_near_m,
    d_near_cm,
    isNearPointReceded,
    isNearPointUnreachable,
    V1_spec,
    v_spec_m,
    v_spec_cm,
    d_virt_m,
    d_virt_cm,
    hasVirtualImage,
    isSpecParallel,
    isAlignedFar,
    isAlignedNear,
    isAlignedAny,
  };
}

// ─── Procedural Medical-Illustration Canvas Textures ─────────────────

/**
 * Draw an organic branching vascular tree onto a 2D canvas.
 */
function strokeBranchingVessel(ctx, x0, y0, angle, length, width, depth, rng, color, curveBias = 0) {
  if (depth <= 0 || length < 4 || width < 0.35) return;
  const segs = 4;
  let cx = x0;
  let cy = y0;
  let curAngle = angle;

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);

  for (let s = 1; s <= segs; s += 1) {
    const step = length / segs;
    curAngle += curveBias * 0.12 + (rng() - 0.5) * 0.26;
    cx += Math.cos(curAngle) * step;
    cy += Math.sin(curAngle) * step;
    ctx.lineTo(cx, cy);
  }
  ctx.stroke();

  // Bifurcate organically
  const splitA = (0.28 + rng() * 0.28) * (rng() > 0.5 ? 1 : -1);
  const splitB = -(0.22 + rng() * 0.24) * Math.sign(splitA);
  strokeBranchingVessel(
    ctx,
    cx,
    cy,
    curAngle + splitA,
    length * (0.68 + rng() * 0.14),
    width * 0.68,
    depth - 1,
    rng,
    color,
    curveBias * 0.75
  );
  if (depth > 1 && rng() > 0.18) {
    strokeBranchingVessel(
      ctx,
      cx,
      cy,
      curAngle + splitB,
      length * (0.58 + rng() * 0.16),
      width * 0.58,
      depth - 1,
      rng,
      color,
      curveBias * 0.5
    );
  }
}

/**
 * Glossy ivory-porcelain sclera texture with ultra-delicate episcleral surface capillaries.
 */
function createScleraTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(4109);

  // Soft ivory-porcelain gradient (cool bluish-white anteriorly at bottom v=0, warm porcelain posteriorly at top v=1)
  const bg = ctx.createLinearGradient(0, h, 0, 0);
  bg.addColorStop(0.0, '#dce8f6');
  bg.addColorStop(0.14, '#eef3fa');
  bg.addColorStop(0.55, '#f6f4f2');
  bg.addColorStop(0.88, '#efe5e3');
  bg.addColorStop(1.0, '#e9d8d6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle translucent collagen micro-shading
  for (let i = 0; i < 65; i += 1) {
    const rx = rng() * w;
    const ry = rng() * h;
    const rad = 22 + rng() * 55;
    const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    const warm = rng() > 0.45;
    g.addColorStop(0, warm ? 'rgba(235, 200, 198, 0.09)' : 'rgba(205, 224, 245, 0.08)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(rx - rad, ry - rad, rad * 2, rad * 2);
  }

  // Ultra-delicate episcleral capillary filaments
  for (let i = 0; i < 18; i += 1) {
    const startX = rng() * w;
    const startY = h * (0.22 + rng() * 0.65);
    const baseAngle = -Math.PI / 2 + (rng() - 0.5) * 2.4;
    strokeBranchingVessel(
      ctx,
      startX,
      startY,
      baseAngle,
      36 + rng() * 44,
      1.35 + rng() * 0.65,
      3,
      rng,
      'rgba(196, 72, 96, 0.14)',
      (rng() - 0.5) * 0.8
    );
  }

  // Soft limbal translucent blue-pearl ring band along bottom edge (anterior limbus)
  const limbus = ctx.createLinearGradient(0, h, 0, h - 42);
  limbus.addColorStop(0, 'rgba(147, 197, 253, 0.24)');
  limbus.addColorStop(1, 'rgba(147, 197, 253, 0)');
  ctx.fillStyle = limbus;
  ctx.fillRect(0, h - 42, w, 42);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Deep crimson vascular choroid texture with delicate dark-ruby vortex vessel plexus.
 */
function createChoroidTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(8217);

  const bg = ctx.createLinearGradient(0, h, 0, 0);
  bg.addColorStop(0.0, '#4f0c1c');
  bg.addColorStop(0.45, '#7c1830');
  bg.addColorStop(0.85, '#681226');
  bg.addColorStop(1.0, '#460917');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle vascular striations
  for (let i = 0; i < 34; i += 1) {
    const x0 = rng() * w;
    const y0 = rng() * h;
    strokeBranchingVessel(
      ctx,
      x0,
      y0,
      -Math.PI / 2 + (rng() - 0.5) * 1.4,
      28 + rng() * 34,
      1.8 + rng() * 1.2,
      2,
      rng,
      'rgba(185, 28, 60, 0.22)',
      (rng() - 0.5) * 0.6
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Rich medical-illustration retinal fundus texture mapped onto distortion-free azimuthal UVs.
 * Center (0.5, 0.5) = glowing Macula / Fovea on the optical axis.
 * Optic Disc (Blind Spot) at (0.444, 0.583) aligns directly with the optic nerve exit!
 */
function createRetinalFundusTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(2026);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Warm golden-amber to deep crimson-terracotta retinal fundus gradient
  const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.52);
  bg.addColorStop(0.0, '#fcd34d');
  bg.addColorStop(0.11, '#f59e0b');
  bg.addColorStop(0.28, '#d96518');
  bg.addColorStop(0.55, '#a8321c');
  bg.addColorStop(0.82, '#7c1922');
  bg.addColorStop(1.0, '#4d0e19');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Delicate dappled choroidal warm mottling beneath the retina
  for (let i = 0; i < 95; i += 1) {
    const a = rng() * Math.PI * 2;
    const dist = 42 + rng() * (size * 0.44);
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const rad = 14 + rng() * 30;
    const g = ctx.createRadialGradient(px, py, 1, px, py, rad);
    g.addColorStop(0, rng() > 0.45 ? 'rgba(251, 191, 36, 0.11)' : 'rgba(110, 18, 30, 0.14)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Optic Disc (Blind Spot) coordinates aligned to optic nerve attachment (y=-0.50, z=-0.34)
  const discX = size * 0.444;
  const discY = size * 0.583;

  // Branching retinal veins (deeper maroon) & arteries (crimson-scarlet) radiating from the optic disc
  // Curving gracefully in superior & inferior temporal arcades around the central avascular fovea!
  const arcadeSpecs = [
    // Superior arcade arching up & around left/top of fovea
    { a: -2.28, len: 74, w: 3.6, bias: 0.45, vein: true },
    { a: -2.18, len: 72, w: 2.5, bias: 0.42, vein: false },
    // Inferior arcade arching down & around bottom-left
    { a: 2.22, len: 76, w: 3.5, bias: -0.45, vein: true },
    { a: 2.32, len: 70, w: 2.4, bias: -0.42, vein: false },
    // Temporal mid-back branches fanning deep into the cutaway hemisphere (-Z => left half of canvas)
    { a: -2.85, len: 82, w: 3.0, bias: 0.14, vein: true },
    { a: 2.82, len: 78, w: 2.3, bias: -0.18, vein: false },
    { a: Math.PI, len: 70, w: 2.0, bias: 0.06, vein: false },
    // Superior-anterior & inferior-anterior vessels near the cutaway edge
    { a: -1.62, len: 68, w: 2.6, bias: -0.18, vein: true },
    { a: 1.54, len: 64, w: 2.4, bias: 0.18, vein: false },
    // Subtle nasal/right-side vessels for full symmetry if orbited
    { a: -0.52, len: 60, w: 2.2, bias: -0.25, vein: true },
    { a: 0.68, len: 62, w: 2.2, bias: 0.25, vein: false },
  ];

  for (const spec of arcadeSpecs) {
    const col = spec.vein ? 'rgba(105, 16, 26, 0.72)' : 'rgba(196, 36, 36, 0.78)';
    strokeBranchingVessel(ctx, discX, discY, spec.a, spec.len, spec.w, 4, rng, col, spec.bias);
    // Fine specular sheen down artery centerlines
    if (!spec.vein) {
      strokeBranchingVessel(
        ctx,
        discX,
        discY,
        spec.a,
        spec.len * 0.72,
        Math.max(0.6, spec.w * 0.35),
        2,
        mulberry32(991 + Math.round(spec.a * 100)),
        'rgba(254, 215, 170, 0.28)',
        spec.bias
      );
    }
  }

  // Pale golden-cream Optic Disc (papilla) with physiological cup
  const discGlow = ctx.createRadialGradient(discX, discY, 2, discX, discY, 24);
  discGlow.addColorStop(0.0, 'rgba(255, 251, 235, 0.96)');
  discGlow.addColorStop(0.45, 'rgba(254, 240, 185, 0.90)');
  discGlow.addColorStop(0.76, 'rgba(245, 198, 120, 0.58)');
  discGlow.addColorStop(1.0, 'rgba(217, 119, 6, 0)');
  ctx.fillStyle = discGlow;
  ctx.beginPath();
  ctx.ellipse(discX, discY, 19, 23, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // Central optic cup & emergence dot
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.ellipse(discX - 1, discY, 6, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(153, 27, 27, 0.75)';
  ctx.beginPath();
  ctx.arc(discX, discY, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Warm luminous Macula Lutea & crisp pinpoint Fovea target at exact center (cx, cy)
  const maculaGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, 34);
  maculaGrad.addColorStop(0.0, 'rgba(255, 251, 210, 0.95)');
  maculaGrad.addColorStop(0.22, 'rgba(253, 224, 71, 0.82)');
  maculaGrad.addColorStop(0.55, 'rgba(245, 158, 11, 0.42)');
  maculaGrad.addColorStop(1.0, 'rgba(217, 119, 6, 0)');
  ctx.fillStyle = maculaGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();

  // Delicate foveal ring
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.stroke();

  // Scalloped golden ora serrata glow near outer margin
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.475, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Detailed radial-fiber sapphire-blue & amber-flecked iris texture.
 */
function createIrisTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(7331);
  const cx = size / 2;
  const cy = size / 2;
  const rOut = size * 0.49;
  const rIn = size * 0.21;

  // Base sapphire radial gradient
  const base = ctx.createRadialGradient(cx, cy, rIn * 0.9, cx, cy, rOut);
  base.addColorStop(0.0, '#1e3a5f');
  base.addColorStop(0.18, '#b45309'); // warm amber collarette undertone
  base.addColorStop(0.32, '#0284c7');
  base.addColorStop(0.68, '#0369a1');
  base.addColorStop(0.88, '#0c4a6e');
  base.addColorStop(1.0, '#071f38'); // dark limbal ring
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Layered radial sapphire/cerulean/turquoise iris stroma fibers
  for (let i = 0; i < 240; i += 1) {
    const a = (i / 240) * Math.PI * 2 + (rng() - 0.5) * 0.025;
    const r0 = rIn + rng() * 14;
    const r1 = rOut * (0.76 + rng() * 0.21);
    const wave = (rng() - 0.5) * 0.09;
    const palette = [
      'rgba(56, 189, 248, 0.55)',
      'rgba(125, 211, 252, 0.46)',
      'rgba(14, 165, 233, 0.50)',
      'rgba(2, 132, 199, 0.52)',
      'rgba(12, 74, 110, 0.55)',
    ];
    ctx.strokeStyle = palette[Math.floor(rng() * palette.length)];
    ctx.lineWidth = 1.0 + rng() * 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    const rMid = (r0 + r1) * 0.52;
    ctx.quadraticCurveTo(
      cx + Math.cos(a + wave) * rMid,
      cy + Math.sin(a + wave) * rMid,
      cx + Math.cos(a + wave * 0.4) * r1,
      cy + Math.sin(a + wave * 0.4) * r1
    );
    ctx.stroke();
  }

  // Organic iris crypts (subtle dark pockets)
  for (let i = 0; i < 36; i += 1) {
    const a = rng() * Math.PI * 2;
    const r = rIn + 28 + rng() * (rOut - rIn - 56);
    ctx.fillStyle = 'rgba(7, 26, 48, 0.34)';
    ctx.beginPath();
    ctx.ellipse(
      cx + Math.cos(a) * r,
      cy + Math.sin(a) * r,
      4 + rng() * 7,
      1.8 + rng() * 3,
      a,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Warm golden-amber collarette flecks & central heterochromia starburst around pupil
  for (let i = 0; i < 72; i += 1) {
    const a = (i / 72) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    const r0 = rIn + 3;
    const r1 = rIn + 26 + rng() * 36;
    ctx.strokeStyle = rng() > 0.35 ? 'rgba(251, 191, 36, 0.56)' : 'rgba(245, 158, 11, 0.48)';
    ctx.lineWidth = 1.1 + rng() * 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a + (rng() - 0.5) * 0.06) * r1, cy + Math.sin(a + (rng() - 0.5) * 0.06) * r1);
    ctx.stroke();
  }

  // Subtle concentric contraction furrows & crisp dark outer limbal ring
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, rOut * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(6, 24, 48, 0.85)';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(cx, cy, rOut - 5, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pearlescent optic nerve sheath texture with subtle longitudinal myelinated nerve-fiber shading.
 */
function createOpticNerveTexture() {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(5150);

  // Subtle pearlescent cream-ivory to warm parchment gradient along nerve length
  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0.0, '#ede4d4');
  bg.addColorStop(0.35, '#e2d3b8');
  bg.addColorStop(0.75, '#d4bf9d');
  bg.addColorStop(1.0, '#c4aa84');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle longitudinal nerve-fiber bundle shading
  for (let i = 0; i < 48; i += 1) {
    const y = (i / 48) * h;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 250, 240, 0.28)' : 'rgba(148, 114, 78, 0.18)';
    ctx.lineWidth = 1.5 + rng() * 2.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.33, y + (rng() - 0.5) * 4, w * 0.66, y + (rng() - 0.5) * 4, w, y);
    ctx.stroke();
  }

  // Faint pial micro-vessels along sheath
  for (let i = 0; i < 6; i += 1) {
    strokeBranchingVessel(
      ctx,
      12 + rng() * 50,
      rng() * h,
      (rng() - 0.5) * 0.35,
      55 + rng() * 65,
      1.2,
      2,
      rng,
      'rgba(180, 62, 82, 0.18)',
      (rng() - 0.5) * 0.25
    );
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Smooth multi-layered radial-gradient luminous caustic spot texture for the retinal blur disc.
 */
function createBlurDiscTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.56)');
  grad.addColorStop(0.80, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle luminous outer caustic ring (Airy-like optical rim)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cx, cx * 0.66, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Glowing 8-point optical focal star flare texture.
 */
function createFocusFlareTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  // Soft outer aura
  const aura = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  aura.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  aura.addColorStop(0.18, 'rgba(255, 255, 255, 0.85)');
  aura.addColorStop(0.45, 'rgba(255, 255, 255, 0.26)');
  aura.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, size, size);

  // 4 primary diffraction spikes + 4 delicate diagonal spikes
  const drawSpike = (angle, len, width, alpha) => {
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.42, `rgba(255, 255, 255, ${(alpha * 0.55).toFixed(2)})`);
    g.addColorStop(0.5, `rgba(255, 255, 255, ${alpha.toFixed(2)})`);
    g.addColorStop(0.58, `rgba(255, 255, 255, ${(alpha * 0.55).toFixed(2)})`);
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, cx * 0.96, 3.0, 0.95);
  drawSpike(Math.PI / 2, cx * 0.96, 3.0, 0.95);
  drawSpike(Math.PI / 4, cx * 0.62, 1.9, 0.65);
  drawSpike(-Math.PI / 4, cx * 0.62, 1.9, 0.65);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft glowing photon light-pulse bead texture.
 */
function createPhotonBeadTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const g = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  g.addColorStop(0.28, 'rgba(255, 255, 255, 0.9)');
  g.addColorStop(0.60, 'rgba(255, 255, 255, 0.32)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Feathered vertical gradient texture for soft volumetric light-cone fill sheets.
 */
function createLightConeTexture() {
  const w = 32;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  g.addColorStop(0.08, 'rgba(255, 255, 255, 0.55)');
  g.addColorStop(0.32, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.50, 'rgba(255, 255, 255, 0.95)');
  g.addColorStop(0.68, 'rgba(255, 255, 255, 0.72)');
  g.addColorStop(0.92, 'rgba(255, 255, 255, 0.55)');
  g.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Additive Fresnel edge-glow shader for realistic optical-glass cornea & crystalline lens refraction rims.
 */
function createFresnelGlowMaterial(hexColor, intensity = 0.82, power = 2.5) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: intensity },
      uPower: { value: power },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uPower;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 N = normalize(vNormalView);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewPos);
        float fresnel = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), uPower);
        gl_FragColor = vec4(uColor, fresnel * uIntensity);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

// ─── Procedural 3D Geometry Builders ──────────────────────────────────

/**
 * Revolved eyeball shell profile in normalized axial coordinates (0 = lens plane, 1 = normal retina apex).
 * After rotation.z = -Math.PI/2, local +Y becomes world +X, and phiLength = Math.PI
 * exposes the open cutaway cleanly toward the +Z viewer.
 */
function buildCutawayShellLathe(radiusScale, radialOffset, segs = 56, arcSteps = 36) {
  const c = 0.40; // Sphere center in normalized length units
  const R = 0.60; // Normalized axial radius so back pole = 1.00
  const yMax = 2.52 * radiusScale + radialOffset;
  const xStartNorm = -0.30 / L_REF_WORLD; // Corneal limbus at x = -0.30
  const cosStart = clamp((xStartNorm - c) / R, -0.99, 0.99);
  const thetaStart = Math.acos(cosStart); // ~139.5° from +X pole

  const pts = [];
  for (let i = 0; i <= arcSteps; i += 1) {
    const t = i / arcSteps;
    const theta = thetaStart * (1 - t); // sweep from limbus to back pole (theta = 0)
    const xNorm = c + R * Math.cos(theta);
    const rWorld = Math.max(0, yMax * Math.sin(theta));
    pts.push(new THREE.Vector2(rWorld, xNorm * L_REF_WORLD));
  }

  // phi ∈ [π/2, 3π/2] -> after rotation.z = -π/2 maps to z_world <= 0 (back half open to +Z)
  const geom = new THREE.LatheGeometry(pts, segs, Math.PI / 2, Math.PI);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return { geom, pts };
}

/**
 * Partial luminous retinal fundus interior lining the posterior inner chamber of the eyeball,
 * using distortion-free azimuthal UVs centered on the Macula / Fovea at (0.5, 0.5).
 */
function buildRetinaArcLathe(radiusScale = 0.940, segs = 56, arcSteps = 34) {
  const c = 0.40;
  const R = 0.60;
  const yMax = 2.52 * radiusScale;
  const thetaMax = 1.24; // ~71° from posterior pole to ora serrata

  const pts = [];
  for (let i = 0; i <= arcSteps; i += 1) {
    const t = i / arcSteps;
    const theta = thetaMax * (1 - t);
    const xNorm = c + R * Math.cos(theta);
    const rWorld = Math.max(0, yMax * Math.sin(theta));
    pts.push(new THREE.Vector2(rWorld, xNorm * L_REF_WORLD));
  }

  const geom = new THREE.LatheGeometry(pts, segs, Math.PI / 2, Math.PI);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();

  // Assign distortion-free azimuthal fundus UVs centered at posterior pole (Macula / Fovea)
  const posAttr = geom.attributes.position;
  const uvAttr = geom.attributes.uv;
  for (let k = 0; k < posAttr.count; k += 1) {
    const vx = posAttr.getX(k);
    const vy = posAttr.getY(k);
    const vz = posAttr.getZ(k);
    const r = Math.hypot(vy, vz);
    const cosTheta = clamp((vx / L_REF_WORLD - c) / R, -1, 1);
    const theta = Math.acos(cosTheta);
    const rho = 0.48 * (theta / thetaMax);
    if (r < 1e-5) {
      uvAttr.setXY(k, 0.5, 0.5);
    } else {
      uvAttr.setXY(k, 0.5 + rho * (vz / r), 0.5 + rho * (vy / r));
    }
  }
  uvAttr.needsUpdate = true;

  return { geom, pts };
}

/**
 * Solid flat anatomical cross-section ribbon bridging two concentric wall profiles at z = zPos.
 */
function buildCutWallRibbon(outerPts, innerPts, zPos, material) {
  const n = Math.min(outerPts.length, innerPts.length);
  const positions = [];
  const normals = [];
  const indices = [];

  const appendHalf = (signY) => {
    const base = positions.length / 3;
    for (let i = 0; i < n; i += 1) {
      positions.push(outerPts[i].y, signY * outerPts[i].x, zPos);
      normals.push(0, 0, 1);
      positions.push(innerPts[i].y, signY * innerPts[i].x, zPos);
      normals.push(0, 0, 1);
    }
    for (let i = 0; i < n - 1; i += 1) {
      const a = base + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (signY > 0) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  };

  appendHalf(1);
  appendHalf(-1);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return new THREE.Mesh(geom, material);
}

/**
 * Cross-section rim curve lying cleanly in the XY cutaway plane (z = 0) from top to bottom.
 */
function buildCutRimTube(pts, tubeRadius, color, emissive = 0x000000, emissiveIntensity = 0, clearcoat = 0.25) {
  const upper = [];
  for (let i = 0; i < pts.length; i += 1) {
    upper.push(new THREE.Vector3(pts[i].y, pts[i].x, 0.004));
  }
  const lower = [];
  for (let i = pts.length - 2; i >= 0; i -= 1) {
    lower.push(new THREE.Vector3(pts[i].y, -pts[i].x, 0.004));
  }
  const curve = new THREE.CatmullRomCurve3(upper.concat(lower));
  const geom = new THREE.TubeGeometry(curve, 76, tubeRadius, 12, false);
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat,
    clearcoatRoughness: 0.22,
  });
  return new THREE.Mesh(geom, mat);
}

/**
 * Organic slightly-curved tapered optic nerve sheath mesh with clean longitudinal UVs.
 */
function buildOrganicOpticNerveGeometry() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, -0.49, -0.33),
    new THREE.Vector3(0.46, -0.55, -0.35),
    new THREE.Vector3(1.12, -0.68, -0.37),
    new THREE.Vector3(1.74, -0.84, -0.40),
  ]);

  const tubularSegs = 28;
  const radialSegs = 22;
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const positions = [];
  const uvs = [];
  const indices = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i += 1) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    n.copy(frames.normals[i]);
    b.copy(frames.binormals[i]);

    // Gentle anatomical flare at scleral dural collar, tapering gracefully posteriorly
    const collarFlare = 0.13 * Math.exp(-t * t * 34);
    const radius = 0.32 - 0.03 * t + collarFlare;

    for (let j = 0; j <= radialSegs; j += 1) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const vx = p.x + radius * (cosT * n.x + sinT * b.x);
      const vy = p.y + radius * (cosT * n.y + sinT * b.y);
      const vz = p.z + radius * (cosT * n.z + sinT * b.z);
      positions.push(vx, vy, vz);
      uvs.push(t, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i += 1) {
    for (let j = 0; j < radialSegs; j += 1) {
      const a = i * stride + j;
      const bIdx = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Outward-facing winding: (d - a) x (bIdx - a) points along +radial
      indices.push(a, d, bIdx, bIdx, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const endPoint = curve.getPointAt(1.0);
  const endTangent = curve.getTangentAt(1.0);
  return { geom, endPoint, endTangent };
}

/**
 * Transparent anterior Cornea dome curving from the limbus (x = -0.27) forward to x = -1.07.
 */
function buildCorneaDome() {
  const pts = [];
  const steps = 26;
  const rRim = 1.54;
  const xRim = -0.27;
  const bulge = 0.80;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = (t * Math.PI) / 2;
    const r = rRim * Math.cos(angle);
    const x = xRim - bulge * Math.sin(angle);
    pts.push(new THREE.Vector2(r, x));
  }
  const geom = new THREE.LatheGeometry(pts, 52, Math.PI / 2, Math.PI);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return { geom, pts };
}

/**
 * Build a smooth biconvex or biconcave spherical glass lens profile aligned along the X axis.
 */
function buildGlassLensGeometry(radius, centerThickness, edgeThickness, segs = 48, radialSteps = 18) {
  const pts = [];
  const halfC = centerThickness / 2;
  const halfE = edgeThickness / 2;

  // Front face (-X): center (r=0) -> rim (r=radius)
  for (let i = 0; i <= radialSteps; i += 1) {
    const u = i / radialSteps;
    const r = radius * u;
    const x = -(halfC + (halfE - halfC) * u * u);
    pts.push(new THREE.Vector2(r, x));
  }
  // Back face (+X): rim (r=radius) -> center (r=0)
  for (let i = radialSteps; i >= 0; i -= 1) {
    const u = i / radialSteps;
    const r = radius * u;
    const x = +(halfC + (halfE - halfC) * u * u);
    pts.push(new THREE.Vector2(r, x));
  }

  const geom = new THREE.LatheGeometry(pts, segs);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Thin glowing outline loop tracing the biconvex crystalline lens profile in the z = 0 cut plane.
 */
function buildLensCutProfileTube(radius, centerThickness, edgeThickness, tubeRadius = 0.018) {
  const pts = [];
  const halfC = centerThickness / 2;
  const halfE = edgeThickness / 2;
  const steps = 16;

  // Front curve from bottom (-r) to top (+r)
  for (let i = -steps; i <= steps; i += 1) {
    const u = i / steps;
    const y = radius * u;
    const x = -(halfC + (halfE - halfC) * u * u);
    pts.push(new THREE.Vector3(x, y, 0.012));
  }
  // Back curve from top (+r) to bottom (-r)
  for (let i = steps; i >= -steps; i -= 1) {
    const u = i / steps;
    const y = radius * u;
    const x = +(halfC + (halfE - halfC) * u * u);
    pts.push(new THREE.Vector3(x, y, 0.012));
  }

  const curve = new THREE.CatmullRomCurve3(pts, true);
  return new THREE.TubeGeometry(curve, 64, tubeRadius, 8, true);
}

function createSpectacleLensMesh(type, focalCm) {
  const powerAbs = clamp(100 / Math.max(10, focalCm), 0.8, 10.0);
  const strength = clamp(powerAbs / 8.0, 0.2, 1.0);
  const isConvex = type === 'convex';
  const cThick = isConvex ? 0.14 + 0.28 * strength : 0.08;
  const eThick = isConvex ? 0.06 : 0.14 + 0.30 * strength;
  return buildGlassLensGeometry(R_SPEC_FRAME - 0.04, cThick, eThick, 48, 18);
}

/**
 * Reusable dynamic volumetric light-cone quad mesh (zero per-update allocations).
 */
function createLightConeMesh(texture, colorHex, baseOpacity = 0.12) {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(12); // 4 vertices * 3 coords
  const uvs = new Float32Array([0, 1, 0, 0, 1, 1, 1, 0]);
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex([0, 1, 2, 1, 3, 2]);

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    color: colorHex,
    transparent: true,
    opacity: baseOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;

  mesh.setQuad = (tl, bl, tr, br, hex = null, opacity = null) => {
    const pos = geom.attributes.position;
    pos.setXYZ(0, tl.x, tl.y, tl.z);
    pos.setXYZ(1, bl.x, bl.y, bl.z);
    pos.setXYZ(2, tr.x, tr.y, tr.z);
    pos.setXYZ(3, br.x, br.y, br.z);
    pos.needsUpdate = true;
    if (hex !== null) mat.color.setHex(hex);
    if (opacity !== null) mat.opacity = opacity;
    mesh.visible = true;
  };

  return mesh;
}

/**
 * Glowing 3D optical-axis marker pin (for Far Point, Near Point, and Virtual Image by Lens).
 * Origin (0, 0, 0) anchors cleanly on the optical axis; stem & diamond head extend along dirSign (+1 or -1).
 */
function createGlowingAxisPin({
  primaryHex,
  accentHex,
  dirSign = -1,
  dashedStem = false,
  stemLen = 0.98,
  pulseTex,
}) {
  const group = new THREE.Group();

  // Luminous core dot on the optical axis
  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  );
  coreMesh.renderOrder = 20;
  group.add(coreMesh);

  // Breathing additive glow halo around axis node
  const haloMat = new THREE.SpriteMaterial({
    map: pulseTex,
    color: primaryHex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });
  const haloSprite = new THREE.Sprite(haloMat);
  haloSprite.scale.set(0.52, 0.52, 1);
  haloSprite.renderOrder = 19;
  group.add(haloSprite);

  // Crisp precision axis ring facing +Z (reads sharply in both 3D and 2D side views)
  const axisRingMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const axisRing = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.155, 28), axisRingMat);
  axisRing.position.z = 0.015;
  axisRing.renderOrder = 20;
  group.add(axisRing);

  // Vertical pin stem (solid luminous glow bar for Far/Near Point, dashed stem for Virtual Image)
  let stemMat = null;
  let stemGlowMat = null;
  if (dashedStem) {
    const dashedLine = createDashedLine(
      new THREE.Vector3(0, 0, 0.014),
      new THREE.Vector3(0, dirSign * stemLen, 0.014),
      primaryHex,
      0.11,
      0.075,
      0.95
    );
    dashedLine.renderOrder = 18;
    stemMat = dashedLine.material;
    group.add(dashedLine);
  } else {
    stemMat = new THREE.MeshBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });
    const stemCore = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, stemLen, 10), stemMat);
    stemCore.position.y = dirSign * (stemLen * 0.5);
    stemCore.renderOrder = 18;

    stemGlowMat = new THREE.MeshBasicMaterial({
      color: primaryHex,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const stemGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, stemLen, 10), stemGlowMat);
    stemGlow.position.y = dirSign * (stemLen * 0.5);
    stemGlow.renderOrder = 17;
    group.add(stemGlow, stemCore);
  }

  // Faceted glowing diamond pin head + accent halo ring
  const headMat = new THREE.MeshBasicMaterial({
    color: primaryHex,
    transparent: dashedStem,
    opacity: dashedStem ? 0.78 : 1.0,
    toneMapped: false,
  });
  const headMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.125, 0), headMat);
  headMesh.scale.set(0.84, 1.18, 0.84);
  headMesh.position.set(0, dirSign * (stemLen + 0.04), 0.012);
  headMesh.renderOrder = 21;
  group.add(headMesh);

  const headRingMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const headRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 8, 24), headRingMat);
  headRing.position.set(0, dirSign * (stemLen + 0.04), 0.016);
  headRing.renderOrder = 21;
  group.add(headRing);

  const setTheme = (nextPrimary, nextAccent) => {
    haloMat.color.setHex(nextPrimary);
    axisRingMat.color.setHex(nextAccent);
    if (stemMat) stemMat.color.setHex(nextPrimary);
    if (stemGlowMat) stemGlowMat.color.setHex(nextPrimary);
    headMat.color.setHex(nextPrimary);
    headRingMat.color.setHex(nextAccent);
  };

  return { group, haloSprite, axisRing, headMesh, setTheme };
}

/**
 * Helper to orient a unit-length cylinder mesh cleanly between two 3D points.
 */
const _cylUp = new THREE.Vector3(0, 1, 0);
const _cylDir = new THREE.Vector3();
function orientUnitFiber(mesh, p1, p2, radius) {
  _cylDir.subVectors(p2, p1);
  const len = _cylDir.length();
  if (len < 1e-4) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.position.copy(p1).addScaledVector(_cylDir, 0.5);
  _cylDir.normalize();
  mesh.quaternion.setFromUnitVectors(_cylUp, _cylDir);
  mesh.scale.set(radius, len, radius);
}

/**
 * Build a sculpted anatomical ciliary body muscular wedge (upper or lower cross-section cushion).
 */
function buildCiliaryWedgeGeometry(signY) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.20, signY * 1.48);
  shape.quadraticCurveTo(-0.06, signY * 1.24, 0.08, signY * 1.24);
  shape.quadraticCurveTo(0.24, signY * 1.38, 0.40, signY * 1.62);
  shape.quadraticCurveTo(0.10, signY * 1.64, -0.20, signY * 1.48);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.022,
    bevelSegments: 4,
    curveSegments: 16,
  });
  geom.translate(0, 0, -0.11);
  return geom;
}

/**
 * Draw the inverted Snellen eye-chart 'E' / 'F' preview onto the live retina canvas.
 * Preserves exact physical blur math while enriching the ophthalmoscopic fundus backdrop.
 */
function drawRetinaPreview(ctx, w, h, res) {
  ctx.save();
  ctx.filter = 'none';

  // Rich warm ophthalmoscopic fundus radial backdrop
  const bg = ctx.createRadialGradient(w * 0.48, h * 0.5, 6, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0.0, '#591b1e');
  bg.addColorStop(0.38, '#381117');
  bg.addColorStop(0.74, '#1d0910');
  bg.addColorStop(1.0, '#0c0408');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Delicate pale optic disc glow & translucent retinal vessels arching around the fovea
  const odX = w * 0.85;
  const odY = h * 0.56;
  const odGrad = ctx.createRadialGradient(odX, odY, 1, odX, odY, 20);
  odGrad.addColorStop(0.0, 'rgba(254, 240, 185, 0.30)');
  odGrad.addColorStop(0.55, 'rgba(245, 158, 11, 0.14)');
  odGrad.addColorStop(1.0, 'rgba(245, 158, 11, 0.0)');
  ctx.fillStyle = odGrad;
  ctx.beginPath();
  ctx.arc(odX, odY, 20, 0, Math.PI * 2);
  ctx.fill();

  const drawFundusArc = (pts, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
      const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
  };

  // Superior & inferior translucent retinal vessel arcades framing the fovea
  drawFundusArc(
    [[odX, odY], [w * 0.72, h * 0.24], [w * 0.44, h * 0.15], [w * 0.16, h * 0.30]],
    1.7,
    'rgba(190, 32, 48, 0.26)'
  );
  drawFundusArc(
    [[w * 0.56, h * 0.17], [w * 0.38, h * 0.08], [w * 0.22, h * 0.14]],
    1.0,
    'rgba(190, 32, 48, 0.18)'
  );
  drawFundusArc(
    [[odX, odY], [w * 0.70, h * 0.80], [w * 0.42, h * 0.87], [w * 0.14, h * 0.72]],
    1.6,
    'rgba(153, 27, 42, 0.24)'
  );
  drawFundusArc(
    [[w * 0.54, h * 0.84], [w * 0.34, h * 0.93], [w * 0.18, h * 0.88]],
    0.95,
    'rgba(153, 27, 42, 0.16)'
  );
  drawFundusArc(
    [[odX, odY], [w * 0.92, h * 0.32], [w * 0.98, h * 0.18]],
    1.1,
    'rgba(180, 32, 46, 0.18)'
  );

  // Subtle golden fovea target rings & precision hairline reticle
  const foveaRingR = Math.min(w, h) * 0.36;
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, foveaRingR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.14)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(w / 2, 10);
  ctx.lineTo(w / 2, h - 10);
  ctx.moveTo(14, h / 2);
  ctx.lineTo(w - 14, h / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Render the inverted eye-chart glyphs ('E' and smaller 'F') with crisp warm optical glow
  const drawGlyphs = (targetCtx) => {
    targetCtx.save();
    targetCtx.translate(w / 2, h / 2 - 4);
    targetCtx.rotate(Math.PI);
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.shadowColor = res.isSharp ? 'rgba(254, 240, 138, 0.65)' : 'rgba(251, 191, 36, 0.42)';
    targetCtx.shadowBlur = res.isSharp ? 10 : 6;

    targetCtx.fillStyle = '#fffbeb';
    targetCtx.font = "800 72px 'JetBrains Mono', 'Inter', monospace";
    targetCtx.fillText('E', -22, 0);

    targetCtx.font = "800 54px 'JetBrains Mono', 'Inter', monospace";
    targetCtx.fillStyle = '#fde68a';
    targetCtx.fillText('F', 30, 8);

    // Subtle chart bar beneath (appears above when inverted)
    targetCtx.shadowBlur = 4;
    targetCtx.fillStyle = 'rgba(253, 230, 138, 0.72)';
    targetCtx.fillRect(-44, 42, 88, 3);
    targetCtx.restore();
  };

  if (res.isAstig) {
    // Directional smear reflecting separate vertical Y vs horizontal Z meridian blurs
    const blurY = Math.min(11, res.blurMmY * 22);
    const blurZ = Math.min(11, res.blurMmZ * 22);
    const maxB = Math.max(blurY, blurZ);
    const baseBlur = Math.min(4.5, Math.min(blurY, blurZ) * 14);
    const spreadY = blurY * 1.45;
    const spreadZ = blurZ * 1.45;
    const samples = maxB > 0.35 ? 9 : 1;

    ctx.filter = baseBlur > 0.15 ? `blur(${baseBlur.toFixed(1)}px)` : 'none';
    for (let i = 0; i < samples; i += 1) {
      const f = samples === 1 ? 0 : (i / (samples - 1)) * 2 - 1;
      ctx.save();
      ctx.globalAlpha = 1 / samples + 0.18;
      ctx.translate(f * spreadZ, f * spreadY);
      drawGlyphs(ctx);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else {
    const blurPx = Math.min(14, res.blurMm * 28);
    ctx.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(1)}px)` : 'none';
    drawGlyphs(ctx);
  }

  ctx.filter = 'none';

  // Soft ophthalmoscopic inner edge vignette
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.40, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(4, 2, 6, 0.52)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Crisp subtle top label badge on canvas
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = res.isSharp ? 'rgba(52, 211, 153, 0.94)' : 'rgba(251, 191, 36, 0.94)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('RETINA · INVERTED 180°', 8, 7);

  ctx.restore();
}

// ─── Experiment Module Definition ────────────────────────────────────
const eyeDefectsExperiment = {
  id: 'eyeDefects',
  hideOpticalBench: true,
  sceneBackground: 0x070d19,
  title: 'Eye Defects & Corrective Lenses',
  shortTitle: 'Eye Defects',
  formulaPreview: 'P = 1/f (Dioptres)',
  description:
    'Explore myopia, hypermetropia, presbyopia, and astigmatism with an interactive cutaway human eyeball, real dioptre vergence optics, and live retinal blur preview.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [0.95, 3.2, 16.2],
    target3D: [1.35, 2.5, 0],
    view2D: 'side',
    orthoHeight: 10.2,
    target2D: [1.35, 2.5, 0],
  },

  defaultParams: {
    eyeCondition: 'myopia',
    objectMode: 'distant',
    objectDist: 25,
    eyeballLenMm: 26.2,
    lensType: 'none',
    lensFocalCm: 35,
    showFarNearPoints: true,
    showLabels: true,
  },

  controls: [
    {
      key: 'eyeCondition',
      type: 'segmented',
      label: 'Eye Condition',
      options: [
        { label: 'Normal', value: 'normal' },
        { label: 'Myopia', value: 'myopia' },
        { label: 'Hypermetropia', value: 'hypermetropia' },
        { label: 'Presbyopia', value: 'presbyopia' },
        { label: 'Astigmatism', value: 'astigmatism' },
      ],
    },
    {
      key: 'objectMode',
      type: 'segmented',
      label: 'Object Distance',
      options: [
        { label: 'Distant (∞)', value: 'distant' },
        { label: 'Near (25 cm)', value: 'near' },
        { label: 'Custom', value: 'custom' },
      ],
    },
    {
      key: 'objectDist',
      type: 'range',
      label: 'Object Distance u',
      min: 12,
      max: 200,
      step: 1,
      unit: 'cm',
      decimals: 0,
      enabledWhen: (p) => p.objectMode === 'custom',
    },
    {
      key: 'eyeballLenMm',
      type: 'range',
      label: 'Eyeball Length L',
      min: 20.0,
      max: 28.5,
      step: 0.1,
      unit: 'mm',
      decimals: 1,
      hint: 'Normal ≈ 24.0 mm · Too long → Myopia · Too short → Hypermetropia',
    },
    {
      key: 'lensType',
      type: 'segmented',
      label: 'Corrective Lens',
      options: [
        { label: 'None', value: 'none' },
        { label: 'Concave (−)', value: 'concave' },
        { label: 'Convex (+)', value: 'convex' },
      ],
    },
    {
      key: 'lensFocalCm',
      type: 'range',
      label: 'Lens Focal Length |f|',
      min: 10,
      max: 120,
      step: 1,
      unit: 'cm',
      decimals: 0,
      hint: 'Power P = ±100 / |f| dioptres (D)',
      enabledWhen: (p) => p.lensType !== 'none',
    },
    {
      key: 'showFarNearPoints',
      type: 'toggle',
      label: 'Show Far / Near Point & Virtual Image',
      hint: "Shows how the corrective lens forms a virtual image right at the defective eye's Far or Near Point!",
    },
    {
      key: 'showLabels',
      type: 'toggle',
      label: 'Show Labels',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'eyeDefectsRoot';
    scene.add(root);

    // Optical axis centerline
    const axisLine = createDashedLine(
      new THREE.Vector3(-8.2, AXIS_Y, 0),
      new THREE.Vector3(9.4, AXIS_Y, 0),
      0x475569,
      0.28,
      0.20,
      0.52
    );
    root.add(axisLine);

    // ─── Studio Medical-Illustration Lighting Rig ──────────────────────
    const eyeFillLight = new THREE.PointLight(0xfff2e4, 7.5, 22, 1.45);
    eyeFillLight.position.set(1.6, AXIS_Y + 1.5, 5.8);
    root.add(eyeFillLight);

    const opticalRimLight = new THREE.PointLight(0x7dd3fc, 4.2, 16, 1.5);
    opticalRimLight.position.set(-2.8, AXIS_Y + 2.6, 4.2);
    root.add(opticalRimLight);

    const fundusLight = new THREE.PointLight(0xffb84d, 3.0, 9.5, 1.7);
    fundusLight.position.set(2.8, AXIS_Y + 0.1, 0.9);
    root.add(fundusLight);

    // Procedural Textures
    const scleraTex = createScleraTexture();
    const choroidTex = createChoroidTexture();
    const fundusTex = createRetinalFundusTexture();
    const irisTex = createIrisTexture();
    const nerveTex = createOpticNerveTexture();
    const blurTex = createBlurDiscTexture();
    const flareTex = createFocusFlareTexture();
    const pulseTex = createPhotonBeadTexture();
    const coneTex = createLightConeTexture();

    // ─── Eyeball Cutaway Shell (scales smoothly along X behind x = 0) ──
    const eyeShellGroup = new THREE.Group();
    eyeShellGroup.position.set(0, AXIS_Y, 0);
    root.add(eyeShellGroup);

    // 1. Glossy ivory-porcelain Sclera with ultra-delicate surface capillaries
    const scleraData = buildCutawayShellLathe(1.0, 0.0, 56, 36);
    const scleraMat = new THREE.MeshPhysicalMaterial({
      map: scleraTex,
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.02,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      sheen: 0.42,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(0xffe4e6),
      side: THREE.DoubleSide,
    });
    const scleraMesh = new THREE.Mesh(scleraData.geom, scleraMat);
    eyeShellGroup.add(scleraMesh);

    // 2. Rich crimson vascular Choroid middle layer
    const choroidData = buildCutawayShellLathe(0.966, 0.0, 52, 36);
    const choroidMat = new THREE.MeshPhysicalMaterial({
      map: choroidTex,
      color: 0xffffff,
      roughness: 0.46,
      metalness: 0.04,
      clearcoat: 0.28,
      clearcoatRoughness: 0.34,
      side: THREE.DoubleSide,
    });
    const choroidMesh = new THREE.Mesh(choroidData.geom, choroidMat);
    eyeShellGroup.add(choroidMesh);

    // Inner anterior choroid reference profile (same arcSteps = 36 for solid cross-section ribbon)
    const innerWallData = buildCutawayShellLathe(0.940, 0.0, 12, 36);
    innerWallData.geom.dispose(); // Only pts needed for cross-section wall ribbon

    // 3. Rich Procedural Retinal Fundus Interior (distortion-free azimuthal UVs)
    const retinaData = buildRetinaArcLathe(0.940, 56, 34);
    const retinaMat = new THREE.MeshPhysicalMaterial({
      map: fundusTex,
      color: 0xffffff,
      emissive: new THREE.Color(0xffb84d),
      emissiveMap: fundusTex,
      emissiveIntensity: 0.46,
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.38,
      clearcoatRoughness: 0.28,
      side: THREE.DoubleSide,
    });
    const retinaMesh = new THREE.Mesh(retinaData.geom, retinaMat);
    eyeShellGroup.add(retinaMesh);

    // 4. Precision 3-Layer Anatomical Cutaway Cross-Section Wall at z = 0
    const scleraCutWallMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.28,
      metalness: 0.02,
      clearcoat: 0.45,
      side: THREE.DoubleSide,
    });
    const choroidCutWallMat = new THREE.MeshPhysicalMaterial({
      color: 0x9f1239,
      emissive: 0x4c0519,
      emissiveIntensity: 0.35,
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 0.22,
      side: THREE.DoubleSide,
    });
    eyeShellGroup.add(buildCutWallRibbon(scleraData.pts, choroidData.pts, 0.002, scleraCutWallMat));
    eyeShellGroup.add(buildCutWallRibbon(choroidData.pts, innerWallData.pts, 0.004, choroidCutWallMat));

    // Crisp beveled 3-layer cutaway rims along z = 0: porcelain sclera, crimson choroid, golden retina
    eyeShellGroup.add(buildCutRimTube(scleraData.pts, 0.042, 0xf1f5f9, 0x0f172a, 0.04, 0.55));
    eyeShellGroup.add(buildCutRimTube(choroidData.pts, 0.026, 0xbe123c, 0x6b1028, 0.45, 0.25));
    eyeShellGroup.add(buildCutRimTube(retinaData.pts, 0.030, 0xfcd34d, 0xf59e0b, 0.92, 0.35));

    // Subtle luminous vitreous humour chamber tint
    const vitreousMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.05,
      roughness: 0.12,
      metalness: 0.0,
      depthWrite: false,
      side: THREE.BackSide,
    });
    const vitreousMesh = new THREE.Mesh(choroidData.geom.clone(), vitreousMat);
    vitreousMesh.scale.set(0.935, 0.935, 0.935);
    eyeShellGroup.add(vitreousMesh);

    // ─── Organic Pearlescent Optic Nerve Sheath (tracks posterior pole) ─
    const opticNerveGroup = new THREE.Group();
    const { geom: nerveGeom, endPoint: nerveEnd, endTangent: nerveTan } = buildOrganicOpticNerveGeometry();
    const nerveMat = new THREE.MeshPhysicalMaterial({
      map: nerveTex,
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.03,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      sheen: 0.35,
      sheenColor: new THREE.Color(0xfef3c7),
    });
    opticNerveGroup.add(new THREE.Mesh(nerveGeom, nerveMat));

    // Anatomical nerve fascicle end-cap at exit tip
    const nerveCapGroup = new THREE.Group();
    nerveCapGroup.position.copy(nerveEnd);
    nerveCapGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), nerveTan.clone().normalize());

    const outerFascicle = new THREE.Mesh(
      new THREE.CircleGeometry(0.285, 22),
      new THREE.MeshStandardMaterial({ color: 0xe7d6b8, roughness: 0.55, side: THREE.DoubleSide })
    );
    const innerFascicle = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 20),
      new THREE.MeshStandardMaterial({
        color: 0xd9a86c,
        emissive: 0x78350f,
        emissiveIntensity: 0.22,
        roughness: 0.5,
        side: THREE.DoubleSide,
      })
    );
    innerFascicle.position.z = 0.004;
    const centralArtery = new THREE.Mesh(
      new THREE.CircleGeometry(0.036, 12),
      new THREE.MeshBasicMaterial({ color: 0xdc2626, side: THREE.DoubleSide })
    );
    centralArtery.position.set(0.025, 0.015, 0.008);
    const centralVein = new THREE.Mesh(
      new THREE.CircleGeometry(0.032, 12),
      new THREE.MeshBasicMaterial({ color: 0x7f1d1d, side: THREE.DoubleSide })
    );
    centralVein.position.set(-0.028, -0.018, 0.008);

    nerveCapGroup.add(outerFascicle, innerFascicle, centralArtery, centralVein);
    opticNerveGroup.add(nerveCapGroup);
    opticNerveGroup.position.set(L_REF_WORLD * 0.984, AXIS_Y, 0);
    root.add(opticNerveGroup);

    // ─── Crystal-Clear Fresnel Cornea Dome ─────────────────────────────
    const { geom: corneaGeom, pts: corneaPts } = buildCorneaDome();
    const corneaMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.22,
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      ior: 1.376,
      reflectivity: 0.95,
      envMapIntensity: 1.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const corneaMesh = new THREE.Mesh(corneaGeom, corneaMat);
    corneaMesh.position.set(0, AXIS_Y, 0);
    corneaMesh.renderOrder = 10;
    root.add(corneaMesh);

    // Subtle Fresnel cyan rim glow shell over the cornea dome
    const corneaFresnelMat = createFresnelGlowMaterial(0x67e8f9, 0.72, 2.6);
    const corneaFresnelMesh = new THREE.Mesh(corneaGeom.clone(), corneaFresnelMat);
    corneaFresnelMesh.position.set(0, AXIS_Y, 0);
    corneaFresnelMesh.renderOrder = 11;
    root.add(corneaFresnelMesh);

    // Crisp translucent glass cross-section arch rim along z = 0
    const corneaRimCurvePts = [];
    for (let i = 0; i < corneaPts.length; i += 1) {
      corneaRimCurvePts.push(new THREE.Vector3(corneaPts[i].y, corneaPts[i].x, 0.01));
    }
    for (let i = corneaPts.length - 2; i >= 0; i -= 1) {
      corneaRimCurvePts.push(new THREE.Vector3(corneaPts[i].y, -corneaPts[i].x, 0.01));
    }
    const corneaRimGeom = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(corneaRimCurvePts),
      64,
      0.024,
      10,
      false
    );
    const corneaRimMesh = new THREE.Mesh(
      corneaRimGeom,
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.78,
        transparent: true,
        opacity: 0.72,
        roughness: 0.08,
        clearcoat: 1.0,
      })
    );
    corneaRimMesh.position.set(0, AXIS_Y, 0);
    root.add(corneaRimMesh);

    // Subtle pearlescent limbus transition collar joining cornea to sclera
    const limbusCollar = new THREE.Mesh(
      new THREE.TorusGeometry(1.54, 0.036, 12, 48, Math.PI),
      new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        roughness: 0.25,
        clearcoat: 0.6,
      })
    );
    limbusCollar.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    limbusCollar.position.set(-0.27, AXIS_Y, 0);
    root.add(limbusCollar);

    // ─── Detailed Sapphire-Blue & Amber-Flecked Iris ───────────────────
    const irisGroup = new THREE.Group();
    irisGroup.position.set(-0.36, AXIS_Y, 0);
    root.add(irisGroup);

    // Textured half-annulus iris sheet facing forward (-X), cleanly open toward +Z
    const irisDiscGeom = new THREE.RingGeometry(0.64, 1.48, 56, 4, -Math.PI / 2, Math.PI);
    const irisDiscMat = new THREE.MeshPhysicalMaterial({
      map: irisTex,
      color: 0xffffff,
      emissive: 0x0369a1,
      emissiveIntensity: 0.18,
      roughness: 0.32,
      metalness: 0.08,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      side: THREE.DoubleSide,
    });
    const irisDiscMesh = new THREE.Mesh(irisDiscGeom, irisDiscMat);
    irisDiscMesh.rotation.y = Math.PI / 2;
    irisGroup.add(irisDiscMesh);

    // Sculpted upper & lower anatomical iris cutaway leaves at z = 0
    const irisLeafMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.30,
      roughness: 0.30,
      metalness: 0.12,
      clearcoat: 0.55,
    });
    const irisPigmentMat = new THREE.MeshStandardMaterial({
      color: 0x1e1b2e,
      roughness: 0.65,
    });
    const irisGoldTipMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xb45309,
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });

    const irisLeafGeom = new THREE.CapsuleGeometry(0.056, 0.72, 8, 14);
    const irisPigmentGeom = new THREE.CapsuleGeometry(0.026, 0.70, 6, 10);
    const irisTipGeom = new THREE.SphereGeometry(0.052, 12, 10);

    for (const signY of [1, -1]) {
      const leaf = new THREE.Mesh(irisLeafGeom, irisLeafMat);
      leaf.position.set(0, signY * 1.06, 0.015);
      leaf.rotation.z = signY * -0.06;
      irisGroup.add(leaf);

      const pigment = new THREE.Mesh(irisPigmentGeom, irisPigmentMat);
      pigment.position.set(0.042, signY * 1.06, 0.015);
      pigment.rotation.z = signY * -0.06;
      irisGroup.add(pigment);

      const goldTip = new THREE.Mesh(irisTipGeom, irisGoldTipMat);
      goldTip.position.set(-0.012, signY * 0.66, 0.015);
      irisGroup.add(goldTip);
    }

    // Subtle glowing pupil rim arch around back semicircle
    const pupilRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.64, 0.022, 10, 40, Math.PI),
      irisGoldTipMat
    );
    pupilRim.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    irisGroup.add(pupilRim);

    // ─── Sculpted Muscular Ciliary Body & Shimmering Zonule Fibers ─────
    const ciliaryGroup = new THREE.Group();
    ciliaryGroup.position.set(X_EYE_LENS, AXIS_Y, 0);
    root.add(ciliaryGroup);

    const ciliaryMat = new THREE.MeshPhysicalMaterial({
      color: 0x881337,
      emissive: 0x4c0519,
      emissiveIntensity: 0.40,
      roughness: 0.38,
      metalness: 0.05,
      clearcoat: 0.38,
      clearcoatRoughness: 0.25,
    });
    const ciliaryProcessMat = new THREE.MeshPhysicalMaterial({
      color: 0xbe123c,
      emissive: 0x5c0b22,
      emissiveIntensity: 0.45,
      roughness: 0.34,
      clearcoat: 0.42,
    });

    // Back-half muscular ciliary ring
    const ciliaryRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.15, 16, 44, Math.PI),
      ciliaryMat
    );
    ciliaryRing.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    ciliaryRing.position.set(0.04, 0, 0);
    ciliaryGroup.add(ciliaryRing);

    // Pleated radial ciliary process ridges facing inward toward the lens
    const procGeom = new THREE.CapsuleGeometry(0.042, 0.16, 6, 10);
    const ciliaryProcesses = [];
    const numProcesses = 15;
    for (let i = 0; i < numProcesses; i += 1) {
      const t = i / (numProcesses - 1);
      const phi = -Math.PI / 2 + t * Math.PI; // -π/2 (bottom) -> 0 (back) -> +π/2 (top)
      const proc = new THREE.Mesh(procGeom, ciliaryProcessMat);
      proc.userData.phi = phi;
      ciliaryProcesses.push(proc);
      ciliaryGroup.add(proc);
    }

    // Upper & lower cross-section muscular ciliary wedges right at z = 0
    const cilWedgeTop = new THREE.Mesh(buildCiliaryWedgeGeometry(1), ciliaryMat);
    const cilWedgeBot = new THREE.Mesh(buildCiliaryWedgeGeometry(-1), ciliaryMat);
    ciliaryGroup.add(cilWedgeTop, cilWedgeBot);

    // Shimmering Suspensory Ligaments (Zonules) dynamically spanning ciliary body <-> lens equator
    const zonuleMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const zonuleUnitGeom = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
    const zonuleFibers = [];

    // Upper & lower cross-section criss-cross zonule fans (visible clearly in 3D & 2D side views)
    const fanOffsets = [
      { cilX: -0.10, lensX: -0.07, z: 0.015 },
      { cilX: -0.04, lensX: 0.02, z: -0.01 },
      { cilX: 0.02, lensX: -0.02, z: 0.01 },
      { cilX: 0.08, lensX: 0.07, z: -0.015 },
      { cilX: 0.14, lensX: 0.04, z: 0.005 },
    ];
    for (const signY of [1, -1]) {
      for (const f of fanOffsets) {
        const mesh = new THREE.Mesh(zonuleUnitGeom, zonuleMat);
        mesh.userData = {
          kind: 'fan',
          signY,
          cilX: f.cilX,
          lensX: f.lensX,
          z: f.z,
          radius: 0.0105,
        };
        zonuleFibers.push(mesh);
        ciliaryGroup.add(mesh);
      }
    }

    // Back-half radial zonule filaments around the lens equator
    const radialZonuleCount = 11;
    for (let i = 1; i < radialZonuleCount - 1; i += 1) {
      const phi = -Math.PI / 2 + (i / (radialZonuleCount - 1)) * Math.PI;
      const mesh = new THREE.Mesh(zonuleUnitGeom, zonuleMat);
      mesh.userData = {
        kind: 'radial',
        phi,
        xOff: (i % 2 === 0 ? 1 : -1) * 0.04,
        radius: 0.009,
      };
      zonuleFibers.push(mesh);
      ciliaryGroup.add(mesh);
    }

    // ─── Glossy Transmissive Crystalline Lens (Accommodation-Animated) ─
    const eyeLensGroup = new THREE.Group();
    eyeLensGroup.position.set(X_EYE_LENS, AXIS_Y, 0);
    root.add(eyeLensGroup);

    const eyeLensGeom = buildGlassLensGeometry(0.95, 0.42, 0.09, 44, 16);
    const eyeLensMat = new THREE.MeshPhysicalMaterial({
      color: 0xdcf4ff,
      transparent: true,
      opacity: 0.44,
      roughness: 0.04,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.42,
      reflectivity: 0.95,
      envMapIntensity: 1.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const eyeLensMesh = new THREE.Mesh(eyeLensGeom, eyeLensMat);
    eyeLensMesh.renderOrder = 11;
    eyeLensGroup.add(eyeLensMesh);

    // Cyan rim refraction Fresnel shell on the crystalline lens
    const eyeLensFresnelMat = createFresnelGlowMaterial(0x7dd3fc, 0.78, 2.3);
    const eyeLensFresnel = new THREE.Mesh(eyeLensGeom.clone(), eyeLensFresnelMat);
    eyeLensFresnel.renderOrder = 12;
    eyeLensGroup.add(eyeLensFresnel);

    // Crisp luminous cyan capsule profile tube in the z = 0 cut plane (bulges with lens!)
    const eyeLensProfileTube = new THREE.Mesh(
      buildLensCutProfileTube(0.95, 0.42, 0.09, 0.018),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    eyeLensGroup.add(eyeLensProfileTube);

    const eyeLensRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.020, 10, 44, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.55 })
    );
    eyeLensRim.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    eyeLensGroup.add(eyeLensRim);

    // ─── Designer Brushed-Titanium Corrective Spectacle Lens (x = -1.65) ─
    const specGroup = new THREE.Group();
    specGroup.position.set(X_SPEC, AXIS_Y, 0);
    specGroup.visible = false;
    root.add(specGroup);

    const specGlassMat = new THREE.MeshPhysicalMaterial({
      color: COLORS.glassSpec,
      transparent: true,
      opacity: 0.36,
      roughness: 0.03,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      ior: 1.52,
      reflectivity: 0.95,
      iridescence: 0.90,
      iridescenceIOR: 1.33,
      iridescenceThicknessRange: [190, 460],
      envMapIntensity: 1.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const specGlassMesh = new THREE.Mesh(createSpectacleLensMesh('concave', 35), specGlassMat);
    specGlassMesh.renderOrder = 12;
    specGroup.add(specGlassMesh);

    // Subtle cyan/violet anti-reflective edge sheen ring inside frame groove
    const specArSheenMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const specArRing = new THREE.Mesh(new THREE.TorusGeometry(R_SPEC_FRAME - 0.045, 0.018, 10, 64), specArSheenMat);
    specArRing.rotation.y = Math.PI / 2;
    specGroup.add(specArRing);

    // Sleek machined brushed-titanium eyeglass rim with twin polished chrome bevel rings
    const titaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      roughness: 0.22,
      metalness: 0.92,
      clearcoat: 0.38,
      clearcoatRoughness: 0.18,
    });
    const chromeMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      roughness: 0.12,
      metalness: 0.96,
      clearcoat: 0.5,
    });
    const specFrameRing = new THREE.Mesh(new THREE.TorusGeometry(R_SPEC_FRAME, 0.046, 18, 64), titaniumMat);
    specFrameRing.rotation.y = Math.PI / 2;
    specGroup.add(specFrameRing);

    const specBevelFront = new THREE.Mesh(new THREE.TorusGeometry(R_SPEC_FRAME + 0.015, 0.014, 10, 64), chromeMat);
    specBevelFront.rotation.y = Math.PI / 2;
    specBevelFront.position.x = -0.032;
    const specBevelBack = new THREE.Mesh(new THREE.TorusGeometry(R_SPEC_FRAME + 0.015, 0.014, 10, 64), chromeMat);
    specBevelBack.rotation.y = Math.PI / 2;
    specBevelBack.position.x = 0.032;
    specGroup.add(specBevelFront, specBevelBack);

    // Sculpted silver nose-bridge arch & frosted silicone nose pad on -Z side
    const bridgeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.18, -R_SPEC_FRAME - 0.01),
      new THREE.Vector3(-0.08, 0.26, -R_SPEC_FRAME - 0.22),
      new THREE.Vector3(-0.02, 0.22, -R_SPEC_FRAME - 0.42),
    ]);
    const noseBridge = new THREE.Mesh(new THREE.TubeGeometry(bridgeCurve, 14, 0.028, 10, false), chromeMat);
    specGroup.add(noseBridge);

    const padArm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), chromeMat);
    padArm.position.set(0.08, -0.06, -R_SPEC_FRAME - 0.06);
    padArm.rotation.z = -0.5;
    const nosePad = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.042, 0.12, 6, 10),
      new THREE.MeshPhysicalMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.55,
        roughness: 0.22,
        clearcoat: 0.4,
      })
    );
    nosePad.position.set(0.16, -0.14, -R_SPEC_FRAME - 0.08);
    nosePad.rotation.z = 0.25;
    specGroup.add(padArm, nosePad);

    // Precision temple endpiece lug, hinge barrel & compact brushed-titanium temple arm stub (+Z edge)
    const endpieceLug = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.12), titaniumMat);
    endpieceLug.position.set(0.04, 0.36, R_SPEC_FRAME + 0.03);
    const hingeBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.13, 12), chromeMat);
    hingeBarrel.position.set(0.12, 0.36, R_SPEC_FRAME + 0.06);
    const templeArmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.12, 0.36, R_SPEC_FRAME + 0.06),
      new THREE.Vector3(0.55, 0.40, R_SPEC_FRAME + 0.10),
      new THREE.Vector3(1.05, 0.42, R_SPEC_FRAME + 0.12),
    ]);
    const templeArm = new THREE.Mesh(new THREE.TubeGeometry(templeArmCurve, 12, 0.024, 10, false), titaniumMat);
    specGroup.add(endpieceLug, hingeBarrel, templeArm);

    // ─── Macula / Fovea Target & Retinal Caustic Blur Disc ─────────────
    const foveaGroup = new THREE.Group();
    const foveaCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false })
    );
    const foveaRing = new THREE.Mesh(
      new THREE.RingGeometry(0.085, 0.125, 28),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    foveaRing.rotation.y = Math.PI / 2;
    foveaGroup.add(foveaCore, foveaRing);
    root.add(foveaGroup);

    const blurDiscMat = new THREE.MeshBasicMaterial({
      map: blurTex,
      color: COLORS.focusMiss,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 36), blurDiscMat);
    blurDisc.rotation.y = Math.PI / 2;
    blurDisc.renderOrder = 16;
    root.add(blurDisc);

    // Subtle glowing side-view retinal caustic strip so blur height reads clearly even in pure 2D side view
    const blurEdgeMat = new THREE.MeshBasicMaterial({
      map: blurTex,
      color: COLORS.focusMiss,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const blurEdgeStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 2), blurEdgeMat);
    blurEdgeStrip.renderOrder = 17;
    root.add(blurEdgeStrip);

    // ─── Glowing Focal Star Flares & Core Markers ──────────────────────
    const focusDotY = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
    );
    focusDotY.renderOrder = 21;
    root.add(focusDotY);

    const focusFlareYMat = new THREE.SpriteMaterial({
      map: flareTex,
      color: COLORS.focusMiss,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    const focusFlareY = new THREE.Sprite(focusFlareYMat);
    focusFlareY.scale.set(0.75, 0.75, 1);
    focusFlareY.renderOrder = 22;
    root.add(focusFlareY);

    const focusDotZ = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false })
    );
    focusDotZ.renderOrder = 21;
    focusDotZ.visible = false;
    root.add(focusDotZ);

    const focusFlareZMat = new THREE.SpriteMaterial({
      map: flareTex,
      color: COLORS.focusZ,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    const focusFlareZ = new THREE.Sprite(focusFlareZMat);
    focusFlareZ.scale.set(0.62, 0.62, 1);
    focusFlareZ.renderOrder = 22;
    focusFlareZ.visible = false;
    root.add(focusFlareZ);

    // Thin vertical/horizontal focal line markers in Astigmatism mode
    const focalLineY = createLaserRay(COLORS.rayY, 0.025, 0.058);
    focalLineY.visible = false;
    root.add(focalLineY);
    const focalLineZ = createLaserRay(COLORS.rayZ, 0.025, 0.058);
    focalLineZ.visible = false;
    root.add(focalLineZ);

    // Incoming glowing object arrow shown for Near / Custom object distances
    const objArrowGroup = new THREE.Group();
    const objStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.15, 12),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, toneMapped: false })
    );
    objStem.position.y = 0.575;
    const objHead = new THREE.Mesh(
      new THREE.ConeGeometry(0.125, 0.30, 14),
      new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false })
    );
    objHead.position.y = 1.25;
    const objGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: pulseTex,
        color: 0xfde047,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    objGlow.position.y = 1.28;
    objGlow.scale.set(0.45, 0.45, 1);
    objArrowGroup.add(objStem, objHead, objGlow);
    objArrowGroup.position.set(X_RAY_START + 0.15, AXIS_Y, 0);
    objArrowGroup.visible = false;
    root.add(objArrowGroup);

    // ─── Volumetric Light-Cone Fill Sheets ─────────────────────────────
    const xyConeIn = createLightConeMesh(coneTex, COLORS.rayY, 0.10);
    const xyConeGap = createLightConeMesh(coneTex, COLORS.rayY, 0.11);
    const xyConePre = createLightConeMesh(coneTex, COLORS.rayY, 0.14);
    const xyConePost = createLightConeMesh(coneTex, COLORS.rayY, 0.11);
    root.add(xyConeIn, xyConeGap, xyConePre, xyConePost);

    const xzConeIn = createLightConeMesh(coneTex, COLORS.rayZ, 0.08);
    const xzConeGap = createLightConeMesh(coneTex, COLORS.rayZ, 0.09);
    const xzConePre = createLightConeMesh(coneTex, COLORS.rayZ, 0.11);
    const xzConePost = createLightConeMesh(coneTex, COLORS.rayZ, 0.09);
    xzConeIn.visible = false;
    xzConeGap.visible = false;
    xzConePre.visible = false;
    xzConePost.visible = false;
    root.add(xzConeIn, xzConeGap, xzConePre, xzConePost);

    // ─── Luminous Ray Bundles + Animated Photon Pulse Beads ────────────
    const xyRays = XY_FRACS.map(() => {
      const beads = [];
      for (let k = 0; k < BEADS_PER_RAY; k += 1) {
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: pulseTex,
            color: 0xbae6fd,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          })
        );
        spr.scale.set(0.24, 0.24, 1);
        spr.renderOrder = 19;
        root.add(spr);
        beads.push(spr);
      }
      return {
        inRay: createLaserRay(COLORS.rayY, 0.028, 0.082),
        gapRay: createLaserRay(COLORS.rayY, 0.028, 0.082),
        outRay: createLaserRay(COLORS.rayY, 0.029, 0.086),
        extRay: createDashedLine(new THREE.Vector3(), new THREE.Vector3(), COLORS.rayBehind, 0.18, 0.12, 0.85),
        beads,
        pathPts: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
        pathCount: 3,
        cumLen: [0, 0, 0, 0],
      };
    });
    for (const r of xyRays) {
      root.add(r.inRay, r.gapRay, r.outRay, r.extRay);
    }

    const xzRays = XZ_FRACS.map(() => {
      const beads = [];
      for (let k = 0; k < BEADS_PER_RAY; k += 1) {
        const spr = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: pulseTex,
            color: 0xfde68a,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
          })
        );
        spr.scale.set(0.21, 0.21, 1);
        spr.renderOrder = 19;
        spr.visible = false;
        root.add(spr);
        beads.push(spr);
      }
      return {
        inRay: createLaserRay(COLORS.rayZ, 0.024, 0.068),
        gapRay: createLaserRay(COLORS.rayZ, 0.024, 0.068),
        outRay: createLaserRay(COLORS.rayZ, 0.025, 0.072),
        extRay: createDashedLine(new THREE.Vector3(), new THREE.Vector3(), COLORS.rayZ, 0.18, 0.12, 0.72),
        beads,
        pathPts: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
        pathCount: 3,
        cumLen: [0, 0, 0, 0],
      };
    });
    for (const r of xzRays) {
      root.add(r.inRay, r.gapRay, r.outRay, r.extRay);
    }

    // ─── Far Point / Near Point & Virtual Image Visualization ──────────
    const farNearGroup = new THREE.Group();
    root.add(farNearGroup);

    const farPin = createGlowingAxisPin({
      primaryHex: 0x22d3ee,
      accentHex: 0xfbbf24,
      dirSign: -1,
      dashedStem: false,
      stemLen: 0.96,
      pulseTex,
    });
    farPin.group.visible = false;
    farNearGroup.add(farPin.group);

    const nearPin = createGlowingAxisPin({
      primaryHex: 0xf59e0b,
      accentHex: 0xc084fc,
      dirSign: -1,
      dashedStem: false,
      stemLen: 0.96,
      pulseTex,
    });
    nearPin.group.visible = false;
    farNearGroup.add(nearPin.group);

    const virtPin = createGlowingAxisPin({
      primaryHex: 0xc084fc,
      accentHex: 0xe9d5ff,
      dirSign: 1,
      dashedStem: true,
      stemLen: 0.96,
      pulseTex,
    });
    virtPin.group.visible = false;
    farNearGroup.add(virtPin.group);

    // Emerald alignment crosshair lock ring + star flare on optical axis
    const alignLockGroup = new THREE.Group();
    const alignLockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.19, 0.245, 36),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    alignLockRing.renderOrder = 22;
    const alignLockFlareMat = new THREE.SpriteMaterial({
      map: flareTex,
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    const alignLockFlare = new THREE.Sprite(alignLockFlareMat);
    alignLockFlare.scale.set(0.76, 0.76, 1);
    alignLockFlare.renderOrder = 23;
    alignLockGroup.add(alignLockRing, alignLockFlare);
    alignLockGroup.visible = false;
    farNearGroup.add(alignLockGroup);

    // Crisp dashed backward virtual ray extensions from spectacle lens -> virtual image pin
    const virtRays = VIRT_RAY_INDICES.map(() => {
      const line = createDashedLine(
        new THREE.Vector3(),
        new THREE.Vector3(),
        0xc084fc,
        0.16,
        0.11,
        0.90
      );
      line.renderOrder = 15;
      line.visible = false;
      farNearGroup.add(line);
      return line;
    });

    // Subtle volumetric fill behind dashed backward virtual ray cone
    const virtCone = createLightConeMesh(coneTex, 0xa78bfa, 0.065);
    virtCone.visible = false;
    farNearGroup.add(virtCone);

    const lblFarNear = createTextSprite('Far Point (d_far = 27.1 cm)', {
      fontSize: 24,
      color: '#67e8f9',
      scale: 0.0085,
    });
    lblFarNear.visible = false;

    const lblVirtImg = createTextSprite('Virtual Image by Lens', {
      fontSize: 24,
      color: '#e9d5ff',
      scale: 0.0084,
    });
    lblVirtImg.visible = false;

    const lblAlignBadge = createTextSprite('✓ Aligned with Far Point!', {
      fontSize: 24,
      color: '#ecfdf5',
      bg: 'rgba(6, 78, 59, 0.92)',
      borderColor: 'rgba(52, 211, 153, 0.92)',
      scale: 0.0086,
      fontWeight: '700',
    });
    lblAlignBadge.visible = false;

    farNearGroup.add(lblFarNear, lblVirtImg, lblAlignBadge);

    // ─── Floating Anatomical Labels ────────────────────────────────────
    const labelsGroup = new THREE.Group();
    root.add(labelsGroup);

    const lblCornea = createTextSprite('Cornea', { fontSize: 28, color: '#bae6fd', scale: 0.010 });
    lblCornea.position.set(-0.92, AXIS_Y + 2.04, 0);
    const lblEyeLens = createTextSprite('Eye Lens', { fontSize: 28, color: '#7dd3fc', scale: 0.010 });
    lblEyeLens.position.set(0.0, AXIS_Y - 2.02, 0);
    const lblRetina = createTextSprite('Retina', { fontSize: 28, color: '#fcd34d', scale: 0.010 });
    const lblOpticNerve = createTextSprite('Optic Nerve', { fontSize: 26, color: '#e2e8f0', scale: 0.0095 });
    const lblSpec = createTextSprite('Spectacle Lens', { fontSize: 26, color: '#e0f2fe', scale: 0.0098 });
    lblSpec.position.set(X_SPEC, AXIS_Y + 1.94, 0);
    const lblSource = createTextSprite('Parallel rays (∞)', { fontSize: 26, color: '#cbd5e1', scale: 0.0095 });
    lblSource.position.set(-4.05, AXIS_Y + 1.28, 0);
    const lblFocusY = createTextSprite('Focus', { fontSize: 26, color: '#34d399', scale: 0.0098 });
    const lblFocusZ = createTextSprite('Z Focus', { fontSize: 26, color: '#fbbf24', scale: 0.0095 });
    lblFocusZ.visible = false;

    labelsGroup.add(lblCornea, lblEyeLens, lblRetina, lblOpticNerve, lblSpec, lblSource, lblFocusY, lblFocusZ);

    state = {
      root,
      ui,
      lastEyeCondition: null,
      lastSpecKey: '',
      fundusLight,
      eyeShellGroup,
      opticNerveGroup,
      ciliaryRing,
      ciliaryProcesses,
      cilWedgeTop,
      cilWedgeBot,
      zonuleFibers,
      zonuleMat,
      eyeLensGroup,
      specGroup,
      specGlassMesh,
      specGlassMat,
      specArSheenMat,
      foveaGroup,
      blurDisc,
      blurDiscMat,
      blurEdgeStrip,
      blurEdgeMat,
      focusDotY,
      focusFlareY,
      focusFlareYMat,
      focusDotZ,
      focusFlareZ,
      focusFlareZMat,
      focalLineY,
      focalLineZ,
      objArrowGroup,
      xyConeIn,
      xyConeGap,
      xyConePre,
      xyConePost,
      xzConeIn,
      xzConeGap,
      xzConePre,
      xzConePost,
      xyRays,
      xzRays,
      farNearGroup,
      farPin,
      nearPin,
      virtPin,
      alignLockGroup,
      alignLockRing,
      alignLockFlare,
      alignLockFlareMat,
      virtRays,
      virtCone,
      lblFarNear,
      lblVirtImg,
      lblAlignBadge,
      labelsGroup,
      lblRetina,
      lblOpticNerve,
      lblSpec,
      lblSource,
      lblFocusY,
      lblFocusZ,
      currentRes: null,
      xFocusYVis: 4.5,
      xRetina: L_REF_WORLD,
    };
  },

  update(params) {
    if (!state) return;

    // Apply realistic anatomical presets when eyeCondition switches
    if (state.lastEyeCondition === null) {
      state.lastEyeCondition = params.eyeCondition;
    } else if (params.eyeCondition !== state.lastEyeCondition) {
      state.lastEyeCondition = params.eyeCondition;
      const preset = CONDITION_PRESETS[params.eyeCondition];
      if (preset && typeof state.ui.setParams === 'function') {
        state.ui.setParams(preset);
        return;
      }
    }

    const res = solveEyePhysics(params);
    state.currentRes = res;

    // 1. Scale eyeball cutaway strictly along X behind x = 0 so cornea/lens stay anchored
    const L_world = res.eyeballLenMm * MM_TO_WORLD;
    const xRetina = L_world;
    state.xRetina = xRetina;
    state.eyeShellGroup.scale.set(L_world / L_REF_WORLD, 1, 1);
    state.opticNerveGroup.position.set(L_world * 0.984, AXIS_Y, 0);
    state.fundusLight.position.set(L_world * 0.56, AXIS_Y + 0.1, 0.9);

    // 2. Visible crystalline lens thickening & ciliary body Helmholtz accommodation!
    const accT = clamp(res.accActual / 4.5, 0, 1);
    const lensBulgeX = 1.0 + res.accActual * 0.135;
    const lensRadScale = 1.0 - res.accActual * 0.020;
    state.eyeLensGroup.scale.set(lensBulgeX, lensRadScale, lensRadScale);

    // Ciliary muscle contracts slightly inward as accommodation increases
    const cilContract = 1.0 - accT * 0.055;
    state.ciliaryRing.scale.set(1, cilContract, cilContract);
    const wedgeShiftY = -accT * 0.085;
    state.cilWedgeTop.position.y = wedgeShiftY;
    state.cilWedgeBot.position.y = -wedgeShiftY;

    const rProc = 1.33 * cilContract;
    for (let i = 0; i < state.ciliaryProcesses.length; i += 1) {
      const proc = state.ciliaryProcesses[i];
      const phi = proc.userData.phi;
      proc.position.set(0.02, rProc * Math.sin(phi), -rProc * Math.cos(phi));
      proc.rotation.set(phi - Math.PI / 2, 0, 0);
    }

    // Re-anchor shimmering suspensory zonule fibers between contracted ciliary body & bulging lens equator
    const rCilTip = 1.27 * cilContract;
    const rLensEq = 0.94 * lensRadScale;
    for (let i = 0; i < state.zonuleFibers.length; i += 1) {
      const fiber = state.zonuleFibers[i];
      const ud = fiber.userData;
      if (ud.kind === 'fan') {
        _pA.set(ud.cilX, ud.signY * rCilTip, ud.z);
        _pB.set(ud.lensX * lensBulgeX, ud.signY * rLensEq, ud.z * 0.6);
      } else {
        const s = Math.sin(ud.phi);
        const c = -Math.cos(ud.phi);
        _pA.set(ud.xOff, rCilTip * s, rCilTip * c);
        _pB.set(ud.xOff * 0.5 * lensBulgeX, rLensEq * s, rLensEq * c);
      }
      orientUnitFiber(fiber, _pA, _pB, ud.radius);
    }

    // 3. Corrective Spectacle Lens visibility & dynamic biconcave / biconvex lathe geometry
    const hasSpec = res.lensType !== 'none';
    state.specGroup.visible = hasSpec;
    if (hasSpec) {
      const specKey = `${res.lensType}:${Math.round(res.lensFocalCm)}`;
      if (specKey !== state.lastSpecKey) {
        state.lastSpecKey = specKey;
        const nextGeom = createSpectacleLensMesh(res.lensType, res.lensFocalCm);
        state.specGlassMesh.geometry.dispose();
        state.specGlassMesh.geometry = nextGeom;
      }
      state.specGlassMat.color.setHex(res.lensType === 'convex' ? 0xfef3c7 : 0xe0f2fe);
      state.specArSheenMat.color.setHex(res.lensType === 'convex' ? 0xfbbf24 : 0xa78bfa);
    }

    // 4. Trace 5 XY-plane rays (vertical meridian) + volumetric light-cone sheets
    const xFocusYRaw = res.v_mmY * MM_TO_WORLD;
    const isBehindY = xFocusYRaw > xRetina + 0.02;
    const xFocusYVis = clamp(xFocusYRaw, 0.35, xRetina + MAX_FOCUS_EXT_WORLD);
    state.xFocusYVis = xFocusYVis;

    const isDistant = res.objectMode === 'distant';
    const xObjWorld = isDistant ? X_RAY_START : distCmToWorldX(res.u_m * 100);
    const xVirtWorld = res.hasVirtualImage ? distCmToWorldX(res.d_virt_cm) : null;

    // Exact collinear spectacle hit ratio when a virtual image sits in front of the lens:
    // guarantees dashed backward virtual rays are straight-line extensions of the refracted rays!
    const specHitRatio = !hasSpec
      ? 1.0
      : res.hasVirtualImage
        ? (X_SPEC - xVirtWorld) / (X_EYE_LENS - xVirtWorld)
        : res.isSpecParallel
          ? 1.0
          : 1 + clamp(res.V1_spec * 0.08, 0, 0.95);

    const outRayColor = res.isSharp ? 0x67e8f9 : COLORS.rayY;
    const xySpecOffsets = [];
    let xyBotStart = 0;
    let xyTopStart = 0;
    let xyBotSpec = 0;
    let xyTopSpec = 0;
    let xyBotEye = 0;
    let xyTopEye = 0;
    let xyBotRet = 0;
    let xyTopRet = 0;

    for (let i = 0; i < state.xyRays.length; i += 1) {
      const r = state.xyRays[i];
      const frac = XY_FRACS[i];
      const yEyeOff = frac * R_RAY_PUPIL;
      const ySpecOff = clamp(yEyeOff * specHitRatio, -1.16, 1.16);
      xySpecOffsets.push(ySpecOff);

      const yStartOff = isDistant ? (hasSpec ? ySpecOff : yEyeOff) : 0;

      _pA.set(xObjWorld, AXIS_Y + yStartOff, 0);
      _pB.set(X_SPEC, AXIS_Y + ySpecOff, 0);
      _pC.set(X_EYE_LENS, AXIS_Y + yEyeOff, 0);

      // Incoming segments
      if (hasSpec) {
        r.inRay.setEndpoints(_pA, _pB, 0.94, COLORS.rayY);
        r.gapRay.setEndpoints(_pB, _pC, 0.98, COLORS.rayY);
      } else {
        r.inRay.setEndpoints(_pA, _pC, 0.95, COLORS.rayY);
        r.gapRay.visible = false;
      }

      // Exit slope from eye lens through true focus point (xFocusYRaw, AXIS_Y)
      const slopeY = -yEyeOff / Math.max(0.25, xFocusYRaw);
      const yAtRetina = AXIS_Y + yEyeOff + slopeY * xRetina;
      _pD.set(xRetina, yAtRetina, 0);

      r.outRay.setEndpoints(_pC, _pD, 0.98, outRayColor);

      if (isBehindY) {
        r.extRay.visible = true;
        const yAtExt = AXIS_Y + yEyeOff + slopeY * xFocusYVis;
        _pE.set(xFocusYVis, yAtExt, 0);
        r.extRay.setEndpoints(_pD, _pE, COLORS.rayBehind, 0.85);
      } else {
        r.extRay.visible = false;
      }

      // Store polyline waypoints for smooth zero-allocation photon pulse beads in tick()
      if (hasSpec) {
        r.pathCount = 4;
        r.pathPts[0].copy(_pA);
        r.pathPts[1].copy(_pB);
        r.pathPts[2].copy(_pC);
        r.pathPts[3].copy(_pD);
        r.cumLen[0] = 0;
        r.cumLen[1] = _pA.distanceTo(_pB);
        r.cumLen[2] = r.cumLen[1] + _pB.distanceTo(_pC);
        r.cumLen[3] = r.cumLen[2] + _pC.distanceTo(_pD);
      } else {
        r.pathCount = 3;
        r.pathPts[0].copy(_pA);
        r.pathPts[1].copy(_pC);
        r.pathPts[2].copy(_pD);
        r.cumLen[0] = 0;
        r.cumLen[1] = _pA.distanceTo(_pC);
        r.cumLen[2] = r.cumLen[1] + _pC.distanceTo(_pD);
      }

      // Track marginal rays (i = 0 bottom, i = last top) for soft volumetric light-cone sheets
      if (i === 0) {
        xyBotStart = isDistant ? _pA.y : AXIS_Y - 0.015;
        xyBotSpec = _pB.y;
        xyBotEye = _pC.y;
        xyBotRet = _pD.y;
      } else if (i === state.xyRays.length - 1) {
        xyTopStart = isDistant ? _pA.y : AXIS_Y + 0.015;
        xyTopSpec = _pB.y;
        xyTopEye = _pC.y;
        xyTopRet = _pD.y;
      }
    }

    // Update XY volumetric light-cone fill sheets
    const zCone = -0.014;
    if (hasSpec) {
      _vTop1.set(xObjWorld, xyTopStart, zCone);
      _vBot1.set(xObjWorld, xyBotStart, zCone);
      _vTop2.set(X_SPEC, xyTopSpec, zCone);
      _vBot2.set(X_SPEC, xyBotSpec, zCone);
      state.xyConeIn.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayY, 0.095);

      _vTop1.set(X_SPEC, xyTopSpec, zCone);
      _vBot1.set(X_SPEC, xyBotSpec, zCone);
      _vTop2.set(X_EYE_LENS, xyTopEye, zCone);
      _vBot2.set(X_EYE_LENS, xyBotEye, zCone);
      state.xyConeGap.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayY, 0.115);
    } else {
      _vTop1.set(xObjWorld, xyTopStart, zCone);
      _vBot1.set(xObjWorld, xyBotStart, zCone);
      _vTop2.set(X_EYE_LENS, xyTopEye, zCone);
      _vBot2.set(X_EYE_LENS, xyBotEye, zCone);
      state.xyConeIn.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayY, 0.095);
      state.xyConeGap.visible = false;
    }

    if (xFocusYRaw < xRetina - 0.06) {
      // Focus in front of retina: clean converging cone to focal pinch + expanding post-focal blur cone
      _vTop1.set(X_EYE_LENS, xyTopEye, zCone);
      _vBot1.set(X_EYE_LENS, xyBotEye, zCone);
      _vTop2.set(xFocusYVis, AXIS_Y + 0.015, zCone);
      _vBot2.set(xFocusYVis, AXIS_Y - 0.015, zCone);
      state.xyConePre.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, outRayColor, 0.145);

      _vTop1.set(xFocusYVis, AXIS_Y + 0.015, zCone);
      _vBot1.set(xFocusYVis, AXIS_Y - 0.015, zCone);
      _vTop2.set(xRetina, Math.max(xyTopRet, xyBotRet), zCone);
      _vBot2.set(xRetina, Math.min(xyTopRet, xyBotRet), zCone);
      state.xyConePost.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, outRayColor, 0.11);
    } else {
      // Focus on or behind retina: clean tapering caustic cone from eye lens to retina
      _vTop1.set(X_EYE_LENS, xyTopEye, zCone);
      _vBot1.set(X_EYE_LENS, xyBotEye, zCone);
      _vTop2.set(xRetina, Math.max(xyTopRet, xyBotRet), zCone);
      _vBot2.set(xRetina, Math.min(xyTopRet, xyBotRet), zCone);
      state.xyConePre.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, outRayColor, res.isSharp ? 0.165 : 0.135);
      state.xyConePost.visible = false;
    }

    // 5. Astigmatism XZ-plane horizontal ray bundle (3 rays in amber) + amber light cone
    const xFocusZRaw = res.v_mmZ * MM_TO_WORLD;
    const isBehindZ = xFocusZRaw > xRetina + 0.02;
    const xFocusZVis = clamp(xFocusZRaw, 0.35, xRetina + MAX_FOCUS_EXT_WORLD);

    let xzBotStart = 0;
    let xzTopStart = 0;
    let xzBotSpec = 0;
    let xzTopSpec = 0;
    let xzBotEye = 0;
    let xzTopEye = 0;
    let xzBotRet = 0;
    let xzTopRet = 0;

    for (let i = 0; i < state.xzRays.length; i += 1) {
      const r = state.xzRays[i];
      if (!res.isAstig) {
        r.inRay.visible = false;
        r.gapRay.visible = false;
        r.outRay.visible = false;
        r.extRay.visible = false;
        for (const bead of r.beads) bead.visible = false;
        continue;
      }
      const frac = XZ_FRACS[i];
      const zEyeOff = frac * R_RAY_PUPIL_Z;
      const zSpecOff = clamp(zEyeOff * specHitRatio, -1.12, 1.12);
      const zStartOff = isDistant ? (hasSpec ? zSpecOff : zEyeOff) : 0;

      _pA.set(xObjWorld, AXIS_Y, zStartOff);
      _pB.set(X_SPEC, AXIS_Y, zSpecOff);
      _pC.set(X_EYE_LENS, AXIS_Y, zEyeOff);

      if (hasSpec) {
        r.inRay.setEndpoints(_pA, _pB, 0.88, COLORS.rayZ);
        r.gapRay.setEndpoints(_pB, _pC, 0.92, COLORS.rayZ);
      } else {
        r.inRay.setEndpoints(_pA, _pC, 0.90, COLORS.rayZ);
        r.gapRay.visible = false;
      }

      const slopeZ = -zEyeOff / Math.max(0.25, xFocusZRaw);
      const zAtRetina = zEyeOff + slopeZ * xRetina;
      _pD.set(xRetina, AXIS_Y, zAtRetina);
      r.outRay.setEndpoints(_pC, _pD, 0.94, COLORS.rayZ);

      if (isBehindZ) {
        r.extRay.visible = true;
        const zAtExt = zEyeOff + slopeZ * xFocusZVis;
        _pE.set(xFocusZVis, AXIS_Y, zAtExt);
        r.extRay.setEndpoints(_pD, _pE, COLORS.rayZ, 0.78);
      } else {
        r.extRay.visible = false;
      }

      if (hasSpec) {
        r.pathCount = 4;
        r.pathPts[0].copy(_pA);
        r.pathPts[1].copy(_pB);
        r.pathPts[2].copy(_pC);
        r.pathPts[3].copy(_pD);
        r.cumLen[0] = 0;
        r.cumLen[1] = _pA.distanceTo(_pB);
        r.cumLen[2] = r.cumLen[1] + _pB.distanceTo(_pC);
        r.cumLen[3] = r.cumLen[2] + _pC.distanceTo(_pD);
      } else {
        r.pathCount = 3;
        r.pathPts[0].copy(_pA);
        r.pathPts[1].copy(_pC);
        r.pathPts[2].copy(_pD);
        r.cumLen[0] = 0;
        r.cumLen[1] = _pA.distanceTo(_pC);
        r.cumLen[2] = r.cumLen[1] + _pC.distanceTo(_pD);
      }

      if (i === 0) {
        xzBotStart = isDistant ? _pA.z : -0.015;
        xzBotSpec = _pB.z;
        xzBotEye = _pC.z;
        xzBotRet = _pD.z;
      } else if (i === state.xzRays.length - 1) {
        xzTopStart = isDistant ? _pA.z : 0.015;
        xzTopSpec = _pB.z;
        xzTopEye = _pC.z;
        xzTopRet = _pD.z;
      }
    }

    if (res.isAstig) {
      if (hasSpec) {
        _vTop1.set(xObjWorld, AXIS_Y, xzTopStart);
        _vBot1.set(xObjWorld, AXIS_Y, xzBotStart);
        _vTop2.set(X_SPEC, AXIS_Y, xzTopSpec);
        _vBot2.set(X_SPEC, AXIS_Y, xzBotSpec);
        state.xzConeIn.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.08);

        _vTop1.set(X_SPEC, AXIS_Y, xzTopSpec);
        _vBot1.set(X_SPEC, AXIS_Y, xzBotSpec);
        _vTop2.set(X_EYE_LENS, AXIS_Y, xzTopEye);
        _vBot2.set(X_EYE_LENS, AXIS_Y, xzBotEye);
        state.xzConeGap.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.095);
      } else {
        _vTop1.set(xObjWorld, AXIS_Y, xzTopStart);
        _vBot1.set(xObjWorld, AXIS_Y, xzBotStart);
        _vTop2.set(X_EYE_LENS, AXIS_Y, xzTopEye);
        _vBot2.set(X_EYE_LENS, AXIS_Y, xzBotEye);
        state.xzConeIn.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.08);
        state.xzConeGap.visible = false;
      }

      if (xFocusZRaw < xRetina - 0.06) {
        _vTop1.set(X_EYE_LENS, AXIS_Y, xzTopEye);
        _vBot1.set(X_EYE_LENS, AXIS_Y, xzBotEye);
        _vTop2.set(xFocusZVis, AXIS_Y, 0.015);
        _vBot2.set(xFocusZVis, AXIS_Y, -0.015);
        state.xzConePre.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.115);

        _vTop1.set(xFocusZVis, AXIS_Y, 0.015);
        _vBot1.set(xFocusZVis, AXIS_Y, -0.015);
        _vTop2.set(xRetina, AXIS_Y, Math.max(xzTopRet, xzBotRet));
        _vBot2.set(xRetina, AXIS_Y, Math.min(xzTopRet, xzBotRet));
        state.xzConePost.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.09);
      } else {
        _vTop1.set(X_EYE_LENS, AXIS_Y, xzTopEye);
        _vBot1.set(X_EYE_LENS, AXIS_Y, xzBotEye);
        _vTop2.set(xRetina, AXIS_Y, Math.max(xzTopRet, xzBotRet));
        _vBot2.set(xRetina, AXIS_Y, Math.min(xzTopRet, xzBotRet));
        state.xzConePre.setQuad(_vTop1, _vBot1, _vTop2, _vBot2, COLORS.rayZ, 0.11);
        state.xzConePost.visible = false;
      }
    } else {
      state.xzConeIn.visible = false;
      state.xzConeGap.visible = false;
      state.xzConePre.visible = false;
      state.xzConePost.visible = false;
    }

    // 6. Glowing Focal Star Flares, Astigmatic Focal Lines & Retinal Caustic Blur Disc
    const sharpColor = res.isSharp ? COLORS.focusSharp : COLORS.focusMiss;
    state.foveaGroup.position.set(xRetina - 0.02, AXIS_Y, 0);

    const showFocusY = xFocusYRaw <= xRetina + MAX_FOCUS_EXT_WORLD;
    state.focusDotY.position.set(xFocusYVis, AXIS_Y, 0);
    state.focusDotY.material.color.setHex(res.isSharp ? 0xd1fae5 : 0xfff1f2);
    state.focusDotY.visible = showFocusY;

    state.focusFlareY.position.set(xFocusYVis, AXIS_Y, 0.02);
    state.focusFlareYMat.color.setHex(res.isAstig ? COLORS.rayY : sharpColor);
    state.focusFlareY.visible = showFocusY;

    const showFocusZ = res.isAstig && xFocusZRaw <= xRetina + MAX_FOCUS_EXT_WORLD;
    state.focusDotZ.visible = showFocusZ;
    state.focusFlareZ.visible = showFocusZ;
    if (showFocusZ) {
      state.focusDotZ.position.set(xFocusZVis, AXIS_Y, 0);
      state.focusFlareZ.position.set(xFocusZVis, AXIS_Y, 0.02);
    }

    if (res.isAstig) {
      state.focalLineY.visible = true;
      state.focalLineY.setEndpoints(
        _pA.set(xFocusYVis, AXIS_Y, -0.45),
        _pB.set(xFocusYVis, AXIS_Y, 0.45),
        0.94,
        COLORS.rayY
      );
      state.focalLineZ.visible = true;
      state.focalLineZ.setEndpoints(
        _pA.set(xFocusZVis, AXIS_Y - 0.45, 0),
        _pB.set(xFocusZVis, AXIS_Y + 0.45, 0),
        0.94,
        COLORS.rayZ
      );
    } else {
      state.focalLineY.visible = false;
      state.focalLineZ.visible = false;
    }

    // Smooth radial-gradient luminous caustic blur spot right on the posterior retina
    const scaleY = res.isSharp ? 0.14 : clamp(0.14 + res.blurMmY * 1.45, 0.14, 1.15);
    const scaleZ = res.isAstig
      ? clamp(0.14 + res.blurMmZ * 1.45, 0.14, 1.15)
      : scaleY;
    const blurColor = res.isAstig ? 0xf59e0b : sharpColor;

    state.blurDisc.position.set(xRetina - 0.06, AXIS_Y, 0);
    state.blurDisc.scale.set(scaleZ, scaleY, 1);
    state.blurDiscMat.color.setHex(blurColor);
    state.blurDiscMat.opacity = res.isSharp ? 0.88 : clamp(0.48 + res.blurMm * 0.4, 0.48, 0.90);

    state.blurEdgeStrip.position.set(xRetina - 0.06, AXIS_Y, 0.01);
    state.blurEdgeStrip.scale.set(1, scaleY, 1);
    state.blurEdgeMat.color.setHex(blurColor);
    state.blurEdgeMat.opacity = res.isSharp ? 0.62 : clamp(0.32 + res.blurMm * 0.3, 0.32, 0.68);

    // Incoming object arrow indicator anchored right at mapped object distance
    state.objArrowGroup.visible = !isDistant;
    if (!isDistant) {
      state.objArrowGroup.position.set(xObjWorld, AXIS_Y, 0);
    }

    // 6b. Far Point / Near Point Pins, Virtual Image Pin & Dashed Backward Virtual Rays
    const showFarNear = params.showFarNearPoints !== false;
    state.farNearGroup.visible = showFarNear;

    if (showFarNear) {
      // Determine which defective point marker to display (Far Pt for myopia; Near Pt for hypermetropia/presbyopia)
      const preferFar =
        res.hasFiniteFarPoint && (!res.isNearPointReceded || isDistant || res.u_m > res.d_far_m);
      const showFarPin = preferFar;
      const showNearPin = !preferFar && res.isNearPointReceded;

      let xTargetPin = null;

      state.farPin.group.visible = showFarPin;
      state.nearPin.group.visible = showNearPin;

      if (showFarPin) {
        xTargetPin = distCmToWorldX(res.d_far_cm);
        state.farPin.group.position.set(xTargetPin, AXIS_Y, 0);
        state.farPin.setTheme(0x22d3ee, res.isAlignedFar ? 0x34d399 : 0xfbbf24);

        state.lblFarNear.visible = true;
        updateSpriteText(
          state.lblFarNear,
          `Far Point (d_far = ${formatDistCm(res.d_far_cm)})`,
          res.isAlignedFar ? '#6ee7b7' : '#67e8f9',
          {
            fontSize: 24,
            scale: 0.0084,
            paddingX: 12,
            paddingY: 7,
            borderColor: res.isAlignedFar
              ? 'rgba(52, 211, 153, 0.85)'
              : 'rgba(34, 211, 238, 0.65)',
          }
        );
        state.lblFarNear.position.set(clamp(xTargetPin, -5.05, -2.95), AXIS_Y - 1.44, 0.08);
      } else if (showNearPin) {
        xTargetPin = res.isNearPointUnreachable ? X_PIN_FARTHEST : distCmToWorldX(res.d_near_cm);
        state.nearPin.group.position.set(xTargetPin, AXIS_Y, 0);
        state.nearPin.setTheme(0xf59e0b, res.isAlignedNear ? 0x34d399 : 0xc084fc);

        state.lblFarNear.visible = true;
        const nearText = res.isNearPointUnreachable
          ? 'Near Point (> ∞, Virtual)'
          : `Near Point (d_near = ${formatDistCm(res.d_near_cm)})`;
        updateSpriteText(
          state.lblFarNear,
          nearText,
          res.isAlignedNear ? '#6ee7b7' : '#fcd34d',
          {
            fontSize: 24,
            scale: 0.0084,
            paddingX: 12,
            paddingY: 7,
            borderColor: res.isAlignedNear
              ? 'rgba(52, 211, 153, 0.85)'
              : 'rgba(245, 158, 11, 0.70)',
          }
        );
        state.lblFarNear.position.set(clamp(xTargetPin, -5.05, -2.95), AXIS_Y - 1.44, 0.08);
      } else {
        state.lblFarNear.visible = false;
      }

      // Virtual image formed by active corrective spectacle lens + dashed backward virtual rays
      const showVirt = hasSpec && res.hasVirtualImage && xVirtWorld !== null;
      state.virtPin.group.visible = showVirt;
      state.lblVirtImg.visible = showVirt;

      if (showVirt) {
        const isAligned = res.isAlignedAny;
        const virtPrimaryHex = isAligned ? 0x34d399 : 0xc084fc;
        const virtAccentHex = isAligned ? 0x6ee7b7 : 0xe9d5ff;

        state.virtPin.group.position.set(xVirtWorld, AXIS_Y, 0);
        state.virtPin.setTheme(virtPrimaryHex, virtAccentHex);

        // 4 crisp dashed backward virtual ray extensions straight from spectacle lens -> virtual image pin
        const zVirtRay = 0.014;
        for (let k = 0; k < VIRT_RAY_INDICES.length; k += 1) {
          const rayIdx = VIRT_RAY_INDICES[k];
          const vLine = state.virtRays[k];
          vLine.visible = true;
          _pA.set(X_SPEC, AXIS_Y + xySpecOffsets[rayIdx], zVirtRay);
          _pB.set(xVirtWorld, AXIS_Y, zVirtRay);
          vLine.setEndpoints(_pA, _pB, virtPrimaryHex, isAligned ? 0.96 : 0.88);
        }

        // Subtle volumetric shimmer cone behind the dashed backward virtual rays
        _vTop1.set(xVirtWorld, AXIS_Y + 0.015, zCone - 0.002);
        _vBot1.set(xVirtWorld, AXIS_Y - 0.015, zCone - 0.002);
        _vTop2.set(X_SPEC, xyTopSpec, zCone - 0.002);
        _vBot2.set(X_SPEC, xyBotSpec, zCone - 0.002);
        state.virtCone.setQuad(
          _vTop1,
          _vBot1,
          _vTop2,
          _vBot2,
          isAligned ? 0x34d399 : 0xa78bfa,
          isAligned ? 0.095 : 0.065
        );

        // Virtual Image label positioned cleanly above the axis without overlapping Object or Spec labels
        updateSpriteText(
          state.lblVirtImg,
          `Virtual Image by Lens (v = −${formatDistCm(res.d_virt_cm)})`,
          isAligned ? '#6ee7b7' : '#e9d5ff',
          {
            fontSize: 23,
            scale: 0.0082,
            paddingX: 12,
            paddingY: 7,
            borderColor: isAligned
              ? 'rgba(52, 211, 153, 0.88)'
              : 'rgba(192, 132, 252, 0.72)',
          }
        );
        const nearObjConflict = !isDistant && Math.abs(xVirtWorld - xObjWorld) < 2.8;
        const virtLabelY = nearObjConflict ? AXIS_Y + 2.38 : AXIS_Y + 1.46;
        state.lblVirtImg.position.set(clamp(xVirtWorld, -4.85, -3.55), virtLabelY, 0.08);

        // Emerald crosshair lock + check badge when virtual image aligns with defective Far / Near Point!
        const showAlignedLock = isAligned && xTargetPin !== null;
        state.alignLockGroup.visible = showAlignedLock;
        state.lblAlignBadge.visible = showAlignedLock;
        if (showAlignedLock) {
          state.alignLockGroup.position.set(xTargetPin, AXIS_Y, 0.02);
          const alignMsg = res.isAlignedFar
            ? '✓ Aligned with Far Point!'
            : '✓ Aligned with Near Point!';
          updateSpriteText(state.lblAlignBadge, alignMsg, '#ecfdf5', {
            fontSize: 24,
            scale: 0.0085,
            paddingX: 14,
            paddingY: 7,
            fontWeight: '700',
            bg: 'rgba(6, 78, 59, 0.92)',
            borderColor: 'rgba(52, 211, 153, 0.95)',
          });
          state.lblAlignBadge.position.set(clamp(xTargetPin, -5.05, -2.95), AXIS_Y - 1.98, 0.10);
        }
      } else {
        for (const vLine of state.virtRays) vLine.visible = false;
        state.virtCone.visible = false;
        state.alignLockGroup.visible = false;
        state.lblAlignBadge.visible = false;
      }
    }

    // 7. Floating Anatomical Labels (cleanly framed so Optic Nerve never clips!)
    state.labelsGroup.visible = Boolean(params.showLabels);
    if (params.showLabels) {
      state.lblRetina.position.set(xRetina - 0.15, AXIS_Y + 2.40, 0);
      state.lblOpticNerve.position.set(xRetina + 0.96, AXIS_Y - 1.56, 0.05);
      state.lblSpec.visible = hasSpec;

      const srcText = isDistant
        ? 'Parallel rays (∞)'
        : `Object u = ${Math.round(res.u_m * 100)} cm`;
      updateSpriteText(state.lblSource, srcText, '#cbd5e1');
      if (isDistant) {
        state.lblSource.position.set(-5.35, AXIS_Y + 0.92, 0.05);
      } else {
        state.lblSource.position.set(clamp(xObjWorld, -5.25, -3.10), AXIS_Y + 1.62, 0.05);
      }

      const focusLabelY = res.isAstig
        ? `Y Focus (${res.v_mmY.toFixed(1)} mm)`
        : res.isSharp
          ? `Sharp Focus (${res.v_mmY.toFixed(1)} mm)`
          : isBehindY
            ? `Behind Retina (${res.v_mmY.toFixed(1)} mm)`
            : `In Front (${res.v_mmY.toFixed(1)} mm)`;
      updateSpriteText(
        state.lblFocusY,
        focusLabelY,
        res.isAstig ? '#7dd3fc' : res.isSharp ? '#34d399' : '#fda4af'
      );
      state.lblFocusY.position.set(clamp(xFocusYVis, 0.9, 7.6), AXIS_Y - 1.15, 0);

      state.lblFocusZ.visible = res.isAstig;
      if (res.isAstig) {
        updateSpriteText(state.lblFocusZ, `Z Focus (${res.v_mmZ.toFixed(1)} mm)`, '#fcd34d');
        state.lblFocusZ.position.set(clamp(xFocusZVis, 0.9, 7.6), AXIS_Y + 1.15, 0);
      }
    }

    // 8. Live Retina Image Preview
    if (typeof state.ui.setImagePreview === 'function') {
      const pBadge = res.isSharp
        ? 'Sharp Focus!'
        : res.isAstig
          ? 'Astigmatic Blur'
          : isBehindY
            ? 'Behind Retina'
            : 'In Front';
      const pTone = res.isSharp ? 'good' : res.isAstig ? 'info' : 'warn';
      const pCap = res.isAstig
        ? `Y v = ${res.v_mmY.toFixed(1)} mm · Z v = ${res.v_mmZ.toFixed(1)} mm`
        : `Retinal blur Ø ${(res.blurMm * 2).toFixed(2)} mm · L = ${res.eyeballLenMm.toFixed(1)} mm`;

      state.ui.setImagePreview({
        title: 'Retina Image Preview',
        badge: pBadge,
        badgeTone: pTone,
        caption: pCap,
        draw: (ctx, w, h) => drawRetinaPreview(ctx, w, h, res),
      });
    }

    // 9. HUD Readout
    let badge;
    if (res.isAstig) {
      badge = { text: 'Astigmatism (2 Focal Lines)', tone: 'info' };
    } else if (res.isSharp) {
      badge = { text: 'Sharp Focus!', tone: 'good' };
    } else if (res.v_mmY < res.eyeballLenMm) {
      badge = { text: 'Focus In Front (Myopia)', tone: 'warn' };
    } else {
      badge = { text: 'Focus Behind (Hypermetropia)', tone: 'warn' };
    }

    const focusText = res.isAstig
      ? `${res.v_mmY.toFixed(1)} / ${res.v_mmZ.toFixed(1)} mm`
      : `${res.v_mmY.toFixed(1)} mm`;

    const idealText = res.isAstig
      ? `${formatDioptre(res.P_ideal, 1)} (Y) / Cyl +3D`
      : Math.abs(res.P_ideal) < 0.08
        ? 'None (0.0 D)'
        : `${formatDioptre(res.P_ideal, 2)}`;

    let note;
    if (res.isAstig) {
      note = hasSpec && res.hasVirtualImage
        ? `Cylindrical cornea (+3.0 D on vertical Y vs Z) produces two focal lines. Spectacle lens virtual image: v = −${formatDistCm(res.d_virt_cm)}.`
        : 'Cylindrical cornea (+3.0 D on vertical Y vs Z) produces two separate focal lines — spherical lenses alone cannot focus both at once.';
    } else if (hasSpec && res.isAlignedFar) {
      note = `✓ Aligned! Concave lens forms a virtual image at v = −${formatDistCm(res.d_virt_cm)}, matching the eye's Far Point (${formatDistCm(res.d_far_cm)})! Acc: +${res.accActual.toFixed(2)} D.`;
    } else if (hasSpec && res.isAlignedNear) {
      note = `✓ Aligned! Convex lens forms a virtual image at v = −${formatDistCm(res.d_virt_cm)}, matching the eye's Near Point (${formatDistCm(res.d_near_cm)})! Acc: +${res.accActual.toFixed(2)} D.`;
    } else if (hasSpec && res.hasVirtualImage) {
      if (res.hasFiniteFarPoint) {
        note = `Lens forms a virtual image at v = −${formatDistCm(res.d_virt_cm)} (target Far Pt = ${formatDistCm(res.d_far_cm)}). Adjust |f| to align it with the Far Point! Acc: +${res.accActual.toFixed(2)} D.`;
      } else if (res.isNearPointReceded && !res.isNearPointUnreachable) {
        note = `Lens forms a virtual image at v = −${formatDistCm(res.d_virt_cm)} (target Near Pt = ${formatDistCm(res.d_near_cm)}). Adjust |f| to align it with the Near Point! Acc: +${res.accActual.toFixed(2)} D.`;
      } else {
        note = `Spectacle lens forms a virtual image at v = −${formatDistCm(res.d_virt_cm)}. Active accommodation: +${res.accActual.toFixed(2)} D / +${res.maxAcc.toFixed(2)} D max.`;
      }
    } else if (res.hasFiniteFarPoint) {
      note = `Uncorrected Far Pt = ${formatDistCm(res.d_far_cm)}. Add a Concave (−) lens to form a virtual image right at the Far Point! Acc: +${res.accActual.toFixed(2)} D.`;
    } else if (res.condition === 'presbyopia') {
      note = `Presbyopia limits accommodation to +${res.maxAcc.toFixed(2)} D → receded Near Pt = ${formatDistCm(res.d_near_cm)}. Add a Convex (+) reading lens to place a virtual image at the Near Point!`;
    } else if (res.isNearPointReceded) {
      note = `Short eyeball recedes Near Pt to ${res.isNearPointUnreachable ? '> ∞ (virtual)' : formatDistCm(res.d_near_cm)}. Add a Convex (+) lens to form a virtual image at or beyond the Near Point! Acc: +${res.accActual.toFixed(2)} D.`;
    } else {
      note = `Normal clear vision: Near Pt ${formatDistCm(res.d_near_cm)} to Far Pt ∞. Active accommodation: +${res.accActual.toFixed(2)} D / +${res.maxAcc.toFixed(2)} D max.`;
    }

    const hudMetrics = [
      { label: 'Condition', value: CONDITION_LABELS[res.condition] || res.condition },
      { label: 'Eyeball L', value: `${res.eyeballLenMm.toFixed(1)} mm` },
      { label: 'Lens P', value: formatDioptre(res.P_spec, 2), tone: hasSpec ? 'accent' : '' },
      { label: 'Focus v', value: focusText, tone: res.isSharp ? 'good' : 'warn' },
      {
        label: 'Blur Spot',
        value: `Ø ${(res.blurMm * 2).toFixed(2)} mm`,
        tone: res.isSharp ? 'good' : 'warn',
      },
      {
        label: 'Far Pt',
        value: res.hasFiniteFarPoint ? formatDistCm(res.d_far_cm) : '∞',
        tone: res.hasFiniteFarPoint ? (res.isAlignedFar ? 'good' : 'warn') : '',
      },
      {
        label: 'Near Pt',
        value: res.isNearPointUnreachable ? '> ∞ (Virt)' : formatDistCm(res.d_near_cm),
        tone: res.isNearPointReceded ? (res.isAlignedNear ? 'good' : 'warn') : '',
      },
      { label: 'Ideal Lens', value: idealText, tone: 'accent' },
    ];
    if (hasSpec) {
      hudMetrics.push({
        label: 'Lens v_spec',
        value: res.hasVirtualImage
          ? `−${formatDistCm(res.d_virt_cm)}${res.isAlignedAny ? ' ✓' : ''}`
          : res.isSpecParallel
            ? '∞'
            : `+${formatDistCm(res.v_spec_cm)}`,
        tone: res.isAlignedAny ? 'good' : res.hasVirtualImage ? 'accent' : '',
      });
    }

    state.ui.setHUD({
      formulaLatex: 'P = \\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v} \\quad (\\text{Dioptres, D})',
      formulaText: 'P = 1/f = 1/u + 1/v (Dioptres, D)',
      badge,
      metrics: hudMetrics,
      note,
    });

    // 10. Lab Graph: Retina Blur Spot Diameter (mm) vs Spectacle Lens Power P (-10 to +10 D)
    if (typeof state.ui.setGraph === 'function') {
      const ptsY = [];
      const ptsZ = [];
      let yMax = 1.6;
      const samples = 120;
      for (let i = 0; i <= samples; i += 1) {
        const P = -10 + (i / samples) * 20;
        const Vin = propagateVergenceToEye(res.V0, P);
        const VoutY = Vin + res.P_eyeY + res.accGraph;
        const diaY = blurForVergence(VoutY, res.L_m).blurMm * 2;
        ptsY.push({ x: P, y: diaY });
        if (diaY > yMax) yMax = diaY;

        if (res.isAstig) {
          const VoutZ = Vin + res.P_eyeZ + res.accGraph;
          const diaZ = blurForVergence(VoutZ, res.L_m).blurMm * 2;
          ptsZ.push({ x: P, y: diaZ });
          if (diaZ > yMax) yMax = diaZ;
        }
      }
      yMax = Math.min(5.2, Math.max(1.2, Math.ceil(yMax * 2) / 2));

      const series = [
        {
          points: ptsY,
          color: '#38bdf8',
          width: 2.0,
          fill: res.isAstig ? null : 'rgba(56, 189, 248, 0.14)',
        },
      ];
      if (res.isAstig) {
        series.push({
          points: ptsZ,
          color: '#fbbf24',
          width: 1.8,
          dash: [4, 3],
        });
      }

      const guides = [];
      if (res.P_ideal >= -10 && res.P_ideal <= 10) {
        guides.push({
          x: res.P_ideal,
          color: '#34d399',
          dash: [4, 3],
          label: `Best ${formatDioptre(res.P_ideal, 1)}`,
        });
      }
      if (res.isAstig && res.P_idealZ >= -10 && res.P_idealZ <= 10) {
        guides.push({
          x: res.P_idealZ,
          color: '#fbbf24',
          dash: [3, 3],
          label: `Z ${formatDioptre(res.P_idealZ, 1)}`,
        });
      }

      const currentDiaY = blurForVergence(
        propagateVergenceToEye(res.V0, res.P_spec) + res.P_eyeY + res.accGraph,
        res.L_m
      ).blurMm * 2;

      state.ui.setGraph({
        title: 'Retina Blur Spot vs Lens Power',
        subtitle: res.isAstig
          ? 'Cyan: vertical Y meridian · Amber dashed: horizontal Z meridian'
          : `V-minimum touches 0 at ideal prescription (${formatDioptre(res.P_ideal, 2)})`,
        xLabel: 'Spectacle Lens Power P (D)',
        yLabel: 'Blur Diameter (mm)',
        xMin: -10,
        xMax: 10,
        yMin: 0,
        yMax,
        xTicks: 5,
        yTicks: 4,
        formatX: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}`,
        formatY: (v) => v.toFixed(1),
        guides,
        series,
        badgeText: res.isSharp ? 'Optimal Focus' : `Ideal: ${formatDioptre(res.P_ideal, 1)}`,
        currentPoint: {
          x: clamp(res.P_spec, -10, 10),
          y: currentDiaY,
          color: res.isSharp ? '#34d399' : '#fb7185',
        },
      });
    }
  },

  tick(elapsed) {
    if (!state || !state.currentRes) return;
    const res = state.currentRes;

    // 1. Gentle breathing caustic glow on the retinal blur disc & edge strip
    const pulse = 0.90 + 0.10 * Math.sin(elapsed * 3.2);
    const baseOpacity = res.isSharp ? 0.88 : clamp(0.48 + res.blurMm * 0.4, 0.48, 0.90);
    state.blurDiscMat.opacity = baseOpacity * pulse;
    state.blurEdgeMat.opacity = (res.isSharp ? 0.62 : clamp(0.32 + res.blurMm * 0.3, 0.32, 0.68)) * pulse;

    // 2. Pulsing focal star flare (emerald on sharp focus, rose/amber when unfocused)
    if (state.focusFlareY.visible) {
      const flarePulse = res.isSharp
        ? 0.86 + 0.18 * Math.sin(elapsed * 4.4)
        : 0.62 + 0.12 * Math.sin(elapsed * 3.5);
      state.focusFlareY.scale.set(flarePulse, flarePulse, 1);
      state.focusFlareYMat.rotation = elapsed * 0.28;
      state.focusFlareYMat.opacity = res.isSharp ? 0.95 : 0.86;
    }
    if (state.focusFlareZ.visible) {
      const zPulse = 0.60 + 0.11 * Math.sin(elapsed * 3.8 + 1.2);
      state.focusFlareZ.scale.set(zPulse, zPulse, 1);
      state.focusFlareZMat.rotation = -elapsed * 0.24;
    }

    // 3. Subtle shimmering suspensory zonule fibers
    state.zonuleMat.opacity = 0.56 + 0.14 * Math.sin(elapsed * 2.6);

    // 3b. Gentle luminous pulse & slow 3D diamond spin on Far/Near/Virtual axis pins
    if (state.farNearGroup.visible) {
      const pinPulse = 0.50 + 0.08 * Math.sin(elapsed * 3.1);
      if (state.farPin.group.visible) {
        state.farPin.haloSprite.scale.set(pinPulse, pinPulse, 1);
        state.farPin.headMesh.rotation.y = elapsed * 0.85;
      }
      if (state.nearPin.group.visible) {
        state.nearPin.haloSprite.scale.set(pinPulse, pinPulse, 1);
        state.nearPin.headMesh.rotation.y = elapsed * 0.85;
      }
      if (state.virtPin.group.visible) {
        const vPulse = 0.52 + 0.09 * Math.sin(elapsed * 3.6 + 1.0);
        state.virtPin.haloSprite.scale.set(vPulse, vPulse, 1);
        state.virtPin.headMesh.rotation.y = -elapsed * 1.05;
      }
      if (state.alignLockGroup.visible) {
        const lockScale = 1.0 + 0.13 * Math.sin(elapsed * 4.5);
        state.alignLockRing.scale.set(lockScale, lockScale, 1);
        const flareSz = 0.72 + 0.15 * Math.sin(elapsed * 4.5);
        state.alignLockFlare.scale.set(flareSz, flareSz, 1);
        state.alignLockFlareMat.rotation = elapsed * 0.35;
      }
    }

    // 4. Coherent animated light-pulse beads flowing along XY & XZ optical rays
    const speed = 0.34;
    const animateRaySet = (rays, active, baseSize) => {
      for (let i = 0; i < rays.length; i += 1) {
        const r = rays[i];
        const lastIdx = r.pathCount - 1;
        const totalLen = r.cumLen[lastIdx];
        if (!active || totalLen < 0.05) {
          for (const bead of r.beads) bead.visible = false;
          continue;
        }
        for (let k = 0; k < r.beads.length; k += 1) {
          const bead = r.beads[k];
          const u = (elapsed * speed + k / r.beads.length) % 1.0;
          const dist = u * totalLen;

          // Locate active polyline segment
          let seg = 0;
          while (seg < lastIdx - 1 && dist > r.cumLen[seg + 1]) seg += 1;
          const segStart = r.cumLen[seg];
          const segLen = Math.max(1e-4, r.cumLen[seg + 1] - segStart);
          const localT = clamp((dist - segStart) / segLen, 0, 1);

          _vPulse.lerpVectors(r.pathPts[seg], r.pathPts[seg + 1], localT);
          bead.position.copy(_vPulse);
          bead.visible = true;

          // Smooth fade-in at ray entrance & dissolve cleanly into retina
          const edgeFade = smoothstep(0.0, 0.07, u) * smoothstep(1.0, 0.92, u);
          // Slight optical intensification near focal convergence
          const focusProximity = Math.exp(-Math.pow((_vPulse.x - state.xFocusYVis) * 1.1, 2));
          const sz = baseSize * (0.92 + 0.28 * focusProximity);
          bead.scale.set(sz, sz, 1);
          bead.material.opacity = edgeFade * (0.78 + 0.20 * focusProximity);
        }
      }
    };

    animateRaySet(state.xyRays, true, 0.25);
    animateRaySet(state.xzRays, res.isAstig, 0.21);
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};

/**
 * Refresh a sprite's canvas texture only when its displayed string or styling actually changes.
 */
function updateSpriteText(sprite, text, color, opts = {}) {
  const bg = opts.bg ?? 'rgba(8, 13, 24, 0.78)';
  const borderColor = opts.borderColor ?? 'rgba(148, 163, 184, 0.35)';
  const fontSize = opts.fontSize ?? 26;
  const scale = opts.scale ?? 0.0096;
  const fontWeight = opts.fontWeight ?? '600';
  const paddingX = opts.paddingX ?? 16;
  const paddingY = opts.paddingY ?? 9;
  const key = `${text}|${color}|${bg}|${borderColor}|${fontSize}|${scale}|${fontWeight}|${paddingX}|${paddingY}`;
  if (sprite.userData.labelKey === key) return;
  sprite.userData.labelKey = key;

  const fresh = createTextSprite(text, {
    fontSize,
    color,
    bg,
    borderColor,
    paddingX,
    paddingY,
    scale,
    fontWeight,
  });
  const oldMat = sprite.material;
  const oldMap = oldMat.map;
  sprite.material = fresh.material;
  sprite.scale.copy(fresh.scale);
  if (oldMap) oldMap.dispose();
  if (oldMat) oldMat.dispose();
}

export default eyeDefectsExperiment;
