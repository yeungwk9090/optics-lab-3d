import * as THREE from 'three';
import {
  wavelengthToRGB,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
} from '../utils/opticsMath.js';

// ─── Spectral Integration & Rayleigh Scattering Constants ────────────
const LAMBDA_MIN = 380;
const LAMBDA_MAX = 700;
const LAMBDA_REF = 450; // Blue reference wavelength (nm)
const TAU_0 = 0.32; // Calibrated zenith Rayleigh optical depth at 450 nm

const SPECTRUM_SAMPLES = [];
for (let nm = LAMBDA_MIN; nm <= LAMBDA_MAX; nm += 10) {
  SPECTRUM_SAMPLES.push({ nm, rgb: wavelengthToRGB(nm) });
}
const WHITE_SUM_R = SPECTRUM_SAMPLES.reduce((s, p) => s + p.rgb.r, 0) || 1;
const WHITE_SUM_G = SPECTRUM_SAMPLES.reduce((s, p) => s + p.rgb.g, 0) || 1;
const WHITE_SUM_B = SPECTRUM_SAMPLES.reduce((s, p) => s + p.rgb.b, 0) || 1;

// ─── Scene Layout Constants ──────────────────────────────────────────
const RAYLEIGH_Y = 2.25;
const TANK_HALF_LEN = 6.0; // x ∈ [-6, +6]
const TANK_LEN = TANK_HALF_LEN * 2;
const TANK_H = 3.2;
const TANK_D = 3.2;
const SUN_X = -7.45;
const SCREEN_X = 7.45;
const PARTICLE_COUNT = 420;
const BEAM_SEGMENTS = 48;

// RGB & Filters Two-Station Studio Layout
const VENN_X = -3.45;
const VENN_Y = 2.25;
const VENN_Z = -0.35;
const VENN_W = 4.7;
const VENN_H = 3.9;

const OBJ_X = 2.15;
const OBJ_Y = 2.05;
const FILTER_X = 4.35;
const OBS_X = 6.25;
const SOURCE_X = 0.15;

// ─── RGB Colour Lookup Tables ────────────────────────────────────────
const OBJECT_SPECS = {
  white: { label: 'White Card', short: 'White', rgb: [1, 1, 1] },
  yellow: { label: 'Yellow Banana', short: 'Yellow', rgb: [1, 1, 0] },
  red: { label: 'Red Apple', short: 'Red', rgb: [1, 0, 0] },
  green: { label: 'Green Leaf', short: 'Green', rgb: [0, 1, 0] },
  cyan: { label: 'Cyan Sphere', short: 'Cyan', rgb: [0, 1, 1] },
};

const FILTER_SPECS = {
  none: { label: 'None (Clear)', short: 'None', rgb: [1, 1, 1], hex: 0xcbd5e1 },
  red: { label: 'Red Filter', short: 'Red', rgb: [1, 0, 0], hex: 0xef4444 },
  green: { label: 'Green Filter', short: 'Green', rgb: [0, 1, 0], hex: 0x22c55e },
  blue: { label: 'Blue Filter', short: 'Blue', rgb: [0, 0, 1], hex: 0x3b82f6 },
  yellow: { label: 'Yellow Filter', short: 'Yellow', rgb: [1, 1, 0], hex: 0xfacc15 },
  cyan: { label: 'Cyan Filter', short: 'Cyan', rgb: [0, 1, 1], hex: 0x22d3ee },
  magenta: { label: 'Magenta Filter', short: 'Magenta', rgb: [1, 0, 1], hex: 0xe879f9 },
};

// ─── Module Runtime State ────────────────────────────────────────────
let rootGroup = null;
let uiBridge = null;
let managedTextures = [];
let activeMode = 'rayleighSky';
let latestParams = null;

// Mode 1: Rayleigh Sky & Sunset references
let rayleighGroup = null;
let sunCoreMesh = null;
let sunCoronaInner = null;
let sunCoronaOuter = null;
let sunBurstSprite = null;
let entrySunRay = null;
let exitSunRay = null;
let beamCoreMesh = null;
let beamGlowMesh = null;
let haloInnerMesh = null;
let haloOuterMesh = null;
let haloSprites = [];
let scatterRaylets = [];
let particlePoints = null;
let particleBase = null;
let screenDiscMat = null;
let screenHaloSprite = null;
let screenRingMat = null;
let depthBarFill = null;
let depthBarMat = null;
let rayleighStatusLabel = null;
let rayleighDepthLabel = null;

// Mode 2: RGB Additive Mixing & CMY Filter references
let rgbGroup = null;
let vennCanvas = null;
let vennCtx = null;
let vennTexture = null;
let vennSpotMeshes = [];
let vennConeMeshes = [];
let sourceLedMats = [];
let incChannelRays = [];
let reflChannelRays = [];
let transChannelRays = [];
let absorbMarksObj = [];
let absorbMarksFilter = [];
let objectPivot = null;
let objectModels = {};
let objectPrimaryMats = [];
let filterGlassGroup = null;
let filterGlassMat = null;
let filterFrameMat = null;
let filterRimMat = null;
let obsCanvas = null;
let obsCtx = null;
let obsTexture = null;
let rgbObjectLabel = null;
let rgbFilterLabel = null;
let rgbSeenLabel = null;

// ─── Pure Physics & Colour Helpers ───────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rgbToHex(r, g, b) {
  const ri = Math.round(clamp(r, 0, 1) * 255);
  const gi = Math.round(clamp(g, 0, 1) * 255);
  const bi = Math.round(clamp(b, 0, 1) * 255);
  return (ri << 16) | (gi << 8) | bi;
}

function rgbToCss(r, g, b, alpha = 1) {
  const ri = Math.round(clamp(r, 0, 1) * 255);
  const gi = Math.round(clamp(g, 0, 1) * 255);
  const bi = Math.round(clamp(b, 0, 1) * 255);
  return alpha >= 1 ? `rgb(${ri}, ${gi}, ${bi})` : `rgba(${ri}, ${gi}, ${bi}, ${alpha})`;
}

/**
 * Exact Beer-Lambert Rayleigh transmittance T(λ) = exp(-τ₀ * (450 / λ)^4 * L).
 */
function rayleighTransmittance(lambdaNm, pathDepth) {
  const ratio = LAMBDA_REF / Math.max(300, lambdaNm);
  const ratio4 = ratio * ratio * ratio * ratio;
  return Math.exp(-TAU_0 * ratio4 * Math.max(0, pathDepth));
}

/**
 * Normalized Rayleigh scattering factor (450 / λ)^4.
 */
function rayleighScatterFactor(lambdaNm) {
  const ratio = LAMBDA_REF / Math.max(300, lambdaNm);
  return ratio * ratio * ratio * ratio;
}

/**
 * Integrate transmitted white-light RGB after travelling through optical path depth L.
 * Normalizes luminance gently so the Sunset Sun remains luminous fiery orange-red rather than dim brown.
 */
function computeTransmittedRGB(pathDepth) {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  for (let i = 0; i < SPECTRUM_SAMPLES.length; i += 1) {
    const { nm, rgb } = SPECTRUM_SAMPLES[i];
    const T = rayleighTransmittance(nm, pathDepth);
    accR += T * rgb.r;
    accG += T * rgb.g;
    accB += T * rgb.b;
  }
  const linR = accR / WHITE_SUM_R;
  const linG = accG / WHITE_SUM_G;
  const linB = accB / WHITE_SUM_B;

  // Keep perceptual hue exact while preserving luminous sun intensity
  const peak = Math.max(linR, linG, linB, 1e-5);
  const lumBoost = Math.pow(peak, 0.24) / peak;
  const r = clamp(Math.pow(clamp(linR * lumBoost, 0, 1), 0.92), 0, 1);
  const g = clamp(Math.pow(clamp(linG * lumBoost, 0, 1), 1.02), 0, 1);
  const b = clamp(Math.pow(clamp(linB * lumBoost, 0, 1), 1.08), 0, 1);

  return {
    r,
    g,
    b,
    linR,
    linG,
    linB,
    hex: rgbToHex(r, g, b),
    css: rgbToCss(r, g, b),
    intensity: clamp((linR + linG + linB) / 3, 0, 1),
  };
}

/**
 * Integrate locally side-scattered Rayleigh light RGB at local optical depth L_local.
 * Differential scattering per unit length: dI_scat(λ) ∝ τ₀ (450/λ)^4 * T(λ, L_local).
 */
function computeLocalScatteredRGB(localDepth) {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  let totalScat = 0;
  for (let i = 0; i < SPECTRUM_SAMPLES.length; i += 1) {
    const { nm, rgb } = SPECTRUM_SAMPLES[i];
    const scat = TAU_0 * rayleighScatterFactor(nm) * rayleighTransmittance(nm, localDepth);
    accR += scat * rgb.r;
    accG += scat * rgb.g;
    accB += scat * rgb.b;
    totalScat += scat;
  }
  const rawR = accR / WHITE_SUM_R;
  const rawG = accG / WHITE_SUM_G;
  const rawB = accB / WHITE_SUM_B;
  const peak = Math.max(rawR, rawG, rawB, 1e-5);

  // Preserve crisp Rayleigh azure sky chromaticity while tracking attenuation strength
  const r = clamp(Math.pow(rawR / peak, 1.06), 0, 1);
  const g = clamp(Math.pow(rawG / peak, 0.96), 0, 1);
  const b = clamp(Math.pow(rawB / peak, 0.85), 0, 1);
  const strength = clamp(totalScat / (SPECTRUM_SAMPLES.length * 0.25), 0.08, 1.0);

  return {
    r,
    g,
    b,
    strength,
    hex: rgbToHex(r, g, b),
    css: rgbToCss(r, g, b),
  };
}

/**
 * Compute overhead sky swatch color: pure Rayleigh single-scattering overhead,
 * deepening gracefully toward rich twilight blue as solar path depth increases.
 */
function computeOverheadSkyRGB(pathDepth) {
  // Overhead sky light undergoes single Rayleigh scattering from sunlight entering upper atmosphere
  const zenithDepth = 0.22 * pathDepth;
  const scat = computeLocalScatteredRGB(zenithDepth);
  // Subtle deepening from bright midday sky-blue toward richer sunset cobalt
  const t = clamp((pathDepth - 1.0) / 9.0, 0, 1);
  const topR = clamp(scat.r * (0.58 - 0.26 * t), 0, 1);
  const topG = clamp(scat.g * (0.82 - 0.28 * t), 0, 1);
  const topB = clamp(scat.b * (1.0 - 0.14 * t), 0, 1);
  const midR = clamp(scat.r * (0.76 - 0.22 * t) + 0.08 * (1 - t), 0, 1);
  const midG = clamp(scat.g * (0.94 - 0.2 * t) + 0.1 * (1 - t), 0, 1);
  const midB = clamp(scat.b * (1.0 - 0.08 * t), 0, 1);

  return {
    topCss: rgbToCss(topR, topG, topB),
    midCss: rgbToCss(midR, midG, midB),
    hex: rgbToHex(midR, midG, midB),
    css: rgbToCss(midR, midG, midB),
  };
}

function describeSunColour(pathDepth) {
  if (pathDepth <= 2.0) return 'Pure White (Noon)';
  if (pathDepth <= 4.0) return 'Warm Cream';
  if (pathDepth <= 6.2) return 'Golden Yellow';
  if (pathDepth <= 8.2) return 'Sunset Orange';
  return 'Fiery Crimson-Red';
}

function rgbTripletName(r, g, b) {
  const key = `${r ? 1 : 0}${g ? 1 : 0}${b ? 1 : 0}`;
  switch (key) {
    case '111':
      return 'White';
    case '110':
      return 'Yellow';
    case '011':
      return 'Cyan';
    case '101':
      return 'Magenta';
    case '100':
      return 'Red';
    case '010':
      return 'Green';
    case '001':
      return 'Blue';
    default:
      return 'Black';
  }
}

function rgbTripletDisplayHex(r, g, b) {
  const key = `${r ? 1 : 0}${g ? 1 : 0}${b ? 1 : 0}`;
  switch (key) {
    case '111':
      return 0xf8fafc;
    case '110':
      return 0xfde047;
    case '011':
      return 0x22d3ee;
    case '101':
      return 0xf472b6;
    case '100':
      return 0xf43f5e;
    case '010':
      return 0x22c55e;
    case '001':
      return 0x3b82f6;
    default:
      return 0x0b0e15;
  }
}

