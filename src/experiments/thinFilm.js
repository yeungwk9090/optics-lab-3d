import * as THREE from 'three';
import {
  wavelengthToRGB,
  whiteLightSamples,
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Preset Configurations ───────────────────────────────────────────
const PRESETS = {
  soap: { n1: 1.00, n2: 1.33, n3: 1.00, thicknessNm: 210 },
  oil: { n1: 1.00, n2: 1.48, n3: 1.33, thicknessNm: 280 },
  ar: { n1: 1.00, n2: 1.38, n3: 1.52, thicknessNm: 100 },
};

// ─── Scene Geometry Constants (XY plane, z = 0) ──────────────────────
const SLAB_HALF_W = 6.2;
const SLAB_DEPTH = 3.8;
const Y_TOP = 3.2;
const Y_SUB_BOT = -2.2;
const FILM_H_MIN = 0.45;
const FILM_H_MAX = 2.2;
const P1_X = -1.8;
const INC_LEN = 3.7;
const REFL_LEN = 4.0;
const TRANS_LEN = 2.6;
const WAVE_SAMPLES = 96;
const RESULTANT_SAMPLES = 72;
const WAVE_K_REF = 5.4; // visual wave number at 550 nm reference
const WAVE_OMEGA = 5.0;
const MAX_WAVE_AMP = 0.34;
const RESULTANT_BAR_X0 = 2.75;
const RESULTANT_BAR_X1 = 5.85;
const RESULTANT_BAR_Y = -1.1;
const RESULTANT_MAX_AMP = 0.38;

// ─── White-Light Spectral Integration Cache ──────────────────────────
const WHITE_SAMPLES = whiteLightSamples(33, 380, 700);
const W_SUM_R = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.r, 0) || 1;
const W_SUM_G = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.g, 0) || 1;
const W_SUM_B = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.b, 0) || 1;

// ─── Module Runtime State ────────────────────────────────────────────
let rootGroup = null;
let uiBridge = null;

let lastPreset = null;
let lastPresetIndices = null;
let isApplyingPreset = false;
let lastElapsed = 0;

// 3D objects
let filmMesh = null;
let filmMat = null;
let filmEdges = null;
let topInterfaceLine = null;
let botInterfaceLine = null;

let subMesh = null;
let subMat = null;
let subEdges = null;
let subEdgeMat = null;

let emitterGroup = null;
let incRay = null;
let ray1 = null;
let rayRefrDown = null;
let rayRefrUp = null;
let ray2 = null;
let rayTrans = null;

let dotP1 = null;
let dotPBot = null;
let dotP2 = null;

let normalP1 = null;
let normalPBot = null;
let normalP2 = null;
let wavefrontLine = null;

let arcTheta1 = null;
let arcTheta2 = null;

// Wave lines
let wave1Line = null;
let wave1Mat = null;
let wave2Line = null;
let wave2Mat = null;
let waveResLine = null;
let waveResMat = null;
let resFrameGroup = null;
let resAxisLine = null;
let resLabelSprite = null;

// Dynamic text sprites (disposed cleanly on update)
let labelN1 = null;
let labelN2 = null;
let labelN3 = null;
let labelShiftTop = null;
let labelShiftBot = null;
let labelTheta1 = null;
let labelTheta2 = null;
let labelRay1 = null;
let labelRay2 = null;
let labelWaveLegend = null;

// Cached live physics state for tick()
let simState = {
  sourceMode: 'white',
  wavelength: 550,
  lambdaRef: 550,
  topShiftPi: true,
  botShiftPi: false,
  netShifts: 1,
  tirTop: false,
  tirBot: false,
  deltaRef: 0,
  r12Amp: 0.15,
  r23Amp: 0.15,
  resNorm: 0.5,
  resPhase: 0,
  resColorHex: 0x38bdf8,
  waveColorHex: 0x34d399,
  p1: new THREE.Vector3(P1_X, Y_TOP, 0),
  p2: new THREE.Vector3(P1_X + 0.6, Y_TOP, 0),
  ray1Dir: new THREE.Vector3(0.4, 0.9, 0).normalize(),
  ray1Len: REFL_LEN,
  ray2Len: REFL_LEN,
  sQ: 0,
  waveK: WAVE_K_REF,
};

// ─── Exact Thin-Film Optics Helpers ──────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function airyPair(r12, r23, delta) {
  const r12Sq = r12 * r12;
  const r23Sq = r23 * r23;
  const c = Math.cos(delta);
  const cross = 2 * r12 * r23 * c;
  const denom = 1 + r12Sq * r23Sq + cross;
  if (Math.abs(denom) < 1e-12) return 1.0;
  return clamp((r12Sq + r23Sq + cross) / denom, 0, 1);
}

/**
 * Compute exact unpolarized Airy thin-film reflectance and Fresnel parameters.
 */
function solveThinFilm(lambdaNm, tNm, theta1Rad, n1, n2, n3) {
  const cos1 = Math.max(1e-6, Math.cos(theta1Rad));
  const sin1 = Math.sin(theta1Rad);
  const sin2 = (n1 / n2) * sin1;

  const topShiftPi = n2 > n1;
  const botShiftPi = n3 > n2;
  const netShifts = topShiftPi !== botShiftPi ? 1 : 0;

  if (sin2 >= 1 - 1e-9) {
    return {
      R: 1.0,
      Rs: 1.0,
      Rp: 1.0,
      r12s: 1.0,
      r23s: 0.0,
      r12p: 1.0,
      r23p: 0.0,
      peakR: 1.0,
      minR: 1.0,
      bareR: 1.0,
      delta: 0,
      opdNm: 0,
      cos1,
      cos2: 0,
      cos3: 0,
      sin2: 1,
      sin3: null,
      theta2Rad: null,
      theta3Rad: null,
      tirTop: true,
      tirBot: false,
      topShiftPi,
      botShiftPi,
      netShifts,
      resAmpRe: 1,
      resAmpIm: 0,
    };
  }

  const cos2 = Math.sqrt(Math.max(0, 1 - sin2 * sin2));
  const theta2Rad = Math.asin(clamp(sin2, 0, 1));
  const sin3 = (n2 / n3) * sin2;

  const r12s = (n1 * cos1 - n2 * cos2) / (n1 * cos1 + n2 * cos2);
  const r12p = (n2 * cos1 - n1 * cos2) / (n2 * cos1 + n1 * cos2);
  const opdNm = 2 * n2 * tNm * cos2;
  const delta = (2 * Math.PI * opdNm) / Math.max(1, lambdaNm);

  // Bare substrate reflectance (t = 0, direct n1 -> n3 interface)
  const sin3Bare = (n1 / n3) * sin1;
  let bareR = 1.0;
  if (sin3Bare < 1 - 1e-9) {
    const cos3Bare = Math.sqrt(Math.max(0, 1 - sin3Bare * sin3Bare));
    const rbS = (n1 * cos1 - n3 * cos3Bare) / (n1 * cos1 + n3 * cos3Bare);
    const rbP = (n3 * cos1 - n1 * cos3Bare) / (n3 * cos1 + n1 * cos3Bare);
    bareR = clamp(0.5 * (rbS * rbS + rbP * rbP), 0, 1);
  }

  if (sin3 >= 1 - 1e-9) {
    // Lossless dielectric substrate TIR -> |r23| = 1 -> exact total reflectance R = 1
    return {
      R: 1.0,
      Rs: 1.0,
      Rp: 1.0,
      r12s,
      r23s: 1.0,
      r12p,
      r23p: 1.0,
      peakR: 1.0,
      minR: 1.0,
      bareR,
      delta,
      opdNm,
      cos1,
      cos2,
      cos3: 0,
      sin2,
      sin3,
      theta2Rad,
      theta3Rad: null,
      tirTop: false,
      tirBot: true,
      topShiftPi,
      botShiftPi,
      netShifts,
      resAmpRe: 1,
      resAmpIm: 0,
    };
  }

  const cos3 = Math.sqrt(Math.max(0, 1 - sin3 * sin3));
  const theta3Rad = Math.asin(clamp(sin3, 0, 1));
  const r23s = (n2 * cos2 - n3 * cos3) / (n2 * cos2 + n3 * cos3);
  const r23p = (n3 * cos2 - n2 * cos3) / (n3 * cos2 + n2 * cos3);

  const Rs = airyPair(r12s, r23s, delta);
  const Rp = airyPair(r12p, r23p, delta);
  const R = clamp(0.5 * (Rs + Rp), 0, 1);

  // Theoretical extrema across delta for perceptual contrast & badge grading
  const rPeakS = Math.max(airyPair(r12s, r23s, 0), airyPair(r12s, r23s, Math.PI));
  const rPeakP = Math.max(airyPair(r12p, r23p, 0), airyPair(r12p, r23p, Math.PI));
  const peakR = Math.max(1e-6, 0.5 * (rPeakS + rPeakP));

  const rMinS = Math.min(airyPair(r12s, r23s, 0), airyPair(r12s, r23s, Math.PI));
  const rMinP = Math.min(airyPair(r12p, r23p, 0), airyPair(r12p, r23p, Math.PI));
  const minR = 0.5 * (rMinS + rMinP);

    // s-pol complex superposition amplitude (first-order two-ray sum, retarded phase e^{-iδ})
  const resAmpRe = r12s + r23s * Math.cos(delta);
  const resAmpIm = -r23s * Math.sin(delta);

  return {
    R,
    Rs,
    Rp,
    r12s,
    r23s,
    r12p,
    r23p,
    peakR,
    minR,
    bareR,
    delta,
    opdNm,
    cos1,
    cos2,
    cos3,
    sin2,
    sin3,
    theta2Rad,
    theta3Rad,
    tirTop: false,
    tirBot: false,
    topShiftPi,
    botShiftPi,
    netShifts,
    resAmpRe,
    resAmpIm,
  };
}

