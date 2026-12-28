import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  airyIntensity,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  wavelengthToRGB,
} from '../utils/opticsMath.js';

// ─── Layout & Scale Constants ────────────────────────────────────────
const SOURCE_X = -7.8;
const APERTURE_X = -2.2;
const SCREEN_X = 4.8;
const L1 = APERTURE_X - SOURCE_X; // 5.6 world units
const L2 = SCREEN_X - APERTURE_X; // 7.0 world units

const SCREEN_WIDTH = 6.4;
const SCREEN_HEIGHT = 4.4;
const SCREEN_HALF_W = SCREEN_WIDTH / 2;

const ALPHA_MAX_MRAD = 1.20; // ±1.20 mrad fixed angular span on 3D screen & graphs
const ALPHA_MAX_RAD = ALPHA_MAX_MRAD * 1e-3;

const SCREEN_CANVAS_W = 512;
const SCREEN_CANVAS_H = 512;
const SCREEN_BAND_H = 444; // bottom 68 px reserved for angular mrad scale strip

const GRAPH_OFFSET_X = 0.36;
const GRAPH_DEPTH_X = 2.55;
const GRAPH_I_MAX = 2.05; // Y-scale covers up to 2.0 I0 when two incoherent disks merge
const GRAPH_SAMPLES = 361;

const IRIS_OUTER_R = 1.06;
const IRIS_SEGMENTS = 64;
const IRIS_BLADE_COUNT = 12;

const AIRY_LUT_SIZE = 1024;

const SCENE_PRESETS = Object.freeze({
  headlights: {
    angularSep: 0.36,
    apertureMm: 2.0,
    wavelength: 550,
  },
  stars: {
    angularSep: 0.28,
    apertureMm: 3.6,
    wavelength: 470,
  },
});

const ICON_SVG = `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="6.6" cy="9" r="3.4" opacity="0.8"/>
  <circle cx="11.4" cy="9" r="3.4" opacity="0.8"/>
  <circle cx="6.6" cy="9" r="1.1" fill="currentColor"/>
  <circle cx="11.4" cy="9" r="1.1" fill="currentColor"/>
  <path d="M1.8 14.8c2.2 0 3.2-4.2 4.8-4.2 1.1 0 1.6 1.5 2.4 1.5s1.3-1.5 2.4-1.5c1.6 0 2.6 4.2 4.8 4.2" opacity="0.65"/>
</svg>`;

// ─── Module State ────────────────────────────────────────────────────
let root = null;
let uiRef = null;

// Preset synchronization guards
let lastScenePreset = null;
let lastPresetVals = null;
let isApplyingPreset = false;
let currentPresetVisual = 'headlights';

// Hardware & 3D scene references
let sourceRig = null;
let source1Group = null;
let source2Group = null;
let source1Core = null;
let source2Core = null;
let source1Aura = null;
let source2Aura = null;
let source1GlowSprite = null;
let source2GlowSprite = null;
let source1StarSpike = null;
let source2StarSpike = null;
let source1HeadlightGroup = null;
let source2HeadlightGroup = null;
let source1LabGroup = null;
let source2LabGroup = null;
let carGrilleGroup = null;
let carGrilleBar = null;
let starBackdropGroup = null;
let sourceCrossbar = null;

let apertureObj = null;
let irisDiaphragmMesh = null;
let irisSeamLines = null;
let irisRimFront = null;
let irisRimBack = null;
let irisLeverPivot = null;
let bezelCanvas = null;
let bezelCtx = null;
let bezelTex = null;

let screenObj = null;
let screenCanvas = null;
let screenCtx = null;
let screenTex = null;

// Beams, diffraction cones & angle arc
let chiefRay1 = null;
let chiefRay2 = null;
let cone1In = null;
let cone2In = null;
let cone1Out = null;
let cone2Out = null;
let opticalAxisDash = null;
let angleArcLine = null;
let angleArcLabel = null;

// Synchronized XZ-plane 1D cross-section graph behind screen
let graphGroup = null;
let graphAiry1Line = null;
let graphAiry2Line = null;
let graphSumLine = null;
let graphSumRibbon = null;
let graphSumFill = null;
let graphDipMarker = null;
let graphDipDropLine = null;

// Labels & shared textures
let labelSources = null;
let labelAperture = null;
let labelScreen = null;
let labelGraph = null;
let glowTex = null;
let starSpikeTex = null;
let starfieldTex = null;
let graphBgTex = null;

// Reusable radial Airy LUT buffer
const airyLut = new Float32Array(AIRY_LUT_SIZE);

// Reusable vectors
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

// ─── Physics Helpers ─────────────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Lift wavelength RGB slightly so deep violet (380 nm) and deep red (700 nm)
 * remain vividly readable as solid curves against dark laboratory backdrops.
 */
function brightWaveColor(rgb) {
  const r = Math.min(255, Math.round(rgb.r255 * 0.55 + 115));
  const g = Math.min(255, Math.round(rgb.g255 * 0.55 + 115));
  const b = Math.min(255, Math.round(rgb.b255 * 0.55 + 115));
  return {
    r255: r,
    g255: g,
    b255: b,
    hex: (r << 16) | (g << 8) | b,
    css: `rgb(${r}, ${g}, ${b})`,
  };
}

/**
 * Exact Rayleigh Criterion & incoherent two-source Airy sum solver.
 */
function solveRayleigh(angularSepMrad, apertureMm, wavelengthNm) {
  const thetaMrad = clamp(Number(angularSepMrad) || 0.36, 0.05, 1.20);
  const dMm = clamp(Number(apertureMm) || 2.0, 0.5, 5.0);
  const lambdaNm = clamp(Number(wavelengthNm) || 550, 380, 700);

  const thetaRad = thetaMrad * 1e-3;
  const halfThetaRad = thetaRad * 0.5;
  const dM = dMm * 1e-3;
  const lambdaM = lambdaNm * 1e-9;

  // Rayleigh limit: theta_R = 1.22 * lambda / d
  const thetaRRad = (1.22 * lambdaM) / dM;
  const thetaRMrad = thetaRRad * 1000;
  const ratio = thetaRRad > 0 ? thetaRad / thetaRRad : Infinity;

  const evalSum = (alphaRad) =>
    airyIntensity(Math.sin(alphaRad - halfThetaRad), dM, lambdaM) +
    airyIntensity(Math.sin(alphaRad + halfThetaRad), dM, lambdaM);

  const iCenter = evalSum(0);

  // Locate global peak I_max over [0, halfTheta + margin] with golden-section refinement
  const searchMax = halfThetaRad + Math.min(thetaRRad * 0.35, 0.4e-3);
  const steps = 320;
  let bestAlpha = 0;
  let iMax = iCenter;
  for (let i = 1; i <= steps; i += 1) {
    const a = (i / steps) * searchMax;
    const val = evalSum(a);
    if (val > iMax) {
      iMax = val;
      bestAlpha = a;
    }
  }

  const stepW = searchMax / steps;
  let lo = Math.max(0, bestAlpha - stepW);
  let hi = Math.min(searchMax, bestAlpha + stepW);
  const phi = 0.6180339887498949;
  for (let iter = 0; iter < 24; iter += 1) {
    const m1 = hi - phi * (hi - lo);
    const m2 = lo + phi * (hi - lo);
    if (evalSum(m1) > evalSum(m2)) {
      hi = m2;
    } else {
      lo = m1;
    }
  }
  const midAlpha = 0.5 * (lo + hi);
  const midVal = evalSum(midAlpha);
  if (midVal > iMax) {
    iMax = midVal;
    bestAlpha = midAlpha;
  }

  const centerRatio = iMax > 1e-9 ? clamp(iCenter / iMax, 0, 1) : 1;
  const dipFraction = Math.max(0, 1 - centerRatio);
  const centerRatioPct = centerRatio * 100;
  const dipPct = dipFraction * 100;

  let statusKey = 'unresolved';
  let statusText = 'Unresolved (Merged)';
  let badgeTone = 'alert';
  let metricTone = 'rose';
  let previewBadgeTone = 'real';

  if (ratio > 1.12) {
    statusKey = 'resolved';
    statusText = 'Well Resolved';
    badgeTone = 'good';
    metricTone = 'emerald';
    previewBadgeTone = '';
  } else if (ratio >= 0.92) {
    statusKey = 'rayleigh';
    statusText = 'Just Resolved (Rayleigh)';
    badgeTone = 'warn';
    metricTone = 'amber';
    previewBadgeTone = 'infinity';
  }

  return {
    thetaMrad,
    thetaRad,
    halfThetaRad,
    dMm,
    dM,
    lambdaNm,
    lambdaM,
    thetaRRad,
    thetaRMrad,
    ratio,
    iCenter,
    iMax,
    peakAlphaMrad: bestAlpha * 1000,
    centerRatio,
    centerRatioPct,
    dipFraction,
    dipPct,
    statusKey,
    statusText,
    badgeTone,
    metricTone,
    previewBadgeTone,
  };
}

/**
 * Populate radial Airy lookup table for fast, exact 2D 512x512 rendering at 60 fps.
 */
function fillAiryLut(maxRRad, dM, lambdaM) {
  const denom = AIRY_LUT_SIZE - 1;
  for (let i = 0; i < AIRY_LUT_SIZE; i += 1) {
    const r = (i / denom) * maxRRad;
    airyLut[i] = airyIntensity(Math.sin(r), dM, lambdaM);
  }
}

function sampleAiryLut(rRad, scaleToIdx) {
  const idxF = rRad * scaleToIdx;
  if (idxF >= AIRY_LUT_SIZE - 1) return airyLut[AIRY_LUT_SIZE - 1];
  const i0 = idxF | 0;
  const frac = idxF - i0;
  return airyLut[i0] + (airyLut[i0 + 1] - airyLut[i0]) * frac;
}