function rgbTripletCss(r, g, b) {
  const hex = rgbTripletDisplayHex(r, g, b);
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function activeChannelText(r, g, b) {
  const list = [];
  if (r) list.push('R');
  if (g) list.push('G');
  if (b) list.push('B');
  return list.length > 0 ? list.join(' + ') : 'None (0/3)';
}

// ─── Procedural Textures & Geometry Builders ─────────────────────────
function trackTexture(tex) {
  managedTextures.push(tex);
  return tex;
}

function createRadialGlowTexture(innerColor, midColor, outerColor = 'rgba(0, 0, 0, 0)') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.32, midColor);
  grad.addColorStop(0.72, outerColor);
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return trackTexture(tex);
}

function createSunburstTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  ctx.translate(cx, cx);
  for (let i = 0; i < 12; i += 1) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 6);
    const len = i % 2 === 0 ? cx * 0.96 : cx * 0.72;
    const grad = ctx.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0.0, 'rgba(255, 253, 240, 0.72)');
    grad.addColorStop(0.45, 'rgba(254, 240, 178, 0.22)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return trackTexture(tex);
}

function createSparkleParticleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(224, 242, 254, 0.85)');
  grad.addColorStop(0.65, 'rgba(125, 211, 252, 0.25)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return trackTexture(tex);
}

function createSpotConeAlphaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Opaque grayscale gradient so Three.js alphaMap (green channel) fades cleanly
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 64, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, 'rgb(230, 230, 230)');
  grad.addColorStop(0.35, 'rgb(112, 112, 112)');
  grad.addColorStop(0.82, 'rgb(34, 34, 34)');
  grad.addColorStop(1.0, 'rgb(0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return trackTexture(tex);
}

function replaceSprite(parent, oldSprite, text, pos, opts = {}) {
  if (oldSprite) {
    parent.remove(oldSprite);
    disposeObject3D(oldSprite);
  }
  const sp = createTextSprite(text, opts);
  sp.position.copy(pos);
  parent.add(sp);
  return sp;
}

/**
 * Create a smooth 3D sculpted banana BufferGeometry along a gentle crescent arc.
 */
function createBananaGeometry() {
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(-0.62, 0.56, 0.0),
    new THREE.Vector3(-0.54, -0.34, 0.04),
    new THREE.Vector3(0.24, -0.58, -0.04),
    new THREE.Vector3(0.76, -0.14, 0.0)
  );
  const segs = 28;
  const radial = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  const frames = curve.computeFrenetFrames(segs, false);
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Taper smoothly toward both tips, plump through the belly
    const taper = Math.sin(Math.PI * clamp(t, 0.002, 0.998));
    const rBase = 0.03 + 0.21 * Math.pow(taper, 0.58);

    for (let j = 0; j <= radial; j += 1) {
      const ang = (j / radial) * Math.PI * 2;
      // Subtle 5-ribbed banana ridge contour
      const ridge = 1 + 0.055 * Math.cos(5 * ang);
      const r = rBase * ridge;
      const cx = Math.cos(ang) * r;
      const cy = Math.sin(ang) * r;
      positions.push(
        p.x + N.x * cx + B.x * cy,
        p.y + N.y * cx + B.y * cy,
        p.z + N.z * cx + B.z * cy
      );
      uvs.push(j / radial, t);
    }
  }

  const row = radial + 1;
  for (let i = 0; i < segs; i += 1) {
    for (let j = 0; j < radial; j += 1) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + (j + 1);
      const d = i * row + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Create a smooth 3D sculpted apple LatheGeometry with realistic top and bottom dimples.
 */
function createAppleGeometry() {
  const pts = [
    new THREE.Vector2(0.0, -0.52),
    new THREE.Vector2(0.16, -0.62),
    new THREE.Vector2(0.40, -0.58),
    new THREE.Vector2(0.60, -0.36),
    new THREE.Vector2(0.70, -0.02),
    new THREE.Vector2(0.68, 0.30),
    new THREE.Vector2(0.54, 0.54),
    new THREE.Vector2(0.32, 0.64),
    new THREE.Vector2(0.14, 0.58),
    new THREE.Vector2(0.0, 0.44),
  ];
  return new THREE.LatheGeometry(pts, 36);
}

/**
 * Create a sculpted 3D botanical leaf ExtrudeGeometry.
 */
function createLeafGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.74);
  shape.bezierCurveTo(0.54, -0.44, 0.64, 0.24, 0.0, 0.84);
  shape.bezierCurveTo(-0.64, 0.24, -0.54, -0.44, 0, -0.74);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.028,
    bevelSegments: 3,
    curveSegments: 24,
  });
  geom.center();
  return geom;
}

/**
 * Create a sleek cylindrical 3D theatre/lab spotlight fixture aimed from `origin` toward `target`.
 */
function createTheatreSpotlight(origin, target, accentHex) {
  const group = new THREE.Group();
  group.position.copy(origin);

  const housingGroup = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.72,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.35,
    metalness: 0.8,
  });

  // Barrel oriented along +Z before lookAt
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.16, 0.56, 20), bodyMat);
  barrel.rotation.x = Math.PI / 2;
  housingGroup.add(barrel);

  // Cooling fin rings
  for (let i = -1; i <= 1; i += 1) {
    const fin = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.016, 8, 20), trimMat);
    fin.position.z = i * 0.11 - 0.05;
    housingGroup.add(fin);
  }

  // Front bezel hood
  const hood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.20, 0.14, 20, 1, true),
    bodyMat
  );
  hood.rotation.x = Math.PI / 2;
  hood.position.z = 0.33;
  housingGroup.add(hood);

  // Glowing front Fresnel lens disc
  const lensMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    toneMapped: false,
    fog: false,
  });
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.185, 24), lensMat);
  lens.position.z = 0.285;
  housingGroup.add(lens);

  // Aim in local coordinates relative to spotlight origin
  housingGroup.lookAt(target.clone().sub(origin));
  group.add(housingGroup);

  // Small overhead mounting stem
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.44, 10), trimMat);
  stem.position.set(0, 0.28, 0);
  group.add(stem);

  return { group, lensMat };
}

/**
 * Create a glowing volumetric spotlight cone connecting `origin` to `target`.
 */
function createSpotlightCone(origin, target, hexColor, endRadius, coneAlphaTex) {
  const dir = new THREE.Vector3().subVectors(target, origin);
  const len = dir.length();
  const geom = new THREE.CylinderGeometry(0.16, endRadius, len, 28, 1, true);
  const mat = new THREE.MeshBasicMaterial({
    color: hexColor,
    alphaMap: coneAlphaTex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(origin).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
  mesh.renderOrder = 6;
  return mesh;
}

/**
 * Create a tiny glowing "×" absorption marker shown when an object or filter blocks a channel.
 */
function createAbsorbCross(colorHex) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.92,
    toneMapped: false,
    fog: false,
  });
  const barA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.036, 0.036), mat);
  barA.rotation.z = Math.PI / 4;
  const barB = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.036, 0.036), mat);
  barB.rotation.z = -Math.PI / 4;
  g.add(barA, barB);
  g.visible = false;
  return g;
}