/**
 * Integrate exact white-light reflected RGB using Airy reflectance across 380-700 nm.
 * Returns both raw linear reflectance RGB and vivid display-normalized RGB for iridescence.
 */
function computeWhiteLightColor(tNm, theta1Rad, n1, n2, n3) {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  let sumReflect = 0;
  let peakR = 0.04;

  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const sample = WHITE_SAMPLES[i];
    const res = solveThinFilm(sample.nm, tNm, theta1Rad, n1, n2, n3);
    if (i === 0) peakR = Math.max(0.04, res.peakR);
    sumReflect += res.R;
    accR += res.R * sample.rgb.r;
    accG += res.R * sample.rgb.g;
    accB += res.R * sample.rgb.b;
  }

  // Normalized by white reference sums so R(λ) = 1 yields pure white (1, 1, 1)
  const rawR = accR / W_SUM_R;
  const rawG = accG / W_SUM_G;
  const rawB = accB / W_SUM_B;
  const avgR = sumReflect / WHITE_SAMPLES.length;

  // Map relative to the film's exact maximum possible reflectance (keeps t=0 soap film black!)
  const normScale = Math.max(peakR, 0.04);
  const toneMap = (c) => Math.pow(clamp(c / normScale, 0, 1), 0.72);
  const dr = toneMap(rawR);
  const dg = toneMap(rawG);
  const db = toneMap(rawB);

  const r255 = Math.round(dr * 255);
  const g255 = Math.round(dg * 255);
  const b255 = Math.round(db * 255);
  const hex = (r255 << 16) | (g255 << 8) | b255;
  const css = `rgb(${r255}, ${g255}, ${b255})`;

  return {
    rawR,
    rawG,
    rawB,
    avgR,
    peakR,
    r: dr,
    g: dg,
    b: db,
    r255,
    g255,
    b255,
    hex,
    css,
    hexString: `#${hex.toString(16).padStart(6, '0')}`,
  };
}

/**
 * Display color for monochromatic mode scaled by Airy reflectance.
 */
function computeMonoColor(res, lambdaNm) {
  const base = wavelengthToRGB(lambdaNm);
  const scale = res.tirTop || res.tirBot ? 1.0 : Math.pow(clamp(res.R / Math.max(res.peakR, 0.04), 0, 1), 0.65);
  const r = clamp(base.r * (0.04 + 0.96 * scale), 0, 1);
  const g = clamp(base.g * (0.04 + 0.96 * scale), 0, 1);
  const b = clamp(base.b * (0.04 + 0.96 * scale), 0, 1);
  const r255 = Math.round(r * 255);
  const g255 = Math.round(g * 255);
  const b255 = Math.round(b * 255);
  const hex = (r255 << 16) | (g255 << 8) | b255;
  return {
    r,
    g,
    b,
    r255,
    g255,
    b255,
    hex,
    css: `rgb(${r255}, ${g255}, ${b255})`,
    hexString: `#${hex.toString(16).padStart(6, '0')}`,
  };
}

function niceYMax(val) {
  if (val <= 5) return 6;
  if (val <= 10) return 12;
  if (val <= 16) return 20;
  if (val <= 25) return 30;
  if (val <= 42) return 50;
  if (val <= 75) return 80;
  return 100;
}

// ─── Scene Helper Constructors ───────────────────────────────────────
function createDynamicLine(maxPoints, colorHex, opacity = 0.92) {
  const positions = new Float32Array(maxPoints * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
  const line = new THREE.Line(geom, mat);
  line.frustumCulled = false;
  return { line, mat };
}

function updateArcLine(line, center, startAngleFromY, endAngleFromY, radius, signY = 1) {
  const pos = line.geometry.attributes.position;
  const segs = pos.count - 1;
  const span = Math.abs(endAngleFromY - startAngleFromY);
  if (span < 0.03) {
    line.visible = false;
    return;
  }
  line.visible = true;
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const ang = startAngleFromY + (endAngleFromY - startAngleFromY) * t;
    pos.setXYZ(i, center.x + Math.sin(ang) * radius, center.y + signY * Math.cos(ang) * radius, 0.04);
  }
  pos.needsUpdate = true;
}

function replaceSprite(oldSprite, text, pos, opts = {}) {
  if (oldSprite && rootGroup) {
    rootGroup.remove(oldSprite);
    disposeObject3D(oldSprite);
  }
  const s = createTextSprite(text, opts);
  s.position.copy(pos);
  rootGroup.add(s);
  return s;
}

function createCollimator() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 0.72, 20),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.8 })
  );
  body.position.y = 0.36;
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.21, 0.12, 20),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.6 })
  );
  collar.position.y = 0.06;
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.15, 20),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, side: THREE.DoubleSide })
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.y = 0.001;
  g.add(body, collar, lens);
  return g;
}