// ─── Procedural Textures & Materials ─────────────────────────────────
function makeAnodizedMat(color = 0x162032, roughness = 0.42, metalness = 0.78) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeBrushedMetalMat(color = 0x94a3b8, roughness = 0.28, metalness = 0.9) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeBrassMat() {
  return new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });
}

function createRadialGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 255, 255, 0.86)');
  grad.addColorStop(0.46, 'rgba(255, 255, 255, 0.26)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarSpikeTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft stellar halo
  const halo = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx * 0.65);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  halo.addColorStop(0.25, 'rgba(255, 255, 255, 0.35)');
  halo.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point + faint diagonal telescope diffraction spikes
  const drawSpike = (angleRad, len, width, alpha) => {
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angleRad);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.45, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.5, `rgba(255, 255, 255, ${Math.min(1, alpha * 1.4)})`);
    g.addColorStop(0.55, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, cx * 0.96, 3.2, 0.85);
  drawSpike(Math.PI / 2, cx * 0.96, 3.2, 0.85);
  drawSpike(Math.PI / 4, cx * 0.52, 2.0, 0.38);
  drawSpike(-Math.PI / 4, cx * 0.52, 2.0, 0.38);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStarfieldTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;

  const bg = ctx.createRadialGradient(cx, cx, 10, cx, cx, cx);
  bg.addColorStop(0.0, '#0a1228');
  bg.addColorStop(0.72, '#050914');
  bg.addColorStop(1.0, '#02040a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Deterministic pinpoint background stars
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 72; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 1.4;
    const a = 0.25 + rand() * 0.65;
    ctx.fillStyle = `rgba(215, 232, 255, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ─── 3D Twin Point Source Assembly (x = -7.8) ────────────────────────
function buildBenchPost(topHeight) {
  const g = new THREE.Group();
  const baseMat = makeAnodizedMat(0x111827, 0.48, 0.68);
  const clampMat = makeAnodizedMat(0x1f2937, 0.36, 0.82);
  const rodMat = makeBrushedMetalMat(0x94a3b8, 0.26, 0.92);
  const brassMat = makeBrassMat();

  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.85), baseMat);
  foot.position.y = 0.11;
  g.add(foot);

  const lipGeom = new THREE.BoxGeometry(0.95, 0.24, 0.12);
  for (const sign of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeom, baseMat);
    lip.position.set(0, -0.02, sign * 0.98);
    g.add(lip);
  }

  const holderH = Math.min(0.85, topHeight * 0.58);
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, holderH, 16), clampMat);
  holder.position.y = 0.22 + holderH / 2;
  g.add(holder);

  const screwShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.26, 10), brassMat);
  screwShaft.rotation.x = Math.PI / 2;
  screwShaft.position.set(0, 0.22 + holderH * 0.65, 0.28);
  g.add(screwShaft);

  const screwKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12), brassMat);
  screwKnob.rotation.x = Math.PI / 2;
  screwKnob.position.set(0, 0.22 + holderH * 0.65, 0.42);
  g.add(screwKnob);

  const rodLen = Math.max(0.2, topHeight - 0.2);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, rodLen, 16), rodMat);
  rod.position.y = 0.2 + rodLen / 2;
  g.add(rod);

  return g;
}

function buildSingleEmitter(accentHex) {
  const group = new THREE.Group();

  // Shared glowing emitter core + additive aura + radial halo
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 20, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  );
  core.renderOrder = 12;
  group.add(core);

  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(0.155, 20, 20),
    new THREE.MeshBasicMaterial({
      color: 0xa3e635,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  aura.renderOrder = 13;
  group.add(aura);

  const glowSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xa3e635,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  glowSprite.scale.set(0.95, 0.95, 1);
  glowSprite.renderOrder = 14;
  group.add(glowSprite);

  // Subtle source identity ring (cyan for S1, amber for S2)
  const idRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.016, 8, 32),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.78,
      toneMapped: false,
    })
  );
  idRing.rotation.y = Math.PI / 2;
  idRing.position.x = -0.02;
  group.add(idRing);

  // 1) Car Headlight Pod
  const headlightGroup = new THREE.Group();
  const housingMat = makeAnodizedMat(0x111827, 0.35, 0.82);
  const chromeMat = makeBrushedMetalMat(0xdbeafe, 0.15, 0.95);
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.34, 24), housingMat);
  pod.rotation.z = Math.PI / 2;
  pod.position.x = -0.18;
  headlightGroup.add(pod);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.028, 12, 28), chromeMat);
  bezel.rotation.y = Math.PI / 2;
  bezel.position.x = -0.01;
  headlightGroup.add(bezel);

  const reflector = new THREE.Mesh(
    new THREE.CircleGeometry(0.19, 24),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.14, metalness: 0.95 })
  );
  reflector.rotation.y = Math.PI / 2;
  reflector.position.x = -0.05;
  headlightGroup.add(reflector);
  group.add(headlightGroup);

  // 2) Binary Star Diffraction Spikes
  const starSpike = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starSpikeTex,
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  starSpike.scale.set(1.25, 1.25, 1);
  starSpike.renderOrder = 15;
  starSpike.visible = false;
  group.add(starSpike);

  // 3) Custom Optical Lab Point-Source Barrel
  const labGroup = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.54, 20), housingMat);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.x = -0.28;
  labGroup.add(barrel);

  const brassCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.09, 20), makeBrassMat());
  brassCollar.rotation.z = Math.PI / 2;
  brassCollar.position.x = -0.05;
  labGroup.add(brassCollar);

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.36, 10), makeBrushedMetalMat());
  stem.position.set(-0.22, -0.22, 0);
  labGroup.add(stem);
  labGroup.visible = false;
  group.add(labGroup);

  return {
    group,
    core,
    aura,
    glowSprite,
    starSpike,
    headlightGroup,
    labGroup,
  };
}

function buildSourceRig() {
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const rig = new THREE.Group();
  rig.name = 'twinSourceRig';
  rig.position.set(SOURCE_X, 0, 0);

  // Bench post supporting the horizontal source stage
  const post = buildBenchPost(axisY - 0.38);
  rig.add(post);

  // Horizontal precision crossbar along Z
  sourceCrossbar = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.14, 3.05),
    makeAnodizedMat(0x162032, 0.4, 0.78)
  );
  sourceCrossbar.position.set(-0.22, axisY - 0.38, 0);
  rig.add(sourceCrossbar);

  // Car front grille fascia connecting the two headlights in 'headlights' mode
  carGrilleGroup = new THREE.Group();
  carGrilleGroup.position.set(-0.22, axisY, 0);
  carGrilleBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.42, 1.0),
    makeAnodizedMat(0x0b1220, 0.5, 0.65)
  );
  carGrilleGroup.add(carGrilleBar);

  // Subtle horizontal chrome grille trim lines
  const slatMat = makeBrushedMetalMat(0x64748b, 0.25, 0.88);
  for (const sy of [-0.11, 0, 0.11]) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 0.92), slatMat);
    slat.position.set(0.125, sy, 0);
    carGrilleBar.add(slat);
  }
  rig.add(carGrilleGroup);

  // Deep-space circular backdrop disc for 'stars' mode
  starBackdropGroup = new THREE.Group();
  starBackdropGroup.position.set(-0.34, axisY, 0);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(1.58, 48),
    new THREE.MeshBasicMaterial({ map: starfieldTex, side: THREE.DoubleSide })
  );
  disc.rotation.y = Math.PI / 2;
  starBackdropGroup.add(disc);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.59, 0.045, 12, 48),
    makeAnodizedMat(0x1e293b, 0.4, 0.8)
  );
  rim.rotation.y = Math.PI / 2;
  starBackdropGroup.add(rim);
  starBackdropGroup.visible = false;
  rig.add(starBackdropGroup);

  // Build Source 1 (at -Z, maps to +Z / Airy 1 cyan on screen) and Source 2 (at +Z, maps to -Z / Airy 2 amber)
  const s1 = buildSingleEmitter(0x38bdf8);
  source1Group = s1.group;
  source1Core = s1.core;
  source1Aura = s1.aura;
  source1GlowSprite = s1.glowSprite;
  source1StarSpike = s1.starSpike;
  source1HeadlightGroup = s1.headlightGroup;
  source1LabGroup = s1.labGroup;
  source1Group.position.set(0, axisY, -0.38);
  rig.add(source1Group);

  const s2 = buildSingleEmitter(0xfbbf24);
  source2Group = s2.group;
  source2Core = s2.core;
  source2Aura = s2.aura;
  source2GlowSprite = s2.glowSprite;
  source2StarSpike = s2.starSpike;
  source2HeadlightGroup = s2.headlightGroup;
  source2LabGroup = s2.labGroup;
  source2Group.position.set(0, axisY, 0.38);
  rig.add(source2Group);

  return rig;
}

// ─── 3D Adjustable Circular Aperture Diaphragm Plate (x = -2.2) ──────
function createDynamicIrisGeometry() {
  // Front annular ring + back annular ring + inner pinhole cylindrical wall
  const n = IRIS_SEGMENTS;
  // Ring vertices: 0..n (front inner), n+1..2n+1 (front outer),
  // 2n+2..3n+2 (back inner), 3n+3..4n+3 (back outer)
  const ringVerts = n + 1;
  const totalVerts = ringVerts * 4;
  const positions = new Float32Array(totalVerts * 3);
  const indices = [];

  const fiOff = 0;
  const foOff = ringVerts;
  const biOff = ringVerts * 2;
  const boOff = ringVerts * 3;

  for (let i = 0; i < n; i += 1) {
    // Front face (-X)
    indices.push(fiOff + i, foOff + i, foOff + i + 1);
    indices.push(fiOff + i, foOff + i + 1, fiOff + i + 1);
    // Back face (+X)
    indices.push(biOff + i, boOff + i + 1, boOff + i);
    indices.push(biOff + i, biOff + i + 1, boOff + i + 1);
    // Inner pinhole wall connecting front inner and back inner
    indices.push(fiOff + i, fiOff + i + 1, biOff + i + 1);
    indices.push(fiOff + i, biOff + i + 1, biOff + i);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  return geom;
}

function createDynamicGlowCollarGeometry() {
  const n = IRIS_SEGMENTS;
  const ringVerts = n + 1;
  const positions = new Float32Array(ringVerts * 2 * 3);
  const indices = [];
  for (let i = 0; i < n; i += 1) {
    const a = i;
    const b = i + 1;
    const c = ringVerts + i;
    const d = ringVerts + i + 1;
    indices.push(a, c, d, a, d, b);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  return geom;
}

function updateIrisGeometry(rHole, rgb) {
  if (!irisDiaphragmMesh) return;
  const n = IRIS_SEGMENTS;
  const ringVerts = n + 1;
  const pos = irisDiaphragmMesh.geometry.attributes.position.array;
  const halfThick = 0.036;

  const fiOff = 0;
  const foOff = ringVerts;
  const biOff = ringVerts * 2;
  const boOff = ringVerts * 3;

  for (let i = 0; i <= n; i += 1) {
    const ang = (i / n) * Math.PI * 2;
    const c = Math.cos(ang);
    const s = Math.sin(ang);

    const yIn = rHole * s;
    const zIn = rHole * c;
    const yOut = IRIS_OUTER_R * s;
    const zOut = IRIS_OUTER_R * c;

    let idx = (fiOff + i) * 3;
    pos[idx] = -halfThick; pos[idx + 1] = yIn; pos[idx + 2] = zIn;

    idx = (foOff + i) * 3;
    pos[idx] = -halfThick; pos[idx + 1] = yOut; pos[idx + 2] = zOut;

    idx = (biOff + i) * 3;
    pos[idx] = halfThick; pos[idx + 1] = yIn; pos[idx + 2] = zIn;

    idx = (boOff + i) * 3;
    pos[idx] = halfThick; pos[idx + 1] = yOut; pos[idx + 2] = zOut;
  }
  irisDiaphragmMesh.geometry.attributes.position.needsUpdate = true;
  irisDiaphragmMesh.geometry.computeVertexNormals();

  // Update 12 tangent iris blade seam chords on both front & back faces
  if (irisSeamLines) {
    const seamPos = irisSeamLines.geometry.attributes.position.array;
    const chordAngle = Math.acos(clamp(rHole / IRIS_OUTER_R, 0.05, 0.99));
    let ptr = 0;
    for (const faceX of [-halfThick - 0.005, halfThick + 0.005]) {
      for (let b = 0; b < IRIS_BLADE_COUNT; b += 1) {
        const a0 = (b / IRIS_BLADE_COUNT) * Math.PI * 2;
        const a1 = a0 + chordAngle;
        seamPos[ptr++] = faceX;
        seamPos[ptr++] = rHole * Math.sin(a0);
        seamPos[ptr++] = rHole * Math.cos(a0);
        seamPos[ptr++] = faceX;
        seamPos[ptr++] = IRIS_OUTER_R * Math.sin(a1);
        seamPos[ptr++] = IRIS_OUTER_R * Math.cos(a1);
      }
    }
    irisSeamLines.geometry.attributes.position.needsUpdate = true;
  }

  // Update glowing pinhole rim collar on front & back
  const rimWidth = 0.032;
  const rRimOut = Math.min(IRIS_OUTER_R - 0.02, rHole + rimWidth);
  for (const [collar, xSign] of [[irisRimFront, -1], [irisRimBack, 1]]) {
    if (!collar) continue;
    const cPos = collar.geometry.attributes.position.array;
    const faceX = xSign * (halfThick + 0.008);
    for (let i = 0; i <= n; i += 1) {
      const ang = (i / n) * Math.PI * 2;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const idx0 = i * 3;
      cPos[idx0] = faceX; cPos[idx0 + 1] = rHole * s; cPos[idx0 + 2] = rHole * c;
      const idx1 = (ringVerts + i) * 3;
      cPos[idx1] = faceX; cPos[idx1 + 1] = rRimOut * s; cPos[idx1 + 2] = rRimOut * c;
    }
    collar.geometry.attributes.position.needsUpdate = true;
    collar.material.color.setHex(rgb.hex);
  }
}

function drawBezelReadout(dMm) {
  if (!bezelCtx || !bezelTex) return;
  const ctx = bezelCtx;
  const w = bezelCanvas.width;
  const h = bezelCanvas.height;
  ctx.fillStyle = '#0c1322';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = "700 32px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`d = ${dMm.toFixed(1)} mm`, w / 2, h / 2 + 1);
  bezelTex.needsUpdate = true;
}

function attachCircularApertureDiaphragm(slitPlateObj) {
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

  // Hide solid opaque slitPlateBody so light truly passes through the hollow circular aperture
  const solidBody = slitPlateObj.getObjectByName('slitPlateBody');
  if (solidBody) solidBody.visible = false;

  const irisGroup = new THREE.Group();
  irisGroup.name = 'circularApertureDiaphragm';
  irisGroup.position.set(0, axisY, 0);

  // Outer anodized square baffle plate with circular cutout (r = IRIS_OUTER_R)
  const plateW = (slitPlateObj.userData?.plateWidth ?? 3.2) - 0.1;
  const plateH = (slitPlateObj.userData?.plateHeight ?? 2.9) - 0.1;
  const shape = new THREE.Shape();
  shape.moveTo(-plateW / 2, -plateH / 2);
  shape.lineTo(plateW / 2, -plateH / 2);
  shape.lineTo(plateW / 2, plateH / 2);
  shape.lineTo(-plateW / 2, plateH / 2);
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, IRIS_OUTER_R, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const baffleGeom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    curveSegments: 48,
  });
  baffleGeom.translate(0, 0, -0.055);
  baffleGeom.rotateY(Math.PI / 2);

  const baffleMesh = new THREE.Mesh(baffleGeom, makeAnodizedMat(0x111827, 0.48, 0.72));
  baffleMesh.castShadow = true;
  baffleMesh.receiveShadow = true;
  irisGroup.add(baffleMesh);

  // Brushed metallic iris housing ring surrounding the circular cutout
  const housingRing = new THREE.Mesh(
    new THREE.TorusGeometry(IRIS_OUTER_R + 0.03, 0.068, 16, 48),
    makeBrushedMetalMat(0x64748b, 0.28, 0.88)
  );
  housingRing.rotation.y = Math.PI / 2;
  irisGroup.add(housingRing);

  // Dynamic 3D hollow iris diaphragm mesh
  const irisGeom = createDynamicIrisGeometry();
  const irisMat = makeAnodizedMat(0x1b2434, 0.56, 0.65);
  irisMat.side = THREE.DoubleSide;
  irisDiaphragmMesh = new THREE.Mesh(irisGeom, irisMat);
  irisGroup.add(irisDiaphragmMesh);

  // 12 overlapping iris blade edge lines on front & back faces
  const seamPositions = new Float32Array(IRIS_BLADE_COUNT * 2 * 2 * 3);
  const seamGeom = new THREE.BufferGeometry();
  seamGeom.setAttribute('position', new THREE.BufferAttribute(seamPositions, 3));
  irisSeamLines = new THREE.LineSegments(
    seamGeom,
    new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.72 })
  );
  irisGroup.add(irisSeamLines);

  // Luminous wavelength-colored inner pinhole rim highlight (front & back)
  const collarMat = new THREE.MeshBasicMaterial({
    color: 0xa3e635,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  irisRimFront = new THREE.Mesh(createDynamicGlowCollarGeometry(), collarMat);
  irisRimBack = new THREE.Mesh(createDynamicGlowCollarGeometry(), collarMat);
  irisGroup.add(irisRimFront, irisRimBack);

  // Rotating brass aperture adjustment lever on the perimeter
  irisLeverPivot = new THREE.Group();
  const leverShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.34, 12), makeBrassMat());
  leverShaft.position.set(0, IRIS_OUTER_R + 0.18, 0);
  const leverTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 14), makeBrassMat());
  leverTip.position.set(0, IRIS_OUTER_R + 0.36, 0);
  irisLeverPivot.add(leverShaft, leverTip);
  irisGroup.add(irisLeverPivot);

  // Persistent crisp engraved diameter readout badge on front & back bottom margin
  bezelCanvas = document.createElement('canvas');
  bezelCanvas.width = 256;
  bezelCanvas.height = 64;
  bezelCtx = bezelCanvas.getContext('2d');
  bezelTex = new THREE.CanvasTexture(bezelCanvas);
  bezelTex.colorSpace = THREE.SRGBColorSpace;

  const badgeMat = new THREE.MeshBasicMaterial({ map: bezelTex, toneMapped: false });
  const badgeGeom = new THREE.PlaneGeometry(1.16, 0.29);
  const frontBadge = new THREE.Mesh(badgeGeom, badgeMat);
  frontBadge.rotation.y = -Math.PI / 2;
  frontBadge.position.set(-0.072, -plateH / 2 + 0.21, 0);
  const backBadge = new THREE.Mesh(badgeGeom, badgeMat);
  backBadge.rotation.y = Math.PI / 2;
  backBadge.position.set(0.072, -plateH / 2 + 0.21, 0);
  irisGroup.add(frontBadge, backBadge);

  slitPlateObj.add(irisGroup);
}

// ─── Dynamic 512×512 Viewing Screen Texture ──────────────────────────
function drawViewingScreen(phys, monoRgb) {
  if (!screenCtx || !screenTex) return;
  const ctx = screenCtx;
  const w = SCREEN_CANVAS_W;
  const h = SCREEN_CANVAS_H;
  const bandH = SCREEN_BAND_H;

  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, w, h);

  // Isotropic angular mapping in 3D world units so concentric Airy rings are perfect circles
  const radPerWorld = (2 * ALPHA_MAX_RAD) / SCREEN_WIDTH;
  const radPerPxX = (SCREEN_WIDTH / w) * radPerWorld;
  const radPerPxY = (SCREEN_HEIGHT / h) * radPerWorld;
  const cx = (w - 1) / 2;
  const cy = (bandH - 1) / 2;

  const maxAlphaX = cx * radPerPxX + phys.halfThetaRad;
  const maxAlphaY = cy * radPerPxY;
  const maxRRad = Math.hypot(maxAlphaX, maxAlphaY) * 1.02;

  fillAiryLut(maxRRad, phys.dM, phys.lambdaM);
  const scaleToIdx = (AIRY_LUT_SIZE - 1) / maxRRad;

  const imgData = ctx.createImageData(w, bandH);
  const data = imgData.data;

  // Normalize brightness by max(1, iMax) so merged peaks don't clip rings while showing exact dip
  const invNorm = 1 / Math.max(1.0, phys.iMax);
  const mergeBoost = Math.max(0, (phys.iMax - 1.0) * 0.26);
  const halfT = phys.halfThetaRad;
  const gammaExp = 0.52;
  const rC = monoRgb.r;
  const gC = monoRgb.g;
  const bC = monoRgb.b;

  for (let py = 0; py < bandH; py += 1) {
    const ay = (py - cy) * radPerPxY;
    const ay2 = ay * ay;
    const rowOff = py * w * 4;
    for (let px = 0; px < w; px += 1) {
      const ax = (px - cx) * radPerPxX;
      // Source 1 at +theta/2, Source 2 at -theta/2
      const dx1 = ax - halfT;
      const dx2 = ax + halfT;
      const r1 = Math.sqrt(dx1 * dx1 + ay2);
      const r2 = Math.sqrt(dx2 * dx2 + ay2);

      const totalI = sampleAiryLut(r1, scaleToIdx) + sampleAiryLut(r2, scaleToIdx);
      const normI = totalI * invNorm;
      const vis = normI > 0 ? Math.pow(Math.min(1, normI), gammaExp) : 0;
      const hotCore = vis > 0.78 ? (vis - 0.78) * (1.6 + mergeBoost) : 0;

      const rr = Math.min(1, rC * vis + hotCore * 0.76);
      const gg = Math.min(1, gC * vis + hotCore * 0.76);
      const bb = Math.min(1, bC * vis + hotCore * 0.76);

      const idx = rowOff + px * 4;
      data[idx] = Math.min(255, Math.max(4, Math.round(4 + rr * 251)));
      data[idx + 1] = Math.min(255, Math.max(7, Math.round(7 + gg * 248)));
      data[idx + 2] = Math.min(255, Math.max(14, Math.round(14 + bb * 241)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Subtle center crosshair guides
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.18)';
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, bandH);
  ctx.moveTo(0, bandH / 2);
  ctx.lineTo(w, bandH / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle top-edge center markers for Airy 1 (+theta/2, cyan) & Airy 2 (-theta/2, amber)
  const px1 = cx + (phys.thetaMrad * 0.5 / ALPHA_MAX_MRAD) * (w / 2);
  const px2 = cx - (phys.thetaMrad * 0.5 / ALPHA_MAX_MRAD) * (w / 2);

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(px1, 20);
  ctx.lineTo(px1 - 7, 6);
  ctx.lineTo(px1 + 7, 6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(px2, 20);
  ctx.lineTo(px2 - 7, 6);
  ctx.lineTo(px2 + 7, 6);
  ctx.closePath();
  ctx.fill();

  // Bottom angular scale strip (-1.2 to +1.2 mrad)
  const scaleTop = bandH;
  ctx.fillStyle = 'rgba(10, 16, 28, 0.96)';
  ctx.fillRect(0, scaleTop, w, h - scaleTop);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, scaleTop);
  ctx.lineTo(w, scaleTop);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = -12; i <= 12; i += 1) {
    const mrad = i * 0.1;
    const u = (mrad + ALPHA_MAX_MRAD) / (2 * ALPHA_MAX_MRAD);
    const px = u * (w - 1);
    const isZero = i === 0;
    const isMajor = i % 4 === 0;
    const tickH = isZero ? 25 : isMajor ? 18 : 9;

    ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isZero ? 2.5 : isMajor ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(px, scaleTop);
    ctx.lineTo(px, scaleTop + tickH);
    ctx.stroke();

    if (isMajor && Math.abs(i) <= 8) {
      ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
      ctx.font = `${isZero ? '700' : '600'} 18px 'JetBrains Mono', monospace`;
      const txt = isZero ? '0 mrad' : `${mrad > 0 ? '+' : ''}${mrad.toFixed(1)}`;
      ctx.fillText(txt, px, scaleTop + tickH + 6);
    }
  }

  screenTex.needsUpdate = true;
}

// ─── Live Zoomed Telescope / Eye Preview (220×170) ───────────────────
function drawTelescopePreview(ctx, w, h, phys, monoRgb, preset) {
  ctx.fillStyle = '#03060c';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2 - 2;
  const viewR = Math.min(w, h) * 0.44;

  // Adaptive zoomed FOV so Airy overlap & rings are crisp across all aperture diameters
  const halfFovMrad = clamp(Math.max(phys.thetaMrad * 1.18, phys.thetaRMrad * 1.95), 0.36, 1.05);
  const halfFovRad = halfFovMrad * 1e-3;
  const radPerPx = halfFovRad / viewR;

  const maxRRad = (halfFovRad + phys.halfThetaRad) * 1.1;
  fillAiryLut(maxRRad, phys.dM, phys.lambdaM);
  const scaleToIdx = (AIRY_LUT_SIZE - 1) / maxRRad;

  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;
  const invNorm = 1 / Math.max(1.0, phys.iMax);
  const mergeBoost = Math.max(0, (phys.iMax - 1.0) * 0.28);
  const halfT = phys.halfThetaRad;
  const r2Max = (viewR + 1) * (viewR + 1);
  const gammaExp = 0.52;

  for (let py = 0; py < h; py += 1) {
    const dy = py - cy;
    const dy2 = dy * dy;
    const ay = dy * radPerPx;
    const ay2 = ay * ay;
    const rowOff = py * w * 4;
    for (let px = 0; px < w; px += 1) {
      const dx = px - cx;
      const dist2 = dx * dx + dy2;
      const idx = rowOff + px * 4;
      if (dist2 > r2Max) {
        data[idx] = 3;
        data[idx + 1] = 6;
        data[idx + 2] = 12;
        data[idx + 3] = 255;
        continue;
      }

      const ax = dx * radPerPx;
      const dx1 = ax - halfT;
      const dx2 = ax + halfT;
      const r1 = Math.sqrt(dx1 * dx1 + ay2);
      const r2 = Math.sqrt(dx2 * dx2 + ay2);

      const totalI = sampleAiryLut(r1, scaleToIdx) + sampleAiryLut(r2, scaleToIdx);
      const normI = totalI * invNorm;
      const vis = normI > 0 ? Math.pow(Math.min(1, normI), gammaExp) : 0;
      const hotCore = vis > 0.78 ? (vis - 0.78) * (1.65 + mergeBoost) : 0;

      // Subtle circular eyepiece edge vignette
      const edgeT = Math.sqrt(dist2) / viewR;
      const vig = edgeT > 0.9 ? Math.max(0, 1 - (edgeT - 0.9) * 10) : 1;

      const rr = Math.min(1, (monoRgb.r * vis + hotCore * 0.78) * vig);
      const gg = Math.min(1, (monoRgb.g * vis + hotCore * 0.78) * vig);
      const bb = Math.min(1, (monoRgb.b * vis + hotCore * 0.78) * vig);

      data[idx] = Math.min(255, Math.max(3, Math.round(3 + rr * 252)));
      data[idx + 1] = Math.min(255, Math.max(6, Math.round(6 + gg * 249)));
      data[idx + 2] = Math.min(255, Math.max(12, Math.round(12 + bb * 243)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle telescope / eye reticle ring & rim ticks
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, viewR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - viewR, cy);
  ctx.lineTo(cx - viewR + 9, cy);
  ctx.moveTo(cx + viewR - 9, cy);
  ctx.lineTo(cx + viewR, cy);
  ctx.moveTo(cx, cy - viewR);
  ctx.lineTo(cx, cy - viewR + 9);
  ctx.moveTo(cx, cy + viewR - 9);
  ctx.lineTo(cx, cy + viewR);
  ctx.stroke();

  // Tiny center markers for +/- theta/2 on top of reticle
  const sepPx = (phys.halfThetaRad / radPerPx);
  if (sepPx < viewR - 6) {
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + sepPx, cy - viewR + 2);
    ctx.lineTo(cx + sepPx, cy - viewR + 10);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.beginPath();
    ctx.moveTo(cx - sepPx, cy - viewR + 2);
    ctx.lineTo(cx - sepPx, cy - viewR + 10);
    ctx.stroke();
  }

  // Bottom-left angular scale bar
  const barMrad = halfFovMrad >= 0.7 ? 0.5 : 0.2;
  const barPx = (barMrad * 1e-3) / radPerPx;
  const bx = 10;
  const by = h - 10;
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + barPx, by);
  ctx.moveTo(bx, by - 3);
  ctx.lineTo(bx, by + 2);
  ctx.moveTo(bx + barPx, by - 3);
  ctx.lineTo(bx + barPx, by + 2);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${barMrad.toFixed(1)} mrad`, bx, by - 4);

  // Top-left context tag
  ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const modeTag = preset === 'headlights' ? 'EYE VIEW' : preset === 'stars' ? 'EYEPIECE' : '2D AIRY';
  ctx.fillText(modeTag, 8, 7);

  // Bottom-right central dip readout pill
  const dipTxt = `Dip: ${phys.dipPct.toFixed(1)}%`;
  ctx.font = "700 9.5px 'JetBrains Mono', monospace";
  const tw = ctx.measureText(dipTxt).width;
  const pxPill = w - tw - 16;
  const pyPill = h - 22;
  ctx.fillStyle = 'rgba(8, 13, 24, 0.88)';
  ctx.strokeStyle =
    phys.statusKey === 'resolved'
      ? 'rgba(52, 211, 153, 0.65)'
      : phys.statusKey === 'rayleigh'
        ? 'rgba(251, 191, 36, 0.7)'
        : 'rgba(251, 113, 133, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(pxPill, pyPill, tw + 10, 16, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle =
    phys.statusKey === 'resolved'
      ? '#6ee7b7'
      : phys.statusKey === 'rayleigh'
        ? '#fde68a'
        : '#fda4af';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(dipTxt, pxPill + 5, pyPill + 8.5);
}

