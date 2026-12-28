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

// ─── Soap Wedge Geometry Constants ───────────────────────────────────
const WEDGE_CX = -0.85;
const WEDGE_CY = 2.65;
const WEDGE_R = 2.55;
const WEDGE_PROF_X = 2.52;
const WEDGE_RULER_X = 4.55;
const WEDGE_TEX_W = 256;
const WEDGE_TEX_H = 512;
const WEDGE_RULER_W = 320;
const WEDGE_RULER_H = 640;

// ─── Newton's Rings Geometry & Optical Constants ─────────────────────
const NEWTON_N_GLASS = 1.52;
const NEWTON_N_AIR = 1.00;
const NEWTON_APERTURE_MM = 3.0; // physical half-aperture a = 3.0 mm
const NEWTON_EDGE_SCALE = 6.0;  // t_edge = 6 × thicknessNm (gives crisp 5–22 rings)
const NEWTON_STAGE_X = -2.15;
const NEWTON_STAGE_Y = 1.75;
const NEWTON_LENS_R = 1.85;
const NEWTON_LENS_BASE_Y = 0.014;
const NEWTON_LENS_EDGE_H = 0.24;
const NEWTON_SCOPE_X = 3.65;
const NEWTON_SCOPE_Y = 2.60;
const NEWTON_MIC_R = 1.92;
const NEWTON_TEX_SIZE = 512;
const NEWTON_LUT_SIZE = 1024;

// ─── White-Light Spectral Integration Cache ──────────────────────────
const WHITE_SAMPLES = whiteLightSamples(33, 380, 700);
const W_SUM_R = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.r, 0) || 1;
const W_SUM_G = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.g, 0) || 1;
const W_SUM_B = WHITE_SAMPLES.reduce((s, p) => s + p.rgb.b, 0) || 1;

// ─── Module Runtime State ────────────────────────────────────────────
let rootGroup = null;
let slabGroup = null;
let wedgeGroup = null;
let newtonGroup = null;
let uiBridge = null;

let lastPreset = null;
let lastPresetIndices = null;
let isApplyingPreset = false;
let lastGeometry = null;
let isApplyingGeometry = false;
let savedSlabThickness = null;
let autoBumpedWedge = false;
let lastElapsed = 0;

// 3D objects — Flat Slab mode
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

// Dynamic text sprites — Flat Slab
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

// 3D objects — Soap Wedge mode
let wedgeCanvas = null;
let wedgeCtx = null;
let wedgeTex = null;
let wedgeRulerCanvas = null;
let wedgeRulerCtx = null;
let wedgeRulerTex = null;
let wedgeWireGlowMat = null;
let wedgeDropletMesh = null;
let wedgeProfileGeom = null;
let wedgeProfileOutline = null;
let wedgeGuideBright = null;
let wedgeLiveMarkerDot = null;
let wedgeLiveMarkerMat = null;
let wedgeIncEmitter = null;
let wedgeIncRay = null;
let wedgeReflRay = null;
let wedgeNormalLine = null;
let wedgeBlackGuide = null;
let labelWedgeTop = null;
let labelWedgeTitle = null;
let labelWedgeProfile = null;
let labelWedgeTheta = null;
let labelWedgeGravity = null;

// 3D objects — Newton's Rings mode
let newtonStageGroup = null;
let newtonScopeGroup = null;
let newtonCanvas = null;
let newtonCtx = null;
let newtonTex = null;
let newtonReticleCanvas = null;
let newtonReticleCtx = null;
let newtonReticleTex = null;
let newtonLensGeom = null;
let newtonLensTopRim = null;
let newtonLensBotRim = null;
let newtonMeridianLine = null;
let newtonGapCaliper = null;
let newtonCenterDot = null;
let newtonIncRay = null;
let newtonDownRay = null;
let newtonUpRay = null;
let newtonPulseDot = null;
let newtonPulseMat = null;
let newtonScopeRimGlowMat = null;
let labelNewtonStage = null;
let labelNewtonScopeTop = null;
let labelNewtonScopeBot = null;
let labelNewtonGap = null;
let labelNewtonSplitter = null;

// Cached live physics state for tick()
let simState = {
  filmGeometry: 'slab',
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
  wedgeMarkerY: WEDGE_CY,
  newtonBeamHex: 0xf1f5f9,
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

/**
 * Precompute angle- and index-dependent Fresnel/Airy constants once per frame
 * so painting high-resolution Wedge and Newton's Rings CanvasTextures is both
 * 100% mathematically exact to solveThinFilm() and blazingly fast (<1 ms).
 */
function prepareAiryProfile(theta1Rad, n1, n2, n3) {
  const cos1 = Math.max(1e-6, Math.cos(theta1Rad));
  const sin1 = Math.sin(theta1Rad);
  const sin2 = (n1 / n2) * sin1;
  if (sin2 >= 1 - 1e-9) {
    return { tir: true, opdFactor: 0, cos2: 0, peakR: 1, normScale: 1 };
  }
  const cos2 = Math.sqrt(Math.max(0, 1 - sin2 * sin2));
  const sin3 = (n2 / n3) * sin2;
  if (sin3 >= 1 - 1e-9) {
    return { tir: true, opdFactor: 2 * n2 * cos2, cos2, peakR: 1, normScale: 1 };
  }
  const cos3 = Math.sqrt(Math.max(0, 1 - sin3 * sin3));
  const r12s = (n1 * cos1 - n2 * cos2) / (n1 * cos1 + n2 * cos2);
  const r12p = (n2 * cos1 - n1 * cos2) / (n2 * cos1 + n1 * cos2);
  const r23s = (n2 * cos2 - n3 * cos3) / (n2 * cos2 + n3 * cos3);
  const r23p = (n3 * cos2 - n2 * cos3) / (n3 * cos2 + n2 * cos3);

  const r12sSq = r12s * r12s;
  const r23sSq = r23s * r23s;
  const aS = r12sSq + r23sSq;
  const bS = 2 * r12s * r23s;
  const cS = 1 + r12sSq * r23sSq;

  const r12pSq = r12p * r12p;
  const r23pSq = r23p * r23p;
  const aP = r12pSq + r23pSq;
  const bP = 2 * r12p * r23p;
  const cP = 1 + r12pSq * r23pSq;

  const rPeakS = Math.max((aS + bS) / (cS + bS), (aS - bS) / (cS - bS));
  const rPeakP = Math.max((aP + bP) / (cP + bP), (aP - bP) / (cP - bP));
  const peakR = Math.max(1e-6, 0.5 * (rPeakS + rPeakP));

  return {
    tir: false,
    opdFactor: 2 * n2 * cos2,
    cos2,
    aS,
    bS,
    cS,
    aP,
    bP,
    cP,
    peakR,
    normScale: Math.max(peakR, 0.004),
  };
}

/**
 * Evaluate exact Airy display RGB (0..255) for high-contrast 3D textures.
 * Zero reflectance maps strictly to pitch black (0, 0, 0).
 */
function evalAiryPatternRGB(prof, tNm, sourceMode, wavelength, monoBase, outArr, outIdx) {
  if (prof.tir) {
    if (sourceMode === 'mono') {
      outArr[outIdx] = monoBase.r255;
      outArr[outIdx + 1] = monoBase.g255;
      outArr[outIdx + 2] = monoBase.b255;
    } else {
      outArr[outIdx] = 255;
      outArr[outIdx + 1] = 255;
      outArr[outIdx + 2] = 255;
    }
    return;
  }

  const twoPiOpd = 2 * Math.PI * prof.opdFactor * tNm;
  if (sourceMode === 'mono') {
    const c = Math.cos(twoPiOpd / wavelength);
    const Rs = clamp((prof.aS + prof.bS * c) / (prof.cS + prof.bS * c), 0, 1);
    const Rp = clamp((prof.aP + prof.bP * c) / (prof.cP + prof.bP * c), 0, 1);
    const R = 0.5 * (Rs + Rp);
    const lum = Math.pow(clamp(R / prof.normScale, 0, 1), 0.72);
    outArr[outIdx] = Math.round(monoBase.r * lum * 255);
    outArr[outIdx + 1] = Math.round(monoBase.g * lum * 255);
    outArr[outIdx + 2] = Math.round(monoBase.b * lum * 255);
    return;
  }

  let accR = 0;
  let accG = 0;
  let accB = 0;
  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const sample = WHITE_SAMPLES[i];
    const c = Math.cos(twoPiOpd / sample.nm);
    const Rs = clamp((prof.aS + prof.bS * c) / (prof.cS + prof.bS * c), 0, 1);
    const Rp = clamp((prof.aP + prof.bP * c) / (prof.cP + prof.bP * c), 0, 1);
    const R = 0.5 * (Rs + Rp);
    accR += R * sample.rgb.r;
    accG += R * sample.rgb.g;
    accB += R * sample.rgb.b;
  }
  const rawR = accR / W_SUM_R;
  const rawG = accG / W_SUM_G;
  const rawB = accB / W_SUM_B;
  const invNorm = 1 / prof.normScale;
  outArr[outIdx] = Math.round(Math.pow(clamp(rawR * invNorm, 0, 1), 0.72) * 255);
  outArr[outIdx + 1] = Math.round(Math.pow(clamp(rawG * invNorm, 0, 1), 0.72) * 255);
  outArr[outIdx + 2] = Math.round(Math.pow(clamp(rawB * invNorm, 0, 1), 0.72) * 255);
}

/**
 * Paint exact Airy gravity-drained vertical soap film onto the 3D circular film texture.
 * Top (py = 0) is t = 0 nm (pitch-black destructive band); bottom (py = h-1) is t = thicknessNm.
 */