// ─── Build Mode 1: Rayleigh Sky & Sunset ─────────────────────────────
function buildRayleighScene() {
  rayleighGroup = new THREE.Group();
  rayleighGroup.name = 'rayleighSkyGroup';

  // Sleek dark laboratory base plinth under the atmospheric column
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.65,
    metalness: 0.35,
  });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(TANK_LEN + 0.8, 0.28, TANK_D + 0.6), plinthMat);
  plinth.position.set(0, RAYLEIGH_Y - TANK_H / 2 - 0.22, 0);
  rayleighGroup.add(plinth);

  const plinthEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK_LEN + 0.8, 0.28, TANK_D + 0.6)),
    new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.55 })
  );
  plinthEdge.position.copy(plinth.position);
  rayleighGroup.add(plinthEdge);

  // Dynamic optical path depth progress bar along the front of the plinth
  const barY = RAYLEIGH_Y - TANK_H / 2 - 0.22;
  const barZ = (TANK_D + 0.6) / 2 + 0.03;
  const barBg = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK_LEN, 0.10),
    new THREE.MeshBasicMaterial({ color: 0x1e293b })
  );
  barBg.position.set(0, barY, barZ);
  rayleighGroup.add(barBg);

  depthBarMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    toneMapped: false,
    fog: false,
  });
  depthBarFill = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.095), depthBarMat);
  depthBarFill.position.set(-TANK_HALF_LEN, barY, barZ + 0.01);
  rayleighGroup.add(depthBarFill);

  // ── Radiant White Sun Emitter (Left, x = -7.45) ───────────────────
  const sunGroup = new THREE.Group();
  sunGroup.position.set(SUN_X, RAYLEIGH_Y, 0);

  sunCoreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.54, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xfffef5, toneMapped: false, fog: false })
  );
  sunGroup.add(sunCoreMesh);

  const sunInnerTex = createRadialGlowTexture(
    'rgba(255, 255, 255, 0.96)',
    'rgba(254, 249, 195, 0.58)',
    'rgba(253, 224, 71, 0.14)'
  );
  sunCoronaInner = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sunInnerTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sunCoronaInner.scale.set(2.5, 2.5, 1);
  sunGroup.add(sunCoronaInner);

  const sunOuterTex = createRadialGlowTexture(
    'rgba(255, 251, 235, 0.45)',
    'rgba(186, 230, 253, 0.18)',
    'rgba(56, 189, 248, 0.04)'
  );
  sunCoronaOuter = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sunOuterTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sunCoronaOuter.scale.set(4.2, 4.2, 1);
  sunGroup.add(sunCoronaOuter);

  sunBurstSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: createSunburstTexture(),
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sunBurstSprite.scale.set(3.2, 3.2, 1);
  sunGroup.add(sunBurstSprite);

  rayleighGroup.add(sunGroup);

  const sunLabel = createTextSprite('White Sunlight', {
    fontSize: 24,
    color: '#fef9c3',
    bg: 'rgba(15, 23, 42, 0.80)',
    borderColor: 'rgba(254, 240, 138, 0.42)',
    scale: 0.0086,
  });
  sunLabel.position.set(SUN_X, RAYLEIGH_Y + 1.55, 0);
  rayleighGroup.add(sunLabel);

  // Incoming & exiting laser rays outside the atmospheric column
  entrySunRay = createLaserRay(0xfffef5, 0.16, 0.36);
  entrySunRay.setEndpoints(
    new THREE.Vector3(SUN_X + 0.45, RAYLEIGH_Y, 0),
    new THREE.Vector3(-TANK_HALF_LEN, RAYLEIGH_Y, 0),
    1.0,
    0xfffef5
  );
  rayleighGroup.add(entrySunRay);

  exitSunRay = createLaserRay(0xfb923c, 0.15, 0.35);
  rayleighGroup.add(exitSunRay);

  // ── Translucent 3D Atmospheric Scattering Tank (x ∈ [-6, +6]) ─────
  const tankGeom = new THREE.BoxGeometry(TANK_LEN, TANK_H, TANK_D);
  const tankGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.02,
    transmission: 0.62,
    transparent: true,
    opacity: 0.14,
    ior: 1.46,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const tankMesh = new THREE.Mesh(tankGeom, tankGlassMat);
  tankMesh.position.set(0, RAYLEIGH_Y, 0);
  tankMesh.renderOrder = 2;
  rayleighGroup.add(tankMesh);

  const tankEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(tankGeom),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.48 })
  );
  tankEdges.position.set(0, RAYLEIGH_Y, 0);
  rayleighGroup.add(tankEdges);

  // Entry & exit optical aperture collars at x = ±6
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.38,
    metalness: 0.78,
  });
  for (const sideX of [-TANK_HALF_LEN, TANK_HALF_LEN]) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.055, 12, 32), collarMat);
    collar.rotation.y = Math.PI / 2;
    collar.position.set(sideX, RAYLEIGH_Y, 0);
    rayleighGroup.add(collar);
  }

  // ── Vertex-Colored Continuous Transmitted Beam Inside Tank ────────
  const buildAxialTube = (radius, opacity, additive = false) => {
    const geom = new THREE.CylinderGeometry(radius, radius, TANK_LEN, 20, BEAM_SEGMENTS, true);
    geom.rotateZ(-Math.PI / 2); // Align along X ∈ [-6, +6]
    const count = geom.attributes.position.count;
    geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !additive,
      side: THREE.DoubleSide,
      toneMapped: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(0, RAYLEIGH_Y, 0);
    mesh.renderOrder = additive ? 5 : 4;
    return mesh;
  };

  beamCoreMesh = buildAxialTube(0.21, 0.96, false);
  beamGlowMesh = buildAxialTube(0.52, 0.36, true);
  rayleighGroup.add(beamGlowMesh, beamCoreMesh);

  // ── Volumetric Sky-Blue Side-Scattered Halo Inside Tank (±Y, ±Z) ──
  haloInnerMesh = buildAxialTube(1.02, 0.16, true);
  haloOuterMesh = buildAxialTube(1.44, 0.09, true);
  haloInnerMesh.renderOrder = 3;
  haloOuterMesh.renderOrder = 3;
  rayleighGroup.add(haloOuterMesh, haloInnerMesh);

  // Soft additive atmospheric glow puffs along the column
  const haloTex = createRadialGlowTexture(
    'rgba(255, 255, 255, 0.72)',
    'rgba(186, 230, 253, 0.32)',
    'rgba(56, 189, 248, 0.05)'
  );
  haloSprites = [];
  const puffCount = 11;
  for (let i = 0; i < puffCount; i += 1) {
    const u = (i + 0.5) / puffCount;
    const x = -TANK_HALF_LEN + u * TANK_LEN;
    const spMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(spMat);
    sp.position.set(x, RAYLEIGH_Y, 0);
    sp.scale.set(2.9, 3.1, 1);
    sp.renderOrder = 3;
    sp.userData = { u, baseScaleY: 3.1 };
    rayleighGroup.add(sp);
    haloSprites.push(sp);
  }

  // ── Side-Scattered Rayleigh Raylets (±Y, ±Z directions) ───────────
  const tipGeom = new THREE.ConeGeometry(0.068, 0.19, 10);
  const dirs = [
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(0, 0.65, 0.76).normalize(),
    new THREE.Vector3(0, -0.65, -0.76).normalize(),
  ];
  const stations = [-4.6, -2.4, -0.2, 2.0, 4.2];
  scatterRaylets = [];
  for (let s = 0; s < stations.length; s += 1) {
    const x = stations[s];
    const u = (x + TANK_HALF_LEN) / TANK_LEN;
    for (let d = 0; d < dirs.length; d += 1) {
      const dir = dirs[d];
      const ray = createLaserRay(0x38bdf8, 0.022, 0.065);
      const tipMat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
        fog: false,
      });
      const tip = new THREE.Mesh(tipGeom, tipMat);
      tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      rayleighGroup.add(ray, tip);
      scatterRaylets.push({ x, u, dir, ray, tip, tipMat, phase: s * 0.9 + d * 1.4 });
    }
  }

  // ── Suspended Sparkling Atmospheric Scattering Particles ──────────
  const pPos = new Float32Array(PARTICLE_COUNT * 3);
  const pCol = new Float32Array(PARTICLE_COUNT * 3);
  particleBase = [];
  // Deterministic seeded pseudo-random layout so particles distribute evenly
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const x = -TANK_HALF_LEN + 0.25 + rand() * (TANK_LEN - 0.5);
    // Concentrate slightly more particles around the illuminated beam cylinder
    const radialBias = Math.pow(rand(), 0.72);
    const angle = rand() * Math.PI * 2;
    const maxR = Math.min(TANK_H, TANK_D) * 0.46;
    const r = radialBias * maxR;
    const y = RAYLEIGH_Y + Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const u = (x + TANK_HALF_LEN) / TANK_LEN;
    pPos[i * 3] = x;
    pPos[i * 3 + 1] = y;
    pPos[i * 3 + 2] = z;
    pCol[i * 3] = 0.4;
    pCol[i * 3 + 1] = 0.8;
    pCol[i * 3 + 2] = 1.0;
    particleBase.push({
      x,
      y,
      z,
      u,
      rNorm: r / maxR,
      speed: 0.7 + rand() * 1.4,
      phase: rand() * Math.PI * 2,
      amp: 0.05 + rand() * 0.08,
    });
  }
  const pGeom = new THREE.BufferGeometry();
  pGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeom.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.22,
    map: createSparkleParticleTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
    fog: false,
  });
  particlePoints = new THREE.Points(pGeom, pMat);
  particlePoints.renderOrder = 6;
  rayleighGroup.add(particlePoints);

  // ── Horizon Viewing Screen (Right, x = +7.45) ─────────────────────
  const screenGroup = new THREE.Group();
  screenGroup.position.set(SCREEN_X, RAYLEIGH_Y, 0);
  // Positive Y rotation turns the -X screen face smoothly toward +Z camera for 3D & 2D clarity
  screenGroup.rotation.y = Math.PI * 0.26;

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.45,
    metalness: 0.65,
  });
  const screenBacking = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 2.5), frameMat);
  screenGroup.add(screenBacking);

  const screenFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.26, 2.46),
    new THREE.MeshBasicMaterial({ color: 0x090f1d })
  );
  screenFace.rotation.y = -Math.PI / 2;
  screenFace.position.x = -0.075;
  screenGroup.add(screenFace);

  screenDiscMat = new THREE.MeshBasicMaterial({
    color: 0xfb923c,
    toneMapped: false,
    fog: false,
  });
  const screenDisc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 36), screenDiscMat);
  screenDisc.rotation.y = -Math.PI / 2;
  screenDisc.position.x = -0.085;
  screenGroup.add(screenDisc);

  screenRingMat = new THREE.MeshBasicMaterial({
    color: 0xfdba74,
    transparent: true,
    opacity: 0.65,
    toneMapped: false,
    fog: false,
  });
  const screenRing = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.72, 36), screenRingMat);
  screenRing.rotation.y = -Math.PI / 2;
  screenRing.position.x = -0.086;
  screenGroup.add(screenRing);

  // Screen support post & base foot
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.72, 14), frameMat);
  post.position.set(0, -1.66, 0);
  screenGroup.add(post);

  const postFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.12, 24), frameMat);
  postFoot.position.set(0, -2.02, 0);
  screenGroup.add(postFoot);

  rayleighGroup.add(screenGroup);

  // Omnidirectional glowing transmitted solar halo right in front of the screen center (crisp in 2D & 3D!)
  const discGlowTex = createRadialGlowTexture(
    'rgba(255, 255, 255, 0.92)',
    'rgba(255, 255, 255, 0.42)',
    'rgba(255, 255, 255, 0.05)'
  );
  screenHaloSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: discGlowTex,
      color: 0xfb923c,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  screenHaloSprite.position.set(SCREEN_X - 0.14, RAYLEIGH_Y, 0.14);
  screenHaloSprite.scale.set(2.3, 2.3, 1);
  screenHaloSprite.renderOrder = 7;
  rayleighGroup.add(screenHaloSprite);

  // Static pedagogical annotations
  const skyNote = createTextSprite('↑ Blue Light Scattered Sideways (Why Sky is Blue)', {
    fontSize: 23,
    color: '#7dd3fc',
    bg: 'rgba(8, 20, 40, 0.84)',
    borderColor: 'rgba(56, 189, 248, 0.45)',
    scale: 0.0086,
  });
  skyNote.position.set(0, RAYLEIGH_Y + TANK_H / 2 + 0.62, 0);
  rayleighGroup.add(skyNote);

  const horizonTitle = createTextSprite('Horizon Screen', {
    fontSize: 24,
    color: '#fed7aa',
    bg: 'rgba(15, 23, 42, 0.82)',
    borderColor: 'rgba(251, 146, 60, 0.42)',
    scale: 0.0086,
  });
  horizonTitle.position.set(SCREEN_X, RAYLEIGH_Y + 1.72, 0);
  rayleighGroup.add(horizonTitle);

  rootGroup.add(rayleighGroup);
}