// ─── Synchronized 3D XZ-Plane Cross-Section Graph Behind Screen ──────
function buildGraphBackdrop() {
  const g = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(7, 12, 23, 0.86)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Intensity grid lines: 0, 0.5, 1.0, 1.5, 2.0 I0
  for (let i = 0; i <= 4; i += 1) {
    const val = i * 0.5;
    const x = (val / GRAPH_I_MAX) * (canvas.width - 1);
    const isOne = i === 2;
    ctx.strokeStyle =
      i === 0
        ? 'rgba(148, 163, 184, 0.62)'
        : isOne
          ? 'rgba(56, 189, 248, 0.36)'
          : 'rgba(71, 85, 105, 0.3)';
    ctx.lineWidth = i === 0 ? 3 : isOne ? 2 : 1.4;
    if (i > 0) ctx.setLineDash([8, 8]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Angular grid lines (-1.2 to +1.2 mrad every 0.4 mrad)
  for (let i = -3; i <= 3; i += 1) {
    const y = ((i * 0.4 + ALPHA_MAX_MRAD) / (2 * ALPHA_MAX_MRAD)) * (canvas.height - 1);
    ctx.strokeStyle = i === 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(71, 85, 105, 0.25)';
    ctx.lineWidth = i === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.48)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  graphBgTex = new THREE.CanvasTexture(canvas);
  graphBgTex.colorSpace = THREE.SRGBColorSpace;
  graphBgTex.anisotropy = 4;

  const card = new THREE.Mesh(
    new THREE.PlaneGeometry(GRAPH_DEPTH_X, SCREEN_WIDTH),
    new THREE.MeshBasicMaterial({
      map: graphBgTex,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  card.rotation.x = -Math.PI / 2;
  card.position.set(GRAPH_DEPTH_X / 2, 0, 0);
  card.renderOrder = 8;
  g.add(card);

  return g;
}

function createCurveRibbon(sampleCount, halfWidth, color, opacity = 0.94) {
  const positions = new Float32Array(sampleCount * 2 * 3);
  const indices = new Uint16Array((sampleCount - 1) * 6);
  for (let i = 0; i < sampleCount - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const o = i * 6;
    indices[o] = a;
    indices[o + 1] = b;
    indices[o + 2] = c;
    indices[o + 3] = b;
    indices[o + 4] = d;
    indices[o + 5] = c;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    })
  );
  mesh.userData.halfWidth = halfWidth;
  mesh.renderOrder = 14;
  return mesh;
}

function updateCurveRibbon(ribbon, xs, zs, y) {
  const n = xs.length;
  const hw = ribbon.userData.halfWidth || 0.028;
  const pos = ribbon.geometry.attributes.position.array;
  for (let i = 0; i < n; i += 1) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(n - 1, i + 1);
    const tx = xs[iNext] - xs[iPrev];
    const tz = zs[iNext] - zs[iPrev];
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const base = i * 6;
    pos[base] = xs[i] + nx * hw;
    pos[base + 1] = y;
    pos[base + 2] = zs[i] + nz * hw;
    pos[base + 3] = xs[i] - nx * hw;
    pos[base + 4] = y;
    pos[base + 5] = zs[i] - nz * hw;
  }
  ribbon.geometry.attributes.position.needsUpdate = true;
}

function createGraphFillMesh(sampleCount, color) {
  const positions = new Float32Array(sampleCount * 2 * 3);
  const indices = new Uint16Array((sampleCount - 1) * 6);
  for (let i = 0; i < sampleCount - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const o = i * 6;
    indices[o] = a;
    indices[o + 1] = b;
    indices[o + 2] = c;
    indices[o + 3] = b;
    indices[o + 4] = d;
    indices[o + 5] = c;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    })
  );
  mesh.renderOrder = 10;
  return mesh;
}