function paintWedgeTexture(ctx, w, h, prof, thicknessNm, sourceMode, wavelength) {
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const monoBase = sourceMode === 'mono' ? wavelengthToRGB(wavelength) : null;
  const rowRGB = new Uint8Array(3);

  for (let py = 0; py < h; py += 1) {
    const frac = py / Math.max(1, h - 1);
    const tRow = frac * thicknessNm;
    evalAiryPatternRGB(prof, tRow, sourceMode, wavelength, monoBase, rowRGB, 0);
    const r0 = rowRGB[0];
    const g0 = rowRGB[1];
    const b0 = rowRGB[2];
    const rowLum = (r0 + g0 + b0) / 765;
    const rowOff = py * w * 4;

    for (let px = 0; px < w; px += 1) {
      const xn = (px / (w - 1)) * 2 - 1;
      // Subtle spherical-meniscus brightness shading near edges (preserves pure black top band!)
      const edgeFade = 0.92 + 0.08 * Math.cos(xn * 1.15);
      // Very delicate vertical soap-film sheen only on illuminated bands
      const glint = rowLum > 0.04 ? Math.exp(-Math.pow((xn + 0.42) * 5.2, 2)) * 16 * rowLum : 0;
      const idx = rowOff + px * 4;
      data[idx] = Math.min(255, Math.round(r0 * edgeFade + glint));
      data[idx + 1] = Math.min(255, Math.round(g0 * edgeFade + glint));
      data[idx + 2] = Math.min(255, Math.round(b0 * edgeFade + glint));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Create a delicate radial rim-sheen overlay texture for the circular soap film.
 */
function createWedgeSheenTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cy, size * 0.34, cx, cy, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.78, 'rgba(186, 230, 253, 0.03)');
  grad.addColorStop(0.95, 'rgba(186, 230, 253, 0.22)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Paint the crisp vertical thickness ruler alongside the gravity-drained soap loop.
 * Returns normalized Y fraction [0=top, 1=bottom] of the 1st bright band (or null if outside range).
 */
function paintWedgeRulerTexture(ctx, w, h, thicknessNm, firstBrightNm, bottomCss, sourceMode, lambdaRef) {
  ctx.clearRect(0, 0, w, h);

  // Mapping matches PlaneGeometry height = WEDGE_R * 2 + 0.55 so film top/bottom align 1:1 with ruler ticks!
  const planeH = WEDGE_R * 2 + 0.55;
  const padFrac = (0.55 * 0.5) / planeH;
  const yTop = h * padFrac;
  const yBot = h * (1 - padFrac);
  const spanY = yBot - yTop;
  const spineX = 34;

  // Translucent dark slate backing strip for crystal-clear readability
  ctx.fillStyle = 'rgba(6, 11, 22, 0.72)';
  ctx.beginPath();
  ctx.roundRect(10, yTop - 22, w - 18, spanY + 44, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Ruler header
  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('THICKNESS t(y)', spineX - 8, yTop - 10);

  // Main ruler vertical spine
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(spineX, yTop);
  ctx.lineTo(spineX, yBot);
  ctx.stroke();

  // Compute smart clean nm graduation ticks from 0 to thicknessNm
  const tickStep =
    thicknessNm <= 120 ? 25 : thicknessNm <= 300 ? 50 : thicknessNm <= 650 ? 100 : 200;

  // Top 0 nm tick (always highlighted as pitch-black destructive band)
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(spineX - 10, yTop);
  ctx.lineTo(spineX + 12, yTop);
  ctx.stroke();

  ctx.font = "700 14px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'left';
  ctx.fillText('0 nm', spineX + 18, yTop);
  ctx.font = "600 11px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('BLACK (Δφ=π)', spineX + 74, yTop);

  // Intermediate graduation ticks
  if (thicknessNm >= 10) {
    const minorStep = tickStep / 2;
    for (let t = minorStep; t < thicknessNm - minorStep * 0.35; t += minorStep) {
      const frac = t / thicknessNm;
      const py = yTop + frac * spanY;
      const isMajor = Math.abs(t % tickStep) < 1e-3;
      ctx.strokeStyle = isMajor ? 'rgba(186, 230, 253, 0.72)' : 'rgba(148, 163, 184, 0.38)';
      ctx.lineWidth = isMajor ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(spineX - (isMajor ? 6 : 3), py);
      ctx.lineTo(spineX + (isMajor ? 10 : 6), py);
      ctx.stroke();

      if (isMajor && py > yTop + 26 && py < yBot - 28) {
        ctx.font = "500 13px 'JetBrains Mono', monospace";
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(`${Math.round(t)} nm`, spineX + 18, py);
      }
    }
  }

  // Bottom t_max live badge & color swatch
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(spineX - 12, yBot);
  ctx.lineTo(spineX + 14, yBot);
  ctx.stroke();

  // Live swatch box at bottom of ruler
  ctx.fillStyle = bottomCss;
  ctx.beginPath();
  ctx.roundRect(spineX + 18, yBot - 11, 22, 22, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.font = "700 15px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(`t_max = ${thicknessNm.toFixed(0)} nm`, spineX + 48, yBot);

  // Live Marker #1: 1st Bright Fringe height on the ruler spine
  let firstBrightFrac = null;
  if (thicknessNm > 2 && firstBrightNm > 0 && firstBrightNm <= thicknessNm) {
    firstBrightFrac = firstBrightNm / thicknessNm;
    const pyB = yTop + firstBrightFrac * spanY;
    // Glowing amber pointer triangle on left of spine
    ctx.save();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(spineX - 2, pyB);
    ctx.lineTo(spineX - 15, pyB - 7);
    ctx.lineTo(spineX - 15, pyB + 7);
    ctx.closePath();
    ctx.fill();

    // Pill tag (nudged slightly if very close to top/bottom, cleanly clear of right barX)
    const pillY = clamp(pyB, yTop + 26, yBot - 30);
    const pillX = spineX + 94;
    ctx.fillStyle = 'rgba(120, 53, 15, 0.88)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY - 14, 152, 28, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.font = "600 11.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(
      `1st Bright ${firstBrightNm.toFixed(0)} nm`,
      pillX + 9,
      pillY + 0.5
    );
    ctx.restore();
  }

  // Live Marker #2: Compact 0..1000 nm live range meter on right edge of ruler card
  const barX = w - 28;
  const barW = 8;
  ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
  ctx.beginPath();
  ctx.roundRect(barX, yTop, barW, spanY, 4);
  ctx.fill();

  const fillFrac = clamp(thicknessNm / 1000, 0, 1);
  const fillH = Math.max(4, fillFrac * spanY);
  const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(1, sourceMode === 'mono' ? wavelengthToRGB(lambdaRef).hexString : '#a855f7');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(barX, yTop, barW, fillH, 4);
  ctx.fill();

  return firstBrightFrac;
}

/**
 * Paint exact Airy concentric Newton's Rings onto a circular CanvasTexture.
 * Uses air gap t(r) = t_edge * (r / R_disk)^2 with glass (1.52) / air (1.00) / glass (1.52).
 * Exact dark center spot at r = 0 (Δφ_top = 0, Δφ_bot = π).
 */
function paintNewtonTexture(ctx, size, prof, tEdgeNm, sourceMode, wavelength) {
  const lut = new Uint8Array(NEWTON_LUT_SIZE * 3);
  const monoBase = sourceMode === 'mono' ? wavelengthToRGB(wavelength) : null;

  for (let k = 0; k < NEWTON_LUT_SIZE; k += 1) {
    const u = k / (NEWTON_LUT_SIZE - 1);
    const tRad = tEdgeNm * u * u;
    evalAiryPatternRGB(prof, tRad, sourceMode, wavelength, monoBase, lut, k * 3);
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const maxR = size * 0.5 - 3;
  const duSub = 0.34 / maxR;
  const lutScale = NEWTON_LUT_SIZE - 1;

  for (let py = 0; py < size; py += 1) {
    const dy = py - cy;
    const dySq = dy * dy;
    const rowOff = py * size * 4;
    for (let px = 0; px < size; px += 1) {
      const dx = px - cx;
      const rPx = Math.sqrt(dx * dx + dySq);
      const u = rPx / maxR;
      const idx = rowOff + px * 4;

      if (u >= 1.012) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      // 3-tap radial supersampling from the exact Airy LUT prevents moiré even at 20+ rings
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      for (let s = -1; s <= 1; s += 1) {
        const uS = clamp(u + s * duSub, 0, 1);
        const fIdx = uS * lutScale;
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(lutScale, i0 + 1);
        const frac = fIdx - i0;
        const o0 = i0 * 3;
        const o1 = i1 * 3;
        rAcc += lut[o0] + (lut[o1] - lut[o0]) * frac;
        gAcc += lut[o0 + 1] + (lut[o1 + 1] - lut[o0 + 1]) * frac;
        bAcc += lut[o0 + 2] + (lut[o1 + 2] - lut[o0 + 2]) * frac;
      }

      const alphaEdge = u <= 0.992 ? 255 : Math.round(clamp((1.012 - u) / 0.02, 0, 1) * 255);
      data[idx] = Math.round(rAcc / 3);
      data[idx + 1] = Math.round(gAcc / 3);
      data[idx + 2] = Math.round(bAcc / 3);
      data[idx + 3] = alphaEdge;
    }
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Paint calibrated travelling-microscope crosshair & r_m = √(mλR) markers over the circular view.
 */
function paintNewtonReticleTexture(ctx, size, lambdaRef, RLensM, tEdgeNm) {
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rad = size * 0.5 - 6;

  // Delicate calibrated optical crosshairs
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx - rad, cy);
  ctx.lineTo(cx + rad, cy);
  ctx.moveTo(cx, cy - rad);
  ctx.lineTo(cx, cy + rad);
  ctx.stroke();

  // Millimeter radial ruler ticks along +X axis
  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let mm = 1; mm <= 3; mm += 1) {
    const px = cx + (mm / NEWTON_APERTURE_MM) * rad;
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px, cy - 6);
    ctx.lineTo(px, cy + 6);
    ctx.stroke();
    if (mm < 3) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.fillText(`${mm}mm`, px, cy + 10);
    }
  }

  // Center m=0 dark spot ring marker
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Mark exact analytical dark-ring radii r_1, r_2, r_3 along -45° diagonal (upper-right quadrant)
  if (tEdgeNm > 1 && Number.isFinite(RLensM)) {
    const ang = -Math.PI * 0.25;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    let lastPx = 0;
    for (let m = 1; m <= 3; m += 1) {
      const rmMm = Math.sqrt(m * (lambdaRef * 1e-9) * RLensM) * 1e3;
      if (rmMm > NEWTON_APERTURE_MM * 0.96) break;
      const rPx = (rmMm / NEWTON_APERTURE_MM) * rad;
      if (rPx - lastPx < 24) break;
      lastPx = rPx;

      const mx = cx + cosA * rPx;
      const my = cy + sinA * rPx;

      // Glowing amber pip right on the dark ring
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(mx, my, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Tiny pill label r_m
      const lx = mx + 12;
      const ly = my - 12;
      ctx.fillStyle = 'rgba(8, 13, 24, 0.84)';
      ctx.beginPath();
      ctx.roundRect(lx - 14, ly - 10, 28, 19, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.font = "700 12px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`r${m}`, lx, ly);
    }
  }
}

/**
 * Draw Newton's Rings radial cross-section preview inside the Image Preview panel.
 */
function drawNewtonPreview(ctx, w, h, prof, tEdgeNm, RLensM, sourceMode, wavelength, lambdaRef) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#040812';
  ctx.fillRect(0, 0, w, h);

  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    sourceMode === 'white'
      ? "NEWTON'S RINGS RADIAL SLICE (r: -3 → +3 mm)"
      : `NEWTON'S RINGS  (λ = ${wavelength} nm)`,
    10,
    5
  );

  const stripX = 10;
  const stripY = 19;
  const stripW = w - 20;
  const stripH = 66;
  const monoBase = sourceMode === 'mono' ? wavelengthToRGB(wavelength) : null;
  const rgb = new Uint8Array(3);

  // Paint symmetric diameter slice (-a → 0 → +a) showing dark center spot & √m ring compression!
  for (let px = 0; px < stripW; px += 1) {
    const u = Math.abs((px / Math.max(1, stripW - 1)) * 2 - 1);
    const tCol = tEdgeNm * u * u;
    evalAiryPatternRGB(prof, tCol, sourceMode, wavelength, monoBase, rgb, 0);
    ctx.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
    ctx.fillRect(stripX + px, stripY, 1.5, stripH);
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(stripX, stripY, stripW, stripH);

  // Center contact marker r = 0
  const midX = stripX + stripW * 0.5;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(midX, stripY - 2);
  ctx.lineTo(midX, stripY + stripH + 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Mark r_1 on both sides of center
  if (tEdgeNm > 1 && Number.isFinite(RLensM)) {
    const r1Mm = Math.sqrt((lambdaRef * 1e-9) * RLensM) * 1e3;
    if (r1Mm <= NEWTON_APERTURE_MM) {
      const dx1 = (r1Mm / NEWTON_APERTURE_MM) * (stripW * 0.5);
      ctx.fillStyle = '#fbbf24';
      for (const sgn of [-1, 1]) {
        const px1 = midX + sgn * dx1;
        ctx.beginPath();
        ctx.moveTo(px1, stripY);
        ctx.lineTo(px1 - 3.5, stripY - 5);
        ctx.lineTo(px1 + 3.5, stripY - 5);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Mini parabolic air-gap profile t(r) = r² / (2R) below the fringe strip
  const profY = stripY + stripH + 14;
  const profH = 30;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(stripX, profY + profH);
  ctx.lineTo(stripX + stripW, profY + profH);
  ctx.stroke();

  const sagPx = clamp((tEdgeNm / 6000) * (profH - 4), 2, profH - 4);
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let px = 0; px <= stripW; px += 4) {
    const u = (px / stripW) * 2 - 1;
    const py = profY + profH - sagPx * u * u;
    if (px === 0) ctx.moveTo(stripX + px, py);
    else ctx.lineTo(stripX + px, py);
  }
  ctx.stroke();

  // Readout footer
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(
    tEdgeNm > 0 ? `R_lens = ${RLensM.toFixed(2)} m · t_edge = ${tEdgeNm.toFixed(0)} nm` : 'Flat Contact (t = 0 nm)',
    10,
    profY + profH + 8
  );

  ctx.fillStyle = '#fcd34d';
  ctx.font = "500 9px 'JetBrains Mono', monospace";
  const r1Text =
    tEdgeNm > 0 && Number.isFinite(RLensM)
      ? `r₁ = ${(Math.sqrt(lambdaRef * 1e-9 * RLensM) * 1e3).toFixed(2)} mm`
      : 'r₁ = ∞';
  ctx.fillText(`Dark Center (Δφ = π) · ${r1Text}`, 10, profY + profH + 22);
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

function replaceSprite(parent, oldSprite, text, pos, opts = {}) {
  if (oldSprite && parent) {
    parent.remove(oldSprite);
    disposeObject3D(oldSprite);
  }
  const s = createTextSprite(text, opts);
  s.position.copy(pos);
  if (parent) parent.add(s);
  return s;
}

function clearSprite(parent, sprite) {
  if (sprite && parent) {
    parent.remove(sprite);
    disposeObject3D(sprite);
  }
  return null;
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
    filmGeometry: 'slab',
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
      key: 'filmGeometry',
      type: 'segmented',
      label: 'Film Geometry',
      options: [
        { label: 'Flat Slab', value: 'slab' },
        { label: 'Soap Wedge', value: 'wedge' },
        { label: "Newton's Rings", value: 'newton' },
      ],
    },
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
      enabledWhen: (p) => (p.filmGeometry || 'slab') === 'slab',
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
      hint: 'Slab: uniform t · Wedge: bottom t_max · Newton: air-gap scale',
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
      enabledWhen: (p) => (p.filmGeometry || 'slab') !== 'newton',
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
      enabledWhen: (p) => (p.filmGeometry || 'slab') !== 'newton',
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
      enabledWhen: (p) => (p.filmGeometry || 'slab') === 'slab',
    },
    {
      key: 'n1',
      type: 'range',
      label: 'Top Medium n₁',
      min: 1.00,
      max: 1.60,
      step: 0.01,
      decimals: 2,
      enabledWhen: (p) => (p.filmGeometry || 'slab') === 'slab',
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
    lastGeometry = null;
    isApplyingGeometry = false;
    savedSlabThickness = null;
    autoBumpedWedge = false;
    lastElapsed = 0;

    rootGroup = new THREE.Group();
    rootGroup.name = 'thinFilmRoot';
    scene.add(rootGroup);

    slabGroup = new THREE.Group();
    slabGroup.name = 'thinFilmSlabGroup';
    rootGroup.add(slabGroup);

    wedgeGroup = new THREE.Group();
    wedgeGroup.name = 'thinFilmWedgeGroup';
    wedgeGroup.visible = false;
    rootGroup.add(wedgeGroup);

    newtonGroup = new THREE.Group();
    newtonGroup.name = 'thinFilmNewtonGroup';
    newtonGroup.visible = false;
    rootGroup.add(newtonGroup);

    // ═════════════════════════════════════════════════════════════════
    // 1. FLAT SLAB GEOMETRY (100% Preserved)
    // ═════════════════════════════════════════════════════════════════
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
    slabGroup.add(filmMesh);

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
    slabGroup.add(filmEdges);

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
    slabGroup.add(topInterfaceLine);

    const ifaceGeomBot = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-SLAB_HALF_W, Y_TOP - 1, 0.02),
      new THREE.Vector3(SLAB_HALF_W, Y_TOP - 1, 0.02),
    ]);
    botInterfaceLine = new THREE.Line(
      ifaceGeomBot,
      new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.78 })
    );
    botInterfaceLine.renderOrder = 6;
    slabGroup.add(botInterfaceLine);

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
    slabGroup.add(subMesh);

    subEdgeMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
    });
    subEdges = new THREE.LineSegments(new THREE.EdgesGeometry(subBox), subEdgeMat);
    subEdges.renderOrder = 3;
    slabGroup.add(subEdges);

    // Collimator housing at incident beam origin
    emitterGroup = createCollimator();
    slabGroup.add(emitterGroup);

    // Rays
    incRay = createLaserRay(0xe2e8f0, 0.038, 0.11);
    ray1 = createLaserRay(0x7dd3fc, 0.034, 0.095);
    rayRefrDown = createLaserRay(0xbae6fd, 0.028, 0.08);
    rayRefrUp = createLaserRay(0xbae6fd, 0.028, 0.08);
    ray2 = createLaserRay(0x7dd3fc, 0.034, 0.095);
    rayTrans = createLaserRay(0x64748b, 0.022, 0.062);
    slabGroup.add(incRay, ray1, rayRefrDown, rayRefrUp, ray2, rayTrans);

    // Vertex markers
    const dotGeom = new THREE.SphereGeometry(0.085, 16, 16);
    dotP1 = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }));
    dotPBot = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0x7dd3fc, toneMapped: false }));
    dotP2 = new THREE.Mesh(dotGeom, new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }));
    dotP1.renderOrder = 10;
    dotPBot.renderOrder = 10;
    dotP2.renderOrder = 10;
    slabGroup.add(dotP1, dotPBot, dotP2);

    // Dashed surface normals & common wavefront marker
    const origin = new THREE.Vector3();
    normalP1 = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.18, 0.14, 0.65);
    normalPBot = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.16, 0.13, 0.52);
    normalP2 = createDashedLine(origin, new THREE.Vector3(0, 1, 0), 0x94a3b8, 0.16, 0.13, 0.42);
    wavefrontLine = createDashedLine(origin, new THREE.Vector3(1, 0, 0), 0xfbbf24, 0.14, 0.12, 0.68);
    slabGroup.add(normalP1, normalPBot, normalP2, wavefrontLine);

    // Angle arcs
    arcTheta1 = createDynamicLine(25, 0xfbbf24, 0.9).line;
    arcTheta2 = createDynamicLine(25, 0x38bdf8, 0.9).line;
    slabGroup.add(arcTheta1, arcTheta2);

    // Animated wave curves along Ray 1 and Ray 2
    const w1 = createDynamicLine(WAVE_SAMPLES, 0x34d399, 0.95);
    wave1Line = w1.line;
    wave1Mat = w1.mat;
    wave1Line.renderOrder = 12;
    slabGroup.add(wave1Line);

    const w2 = createDynamicLine(WAVE_SAMPLES, 0x34d399, 0.95);
    wave2Line = w2.line;
    wave2Mat = w2.mat;
    wave2Line.renderOrder = 12;
    slabGroup.add(wave2Line);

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
    slabGroup.add(resFrameGroup);

    // ═════════════════════════════════════════════════════════════════
    // 2. SOAP WEDGE GEOMETRY (Vertical Gravity-Drained Soap Film)
    // ═════════════════════════════════════════════════════════════════
    wedgeCanvas = document.createElement('canvas');
    wedgeCanvas.width = WEDGE_TEX_W;
    wedgeCanvas.height = WEDGE_TEX_H;
    wedgeCtx = wedgeCanvas.getContext('2d');
    wedgeTex = new THREE.CanvasTexture(wedgeCanvas);
    wedgeTex.colorSpace = THREE.SRGBColorSpace;
    wedgeTex.minFilter = THREE.LinearFilter;
    wedgeTex.magFilter = THREE.LinearFilter;

    // Vertical gravity-drained soap film disc stretched inside the wire loop
    const wedgeFilmMesh = new THREE.Mesh(
      new THREE.CircleGeometry(WEDGE_R - 0.052, 96),
      new THREE.MeshBasicMaterial({
        map: wedgeTex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.98,
        toneMapped: false,
      })
    );
    wedgeFilmMesh.position.set(WEDGE_CX, WEDGE_CY, 0);
    wedgeFilmMesh.renderOrder = 3;
    wedgeGroup.add(wedgeFilmMesh);

    // Delicate rim meniscus sheen (zero haze in center so top black band stays pitch black!)
    const wedgeSheenTex = createWedgeSheenTexture();
    const wedgeSheenMesh = new THREE.Mesh(
      new THREE.CircleGeometry(WEDGE_R - 0.05, 96),
      new THREE.MeshBasicMaterial({
        map: wedgeSheenTex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    wedgeSheenMesh.position.set(WEDGE_CX, WEDGE_CY, 0.015);
    wedgeSheenMesh.renderOrder = 4;
    wedgeGroup.add(wedgeSheenMesh);

    // Gorgeous glowing 3D circular wire loop dipping frame
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.88,
      roughness: 0.2,
      emissive: 0x0284c7,
      emissiveIntensity: 0.34,
    });
    const wireTorus = new THREE.Mesh(new THREE.TorusGeometry(WEDGE_R, 0.082, 24, 96), wireMat);
    wireTorus.position.set(WEDGE_CX, WEDGE_CY, 0);
    wireTorus.renderOrder = 6;
    wedgeGroup.add(wireTorus);

    // Soft glowing aura halo around the circular wire frame
    wedgeWireGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const wireGlowTorus = new THREE.Mesh(new THREE.TorusGeometry(WEDGE_R, 0.15, 16, 96), wedgeWireGlowMat);
    wireGlowTorus.position.set(WEDGE_CX, WEDGE_CY, 0);
    wireGlowTorus.renderOrder = 5;
    wedgeGroup.add(wireGlowTorus);

    // Wet soapy inner meniscus ring clinging to wire
    const meniscusRing = new THREE.Mesh(
      new THREE.TorusGeometry(WEDGE_R - 0.068, 0.026, 12, 96),
      new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        toneMapped: false,
      })
    );
    meniscusRing.position.set(WEDGE_CX, WEDGE_CY, 0);
    meniscusRing.renderOrder = 6;
    wedgeGroup.add(meniscusRing);

    // Dipping handle collar, metallic stem, anodized grip & glowing soapy reservoir dish
    const collarMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.24, 24), wireMat);
    collarMesh.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 0.09, 0);
    wedgeGroup.add(collarMesh);

    const stemMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.32, 20), wireMat);
    stemMesh.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 0.8, 0);
    wedgeGroup.add(stemMesh);

    const gripMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.65,
    });
    const gripMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.145, 0.48, 24), gripMat);
    gripMesh.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 1.18, 0);
    wedgeGroup.add(gripMesh);

    const dishBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.24, 0.15, 40),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.72 })
    );
    dishBase.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 1.5, 0);
    wedgeGroup.add(dishBase);

    const dishLiquid = new THREE.Mesh(
      new THREE.CircleGeometry(1.02, 40),
      new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    dishLiquid.rotation.x = -Math.PI / 2;
    dishLiquid.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 1.415, 0);
    wedgeGroup.add(dishLiquid);

    const dishRim = new THREE.Mesh(
      new THREE.TorusGeometry(1.12, 0.025, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, toneMapped: false })
    );
    dishRim.rotation.x = Math.PI / 2;
    dishRim.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R - 1.42, 0);
    wedgeGroup.add(dishRim);

    // Subtle hanging gravity-drainage soap droplet at the bottom inner rim
    wedgeDropletMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 18, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.45,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
      })
    );
    wedgeDropletMesh.scale.set(0.85, 1.28, 0.85);
    wedgeDropletMesh.position.set(WEDGE_CX, WEDGE_CY - WEDGE_R + 0.1, 0.06);
    wedgeDropletMesh.renderOrder = 8;
    wedgeGroup.add(wedgeDropletMesh);

    // Exaggerated Tapered Side Wedge Cross-Section (shows gravity thickness t(y) = 0 → t_max)
    const profPos = new Float32Array(4 * 3);
    const profUv = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);
    wedgeProfileGeom = new THREE.BufferGeometry();
    wedgeProfileGeom.setAttribute('position', new THREE.BufferAttribute(profPos, 3));
    wedgeProfileGeom.setAttribute('uv', new THREE.BufferAttribute(profUv, 2));
    wedgeProfileGeom.setIndex([0, 2, 1, 1, 2, 3]);
    const wedgeProfileMesh = new THREE.Mesh(
      wedgeProfileGeom,
      new THREE.MeshBasicMaterial({
        map: wedgeTex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.94,
        toneMapped: false,
      })
    );
    wedgeProfileMesh.renderOrder = 4;
    wedgeGroup.add(wedgeProfileMesh);

    wedgeProfileOutline = createDynamicLine(5, 0x7dd3fc, 0.85).line;
    wedgeProfileOutline.renderOrder = 6;
    wedgeGroup.add(wedgeProfileOutline);

    // Subtle downward gravity vector arrow beside the side wedge profile
    const gArrow = new THREE.Group();
    const gShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.88, 12),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, toneMapped: false })
    );
    const gHead = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.22, 14),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, toneMapped: false })
    );
    gHead.rotation.z = Math.PI;
    gHead.position.y = -0.52;
    gArrow.add(gShaft, gHead);
    gArrow.position.set(WEDGE_PROF_X - 0.56, WEDGE_CY, 0.02);
    wedgeGroup.add(gArrow);

    // Vertical Thickness Ruler + Live Marker Plane
    wedgeRulerCanvas = document.createElement('canvas');
    wedgeRulerCanvas.width = WEDGE_RULER_W;
    wedgeRulerCanvas.height = WEDGE_RULER_H;
    wedgeRulerCtx = wedgeRulerCanvas.getContext('2d');
    wedgeRulerTex = new THREE.CanvasTexture(wedgeRulerCanvas);
    wedgeRulerTex.colorSpace = THREE.SRGBColorSpace;
    wedgeRulerTex.minFilter = THREE.LinearFilter;
    wedgeRulerTex.magFilter = THREE.LinearFilter;

    const rulerPlaneH = WEDGE_R * 2 + 0.55;
    const rulerPlaneW = rulerPlaneH * (WEDGE_RULER_W / WEDGE_RULER_H);
    const wedgeRulerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(rulerPlaneW, rulerPlaneH),
      new THREE.MeshBasicMaterial({
        map: wedgeRulerTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    wedgeRulerMesh.position.set(WEDGE_RULER_X, WEDGE_CY, 0.02);
    wedgeRulerMesh.renderOrder = 8;
    wedgeGroup.add(wedgeRulerMesh);

    // Glowing live 3D marker bead moving along the 0..1000 nm range bar on the ruler
    wedgeLiveMarkerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
    wedgeLiveMarkerDot = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 16), wedgeLiveMarkerMat);
    wedgeLiveMarkerDot.renderOrder = 12;
    wedgeGroup.add(wedgeLiveMarkerDot);

    // Horizontal dashed guide connecting 1st bright band on circular film to ruler marker
    wedgeGuideBright = createDashedLine(origin, new THREE.Vector3(1, 0, 0), 0xfbbf24, 0.14, 0.1, 0.72);
    wedgeGuideBright.renderOrder = 10;
    wedgeGroup.add(wedgeGuideBright);

    // Delicate top black-band callout pointer line
    wedgeBlackGuide = createDashedLine(
      new THREE.Vector3(WEDGE_CX, WEDGE_CY + WEDGE_R - 0.12, 0.04),
      new THREE.Vector3(WEDGE_CX, WEDGE_CY + WEDGE_R + 0.45, 0.04),
      0xf8fafc,
      0.1,
      0.08,
      0.7
    );
    wedgeBlackGuide.renderOrder = 10;
    wedgeGroup.add(wedgeBlackGuide);

    // Compact grazing collimator + θ₁ indicator on far left (zero overlap with soap loop)
    wedgeIncEmitter = createCollimator();
    wedgeIncEmitter.scale.setScalar(0.72);
    wedgeGroup.add(wedgeIncEmitter);

    wedgeIncRay = createLaserRay(0xe2e8f0, 0.026, 0.072);
    wedgeReflRay = createLaserRay(0x7dd3fc, 0.024, 0.068);
    wedgeNormalLine = createDashedLine(origin, new THREE.Vector3(-1, 0, 0), 0x94a3b8, 0.14, 0.1, 0.55);
    wedgeGroup.add(wedgeIncRay, wedgeReflRay, wedgeNormalLine);

    // ═════════════════════════════════════════════════════════════════
    // 3. NEWTON'S RINGS GEOMETRY (Plano-Convex Lens on Flat Glass Plate)
    // ═════════════════════════════════════════════════════════════════
    newtonCanvas = document.createElement('canvas');
    newtonCanvas.width = NEWTON_TEX_SIZE;
    newtonCanvas.height = NEWTON_TEX_SIZE;
    newtonCtx = newtonCanvas.getContext('2d');
    newtonTex = new THREE.CanvasTexture(newtonCanvas);
    newtonTex.colorSpace = THREE.SRGBColorSpace;
    newtonTex.minFilter = THREE.LinearFilter;
    newtonTex.magFilter = THREE.LinearFilter;

    // 3A. Tilted 3D Optical Stage (Flat Glass Base + Contact Rings + Plano-Convex Lens + 45° Beam Splitter)
    newtonStageGroup = new THREE.Group();
    newtonStageGroup.position.set(NEWTON_STAGE_X, NEWTON_STAGE_Y, 0);
    newtonStageGroup.rotation.set(0.44, 0.22, 0);
    newtonGroup.add(newtonStageGroup);

    // Matte black optical anti-reflection backing pad beneath the flat glass plate
    const blackBacking = new THREE.Mesh(
      new THREE.BoxGeometry(4.36, 0.14, 4.36),
      new THREE.MeshStandardMaterial({ color: 0x050811, roughness: 0.85, metalness: 0.15 })
    );
    blackBacking.position.set(0, -0.53, 0);
    newtonStageGroup.add(blackBacking);

    // Flat optical glass base plate (n = 1.52) with top face cleanly at y = 0
    const baseGlassBox = new THREE.BoxGeometry(4.22, 0.46, 4.22);
    const baseGlassMesh = new THREE.Mesh(
      baseGlassBox,
      new THREE.MeshPhysicalMaterial({
        color: 0x94a3b8,
        emissive: 0x0f172a,
        emissiveIntensity: 0.25,
        roughness: 0.12,
        metalness: 0.08,
        transparent: true,
        opacity: 0.44,
      })
    );
    baseGlassMesh.position.set(0, -0.23, 0);
    baseGlassMesh.renderOrder = 2;
    newtonStageGroup.add(baseGlassMesh);

    const baseGlassEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(baseGlassBox),
      new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.58 })
    );
    baseGlassEdges.position.copy(baseGlassMesh.position);
    baseGlassEdges.renderOrder = 3;
    newtonStageGroup.add(baseGlassEdges);

    // Exact Concentric Newton's Rings painted right onto the 3D contact interface!
    const contactRingsMesh = new THREE.Mesh(
      new THREE.CircleGeometry(NEWTON_LENS_R, 96),
      new THREE.MeshBasicMaterial({
        map: newtonTex,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    contactRingsMesh.rotation.x = -Math.PI / 2;
    contactRingsMesh.position.set(0, 0.008, 0);
    contactRingsMesh.renderOrder = 4;
    newtonStageGroup.add(contactRingsMesh);

    // Subtle circular contact boundary highlight on top of flat glass plate
    const contactBorderRing = new THREE.Mesh(
      new THREE.RingGeometry(NEWTON_LENS_R - 0.022, NEWTON_LENS_R + 0.022, 96),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    contactBorderRing.rotation.x = -Math.PI / 2;
    contactBorderRing.position.set(0, 0.009, 0);
    contactBorderRing.renderOrder = 5;
    newtonStageGroup.add(contactBorderRing);

    // Sleek translucent 3D Plano-Convex Glass Lens resting curved-side-down at (0, 0.014, 0)
    const initSag = 0.28;
    const lathePts = [];
    const N_BOT = 28;
    for (let i = 0; i <= N_BOT; i += 1) {
      const u = i / N_BOT;
      lathePts.push(new THREE.Vector2(u * NEWTON_LENS_R, NEWTON_LENS_BASE_Y + initSag * u * u));
    }
    lathePts.push(new THREE.Vector2(NEWTON_LENS_R, NEWTON_LENS_BASE_Y + initSag + NEWTON_LENS_EDGE_H));
    lathePts.push(new THREE.Vector2(0, NEWTON_LENS_BASE_Y + initSag + NEWTON_LENS_EDGE_H));

    newtonLensGeom = new THREE.LatheGeometry(lathePts, 72);
    // Record per-vertex role ('bot' vs 'top') and normalized radius u so curvature updates smoothly in-place
    const lPos = newtonLensGeom.attributes.position;
    const metaRole = new Uint8Array(lPos.count);
    const metaU = new Float32Array(lPos.count);
    for (let i = 0; i < lPos.count; i += 1) {
      const x = lPos.getX(i);
      const y = lPos.getY(i);
      const z = lPos.getZ(i);
      metaRole[i] = y > NEWTON_LENS_BASE_Y + initSag + 0.05 ? 1 : 0;
      metaU[i] = clamp(Math.hypot(x, z) / NEWTON_LENS_R, 0, 1);
    }
    newtonLensGeom.userData.metaRole = metaRole;
    newtonLensGeom.userData.metaU = metaU;

    const newtonLensMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.16,
      roughness: 0.07,
      metalness: 0.06,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const newtonLensMesh = new THREE.Mesh(newtonLensGeom, newtonLensMat);
    newtonLensMesh.renderOrder = 6;
    newtonStageGroup.add(newtonLensMesh);

    // Crisp rim rings & curved front meridian arc so the spherical lens & air gap read unmistakably
    const lensRimMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.72,
      toneMapped: false,
    });
    newtonLensTopRim = new THREE.Mesh(new THREE.TorusGeometry(NEWTON_LENS_R, 0.022, 12, 72), lensRimMat);
    newtonLensTopRim.rotation.x = Math.PI / 2;
    newtonLensTopRim.renderOrder = 7;
    newtonStageGroup.add(newtonLensTopRim);

    newtonLensBotRim = new THREE.Mesh(
      new THREE.TorusGeometry(NEWTON_LENS_R, 0.018, 12, 72),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, toneMapped: false })
    );
    newtonLensBotRim.rotation.x = Math.PI / 2;
    newtonLensBotRim.renderOrder = 7;
    newtonStageGroup.add(newtonLensBotRim);

    newtonMeridianLine = createDynamicLine(49, 0x7dd3fc, 0.85).line;
    newtonMeridianLine.renderOrder = 8;
    newtonStageGroup.add(newtonMeridianLine);

    newtonGapCaliper = createDynamicLine(6, 0xfbbf24, 0.92).line;
    newtonGapCaliper.renderOrder = 9;
    newtonStageGroup.add(newtonGapCaliper);

    // Center contact point subtle cyan ring indicator
    newtonCenterDot = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.11, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    newtonCenterDot.rotation.x = -Math.PI / 2;
    newtonCenterDot.position.set(0, 0.013, 0);
    newtonCenterDot.renderOrder = 8;
    newtonStageGroup.add(newtonCenterDot);

    // 45° Half-Silvered Glass Beam Splitter suspended above the plano-convex lens
    const splitterBox = new THREE.BoxGeometry(1.55, 0.055, 1.32);
    const splitterMesh = new THREE.Mesh(
      splitterBox,
      new THREE.MeshPhysicalMaterial({
        color: 0xcffafe,
        emissive: 0x0284c7,
        emissiveIntensity: 0.22,
        roughness: 0.06,
        metalness: 0.22,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    splitterMesh.position.set(0, 2.15, 0);
    splitterMesh.rotation.z = -Math.PI / 4;
    splitterMesh.renderOrder = 7;
    newtonStageGroup.add(splitterMesh);

    const splitterEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(splitterBox),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.75 })
    );
    splitterEdges.position.copy(splitterMesh.position);
    splitterEdges.rotation.copy(splitterMesh.rotation);
    splitterEdges.renderOrder = 8;
    newtonStageGroup.add(splitterEdges);

    // Collimator illuminating the 45° beam splitter horizontally from the left
    const newtonEmitter = createCollimator();
    newtonEmitter.scale.setScalar(0.82);
    newtonEmitter.position.set(-2.75, 2.15, 0);
    newtonEmitter.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0));
    newtonStageGroup.add(newtonEmitter);

    newtonIncRay = createLaserRay(0xf1f5f9, 0.032, 0.09);
    newtonDownRay = createLaserRay(0xf1f5f9, 0.028, 0.08);
    newtonUpRay = createLaserRay(0x7dd3fc, 0.030, 0.085);
    newtonStageGroup.add(newtonIncRay, newtonDownRay, newtonUpRay);

    // Subtle animated photon pulse tracing the beam-splitter path
    newtonPulseMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false });
    newtonPulseDot = new THREE.Mesh(new THREE.SphereGeometry(0.072, 14, 14), newtonPulseMat);
    newtonPulseDot.renderOrder = 12;
    newtonStageGroup.add(newtonPulseDot);

    // 3B. Face-On Travelling Microscope Top-Down View (Right side — razor-sharp in 3D & 2D!)
    newtonScopeGroup = new THREE.Group();
    newtonScopeGroup.position.set(NEWTON_SCOPE_X, NEWTON_SCOPE_Y, 0);
    newtonGroup.add(newtonScopeGroup);

    const scopeBack = new THREE.Mesh(
      new THREE.CircleGeometry(NEWTON_MIC_R + 0.06, 72),
      new THREE.MeshBasicMaterial({ color: 0x040812, side: THREE.DoubleSide })
    );
    scopeBack.position.z = -0.02;
    newtonScopeGroup.add(scopeBack);

    const scopeRingsMesh = new THREE.Mesh(
      new THREE.CircleGeometry(NEWTON_MIC_R, 96),
      new THREE.MeshBasicMaterial({
        map: newtonTex,
        transparent: true,
        opacity: 1.0,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    scopeRingsMesh.position.z = 0.008;
    scopeRingsMesh.renderOrder = 5;
    newtonScopeGroup.add(scopeRingsMesh);

    // Calibrated Reticle Overlay (crosshairs, mm ticks, exact r_1, r_2, r_3 dark-ring markers)
    newtonReticleCanvas = document.createElement('canvas');
    newtonReticleCanvas.width = NEWTON_TEX_SIZE;
    newtonReticleCanvas.height = NEWTON_TEX_SIZE;
    newtonReticleCtx = newtonReticleCanvas.getContext('2d');
    newtonReticleTex = new THREE.CanvasTexture(newtonReticleCanvas);
    newtonReticleTex.colorSpace = THREE.SRGBColorSpace;
    newtonReticleTex.minFilter = THREE.LinearFilter;
    newtonReticleTex.magFilter = THREE.LinearFilter;

    const scopeReticleMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(NEWTON_MIC_R * 2, NEWTON_MIC_R * 2),
      new THREE.MeshBasicMaterial({
        map: newtonReticleTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    scopeReticleMesh.position.z = 0.024;
    scopeReticleMesh.renderOrder = 8;
    newtonScopeGroup.add(scopeReticleMesh);

    // Machined dark-metallic eyepiece bezel + glowing accent rim
    const scopeBezel = new THREE.Mesh(
      new THREE.TorusGeometry(NEWTON_MIC_R + 0.09, 0.105, 20, 72),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.82, roughness: 0.28 })
    );
    scopeBezel.renderOrder = 7;
    newtonScopeGroup.add(scopeBezel);

    newtonScopeRimGlowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.52,
      toneMapped: false,
    });
    const scopeOuterRing = new THREE.Mesh(
      new THREE.TorusGeometry(NEWTON_MIC_R + 0.19, 0.022, 12, 72),
      newtonScopeRimGlowMat
    );
    scopeOuterRing.renderOrder = 8;
    newtonScopeGroup.add(scopeOuterRing);
  },

  update(params) {
    if (!rootGroup) return;

    // ── Film Geometry Switch & Clean State Sync ──────────────────────
    const rawGeom = params.filmGeometry;
    const filmGeometry = rawGeom === 'wedge' || rawGeom === 'newton' ? rawGeom : 'slab';
    const rawThick = Number(params.thicknessNm);
    const thicknessNm = clamp(Number.isFinite(rawThick) ? rawThick : 210, 0, 1000);

    if (lastGeometry === null) {
      lastGeometry = filmGeometry;
      if (filmGeometry === 'slab') savedSlabThickness = thicknessNm;
    } else if (!isApplyingGeometry && filmGeometry !== lastGeometry) {
      const prevGeom = lastGeometry;
      lastGeometry = filmGeometry;
      if (prevGeom === 'slab') {
        savedSlabThickness = thicknessNm;
      }
      // On entering Soap Wedge from a thin slab (e.g. 210 nm), bump to 650 nm so multi-order
      // descending rainbow bands + pitch-black top band appear immediately (still 100% user-adjustable!)
      if (filmGeometry === 'wedge' && thicknessNm < 450 && uiBridge && typeof uiBridge.setParams === 'function') {
        autoBumpedWedge = true;
        isApplyingGeometry = true;
        uiBridge.setParams({ thicknessNm: 650 });
        isApplyingGeometry = false;
        return;
      }
      // If leaving Soap Wedge untouched after auto-bump, restore the user's previous thickness seamlessly
      if (
        prevGeom === 'wedge' &&
        autoBumpedWedge &&
        Math.abs(thicknessNm - 650) < 1e-4 &&
        savedSlabThickness !== null &&
        uiBridge &&
        typeof uiBridge.setParams === 'function'
      ) {
        const restoreVal = savedSlabThickness;
        autoBumpedWedge = false;
        isApplyingGeometry = true;
        uiBridge.setParams({ thicknessNm: restoreVal });
        isApplyingGeometry = false;
        return;
      }
      autoBumpedWedge = false;
    } else if (filmGeometry === 'wedge' && autoBumpedWedge && Math.abs(thicknessNm - 650) > 1e-4) {
      // User manually dragged thickness in Soap Wedge mode — respect their value!
      autoBumpedWedge = false;
    } else if (filmGeometry === 'slab') {
      savedSlabThickness = thicknessNm;
    }

    // ── Preset Sync Guard (Flat Slab mode) ───────────────────────────
    const incomingPreset = params.preset || 'custom';
    const rawN1 = Number(params.n1);
    const rawN2 = Number(params.n2);
    const rawN3 = Number(params.n3);

    if (lastPreset === null) {
      lastPreset = incomingPreset;
      lastPresetIndices = { n1: rawN1, n2: rawN2, n3: rawN3 };
    } else if (filmGeometry === 'slab') {
      if (!isApplyingPreset && incomingPreset !== lastPreset) {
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
    } else {
      lastPresetIndices = { n1: rawN1, n2: rawN2, n3: rawN3 };
    }

    // Toggle active 3D geometry group cleanly
    slabGroup.visible = filmGeometry === 'slab';
    wedgeGroup.visible = filmGeometry === 'wedge';
    newtonGroup.visible = filmGeometry === 'newton';

    // ── Read & Clamp Parameters ──────────────────────────────────────
    const sourceMode = params.sourceMode === 'mono' ? 'mono' : 'white';
    const theta1 = clamp(Number.isFinite(Number(params.theta1)) ? Number(params.theta1) : 24, 0, 75);
    const n1 = clamp(Number.isFinite(rawN1) ? rawN1 : 1.0, 1.0, 1.6);
    const n2 = clamp(Number.isFinite(rawN2) ? rawN2 : 1.33, 1.1, 2.42);
    const n3 = clamp(Number.isFinite(rawN3) ? rawN3 : 1.0, 1.0, 2.42);
    const wavelength = clamp(Number.isFinite(Number(params.wavelength)) ? Number(params.wavelength) : 550, 380, 700);
    const lambdaRef = sourceMode === 'mono' ? wavelength : 550;
    const theta1Rad = degToRad(theta1);
    const srcRGB = sourceMode === 'mono' ? wavelengthToRGB(wavelength) : { hex: 0xf1f5f9, hexString: '#f1f5f9' };
    const incHex = sourceMode === 'mono' ? srcRGB.hex : 0xf1f5f9;

    // ═════════════════════════════════════════════════════════════════
    // BRANCH B: VERTICAL GRAVITY-DRAINED SOAP WEDGE
    // ═════════════════════════════════════════════════════════════════
    if (filmGeometry === 'wedge') {
      const wn1 = 1.0;
      const wn2 = n2;
      const wn3 = 1.0;
      const prof = prepareAiryProfile(theta1Rad, wn1, wn2, wn3);
      const botRes = solveThinFilm(lambdaRef, thicknessNm, theta1Rad, wn1, wn2, wn3);
      const botWhite = sourceMode === 'white' ? computeWhiteLightColor(thicknessNm, theta1Rad, wn1, wn2, wn3) : null;
      const botMono = sourceMode === 'mono' ? computeMonoColor(botRes, wavelength) : null;
      const botDisplay = sourceMode === 'white' ? botWhite : botMono;

      // Paint exact Airy vertical soap film (t(y) = 0 top pitch-black → t_max = thicknessNm bottom)
      paintWedgeTexture(wedgeCtx, WEDGE_TEX_W, WEDGE_TEX_H, prof, thicknessNm, sourceMode, wavelength);
      wedgeTex.needsUpdate = true;

      // Update exaggerated tapered side wedge cross-section polygon
      const yTopW = WEDGE_CY + WEDGE_R;
      const yBotW = WEDGE_CY - WEDGE_R;
      const topHalfW = 0.014;
      const botHalfW = 0.03 + 0.30 * (thicknessNm / 1000);
      const pAttr = wedgeProfileGeom.attributes.position;
      pAttr.setXYZ(0, WEDGE_PROF_X - topHalfW, yTopW, 0);
      pAttr.setXYZ(1, WEDGE_PROF_X + topHalfW, yTopW, 0);
      pAttr.setXYZ(2, WEDGE_PROF_X - botHalfW, yBotW, 0);
      pAttr.setXYZ(3, WEDGE_PROF_X + botHalfW, yBotW, 0);
      pAttr.needsUpdate = true;

      const oAttr = wedgeProfileOutline.geometry.attributes.position;
      oAttr.setXYZ(0, WEDGE_PROF_X - topHalfW, yTopW, 0.02);
      oAttr.setXYZ(1, WEDGE_PROF_X + topHalfW, yTopW, 0.02);
      oAttr.setXYZ(2, WEDGE_PROF_X + botHalfW, yBotW, 0.02);
      oAttr.setXYZ(3, WEDGE_PROF_X - botHalfW, yBotW, 0.02);
      oAttr.setXYZ(4, WEDGE_PROF_X - topHalfW, yTopW, 0.02);
      oAttr.needsUpdate = true;

      // Compute exact 1st bright fringe thickness & fringe step Δt
      const cos2 = Math.max(0.05, botRes.cos2);
      const firstBrightNm = lambdaRef / (4 * wn2 * cos2);
      const fringeStepNm = lambdaRef / (2 * wn2 * cos2);
      const brightCount =
        thicknessNm >= firstBrightNm ? Math.floor((thicknessNm - firstBrightNm) / fringeStepNm) + 1 : 0;

      // Paint vertical thickness ruler + live marker
      const firstBrightFrac = paintWedgeRulerTexture(
        wedgeRulerCtx,
        WEDGE_RULER_W,
        WEDGE_RULER_H,
        thicknessNm,
        firstBrightNm,
        botDisplay.css,
        sourceMode,
        lambdaRef
      );
      wedgeRulerTex.needsUpdate = true;

      // Update horizontal dashed guide connecting 1st bright band on the circular film to the ruler
      const rulerPlaneH = WEDGE_R * 2 + 0.55;
      const rulerPlaneW = rulerPlaneH * (WEDGE_RULER_W / WEDGE_RULER_H);
      const rulerLeftX = WEDGE_RULER_X - rulerPlaneW * 0.5;
      const rulerSpineWorldX = rulerLeftX + (34 / WEDGE_RULER_W) * rulerPlaneW;

      if (firstBrightFrac !== null) {
        const yBright = yTopW - firstBrightFrac * (WEDGE_R * 2);
        const dyCirc = yBright - WEDGE_CY;
        const chordHalf = Math.sqrt(Math.max(0, WEDGE_R * WEDGE_R - dyCirc * dyCirc));
        wedgeGuideBright.visible = true;
        wedgeGuideBright.setEndpoints(
          new THREE.Vector3(WEDGE_CX + chordHalf * 0.72, yBright, 0.05),
          new THREE.Vector3(rulerSpineWorldX - 0.14, yBright, 0.05),
          0xfbbf24,
          0.74
        );
      } else {
        wedgeGuideBright.visible = false;
      }

      // Position live glowing 3D marker bead along the 0..1000 nm range gauge on the ruler's right edge
      const gaugeWorldX = rulerLeftX + (296 / WEDGE_RULER_W) * rulerPlaneW;
      const markerY = yTopW - clamp(thicknessNm / 1000, 0, 1) * (WEDGE_R * 2);
      wedgeLiveMarkerDot.position.set(gaugeWorldX, markerY, 0.08);
      wedgeLiveMarkerMat.color.setHex(sourceMode === 'mono' ? srcRGB.hex : 0x38bdf8);

      // Update left grazing collimator & angle θ₁ indicator (cleanly outside the wire loop)
      const pw = new THREE.Vector3(WEDGE_CX - WEDGE_R - 0.22, WEDGE_CY, 0);
      const sin1W = Math.sin(theta1Rad);
      const cos1W = Math.cos(theta1Rad);
      const dirInW = new THREE.Vector3(cos1W, -sin1W, 0).normalize();
      const dirOutW = new THREE.Vector3(-cos1W, -sin1W, 0).normalize();
      const incStartW = pw.clone().addScaledVector(dirInW, -1.62);
      const reflEndW = pw.clone().addScaledVector(dirOutW, 1.48);

      wedgeIncEmitter.position.copy(incStartW);
      wedgeIncEmitter.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirInW);
      wedgeIncRay.setEndpoints(incStartW, pw, 0.88, incHex);
      const wedgeReflHex =
        sourceMode === 'white'
          ? new THREE.Color(botDisplay.r, botDisplay.g, botDisplay.b).lerp(new THREE.Color(0xe2e8f0), 0.35).getHex()
          : srcRGB.hex;
      wedgeReflRay.setEndpoints(pw, reflEndW, 0.78, wedgeReflHex);
      wedgeNormalLine.setEndpoints(
        new THREE.Vector3(pw.x - 1.35, pw.y, 0.02),
        new THREE.Vector3(pw.x + 0.06, pw.y, 0.02)
      );

      // Dynamic labels in wedgeGroup
      labelWedgeTop = replaceSprite(
        wedgeGroup,
        labelWedgeTop,
        't → 0 nm · Pitch-Black Top Band (Δφ = π)',
        new THREE.Vector3(WEDGE_CX, yTopW + 0.66, 0.12),
        {
          fontSize: 24,
          color: '#f8fafc',
          bg: 'rgba(8, 13, 24, 0.86)',
          borderColor: 'rgba(251, 191, 36, 0.65)',
          scale: 0.0086,
        }
      );
      labelWedgeTitle = replaceSprite(
        wedgeGroup,
        labelWedgeTitle,
        `Gravity-Drained Soap Wedge · Air / n₂=${wn2.toFixed(2)} / Air`,
        new THREE.Vector3(WEDGE_CX, yBotW - 1.85, 0.12),
        {
          fontSize: 23,
          color: '#bae6fd',
          bg: 'rgba(8, 13, 24, 0.78)',
          borderColor: 'rgba(56, 189, 248, 0.42)',
          scale: 0.0084,
        }
      );
      labelWedgeProfile = replaceSprite(
        wedgeGroup,
        labelWedgeProfile,
        'Wedge Profile',
        new THREE.Vector3(WEDGE_PROF_X, yTopW + 0.38, 0.1),
        {
          fontSize: 21,
          color: '#94a3b8',
          bg: 'rgba(6, 11, 22, 0.72)',
          borderColor: 'rgba(148, 163, 184, 0.28)',
          scale: 0.0078,
          mono: false,
        }
      );
      labelWedgeGravity = replaceSprite(
        wedgeGroup,
        labelWedgeGravity,
        'g',
        new THREE.Vector3(WEDGE_PROF_X - 0.56, WEDGE_CY + 0.68, 0.1),
        {
          fontSize: 24,
          color: '#cbd5e1',
          bg: 'rgba(6, 11, 22, 0.65)',
          borderColor: null,
          scale: 0.0084,
        }
      );
      labelWedgeTheta = replaceSprite(
        wedgeGroup,
        labelWedgeTheta,
        `θ₁ = ${theta1.toFixed(0)}°`,
        new THREE.Vector3(pw.x - 0.88, pw.y + 0.34, 0.12),
        {
          fontSize: 22,
          color: '#fde68a',
          bg: 'rgba(8, 13, 24, 0.72)',
          borderColor: 'rgba(251, 191, 36, 0.4)',
          scale: 0.0082,
        }
      );

      simState = {
        ...simState,
        filmGeometry: 'wedge',
        sourceMode,
        wavelength,
        lambdaRef,
        wedgeMarkerY: markerY,
      };

      // HUD for Soap Wedge
      if (uiBridge && typeof uiBridge.setHUD === 'function') {
        const formulaLatex = '2n_2 t(y)\\cos\\theta_2 = \\left(m + \\tfrac{1}{2}\\right)\\lambda \\;(\\text{bright})';
        const formulaText = '2n₂ t(y) cosθ₂ = (m + 1/2)λ (bright)';
        const badge =
          thicknessNm < 30
            ? { text: 'Black Soap Film (t → 0)', tone: 'alert' }
            : sourceMode === 'white'
              ? { text: 'Gravity Soap Wedge', tone: 'info' }
              : { text: 'Monochromatic Soap Fringes', tone: 'good' };

        const metrics = [
          { label: 'Top t(0)', value: '0 nm (Dark)', tone: 'alert' },
          { label: 'Bottom t_max', value: `${thicknessNm.toFixed(0)} nm` },
          { label: 'Net Shift', value: 'π (1 flip)' },
          { label: '1st Bright', value: `${firstBrightNm.toFixed(1)} nm` },
          { label: 'Fringe Δt', value: `${fringeStepNm.toFixed(1)} nm` },
          { label: 'Bright Bands', value: `${brightCount}` },
        ];

        const note = `Gravity drains the vertical soap film linearly from t = 0 nm at the top to t_max = ${thicknessNm.toFixed(0)} nm at the bottom. Air → soap introduces a π phase shift while soap → air gives 0, so the ultra-thin top band interferes destructively (pitch black) above descending bands spaced by Δt = λ/(2n₂cosθ₂) = ${fringeStepNm.toFixed(0)} nm.`;
        uiBridge.setHUD({ formulaLatex, formulaText, metrics, badge, note });
      }

      // Preview Canvas for Soap Wedge (exact Airy wedge ramp for 1.0 / n2 / 1.0)
      if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
        uiBridge.setImagePreview({
          title: sourceMode === 'white' ? 'Soap Wedge Spectrum Ramp' : 'Soap Wedge Fringe Ramp',
          badge: `t_max = ${thicknessNm.toFixed(0)} nm`,
          badgeTone: sourceMode === 'white' ? 'virtual' : 'real',
          caption:
            sourceMode === 'white'
              ? 'Exact Airy reflectance from t = 0 (black top) to 1000 nm in white light.'
              : `Exact Airy soap fringes at λ = ${wavelength} nm, θ₁ = ${theta1}°.`,
          draw: (ctx, w, h) =>
            drawSpectrumPreview(
              ctx,
              w,
              h,
              { theta1, n1: wn1, n2: wn2, n3: wn3, thicknessNm, sourceMode, wavelength },
              botRes,
              botDisplay
            ),
        });
      }

      // Lab Graphs (Mode 0: R vs λ at bottom t_max, Mode 1: R vs t matching vertical film profile!)
      if (uiBridge && typeof uiBridge.setGraph === 'function') {
        const specPts = [];
        let maxRPct = 0;
        for (let lam = 380; lam <= 700; lam += 2) {
          const rL = solveThinFilm(lam, thicknessNm, theta1Rad, wn1, wn2, wn3);
          const yPct = rL.R * 100;
          if (yPct > maxRPct) maxRPct = yPct;
          specPts.push({ x: lam, y: yPct });
        }
        const yMaxSpec = niceYMax(Math.max(maxRPct, 4) * 1.15);

        const modeSpec = {
          tabLabel: 'R vs λ',
          title: 'Bottom Spectral Reflectance R(λ)',
          subtitle: `t_max = ${thicknessNm.toFixed(0)} nm · θ₁ = ${theta1}° · Air / ${wn2.toFixed(2)} / Air`,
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
          guides: sourceMode === 'white' ? [{ x: 550, color: 'rgba(52, 211, 153, 0.45)', dash: [3, 3], label: '550 nm' }] : [],
          series: [
            {
              points: specPts,
              color: sourceMode === 'white' ? '#38bdf8' : srcRGB.hexString,
              width: 2.2,
              fill: 'rgba(56, 189, 248, 0.14)',
            },
          ],
          currentPoint:
            sourceMode === 'mono' ? { x: wavelength, y: botRes.R * 100, color: srcRGB.hexString } : null,
          badgeText:
            sourceMode === 'white'
              ? `Avg R = ${(botWhite.avgR * 100).toFixed(1)}%`
              : `R(${wavelength}) = ${(botRes.R * 100).toFixed(1)}%`,
        };

        const thickPts = [];
        let maxTPct = 0;
        for (let t = 0; t <= 1000; t += 5) {
          const rT = solveThinFilm(lambdaRef, t, theta1Rad, wn1, wn2, wn3);
          const yPct = rT.R * 100;
          if (yPct > maxTPct) maxTPct = yPct;
          thickPts.push({ x: t, y: yPct });
        }
        const yMaxThick = niceYMax(Math.max(maxTPct, 4) * 1.15);
        const refHex = wavelengthToRGB(lambdaRef).hexString;
        const guidesThick = [];
        if (firstBrightNm <= 1000) {
          guidesThick.push({
            x: firstBrightNm,
            color: 'rgba(251, 191, 36, 0.78)',
            dash: [4, 3],
            label: `1st Bright (${firstBrightNm.toFixed(0)})`,
          });
        }
        const modeThick = {
          tabLabel: 'R vs t',
          title: 'Vertical Film Profile R(t)',
          subtitle: `t(y): 0 → ${thicknessNm.toFixed(0)} nm · λ = ${lambdaRef} nm`,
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
              fill: 'rgba(56, 189, 248, 0.11)',
            },
          ],
          currentPoint: {
            x: thicknessNm,
            y: botRes.R * 100,
            color: refHex,
          },
          badgeText: `t_max=${thicknessNm.toFixed(0)} nm → ${(botRes.R * 100).toFixed(1)}%`,
        };

        uiBridge.setGraph({ modes: [modeSpec, modeThick] });
      }

      this.tick(lastElapsed);
      return;
    }

    // ═════════════════════════════════════════════════════════════════
    // BRANCH C: NEWTON'S RINGS (Plano-Convex Lens on Flat Glass Plate)
    // ═════════════════════════════════════════════════════════════════
    if (filmGeometry === 'newton') {
      const tEdgeNm = thicknessNm * NEWTON_EDGE_SCALE;
      const aMeters = NEWTON_APERTURE_MM * 1e-3;
      const RLensM = tEdgeNm > 0.5 ? (aMeters * aMeters) / (2 * (tEdgeNm * 1e-9)) : Infinity;

      // Exact Airy profile: glass lens (1.52) -> air gap (1.00) -> flat glass plate (1.52) at normal incidence
      // Top reflection (1.52 -> 1.00): Δφ₁ = 0; Bottom reflection (1.00 -> 1.52): Δφ₂ = π => EXACT DARK CENTER SPOT!
      const newtonProf = prepareAiryProfile(0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS);

      // Paint concentric Newton's Rings onto both 3D contact interface & top-down microscope view
      paintNewtonTexture(newtonCtx, NEWTON_TEX_SIZE, newtonProf, tEdgeNm, sourceMode, wavelength);
      newtonTex.needsUpdate = true;

      paintNewtonReticleTexture(newtonReticleCtx, NEWTON_TEX_SIZE, lambdaRef, RLensM, tEdgeNm);
      newtonReticleTex.needsUpdate = true;

      // Update 3D Plano-Convex Lens curvature (LatheGeometry vertices) cleanly in-place
      const visSag = 0.12 + 0.52 * (thicknessNm / 1000);
      const topY = NEWTON_LENS_BASE_Y + visSag + NEWTON_LENS_EDGE_H;
      const lPos = newtonLensGeom.attributes.position;
      const metaRole = newtonLensGeom.userData.metaRole;
      const metaU = newtonLensGeom.userData.metaU;
      for (let i = 0; i < lPos.count; i += 1) {
        const u = metaU[i];
        const y = metaRole[i] === 1 ? topY : NEWTON_LENS_BASE_Y + visSag * u * u;
        lPos.setY(i, y);
      }
      lPos.needsUpdate = true;
      newtonLensGeom.computeVertexNormals();

      newtonLensTopRim.position.y = topY;
      newtonLensBotRim.position.y = NEWTON_LENS_BASE_Y + visSag;

      // Update front curved meridian arc along z = 0 showing t(r) = r²/(2R)
      const mPos = newtonMeridianLine.geometry.attributes.position;
      const mCount = mPos.count;
      for (let i = 0; i < mCount; i += 1) {
        const s = (i / (mCount - 1)) * 2 - 1;
        const x = s * NEWTON_LENS_R;
        const y = NEWTON_LENS_BASE_Y + visSag * s * s;
        mPos.setXYZ(i, x, y, 0.02);
      }
      mPos.needsUpdate = true;

      // Left-rim air-gap caliper bracket between flat plate (y = 0.008) and curved lens edge (y = baseY + visSag)
      const calX = -NEWTON_LENS_R - 0.14;
      const calTop = NEWTON_LENS_BASE_Y + visSag;
      const cPos = newtonGapCaliper.geometry.attributes.position;
      cPos.setXYZ(0, calX + 0.08, 0.008, 0.02);
      cPos.setXYZ(1, calX, 0.008, 0.02);
      cPos.setXYZ(2, calX, calTop, 0.02);
      cPos.setXYZ(3, calX + 0.08, calTop, 0.02);
      cPos.setXYZ(4, calX, calTop, 0.02);
      cPos.setXYZ(5, calX, 0.008, 0.02);
      cPos.needsUpdate = true;

      // Update 45° beam-splitter illumination & upward reflected view beams
      const beamHex = sourceMode === 'mono' ? srcRGB.hex : 0xf1f5f9;
      const upHex = sourceMode === 'mono' ? srcRGB.hex : 0xbae6fd;
      newtonIncRay.setEndpoints(new THREE.Vector3(-2.72, 2.15, 0), new THREE.Vector3(0, 2.15, 0), 0.92, beamHex);
      newtonDownRay.setEndpoints(new THREE.Vector3(0, 2.15, 0), new THREE.Vector3(0, 0.02, 0), 0.72, beamHex);
      newtonUpRay.setEndpoints(new THREE.Vector3(0.055, 0.02, 0), new THREE.Vector3(0.055, 3.45, 0), 0.78, upHex);
      newtonPulseMat.color.setHex(beamHex);
      newtonScopeRimGlowMat.color.setHex(sourceMode === 'mono' ? srcRGB.hex : 0x38bdf8);

      // Analytical dark ring radii r_m = √(m λ R_lens)
      const r1Mm = Number.isFinite(RLensM) ? Math.sqrt(1 * (lambdaRef * 1e-9) * RLensM) * 1e3 : Infinity;
      const r2Mm = Number.isFinite(RLensM) ? Math.sqrt(2 * (lambdaRef * 1e-9) * RLensM) * 1e3 : Infinity;
      const darkRingCount = tEdgeNm > 0 ? Math.floor((2 * tEdgeNm) / lambdaRef) : 0;

      // Dynamic labels in newtonGroup
      labelNewtonStage = replaceSprite(
        newtonGroup,
        labelNewtonStage,
        `Plano-Convex Lens (n=1.52) on Flat Glass · Air Gap t(r)=r²/(2R)`,
        new THREE.Vector3(NEWTON_STAGE_X + 0.15, -0.35, 0.15),
        {
          fontSize: 22,
          color: '#bae6fd',
          bg: 'rgba(8, 13, 24, 0.82)',
          borderColor: 'rgba(56, 189, 248, 0.4)',
          scale: 0.0082,
        }
      );
      labelNewtonSplitter = replaceSprite(
        newtonStageGroup,
        labelNewtonSplitter,
        '45° Beam Splitter',
        new THREE.Vector3(1.18, 2.55, 0.1),
        {
          fontSize: 21,
          color: '#cbd5e1',
          bg: 'rgba(8, 13, 24, 0.78)',
          borderColor: 'rgba(148, 163, 184, 0.32)',
          scale: 0.0076,
          mono: false,
        }
      );
      labelNewtonGap = replaceSprite(
        newtonStageGroup,
        labelNewtonGap,
        `t_edge = ${tEdgeNm.toFixed(0)} nm`,
        new THREE.Vector3(-NEWTON_LENS_R - 0.92, (calTop + 0.01) * 0.5, 0.12),
        {
          fontSize: 21,
          color: '#fde68a',
          bg: 'rgba(120, 53, 15, 0.82)',
          borderColor: 'rgba(251, 191, 36, 0.65)',
          scale: 0.0078,
        }
      );
      labelNewtonScopeTop = replaceSprite(
        newtonGroup,
        labelNewtonScopeTop,
        'Microscope View · Dark Center (m = 0, Δφ = π)',
        new THREE.Vector3(NEWTON_SCOPE_X, NEWTON_SCOPE_Y + NEWTON_MIC_R + 0.48, 0.12),
        {
          fontSize: 22,
          color: '#f8fafc',
          bg: 'rgba(8, 13, 24, 0.84)',
          borderColor: 'rgba(56, 189, 248, 0.45)',
          scale: 0.0082,
        }
      );
      labelNewtonScopeBot = replaceSprite(
        newtonGroup,
        labelNewtonScopeBot,
        Number.isFinite(RLensM)
          ? `R_lens = ${RLensM.toFixed(2)} m · r₁ = ${r1Mm.toFixed(2)} mm · r₂ = ${r2Mm.toFixed(2)} mm`
          : 'R_lens = ∞ (Flat Contact · Destructive Everywhere)',
        new THREE.Vector3(NEWTON_SCOPE_X, NEWTON_SCOPE_Y - NEWTON_MIC_R - 0.52, 0.12),
        {
          fontSize: 21,
          color: '#fde68a',
          bg: 'rgba(8, 13, 24, 0.82)',
          borderColor: 'rgba(251, 191, 36, 0.45)',
          scale: 0.008,
        }
      );

      simState = {
        ...simState,
        filmGeometry: 'newton',
        sourceMode,
        wavelength,
        lambdaRef,
        newtonBeamHex: beamHex,
      };

      // HUD for Newton's Rings (dynamic r_m = √(m λ R_lens) formula!)
      if (uiBridge && typeof uiBridge.setHUD === 'function') {
        const formulaLatex = 'r_m = \\sqrt{m\\lambda R_{\\text{lens}}} \\;(\\text{dark rings})';
        const formulaText = 'rₘ = √(mλR_lens) (dark rings)';
        const badge =
          thicknessNm < 5
            ? { text: 'Flat Contact (Dark)', tone: 'alert' }
            : sourceMode === 'white'
              ? { text: "Iridescent Newton's Rings", tone: 'info' }
              : { text: 'Dark Center · Concentric Rings', tone: 'good' };

        const metrics = [
          { label: 'Center (r=0)', value: 'Dark (Δφ = π)', tone: 'alert' },
          { label: 'Lens R', value: Number.isFinite(RLensM) ? `${RLensM.toFixed(2)} m` : '∞ (Flat)' },
          { label: 'Edge Gap', value: `${tEdgeNm.toFixed(0)} nm` },
          {
            label: 'r₁ (m=1)',
            value: r1Mm <= NEWTON_APERTURE_MM ? `${r1Mm.toFixed(2)} mm` : Number.isFinite(r1Mm) ? `${r1Mm.toFixed(2)} mm` : '—',
          },
          {
            label: 'r₂ (m=2)',
            value: Number.isFinite(r2Mm) ? `${r2Mm.toFixed(2)} mm` : '—',
          },
          { label: 'Dark Rings', value: `${darkRingCount}` },
        ];

        const note = `A plano-convex glass lens (n = 1.52) resting on a flat glass plate traps a radial air gap t(r) = r²/(2R_lens). Lens → air reflects with Δφ₁ = 0 while air → plate flips by Δφ₂ = π, creating a pitch-black center spot at r = 0 and concentric dark rings at rₘ = √(mλR_lens) whose spacing narrows outward.`;
        uiBridge.setHUD({ formulaLatex, formulaText, metrics, badge, note });
      }

      // Live Preview Canvas for Newton's Rings
      if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
        uiBridge.setImagePreview({
          title: sourceMode === 'white' ? "Newton's Rings White-Light Slice" : "Newton's Rings Radial Fringes",
          badge: Number.isFinite(RLensM) ? `R = ${RLensM.toFixed(2)} m` : 'Flat Contact',
          badgeTone: sourceMode === 'white' ? 'virtual' : 'real',
          caption: `Air gap t(r) = r²/(2R_lens) · rₘ = √(mλR_lens) · Dark center spot at r = 0.`,
          draw: (ctx, w, h) =>
            drawNewtonPreview(ctx, w, h, newtonProf, tEdgeNm, RLensM, sourceMode, wavelength, lambdaRef),
        });
      }

      // Lab Graphs: Preserves R vs λ & R vs t, PLUS adds R vs r (radial Newton's Rings profile!)
      if (uiBridge && typeof uiBridge.setGraph === 'function') {
        const tMidNm = tEdgeNm * 0.25; // midpoint r = a/2 air gap
        const midRes = solveThinFilm(lambdaRef, tMidNm, 0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS);
        const refHex = wavelengthToRGB(lambdaRef).hexString;

        // Mode 0: R vs λ at mid-aperture air gap t(a/2)
        const specPts = [];
        let maxRPct = 4;
        for (let lam = 380; lam <= 700; lam += 2) {
          const rL = solveThinFilm(lam, tMidNm, 0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS);
          const yPct = rL.R * 100;
          if (yPct > maxRPct) maxRPct = yPct;
          specPts.push({ x: lam, y: yPct });
        }
        const modeSpec = {
          tabLabel: 'R vs λ',
          title: 'Spectral Reflectance R(λ)',
          subtitle: `Air gap at r = 1.5 mm (t = ${tMidNm.toFixed(0)} nm) · Glass/Air/Glass`,
          xLabel: 'Wavelength λ (nm)',
          yLabel: 'Reflectance R (%)',
          xMin: 380,
          xMax: 700,
          yMin: 0,
          yMax: niceYMax(maxRPct * 1.15),
          xTicks: 4,
          yTicks: 4,
          formatX: (v) => `${v.toFixed(0)}`,
          formatY: (v) => `${v.toFixed(v < 10 ? 1 : 0)}%`,
          guides: sourceMode === 'white' ? [{ x: 550, color: 'rgba(52, 211, 153, 0.45)', dash: [3, 3], label: '550 nm' }] : [],
          series: [
            {
              points: specPts,
              color: sourceMode === 'white' ? '#38bdf8' : srcRGB.hexString,
              width: 2.2,
              fill: 'rgba(56, 189, 248, 0.14)',
            },
          ],
          currentPoint:
            sourceMode === 'mono' ? { x: wavelength, y: midRes.R * 100, color: srcRGB.hexString } : null,
          badgeText: `t(a/2) = ${tMidNm.toFixed(0)} nm`,
        };

        // Mode 1: R vs t (air-gap thickness)
        const thickPts = [];
        let maxTPct = 4;
        const tPlotMax = Math.max(1000, Math.min(2000, Math.ceil(tEdgeNm / 250) * 250 || 1000));
        for (let t = 0; t <= tPlotMax; t += Math.max(5, Math.round(tPlotMax / 200))) {
          const rT = solveThinFilm(lambdaRef, t, 0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS);
          const yPct = rT.R * 100;
          if (yPct > maxTPct) maxTPct = yPct;
          thickPts.push({ x: t, y: yPct });
        }
        const halfLam = lambdaRef * 0.5;
        const modeThick = {
          tabLabel: 'R vs t',
          title: 'Reflectance vs Air Gap R(t)',
          subtitle: `λ = ${lambdaRef} nm · Dark minima at t = mλ/2`,
          xLabel: 'Air-Gap Thickness t (nm)',
          yLabel: 'Reflectance R (%)',
          xMin: 0,
          xMax: tPlotMax,
          yMin: 0,
          yMax: niceYMax(maxTPct * 1.15),
          xTicks: 4,
          yTicks: 4,
          formatX: (v) => `${v.toFixed(0)}`,
          formatY: (v) => `${v.toFixed(v < 10 ? 1 : 0)}%`,
          guides:
            halfLam <= tPlotMax
              ? [{ x: halfLam, color: 'rgba(251, 191, 36, 0.72)', dash: [4, 3], label: `m=1 (λ/2=${halfLam.toFixed(0)})` }]
              : [],
          series: [
            {
              points: thickPts,
              color: refHex,
              width: 2.2,
              fill: 'rgba(56, 189, 248, 0.11)',
            },
          ],
          currentPoint: tEdgeNm <= tPlotMax ? { x: tEdgeNm, y: solveThinFilm(lambdaRef, tEdgeNm, 0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS).R * 100, color: refHex } : null,
          badgeText: `t_edge = ${tEdgeNm.toFixed(0)} nm`,
        };

        // Mode 2: R vs r (Radial Newton's Rings intensity profile showing r_m = √(mλR) compression!)
        const radPts = [];
        let maxRadPct = 4;
        const N_RAD_PLOT = 240;
        for (let i = 0; i <= N_RAD_PLOT; i += 1) {
          const rMm = (i / N_RAD_PLOT) * NEWTON_APERTURE_MM;
          const u = rMm / NEWTON_APERTURE_MM;
          const tR = tEdgeNm * u * u;
          const rRes = solveThinFilm(lambdaRef, tR, 0, NEWTON_N_GLASS, NEWTON_N_AIR, NEWTON_N_GLASS);
          const yPct = rRes.R * 100;
          if (yPct > maxRadPct) maxRadPct = yPct;
          radPts.push({ x: rMm, y: yPct });
        }
        const radGuides = [];
        if (r1Mm <= NEWTON_APERTURE_MM) {
          radGuides.push({ x: r1Mm, color: 'rgba(251, 191, 36, 0.78)', dash: [4, 3], label: `r₁=${r1Mm.toFixed(2)}` });
        }
        if (r2Mm <= NEWTON_APERTURE_MM) {
          radGuides.push({ x: r2Mm, color: 'rgba(56, 189, 248, 0.65)', dash: [3, 3], label: `r₂=${r2Mm.toFixed(2)}` });
        }
        const modeRadial = {
          tabLabel: 'R vs r',
          title: "Newton's Rings Radial Profile R(r)",
          subtitle: `rₘ = √(mλR) · R_lens = ${Number.isFinite(RLensM) ? `${RLensM.toFixed(2)} m` : '∞'} · λ = ${lambdaRef} nm`,
          xLabel: 'Radius r (mm)',
          yLabel: 'Reflectance R (%)',
          xMin: 0,
          xMax: NEWTON_APERTURE_MM,
          yMin: 0,
          yMax: niceYMax(maxRadPct * 1.15),
          xTicks: 3,
          yTicks: 4,
          formatX: (v) => `${v.toFixed(1)}`,
          formatY: (v) => `${v.toFixed(v < 10 ? 1 : 0)}%`,
          guides: radGuides,
          series: [
            {
              points: radPts,
              color: refHex,
              width: 2.1,
              fill: 'rgba(56, 189, 248, 0.12)',
            },
          ],
          currentPoint: { x: 0, y: 0, color: '#f87171' },
          badgeText: `${darkRingCount} dark ring${darkRingCount === 1 ? '' : 's'}`,
        };

        uiBridge.setGraph({ modes: [modeSpec, modeThick, modeRadial] });
      }

      this.tick(lastElapsed);
      return;
    }

    // ═════════════════════════════════════════════════════════════════
    // BRANCH A: FLAT SLAB (100% Preserved Exact Thin-Film Mode)
    // ═════════════════════════════════════════════════════════════════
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
    labelN1 = replaceSprite(slabGroup, labelN1, `n₁ = ${n1.toFixed(2)}`, new THREE.Vector3(-4.9, Y_TOP + 1.55, 0), {
      fontSize: 28,
      color: '#e2e8f0',
      bg: 'rgba(15, 23, 42, 0.72)',
      borderColor: 'rgba(148, 163, 184, 0.35)',
      scale: 0.0096,
    });
    labelN2 = replaceSprite(
      slabGroup,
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
      slabGroup,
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
      slabGroup,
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
      labelShiftBot = clearSprite(slabGroup, labelShiftBot);
      labelRay2 = clearSprite(slabGroup, labelRay2);
      labelTheta2 = clearSprite(slabGroup, labelTheta2);
    } else {
      const botShiftTxt = refRes.tirBot ? 'TIR (|r|=1)' : refRes.botShiftPi ? 'Δφ₂ = π' : 'Δφ₂ = 0';
      labelShiftBot = replaceSprite(
        slabGroup,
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
      labelRay2 = replaceSprite(slabGroup, labelRay2, 'Ray 2', new THREE.Vector3(ray2EndTip.x + 0.55, ray2EndTip.y, 0.15), {
        fontSize: 23,
        color: '#e2e8f0',
        bg: 'rgba(15, 23, 42, 0.78)',
        borderColor: 'rgba(148, 163, 184, 0.35)',
        scale: 0.0084,
      });

      if (refRes.theta2Rad > 0.04) {
        labelTheta2 = replaceSprite(
          slabGroup,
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
      } else {
        labelTheta2 = clearSprite(slabGroup, labelTheta2);
      }
    }

    if (theta1 >= 4) {
      labelTheta1 = replaceSprite(
        slabGroup,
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
    } else {
      labelTheta1 = clearSprite(slabGroup, labelTheta1);
    }

    labelRay1 = replaceSprite(
      slabGroup,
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
      slabGroup,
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
      ...simState,
      filmGeometry: 'slab',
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

    // ── Soap Wedge subtle live glow & gravity droplet motion ─────────
    if (simState.filmGeometry === 'wedge') {
      if (wedgeWireGlowMat) {
        wedgeWireGlowMat.opacity = 0.19 + 0.07 * Math.sin(elapsed * 2.2);
      }
      if (wedgeDropletMesh) {
        const dropCycle = (elapsed * 0.35) % 1;
        const swell = 1 + 0.14 * Math.sin(elapsed * 2.8);
        wedgeDropletMesh.scale.set(0.84 * swell, 1.26 * (1 + 0.16 * dropCycle), 0.84 * swell);
        wedgeDropletMesh.position.y = WEDGE_CY - WEDGE_R + 0.11 - 0.06 * dropCycle;
      }
      if (wedgeLiveMarkerDot) {
        const pulse = 1 + 0.16 * Math.sin(elapsed * 4.0);
        wedgeLiveMarkerDot.scale.setScalar(pulse);
      }
      return;
    }

    // ── Newton's Rings subtle beam-splitter photon pulse ─────────────
    if (simState.filmGeometry === 'newton') {
      if (newtonPulseDot) {
        // Trace photon smoothly: collimator (-2.72, 2.15) -> splitter (0, 2.15) -> contact (0, 0.02) -> observer (0.055, 3.45)
        const cyc = (elapsed * 0.52) % 1;
        if (cyc < 0.33) {
          const u = cyc / 0.33;
          newtonPulseDot.position.set(-2.72 * (1 - u), 2.15, 0);
        } else if (cyc < 0.62) {
          const u = (cyc - 0.33) / 0.29;
          newtonPulseDot.position.set(0, 2.15 * (1 - u) + 0.02 * u, 0);
        } else {
          const u = (cyc - 0.62) / 0.38;
          newtonPulseDot.position.set(0.055, 0.02 + 3.43 * u, 0);
        }
      }
      if (newtonCenterDot) {
        const s = 1 + 0.12 * Math.sin(elapsed * 3.0);
        newtonCenterDot.scale.setScalar(s);
      }
      if (newtonScopeRimGlowMat) {
        newtonScopeRimGlowMat.opacity = 0.44 + 0.14 * Math.sin(elapsed * 2.0);
      }
      return;
    }

    // ── Flat Slab live wave superposition animation (100% preserved) ─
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
    slabGroup = null;
    wedgeGroup = null;
    newtonGroup = null;
    uiBridge = null;
    lastPreset = null;
    lastPresetIndices = null;
    isApplyingPreset = false;
    lastGeometry = null;
    isApplyingGeometry = false;
    savedSlabThickness = null;
    autoBumpedWedge = false;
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

    wedgeCanvas = null;
    wedgeCtx = null;
    wedgeTex = null;
    wedgeRulerCanvas = null;
    wedgeRulerCtx = null;
    wedgeRulerTex = null;
    wedgeWireGlowMat = null;
    wedgeDropletMesh = null;
    wedgeProfileGeom = null;
    wedgeProfileOutline = null;
    wedgeGuideBright = null;
    wedgeLiveMarkerDot = null;
    wedgeLiveMarkerMat = null;
    wedgeIncEmitter = null;
    wedgeIncRay = null;
    wedgeReflRay = null;
    wedgeNormalLine = null;
    wedgeBlackGuide = null;
    labelWedgeTop = null;
    labelWedgeTitle = null;
    labelWedgeProfile = null;
    labelWedgeTheta = null;
    labelWedgeGravity = null;

    newtonStageGroup = null;
    newtonScopeGroup = null;
    newtonCanvas = null;
    newtonCtx = null;
    newtonTex = null;
    newtonReticleCanvas = null;
    newtonReticleCtx = null;
    newtonReticleTex = null;
    newtonLensGeom = null;
    newtonLensTopRim = null;
    newtonLensBotRim = null;
    newtonMeridianLine = null;
    newtonGapCaliper = null;
    newtonCenterDot = null;
    newtonIncRay = null;
    newtonDownRay = null;
    newtonUpRay = null;
    newtonPulseDot = null;
    newtonPulseMat = null;
    newtonScopeRimGlowMat = null;
    labelNewtonStage = null;
    labelNewtonScopeTop = null;
    labelNewtonScopeBot = null;
    labelNewtonGap = null;
    labelNewtonSplitter = null;
  },
};