function drawSpectrumPreview(ctx, w, h, params, refRes, displayColor) {
  const { theta1, n1, n2, n3, thicknessNm, sourceMode, wavelength } = params;
  const theta1Rad = degToRad(theta1);

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#040812';
  ctx.fillRect(0, 0, w, h);

  // Subtle header label inside canvas
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(sourceMode === 'white' ? 'IRIDESCENT WEDGE  (t: 0 → 1000 nm)' : `MONO FRINGES  (λ = ${wavelength} nm)`, 10, 5);

  const rampX = 10;
  const rampY = 19;
  const rampW = w - 20;
  const rampH = 82;

  // Draw column-by-column using exact Airy formula!
  for (let px = 0; px < rampW; px += 1) {
    const tCol = (px / Math.max(1, rampW - 1)) * 1000;
    let css;
    if (sourceMode === 'white') {
      css = computeWhiteLightColor(tCol, theta1Rad, n1, n2, n3).css;
    } else {
      const rCol = solveThinFilm(wavelength, tCol, theta1Rad, n1, n2, n3);
      css = computeMonoColor(rCol, wavelength).css;
    }
    ctx.fillStyle = css;
    ctx.fillRect(rampX + px, rampY, 1.5, rampH);
  }

  // Subtle glossy vertical sheen across the wedge strip
  const sheen = ctx.createLinearGradient(0, rampY, 0, rampY + rampH);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.75, 'rgba(0,0,0,0.06)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(rampX, rampY, rampW, rampH);

  // Border around ramp
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(rampX, rampY, rampW, rampH);

  // Glowing vertical crosshair at current thicknessNm
  const curX = rampX + clamp(thicknessNm / 1000, 0, 1) * rampW;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(curX, rampY - 1);
  ctx.lineTo(curX, rampY + rampH + 1);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(curX, rampY - 2);
  ctx.lineTo(curX, rampY + rampH + 2);
  ctx.stroke();

  // Top & bottom triangular cursor pips
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(curX, rampY);
  ctx.lineTo(curX - 4, rampY - 6);
  ctx.lineTo(curX + 4, rampY - 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Thickness axis ticks
  ctx.font = "500 8.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#64748b';
  ctx.textBaseline = 'top';
  const ticks = [0, 250, 500, 750, 1000];
  for (const tk of ticks) {
    const tx = rampX + (tk / 1000) * rampW;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.beginPath();
    ctx.moveTo(tx, rampY + rampH);
    ctx.lineTo(tx, rampY + rampH + 3);
    ctx.stroke();
    ctx.textAlign = tk === 0 ? 'left' : tk === 1000 ? 'right' : 'center';
    ctx.fillText(tk === 1000 ? '1000 nm' : String(tk), tx, rampY + rampH + 5);
  }

  // Bottom swatch card for exact current reflected color
  const swX = 10;
  const swY = 122;
  const swW = 60;
  const swH = 38;
  ctx.fillStyle = displayColor.css;
  ctx.beginPath();
  ctx.roundRect(swX, swY, swW, swH, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Readout beside swatch
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = "600 10px 'JetBrains Mono', monospace";
  ctx.fillText(`t = ${thicknessNm.toFixed(0)} nm`, swX + swW + 10, swY + 1);

  ctx.fillStyle = '#7dd3fc';
  ctx.font = "500 9px 'JetBrains Mono', monospace";
  const rPct = (sourceMode === 'white' ? displayColor.avgR : refRes.R) * 100;
  ctx.fillText(
    sourceMode === 'white' ? `R_avg ≈ ${rPct.toFixed(1)}%` : `R(${wavelength}) = ${rPct.toFixed(1)}%`,
    swX + swW + 10,
    swY + 15
  );

  ctx.fillStyle = refRes.netShifts === 1 ? '#fcd34d' : '#a7f3d0';
  ctx.fillText(
    refRes.tirTop
      ? 'Top TIR (R = 100%)'
      : `OPD = ${refRes.opdNm.toFixed(0)} nm · Δφ = ${refRes.netShifts === 1 ? 'π' : '0'}`,
    swX + swW + 10,
    swY + 28
  );
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'thinFilm',
  hideOpticalBench: true,
  title: 'Thin Film Interference',
  shortTitle: 'Thin Film',
  formulaPreview: '2n₂t cosθ₂ = mλ',
  description:
    'Explore iridescent soap films, oil slicks, and anti-reflection coatings using the exact Airy reflectance formula, boundary phase shifts, and live wave superposition.',
  iconSvg:
    '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="8.5" x2="16" y2="8.5"/><line x1="2" y1="13" x2="16" y2="13"/><path d="M2.5 3.5l4.2 5L11 3.5" stroke-opacity="0.9"/><path d="M6.7 8.5l2.2 4.5 2.1-4.5 3-4.3" stroke-opacity="0.75"/></svg>',

  cameraPreset: {
    pos3D: [0.4, 4.2, 13.8],
    target3D: [0.0, 2.4, 0],
    view2D: 'side',
    orthoHeight: 9.2,
    target2D: [0.0, 2.4, 0],
  },

  defaultParams: {
    preset: 'soap',
    sourceMode: 'white',
    thicknessNm: 210,
    theta1: 24,
    n1: 1.00,
    n2: 1.33,
    n3: 1.00,
    wavelength: 550,
  },

  controls: [
    {
      key: 'preset',
      type: 'segmented',
      label: 'Film Preset',
      options: [
        { label: 'Soap Film', value: 'soap' },
        { label: 'Oil / Water', value: 'oil' },
        { label: 'AR Coating', value: 'ar' },
        { label: 'Custom', value: 'custom' },
      ],
    },
    {
      key: 'sourceMode',
      type: 'segmented',
      label: 'Light Source',
      options: [
        { label: 'White Light', value: 'white' },
        { label: 'Monochromatic', value: 'mono' },
      ],
    },
    {
      key: 'thicknessNm',
      type: 'range',
      label: 'Film Thickness t',
      min: 0,
      max: 1000,
      step: 5,
      unit: 'nm',
      decimals: 0,
    },
    {
      key: 'theta1',
      type: 'range',
      label: 'Incident Angle θ₁',
      min: 0,
      max: 75,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      key: 'n2',
      type: 'range',
      label: 'Film Index n₂',
      min: 1.10,
      max: 2.42,
      step: 0.01,
      decimals: 2,
      hint: 'Soap ≈ 1.33 · MgF₂ ≈ 1.38 · Oil ≈ 1.48',
    },
    {
      key: 'n3',
      type: 'range',
      label: 'Substrate Index n₃',
      min: 1.00,
      max: 2.42,
      step: 0.01,
      decimals: 2,
      hint: 'Air = 1.00 · Water = 1.33 · Glass = 1.52',
    },
    {
      key: 'n1',
      type: 'range',
      label: 'Top Medium n₁',
      min: 1.00,
      max: 1.60,
      step: 0.01,
      decimals: 2,
    },
    {
      key: 'wavelength',
      type: 'range',
      label: 'Wavelength λ',
      min: 380,
      max: 700,
      step: 2,
      unit: 'nm',
      isWavelength: true,
      enabledWhen: (p) => p.sourceMode === 'mono',
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    lastPreset = null;
    lastPresetIndices = null;
    isApplyingPreset = false;
    lastElapsed = 0;

    rootGroup = new THREE.Group();
    rootGroup.name = 'thinFilmRoot';
    scene.add(rootGroup);

    // Thin Film Slab (unit height 1 box scaled dynamically in Y)
    const unitBox = new THREE.BoxGeometry(SLAB_HALF_W * 2, 1, SLAB_DEPTH);
    filmMat = new THREE.MeshPhysicalMaterial({
      color: 0x67e8f9,
      emissive: 0x164e63,
      emissiveIntensity: 0.55,
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    filmMesh = new THREE.Mesh(unitBox, filmMat);
    filmMesh.renderOrder = 2;
    rootGroup.add(filmMesh);

    const filmEdgeGeom = new THREE.EdgesGeometry(unitBox);
    filmEdges = new THREE.LineSegments(
      filmEdgeGeom,
      new THREE.LineBasicMaterial({
        color: 0x93c5fd,
        transparent: true,
        opacity: 0.5,
      })
    );
    filmEdges.renderOrder = 4;
    rootGroup.add(filmEdges);

    // Crisp z = 0 interface highlight strips so 2D & 3D views read razor sharp
    const ifaceGeomTop = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-SLAB_HALF_W, Y_TOP, 0.02),
      new THREE.Vector3(SLAB_HALF_W, Y_TOP, 0.02),
    ]);
    topInterfaceLine = new THREE.Line(
      ifaceGeomTop,
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.92 })
    );
    topInterfaceLine.renderOrder = 6;
    rootGroup.add(topInterfaceLine);

    const ifaceGeomBot = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-SLAB_HALF_W, Y_TOP - 1, 0.02),
      new THREE.Vector3(SLAB_HALF_W, Y_TOP - 1, 0.02),
    ]);
    botInterfaceLine = new THREE.Line(
      ifaceGeomBot,
      new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.78 })
    );
    botInterfaceLine.renderOrder = 6;
    rootGroup.add(botInterfaceLine);

    // Substrate Slab (n3)
    const subBox = new THREE.BoxGeometry(SLAB_HALF_W * 2, 1, SLAB_DEPTH);
    subMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      emissive: 0x0b1d3d,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.08,
      transparent: true,
      opacity: 0.03,
      depthWrite: false,
    });
    subMesh = new THREE.Mesh(subBox, subMat);
    subMesh.renderOrder = 1;
    rootGroup.add(subMesh);

    subEdgeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
    });
    subEdges = new THREE.LineSegments(new THREE.EdgesGeometry(subBox), subEdgeMat);
    subEdges.renderOrder = 3;
    rootGroup.add(subEdges);

    // Collimator housing at incident beam origin
    emitterGroup = createCollimator();
    rootGroup.add(emitterGroup);

    // Rays
    incRay = createLaserRay(0xe2e8f0, 0.038, 0.11);
    ray1 = createLaserRay(0x7dd3fc, 0.034, 0.095);
    rayRefrDown = createLaserRay(0xbae6fd, 0.028, 0.08);
    rayRefrUp = createLaserRay(0xbae6fd, 0.028, 0.08);
    ray2 = createLaserRay(0x7dd3fc, 0.034, 0.095);
    rayTrans = createLaserRay(0x64748b, 0.022, 0.062);
    rootGroup.add(incRay, ray1, rayRefrDown, rayRefrUp, ray2, rayTrans);

    // Vertex markers
    const dotGeom = new THREE.SphereGeometry(0.085, 16, 16);
    dotP1 = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }));
    dotPBot = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0x7dd3fc, toneMapped: false }));
    dotP2 = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }));
    dotP1.renderOrder = 10;
    dotPBot.renderOrder = 10;
    dotP2.renderOrder = 10;
    rootGroup.add(dotP1, dotPBot, dotP2);

    // Dashed surface normals & common wavefront marker
    const origin = new THREE.Vector3();
    normalP1 = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.18, 0.14, 0.65);
    normalPBot = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.16, 0.13, 0.52);
    normalP2 = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.16, 0.13, 0.42);
    wavefrontLine = createDashedLine(origin, new THREE.Vector3(1, 0, 0), 0xfbbf24, 0.14, 0.12, 0.68);
    rootGroup.add(normalP1, normalPBot, normalP2, wavefrontLine);

    // Angle arcs
    arcTheta1 = createDynamicLine(25, 0xfbbf24, 0.9).line;
    arcTheta2 = createDynamicLine(25, 0x38bdf8, 0.9).line;
    rootGroup.add(arcTheta1, arcTheta2);

    // Animated wave curves along Ray 1 and Ray 2
    const w1 = createDynamicLine(WAVE_SAMPLES, 0x34d399, 0.95);
    wave1Line = w1.line;
    wave1Mat = w1.mat;
    wave1Line.renderOrder = 12;
    rootGroup.add(wave1Line);

    const w2 = createDynamicLine(WAVE_SAMPLES, 0x34d399, 0.95);
    wave2Line = w2.line;
    wave2Mat = w2.mat;
    wave2Line.renderOrder = 12;
    rootGroup.add(wave2Line);

    // Resultant superposition oscilloscope card in lower-right corner
    resFrameGroup = new THREE.Group();
    const cardW = RESULTANT_BAR_X1 - RESULTANT_BAR_X0 + 0.5;
    const cardH = 1.28;
    const cardCx = (RESULTANT_BAR_X0 + RESULTANT_BAR_X1) * 0.5;
    const cardBg = new THREE.Mesh(
      new THREE.PlaneGeometry(cardW, cardH),
      new THREE.MeshBasicMaterial({
        color: 0x060b16,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    cardBg.position.set(cardCx, RESULTANT_BAR_Y, 0.05);
    cardBg.renderOrder = 8;

    const cardBorder = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(cardW, cardH)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42 })
    );
    cardBorder.position.set(cardCx, RESULTANT_BAR_Y, 0.06);
    cardBorder.renderOrder = 9;

    resAxisLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(RESULTANT_BAR_X0, RESULTANT_BAR_Y, 0.07),
        new THREE.Vector3(RESULTANT_BAR_X1, RESULTANT_BAR_Y, 0.07),
      ]),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.6 })
    );
    resAxisLine.renderOrder = 9;

    const wr = createDynamicLine(RESULTANT_SAMPLES, 0x38bdf8, 0.98);
    waveResLine = wr.line;
    waveResMat = wr.mat;
    waveResLine.renderOrder = 14;

    resLabelSprite = createTextSprite('Resultant E₁ + E₂', {
      fontSize: 24,
      color: '#cbd5e1',
      bg: 'rgba(6, 11, 22, 0.0)',
      borderColor: null,
      scale: 0.0086,
      mono: false,
    });
    resLabelSprite.position.set(cardCx, RESULTANT_BAR_Y + cardH * 0.5 - 0.16, 0.08);
    resLabelSprite.renderOrder = 15;

    resFrameGroup.add(cardBg, cardBorder, resAxisLine, waveResLine, resLabelSprite);
    rootGroup.add(resFrameGroup);
  },

  update(params) {
    if (!rootGroup) return;

    // ── Preset Sync Guard ────────────────────────────────────────────
    const incomingPreset = params.preset || 'custom';
    const rawN1 = Number(params.n1);
    const rawN2 = Number(params.n2);
    const rawN3 = Number(params.n3);

    if (lastPreset === null) {
      lastPreset = incomingPreset;
      lastPresetIndices = { n1: rawN1, n2: rawN2, n3: rawN3 };
    } else if (!isApplyingPreset && incomingPreset !== lastPreset) {
      lastPreset = incomingPreset;
      const spec = PRESETS[incomingPreset];
      if (spec && uiBridge && typeof uiBridge.setParams === 'function') {
        lastPresetIndices = { n1: spec.n1, n2: spec.n2, n3: spec.n3 };
        isApplyingPreset = true;
        uiBridge.setParams({ ...spec, preset: incomingPreset });
        isApplyingPreset = false;
        return;
      }
      lastPresetIndices = { n1: rawN1, n2: rawN2, n3: rawN3 };
    } else if (!isApplyingPreset && incomingPreset !== 'custom' && lastPresetIndices) {
      const idxChanged =
        Math.abs(rawN1 - lastPresetIndices.n1) > 1e-4 ||
        Math.abs(rawN2 - lastPresetIndices.n2) > 1e-4 ||
        Math.abs(rawN3 - lastPresetIndices.n3) > 1e-4;
      if (idxChanged && uiBridge && typeof uiBridge.setParams === 'function') {
        lastPreset = 'custom';
        lastPresetIndices = { n1: rawN1, n2: rawN2, n3: rawN3 };
        isApplyingPreset = true;
        uiBridge.setParams({ preset: 'custom' });
        isApplyingPreset = false;
        return;
      }
    }

    // ── Read & Clamp Parameters ──────────────────────────────────────
    const sourceMode = params.sourceMode === 'mono' ? 'mono' : 'white';
    const thicknessNm = clamp(Number.isFinite(Number(params.thicknessNm)) ? Number(params.thicknessNm) : 210, 0, 1000);
    const theta1 = clamp(Number.isFinite(Number(params.theta1)) ? Number(params.theta1) : 24, 0, 75);
    const n1 = clamp(Number.isFinite(rawN1) ? rawN1 : 1.0, 1.0, 1.6);
    const n2 = clamp(Number.isFinite(rawN2) ? rawN2 : 1.33, 1.1, 2.42);
    const n3 = clamp(Number.isFinite(rawN3) ? rawN3 : 1.0, 1.0, 2.42);
    const wavelength = clamp(Number.isFinite(Number(params.wavelength)) ? Number(params.wavelength) : 550, 380, 700);
    const lambdaRef = sourceMode === 'mono' ? wavelength : 550;
    const theta1Rad = degToRad(theta1);

    // ── Exact Airy Thin-Film Calculation ─────────────────────────────
    const refRes = solveThinFilm(lambdaRef, thicknessNm, theta1Rad, n1, n2, n3);
    const whiteColor = sourceMode === 'white' ? computeWhiteLightColor(thicknessNm, theta1Rad, n1, n2, n3) : null;
    const monoColor = sourceMode === 'mono' ? computeMonoColor(refRes, wavelength) : null;
    const displayColor = sourceMode === 'white' ? whiteColor : monoColor;
    const activeReflectance = sourceMode === 'white' ? whiteColor.avgR : refRes.R;

    // ── Update 3D Layered Slabs ──────────────────────────────────────
    const filmH = FILM_H_MIN + (thicknessNm / 1000) * (FILM_H_MAX - FILM_H_MIN);
    const yBot = Y_TOP - filmH;

    filmMesh.position.set(0, Y_TOP - filmH * 0.5, 0);
    filmMesh.scale.set(1, filmH, 1);
    filmEdges.position.copy(filmMesh.position);
    filmEdges.scale.copy(filmMesh.scale);

    // Iridescent thin-film sheen colored directly by computed reflected RGB
    const filmCol = new THREE.Color(displayColor.r, displayColor.g, displayColor.b);
    filmMat.color.copy(filmCol).lerp(new THREE.Color(0x1e293b), 0.14);
    filmMat.emissive.copy(filmCol);
    const lum = 0.2126 * displayColor.r + 0.7152 * displayColor.g + 0.0722 * displayColor.b;
    filmMat.emissiveIntensity = 0.18 + lum * 0.68;
    filmMat.opacity = thicknessNm < 5 && n3 === n1 ? 0.18 : 0.26 + Math.min(0.42, lum * 0.38);

    // Top / Bottom interface highlight lines at z = 0
    const botPos = botInterfaceLine.geometry.attributes.position;
    botPos.setY(0, yBot);
    botPos.setY(1, yBot);
    botPos.needsUpdate = true;
    topInterfaceLine.material.color.set(refRes.topShiftPi ? 0xfef3c7 : 0xbae6fd);
    botInterfaceLine.material.color.set(refRes.botShiftPi ? 0xfef3c7 : 0x93c5fd);

    // Substrate slab appearance (air -> invisible, water -> ocean blue, glass -> smoky slate)
    const subH = Math.max(0.3, yBot - Y_SUB_BOT);
    subMesh.position.set(0, yBot - subH * 0.5, 0);
    subMesh.scale.set(1, subH, 1);
    subEdges.position.copy(subMesh.position);
    subEdges.scale.copy(subMesh.scale);

    if (n3 <= 1.03) {
      subMesh.visible = false;
      subEdges.visible = false;
    } else {
      subMesh.visible = true;
      subEdges.visible = true;
      if (n3 < 1.43) {
        // Water-like translucent blue
        const tW = clamp((n3 - 1.03) / 0.35, 0, 1);
        subMat.color.setHex(0x0c4a6e).lerp(new THREE.Color(0x0369a1), 0.35);
        subMat.emissive.setHex(0x082f49);
        subMat.opacity = 0.08 + tW * 0.38;
        subEdgeMat.color.setHex(0x38bdf8);
        subEdgeMat.opacity = 0.1 + tW * 0.35;
      } else {
        // Cool smoky glass slate / high-index crystal
        const tG = clamp((n3 - 1.43) / 0.6, 0, 1);
        subMat.color.setHex(0x334155).lerp(new THREE.Color(0x475569), tG * 0.5);
        subMat.emissive.setHex(0x0f172a);
        subMat.opacity = 0.42 + tG * 0.24;
        subEdgeMat.color.setHex(0x94a3b8);
        subEdgeMat.opacity = 0.35 + tG * 0.25;
      }
    }

    // ── Compute Ray Path Geometry ────────────────────────────────────
    const p1 = new THREE.Vector3(P1_X, Y_TOP, 0);
    const sin1 = Math.sin(theta1Rad);
    const cos1 = Math.cos(theta1Rad);

    const incDir = new THREE.Vector3(sin1, -cos1, 0).normalize();
    const incStart = p1.clone().addScaledVector(incDir, -INC_LEN);

    const ray1Dir = new THREE.Vector3(sin1, cos1, 0).normalize();
    const ray1End = p1.clone().addScaledVector(ray1Dir, REFL_LEN);

    // Source color
    const srcRGB = sourceMode === 'mono' ? wavelengthToRGB(wavelength) : { hex: 0xf1f5f9 };
    const incHex = sourceMode === 'mono' ? srcRGB.hex : 0xf1f5f9;
    const reflHex = sourceMode === 'mono' ? srcRGB.hex : displayColor.hex;

    // Orient physical collimator at incStart
    emitterGroup.position.copy(incStart);
    emitterGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), incDir);

    incRay.setEndpoints(incStart, p1, 1.0, incHex);

    // Bounce intensities (gentle visual floor so students always trace both paths)
    const r12Mag = Math.abs(refRes.r12s);
    const r23Mag = Math.abs(refRes.r23s);
    const r1Op = refRes.tirTop ? 1.0 : clamp(0.4 + Math.sqrt(r12Mag) * 0.65, 0.4, 1.0);
    const r2Op = refRes.tirTop ? 0 : clamp(0.38 + Math.sqrt(r23Mag) * 0.65, 0.38, 1.0);
    const rayReflDisplayHex =
      sourceMode === 'white'
        ? new THREE.Color(displayColor.r, displayColor.g, displayColor.b).lerp(new THREE.Color(0xe2e8f0), 0.32).getHex()
        : srcRGB.hex;

    ray1.setEndpoints(p1, ray1End, r1Op, rayReflDisplayHex);

    // Compute internal ray vertices (small visual separation floor at near-normal incidence so both waves stay readable)
    let pBot = new THREE.Vector3(P1_X, yBot, 0);
    let p2 = new THREE.Vector3(P1_X, Y_TOP, 0);
    let sQ = 0;

    if (refRes.tirTop) {
      rayRefrDown.visible = false;
      rayRefrUp.visible = false;
      ray2.visible = false;
      rayTrans.visible = false;
      dotPBot.visible = false;
      dotP2.visible = false;
      normalPBot.visible = false;
      normalP2.visible = false;
      wavefrontLine.visible = false;
      arcTheta2.visible = false;
    } else {
      const trueHalfDx = filmH * Math.tan(refRes.theta2Rad);
      // Keep minimum visual spacing at θ1 ≈ 0° so Ray 1 & Ray 2 don't overlap on screen
      const minHalfDx = 0.42;
      const maxHalfDx = (SLAB_HALF_W - 0.5 - P1_X) * 0.5;
      const visHalfDx = clamp(Math.max(trueHalfDx, minHalfDx), minHalfDx, maxHalfDx);

      pBot.set(P1_X + visHalfDx, yBot, 0);
      p2.set(P1_X + visHalfDx * 2, Y_TOP, 0);
      const ray2End = p2.clone().addScaledVector(ray1Dir, REFL_LEN);

      rayRefrDown.setEndpoints(p1, pBot, 0.62, incHex);
      rayRefrUp.setEndpoints(pBot, p2, 0.62, incHex);
      ray2.setEndpoints(p2, ray2End, r2Op, rayReflDisplayHex);

      dotPBot.visible = true;
      dotP2.visible = true;
      dotPBot.position.copy(pBot);
      dotP2.position.copy(p2);

      // Transmitted beam exiting substrate at P_bot
      if (refRes.tirBot) {
        rayTrans.visible = false;
      } else {
        const transDir = new THREE.Vector3(Math.sin(refRes.theta3Rad), -Math.cos(refRes.theta3Rad), 0).normalize();
        const transEnd = pBot.clone().addScaledVector(transDir, TRANS_LEN);
        rayTrans.setEndpoints(pBot, transEnd, 0.34, incHex);
      }

      // Normals at P_bot and P2
      normalPBot.visible = true;
      normalPBot.setEndpoints(
        new THREE.Vector3(pBot.x, yBot + 0.55, 0),
        new THREE.Vector3(pBot.x, yBot - 1.15, 0)
      );
      normalP2.visible = true;
      normalP2.setEndpoints(
        new THREE.Vector3(p2.x, Y_TOP + 1.6, 0),
        new THREE.Vector3(p2.x, Y_TOP - 0.55, 0)
      );

      // Common wavefront line connecting Q on Ray 1 to P2 on Ray 2
      sQ = p2.clone().sub(p1).dot(ray1Dir);
      const qPt = p1.clone().addScaledVector(ray1Dir, sQ);
      wavefrontLine.visible = true;
      wavefrontLine.setEndpoints(
        new THREE.Vector3(qPt.x, qPt.y, 0.04),
        new THREE.Vector3(p2.x, p2.y, 0.04),
        0xfbbf24,
        0.55
      );

      // Angle arc θ2 (measured downward from normal at P1)
      const visTheta2 = Math.atan2(visHalfDx, filmH);
      updateArcLine(arcTheta2, p1, 0, Math.min(visTheta2, refRes.theta2Rad + 0.25), 0.72, -1);
    }

    dotP1.position.copy(p1);
    normalP1.setEndpoints(
      new THREE.Vector3(p1.x, Y_TOP + 2.35, 0),
      new THREE.Vector3(p1.x, Y_TOP - Math.min(filmH, 1.35), 0)
    );
    updateArcLine(arcTheta1, p1, -theta1Rad, 0, 0.85, 1);

    // ── Labels & Phase Pills ─────────────────────────────────────────
    labelN1 = replaceSprite(labelN1, `n₁ = ${n1.toFixed(2)}`, new THREE.Vector3(-4.9, Y_TOP + 1.55, 0), {
      fontSize: 28,
      color: '#e2e8f0',
      bg: 'rgba(15, 23, 42, 0.72)',
      borderColor: 'rgba(148, 163, 184, 0.35)',
      scale: 0.0096,
    });
    labelN2 = replaceSprite(
      labelN2,
      `n₂ = ${n2.toFixed(2)}  (t = ${thicknessNm.toFixed(0)} nm)`,
      new THREE.Vector3(-4.2, Y_TOP - filmH * 0.5, 0.1),
      {
        fontSize: 26,
        color: '#f8fafc',
        bg: 'rgba(8, 13, 24, 0.78)',
        borderColor: 'rgba(125, 211, 252, 0.45)',
        scale: 0.0092,
      }
    );
    labelN3 = replaceSprite(
      labelN3,
      `n₃ = ${n3.toFixed(2)}${n3 <= 1.03 ? ' (Air)' : n3 < 1.43 ? ' (Water)' : n3 >= 1.48 && n3 <= 1.56 ? ' (Glass)' : ''}`,
      new THREE.Vector3(-4.6, yBot - Math.max(0.55, subH * 0.48), 0.1),
      {
        fontSize: 26,
        color: n3 <= 1.03 ? '#94a3b8' : '#bae6fd',
        bg: 'rgba(8, 13, 24, 0.7)',
        borderColor: n3 <= 1.03 ? 'rgba(100, 116, 139, 0.25)' : 'rgba(56, 189, 248, 0.38)',
        scale: 0.009,
      }
    );

    const topShiftTxt = refRes.topShiftPi ? 'Δφ₁ = π' : 'Δφ₁ = 0';
    labelShiftTop = replaceSprite(
      labelShiftTop,
      topShiftTxt,
      new THREE.Vector3(p1.x - 0.85, Y_TOP + 0.32, 0.15),
      {
        fontSize: 24,
        color: refRes.topShiftPi ? '#fde68a' : '#7dd3fc',
        bg: refRes.topShiftPi ? 'rgba(120, 53, 15, 0.82)' : 'rgba(12, 74, 110, 0.82)',
        borderColor: refRes.topShiftPi ? 'rgba(251, 191, 36, 0.65)' : 'rgba(56, 189, 248, 0.55)',
        scale: 0.0085,
      }
    );

    if (refRes.tirTop) {
      if (labelShiftBot) {
        rootGroup.remove(labelShiftBot);
        disposeObject3D(labelShiftBot);
        labelShiftBot = null;
      }
      if (labelRay2) {
        rootGroup.remove(labelRay2);
        disposeObject3D(labelRay2);
        labelRay2 = null;
      }
      if (labelTheta2) {
        rootGroup.remove(labelTheta2);
        disposeObject3D(labelTheta2);
        labelTheta2 = null;
      }
    } else {
      const botShiftTxt = refRes.tirBot ? 'TIR (|r|=1)' : refRes.botShiftPi ? 'Δφ₂ = π' : 'Δφ₂ = 0';
      labelShiftBot = replaceSprite(
        labelShiftBot,
        botShiftTxt,
        new THREE.Vector3(pBot.x + 0.95, yBot - 0.28, 0.15),
        {
          fontSize: 24,
          color: refRes.botShiftPi || refRes.tirBot ? '#fde68a' : '#7dd3fc',
          bg: refRes.botShiftPi || refRes.tirBot ? 'rgba(120, 53, 15, 0.82)' : 'rgba(12, 74, 110, 0.82)',
          borderColor: refRes.botShiftPi || refRes.tirBot ? 'rgba(251, 191, 36, 0.65)' : 'rgba(56, 189, 248, 0.55)',
          scale: 0.0085,
        }
      );

      const ray2EndTip = p2.clone().addScaledVector(ray1Dir, REFL_LEN * 0.96);
      labelRay2 = replaceSprite(labelRay2, 'Ray 2', new THREE.Vector3(ray2EndTip.x + 0.55, ray2EndTip.y, 0.15), {
        fontSize: 23,
        color: '#e2e8f0',
        bg: 'rgba(15, 23, 42, 0.78)',
        borderColor: 'rgba(148, 163, 184, 0.35)',
        scale: 0.0084,
      });

      if (refRes.theta2Rad > 0.04) {
        labelTheta2 = replaceSprite(
          labelTheta2,
          `θ₂=${radToDeg(refRes.theta2Rad).toFixed(0)}°`,
          new THREE.Vector3(p1.x + 0.35, Y_TOP - 0.58, 0.15),
          {
            fontSize: 22,
            color: '#7dd3fc',
            bg: 'rgba(8, 13, 24, 0.65)',
            borderColor: null,
            scale: 0.0082,
          }
        );
      } else if (labelTheta2) {
        rootGroup.remove(labelTheta2);
        disposeObject3D(labelTheta2);
        labelTheta2 = null;
      }
    }

    if (theta1 >= 4) {
      labelTheta1 = replaceSprite(
        labelTheta1,
        `θ₁=${theta1.toFixed(0)}°`,
        new THREE.Vector3(p1.x - 0.52 * Math.sin(theta1Rad * 0.5) - 0.35, Y_TOP + 1.12, 0.15),
        {
          fontSize: 22,
          color: '#fde68a',
          bg: 'rgba(8, 13, 24, 0.65)',
          borderColor: null,
          scale: 0.0082,
        }
      );
    } else if (labelTheta1) {
      rootGroup.remove(labelTheta1);
      disposeObject3D(labelTheta1);
      labelTheta1 = null;
    }

    labelRay1 = replaceSprite(
      labelRay1,
      'Ray 1',
      new THREE.Vector3(ray1End.x - 0.55, ray1End.y + 0.25, 0.15),
      {
        fontSize: 23,
        color: '#e2e8f0',
        bg: 'rgba(15, 23, 42, 0.78)',
        borderColor: 'rgba(148, 163, 184, 0.35)',
        scale: 0.0084,
      }
    );

    labelWaveLegend = replaceSprite(
      labelWaveLegend,
      sourceMode === 'white' ? 'Wave display @ λ = 550 nm' : `Wave display @ λ = ${wavelength} nm`,
      new THREE.Vector3(4.35, RESULTANT_BAR_Y - 0.85, 0.1),
      {
        fontSize: 21,
        color: '#94a3b8',
        bg: 'rgba(6, 11, 22, 0.65)',
        borderColor: 'rgba(148, 163, 184, 0.2)',
        scale: 0.0078,
        mono: false,
      }
    );

    // ── Cache State for Live Wave Animation ──────────────────────────
    const resNorm = refRes.tirTop || refRes.tirBot ? 1.0 : Math.sqrt(clamp(refRes.R / Math.max(refRes.peakR, 0.04), 0, 1));
    const resPhase = Math.atan2(refRes.resAmpIm, refRes.resAmpRe);
    const waveHex = sourceMode === 'mono' ? srcRGB.hex : wavelengthToRGB(550).hex;

    simState = {
      sourceMode,
      wavelength,
      lambdaRef,
      topShiftPi: refRes.topShiftPi,
      botShiftPi: refRes.botShiftPi,
      netShifts: refRes.netShifts,
      tirTop: refRes.tirTop,
      tirBot: refRes.tirBot,
      deltaRef: refRes.delta,
      r12Amp: clamp(0.18 + Math.sqrt(r12Mag) * 0.2, 0.18, 0.35),
      r23Amp: clamp(0.18 + Math.sqrt(r23Mag) * 0.2, 0.18, 0.35),
      resNorm,
      resPhase,
      resColorHex: reflHex,
      waveColorHex: waveHex,
      p1: p1.clone(),
      p2: p2.clone(),
      ray1Dir: ray1Dir.clone(),
      ray1Len: REFL_LEN,
      ray2Len: REFL_LEN,
      sQ,
      waveK: WAVE_K_REF * (550 / lambdaRef),
    };

    // ── HUD Update ───────────────────────────────────────────────────
    if (uiBridge && typeof uiBridge.setHUD === 'function') {
      const formulaLatex =
        refRes.netShifts === 1
          ? '2n_2 t\\cos\\theta_2 = \\left(m + \\tfrac{1}{2}\\right)\\lambda \\;(\\text{bright})'
          : '2n_2 t\\cos\\theta_2 = m\\lambda \\;(\\text{bright})';
      const formulaText =
        refRes.netShifts === 1
          ? '2n₂t cosθ₂ = (m + 1/2)λ (bright)'
          : '2n₂t cosθ₂ = mλ (bright)';

      const arQuarterNm = lambdaRef / (4 * n2);
      const orderVal = refRes.tirTop
        ? '—'
        : (refRes.netShifts === 1 ? refRes.opdNm / lambdaRef - 0.5 : refRes.opdNm / lambdaRef).toFixed(2);

      let badge;
      if (refRes.tirTop) {
        badge = { text: 'Total Internal Reflection', tone: 'warn' };
      } else if (refRes.tirBot) {
        badge = { text: 'Substrate TIR (R = 100%)', tone: 'warn' };
      } else if (sourceMode === 'white') {
        badge = { text: 'Iridescent Film', tone: 'info' };
      } else if (refRes.peakR - refRes.minR < 1e-4) {
        badge = { text: 'Single Interface', tone: 'info' };
      } else {
        const span = Math.max(1e-6, refRes.peakR - refRes.minR);
        const normR = (refRes.R - refRes.minR) / span;
        if (normR >= 0.65) badge = { text: 'Constructive (Bright)', tone: 'good' };
        else if (normR <= 0.35) badge = { text: 'Destructive (Dark)', tone: 'alert' };
        else badge = { text: 'Partial Interference', tone: 'info' };
      }

      const rTone =
        sourceMode === 'mono' && !refRes.tirTop
          ? badge.tone === 'good'
            ? 'good'
            : badge.tone === 'alert'
              ? 'alert'
              : ''
          : '';

      const metrics = [
        { label: 'OPD', value: refRes.tirTop ? '—' : `${refRes.opdNm.toFixed(1)} nm` },
        {
          label: 'Net Shift',
          value: refRes.netShifts === 1 ? 'π (1 flip)' : `0 (${refRes.topShiftPi && refRes.botShiftPi ? '2' : '0'} flips)`,
        },
        {
          label: sourceMode === 'white' ? 'Avg Reflect. R' : 'Reflectance R',
          value: `${(activeReflectance * 100).toFixed(1)}%`,
          tone: rTone,
        },
        { label: 'θ₂', value: refRes.tirTop ? 'TIR' : `${radToDeg(refRes.theta2Rad).toFixed(1)}°` },
        { label: 'λ/4n₂ (AR)', value: `${arQuarterNm.toFixed(1)} nm` },
        { label: 'Order m', value: orderVal },
      ];

      let note;
      if (refRes.tirTop) {
        note = `Incident angle θ₁ = ${theta1}° exceeds the critical angle at n₁ → n₂ (${n1.toFixed(2)} → ${n2.toFixed(2)}), so all light reflects at the top interface.`;
      } else if (refRes.netShifts === 1) {
        const pairTxt = refRes.topShiftPi ? 'top reflects low→high (π), bottom high→low (0)' : 'top reflects high→low (0), bottom low→high (π)';
        note = `Net phase flip is π (${pairTxt}). Very thin films (t → 0) interfere destructively and appear dark (black soap film).`;
      } else if (refRes.topShiftPi && refRes.botShiftPi) {
        note = `Both boundaries flip phase by π (n₁ < n₂ < n₃), giving net shift 0. A quarter-wave coating t ≈ λ/(4n₂) = ${arQuarterNm.toFixed(1)} nm cancels reflection!`;
      } else {
        note = `Neither boundary flips phase by π (n₁ > n₂ > n₃), giving net shift 0. Constructive peaks occur at OPD = mλ.`;
      }

      uiBridge.setHUD({ formulaLatex, formulaText, metrics, badge, note });
    }

    // ── Live Iridescent Wedge Preview Window ─────────────────────────
    if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
      uiBridge.setImagePreview({
        title: sourceMode === 'white' ? 'Thin-Film Spectrum Ramp' : 'Interference Fringe Ramp',
        badge: `t = ${thicknessNm.toFixed(0)} nm`,
        badgeTone: sourceMode === 'white' ? 'virtual' : refRes.R > (refRes.peakR + refRes.minR) * 0.5 ? 'real' : 'infinity',
        caption:
          sourceMode === 'white'
            ? 'Exact Airy reflectance integrated across 380–700 nm white light.'
            : `Exact Airy fringes at λ = ${wavelength} nm, θ₁ = ${theta1}°.`,
        draw: (ctx, w, h) => drawSpectrumPreview(ctx, w, h, { theta1, n1, n2, n3, thicknessNm, sourceMode, wavelength }, refRes, displayColor),
      });
    }

    // ── Lab Graph (Mode 0: R vs λ, Mode 1: R vs t) ───────────────────
    if (uiBridge && typeof uiBridge.setGraph === 'function') {
      // Mode 0: Spectral Reflectance R vs Wavelength λ
      const specPts = [];
      let maxRPct = refRes.bareR * 100;
      for (let lam = 380; lam <= 700; lam += 2) {
        const resL = solveThinFilm(lam, thicknessNm, theta1Rad, n1, n2, n3);
        const yPct = resL.R * 100;
        if (yPct > maxRPct) maxRPct = yPct;
        specPts.push({ x: lam, y: yPct });
      }
      const yMaxSpec = niceYMax(maxRPct * 1.15);

      const guidesSpec = [
        {
          y: refRes.bareR * 100,
          color: 'rgba(148, 163, 184, 0.65)',
          dash: [4, 4],
          label: `Bare n₃: ${(refRes.bareR * 100).toFixed(1)}%`,
        },
      ];
      if (sourceMode === 'white') {
        guidesSpec.push({
          x: 550,
          color: 'rgba(52, 211, 153, 0.45)',
          dash: [3, 3],
          label: '550 nm',
        });
      }

      const modeSpec = {
        tabLabel: 'R vs λ',
        title: 'Spectral Reflectance R(λ)',
        subtitle: `t = ${thicknessNm.toFixed(0)} nm · θ₁ = ${theta1}° · n = ${n1.toFixed(2)}/${n2.toFixed(2)}/${n3.toFixed(2)}`,
        xLabel: 'Wavelength λ (nm)',
        yLabel: 'Reflectance R (%)',
        xMin: 380,
        xMax: 700,
        yMin: 0,
        yMax: yMaxSpec,
        xTicks: 4,
        yTicks: 4,
        formatX: (v) => `${v.toFixed(0)}`,
        formatY: (v) => `${v.toFixed(v < 10 ? 1 : 0)}%`,
        guides: guidesSpec,
        series: [
          {
            points: specPts,
            color: sourceMode === 'white' ? '#38bdf8' : wavelengthToRGB(wavelength).hexString,
            width: 2.2,
            fill: sourceMode === 'white' ? 'rgba(56, 189, 248, 0.14)' : 'rgba(52, 211, 153, 0.12)',
          },
        ],
        currentPoint:
          sourceMode === 'mono'
            ? { x: wavelength, y: refRes.R * 100, color: wavelengthToRGB(wavelength).hexString }
            : null,
        badgeText:
          sourceMode === 'white'
            ? `Avg R = ${(whiteColor.avgR * 100).toFixed(1)}%`
            : `R(${wavelength}) = ${(refRes.R * 100).toFixed(1)}%`,
      };

      // Mode 1: Reflectance vs Thickness R(t) at λ_ref
      const thickPts = [];
      let maxTPct = refRes.bareR * 100;
      for (let t = 0; t <= 1000; t += 5) {
        const resT = solveThinFilm(lambdaRef, t, theta1Rad, n1, n2, n3);
        const yPct = resT.R * 100;
        if (yPct > maxTPct) maxTPct = yPct;
        thickPts.push({ x: t, y: yPct });
      }
      const yMaxThick = niceYMax(maxTPct * 1.15);
      const qWaveOblique = refRes.tirTop ? null : lambdaRef / (4 * n2 * Math.max(0.05, refRes.cos2));
      const guidesThick = [
        {
          y: refRes.bareR * 100,
          color: 'rgba(148, 163, 184, 0.6)',
          dash: [4, 4],
          label: `Bare: ${(refRes.bareR * 100).toFixed(1)}%`,
        },
      ];
      if (qWaveOblique !== null && qWaveOblique <= 1000) {
        guidesThick.push({
          x: qWaveOblique,
          color: 'rgba(251, 191, 36, 0.72)',
          dash: [4, 3],
          label: `λ/4n₂cosθ₂ (${qWaveOblique.toFixed(0)})`,
        });
      }

      const refHex = wavelengthToRGB(lambdaRef).hexString;
      const modeThick = {
        tabLabel: 'R vs t',
        title: `Reflectance vs Thickness R(t)`,
        subtitle: `λ = ${lambdaRef} nm${sourceMode === 'white' ? ' (ref)' : ''} · θ₁ = ${theta1}°`,
        xLabel: 'Film Thickness t (nm)',
        yLabel: 'Reflectance R (%)',
        xMin: 0,
        xMax: 1000,
        yMin: 0,
        yMax: yMaxThick,
        xTicks: 5,
        yTicks: 4,
        formatX: (v) => `${v.toFixed(0)}`,
        formatY: (v) => `${v.toFixed(v < 10 ? 1 : 0)}%`,
        guides: guidesThick,
        series: [
          {
            points: thickPts,
            color: refHex,
            width: 2.2,
            fill: 'rgba(56, 189, 248, 0.1)',
          },
        ],
        currentPoint: {
          x: thicknessNm,
          y: refRes.R * 100,
          color: refHex,
        },
        badgeText: `t=${thicknessNm.toFixed(0)} nm → ${(refRes.R * 100).toFixed(1)}%`,
      };

      uiBridge.setGraph({ modes: [modeSpec, modeThick] });
    }

    // Immediate wave render so slider drags snap cleanly
    this.tick(lastElapsed);
  },

  tick(elapsed) {
    if (!rootGroup) return;
    lastElapsed = elapsed;

    const {
      topShiftPi,
      botShiftPi,
      tirTop,
      deltaRef,
      r12Amp,
      r23Amp,
      resNorm,
      resPhase,
      resColorHex,
      waveColorHex,
      p1,
      p2,
      ray1Dir,
      ray1Len,
      ray2Len,
      sQ,
      waveK,
    } = simState;

    const perp = new THREE.Vector3(-ray1Dir.y, ray1Dir.x, 0);
    const phi1 = topShiftPi ? Math.PI : 0;
    const phi2 = (botShiftPi ? Math.PI : 0) - deltaRef;

    // Ray 1 live wave oscillation (referenced to common wavefront s = sQ)
    wave1Mat.color.setHex(waveColorHex);
    wave1Mat.opacity = 0.92;
    const pos1 = wave1Line.geometry.attributes.position;
    for (let i = 0; i < WAVE_SAMPLES; i += 1) {
      const s = (i / (WAVE_SAMPLES - 1)) * ray1Len;
      const amp = r12Amp * Math.sin(waveK * (s - sQ) - WAVE_OMEGA * elapsed + phi1);
      pos1.setXYZ(
        i,
        p1.x + ray1Dir.x * s + perp.x * amp,
        p1.y + ray1Dir.y * s + perp.y * amp,
        0.06
      );
    }
    pos1.needsUpdate = true;

    // Ray 2 live wave oscillation
    if (tirTop) {
      wave2Line.visible = false;
    } else {
      wave2Line.visible = true;
      wave2Mat.color.setHex(waveColorHex);
      wave2Mat.opacity = 0.92;
      const pos2 = wave2Line.geometry.attributes.position;
      for (let i = 0; i < WAVE_SAMPLES; i += 1) {
        const s = (i / (WAVE_SAMPLES - 1)) * ray2Len;
        const amp = r23Amp * Math.sin(waveK * s - WAVE_OMEGA * elapsed + phi2);
        pos2.setXYZ(
          i,
          p2.x + ray1Dir.x * s + perp.x * amp,
          p2.y + ray1Dir.y * s + perp.y * amp,
          0.06
        );
      }
      pos2.needsUpdate = true;
    }

    // Combined Resultant Reflected Wave strip (E₁ + E₂)
    waveResMat.color.setHex(resColorHex);
    waveResMat.opacity = 0.48 + 0.5 * resNorm;
    const posR = waveResLine.geometry.attributes.position;
    const resAmp = RESULTANT_MAX_AMP * resNorm;
    const spanX = RESULTANT_BAR_X1 - RESULTANT_BAR_X0;
    for (let i = 0; i < RESULTANT_SAMPLES; i += 1) {
      const u = i / (RESULTANT_SAMPLES - 1);
      const x = RESULTANT_BAR_X0 + u * spanX;
      const y = RESULTANT_BAR_Y + resAmp * Math.sin(waveK * (u * spanX) - WAVE_OMEGA * elapsed + resPhase);
      posR.setXYZ(i, x, y, 0.08);
    }
    posR.needsUpdate = true;
  },

  dispose(scene) {
    if (rootGroup) {
      scene.remove(rootGroup);
      disposeObject3D(rootGroup);
      rootGroup = null;
    }
    uiBridge = null;
    lastPreset = null;
    lastPresetIndices = null;
    isApplyingPreset = false;
    lastElapsed = 0;

    filmMesh = null;
    filmMat = null;
    filmEdges = null;
    topInterfaceLine = null;
    botInterfaceLine = null;
    subMesh = null;
    subMat = null;
    subEdges = null;
    subEdgeMat = null;
    emitterGroup = null;
    incRay = null;
    ray1 = null;
    rayRefrDown = null;
    rayRefrUp = null;
    ray2 = null;
    rayTrans = null;
    dotP1 = null;
    dotPBot = null;
    dotP2 = null;
    normalP1 = null;
    normalPBot = null;
    normalP2 = null;
    wavefrontLine = null;
    arcTheta1 = null;
    arcTheta2 = null;
    wave1Line = null;
    wave1Mat = null;
    wave2Line = null;
    wave2Mat = null;
    waveResLine = null;
    waveResMat = null;
    resFrameGroup = null;
    resAxisLine = null;
    resLabelSprite = null;
    labelN1 = null;
    labelN2 = null;
    labelN3 = null;
    labelShiftTop = null;
    labelShiftBot = null;
    labelTheta1 = null;
    labelTheta2 = null;
    labelRay1 = null;
    labelRay2 = null;
    labelWaveLegend = null;
  },
};