function updateGraph3D(phys, monoRgb, brightRgb) {
  if (!graphGroup) return;
  const xsSum = new Float32Array(GRAPH_SAMPLES);
  const zs = new Float32Array(GRAPH_SAMPLES);

  const a1Pos = graphAiry1Line.geometry.attributes.position.array;
  const a2Pos = graphAiry2Line.geometry.attributes.position.array;
  const sumPos = graphSumLine.geometry.attributes.position.array;
  const fillPos = graphSumFill.geometry.attributes.position.array;

  const usableDepth = GRAPH_DEPTH_X - 0.08;
  const xScale = usableDepth / GRAPH_I_MAX;

  for (let i = 0; i < GRAPH_SAMPLES; i += 1) {
    const u = i / (GRAPH_SAMPLES - 1);
    const z = (u * 2 - 1) * SCREEN_HALF_W;
    const alphaRad = (u * 2 - 1) * ALPHA_MAX_RAD;

    const i1 = airyIntensity(Math.sin(alphaRad - phys.halfThetaRad), phys.dM, phys.lambdaM);
    const i2 = airyIntensity(Math.sin(alphaRad + phys.halfThetaRad), phys.dM, phys.lambdaM);
    const iTot = Math.min(GRAPH_I_MAX, i1 + i2);

    const x1 = i1 * xScale;
    const x2 = i2 * xScale;
    const xTot = iTot * xScale;

    xsSum[i] = xTot;
    zs[i] = z;

    a1Pos[i * 3] = x1;
    a1Pos[i * 3 + 1] = 0.022;
    a1Pos[i * 3 + 2] = z;

    a2Pos[i * 3] = x2;
    a2Pos[i * 3 + 1] = 0.024;
    a2Pos[i * 3 + 2] = z;

    sumPos[i * 3] = xTot;
    sumPos[i * 3 + 1] = 0.032;
    sumPos[i * 3 + 2] = z;

    fillPos[i * 6] = 0;
    fillPos[i * 6 + 1] = 0.008;
    fillPos[i * 6 + 2] = z;
    fillPos[i * 6 + 3] = xTot;
    fillPos[i * 6 + 4] = 0.008;
    fillPos[i * 6 + 5] = z;
  }

  graphAiry1Line.geometry.attributes.position.needsUpdate = true;
  graphAiry1Line.computeLineDistances();

  graphAiry2Line.geometry.attributes.position.needsUpdate = true;
  graphAiry2Line.computeLineDistances();

  graphSumLine.geometry.attributes.position.needsUpdate = true;
  graphSumLine.material.color.setHex(0xf8fafc);

  graphSumFill.geometry.attributes.position.needsUpdate = true;
  graphSumFill.material.color.setHex(monoRgb.hex);

  updateCurveRibbon(graphSumRibbon, xsSum, zs, 0.028);
  graphSumRibbon.material.color.setHex(brightRgb.hex);

  // Central dip marker dot at alpha = 0, I(0)
  const xDip = Math.min(GRAPH_I_MAX, phys.iCenter) * xScale;
  if (graphDipMarker) {
    graphDipMarker.position.set(xDip, 0.045, 0);
    graphDipMarker.material.color.setHex(
      phys.statusKey === 'resolved' ? 0x34d399 : phys.statusKey === 'rayleigh' ? 0xfbbf24 : 0xfb7185
    );
  }
  if (graphDipDropLine) {
    _pA.set(0, 0.018, 0);
    _pB.set(xDip, 0.018, 0);
    graphDipDropLine.setEndpoints(_pA, _pB);
  }
}

