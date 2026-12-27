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
const R_SPEC_FRAME = 1.38;
const R_RAY_PUPIL = 0.56; // Visual half-height of ray bundle inside pupil
const R_RAY_PUPIL_Z = 0.52; // Visual half-width of XZ ray bundle (astigmatism)
const XY_FRACS = [-1.0, -0.5, 0.0, 0.5, 1.0];
const XZ_FRACS = [-1.0, 0.0, 1.0];

const SHARP_THRESHOLD_MM = 0.14;
const MAX_BLUR_DISPLAY_MM = 2.6;
const MAX_FOCUS_EXT_WORLD = 3.5;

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
  sclera: 0xe6eaf2,
  iris: 0x38bdf8,
  glassSpec: 0xbae6fd,
});

// ─── Module State ────────────────────────────────────────────────────
let state = null;

// Scratch vectors to avoid per-update allocations
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pD = new THREE.Vector3();

// ─── Optical Physics Helpers (Dioptre / Metre Model) ─────────────────
function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

function formatDioptre(val, digits = 2) {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 0.005 ? 0 : val;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(digits)} D`;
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
  };
}

// ─── Procedural 3D Geometry Builders ──────────────────────────────────
/**
 * Revolved eyeball shell profile in normalized axial coordinates (0 = lens plane, 1 = normal retina apex).
 * After rotation.z = -Math.PI/2, local +Y becomes world +X, and phiLength = Math.PI
 * exposes the open cutaway cleanly toward the +Z viewer.
 */
function buildCutawayShellLathe(radiusScale, radialOffset, segs = 48, arcSteps = 32) {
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
 * Partial glowing retina arc lining the posterior inner chamber of the eyeball.
 */
function buildRetinaArcLathe(radiusScale = 0.945, segs = 44, arcSteps = 26) {
  const c = 0.40;
  const R = 0.60;
  const yMax = 2.52 * radiusScale;
  const thetaMax = 1.18; // ~68° from posterior pole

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
  return { geom, pts };
}

/**
 * Cross-section rim curve lying cleanly in the XY cutaway plane (z = 0) from top to bottom.
 */
function buildCutRimTube(pts, tubeRadius, color, emissive = 0x000000, emissiveIntensity = 0) {
  const upper = [];
  for (let i = 0; i < pts.length; i += 1) {
    upper.push(new THREE.Vector3(pts[i].y, pts[i].x, 0));
  }
  const lower = [];
  for (let i = pts.length - 2; i >= 0; i -= 1) {
    lower.push(new THREE.Vector3(pts[i].y, -pts[i].x, 0));
  }
  const curve = new THREE.CatmullRomCurve3(upper.concat(lower));
  const geom = new THREE.TubeGeometry(curve, 64, tubeRadius, 10, false);
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.45,
    metalness: 0.08,
  });
  return new THREE.Mesh(geom, mat);
}

/**
 * Transparent anterior Cornea dome curving from the limbus (x = -0.30) forward to x = -1.06.
 */
function buildCorneaDome() {
  const pts = [];
  const steps = 20;
  const rRim = 1.54;
  const xRim = -0.28;
  const bulge = 0.78;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = (t * Math.PI) / 2;
    const r = rRim * Math.cos(angle);
    const x = xRim - bulge * Math.sin(angle);
    pts.push(new THREE.Vector2(r, x));
  }
  // Cut open slightly toward +Z (phi ∈ [0.22π, 1.78π]) or full translucent glass dome
  const geom = new THREE.LatheGeometry(pts, 40, Math.PI / 2, Math.PI);
  geom.rotateZ(-Math.PI / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a smooth biconvex or biconcave spherical glass lens profile aligned along the X axis.
 */
function buildGlassLensGeometry(radius, centerThickness, edgeThickness, segs = 40, radialSteps = 14) {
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

function createSpectacleLensMesh(type, focalCm) {
  const powerAbs = clamp(100 / Math.max(10, focalCm), 0.8, 10.0);
  const strength = clamp(powerAbs / 8.0, 0.2, 1.0);
  const isConvex = type === 'convex';
  const cThick = isConvex ? 0.14 + 0.28 * strength : 0.08;
  const eThick = isConvex ? 0.06 : 0.14 + 0.30 * strength;
  return buildGlassLensGeometry(R_SPEC_FRAME - 0.04, cThick, eThick, 40, 14);
}

/**
 * Soft glowing radial blur texture for the retinal image spot.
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
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.78)');
  grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Draw the inverted Snellen eye-chart 'E' / 'F' preview onto the live retina canvas.
 */
function drawRetinaPreview(ctx, w, h, res) {
  ctx.save();
  ctx.filter = 'none';

  // Warm dark retinal fundus backdrop
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 6, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bg.addColorStop(0, '#3d151d');
  bg.addColorStop(0.58, '#230d14');
  bg.addColorStop(1, '#10070c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle retinal fovea target rings
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.36, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(w / 2, 10);
  ctx.lineTo(w / 2, h - 10);
  ctx.moveTo(14, h / 2);
  ctx.lineTo(w - 14, h / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Render the inverted eye-chart glyphs ('E' and smaller 'F')
  const drawGlyphs = (targetCtx) => {
    targetCtx.fillStyle = '#fef3c7';
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    // Optical image on retina is inverted (180° rotated)
    targetCtx.save();
    targetCtx.translate(w / 2, h / 2 - 4);
    targetCtx.rotate(Math.PI);
    targetCtx.font = "800 72px 'JetBrains Mono', 'Inter', monospace";
    targetCtx.fillText('E', -22, 0);
    targetCtx.font = "800 54px 'JetBrains Mono', 'Inter', monospace";
    targetCtx.fillStyle = '#fde68a';
    targetCtx.fillText('F', 30, 8);
    // Subtle chart bar beneath (appears above when inverted)
    targetCtx.fillStyle = 'rgba(253, 230, 138, 0.65)';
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

  // Crisp subtle top label badge on canvas
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = res.isSharp ? 'rgba(52, 211, 153, 0.92)' : 'rgba(251, 191, 36, 0.92)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('RETINA · INVERTED 180°', 8, 7);

  ctx.restore();
}

// ─── Experiment Module Definition ────────────────────────────────────
const eyeDefectsExperiment = {
  id: 'eyeDefects',
  hideOpticalBench: true,
  title: 'Eye Defects & Corrective Lenses',
  shortTitle: 'Eye Defects',
  formulaPreview: 'P = 1/f (Dioptres)',
  description:
    'Explore myopia, hypermetropia, presbyopia, and astigmatism with an interactive cutaway human eyeball, real dioptre vergence optics, and live retinal blur preview.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [0.4, 3.2, 13.8],
    target3D: [0.6, 2.5, 0],
    view2D: 'side',
    orthoHeight: 8.8,
    target2D: [0.6, 2.5, 0],
  },

  defaultParams: {
    eyeCondition: 'myopia',
    objectMode: 'distant',
    objectDist: 25,
    eyeballLenMm: 26.2,
    lensType: 'none',
    lensFocalCm: 35,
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
      key: 'showLabels',
      type: 'toggle',
      label: 'Show Labels',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'eyeDefectsRoot';
    scene.add(root);

    // Subtle dark-slate optical backdrop glow & axis line
    const axisLine = createDashedLine(
      new THREE.Vector3(-8.2, AXIS_Y, 0),
      new THREE.Vector3(9.6, AXIS_Y, 0),
      0x475569,
      0.3,
      0.2,
      0.55
    );
    root.add(axisLine);

    // Ambient soft accent light aimed at eyeball interior
    const eyeFillLight = new THREE.PointLight(0xffeedd, 1.4, 18);
    eyeFillLight.position.set(1.8, AXIS_Y + 0.6, 5.2);
    root.add(eyeFillLight);

    // ─── Eyeball Cutaway Shell (scales smoothly along X behind x = 0) ──
    const eyeShellGroup = new THREE.Group();
    eyeShellGroup.position.set(0, AXIS_Y, 0);
    root.add(eyeShellGroup);

    const scleraData = buildCutawayShellLathe(1.0, 0.0, 48, 32);
    const scleraMat = new THREE.MeshStandardMaterial({
      color: COLORS.sclera,
      roughness: 0.42,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const scleraMesh = new THREE.Mesh(scleraData.geom, scleraMat);
    eyeShellGroup.add(scleraMesh);

    const choroidData = buildCutawayShellLathe(0.968, 0.0, 46, 30);
    const choroidMat = new THREE.MeshStandardMaterial({
      color: COLORS.choroid,
      roughness: 0.62,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const choroidMesh = new THREE.Mesh(choroidData.geom, choroidMat);
    eyeShellGroup.add(choroidMesh);

    const retinaData = buildRetinaArcLathe(0.945, 44, 26);
    const retinaMat = new THREE.MeshStandardMaterial({
      color: COLORS.retinaGold,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      roughness: 0.38,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const retinaMesh = new THREE.Mesh(retinaData.geom, retinaMat);
    eyeShellGroup.add(retinaMesh);

    // Clean cut-wall cross-section rims at z = 0
    eyeShellGroup.add(buildCutRimTube(scleraData.pts, 0.055, 0xdbe2ee));
    eyeShellGroup.add(buildCutRimTube(choroidData.pts, 0.036, 0x8f263c));
    eyeShellGroup.add(buildCutRimTube(retinaData.pts, 0.032, 0xfbbf24, 0xf59e0b, 0.75));

    // Faint vitreous humour tint on the inner back wall
    const vitreousMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.06,
      roughness: 0.15,
      metalness: 0.0,
      depthWrite: false,
      side: THREE.BackSide,
    });
    const vitreousMesh = new THREE.Mesh(choroidData.geom.clone(), vitreousMat);
    vitreousMesh.scale.set(0.95, 0.95, 0.95);
    eyeShellGroup.add(vitreousMesh);

    // ─── Optic Nerve (tracks posterior pole of eyeball) ────────────────
    const opticNerveGroup = new THREE.Group();
    const nerveCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.45, -0.18),
      new THREE.Vector3(1.15, -0.58, -0.26),
      new THREE.Vector3(2.35, -0.95, -0.34),
    ]);
    const nerveGeom = new THREE.TubeGeometry(nerveCurve, 20, 0.32, 16, false);
    const nerveMat = new THREE.MeshStandardMaterial({
      color: 0xdccaa8,
      roughness: 0.58,
      metalness: 0.04,
    });
    opticNerveGroup.add(new THREE.Mesh(nerveGeom, nerveMat));
    // Dark inner nerve cap at end
    const nerveEndMat = new THREE.MeshStandardMaterial({ color: 0xb99a74, roughness: 0.7 });
    const nerveCap = new THREE.Mesh(new THREE.SphereGeometry(0.30, 14, 12), nerveEndMat);
    nerveCap.position.set(2.35, -0.95, -0.34);
    opticNerveGroup.add(nerveCap);
    opticNerveGroup.position.set(L_REF_WORLD - 0.1, AXIS_Y, 0);
    root.add(opticNerveGroup);

    // ─── Cornea, Iris & Accommodation-Animated Crystalline Lens ────────
    const corneaGeom = buildCorneaDome();
    const corneaMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.0,
      transmission: 0.55,
      ior: 1.376,
      thickness: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const corneaMesh = new THREE.Mesh(corneaGeom, corneaMat);
    corneaMesh.position.set(0, AXIS_Y, 0);
    root.add(corneaMesh);

    // Iris cross-section upper & lower curved flaps at x = -0.32
    const irisMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.25,
      roughness: 0.42,
      metalness: 0.12,
    });
    const irisRingGeom = new THREE.TorusGeometry(1.12, 0.07, 12, 32, Math.PI);
    const irisArc = new THREE.Mesh(irisRingGeom, irisMat);
    irisArc.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    irisArc.position.set(-0.30, AXIS_Y, 0);
    root.add(irisArc);

    const irisFlapGeom = new THREE.CapsuleGeometry(0.068, 0.72, 6, 12);
    const irisTop = new THREE.Mesh(irisFlapGeom, irisMat);
    irisTop.position.set(-0.30, AXIS_Y + 1.04, 0.02);
    const irisBot = new THREE.Mesh(irisFlapGeom, irisMat);
    irisBot.position.set(-0.30, AXIS_Y - 1.04, 0.02);
    root.add(irisTop, irisBot);

    // Crystalline biconvex lens centered at x = 0.0 (scales slightly along X with accommodation)
    const eyeLensGeom = buildGlassLensGeometry(0.95, 0.42, 0.09, 36, 14);
    const eyeLensMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.46,
      roughness: 0.08,
      metalness: 0.02,
      transmission: 0.5,
      ior: 1.42,
      thickness: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const eyeLensMesh = new THREE.Mesh(eyeLensGeom, eyeLensMat);
    eyeLensMesh.position.set(X_EYE_LENS, AXIS_Y, 0);
    root.add(eyeLensMesh);

    const eyeLensRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.022, 8, 36, Math.PI),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.65 })
    );
    eyeLensRim.rotation.set(0, Math.PI / 2, -Math.PI / 2);
    eyeLensRim.position.set(X_EYE_LENS, AXIS_Y, 0);
    root.add(eyeLensRim);

    // Subtle ciliary suspensory ligament bars
    const cilMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5 });
    const cilGeom = new THREE.CylinderGeometry(0.025, 0.025, 0.62, 8);
    const cilTop = new THREE.Mesh(cilGeom, cilMat);
    cilTop.position.set(X_EYE_LENS, AXIS_Y + 1.28, -0.02);
    const cilBot = new THREE.Mesh(cilGeom, cilMat);
    cilBot.position.set(X_EYE_LENS, AXIS_Y - 1.28, -0.02);
    root.add(cilTop, cilBot);

    // ─── Optional Corrective Spectacle Lens (x = -1.65) ────────────────
    const specGroup = new THREE.Group();
    specGroup.position.set(X_SPEC, AXIS_Y, 0);
    specGroup.visible = false;
    root.add(specGroup);

    const specGlassMat = new THREE.MeshPhysicalMaterial({
      color: COLORS.glassSpec,
      transparent: true,
      opacity: 0.44,
      roughness: 0.05,
      metalness: 0.05,
      transmission: 0.65,
      ior: 1.52,
      thickness: 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const specGlassMesh = new THREE.Mesh(createSpectacleLensMesh('concave', 35), specGlassMat);
    specGroup.add(specGlassMesh);

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.28,
      metalness: 0.85,
    });
    const specFrameRing = new THREE.Mesh(new THREE.TorusGeometry(R_SPEC_FRAME, 0.048, 14, 48), frameMat);
    specFrameRing.rotation.y = Math.PI / 2;
    specGroup.add(specFrameRing);

    // Subtle upper/lower titanium bridge accent on spectacle rim
    const templeMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.35,
      metalness: 0.8,
    });
    const noseBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.36, 8), templeMat);
    noseBridge.position.set(0, 0, -R_SPEC_FRAME - 0.14);
    noseBridge.rotation.x = Math.PI / 2;
    specGroup.add(noseBridge);

    // ─── Fovea Target & Retinal Blur Spot Ring ─────────────────────────
    const foveaDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false })
    );
    root.add(foveaDot);

    const blurTex = createBlurDiscTexture();
    const blurDiscMat = new THREE.MeshBasicMaterial({
      map: blurTex,
      color: COLORS.focusMiss,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const blurDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 32), blurDiscMat);
    blurDisc.rotation.y = Math.PI / 2;
    blurDisc.renderOrder = 16;
    root.add(blurDisc);

    // Focus marker dots (XY vertical focus & XZ horizontal focus for astigmatism)
    const focusDotY = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 18, 14),
      new THREE.MeshBasicMaterial({ color: COLORS.focusMiss, toneMapped: false })
    );
    focusDotY.renderOrder = 18;
    root.add(focusDotY);

    const focusDotZ = new THREE.Mesh(
      new THREE.SphereGeometry(0.10, 16, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.focusZ, toneMapped: false })
    );
    focusDotZ.renderOrder = 18;
    focusDotZ.visible = false;
    root.add(focusDotZ);

    // Thin vertical focal line marker in Astigmatism mode
    const focalLineY = createLaserRay(COLORS.rayY, 0.025, 0.055);
    focalLineY.visible = false;
    root.add(focalLineY);
    const focalLineZ = createLaserRay(COLORS.rayZ, 0.025, 0.055);
    focalLineZ.visible = false;
    root.add(focalLineZ);

    // Subtle incoming object arrow shown for Near / Custom object distances
    const objArrowGroup = new THREE.Group();
    const objStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.15, 10),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, toneMapped: false })
    );
    objStem.position.y = 0.575;
    const objHead = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.3, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false })
    );
    objHead.position.y = 1.25;
    objArrowGroup.add(objStem, objHead);
    objArrowGroup.position.set(X_RAY_START + 0.15, AXIS_Y, 0);
    objArrowGroup.visible = false;
    root.add(objArrowGroup);

    // ─── Ray Bundles (5 XY plane rays + 3 XZ astigmatism rays) ─────────
    const xyRays = XY_FRACS.map(() => ({
      inRay: createLaserRay(COLORS.rayY, 0.028, 0.072),
      gapRay: createLaserRay(COLORS.rayY, 0.028, 0.072),
      outRay: createLaserRay(COLORS.rayY, 0.028, 0.072),
      extRay: createDashedLine(new THREE.Vector3(), new THREE.Vector3(), COLORS.rayBehind, 0.18, 0.12, 0.85),
    }));
    for (const r of xyRays) {
      root.add(r.inRay, r.gapRay, r.outRay, r.extRay);
    }

    const xzRays = XZ_FRACS.map(() => ({
      inRay: createLaserRay(COLORS.rayZ, 0.024, 0.062),
      gapRay: createLaserRay(COLORS.rayZ, 0.024, 0.062),
      outRay: createLaserRay(COLORS.rayZ, 0.024, 0.062),
      extRay: createDashedLine(new THREE.Vector3(), new THREE.Vector3(), COLORS.rayZ, 0.18, 0.12, 0.72),
    }));
    for (const r of xzRays) {
      root.add(r.inRay, r.gapRay, r.outRay, r.extRay);
    }

    // ─── Floating Anatomical Labels ────────────────────────────────────
    const labelsGroup = new THREE.Group();
    root.add(labelsGroup);

    const lblCornea = createTextSprite('Cornea', { fontSize: 28, color: '#bae6fd', scale: 0.010 });
    lblCornea.position.set(-0.92, AXIS_Y + 2.02, 0);
    const lblEyeLens = createTextSprite('Eye Lens', { fontSize: 28, color: '#7dd3fc', scale: 0.010 });
    lblEyeLens.position.set(0.0, AXIS_Y - 1.98, 0);
    const lblRetina = createTextSprite('Retina', { fontSize: 28, color: '#fcd34d', scale: 0.010 });
    const lblOpticNerve = createTextSprite('Optic Nerve', { fontSize: 26, color: '#e2e8f0', scale: 0.0095 });
    const lblSpec = createTextSprite('Spectacle Lens', { fontSize: 26, color: '#e0f2fe', scale: 0.0098 });
    lblSpec.position.set(X_SPEC, AXIS_Y + 1.92, 0);
    const lblSource = createTextSprite('Parallel rays (∞)', { fontSize: 26, color: '#cbd5e1', scale: 0.0095 });
    lblSource.position.set(-4.55, AXIS_Y + 1.25, 0);
    const lblFocusY = createTextSprite('Focus', { fontSize: 26, color: '#34d399', scale: 0.0098 });
    const lblFocusZ = createTextSprite('Z Focus', { fontSize: 26, color: '#fbbf24', scale: 0.0095 });
    lblFocusZ.visible = false;

    labelsGroup.add(lblCornea, lblEyeLens, lblRetina, lblOpticNerve, lblSpec, lblSource, lblFocusY, lblFocusZ);

    state = {
      root,
      ui,
      lastEyeCondition: null,
      lastSpecKey: '',
      eyeShellGroup,
      opticNerveGroup,
      eyeLensMesh,
      specGroup,
      specGlassMesh,
      specGlassMat,
      foveaDot,
      blurDisc,
      blurDiscMat,
      focusDotY,
      focusDotZ,
      focalLineY,
      focalLineZ,
      objArrowGroup,
      xyRays,
      xzRays,
      labelsGroup,
      lblRetina,
      lblOpticNerve,
      lblSpec,
      lblSource,
      lblFocusY,
      lblFocusZ,
      currentRes: null,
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
    state.eyeShellGroup.scale.set(L_world / L_REF_WORLD, 1, 1);
    state.opticNerveGroup.position.set(L_world - 0.1, AXIS_Y, 0);

    // 2. Visible crystalline lens thickening with accommodation (real physics animation!)
    const lensBulgeX = 1.0 + res.accActual * 0.115;
    state.eyeLensMesh.scale.set(lensBulgeX, 1.0 - res.accActual * 0.015, 1.0);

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
      state.specGlassMat.color.setHex(res.lensType === 'convex' ? 0xfde68a : 0xbae6fd);
    }

    // 4. Trace 5 XY-plane rays (vertical meridian)
    const xFocusYRaw = res.v_mmY * MM_TO_WORLD;
    const isBehindY = xFocusYRaw > xRetina + 0.02;
    const xFocusYVis = clamp(xFocusYRaw, 0.35, xRetina + MAX_FOCUS_EXT_WORLD);

    const specBendFactor = res.P_spec * 0.016;
    const divergeSlopeScale =
      res.objectMode === 'distant' ? 0 : 0.62 / Math.max(0.45, Math.min(2.2, res.u_m * 2.2));

    for (let i = 0; i < state.xyRays.length; i += 1) {
      const r = state.xyRays[i];
      const frac = XY_FRACS[i];
      const yEyeOff = frac * R_RAY_PUPIL;
      const ySpecOff = clamp(yEyeOff * (1 + specBendFactor), -1.18, 1.18);
      const yStartOff = ySpecOff * (1 - divergeSlopeScale);

      _pA.set(X_RAY_START, AXIS_Y + yStartOff, 0);
      _pB.set(X_SPEC, AXIS_Y + ySpecOff, 0);
      _pC.set(X_EYE_LENS, AXIS_Y + yEyeOff, 0);

      // Incoming segments
      if (hasSpec) {
        r.inRay.setEndpoints(_pA, _pB, 0.92, COLORS.rayY);
        r.gapRay.setEndpoints(_pB, _pC, 0.96, COLORS.rayY);
      } else {
        // Unbroken straight ray from source straight to eye lens when no glasses
        const ySpecFree = yEyeOff * (1 - divergeSlopeScale * 0.25);
        _pA.set(X_RAY_START, AXIS_Y + yEyeOff * (1 - divergeSlopeScale), 0);
        r.inRay.setEndpoints(_pA, _pC, 0.94, COLORS.rayY);
        r.gapRay.visible = false;
        void ySpecFree;
      }

      // Exit slope from eye lens through true focus point (xFocusYRaw, AXIS_Y)
      const slopeY = -yEyeOff / Math.max(0.25, xFocusYRaw);
      const yAtRetina = AXIS_Y + yEyeOff + slopeY * xRetina;
      _pD.set(xRetina, yAtRetina, 0);

      r.outRay.setEndpoints(_pC, _pD, 0.96, res.isSharp ? 0x67e8f9 : COLORS.rayY);

      if (isBehindY) {
        r.extRay.visible = true;
        const yAtExt = AXIS_Y + yEyeOff + slopeY * xFocusYVis;
        r.extRay.setEndpoints(_pD, new THREE.Vector3(xFocusYVis, yAtExt, 0), COLORS.rayBehind, 0.85);
      } else {
        r.extRay.visible = false;
      }
    }

    // 5. Astigmatism XZ-plane horizontal ray bundle (3 rays in amber)
    const xFocusZRaw = res.v_mmZ * MM_TO_WORLD;
    const isBehindZ = xFocusZRaw > xRetina + 0.02;
    const xFocusZVis = clamp(xFocusZRaw, 0.35, xRetina + MAX_FOCUS_EXT_WORLD);

    for (let i = 0; i < state.xzRays.length; i += 1) {
      const r = state.xzRays[i];
      if (!res.isAstig) {
        r.inRay.visible = false;
        r.gapRay.visible = false;
        r.outRay.visible = false;
        r.extRay.visible = false;
        continue;
      }
      const frac = XZ_FRACS[i];
      const zEyeOff = frac * R_RAY_PUPIL_Z;
      const zSpecOff = clamp(zEyeOff * (1 + specBendFactor), -1.12, 1.12);
      const zStartOff = zSpecOff * (1 - divergeSlopeScale);

      _pA.set(X_RAY_START, AXIS_Y, zStartOff);
      _pB.set(X_SPEC, AXIS_Y, zSpecOff);
      _pC.set(X_EYE_LENS, AXIS_Y, zEyeOff);

      if (hasSpec) {
        r.inRay.setEndpoints(_pA, _pB, 0.85, COLORS.rayZ);
        r.gapRay.setEndpoints(_pB, _pC, 0.90, COLORS.rayZ);
      } else {
        r.inRay.setEndpoints(_pA, _pC, 0.88, COLORS.rayZ);
        r.gapRay.visible = false;
      }

      const slopeZ = -zEyeOff / Math.max(0.25, xFocusZRaw);
      const zAtRetina = zEyeOff + slopeZ * xRetina;
      _pD.set(xRetina, AXIS_Y, zAtRetina);
      r.outRay.setEndpoints(_pC, _pD, 0.92, COLORS.rayZ);

      if (isBehindZ) {
        r.extRay.visible = true;
        const zAtExt = zEyeOff + slopeZ * xFocusZVis;
        r.extRay.setEndpoints(_pD, new THREE.Vector3(xFocusZVis, AXIS_Y, zAtExt), COLORS.rayZ, 0.78);
      } else {
        r.extRay.visible = false;
      }
    }

    // 6. Focus point dots, astigmatic focal lines, and retinal blur spot ring
    const sharpColor = res.isSharp ? COLORS.focusSharp : COLORS.focusMiss;
    state.foveaDot.position.set(xRetina, AXIS_Y, 0);
    state.focusDotY.position.set(xFocusYVis, AXIS_Y, 0);
    state.focusDotY.material.color.setHex(res.isAstig ? COLORS.rayY : sharpColor);
    state.focusDotY.visible = xFocusYRaw <= xRetina + MAX_FOCUS_EXT_WORLD;

    state.focusDotZ.visible = res.isAstig && xFocusZRaw <= xRetina + MAX_FOCUS_EXT_WORLD;
    if (state.focusDotZ.visible) {
      state.focusDotZ.position.set(xFocusZVis, AXIS_Y, 0);
    }

    if (res.isAstig) {
      state.focalLineY.visible = true;
      state.focalLineY.setEndpoints(
        new THREE.Vector3(xFocusYVis, AXIS_Y, -0.45),
        new THREE.Vector3(xFocusYVis, AXIS_Y, 0.45),
        0.92,
        COLORS.rayY
      );
      state.focalLineZ.visible = true;
      state.focalLineZ.setEndpoints(
        new THREE.Vector3(xFocusZVis, AXIS_Y - 0.45, 0),
        new THREE.Vector3(xFocusZVis, AXIS_Y + 0.45, 0),
        0.92,
        COLORS.rayZ
      );
    } else {
      state.focalLineY.visible = false;
      state.focalLineZ.visible = false;
    }

    // Glowing blur disc right on the posterior retina
    state.blurDisc.position.set(xRetina - 0.04, AXIS_Y, 0);
    const scaleY = res.isSharp ? 0.14 : clamp(0.14 + res.blurMmY * 1.45, 0.14, 1.15);
    const scaleZ = res.isAstig
      ? clamp(0.14 + res.blurMmZ * 1.45, 0.14, 1.15)
      : scaleY;
    state.blurDisc.scale.set(scaleZ, scaleY, 1);
    state.blurDiscMat.color.setHex(res.isAstig ? 0xf59e0b : sharpColor);
    state.blurDiscMat.opacity = res.isSharp ? 0.85 : clamp(0.45 + res.blurMm * 0.4, 0.45, 0.88);

    // Incoming object arrow indicator
    state.objArrowGroup.visible = res.objectMode !== 'distant';

    // 7. Labels
    state.labelsGroup.visible = Boolean(params.showLabels);
    if (params.showLabels) {
      state.lblRetina.position.set(xRetina - 0.15, AXIS_Y + 2.38, 0);
      state.lblOpticNerve.position.set(xRetina + 1.55, AXIS_Y - 1.55, -0.2);
      state.lblSpec.visible = hasSpec;

      const srcText =
        res.objectMode === 'distant'
          ? 'Parallel rays (∞)'
          : `Object u = ${Math.round(res.u_m * 100)} cm`;
      updateSpriteText(state.lblSource, srcText, '#cbd5e1');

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
      state.lblFocusY.position.set(clamp(xFocusYVis, 0.9, 8.8), AXIS_Y - 1.15, 0);

      state.lblFocusZ.visible = res.isAstig;
      if (res.isAstig) {
        updateSpriteText(state.lblFocusZ, `Z Focus (${res.v_mmZ.toFixed(1)} mm)`, '#fcd34d');
        state.lblFocusZ.position.set(clamp(xFocusZVis, 0.9, 8.8), AXIS_Y + 1.15, 0);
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

    const note = res.isAstig
      ? 'Cylindrical cornea (+3.0 D on vertical Y vs Z) produces two separate focal lines — spherical lenses alone cannot focus both at once.'
      : res.condition === 'presbyopia'
        ? `Presbyopia limits accommodation to +${res.maxAcc.toFixed(2)} D (active: +${res.accActual.toFixed(2)} D). Try a convex (+) reading lens.`
        : `Active accommodation: +${res.accActual.toFixed(2)} D / +${res.maxAcc.toFixed(2)} D max.`;

    state.ui.setHUD({
      formulaLatex: 'P = \\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v} \\quad (\\text{Dioptres, D})',
      formulaText: 'P = 1/f = 1/u + 1/v (Dioptres, D)',
      badge,
      metrics: [
        { label: 'Condition', value: CONDITION_LABELS[res.condition] || res.condition },
        { label: 'Eyeball L', value: `${res.eyeballLenMm.toFixed(1)} mm` },
        { label: 'Lens P', value: formatDioptre(res.P_spec, 2), tone: hasSpec ? 'accent' : '' },
        { label: 'Focus v', value: focusText, tone: res.isSharp ? 'good' : 'warn' },
        {
          label: 'Blur Spot',
          value: `Ø ${(res.blurMm * 2).toFixed(2)} mm`,
          tone: res.isSharp ? 'good' : 'warn',
        },
        { label: 'Ideal Lens', value: idealText, tone: 'accent' },
      ],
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
    // Gentle subtle breathing glow on the retinal blur spot
    const pulse = 0.92 + 0.08 * Math.sin(elapsed * 3.2);
    const res = state.currentRes;
    const baseOpacity = res.isSharp ? 0.85 : clamp(0.45 + res.blurMm * 0.4, 0.45, 0.88);
    state.blurDiscMat.opacity = baseOpacity * pulse;
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};

/**
 * Refresh a sprite's canvas texture only when its displayed string or color actually changes.
 */
function updateSpriteText(sprite, text, color) {
  const key = `${text}|${color}`;
  if (sprite.userData.labelKey === key) return;
  sprite.userData.labelKey = key;

  const fresh = createTextSprite(text, {
    fontSize: 26,
    color,
    scale: 0.0096,
  });
  const oldMat = sprite.material;
  const oldMap = oldMat.map;
  sprite.material = fresh.material;
  sprite.scale.copy(fresh.scale);
  if (oldMap) oldMap.dispose();
  if (oldMat) oldMat.dispose();
}

export default eyeDefectsExperiment;