// ─── Build Mode 2: RGB Additive Mixing & CMY Filter Absorption ───────
function buildRgbFiltersScene() {
  rgbGroup = new THREE.Group();
  rgbGroup.name = 'rgbFiltersGroup';

  // Sleek dark studio stage floor beneath both stations
  const stageMat = new THREE.MeshStandardMaterial({
    color: 0x0d1526,
    roughness: 0.72,
    metalness: 0.25,
  });
  const stageBase = new THREE.Mesh(new THREE.BoxGeometry(14.6, 0.22, 4.6), stageMat);
  stageBase.position.set(0.2, 0.05, 0);
  rgbGroup.add(stageBase);

  const stageEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(14.6, 0.22, 4.6)),
    new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.5 })
  );
  stageEdge.position.copy(stageBase.position);
  rgbGroup.add(stageEdge);

  // ── STATION 1 (Left): Three 3D Theatre Spotlights + White Venn Screen ──
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.4,
    metalness: 0.75,
  });
  const trussBar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.6, 12), trussMat);
  trussBar.rotation.z = Math.PI / 2;
  trussBar.position.set(VENN_X, 5.15, 1.45);
  rgbGroup.add(trussBar);

  // Framed White Additive Projection Screen
  const vennFrame = new THREE.Mesh(
    new THREE.BoxGeometry(VENN_W + 0.26, VENN_H + 0.26, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 })
  );
  vennFrame.position.set(VENN_X, VENN_Y, VENN_Z - 0.11);
  rgbGroup.add(vennFrame);

  vennCanvas = document.createElement('canvas');
  vennCanvas.width = 512;
  vennCanvas.height = 424;
  vennCtx = vennCanvas.getContext('2d');
  vennTexture = trackTexture(new THREE.CanvasTexture(vennCanvas));
  vennTexture.colorSpace = THREE.SRGBColorSpace;
  vennTexture.minFilter = THREE.LinearFilter;

  const vennPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(VENN_W, VENN_H),
    new THREE.MeshBasicMaterial({ map: vennTexture, toneMapped: false, fog: false })
  );
  vennPlane.position.set(VENN_X, VENN_Y, VENN_Z);
  rgbGroup.add(vennPlane);

  // Three Theatre Spotlights (R, G, B) aimed cleanly onto the Venn screen overlap circles
  const coneAlphaTex = createSpotConeAlphaTexture();
  const spotConfigs = [
    {
      hex: 0xff2b2b,
      origin: new THREE.Vector3(VENN_X - 1.55, 4.72, 1.45),
      target: new THREE.Vector3(VENN_X - 0.72, VENN_Y + 0.48, VENN_Z + 0.02),
    },
    {
      hex: 0x22eb55,
      origin: new THREE.Vector3(VENN_X + 1.55, 4.72, 1.45),
      target: new THREE.Vector3(VENN_X + 0.72, VENN_Y + 0.48, VENN_Z + 0.02),
    },
    {
      hex: 0x2b7fff,
      origin: new THREE.Vector3(VENN_X, 4.72, 1.65),
      target: new THREE.Vector3(VENN_X, VENN_Y - 0.56, VENN_Z + 0.02),
    },
  ];

  vennSpotMeshes = [];
  vennConeMeshes = [];
  for (const cfg of spotConfigs) {
    const spot = createTheatreSpotlight(cfg.origin, cfg.target, cfg.hex);
    rgbGroup.add(spot.group);
    vennSpotMeshes.push(spot);

    const cone = createSpotlightCone(cfg.origin, cfg.target, cfg.hex, 1.12, coneAlphaTex);
    rgbGroup.add(cone);
    vennConeMeshes.push(cone);
  }

  const vennLabel = createTextSprite('RGB Additive Mixing Screen', {
    fontSize: 23,
    color: '#e2e8f0',
    bg: 'rgba(15, 23, 42, 0.84)',
    borderColor: 'rgba(148, 163, 184, 0.4)',
    scale: 0.0085,
  });
  vennLabel.position.set(VENN_X, 5.55, 0.5);
  rgbGroup.add(vennLabel);

  // ── STATION 2 (Right): RGB Emitter → 3D Object → Filter → Observer ──
  // Compact 3-channel RGB Studio Lamp Housing at x = SOURCE_X
  const lampGroup = new THREE.Group();
  lampGroup.position.set(SOURCE_X, OBJ_Y, 0);

  const lampBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 1.24, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.7 })
  );
  lampGroup.add(lampBody);

  const lampStand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.08, 1.28, 14),
    trussMat
  );
  lampStand.position.set(0, -1.26, 0);
  lampGroup.add(lampStand);

  const chanHexes = [0xff2b2b, 0x22e555, 0x2e7bff];
  const chanYOffsets = [0.30, 0.0, -0.30];
  sourceLedMats = [];
  for (let i = 0; i < 3; i += 1) {
    const ledMat = new THREE.MeshBasicMaterial({
      color: chanHexes[i],
      toneMapped: false,
      fog: false,
    });
    const led = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), ledMat);
    led.rotation.y = Math.PI / 2;
    led.position.set(0.24, chanYOffsets[i], 0);
    lampGroup.add(led);
    sourceLedMats.push(ledMat);
  }
  rgbGroup.add(lampGroup);

  const lampLabel = createTextSprite('RGB Source', {
    fontSize: 22,
    color: '#cbd5e1',
    bg: 'rgba(15, 23, 42, 0.80)',
    borderColor: 'rgba(148, 163, 184, 0.35)',
    scale: 0.0082,
  });
  lampLabel.position.set(SOURCE_X, OBJ_Y + 1.05, 0);
  rgbGroup.add(lampLabel);

  // Three channel ray bundles: Incident (Source→Obj), Reflected (Obj→Filter), Transmitted (Filter→Observer)
  incChannelRays = [];
  reflChannelRays = [];
  transChannelRays = [];
  absorbMarksObj = [];
  absorbMarksFilter = [];

  for (let i = 0; i < 3; i += 1) {
    const rInc = createLaserRay(chanHexes[i], 0.036, 0.095);
    const rRefl = createLaserRay(chanHexes[i], 0.036, 0.095);
    const rTrans = createLaserRay(chanHexes[i], 0.038, 0.105);
    rgbGroup.add(rInc, rRefl, rTrans);
    incChannelRays.push(rInc);
    reflChannelRays.push(rRefl);
    transChannelRays.push(rTrans);

    const mObj = createAbsorbCross(chanHexes[i]);
    mObj.position.set(OBJ_X - 0.72, OBJ_Y + chanYOffsets[i], 0.25);
    rgbGroup.add(mObj);
    absorbMarksObj.push(mObj);

    const mFlt = createAbsorbCross(chanHexes[i]);
    mFlt.position.set(FILTER_X - 0.12, OBJ_Y + chanYOffsets[i], 0.25);
    rgbGroup.add(mFlt);
    absorbMarksFilter.push(mFlt);
  }

  // ── Turntable Pedestal + 5 Interactive Sculpted 3D Objects ─────────
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.78, 0.24, 32),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.72 })
  );
  pedestal.position.set(OBJ_X, 0.30, 0);
  rgbGroup.add(pedestal);

  const pedRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.69, 0.02, 10, 36),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 })
  );
  pedRim.rotation.x = Math.PI / 2;
  pedRim.position.set(OBJ_X, 0.42, 0);
  rgbGroup.add(pedRim);

  const pedStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.12, 0.92, 16),
    trussMat
  );
  pedStem.position.set(OBJ_X, 0.87, 0);
  rgbGroup.add(pedStem);

  const pedCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.12, 0.09, 24),
    trussMat
  );
  pedCup.position.set(OBJ_X, 1.33, 0);
  rgbGroup.add(pedCup);

  objectPivot = new THREE.Group();
  objectPivot.position.set(OBJ_X, OBJ_Y, 0);
  rgbGroup.add(objectPivot);

  objectModels = {};
  objectPrimaryMats = [];

  const makePrimaryMat = (roughness = 0.28, metalness = 0.06) => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0x380812,
      emissiveIntensity: 0.38,
      roughness,
      metalness,
    });
    objectPrimaryMats.push(m);
    return m;
  };

  // 1. White Lab Card
  const cardGroup = new THREE.Group();
  const cardMat = makePrimaryMat(0.45, 0.02);
  const cardMesh = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.38, 0.09), cardMat);
  const cardBorder = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.18, 1.40, 0.10)),
    new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.65 })
  );
  cardGroup.add(cardMesh, cardBorder);
  objectModels.white = cardGroup;
  objectPivot.add(cardGroup);

  // 2. Sculpted Yellow Banana
  const bananaGroup = new THREE.Group();
  const bananaMat = makePrimaryMat(0.32, 0.04);
  const bananaMesh = new THREE.Mesh(createBananaGeometry(), bananaMat);
  bananaMesh.scale.setScalar(1.08);
  const stemTipMat = new THREE.MeshStandardMaterial({ color: 0x2e2116, roughness: 0.8 });
  const bananaTipA = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.14, 10), stemTipMat);
  bananaTipA.position.set(-0.69, 0.65, 0);
  bananaTipA.rotation.z = 0.35;
  const bananaTipB = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), stemTipMat);
  bananaTipB.position.set(0.82, -0.15, 0);
  bananaGroup.add(bananaMesh, bananaTipA, bananaTipB);
  objectModels.yellow = bananaGroup;
  objectPivot.add(bananaGroup);

  // 3. Sculpted Red Apple
  const appleGroup = new THREE.Group();
  const appleMat = makePrimaryMat(0.20, 0.05);
  const appleMesh = new THREE.Mesh(createAppleGeometry(), appleMat);
  const appleStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.042, 0.36, 10),
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.85 })
  );
  appleStem.position.set(0.04, 0.64, 0);
  appleStem.rotation.z = -0.22;
  appleGroup.add(appleMesh, appleStem);
  objectModels.red = appleGroup;
  objectPivot.add(appleGroup);

  // 4. Sculpted Green Leaf
  const leafGroup = new THREE.Group();
  const leafMat = makePrimaryMat(0.36, 0.04);
  const leafMesh = new THREE.Mesh(createLeafGeometry(), leafMat);
  const midrib = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 1.48, 8), leafMat);
  midrib.position.set(0, -0.04, 0.055);
  const petiole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.34, 8), leafMat);
  petiole.position.set(0, -0.84, 0);
  leafGroup.add(leafMesh, midrib, petiole);
  objectModels.green = leafGroup;
  objectPivot.add(leafGroup);

  // 5. Glossy Cyan Sphere
  const sphereGroup = new THREE.Group();
  const sphereMat = makePrimaryMat(0.18, 0.08);
  const sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(0.68, 36, 26), sphereMat);
  sphereGroup.add(sphereMesh);
  objectModels.cyan = sphereGroup;
  objectPivot.add(sphereGroup);

  // ── 3D Translucent Colour Filter Plate (x = FILTER_X) ─────────────
  filterGlassGroup = new THREE.Group();
  filterGlassGroup.position.set(FILTER_X, OBJ_Y, 0);

  filterGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x22d3ee,
    emissive: 0x083344,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.52,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const filterPane = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.88, 1.66), filterGlassMat);
  filterPane.renderOrder = 5;
  filterGlassGroup.add(filterPane);

  filterRimMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.82,
    toneMapped: false,
    fog: false,
  });
  const filterRim = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.12, 1.92, 1.70)),
    filterRimMat
  );
  filterGlassGroup.add(filterRim);

  filterFrameMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.4,
    metalness: 0.72,
  });
  const filterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.96, 12), filterFrameMat);
  filterBase.position.set(0, -1.42, 0);
  filterGlassGroup.add(filterBase);

  rgbGroup.add(filterGlassGroup);

  // ── Observer / Perceived Appearance Monitor (x = OBS_X) ───────────
  const obsGroup = new THREE.Group();
  obsGroup.position.set(OBS_X, OBJ_Y, 0);
  obsGroup.rotation.y = -Math.PI * 0.16;

  const obsFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.78, 2.02, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.68 })
  );
  obsFrame.position.z = -0.09;
  obsGroup.add(obsFrame);

  const obsPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.98, 12), trussMat);
  obsPost.position.set(0, -1.44, -0.08);
  obsGroup.add(obsPost);

  obsCanvas = document.createElement('canvas');
  obsCanvas.width = 256;
  obsCanvas.height = 288;
  obsCtx = obsCanvas.getContext('2d');
  obsTexture = trackTexture(new THREE.CanvasTexture(obsCanvas));
  obsTexture.colorSpace = THREE.SRGBColorSpace;
  obsTexture.minFilter = THREE.LinearFilter;

  const obsScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.60, 1.84),
    new THREE.MeshBasicMaterial({ map: obsTexture, toneMapped: false, fog: false })
  );
  obsGroup.add(obsScreen);

  rgbGroup.add(obsGroup);

  const obsTitle = createTextSprite('Observer View', {
    fontSize: 22,
    color: '#cbd5e1',
    bg: 'rgba(15, 23, 42, 0.82)',
    borderColor: 'rgba(148, 163, 184, 0.38)',
    scale: 0.0082,
  });
  obsTitle.position.set(OBS_X, OBJ_Y + 1.38, 0.1);
  rgbGroup.add(obsTitle);

  rootGroup.add(rgbGroup);
}