// ─── Dynamic Light Cones & Angle Indicator ───────────────────────────
function createQuadCone(color, opacity) {
  const positions = new Float32Array(4 * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex([0, 1, 2, 1, 3, 2]);
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    })
  );
  mesh.renderOrder = 4;
  return mesh;
}

function setQuadCone(mesh, x1, z1a, z1b, x2, z2a, z2b, y, hexColor) {
  const pos = mesh.geometry.attributes.position.array;
  pos[0] = x1; pos[1] = y; pos[2] = z1a;
  pos[3] = x1; pos[4] = y; pos[5] = z1b;
  pos[6] = x2; pos[7] = y; pos[8] = z2a;
  pos[9] = x2; pos[10] = y; pos[11] = z2b;
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.material.color.setHex(hexColor);
}

function updateBeamsAndCones(phys, rHole, monoRgb) {
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

  // Screen peak Z coordinates directly matched to +/- theta/2 on the viewing screen
  const zPeak = (phys.thetaMrad * 0.5 / ALPHA_MAX_MRAD) * SCREEN_HALF_W;
  // Source Z coordinates chosen so straight chief rays pass through aperture center (APERTURE_X, 0)
  const sourceHalfZ = zPeak * (L1 / L2);

  // Move twin sources along Z
  if (source1Group) source1Group.position.set(0, axisY, -sourceHalfZ);
  if (source2Group) source2Group.position.set(0, axisY, sourceHalfZ);

  // Resize car front grille connecting the twin headlights
  if (carGrilleBar) {
    carGrilleBar.scale.set(1, 1, Math.max(0.18, sourceHalfZ * 2));
  }

  // Update chief rays straight through aperture center onto exact Airy disk centers
  _pA.set(SOURCE_X, axisY, -sourceHalfZ);
  _pB.set(SCREEN_X - 0.015, axisY, zPeak);
  if (chiefRay1) chiefRay1.setEndpoints(_pA, _pB, 0.92, monoRgb.hex);

  _pA.set(SOURCE_X, axisY, sourceHalfZ);
  _pB.set(SCREEN_X - 0.015, axisY, -zPeak);
  if (chiefRay2) chiefRay2.setEndpoints(_pA, _pB, 0.92, monoRgb.hex);

  // Incoming light cones from each point source to the open circular aperture diaphragm
  const rBeam = Math.max(0.08, rHole * 0.92);
  setQuadCone(cone1In, SOURCE_X, -sourceHalfZ - 0.03, -sourceHalfZ + 0.03, APERTURE_X - 0.04, -rBeam, rBeam, axisY + 0.002, monoRgb.hex);
  setQuadCone(cone2In, SOURCE_X, sourceHalfZ - 0.03, sourceHalfZ + 0.03, APERTURE_X - 0.04, -rBeam, rBeam, axisY - 0.002, monoRgb.hex);

  // Outgoing diffraction cones from aperture to each Airy disk's first dark ring on the screen
  const zAiryRadius = Math.min(SCREEN_HALF_W * 0.96, (phys.thetaRMrad / ALPHA_MAX_MRAD) * SCREEN_HALF_W);
  const z1Lo = clamp(zPeak - zAiryRadius, -SCREEN_HALF_W, SCREEN_HALF_W);
  const z1Hi = clamp(zPeak + zAiryRadius, -SCREEN_HALF_W, SCREEN_HALF_W);
  const z2Lo = clamp(-zPeak - zAiryRadius, -SCREEN_HALF_W, SCREEN_HALF_W);
  const z2Hi = clamp(-zPeak + zAiryRadius, -SCREEN_HALF_W, SCREEN_HALF_W);

  // Blend subtle cyan/amber hint into outgoing cones so overlap between Airy 1 & 2 is intuitive
  const c1 = new THREE.Color(monoRgb.hex).lerp(new THREE.Color(0x38bdf8), 0.28).getHex();
  const c2 = new THREE.Color(monoRgb.hex).lerp(new THREE.Color(0xfbbf24), 0.28).getHex();
  setQuadCone(cone1Out, APERTURE_X + 0.04, -rBeam, rBeam, SCREEN_X - 0.02, z1Lo, z1Hi, axisY + 0.003, c1);
  setQuadCone(cone2Out, APERTURE_X + 0.04, -rBeam, rBeam, SCREEN_X - 0.02, z2Lo, z2Hi, axisY - 0.003, c2);

  // Update visual angular separation arc θ just left of the aperture
  if (angleArcLine) {
    const halfVisAngle = Math.atan2(sourceHalfZ, L1);
    const arcR = 2.05;
    const segs = 24;
    const arcPos = angleArcLine.geometry.attributes.position.array;
    for (let i = 0; i <= segs; i += 1) {
      const a = -halfVisAngle + (i / segs) * (2 * halfVisAngle);
      arcPos[i * 3] = APERTURE_X - arcR * Math.cos(a);
      arcPos[i * 3 + 1] = axisY + 0.04;
      arcPos[i * 3 + 2] = arcR * Math.sin(a);
    }
    angleArcLine.geometry.attributes.position.needsUpdate = true;
    angleArcLine.visible = halfVisAngle > 0.015;
    if (angleArcLabel) {
      angleArcLabel.position.set(APERTURE_X - arcR - 0.36, axisY + 0.28, 0);
      angleArcLabel.visible = halfVisAngle > 0.015;
    }
  }
}

// ─── Lab Graph Drawer (ui.setGraph) ──────────────────────────────────
function updateLabGraph(phys, monoRgb, brightRgb) {
  if (!uiRef || typeof uiRef.setGraph !== 'function') return;

  const sampleCount = 261;
  const ptsAiry1 = [];
  const ptsAiry2 = [];
  const ptsSum = [];

  for (let i = 0; i < sampleCount; i += 1) {
    const alphaMrad = -ALPHA_MAX_MRAD + (i / (sampleCount - 1)) * (2 * ALPHA_MAX_MRAD);
    const alphaRad = alphaMrad * 1e-3;
    const i1 = airyIntensity(Math.sin(alphaRad - phys.halfThetaRad), phys.dM, phys.lambdaM);
    const i2 = airyIntensity(Math.sin(alphaRad + phys.halfThetaRad), phys.dM, phys.lambdaM);
    ptsAiry1.push({ x: alphaMrad, y: i1 });
    ptsAiry2.push({ x: alphaMrad, y: i2 });
    ptsSum.push({ x: alphaMrad, y: i1 + i2 });
  }

  const guidesProfile = [];
  if (phys.thetaMrad >= 0.14) {
    guidesProfile.push({
      x: phys.thetaMrad * 0.5,
      color: 'rgba(56, 189, 248, 0.48)',
      dash: [3, 3],
      label: '+θ/2',
    });
    guidesProfile.push({
      x: -phys.thetaMrad * 0.5,
      color: 'rgba(251, 191, 36, 0.48)',
      dash: [3, 3],
      label: '-θ/2',
    });
  }

  const dipDotColor =
    phys.statusKey === 'resolved' ? '#34d399' : phys.statusKey === 'rayleigh' ? '#fbbf24' : '#fb7185';

  const modeIntensity = {
    tabLabel: 'Intensity I(α)',
    title: 'Overlapping Airy Intensity I(α)',
    subtitle: `Airy 1 (dashed cyan) + Airy 2 (dashed amber) = Sum I(α) (solid) · θ_R = ${phys.thetaRMrad.toFixed(3)} mrad`,
    xMin: -ALPHA_MAX_MRAD,
    xMax: ALPHA_MAX_MRAD,
    yMin: 0,
    yMax: 2.05,
    xTicks: 6,
    yTicks: 4,
    xLabel: 'Viewing Angle α (mrad)',
    yLabel: 'Intensity I / I₀',
    formatX: (v) => (Math.abs(v) < 1e-6 ? '0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`),
    formatY: (v) => v.toFixed(2),
    badgeText: `Dip: ${phys.dipPct.toFixed(1)}% · I(0)/Iₘ = ${phys.centerRatioPct.toFixed(1)}%`,
    series: [
      {
        points: ptsAiry1,
        color: '#38bdf8',
        width: 1.5,
        dash: [5, 4],
      },
      {
        points: ptsAiry2,
        color: '#fbbf24',
        width: 1.5,
        dash: [5, 4],
      },
      {
        points: ptsSum,
        color: brightRgb.css,
        width: 2.3,
        fill: `rgba(${monoRgb.r255}, ${monoRgb.g255}, ${monoRgb.b255}, 0.16)`,
      },
    ],
    scatter: [
      {
        x: 0,
        y: phys.iCenter,
        color: dipDotColor,
        r: 4.2,
      },
    ],
    guides: guidesProfile,
  };

  // Mode 1: Rayleigh limit θ_R vs aperture diameter d (hyperbola 1.22λ/d)
  const curvePts = [];
  for (let d = 0.5; d <= 5.001; d += 0.05) {
    const trMrad = (1.22 * phys.lambdaNm * 1e-3) / d;
    curvePts.push({ x: d, y: trMrad });
  }
  const yMaxLimit = Math.max(1.4, Math.ceil(((1.22 * phys.lambdaNm * 1e-3) / 0.5) * 5) / 5);

  const modeLimit = {
    tabLabel: 'θ_R vs Aperture d',
    title: 'Rayleigh Resolution Limit θ_R(d)',
    subtitle: `θ_R = 1.22λ / d at λ = ${Math.round(phys.lambdaNm)} nm · Larger d lowers θ_R`,
    xMin: 0.5,
    xMax: 5.0,
    yMin: 0,
    yMax: yMaxLimit,
    xTicks: 5,
    yTicks: 4,
    xLabel: 'Aperture Diameter d (mm)',
    yLabel: 'Angle (mrad)',
    formatX: (v) => v.toFixed(1),
    formatY: (v) => v.toFixed(2),
    badgeText: `θ = ${phys.thetaMrad.toFixed(2)} vs θ_R = ${phys.thetaRMrad.toFixed(3)} mrad`,
    series: [
      {
        points: curvePts,
        color: '#38bdf8',
        width: 2.1,
        fill: 'rgba(56, 189, 248, 0.12)',
      },
    ],
    guides: [
      {
        y: phys.thetaMrad,
        color: 'rgba(251, 191, 36, 0.82)',
        dash: [4, 3],
        label: `Source θ = ${phys.thetaMrad.toFixed(2)} mrad`,
      },
    ],
    currentPoint: {
      x: phys.dMm,
      y: phys.thetaRMrad,
      color: dipDotColor,
    },
  };

  uiRef.setGraph({ modes: [modeIntensity, modeLimit] });
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'rayleighResolution',
  title: 'Rayleigh Criterion & Optical Resolution',
  shortTitle: 'Rayleigh Criterion',
  formulaPreview: 'θ_min = 1.22λ / d',
  description:
    'Two distant incoherent point sources diffract through a circular aperture into overlapping Airy disks. Explore Rayleigh’s criterion (θ_min = 1.22λ/d), central dip contrast, and how larger apertures or shorter wavelengths sharpen resolution.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [1.4, 8.6, 17.8],
    target3D: [-0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.2, 0],
    view2D: 'top',
    orthoHeight: 13.0,
    target2D: [-0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
  },
  defaultParams: {
    angularSep: 0.36,
    apertureMm: 2.0,
    wavelength: 550,
    scenePreset: 'headlights',
  },
  controls: [
    {
      key: 'angularSep',
      type: 'range',
      label: 'Source Angular Separation θ',
      min: 0.05,
      max: 1.20,
      step: 0.01,
      unit: 'mrad',
      decimals: 2,
    },
    {
      key: 'apertureMm',
      type: 'range',
      label: 'Circular Aperture Diameter d',
      min: 0.5,
      max: 5.0,
      step: 0.1,
      unit: 'mm',
      decimals: 1,
      hint: 'Human pupil ≈ 2–5 mm · Larger aperture improves resolution!',
    },
    {
      key: 'wavelength',
      type: 'range',
      label: 'Wavelength λ',
      min: 380,
      max: 700,
      step: 2,
      unit: 'nm',
      decimals: 0,
      isWavelength: true,
    },
    {
      key: 'scenePreset',
      type: 'segmented',
      label: 'Scene Preset',
      options: [
        { label: 'Car Headlights', value: 'headlights' },
        { label: 'Binary Stars', value: 'stars' },
        { label: 'Custom', value: 'custom' },
      ],
    },
  ],

  async init(scene, ui) {
    uiRef = ui;
    lastScenePreset = null;
    lastPresetVals = null;
    isApplyingPreset = false;
    currentPresetVisual = 'headlights';

    root = new THREE.Group();
    root.name = 'rayleighResolutionExperiment';
    scene.add(root);

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    // Shared procedural textures
    glowTex = createRadialGlowTexture();
    starSpikeTex = createStarSpikeTexture();
    starfieldTex = createStarfieldTexture();

    // Load optical bench hardware assets in parallel
    const [slitPlate, screen] = await Promise.all([
      loadAsset('slitPlate'),
      loadAsset('viewingScreen', { width: SCREEN_WIDTH, height: SCREEN_HEIGHT }),
    ]);

    // 1) Twin Point Source Rig at x = -7.8
    sourceRig = buildSourceRig();
    root.add(sourceRig);

    // 2) Adjustable 3D Circular Aperture Diaphragm Plate at x = -2.2
    apertureObj = slitPlate;
    apertureObj.position.set(APERTURE_X, 0, 0);
    attachCircularApertureDiaphragm(apertureObj);
    root.add(apertureObj);

    // 3) Wide Viewing Screen at x = +4.8 with 512×512 dynamic Airy CanvasTexture
    screenObj = screen;
    screenObj.position.set(SCREEN_X, 0, 0);
    root.add(screenObj);

    screenCanvas = document.createElement('canvas');
    screenCanvas.width = SCREEN_CANVAS_W;
    screenCanvas.height = SCREEN_CANVAS_H;
    screenCtx = screenCanvas.getContext('2d');
    screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = 8;

    const screenFace = screenObj.userData?.screenFace || screenObj.getObjectByName('screenFace');
    if (screenFace && screenFace.isMesh) {
      if (screenFace.material && screenFace.material.dispose) {
        screenFace.material.dispose();
      }
      screenFace.material = new THREE.MeshBasicMaterial({
        map: screenTex,
        toneMapped: false,
      });
    } else {
      const fallbackFace = new THREE.Mesh(
        new THREE.PlaneGeometry(SCREEN_WIDTH, SCREEN_HEIGHT),
        new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false })
      );
      fallbackFace.rotation.y = -Math.PI / 2;
      fallbackFace.position.set(-0.01, axisY, 0);
      screenObj.add(fallbackFace);
    }

    // 4) Beams, Diffraction Cones & Angular Separation Arc
    chiefRay1 = createLaserRay(0xa3e635, 0.028, 0.088);
    chiefRay2 = createLaserRay(0xa3e635, 0.028, 0.088);
    root.add(chiefRay1, chiefRay2);

    cone1In = createQuadCone(0xa3e635, 0.08);
    cone2In = createQuadCone(0xa3e635, 0.08);
    cone1Out = createQuadCone(0x38bdf8, 0.11);
    cone2Out = createQuadCone(0xfbbf24, 0.11);
    root.add(cone1In, cone2In, cone1Out, cone2Out);

    opticalAxisDash = createDashedLine(
      new THREE.Vector3(SOURCE_X, axisY, 0),
      new THREE.Vector3(SCREEN_X - 0.02, axisY, 0),
      0x94a3b8,
      0.26,
      0.18,
      0.34
    );
    root.add(opticalAxisDash);

    const arcGeom = new THREE.BufferGeometry();
    arcGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(25 * 3), 3));
    angleArcLine = new THREE.Line(
      arcGeom,
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.88, toneMapped: false })
    );
    angleArcLine.renderOrder = 15;
    root.add(angleArcLine);

    angleArcLabel = createTextSprite('θ', {
      fontSize: 32,
      color: '#7dd3fc',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      scale: 0.0095,
    });
    root.add(angleArcLabel);

    // 5) Synchronized XZ-Plane 1D Cross-Section Curve Behind Screen
    graphGroup = new THREE.Group();
    graphGroup.name = 'rayleighCrossSectionGraph';
    graphGroup.position.set(SCREEN_X + GRAPH_OFFSET_X, axisY + 0.04, 0);
    graphGroup.add(buildGraphBackdrop());

    graphSumFill = createGraphFillMesh(GRAPH_SAMPLES, 0xa3e635);
    graphGroup.add(graphSumFill);

    // Individual Airy 1 (dashed cyan)
    const a1Geom = new THREE.BufferGeometry();
    a1Geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GRAPH_SAMPLES * 3), 3));
    graphAiry1Line = new THREE.Line(
      a1Geom,
      new THREE.LineDashedMaterial({
        color: 0x38bdf8,
        dashSize: 0.14,
        gapSize: 0.1,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    graphAiry1Line.renderOrder = 12;
    graphGroup.add(graphAiry1Line);

    // Individual Airy 2 (dashed amber)
    const a2Geom = new THREE.BufferGeometry();
    a2Geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GRAPH_SAMPLES * 3), 3));
    graphAiry2Line = new THREE.Line(
      a2Geom,
      new THREE.LineDashedMaterial({
        color: 0xfbbf24,
        dashSize: 0.14,
        gapSize: 0.1,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    graphAiry2Line.renderOrder = 12;
    graphGroup.add(graphAiry2Line);

    // Summed Total Intensity I(alpha) (solid bright ribbon + crisp core line)
    graphSumRibbon = createCurveRibbon(GRAPH_SAMPLES, 0.032, 0xd8ff8c, 0.94);
    graphGroup.add(graphSumRibbon);

    const sumGeom = new THREE.BufferGeometry();
    sumGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GRAPH_SAMPLES * 3), 3));
    graphSumLine = new THREE.Line(
      sumGeom,
      new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.95, toneMapped: false })
    );
    graphSumLine.renderOrder = 16;
    graphGroup.add(graphSumLine);

    // Baseline, center line & central dip marker dot
    const baseLine = createDashedLine(
      new THREE.Vector3(0, 0.015, -SCREEN_HALF_W),
      new THREE.Vector3(0, 0.015, SCREEN_HALF_W),
      0xcbd5e1,
      1,
      0,
      0.62
    );
    graphDipDropLine = createDashedLine(
      new THREE.Vector3(0, 0.018, 0),
      new THREE.Vector3(1.0, 0.018, 0),
      0x38bdf8,
      0.12,
      0.09,
      0.6
    );
    graphDipMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false })
    );
    graphDipMarker.renderOrder = 18;
    graphGroup.add(baseLine, graphDipDropLine, graphDipMarker);
    root.add(graphGroup);

    // 6) Floating Station Labels
    labelSources = createTextSprite('Twin Sources (θ)', { fontSize: 32, scale: 0.0102 });
    labelSources.position.set(SOURCE_X, axisY + 1.92, 0);
    root.add(labelSources);

    labelAperture = createTextSprite('Circular Aperture (d)', { fontSize: 32, scale: 0.0102 });
    labelAperture.position.set(APERTURE_X, axisY + 2.08, 0);
    root.add(labelAperture);

    labelScreen = createTextSprite('Viewing Screen (2D Airy)', { fontSize: 32, scale: 0.0102 });
    labelScreen.position.set(SCREEN_X, axisY + 2.66, 0);
    root.add(labelScreen);

    labelGraph = createTextSprite('I(α) = I₁ + I₂', {
      fontSize: 30,
      color: '#fde68a',
      borderColor: 'rgba(251, 191, 36, 0.45)',
      scale: 0.0098,
    });
    labelGraph.position.set(SCREEN_X + GRAPH_OFFSET_X + GRAPH_DEPTH_X * 0.5, axisY + 0.24, -SCREEN_HALF_W - 0.44);
    root.add(labelGraph);
  },

  update(params) {
    if (!root || !screenObj || !apertureObj) return;

    // ── Preset Sync Guard ────────────────────────────────────────────
    const incomingPreset = params.scenePreset || 'custom';
    const rawSep = Number(params.angularSep);
    const rawD = Number(params.apertureMm);
    const rawLam = Number(params.wavelength);

    if (lastScenePreset === null) {
      lastScenePreset = incomingPreset;
      lastPresetVals = { angularSep: rawSep, apertureMm: rawD, wavelength: rawLam };
    } else if (!isApplyingPreset && incomingPreset !== lastScenePreset) {
      lastScenePreset = incomingPreset;
      const spec = SCENE_PRESETS[incomingPreset];
      if (spec && uiRef && typeof uiRef.setParams === 'function') {
        lastPresetVals = { ...spec };
        isApplyingPreset = true;
        uiRef.setParams({ ...spec, scenePreset: incomingPreset });
        isApplyingPreset = false;
        return;
      }
      lastPresetVals = { angularSep: rawSep, apertureMm: rawD, wavelength: rawLam };
    } else if (!isApplyingPreset && incomingPreset !== 'custom' && lastPresetVals) {
      const drifted =
        Math.abs(rawSep - lastPresetVals.angularSep) > 1e-4 ||
        Math.abs(rawD - lastPresetVals.apertureMm) > 1e-4 ||
        Math.abs(rawLam - lastPresetVals.wavelength) > 1e-4;
      if (drifted && uiRef && typeof uiRef.setParams === 'function') {
        lastScenePreset = 'custom';
        lastPresetVals = { angularSep: rawSep, apertureMm: rawD, wavelength: rawLam };
        isApplyingPreset = true;
        uiRef.setParams({ scenePreset: 'custom' });
        isApplyingPreset = false;
        return;
      }
    }

    currentPresetVisual = incomingPreset;

    // ── Exact Physics Calculation ────────────────────────────────────
    const phys = solveRayleigh(rawSep, rawD, rawLam);
    const monoRgb = wavelengthToRGB(phys.lambdaNm);
    const brightRgb = brightWaveColor(monoRgb);

    // ── Update Twin Point Source Visual Style & Color ────────────────
    const isHeadlights = incomingPreset === 'headlights';
    const isStars = incomingPreset === 'stars';
    const isCustom = !isHeadlights && !isStars;

    if (carGrilleGroup) carGrilleGroup.visible = isHeadlights;
    if (starBackdropGroup) starBackdropGroup.visible = isStars;
    if (sourceCrossbar) sourceCrossbar.visible = !isStars;

    for (const grp of [source1HeadlightGroup, source2HeadlightGroup]) {
      if (grp) grp.visible = isHeadlights;
    }
    for (const sp of [source1StarSpike, source2StarSpike]) {
      if (sp) {
        sp.visible = isStars;
        sp.material.color.setHex(brightRgb.hex);
      }
    }
    for (const lab of [source1LabGroup, source2LabGroup]) {
      if (lab) lab.visible = isCustom;
    }
    for (const aura of [source1Aura, source2Aura]) {
      if (aura) aura.material.color.setHex(monoRgb.hex);
    }
    for (const spr of [source1GlowSprite, source2GlowSprite]) {
      if (spr) {
        spr.material.color.setHex(monoRgb.hex);
        const s = isStars ? 1.15 : isHeadlights ? 1.05 : 0.88;
        spr.scale.set(s, s, 1);
      }
    }
    for (const core of [source1Core, source2Core]) {
      if (core) core.material.color.setHex(0xffffff);
    }

    // ── Update Adjustable 3D Circular Aperture Diaphragm ─────────────
    const tAp = (phys.dMm - 0.5) / 4.5;
    const rHole = 0.10 + tAp * 0.80;
    updateIrisGeometry(rHole, monoRgb);
    if (irisLeverPivot) {
      irisLeverPivot.rotation.x = THREE.MathUtils.lerp(-0.68, 0.68, tAp);
    }
    drawBezelReadout(phys.dMm);

    // ── Update 3D Beams, Cones, Screen Texture & XZ Cross-Section ────
    updateBeamsAndCones(phys, rHole, monoRgb);
    drawViewingScreen(phys, monoRgb);
    updateGraph3D(phys, monoRgb, brightRgb);

    // ── Update Live Zoomed Telescope / Eye Preview ───────────────────
    if (uiRef && typeof uiRef.setImagePreview === 'function') {
      const previewTitle =
        isHeadlights ? 'Eye View · Headlights' : isStars ? 'Telescope Eyepiece' : 'Telescope / Eye View';
      uiRef.setImagePreview({
        title: previewTitle,
        badge: `Dip: ${phys.dipPct.toFixed(1)}%`,
        badgeTone: phys.previewBadgeTone,
        caption: `I(0)/I_max = ${phys.centerRatioPct.toFixed(1)}% · θ/θ_R = ${phys.ratio.toFixed(2)}× · ${phys.statusText}`,
        draw: (ctx, w, h) => drawTelescopePreview(ctx, w, h, phys, monoRgb, incomingPreset),
      });
    }

    // ── Update Lab Graph Drawer ──────────────────────────────────────
    updateLabGraph(phys, monoRgb, brightRgb);

    // ── Update HUD Equation & Metrics ────────────────────────────────
    if (uiRef && typeof uiRef.setHUD === 'function') {
      const dipText =
        phys.dipPct < 0.05
          ? '0.0% (I₀=100%)'
          : `${phys.dipPct.toFixed(1)}% (I₀=${phys.centerRatioPct.toFixed(1)}%)`;

      let note = '';
      if (phys.statusKey === 'resolved') {
        note = `Well resolved (θ > 1.12 θ_R): deep ${phys.dipPct.toFixed(1)}% central dip clearly separates both Airy disks.`;
      } else if (phys.statusKey === 'rayleigh') {
        note = `Near Rayleigh criterion (θ ≈ θ_R): central maximum of one Airy disk falls on the 1st dark ring of the other (I(0)/I_max ≈ 73.5%, 26.5% dip).`;
      } else {
        note = `Unresolved (θ < 0.92 θ_R): Airy disks overlap into a single blurred spot. Increase aperture d or decrease wavelength λ to shrink θ_R.`;
      }

      uiRef.setHUD({
        formulaLatex: '\\theta_{\\min} \\approx \\frac{1.22\\lambda}{d}',
        formulaText: 'θ_min ≈ 1.22λ / d',
        badge: { text: phys.statusText, tone: phys.badgeTone },
        metrics: [
          { label: 'Separation θ', value: `${phys.thetaMrad.toFixed(2)} mrad`, tone: 'accent' },
          { label: 'Rayleigh θ_R', value: `${phys.thetaRMrad.toFixed(3)} mrad` },
          { label: 'Ratio θ / θ_R', value: `${phys.ratio.toFixed(2)}×`, tone: phys.metricTone },
          { label: 'Central Dip', value: dipText, tone: phys.metricTone },
          { label: 'Aperture d', value: `${phys.dMm.toFixed(1)} mm` },
          { label: 'Status', value: phys.statusText, tone: phys.metricTone },
        ],
        note,
      });
    }
  },

  tick(elapsed) {
    if (!root) return;
    // Gentle celestial shimmer on binary star diffraction spikes & subtle halo pulse
    if (currentPresetVisual === 'stars') {
      if (source1StarSpike) {
        const s1 = 1.22 + 0.08 * Math.sin(elapsed * 2.7);
        source1StarSpike.scale.set(s1, s1, 1);
      }
      if (source2StarSpike) {
        const s2 = 1.22 + 0.08 * Math.sin(elapsed * 2.7 + 1.4);
        source2StarSpike.scale.set(s2, s2, 1);
      }
    }
    const pulse = 0.84 + 0.05 * Math.sin(elapsed * 3.1);
    if (source1GlowSprite) source1GlowSprite.material.opacity = pulse;
    if (source2GlowSprite) source2GlowSprite.material.opacity = pulse;
  },

  dispose(scene) {
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
      root = null;
    }
    if (screenTex) {
      screenTex.dispose();
      screenTex = null;
    }
    if (bezelTex) {
      bezelTex.dispose();
      bezelTex = null;
    }
    if (glowTex) {
      glowTex.dispose();
      glowTex = null;
    }
    if (starSpikeTex) {
      starSpikeTex.dispose();
      starSpikeTex = null;
    }
    if (starfieldTex) {
      starfieldTex.dispose();
      starfieldTex = null;
    }
    if (graphBgTex) {
      graphBgTex.dispose();
      graphBgTex = null;
    }

    screenCanvas = null;
    screenCtx = null;
    bezelCanvas = null;
    bezelCtx = null;

    sourceRig = null;
    source1Group = null;
    source2Group = null;
    source1Core = null;
    source2Core = null;
    source1Aura = null;
    source2Aura = null;
    source1GlowSprite = null;
    source2GlowSprite = null;
    source1StarSpike = null;
    source2StarSpike = null;
    source1HeadlightGroup = null;
    source2HeadlightGroup = null;
    source1LabGroup = null;
    source2LabGroup = null;
    carGrilleGroup = null;
    carGrilleBar = null;
    starBackdropGroup = null;
    sourceCrossbar = null;

    apertureObj = null;
    irisDiaphragmMesh = null;
    irisSeamLines = null;
    irisRimFront = null;
    irisRimBack = null;
    irisLeverPivot = null;
    screenObj = null;

    chiefRay1 = null;
    chiefRay2 = null;
    cone1In = null;
    cone2In = null;
    cone1Out = null;
    cone2Out = null;
    opticalAxisDash = null;
    angleArcLine = null;
    angleArcLabel = null;

    graphGroup = null;
    graphAiry1Line = null;
    graphAiry2Line = null;
    graphSumLine = null;
    graphSumRibbon = null;
    graphSumFill = null;
    graphDipMarker = null;
    graphDipDropLine = null;

    labelSources = null;
    labelAperture = null;
    labelScreen = null;
    labelGraph = null;

    lastScenePreset = null;
    lastPresetVals = null;
    isApplyingPreset = false;
    currentPresetVisual = 'headlights';
    uiRef = null;
  },
};