// ─── Dynamic Canvas Drawers (3D Screen Textures + Live Preview) ──────
function drawVennScreenTexture(redOn, greenOn, blueOn) {
  if (!vennCtx) return;
  const ctx = vennCtx;
  const w = vennCanvas.width;
  const h = vennCanvas.height;

  // Matte white-lab screen dark background (unlit surface appears dark charcoal)
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, w, h);

  // Subtle calibration grid & screen border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  const rPos = { x: w * 0.37, y: h * 0.41 };
  const gPos = { x: w * 0.63, y: h * 0.41 };
  const bPos = { x: w * 0.50, y: h * 0.64 };
  const radius = Math.min(w, h) * 0.285;

  // Soft target rings when spotlights are off so students see the 3 aiming circles
  const drawTargetOutline = (pos, stroke) => {
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  drawTargetOutline(rPos, 'rgba(239, 68, 68, 0.32)');
  drawTargetOutline(gPos, 'rgba(34, 197, 94, 0.32)');
  drawTargetOutline(bPos, 'rgba(59, 130, 246, 0.32)');

  // Exact linear additive mixing using 'lighter' composite mode
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const drawSpotDisc = (pos, colorRgb) => {
    const grad = ctx.createRadialGradient(pos.x, pos.y, radius * 0.08, pos.x, pos.y, radius);
    grad.addColorStop(0.0, `rgba(${colorRgb}, 1.0)`);
    grad.addColorStop(0.84, `rgba(${colorRgb}, 0.98)`);
    grad.addColorStop(0.95, `rgba(${colorRgb}, 0.68)`);
    grad.addColorStop(1.0, `rgba(${colorRgb}, 0.0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fill();
  };

  if (redOn) drawSpotDisc(rPos, '255, 0, 0');
  if (greenOn) drawSpotDisc(gPos, '0, 255, 0');
  if (blueOn) drawSpotDisc(bPos, '0, 0, 255');
  ctx.restore();

  // Crisp labels inside illuminated primary & overlap regions
  ctx.globalCompositeOperation = 'source-over';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawTag = (text, x, y, darkText = false) => {
    ctx.font = "700 22px 'JetBrains Mono', monospace";
    ctx.fillStyle = darkText ? 'rgba(15, 23, 42, 0.88)' : 'rgba(248, 250, 252, 0.94)';
    ctx.fillText(text, x, y);
  };

  if (redOn) drawTag('R', rPos.x - radius * 0.38, rPos.y - radius * 0.22, false);
  if (greenOn) drawTag('G', gPos.x + radius * 0.38, gPos.y - radius * 0.22, true);
  if (blueOn) drawTag('B', bPos.x, bPos.y + radius * 0.42, false);
  if (redOn && greenOn) drawTag('Y', w * 0.50, rPos.y - radius * 0.26, true);
  if (redOn && blueOn) drawTag('M', w * 0.38, h * 0.56, false);
  if (greenOn && blueOn) drawTag('C', w * 0.62, h * 0.56, true);
  if (redOn && greenOn && blueOn) drawTag('W', w * 0.50, h * 0.49, true);

  // Bottom status bar on screen
  ctx.font = "600 16px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  const sumName = rgbTripletName(redOn, greenOn, blueOn);
  ctx.fillText(`MIXED LIGHT: ${sumName.toUpperCase()} (${activeChannelText(redOn, greenOn, blueOn)})`, w / 2, h - 24);

  vennTexture.needsUpdate = true;
}

/**
 * Draw iconic silhouette of any of the 5 objects onto a 2D canvas context.
 */
function drawObjectSilhouette(ctx, objectKey, cx, cy, scale, fillCss, isBlack) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.fillStyle = isBlack ? '#0b0e16' : fillCss;
  ctx.strokeStyle = isBlack ? 'rgba(148, 163, 184, 0.68)' : 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = isBlack ? 2.2 : 1.6;

  if (objectKey === 'red') {
    // Apple silhouette + stem
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.bezierCurveTo(18, -32, 34, -14, 28, 10);
    ctx.bezierCurveTo(23, 28, 8, 32, 0, 25);
    ctx.bezierCurveTo(-8, 32, -23, 28, -28, 10);
    ctx.bezierCurveTo(-34, -14, -18, -32, 0, -18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Stem
    ctx.strokeStyle = isBlack ? '#334155' : '#92400e';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.quadraticCurveTo(3, -30, 8, -34);
    ctx.stroke();
  } else if (objectKey === 'yellow') {
    // Curved banana crescent
    ctx.beginPath();
    ctx.moveTo(-24, -22);
    ctx.quadraticCurveTo(-24, 18, 28, 18);
    ctx.quadraticCurveTo(32, 16, 28, 10);
    ctx.quadraticCurveTo(-6, 6, -16, -24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (objectKey === 'green') {
    // Botanical leaf
    ctx.beginPath();
    ctx.moveTo(0, 28);
    ctx.bezierCurveTo(26, 12, 26, -16, 0, -32);
    ctx.bezierCurveTo(-26, -16, -26, 12, 0, 28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = isBlack ? 'rgba(148, 163, 184, 0.35)' : 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(0, -24);
    ctx.stroke();
  } else if (objectKey === 'cyan') {
    // Glossy sphere
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (!isBlack) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.beginPath();
      ctx.ellipse(-8, -9, 7, 4.5, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // White lab card
    ctx.beginPath();
    ctx.roundRect(-22, -27, 44, 54, 5);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawObserverScreenTexture(objectKey, seenRgb) {
  if (!obsCtx) return;
  const ctx = obsCtx;
  const w = obsCanvas.width;
  const h = obsCanvas.height;
  const [r, g, b] = seenRgb;
  const isBlack = !r && !g && !b;
  const seenName = rgbTripletName(r, g, b);
  const fillCss = rgbTripletCss(r, g, b);

  ctx.fillStyle = '#070c17';
  ctx.fillRect(0, 0, w, h);

  // Subtle radial glow behind perceived object when illuminated
  if (!isBlack) {
    const grad = ctx.createRadialGradient(w / 2, h * 0.44, 8, w / 2, h * 0.44, 108);
    grad.addColorStop(0, fillCss);
    grad.addColorStop(1, 'rgba(7, 12, 23, 0)');
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  ctx.strokeStyle = isBlack ? 'rgba(244, 63, 94, 0.45)' : 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#94a3b8';
  ctx.font = "600 15px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('PERCEIVED COLOUR', w / 2, 18);

  drawObjectSilhouette(ctx, objectKey, w / 2, h * 0.45, 2.05, fillCss, isBlack);

  // Perceived colour pill at bottom
  const pillY = h - 76;
  ctx.fillStyle = isBlack ? 'rgba(244, 63, 94, 0.16)' : 'rgba(15, 23, 42, 0.85)';
  ctx.strokeStyle = isBlack ? 'rgba(244, 63, 94, 0.55)' : fillCss;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(22, pillY, w - 44, 52, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isBlack ? '#fda4af' : '#f8fafc';
  ctx.font = "700 22px 'JetBrains Mono', monospace";
  ctx.textBaseline = 'middle';
  ctx.fillText(seenName.toUpperCase(), w / 2, pillY + 19);

  ctx.fillStyle = '#94a3b8';
  ctx.font = "500 13px 'JetBrains Mono', monospace";
  ctx.fillText(isBlack ? 'ALL CHANNELS ABSORBED' : `RGB (${r}, ${g}, ${b})`, w / 2, pillY + 39);

  obsTexture.needsUpdate = true;
}

/**
 * Live Preview Canvas Drawer for Mode 1: Split Overhead Sky vs Horizon Sun Disc.
 */
function drawRayleighPreview(ctx, w, h, pathDepth, skyCol, sunCol, T450, T650) {
  ctx.fillStyle = '#050a14';
  ctx.fillRect(0, 0, w, h);

  const pad = 8;
  const gap = 8;
  const cardW = (w - pad * 2 - gap) / 2;
  const cardY = 8;
  const cardH = 112;

  // ── Left Card: Overhead Sky Swatch (Scattered Blue) ──────────────
  const lx = pad;
  const skyGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
  skyGrad.addColorStop(0.0, skyCol.topCss);
  skyGrad.addColorStop(1.0, skyCol.midCss);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(lx, cardY, cardW, cardH, 7);
  ctx.fillStyle = skyGrad;
  ctx.fill();
  ctx.clip();

  // Subtle sunlit wispy scattering sparkle dots in overhead sky
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  for (let i = 0; i < 12; i += 1) {
    const px = lx + 12 + ((i * 37) % (cardW - 24));
    const py = cardY + 24 + ((i * 29) % (cardH - 46));
    ctx.beginPath();
    ctx.arc(px, py, 1.3 + (i % 2) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(lx, cardY, cardW, cardH, 7);
  ctx.stroke();

  // Header overlay pill
  ctx.fillStyle = 'rgba(6, 12, 24, 0.68)';
  ctx.beginPath();
  ctx.roundRect(lx + 4, cardY + 4, cardW - 8, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#bae6fd';
  ctx.font = "700 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OVERHEAD SKY', lx + cardW / 2, cardY + 12.5);

  ctx.fillStyle = 'rgba(6, 12, 24, 0.72)';
  ctx.beginPath();
  ctx.roundRect(lx + 4, cardY + cardH - 22, cardW - 8, 18, 4);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.fillText(`Scat B: ${((1 - T450) * 100).toFixed(0)}%`, lx + cardW / 2, cardY + cardH - 13);

  // ── Right Card: Horizon Sun Disc Swatch (Transmitted Gold/Red) ───
  const rx = pad + cardW + gap;
  const t = clamp((pathDepth - 1.0) / 9.0, 0, 1);
  const horizonGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
  horizonGrad.addColorStop(0.0, rgbToCss(0.06 + 0.08 * t, 0.14 - 0.06 * t, 0.34 - 0.18 * t));
  horizonGrad.addColorStop(0.68, rgbToCss(0.16 + 0.32 * t, 0.24 - 0.06 * t, 0.42 - 0.32 * t));
  horizonGrad.addColorStop(1.0, rgbToCss(0.10 + 0.25 * t, 0.09 + 0.02 * t, 0.14 - 0.08 * t));

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(rx, cardY, cardW, cardH, 7);
  ctx.fillStyle = horizonGrad;
  ctx.fill();
  ctx.clip();

  // Horizon silhouette line
  const horizY = cardY + cardH - 26;
  ctx.fillStyle = '#070b14';
  ctx.fillRect(rx, horizY, cardW, 28);

  // Glowing Solar Disc descending toward horizon as pathDepth increases
  const sunCx = rx + cardW / 2;
  const sunCy = cardY + 46 + t * 24;
  const halo = ctx.createRadialGradient(sunCx, sunCy, 5, sunCx, sunCy, 36);
  halo.addColorStop(0.0, sunCol.css);
  halo.addColorStop(0.45, rgbToCss(sunCol.r, sunCol.g, sunCol.b, 0.45));
  halo.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sunCx, sunCy, 36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = sunCol.css;
  ctx.beginPath();
  ctx.arc(sunCx, sunCy, 15.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(251, 146, 60, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(rx, cardY, cardW, cardH, 7);
  ctx.stroke();

  ctx.fillStyle = 'rgba(6, 12, 24, 0.68)';
  ctx.beginPath();
  ctx.roundRect(rx + 4, cardY + 4, cardW - 8, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#fed7aa';
  ctx.font = "700 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HORIZON SUN', rx + cardW / 2, cardY + 12.5);

  ctx.fillStyle = 'rgba(6, 12, 24, 0.78)';
  ctx.beginPath();
  ctx.roundRect(rx + 4, cardY + cardH - 22, cardW - 8, 18, 4);
  ctx.fill();
  ctx.fillStyle = '#fde68a';
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.fillText(`T(R):${(T650 * 100).toFixed(0)}% B:${(T450 * 100).toFixed(0)}%`, rx + cardW / 2, cardY + cardH - 13);

  // ── Bottom Strip: Surviving Transmitted Spectrum (380 → 700 nm) ──
  const barX = pad;
  const barY = 132;
  const barW = w - pad * 2;
  const barH = 18;

  for (let px = 0; px < barW; px += 1) {
    const nm = LAMBDA_MIN + (px / Math.max(1, barW - 1)) * (LAMBDA_MAX - LAMBDA_MIN);
    const rgb = wavelengthToRGB(nm);
    const T = rayleighTransmittance(nm, pathDepth);
    ctx.fillStyle = rgbToCss(rgb.r * T, rgb.g * T, rgb.b * T);
    ctx.fillRect(barX + px, barY, 1.5, barH);
  }
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  ctx.fillStyle = '#94a3b8';
  ctx.font = "500 8px 'JetBrains Mono', monospace";
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText('380 nm (V)', barX, barY + barH + 3);
  ctx.textAlign = 'center';
  ctx.fillText('Transmitted T(λ)', barX + barW / 2, barY + barH + 3);
  ctx.textAlign = 'right';
  ctx.fillText('700 nm (R)', barX + barW, barY + barH + 3);
}

/**
 * Live Preview Canvas Drawer for Mode 2: Perceived Object Swatch + RGB Channel Bars.
 */
function drawRgbPreview(ctx, w, h, objectKey, lightRgb, objRgb, fltRgb, seenRgb) {
  ctx.fillStyle = '#050a14';
  ctx.fillRect(0, 0, w, h);

  const [rOut, gOut, bOut] = seenRgb;
  const isBlack = !rOut && !gOut && !bOut;
  const seenName = rgbTripletName(rOut, gOut, bOut);
  const seenCss = rgbTripletCss(rOut, gOut, bOut);

  // ── Top-Left: Live Perceived Object Swatch Card ──────────────────
  const swX = 8;
  const swY = 8;
  const swW = 88;
  const swH = 88;

  ctx.fillStyle = '#0b1220';
  ctx.beginPath();
  ctx.roundRect(swX, swY, swW, swH, 7);
  ctx.fill();
  ctx.strokeStyle = isBlack ? 'rgba(244, 63, 94, 0.5)' : seenCss;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  drawObjectSilhouette(ctx, objectKey, swX + swW / 2, swY + 42, 0.92, seenCss, isBlack);

  ctx.fillStyle = isBlack ? '#fda4af' : '#f8fafc';
  ctx.font = "700 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(seenName.toUpperCase(), swX + swW / 2, swY + swH - 4);

  // ── Top-Right: Channel Multiplication Matrix Summary ─────────────
  const mx = 104;
  const rows = [
    { label: 'LIGHT', rgb: lightRgb },
    { label: 'OBJ', rgb: objRgb },
    { label: 'FILT', rgb: fltRgb },
    { label: 'SEEN', rgb: seenRgb },
  ];
  const chColors = ['#ef4444', '#22c55e', '#3b82f6'];
  const chLetters = ['R', 'G', 'B'];

  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    const ry = 12 + rIdx * 21;
    ctx.fillStyle = rIdx === 3 ? '#f8fafc' : '#94a3b8';
    ctx.font = `${rIdx === 3 ? '700' : '600'} 8.5px 'JetBrains Mono', monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(rows[rIdx].label, mx, ry + 7);

    for (let c = 0; c < 3; c += 1) {
      const bx = mx + 40 + c * 23;
      const active = Boolean(rows[rIdx].rgb[c]);
      ctx.fillStyle = active ? chColors[c] : 'rgba(30, 41, 59, 0.9)';
      ctx.beginPath();
      ctx.roundRect(bx, ry, 18, 14, 3);
      ctx.fill();
      ctx.strokeStyle = active ? 'rgba(255,255,255,0.4)' : 'rgba(100,116,139,0.35)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.fillStyle = active ? (c === 1 ? '#052e16' : '#ffffff') : '#475569';
      ctx.font = "700 8.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.fillText(chLetters[c], bx + 9, ry + 7.5);
    }
  }

  // Divider
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, 102);
  ctx.lineTo(w - 8, 102);
  ctx.stroke();

  // ── Bottom: RGB Channel Transmission Bars (R / G / B) ────────────
  const barNames = ['R', 'G', 'B'];
  const barLeft = 26;
  const barW = w - barLeft - 62;

  for (let c = 0; c < 3; c += 1) {
    const by = 109 + c * 19;
    const out = seenRgb[c];
    ctx.fillStyle = chColors[c];
    ctx.font = "700 10px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(barNames[c], 10, by + 7);

    // Track background
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.beginPath();
    ctx.roundRect(barLeft, by, barW, 13, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    if (out) {
      ctx.fillStyle = chColors[c];
      ctx.beginPath();
      ctx.roundRect(barLeft + 1, by + 1, barW - 2, 11, 2.5);
      ctx.fill();
    }

    let statusTxt = '100%';
    let statusCol = '#e2e8f0';
    if (!out) {
      if (!lightRgb[c]) {
        statusTxt = 'OFF';
        statusCol = '#64748b';
      } else if (!objRgb[c]) {
        statusTxt = 'OBJ ABS';
        statusCol = '#fda4af';
      } else {
        statusTxt = 'FLT ABS';
        statusCol = '#fcd34d';
      }
    }
    ctx.fillStyle = statusCol;
    ctx.font = "600 8.5px 'JetBrains Mono', monospace";
    ctx.textAlign = 'right';
    ctx.fillText(statusTxt, w - 8, by + 7);
  }
}

// ─── Mode Update Routines ────────────────────────────────────────────
function updateRayleighMode(params) {
  const pathDepth = clamp(Number(params.pathDepth) || 4.5, 1.0, 10.0);

  // Update vertex colors along central beam core & outer glow using exact Beer-Lambert T(λ)
  const updateAxialMesh = (mesh, isScattered = false, intensityScale = 1.0) => {
    const pos = mesh.geometry.attributes.position;
    const col = mesh.geometry.attributes.color;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const u = clamp((x + TANK_HALF_LEN) / TANK_LEN, 0, 1);
      const localL = u * pathDepth;
      if (isScattered) {
        const sc = computeLocalScatteredRGB(localL);
        const fade = sc.strength * intensityScale;
        col.setXYZ(i, sc.r * fade, sc.g * fade, sc.b * fade);
      } else {
        const tr = computeTransmittedRGB(localL);
        col.setXYZ(i, tr.r * intensityScale, tr.g * intensityScale, tr.b * intensityScale);
      }
    }
    col.needsUpdate = true;
  };

  updateAxialMesh(beamCoreMesh, false, 1.0);
  updateAxialMesh(beamGlowMesh, false, 0.92);
  updateAxialMesh(haloInnerMesh, true, 0.95);
  updateAxialMesh(haloOuterMesh, true, 0.72);

  // Update volumetric sky-blue halo sprites inside tank
  for (let i = 0; i < haloSprites.length; i += 1) {
    const sp = haloSprites[i];
    const sc = computeLocalScatteredRGB(sp.userData.u * pathDepth);
    sp.material.color.setRGB(sc.r, sc.g, sc.b);
    sp.material.opacity = 0.08 + 0.24 * sc.strength;
  }

  // Update Rayleigh side-scattered blue raylets (±Y, ±Z)
  for (let i = 0; i < scatterRaylets.length; i += 1) {
    const item = scatterRaylets[i];
    const localL = item.u * pathDepth;
    const sc = computeLocalScatteredRGB(localL);
    const len = 0.42 + 0.72 * sc.strength;
    const start = new THREE.Vector3(item.x, RAYLEIGH_Y, 0).addScaledVector(item.dir, 0.28);
    const end = start.clone().addScaledVector(item.dir, len);
    item.ray.setEndpoints(start, end, 0.28 + 0.68 * sc.strength, sc.hex);
    item.tip.position.copy(end);
    item.tipMat.color.setHex(sc.hex);
    item.tipMat.opacity = 0.25 + 0.72 * sc.strength;
  }

  // Update suspended scattering particle colors from local scattered Rayleigh hue
  if (particlePoints && particleBase) {
    const pCol = particlePoints.geometry.attributes.color;
    for (let i = 0; i < particleBase.length; i += 1) {
      const pb = particleBase[i];
      const sc = computeLocalScatteredRGB(pb.u * pathDepth);
      // Particles closer to the central beam illuminate brighter
      const beamProx = 0.45 + 0.55 * (1 - pb.rNorm);
      const gain = clamp(sc.strength * beamProx * 1.25, 0.16, 1.0);
      pCol.setXYZ(i, sc.r * gain, sc.g * gain, sc.b * gain);
    }
    pCol.needsUpdate = true;
  }

  // Update final transmitted exit beam & Horizon Sun viewing screen
  const sunFinal = computeTransmittedRGB(pathDepth);
  const skyCol = computeOverheadSkyRGB(pathDepth);
  exitSunRay.setEndpoints(
    new THREE.Vector3(TANK_HALF_LEN, RAYLEIGH_Y, 0),
    new THREE.Vector3(SCREEN_X - 0.14, RAYLEIGH_Y, 0),
    0.85 + 0.15 * sunFinal.intensity,
    sunFinal.hex
  );
  screenDiscMat.color.setHex(sunFinal.hex);
  screenRingMat.color.setHex(sunFinal.hex);
  screenHaloSprite.material.color.setHex(sunFinal.hex);

  // Update bottom path-depth indicator bar
  const frac = clamp(pathDepth / 10.0, 0.08, 1.0);
  const barLen = TANK_LEN * frac;
  depthBarFill.scale.set(barLen, 1, 1);
  depthBarFill.position.x = -TANK_HALF_LEN + barLen / 2;
  depthBarMat.color.setHex(sunFinal.hex);

  // Update dynamic status labels
  const sunDesc = describeSunColour(pathDepth);
  rayleighStatusLabel = replaceSprite(
    rayleighGroup,
    rayleighStatusLabel,
    sunDesc,
    new THREE.Vector3(SCREEN_X, RAYLEIGH_Y - 1.72, 0.15),
    {
      fontSize: 22,
      color: sunFinal.css,
      bg: 'rgba(8, 13, 24, 0.86)',
      borderColor: 'rgba(251, 146, 60, 0.45)',
      scale: 0.0082,
    }
  );

  rayleighDepthLabel = replaceSprite(
    rayleighGroup,
    rayleighDepthLabel,
    `Atmospheric Path L = ${pathDepth.toFixed(1)} AM (${pathDepth <= 2.2 ? 'Noon' : pathDepth >= 7.0 ? 'Sunset' : 'Slant Path'})`,
    new THREE.Vector3(0, RAYLEIGH_Y - TANK_H / 2 - 0.68, 0.2),
    {
      fontSize: 22,
      color: '#cbd5e1',
      bg: 'rgba(8, 13, 24, 0.82)',
      borderColor: 'rgba(148, 163, 184, 0.32)',
      scale: 0.0082,
    }
  );

  // Exact Beer-Lambert transmittances for key wavelengths
  const T400 = rayleighTransmittance(400, pathDepth);
  const T450 = rayleighTransmittance(450, pathDepth);
  const T550 = rayleighTransmittance(550, pathDepth);
  const T650 = rayleighTransmittance(650, pathDepth);
  const blueVsRedRatio = rayleighScatterFactor(450) / rayleighScatterFactor(650);

  // ── HUD Update ───────────────────────────────────────────────────
  if (uiBridge && typeof uiBridge.setHUD === 'function') {
    let badge;
    if (pathDepth <= 2.2) badge = { text: 'Noon · White Sun', tone: 'info' };
    else if (pathDepth <= 5.8) badge = { text: 'Afternoon · Golden', tone: 'warn' };
    else badge = { text: 'Sunset · Red Horizon', tone: 'alert' };

    uiBridge.setHUD({
      formulaLatex:
        'I_{\\text{scat}} \\propto \\frac{1}{\\lambda^4}, \\quad T(\\lambda) = \\exp\\!\\left[-\\tau_0 \\left(\\frac{450}{\\lambda}\\right)^4 L\\right]',
      formulaText: 'I_scat ∝ 1/λ⁴,  T(λ) = exp(-τ₀(450/λ)⁴ L)',
      badge,
      metrics: [
        { label: 'Path Depth L', value: `${pathDepth.toFixed(1)} AM` },
        { label: 'T (450 nm Blue)', value: `${(T450 * 100).toFixed(1)}%`, tone: 'accent' },
        { label: 'T (550 nm Green)', value: `${(T550 * 100).toFixed(1)}%`, tone: 'emerald' },
        { label: 'T (650 nm Red)', value: `${(T650 * 100).toFixed(1)}%`, tone: 'rose' },
        { label: 'Blue / Red Scat.', value: `${blueVsRedRatio.toFixed(2)}×`, tone: 'amber' },
        { label: 'Horizon Sun', value: sunDesc },
      ],
      note:
        pathDepth >= 6.5
          ? `Long horizon path (L = ${pathDepth.toFixed(1)} AM) scatters ${((1 - T450) * 100).toFixed(0)}% of 450 nm blue light away, leaving red-orange wavelengths (${(T650 * 100).toFixed(0)}% at 650 nm) to reach the observer!`
          : `Short blue wavelengths (450 nm) scatter ${blueVsRedRatio.toFixed(1)}× more strongly than red (650 nm), filling the overhead sky with blue while longer wavelengths pass straight through.`,
    });
  }

  // ── Live Preview: Split Overhead Sky vs Horizon Sun Disc ─────────
  if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
    uiBridge.setImagePreview({
      title: 'Sky vs Sunset View',
      badge: `L = ${pathDepth.toFixed(1)} AM`,
      badgeTone: pathDepth <= 2.2 ? 'virtual' : pathDepth <= 5.8 ? 'infinity' : 'real',
      caption: 'Left: side-scattered sky blue · Right: direct transmitted Sun disc.',
      draw: (ctx, w, h) => drawRayleighPreview(ctx, w, h, pathDepth, skyCol, sunFinal, T450, T650),
    });
  }

  // ── Lab Graph: Scattered Intensity ∝ (450/λ)⁴ vs Transmitted T(λ) ─
  if (uiBridge && typeof uiBridge.setGraph === 'function') {
    const scatPts = [];
    const transPts = [];
    for (let lam = LAMBDA_MIN; lam <= LAMBDA_MAX; lam += 4) {
      scatPts.push({ x: lam, y: rayleighScatterFactor(lam) });
      transPts.push({ x: lam, y: rayleighTransmittance(lam, pathDepth) });
    }

    const modeSpectrum = {
      tabLabel: 'Rayleigh vs λ',
      title: 'Rayleigh Scattering & Transmittance vs λ',
      subtitle: `Blue: (450/λ)⁴ · Orange: T(λ) at Path L = ${pathDepth.toFixed(1)} AM`,
      xLabel: 'Wavelength λ (nm)',
      yLabel: 'Relative Intensity / T(λ)',
      xMin: 380,
      xMax: 700,
      yMin: 0,
      yMax: 2.05,
      xTicks: 4,
      yTicks: 4,
      formatX: (v) => `${v.toFixed(0)}`,
      formatY: (v) => `${v.toFixed(1)}`,
      guides: [
        { y: 1.0, color: 'rgba(148, 163, 184, 0.42)', dash: [4, 4], label: 'T = 1.0 / 450 nm Ref' },
        { x: 450, color: 'rgba(56, 189, 248, 0.55)', dash: [3, 3], label: '450 nm' },
        { x: 650, color: 'rgba(248, 113, 113, 0.55)', dash: [3, 3], label: '650 nm' },
      ],
      series: [
        {
          points: scatPts,
          color: '#38bdf8',
          width: 2.2,
          fill: 'rgba(56, 189, 248, 0.14)',
        },
        {
          points: transPts,
          color: '#fb923c',
          width: 2.3,
          fill: 'rgba(251, 146, 60, 0.13)',
        },
      ],
      scatter: [
        { x: 450, y: T450, color: '#38bdf8', r: 4.2 },
        { x: 650, y: T650, color: '#f87171', r: 4.2 },
      ],
      badgeText: `T(450)=${(T450 * 100).toFixed(0)}% · T(650)=${(T650 * 100).toFixed(0)}%`,
      table: {
        title: `Spectral Attenuation Table (L = ${pathDepth.toFixed(1)} AM)`,
        headers: ['λ (nm)', '(450/λ)⁴', 'T(λ)', 'Scattered'],
        rows: [
          ['400 Violet', `${rayleighScatterFactor(400).toFixed(2)}×`, `${(T400 * 100).toFixed(1)}%`, { text: `${((1 - T400) * 100).toFixed(1)}%`, tone: 'accent' }],
          ['450 Blue', '1.00×', `${(T450 * 100).toFixed(1)}%`, { text: `${((1 - T450) * 100).toFixed(1)}%`, tone: 'accent' }],
          ['550 Green', `${rayleighScatterFactor(550).toFixed(2)}×`, `${(T550 * 100).toFixed(1)}%`, { text: `${((1 - T550) * 100).toFixed(1)}%`, tone: 'emerald' }],
          ['650 Red', `${rayleighScatterFactor(650).toFixed(2)}×`, `${(T650 * 100).toFixed(1)}%`, { text: `${((1 - T650) * 100).toFixed(1)}%`, tone: 'rose' }],
        ],
      },
    };

    // Secondary tab: Transmittance vs Atmospheric Path Depth L (1–10 AM)
    const bluePathPts = [];
    const greenPathPts = [];
    const redPathPts = [];
    for (let L = 1.0; L <= 10.0; L += 0.25) {
      bluePathPts.push({ x: L, y: rayleighTransmittance(450, L) * 100 });
      greenPathPts.push({ x: L, y: rayleighTransmittance(550, L) * 100 });
      redPathPts.push({ x: L, y: rayleighTransmittance(650, L) * 100 });
    }

    const modePath = {
      tabLabel: 'T vs Path L',
      title: 'Beam Survival T(%) vs Path Depth L',
      subtitle: 'Blue decays exponentially faster than Red as sunset approaches',
      xLabel: 'Atmospheric Path Depth L (AM)',
      yLabel: 'Transmittance T (%)',
      xMin: 1,
      xMax: 10,
      yMin: 0,
      yMax: 100,
      xTicks: 9,
      yTicks: 4,
      formatX: (v) => `${v.toFixed(0)}`,
      formatY: (v) => `${v.toFixed(0)}%`,
      guides: [
        { x: 1.2, color: 'rgba(56, 189, 248, 0.5)', dash: [3, 3], label: 'Noon' },
        { x: 9.0, color: 'rgba(251, 146, 60, 0.65)', dash: [3, 3], label: 'Sunset' },
      ],
      series: [
        { points: redPathPts, color: '#f87171', width: 2.2 },
        { points: greenPathPts, color: '#4ade80', width: 1.9, dash: [5, 3] },
        { points: bluePathPts, color: '#38bdf8', width: 2.2, fill: 'rgba(56, 189, 248, 0.1)' },
      ],
      currentPoint: { x: pathDepth, y: T450 * 100, color: '#38bdf8' },
      badgeText: `L=${pathDepth.toFixed(1)} → B:${(T450 * 100).toFixed(0)}% R:${(T650 * 100).toFixed(0)}%`,
    };

    uiBridge.setGraph({ modes: [modeSpectrum, modePath] });
  }
}

function updateRgbFiltersMode(params) {
  const redOn = Boolean(params.redOn);
  const greenOn = Boolean(params.greenOn);
  const blueOn = Boolean(params.blueOn);
  const objKey = OBJECT_SPECS[params.objectColor] ? params.objectColor : 'red';
  const fltKey = FILTER_SPECS[params.filterColor] ? params.filterColor : 'none';

  const objSpec = OBJECT_SPECS[objKey];
  const fltSpec = FILTER_SPECS[fltKey];

  // Exact channel-by-channel RGB reflection & filter transmission math
  const lightRgb = [redOn ? 1 : 0, greenOn ? 1 : 0, blueOn ? 1 : 0];
  const objRgb = objSpec.rgb;
  const fltRgb = fltSpec.rgb;
  const reflRgb = [lightRgb[0] * objRgb[0], lightRgb[1] * objRgb[1], lightRgb[2] * objRgb[2]];
  const seenRgb = [reflRgb[0] * fltRgb[0], reflRgb[1] * fltRgb[1], reflRgb[2] * fltRgb[2]];

  const lightName = rgbTripletName(...lightRgb);
  const reflName = rgbTripletName(...reflRgb);
  const seenName = rgbTripletName(...seenRgb);

  // ── Station 1: Update Venn Spotlights & Additive Overlap Screen ───
  const spotHexes = [0xff2b2b, 0x22eb55, 0x2b7fff];
  for (let i = 0; i < 3; i += 1) {
    const on = Boolean(lightRgb[i]);
    vennSpotMeshes[i].lensMat.color.setHex(on ? spotHexes[i] : 0x1e293b);
    vennConeMeshes[i].visible = on;
    sourceLedMats[i].color.setHex(on ? spotHexes[i] : 0x1e293b);
  }
  drawVennScreenTexture(redOn, greenOn, blueOn);

  // ── Station 2: Update Active 3D Object & Exact Reflected Appearance ─
  for (const [key, group] of Object.entries(objectModels)) {
    group.visible = key === objKey;
  }

  const reflIsBlack = !reflRgb[0] && !reflRgb[1] && !reflRgb[2];
  const reflHex = rgbTripletDisplayHex(...reflRgb);
  for (const mat of objectPrimaryMats) {
    mat.color.setHex(reflHex);
    mat.emissive.setHex(reflIsBlack ? 0x000000 : reflHex);
    mat.emissiveIntensity = reflIsBlack ? 0.0 : 0.34;
  }

  // ── Update 3D Translucent Colour Filter Plate ─────────────────────
  const hasFilter = fltKey !== 'none';
  filterGlassGroup.visible = true;
  if (hasFilter) {
    filterGlassMat.color.setHex(fltSpec.hex);
    filterGlassMat.emissive.setHex(fltSpec.hex);
    filterGlassMat.emissiveIntensity = 0.28;
    filterGlassMat.opacity = 0.46;
    filterRimMat.color.setHex(fltSpec.hex);
    filterRimMat.opacity = 0.92;
  } else {
    filterGlassMat.color.setHex(0xe2e8f0);
    filterGlassMat.emissive.setHex(0x000000);
    filterGlassMat.emissiveIntensity = 0.0;
    filterGlassMat.opacity = 0.09;
    filterRimMat.color.setHex(0x64748b);
    filterRimMat.opacity = 0.35;
  }

  // ── Update 3-Channel Ray Paths (Incident → Reflected → Transmitted) ─
  const chanHexes = [0xff2b2b, 0x22e555, 0x2e7bff];
  const chanYOffsets = [0.30, 0.0, -0.30];
  for (let i = 0; i < 3; i += 1) {
    const y = OBJ_Y + chanYOffsets[i];
    const hasInc = Boolean(lightRgb[i]);
    const hasRefl = Boolean(reflRgb[i]);
    const hasTrans = Boolean(seenRgb[i]);

    incChannelRays[i].setEndpoints(
      new THREE.Vector3(SOURCE_X + 0.25, y, 0),
      new THREE.Vector3(OBJ_X - 0.68, y, 0),
      hasInc ? 0.95 : 0.0,
      chanHexes[i]
    );
    reflChannelRays[i].setEndpoints(
      new THREE.Vector3(OBJ_X + 0.68, y, 0),
      new THREE.Vector3(FILTER_X - 0.08, y, 0),
      hasRefl ? 0.95 : 0.0,
      chanHexes[i]
    );
    transChannelRays[i].setEndpoints(
      new THREE.Vector3(FILTER_X + 0.08, y, 0),
      new THREE.Vector3(OBS_X - 0.88, y, 0),
      hasTrans ? 0.98 : 0.0,
      chanHexes[i]
    );

    // Show "×" absorption marker whenever a lit channel is absorbed by object or filter
    absorbMarksObj[i].visible = hasInc && !hasRefl;
    absorbMarksFilter[i].visible = hasRefl && !hasTrans;
  }

  // ── Update Observer Perceived View Monitor ────────────────────────
  drawObserverScreenTexture(objKey, seenRgb);

  // ── Update Dynamic 3D Station Labels ──────────────────────────────
  rgbObjectLabel = replaceSprite(
    rgbGroup,
    rgbObjectLabel,
    `${objSpec.label} (${reflName})`,
    new THREE.Vector3(OBJ_X, OBJ_Y + 1.38, 0.1),
    {
      fontSize: 22,
      color: reflIsBlack ? '#fda4af' : '#f8fafc',
      bg: 'rgba(15, 23, 42, 0.84)',
      borderColor: reflIsBlack ? 'rgba(244, 63, 94, 0.45)' : 'rgba(148, 163, 184, 0.4)',
      scale: 0.0082,
    }
  );

  rgbFilterLabel = replaceSprite(
    rgbGroup,
    rgbFilterLabel,
    hasFilter ? fltSpec.label : 'No Filter (Pass All)',
    new THREE.Vector3(FILTER_X, OBJ_Y + 1.38, 0.1),
    {
      fontSize: 21,
      color: hasFilter ? `#${fltSpec.hex.toString(16).padStart(6, '0')}` : '#94a3b8',
      bg: 'rgba(15, 23, 42, 0.84)',
      borderColor: 'rgba(148, 163, 184, 0.35)',
      scale: 0.008,
    }
  );

  const seenIsBlack = !seenRgb[0] && !seenRgb[1] && !seenRgb[2];
  rgbSeenLabel = replaceSprite(
    rgbGroup,
    rgbSeenLabel,
    seenIsBlack ? 'Seen: BLACK (Absorbed!)' : `Seen: ${seenName}`,
    new THREE.Vector3(OBS_X, OBJ_Y - 1.36, 0.2),
    {
      fontSize: 22,
      color: seenIsBlack ? '#fda4af' : rgbTripletCss(...seenRgb),
      bg: 'rgba(8, 13, 24, 0.88)',
      borderColor: seenIsBlack ? 'rgba(244, 63, 94, 0.55)' : 'rgba(52, 211, 153, 0.45)',
      scale: 0.0082,
    }
  );

  // ── HUD Update ───────────────────────────────────────────────────
  if (uiBridge && typeof uiBridge.setHUD === 'function') {
    let note;
    if (!lightRgb[0] && !lightRgb[1] && !lightRgb[2]) {
      note = 'All three RGB spotlights are switched off — with zero incident light, any object appears black.';
    } else if (reflIsBlack) {
      note = `The ${objSpec.label} reflects (${objRgb.join(',')}) only and absorbs all incident ${lightName.toLowerCase()} light (${lightRgb.join(',')}) — so it looks BLACK!`;
    } else if (seenIsBlack) {
      note = `The ${objSpec.label} reflects ${reflName.toLowerCase()} light (${reflRgb.join(',')}), but the ${fltSpec.label} only transmits (${fltRgb.join(',')}) — blocking it completely so it looks BLACK!`;
    } else {
      note = `Surviving channels: ${activeChannelText(...seenRgb)} → Light (${lightRgb.join(',')}) ⊙ Object (${objRgb.join(',')}) ⊙ Filter (${fltRgb.join(',')}) = (${seenRgb.join(',')}) [${seenName}].`;
    }

    uiBridge.setHUD({
      formulaLatex:
        'C_{\\text{seen}} = C_{\\text{light}} \\odot C_{\\text{obj}} \\odot C_{\\text{filter}}',
      formulaText: 'C_seen = C_light ⊙ C_obj ⊙ C_filter',
      badge: seenIsBlack
        ? { text: 'Black · Absorbed', tone: 'alert' }
        : { text: `Perceived: ${seenName}`, tone: 'good' },
      metrics: [
        { label: 'Incident Light', value: `${lightName} (${lightRgb.join(',')})` },
        { label: 'Object', value: `${objSpec.short} (${objRgb.join(',')})` },
        { label: 'Filter', value: `${fltSpec.short} (${fltRgb.join(',')})` },
        {
          label: 'Perceived',
          value: `${seenName} (${seenRgb.join(',')})`,
          tone: seenIsBlack ? 'rose' : 'emerald',
        },
        { label: 'Channels', value: activeChannelText(...seenRgb), tone: 'accent' },
      ],
      note,
    });
  }

  // ── Live Preview: Perceived Object + RGB Channel Bars ────────────
  if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
    uiBridge.setImagePreview({
      title: 'Perceived Colour & RGB',
      badge: seenName,
      badgeTone: seenIsBlack ? 'infinity' : 'real',
      caption: 'Channel-by-channel RGB reflection & filter transmission.',
      draw: (ctx, w, h) => drawRgbPreview(ctx, w, h, objKey, lightRgb, objRgb, fltRgb, seenRgb),
    });
  }

  // ── Lab Graph: RGB Channel Bars + Channel Multiplication Table ───
  if (uiBridge && typeof uiBridge.setGraph === 'function') {
    const makeBar = (cx, valPct, halfW = 0.28) => [
      { x: cx - halfW, y: 0 },
      { x: cx - halfW, y: valPct },
      { x: cx + halfW, y: valPct },
      { x: cx + halfW, y: 0 },
    ];

    const series = [];
    const barColors = [
      { stroke: '#ef4444', fill: 'rgba(239, 68, 68, 0.52)', ghost: 'rgba(239, 68, 68, 0.38)' },
      { stroke: '#22c55e', fill: 'rgba(34, 197, 94, 0.52)', ghost: 'rgba(34, 197, 94, 0.38)' },
      { stroke: '#3b82f6', fill: 'rgba(59, 130, 246, 0.52)', ghost: 'rgba(59, 130, 246, 0.38)' },
    ];

    for (let c = 0; c < 3; c += 1) {
      const cx = c + 1;
      // Dashed outline bar for incident spotlight channel (100% if ON)
      if (lightRgb[c]) {
        series.push({
          points: makeBar(cx, 100, 0.32),
          color: barColors[c].ghost,
          width: 1.4,
          dash: [4, 3],
        });
      }
      // Solid filled bar for surviving transmitted channel seen by observer
      series.push({
        points: makeBar(cx, seenRgb[c] ? 100 : 2.5, 0.25),
        color: seenRgb[c] ? barColors[c].stroke : 'rgba(100, 116, 139, 0.45)',
        width: 2.2,
        fill: seenRgb[c] ? barColors[c].fill : 'rgba(30, 41, 59, 0.4)',
      });
    }

    const chanNames = ['Red (R)', 'Green (G)', 'Blue (B)'];
    const tones = ['rose', 'emerald', 'accent'];
    const tableRows = [0, 1, 2].map((c) => [
      chanNames[c],
      lightRgb[c] ? '1' : '0',
      objRgb[c] ? '1' : '0',
      fltRgb[c] ? '1' : '0',
      seenRgb[c] ? { text: '100%', tone: tones[c] } : { text: '0% (Abs)', tone: '' },
    ]);

    uiBridge.setGraph({
      title: 'RGB Channel Transmission (%)',
      subtitle: `Dashed: Incident Light · Solid: Perceived (${seenName})`,
      xLabel: 'RGB Colour Channel',
      yLabel: 'Transmission (%)',
      xMin: 0,
      xMax: 4,
      yMin: 0,
      yMax: 118,
      xTicks: 4,
      yTicks: 4,
      formatX: (v) => {
        const r = Math.round(v);
        if (r === 1) return 'Red';
        if (r === 2) return 'Green';
        if (r === 3) return 'Blue';
        return '';
      },
      formatY: (v) => `${Math.min(100, Math.round(v))}%`,
      guides: [{ y: 100, color: 'rgba(148, 163, 184, 0.32)', dash: [3, 4], label: '100% Pass' }],
      series,
      scatter: [0, 1, 2].map((c) => ({
        x: c + 1,
        y: seenRgb[c] ? 100 : 0,
        color: barColors[c].stroke,
        r: 4,
      })),
      badgeText: `Seen: ${seenName} (${seenRgb.join(',')})`,
      table: {
        title: 'Channel Multiplication (Light × Object × Filter)',
        headers: ['Channel', 'Light', 'Obj', 'Filter', 'Seen'],
        rows: tableRows,
      },
    });
  }
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'colourScattering',
  hideOpticalBench: true,
  sceneBackground: 0x070d1a,
  title: 'Colour Mixing & Rayleigh Scattering',
  shortTitle: 'Colour & Sky',
  formulaPreview: 'I ∝ 1/λ⁴ · C = L⊙O⊙F',
  description:
    'Discover why the sky is blue and sunsets are red via Rayleigh scattering (I ∝ 1/λ⁴), and explore RGB additive mixing, selective reflection, and CMY colour filter absorption.',
  iconSvg:
    '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.35"><circle cx="7.2" cy="7.2" r="4.1" stroke-opacity="0.92"/><circle cx="10.8" cy="7.2" r="4.1" stroke-opacity="0.78"/><circle cx="9" cy="10.6" r="4.1" stroke-opacity="0.86"/></svg>',

  cameraPreset: {
    pos3D: [0.0, 5.1, 16.6],
    target3D: [0.0, 2.0, 0.0],
    view2D: 'side',
    orthoHeight: 11.2,
    target2D: [0.0, 2.0, 0.0],
  },

  defaultParams: {
    experimentMode: 'rayleighSky',
    pathDepth: 4.5,
    redOn: true,
    greenOn: true,
    blueOn: true,
    objectColor: 'red',
    filterColor: 'none',
  },

  controls: [
    {
      key: 'experimentMode',
      type: 'segmented',
      label: 'Experiment Mode',
      options: [
        { label: 'Rayleigh Sky & Sunset', value: 'rayleighSky' },
        { label: 'RGB & Filters', value: 'rgbFilters' },
      ],
    },
    {
      key: 'pathDepth',
      type: 'range',
      label: 'Atmospheric Path (Noon→Sunset)',
      min: 1.0,
      max: 10.0,
      step: 0.2,
      decimals: 1,
      unit: 'AM',
      hint: '1.0 AM = Noon overhead · 9.0 AM = Fiery red sunset',
      enabledWhen: (p) => p.experimentMode === 'rayleighSky',
    },
    {
      key: 'redOn',
      type: 'toggle',
      label: 'Red Spotlight (R)',
      hint: '650 nm long-wavelength channel',
      enabledWhen: (p) => p.experimentMode === 'rgbFilters',
    },
    {
      key: 'greenOn',
      type: 'toggle',
      label: 'Green Spotlight (G)',
      hint: '550 nm mid-wavelength channel',
      enabledWhen: (p) => p.experimentMode === 'rgbFilters',
    },
    {
      key: 'blueOn',
      type: 'toggle',
      label: 'Blue Spotlight (B)',
      hint: '450 nm short-wavelength channel',
      enabledWhen: (p) => p.experimentMode === 'rgbFilters',
    },
    {
      key: 'objectColor',
      type: 'segmented',
      label: '3D Object Colour',
      options: [
        { label: 'White', value: 'white' },
        { label: 'Yellow', value: 'yellow' },
        { label: 'Red', value: 'red' },
        { label: 'Green', value: 'green' },
        { label: 'Cyan', value: 'cyan' },
      ],
      hint: 'White Card · Yellow Banana · Red Apple · Green Leaf · Cyan Sphere',
      enabledWhen: (p) => p.experimentMode === 'rgbFilters',
    },
    {
      key: 'filterColor',
      type: 'segmented',
      label: 'Colour Filter',
      options: [
        { label: 'None', value: 'none' },
        { label: 'Red', value: 'red' },
        { label: 'Green', value: 'green' },
        { label: 'Blue', value: 'blue' },
        { label: 'Yellow', value: 'yellow' },
        { label: 'Cyan', value: 'cyan' },
        { label: 'Magenta', value: 'magenta' },
      ],
      hint: 'Try Red Apple through Cyan Filter → Black!',
      enabledWhen: (p) => p.experimentMode === 'rgbFilters',
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    managedTextures = [];
    latestParams = null;
    activeMode = 'rayleighSky';

    rootGroup = new THREE.Group();
    rootGroup.name = 'colourScatteringRoot';
    scene.add(rootGroup);

    buildRayleighScene();
    buildRgbFiltersScene();
  },

  update(params) {
    if (!rootGroup) return;
    latestParams = { ...params };
    activeMode = params.experimentMode === 'rgbFilters' ? 'rgbFilters' : 'rayleighSky';

    const isRayleigh = activeMode === 'rayleighSky';
    if (rayleighGroup) rayleighGroup.visible = isRayleigh;
    if (rgbGroup) rgbGroup.visible = !isRayleigh;

    if (isRayleigh) {
      updateRayleighMode(params);
    } else {
      updateRgbFiltersMode(params);
    }
  },

  tick(elapsed) {
    if (!rootGroup) return;

    if (activeMode === 'rayleighSky') {
      // Gentle solar corona breathing & slow diffraction burst rotation
      if (sunCoronaInner && sunCoronaOuter && sunBurstSprite) {
        const b1 = 1 + 0.045 * Math.sin(elapsed * 2.1);
        const b2 = 1 + 0.035 * Math.cos(elapsed * 1.5);
        sunCoronaInner.scale.set(2.5 * b1, 2.5 * b1, 1);
        sunCoronaOuter.scale.set(4.2 * b2, 4.2 * b2, 1);
        sunBurstSprite.material.rotation = elapsed * 0.07;
        sunBurstSprite.material.opacity = 0.54 + 0.1 * Math.sin(elapsed * 2.3);
      }

      // Gentle Brownian thermal shimmer on suspended scattering molecules
      if (particlePoints && particleBase) {
        const pos = particlePoints.geometry.attributes.position;
        for (let i = 0; i < particleBase.length; i += 1) {
          const p = particleBase[i];
          const t = elapsed * p.speed + p.phase;
          const dx = Math.sin(t * 0.85) * p.amp;
          const dy = Math.cos(t * 1.15) * p.amp;
          const dz = Math.sin(t * 0.65 + 1.2) * p.amp;
          pos.setXYZ(i, p.x + dx, p.y + dy, p.z + dz);
        }
        pos.needsUpdate = true;
      }

      // Subtle breathing on horizon sun halo & scattered blue cloud puffs
      if (screenHaloSprite) {
        const sc = 2.3 + 0.14 * Math.sin(elapsed * 2.4);
        screenHaloSprite.scale.set(sc, sc, 1);
      }
      for (let i = 0; i < haloSprites.length; i += 1) {
        const sp = haloSprites[i];
        const pulse = 1 + 0.05 * Math.sin(elapsed * 1.7 + i * 0.55);
        sp.scale.set(2.9 * pulse, sp.userData.baseScaleY * pulse, 1);
      }
    } else if (activeMode === 'rgbFilters') {
      // Smooth turntable showcase rotation for the interactive 3D object
      if (objectPivot) {
        objectPivot.rotation.y = elapsed * 0.55;
      }
      // Subtle shimmer on active volumetric spotlight cones
      for (let i = 0; i < vennConeMeshes.length; i += 1) {
        const cone = vennConeMeshes[i];
        if (cone.visible) {
          cone.material.opacity = 0.22 + 0.03 * Math.sin(elapsed * 2.2 + i * 1.7);
        }
      }
    }
  },

  dispose(scene) {
    if (rootGroup) {
      scene.remove(rootGroup);
      disposeObject3D(rootGroup);
      rootGroup = null;
    }
    for (const tex of managedTextures) {
      tex?.dispose?.();
    }
    managedTextures = [];

    uiBridge = null;
    latestParams = null;
    activeMode = 'rayleighSky';

    rayleighGroup = null;
    sunCoreMesh = null;
    sunCoronaInner = null;
    sunCoronaOuter = null;
    sunBurstSprite = null;
    entrySunRay = null;
    exitSunRay = null;
    beamCoreMesh = null;
    beamGlowMesh = null;
    haloInnerMesh = null;
    haloOuterMesh = null;
    haloSprites = [];
    scatterRaylets = [];
    particlePoints = null;
    particleBase = null;
    screenDiscMat = null;
    screenHaloSprite = null;
    screenRingMat = null;
    depthBarFill = null;
    depthBarMat = null;
    rayleighStatusLabel = null;
    rayleighDepthLabel = null;

    rgbGroup = null;
    vennCanvas = null;
    vennCtx = null;
    vennTexture = null;
    vennSpotMeshes = [];
    vennConeMeshes = [];
    sourceLedMats = [];
    incChannelRays = [];
    reflChannelRays = [];
    transChannelRays = [];
    absorbMarksObj = [];
    absorbMarksFilter = [];
    objectPivot = null;
    objectModels = {};
    objectPrimaryMats = [];
    filterGlassGroup = null;
    filterGlassMat = null;
    filterFrameMat = null;
    filterRimMat = null;
    obsCanvas = null;
    obsCtx = null;
    obsTexture = null;
    rgbObjectLabel = null;
    rgbFilterLabel = null;
    rgbSeenLabel = null;
  },
};
