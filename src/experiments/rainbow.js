import * as THREE from 'three';
import {
  cauchyIndex,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  radToDeg,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

// ─── Shared Optical & Scene Constants ────────────────────────────────
const DISPERSION_STRENGTH = 1.15;
const SPECTRAL_COUNT = 9;
const ARC_SEGMENTS = 36;
const GROUND_Y = -1.6;

// Mode 1: 3D Arch & Cone (Open-sky outdoor scene)
const ARCH_EYE_POS = new THREE.Vector3(-7.8, 0.9, 0);
const ARCH_FEET_POS = new THREE.Vector3(-7.8, GROUND_Y, 0);
// Scaled so the entire primary (42°) and secondary (51°) arches + observer
// frame cleanly inside cameraPreset [-8.5, 5.2, 21.5] while preserving exact angles.
const ARCH_DIST = 8.6;
const ARCH_ANGULAR_SEGS = 128;
const ARCH_RADIAL_SEGS = 18;
const ARCH_CONE_RAY_COUNT = 6;
const RAIN_STREAK_COUNT = 160;

// Mode 2: Two-Droplet Color Ordering Diagram
const TD_PLATFORM_Y = -1.2;
const TD_OBS_POS = new THREE.Vector3(-4.8, TD_PLATFORM_Y, 0);
const TD_EYE_POS = new THREE.Vector3(-4.6, 1.35, 0);
const TD_SUN_POS = new THREE.Vector3(-8.5, 6.2, 0);
const TD_DROP_X = 2.6;
const TD_DROP_TOP_Y = 4.45;
const TD_DROP_BOT_Y = 1.95;
const TD_DROP_R = 0.72;
const TD_BAR_X = 7.4;
const TD_BAR_CENTER_Y = 4.34;
const TD_BAR_HEIGHT = 4.4;

// Mode 3: Single Spherical Droplet Ray Trace (XY plane)
const DROP_CX = 0.0;
const DROP_CY = 2.6;
const DROP_R = 2.65;
const INCIDENT_START_X = -8.6;
const EMERGENT_PRIMARY_LEN = 6.2;
const EMERGENT_SECONDARY_LEN = 5.6;

// ─── Module-Scoped Scene State ───────────────────────────────────────
let root = null;
let uiBridge = null;
let managedTextures = [];
let latestParams = null;

// Mode sub-groups
let skyDomeMesh = null;
let skyDomeMat = null;
let skyTexOutdoor = null;
let skyTexTwoDrop = null;
let skyTexSingle = null;
let archGroup = null;
let twoDropGroup = null;
let singleDropGroup = null;

// Mode 1: Arch & Cone references
let archPrimaryMesh = null;
let archSecondaryMesh = null;
let archAlexMesh = null;
let archInteriorMesh = null;
let archPrimaryMat = null;
let archSecondaryMat = null;
let archAlexMat = null;
let archInteriorMat = null;
let archConeMesh = null;
let archConeMat = null;
let archAntiSolarLine = null;
let archAntiSolarDot = null;
let archAntiSolarLabel = null;
let archBowPrimaryLabel = null;
let archBowSecondaryLabel = null;
let archAlexLabel = null;
let archSunMarker = null;
let archSunRays = [];
let archSunArrowheads = [];
let archConeRays = [];
let archConeSecondaryRays = [];
let archAngleArc1 = null;
let archAngleArc2 = null;
let archAngleLabel1 = null;
let archAngleLabel2 = null;
let archRainLines = null;
let archRainBase = null;
let archConeRayGroup = null;

// Mode 2: Two-Droplet references
let tdSunGroup = null;
let tdSunCorona = null;
let tdDropTopGroup = null;
let tdDropBotGroup = null;
let tdDropTopMat = null;
let tdDropBotMat = null;
let tdSunRayTop = null;
let tdSunRayBot = null;
let tdTopEyeRay = null;
let tdTopMissRay = null;
let tdBotEyeRay = null;
let tdBotMissRay = null;
let tdTopInternalA = null;
let tdTopInternalB = null;
let tdTopInternalC = null;
let tdBotInternalA = null;
let tdBotInternalB = null;
let tdBotInternalC = null;
let tdExtTop = null;
let tdExtBot = null;
let tdEyeHorizLine = null;
let tdBarMesh = null;
let tdBarMat = null;
let tdBarTexPrimary = null;
let tdBarTexSecondary = null;
let tdArcTop = null;
let tdArcBot = null;
let tdTopHitLabel = null;
let tdTopMissLabel = null;
let tdBotHitLabel = null;
let tdBotMissLabel = null;
let tdAngleTopLabel = null;
let tdAngleBotLabel = null;
let tdBarTitleLabel = null;
let tdModeNoteLabel = null;
let tdTopDropLabel = null;
let tdBotDropLabel = null;

// Mode 3: Single Droplet references
let dropletMat = null;
let rimMat = null;
let primaryGroup = null;
let secondaryGroup = null;
let pIncidentRay = null;
let pSeg1Rays = [];
let pSeg2Rays = [];
let pExitRays = [];
let pRefLine = null;
let pArcLine = null;
let pPhiLabel = null;
let pBounceDot = null;
let pBounceGlow = null;
let pEntryDot = null;
let pExitDot = null;

let sIncidentRay = null;
let sSeg1Rays = [];
let sSeg2Rays = [];
let sSeg3Rays = [];
let sExitRays = [];
let sRefLine = null;
let sArcLine = null;
let sPhiLabel = null;
let sBounce1Dot = null;
let sBounce2Dot = null;
let sBounceGlow1 = null;
let sBounceGlow2 = null;
let sEntryDot = null;
let sExitDot = null;

let spectralSamples = [];
let causticPrimaryActive = false;
let causticSecondaryActive = false;

// ─── Exact Optical & Dispersion Helpers ──────────────────────────────
function nWaterAt(nBase, lambdaNm) {
  return cauchyIndex(nBase, lambdaNm, DISPERSION_STRENGTH);
}

function descartesImpactB(n, order) {
  if (order === 1) {
    const val = (4 - n * n) / 3;
    return val > 0 && val < 1 ? Math.sqrt(val) : null;
  }
  const val = (9 - n * n) / 8;
  return val > 0 && val < 1 ? Math.sqrt(val) : null;
}

/**
 * Analytical viewing angle φ (deg) from the anti-solar direction for impact parameter b ∈ [0, 1].
 * Primary (1 bounce): φ₁ = 4r - 2i
 * Secondary (2 bounces): φ₂ = 180° + 2i - 6r
 */
function rainbowAngleDeg(b, n, order) {
  const bc = Math.max(0, Math.min(0.9999, b));
  const i = Math.asin(bc);
  const sinR = bc / Math.max(1.0001, n);
  if (sinR >= 1) return NaN;
  const r = Math.asin(sinR);
  return order === 1 ? radToDeg(4 * r - 2 * i) : radToDeg(Math.PI + 2 * i - 6 * r);
}

function descartesAngleDeg(nBase, lambdaNm, order) {
  const nLam = nWaterAt(nBase, lambdaNm);
  const bc = descartesImpactB(nLam, order);
  if (bc === null) return NaN;
  return rainbowAngleDeg(bc, nLam, order);
}

function rainbowBounds(nBase) {
  const phi1Red = descartesAngleDeg(nBase, 650, 1);
  const phi1Violet = descartesAngleDeg(nBase, 400, 1);
  const phi2Red = descartesAngleDeg(nBase, 650, 2);
  const phi2Violet = descartesAngleDeg(nBase, 400, 2);
  const bC1Red = descartesImpactB(nWaterAt(nBase, 650), 1);
  const bC2Red = descartesImpactB(nWaterAt(nBase, 650), 2);
  return { phi1Red, phi1Violet, phi2Red, phi2Violet, bC1Red, bC2Red };
}

/**
 * Exact 2D vector ray trace through a spherical raindrop in the XY plane.
 * Incoming sunlight travels along +X (1, 0).
 */
function traceDropletRay(b, n, bounces, side) {
  const bc = Math.max(0, Math.min(0.985, b));
  const y0 = side * bc;
  const x0 = -Math.sqrt(Math.max(0, 1 - y0 * y0));

  const dot2 = (ax, ay, bx, by) => ax * bx + ay * by;
  const norm2 = (ax, ay) => {
    const l = Math.hypot(ax, ay) || 1;
    return [ax / l, ay / l];
  };
  const refract2 = (dx, dy, nx, ny, eta) => {
    let nnx = nx;
    let nny = ny;
    if (dot2(dx, dy, nnx, nny) > 0) {
      nnx = -nnx;
      nny = -nny;
    }
    const cosI = Math.max(-1, Math.min(1, -dot2(dx, dy, nnx, nny)));
    const k = 1 - eta * eta * (1 - cosI * cosI);
    if (k < 0) {
      return norm2(dx + 2 * cosI * nnx, dy + 2 * cosI * nny);
    }
    const cosT = Math.sqrt(k);
    const scaleN = eta * cosI - cosT;
    return norm2(eta * dx + scaleN * nnx, eta * dy + scaleN * nny);
  };

  let px = x0;
  let py = y0;
  let [dx, dy] = refract2(1, 0, x0, y0, 1 / n);

  const toWorld = (lx, ly) => new THREE.Vector3(DROP_CX + lx * DROP_R, DROP_CY + ly * DROP_R, 0);
  const pointsLocal = [[px, py]];

  for (let k = 0; k <= bounces; k += 1) {
    const t = Math.max(0, -2 * dot2(px, py, dx, dy));
    px += t * dx;
    py += t * dy;
    const [unx, uny] = norm2(px, py);
    px = unx;
    py = uny;
    pointsLocal.push([px, py]);

    if (k < bounces) {
      const dn = dot2(dx, dy, px, py);
      [dx, dy] = norm2(dx - 2 * dn * px, dy - 2 * dn * py);
    }
  }

  const [outX, outY] = refract2(dx, dy, -px, -py, n);
  const phiDeg = radToDeg(Math.acos(Math.max(-1, Math.min(1, -outX))));

  return {
    worldPoints: pointsLocal.map(([lx, ly]) => toWorld(lx, ly)),
    dirOut: new THREE.Vector3(outX, outY, 0),
    iDeg: radToDeg(Math.asin(bc)),
    rDeg: radToDeg(Math.asin(bc / n)),
    phiDeg,
  };
}

// ─── Small Geometry & Label Helpers ──────────────────────────────────
function setArcGeometry(line, center, radius, startAngle, endAngle, zOffset = 0.02) {
  const pos = line.geometry.attributes.position;
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const t = i / ARC_SEGMENTS;
    const a = startAngle + (endAngle - startAngle) * t;
    pos.setXYZ(i, center.x + Math.cos(a) * radius, center.y + Math.sin(a) * radius, center.z + zOffset);
  }
  pos.needsUpdate = true;
}

function createArcLine(color, opacity = 0.88) {
  const pts = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Line(geom, mat);
}

function createMarkerDot(color, radius = 0.075, opacity = 0.95) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 14, 12),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      toneMapped: false,
      fog: false,
    })
  );
  mesh.renderOrder = 10;
  return mesh;
}

function createMarkerHalo(color, radius = 0.22, opacity = 0.35) {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.55, radius, 28),
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    })
  );
  mesh.renderOrder = 9;
  return mesh;
}

function replaceLabel(parent, oldSprite, text, position, options) {
  if (oldSprite && oldSprite.userData.labelText === text) {
    oldSprite.position.copy(position);
    return oldSprite;
  }
  if (oldSprite) {
    parent.remove(oldSprite);
    disposeObject3D(oldSprite);
  }
  const next = createTextSprite(text, options);
  next.userData.labelText = text;
  next.position.copy(position);
  parent.add(next);
  return next;
}

function registerTexture(tex) {
  managedTextures.push(tex);
  return tex;
}

// ─── Procedural Canvas Textures ──────────────────────────────────────
function createSkyTexture(variant) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, 0, 512);
  if (variant === 'outdoor') {
    // Rich dusk-cerulean zenith → misty stormy horizon
    g.addColorStop(0.0, '#091833');
    g.addColorStop(0.24, '#133163');
    g.addColorStop(0.42, '#245896');
    g.addColorStop(0.505, '#4c80b4');
    g.addColorStop(0.545, '#6b94bd');
    g.addColorStop(0.59, '#2a4146');
    g.addColorStop(1.0, '#101d1d');
  } else if (variant === 'twodrop') {
    // Slightly softer open daylight-dusk sky so rays, sun & droplets pop
    g.addColorStop(0.0, '#0a1936');
    g.addColorStop(0.32, '#133466');
    g.addColorStop(0.52, '#25528a');
    g.addColorStop(0.68, '#173257');
    g.addColorStop(1.0, '#0b182e');
  } else {
    // Deep optical slate-navy for high-contrast laser ray tracing
    g.addColorStop(0.0, '#040a16');
    g.addColorStop(0.55, '#09162e');
    g.addColorStop(1.0, '#060c1a');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  if (variant === 'outdoor') {
    // Soft painted high-altitude cloud wisps near horizon
    for (let i = 0; i < 24; i += 1) {
      const cx = (i * 73) % 512;
      const cy = 205 + Math.sin(i * 2.1) * 32;
      const rx = 55 + (i % 5) * 18;
      const ry = 10 + (i % 3) * 7;
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      cg.addColorStop(0, 'rgba(198, 218, 240, 0.14)');
      cg.addColorStop(1, 'rgba(198, 218, 240, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return registerTexture(tex);
}

function createMeadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Subtle radial evening meadow gradient (lush olive-emerald center → moody dusk rim)
  const rg = ctx.createRadialGradient(256, 256, 18, 256, 256, 256);
  rg.addColorStop(0.0, '#3a6642');
  rg.addColorStop(0.32, '#2d5539');
  rg.addColorStop(0.68, '#1f3e2f');
  rg.addColorStop(1.0, '#122626');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 512);

  // Organic dappled grass texture
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i += 1) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 4 + rand() * 14;
    const light = rand() > 0.45;
    ctx.fillStyle = light ? 'rgba(96, 152, 92, 0.08)' : 'rgba(18, 42, 26, 0.12)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

function createWoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#6f4e34';
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let row = 0; row < 8; row += 1) {
    const shade = (row % 2 === 0 ? 8 : -7) + ((row * 13) % 9) - 4;
    ctx.fillStyle = `rgb(${112 + shade}, ${78 + Math.round(shade * 0.7)}, ${50 + Math.round(shade * 0.5)})`;
    ctx.fillRect(0, row * plankH + 1, 256, plankH - 2);
    // Subtle grain line
    ctx.strokeStyle = 'rgba(42, 26, 14, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, row * plankH + plankH * 0.45);
    ctx.bezierCurveTo(85, row * plankH + plankH * 0.32, 170, row * plankH + plankH * 0.62, 256, row * plankH + plankH * 0.44);
    ctx.stroke();
    // Gap shadow
    ctx.fillStyle = 'rgba(28, 16, 8, 0.55)';
    ctx.fillRect(0, row * plankH, 256, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

/**
 * 1D radial spectrum texture for the 3D rainbow arc shader.
 * reverse = false → Primary (v=0 inner violet → v=1 outer red)
 * reverse = true  → Secondary (v=0 inner red → v=1 outer violet)
 */
function createSpectrumBandTexture(reverse = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(4, 256);

  for (let py = 0; py < 256; py += 1) {
    // Canvas y=0 is top (v=1 in UV with flipY=true)
    const v = 1 - py / 255;
    const t = reverse ? 1 - v : v;
    const nm = 400 + t * 280;
    const rgb = wavelengthToRGB(nm);

    // Smooth atmospheric feather on both inner and outer edges
    const edgeIn = Math.min(1, v / 0.22);
    const edgeOut = Math.min(1, (1 - v) / 0.20);
    const smoothIn = edgeIn * edgeIn * (3 - 2 * edgeIn);
    const smoothOut = edgeOut * edgeOut * (3 - 2 * edgeOut);
    const env = smoothIn * smoothOut;
    const boost = 0.28 + 0.72 * env;

    const r = Math.min(255, Math.round(rgb.r255 * boost * 1.15));
    const g = Math.min(255, Math.round(rgb.g255 * boost * 1.12));
    const b = Math.min(255, Math.round(rgb.b255 * boost * 1.15));
    const a = Math.round(env * 255);

    for (let px = 0; px < 4; px += 1) {
      const idx = (py * 4 + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return registerTexture(tex);
}

function createVerticalSpectrumBarTexture(reversed = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < 256; y += 1) {
    const t = y / 255; // 0 = top, 1 = bottom
    const nm = reversed ? 400 + t * 280 : 680 - t * 280;
    const rgb = wavelengthToRGB(nm);
    ctx.fillStyle = rgb.css;
    ctx.fillRect(0, y, 64, 1);
  }
  // Subtle rounded glass sheen
  const sheen = ctx.createLinearGradient(0, 0, 64, 0);
  sheen.addColorStop(0.0, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(0.75, 'rgba(0,0,0,0.05)');
  sheen.addColorStop(1.0, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

function createRadialGlowTexture(innerRgba, midRgba, outerRgba = 'rgba(0,0,0,0)') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  g.addColorStop(0.0, innerRgba);
  g.addColorStop(0.35, midRgba);
  g.addColorStop(1.0, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

// ─── Reusable 3D Stylized Props ──────────────────────────────────────
function createObserverFigure(feetPos, facing = 1) {
  const g = new THREE.Group();
  g.position.copy(feetPos);

  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
  const coatMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.58, metalness: 0.05 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c29b, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1f1916, roughness: 0.8 });

  // Legs
  for (const dz of [-0.14, 0.14]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.72, 6, 12), pantsMat);
    leg.position.set(0, 0.52, dz);
    g.add(leg);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.19), shoeMat);
    shoe.position.set(0.07 * facing, 0.055, dz);
    g.add(shoe);
  }

  // Torso (warm teal field jacket)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.62, 8, 14), coatMat);
  torso.scale.set(0.86, 1.0, 1.12);
  torso.position.set(0, 1.38, 0);
  g.add(torso);

  // Subtle folded collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 18), collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0.02 * facing, 1.88, 0);
  g.add(collar);

  // Arms gently resting at sides (front arm raised slightly gesturing toward sky)
  const backArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.58, 6, 10), coatMat);
  backArm.position.set(-0.04 * facing, 1.38, -0.34);
  backArm.rotation.z = 0.08 * facing;
  g.add(backArm);

  const frontArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.55, 6, 10), coatMat);
  frontArm.position.set(0.16 * facing, 1.48, 0.32);
  frontArm.rotation.z = -0.68 * facing;
  g.add(frontArm);

  // Head tilted slightly upward looking at the rainbow
  const headGroup = new THREE.Group();
  headGroup.position.set(0.04 * facing, 2.24, 0);
  headGroup.rotation.z = 0.16 * facing;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 16), skinMat);
  headGroup.add(head);

  // Hair cap sitting on back-top of head
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.285, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.rotation.z = 0.42 * facing;
  hair.position.set(-0.03 * facing, 0.03, 0);
  headGroup.add(hair);

  // Tiny eye markers on facing side
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  for (const dz of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), eyeMat);
    eye.position.set(0.24 * facing, 0.02, dz);
    headGroup.add(eye);
  }
  g.add(headGroup);

  // Crisp glowing eye-vertex dot at exact optical reference point (feetPos.y + 2.50)
  const eyeDot = createMarkerDot(0x7dd3fc, 0.068, 0.95);
  eyeDot.position.set(0.20 * facing, 2.50, 0);
  g.add(eyeDot);

  return g;
}

function createWoodenPlatform(x, yTop, z, width = 2.6, depth = 2.2, woodTex = null) {
  const g = new THREE.Group();
  g.position.set(x, yTop, z);

  const deckMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0xd9b894,
    roughness: 0.78,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1c,
    roughness: 0.85,
  });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, depth), deckMat);
  deck.position.y = -0.08;
  g.add(deck);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.12, depth + 0.16), trimMat);
  frame.position.y = -0.2;
  g.add(frame);

  return g;
}

function createCloudCluster(scale = 1.0, tintHex = 0xdbeafe, shadowHex = 0x64748b) {
  const g = new THREE.Group();
  const puffs = [
    [-1.4, -0.1, 0.0, 0.95, 0.65, 0.75],
    [-0.55, 0.25, 0.15, 1.2, 0.85, 0.9],
    [0.5, 0.35, -0.1, 1.35, 0.92, 0.95],
    [1.45, 0.0, 0.05, 0.95, 0.68, 0.8],
    [0.0, -0.22, 0.0, 1.8, 0.55, 0.95],
  ];
  const topMat = new THREE.MeshStandardMaterial({
    color: tintHex,
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.86,
  });
  const botMat = new THREE.MeshStandardMaterial({
    color: shadowHex,
    roughness: 0.98,
    metalness: 0.0,
    transparent: true,
    opacity: 0.72,
  });
  puffs.forEach(([px, py, pz, sx, sy, sz], idx) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), idx === 4 ? botMat : topMat);
    mesh.position.set(px, py, pz);
    mesh.scale.set(sx, sy, sz);
    g.add(mesh);
  });
  g.scale.setScalar(scale);
  return g;
}

// ─── Custom 3D Rainbow Arch Ribbon Builder (Exact Ground Clipping) ───
function createArchRibbonGeometry(angSegs = ARCH_ANGULAR_SEGS, radSegs = ARCH_RADIAL_SEGS) {
  const vertCount = (angSegs + 1) * (radSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  for (let i = 0; i <= angSegs; i += 1) {
    const u = i / angSegs;
    for (let j = 0; j <= radSegs; j += 1) {
      const v = j / radSegs;
      const vi = i * (radSegs + 1) + j;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
    }
  }
  for (let i = 0; i < angSegs; i += 1) {
    for (let j = 0; j < radSegs; j += 1) {
      const a = i * (radSegs + 1) + j;
      const b = (i + 1) * (radSegs + 1) + j;
      const c = (i + 1) * (radSegs + 1) + (j + 1);
      const d = i * (radSegs + 1) + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

function updateArchRibbonGeometry(mesh, center, vAxis, rIn, rOut, maxAlphaAngle = Math.PI * 0.995) {
  const pos = mesh.geometry.attributes.position;
  let vi = 0;
  for (let i = 0; i <= ARCH_ANGULAR_SEGS; i += 1) {
    const t = i / ARCH_ANGULAR_SEGS;
    const alpha = -maxAlphaAngle + 2 * maxAlphaAngle * t;
    const ca = Math.cos(alpha);
    const sa = Math.sin(alpha);
    for (let j = 0; j <= ARCH_RADIAL_SEGS; j += 1) {
      const vr = j / ARCH_RADIAL_SEGS;
      const r = rIn + (rOut - rIn) * vr;
      const px = center.x + r * ca * vAxis.x;
      const py = center.y + r * ca * vAxis.y;
      const pz = center.z + r * sa;
      pos.setXYZ(vi, px, py, pz);
      vi += 1;
    }
  }
  pos.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function createArchBowShaderMaterial(spectrumTex, opacity = 0.85, additive = true) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: spectrumTex },
      uOpacity: { value: opacity },
      uGroundY: { value: GROUND_Y },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldY = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uTex;
      uniform float uOpacity;
      uniform float uGroundY;
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        float groundFade = smoothstep(uGroundY - 0.02, uGroundY + 0.65, vWorldY);
        if (groundFade <= 0.002) discard;
        vec4 c = texture2D(uTex, vec2(0.5, vUv.y));
        gl_FragColor = vec4(c.rgb * groundFade, c.a * uOpacity * groundFade);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
}

function createSolidBandShaderMaterial(colorHex, opacity = 0.35, innerFeather = 0.08, outerFeather = 0.08) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uGroundY: { value: GROUND_Y },
      uInF: { value: innerFeather },
      uOutF: { value: outerFeather },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldY = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uGroundY;
      uniform float uInF;
      uniform float uOutF;
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        float gFade = smoothstep(uGroundY - 0.02, uGroundY + 0.55, vWorldY);
        if (gFade <= 0.002) discard;
        float eIn = uInF > 0.001 ? smoothstep(0.0, uInF, vUv.y) : 1.0;
        float eOut = uOutF > 0.001 ? smoothstep(1.0, 1.0 - uOutF, vUv.y) : 1.0;
        float a = uOpacity * gFade * eIn * eOut;
        gl_FragColor = vec4(uColor, a);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

function createConeShellMesh() {
  // Open-ended subtle translucent cone connecting eyePos to the primary arch rim
  const segs = 72;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices = [];
  for (let i = 0; i <= segs; i += 1) {
    uvs[i * 4] = i / segs;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = i / segs;
    uvs[i * 4 + 3] = 1;
  }
  for (let i = 0; i < segs; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, b, d, b, c, d);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);

  archConeMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xf87171) },
      uOpacity: { value: 0.085 },
      uGroundY: { value: GROUND_Y },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldY = wp.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uGroundY;
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        float gFade = smoothstep(uGroundY - 0.02, uGroundY + 0.55, vWorldY);
        float lenFade = 0.35 + 0.65 * vUv.y;
        gl_FragColor = vec4(uColor, uOpacity * gFade * lenFade);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  const mesh = new THREE.Mesh(geom, archConeMat);
  mesh.renderOrder = 1;
  mesh.userData.segs = segs;
  return mesh;
}

function updateConeShell(mesh, apex, center, vAxis, radius) {
  const segs = mesh.userData.segs;
  const pos = mesh.geometry.attributes.position;
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const alpha = -Math.PI + 2 * Math.PI * t;
    const px = center.x + radius * Math.cos(alpha) * vAxis.x;
    const py = Math.max(GROUND_Y - 0.05, center.y + radius * Math.cos(alpha) * vAxis.y);
    const pz = center.z + radius * Math.sin(alpha);
    pos.setXYZ(i * 2, apex.x, apex.y, apex.z);
    pos.setXYZ(i * 2 + 1, px, py, pz);
  }
  pos.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function createArrowheadCone(color = 0xfef08a, radius = 0.13, height = 0.36) {
  const mesh = new THREE.Mesh(
    new THREE.ConeGeometry(radius, height, 10),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false, fog: false })
  );
  mesh.renderOrder = 10;
  return mesh;
}

// ─── Sky / Observer Preview Canvas ───────────────────────────────────
function drawSkyPreview(ctx, w, h, params, bounds, metrics) {
  ctx.clearRect(0, 0, w, h);

  const isWhite = params.sceneMode !== 'singleDrop' || params.sourceMode === 'white';
  const showPrimary = params.rainbowOrder === 'primary' || params.rainbowOrder === 'both';
  const showSecondary = params.rainbowOrder === 'secondary' || params.rainbowOrder === 'both';
  const nRef = params.nWater;

  // Sky background gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#071429');
  bg.addColorStop(0.55, '#12305c');
  bg.addColorStop(1, '#264d7d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const horizonY = h * 0.88;
  const antiX = w * 0.5;
  const maxVisibleDeg = 60;
  const degToPx = Math.min(w * 0.47, horizonY - 8) / maxVisibleDeg;

  // In arch3d, lower the anti-solar point below the horizon as Sun climbs
  const sunAltOffset = params.sceneMode === 'arch3d' ? params.sunAltitude : 0;
  const antiY = horizonY + sunAltOffset * degToPx;

  const { phi1Red, phi1Violet, phi2Red, phi2Violet } = bounds;

  // Clip sky above horizon
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, horizonY + 1);
  ctx.clip();

  // Brightened sky inside Primary Bow
  if (Number.isFinite(phi1Violet) && phi1Violet > 1) {
    const innerR = Math.max(1, phi1Violet * degToPx);
    const brightGrad = ctx.createRadialGradient(antiX, antiY, 0, antiX, antiY, innerR);
    brightGrad.addColorStop(0, 'rgba(186, 224, 255, 0.24)');
    brightGrad.addColorStop(0.8, 'rgba(147, 197, 253, 0.16)');
    brightGrad.addColorStop(1, 'rgba(147, 197, 253, 0.08)');
    ctx.fillStyle = brightGrad;
    ctx.beginPath();
    ctx.arc(antiX, antiY, innerR, Math.PI, 0, false);
    ctx.fill();
  }

  // Alexander's Dark Band strictly between φ₁_red and φ₂_red
  if (Number.isFinite(phi1Red) && Number.isFinite(phi2Red) && phi2Red > phi1Red) {
    const rIn = phi1Red * degToPx;
    const rOut = phi2Red * degToPx;
    ctx.strokeStyle = 'rgba(2, 6, 16, 0.64)';
    ctx.lineWidth = Math.max(2, rOut - rIn);
    ctx.beginPath();
    ctx.arc(antiX, antiY, 0.5 * (rIn + rOut), Math.PI, 0, false);
    ctx.stroke();
  }

  const drawSpectralArc = (order, alphaScale) => {
    if (isWhite) {
      const steps = 26;
      const samples = whiteLightSamples(steps, 400, 680);
      const bandPx = Math.max(1.2, 0.36 * degToPx);
      for (const s of samples) {
        const phi = descartesAngleDeg(nRef, s.nm, order);
        if (!Number.isFinite(phi) || phi <= 0.5 || phi > maxVisibleDeg + 6) continue;
        ctx.strokeStyle = `rgba(${s.rgb.r255}, ${s.rgb.g255}, ${s.rgb.b255}, ${0.56 * alphaScale})`;
        ctx.lineWidth = bandPx;
        ctx.beginPath();
        ctx.arc(antiX, antiY, phi * degToPx, Math.PI, 0, false);
        ctx.stroke();
      }
    } else {
      const monoRgb = wavelengthToRGB(params.wavelength);
      const phi = descartesAngleDeg(nRef, params.wavelength, order);
      if (Number.isFinite(phi) && phi > 0.5) {
        ctx.strokeStyle = `rgba(${monoRgb.r255}, ${monoRgb.g255}, ${monoRgb.b255}, ${0.28 * alphaScale})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(antiX, antiY, phi * degToPx, Math.PI, 0, false);
        ctx.stroke();
        ctx.strokeStyle = `rgba(${monoRgb.r255}, ${monoRgb.g255}, ${monoRgb.b255}, ${0.95 * alphaScale})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(antiX, antiY, phi * degToPx, Math.PI, 0, false);
        ctx.stroke();
      }
    }
  };

  drawSpectralArc(1, showPrimary ? 1.0 : 0.22);
  drawSpectralArc(2, showSecondary ? 0.54 : 0.14);

  // Subtle dashed guide rings
  ctx.setLineDash([2, 3]);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
  for (const ang of [phi1Red, phi2Red]) {
    if (!Number.isFinite(ang)) continue;
    ctx.beginPath();
    ctx.arc(antiX, antiY, ang * degToPx, Math.PI * 1.1, Math.PI * 1.9, false);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Single droplet live markers OR arch apex labels
  if (params.sceneMode === 'singleDrop') {
    const markerAngle = -0.92;
    const markerColor = isWhite ? '#f8fafc' : wavelengthToRGB(params.wavelength).hexString;
    const drawMarker = (phi, label, ringColor) => {
      if (!Number.isFinite(phi) || phi < 0 || phi > maxVisibleDeg + 2) return;
      const mx = antiX + Math.cos(markerAngle) * phi * degToPx;
      const my = antiY + Math.sin(markerAngle) * phi * degToPx;
      if (my < 6 || my > horizonY) return;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(mx, my, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ringColor;
      ctx.beginPath();
      ctx.arc(mx, my, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "600 9.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, mx + 7, my);
    };
    if (showPrimary) drawMarker(metrics.phi1Active, `φ₁ ${metrics.phi1Active.toFixed(1)}°`, markerColor);
    if (showSecondary) drawMarker(metrics.phi2Active, `φ₂ ${metrics.phi2Active.toFixed(1)}°`, '#fbbf24');
  } else {
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    if (showPrimary && Number.isFinite(phi1Red)) {
      const topY = antiY - phi1Red * degToPx;
      if (topY > 14 && topY < horizonY - 2) {
        ctx.fillStyle = 'rgba(254, 202, 202, 0.95)';
        ctx.fillText(`Primary ${(phi1Red - sunAltOffset).toFixed(0)}° alt`, antiX, Math.max(14, topY + 12));
      }
    }
    if (showSecondary && Number.isFinite(phi2Red)) {
      const topY2 = antiY - phi2Red * degToPx;
      if (topY2 > 10 && topY2 < horizonY - 2) {
        ctx.fillStyle = 'rgba(253, 224, 71, 0.88)';
        ctx.fillText(`2° ${(phi2Red - sunAltOffset).toFixed(0)}°`, antiX, Math.max(11, topY2 - 3));
      }
    }
    if (showPrimary && showSecondary && Number.isFinite(phi1Red) && Number.isFinite(phi2Red)) {
      const bandY = antiY - 0.5 * (phi1Red + phi2Red) * degToPx;
      if (bandY > 16 && bandY < horizonY - 12) {
        ctx.font = "500 8px 'Inter', sans-serif";
        ctx.fillStyle = 'rgba(148, 163, 184, 0.82)';
        ctx.fillText("Alexander's Band", antiX, bandY + 3);
      }
    }
  }

  // If primary sunk below horizon in arch3d, show concise indicator
  if (params.sceneMode === 'arch3d' && Number.isFinite(phi1Red) && sunAltOffset >= phi1Red) {
    ctx.font = "600 9.5px 'Inter', sans-serif";
    ctx.fillStyle = 'rgba(252, 165, 165, 0.92)';
    ctx.textAlign = 'center';
    ctx.fillText('Primary bow below horizon!', antiX, horizonY - 12);
  }

  ctx.restore();

  // Soft meadow ground strip
  ctx.fillStyle = '#152c22';
  ctx.fillRect(0, horizonY + 1, w, h - horizonY);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 0.5);
  ctx.lineTo(w, horizonY + 0.5);
  ctx.stroke();

  // Anti-solar marker on horizon (or arrow downward when sunk below)
  if (antiY <= horizonY + 6) {
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.8)';
    ctx.beginPath();
    ctx.arc(antiX, horizonY, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.font = "500 8.5px 'Inter', sans-serif";
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const caption =
    params.sceneMode === 'arch3d'
      ? `Anti-solar point (${sunAltOffset}° below horizon)`
      : 'Anti-solar point (Sun behind observer)';
  ctx.fillText(caption, antiX, horizonY + 4);
}

// ─── Build Mode 1: Open-Air 3D Rainbow Arch & Cone ───────────────────
function buildArchScene(woodTex, meadowTex) {
  archGroup = new THREE.Group();
  archGroup.name = 'rainbowArch3D';

  // Wide lush grassy meadow disk
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(72, 64),
    new THREE.MeshStandardMaterial({
      map: meadowTex,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  ground.receiveShadow = true;
  archGroup.add(ground);

  // Subtle distant misty horizon hills silhouette ring
  const hillMat = new THREE.MeshStandardMaterial({
    color: 0x1a3036,
    roughness: 0.98,
    transparent: true,
    opacity: 0.65,
  });
  const hillSpecs = [
    [-22, -32, 16, 4.2, 8],
    [8, -36, 22, 5.2, 10],
    [32, -26, 18, 4.0, 9],
    [-26, 24, 17, 3.8, 8],
    [22, 30, 19, 4.4, 9],
    [38, 2, 20, 5.0, 14],
  ];
  for (const [hx, hz, sx, sy, sz] of hillSpecs) {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), hillMat);
    hill.position.set(hx, GROUND_Y - 0.8, hz);
    hill.scale.set(sx, sy, sz);
    archGroup.add(hill);
  }

  // Stylized fluffy 3D cloud clusters near horizon & arch bases
  const cloudPlacements = [
    [13.5, 0.2, -11.5, 1.8, 0xdbeafe, 0x5d7698],
    [15.0, 0.6, 10.5, 1.9, 0xdbeafe, 0x5d7698],
    [-1.5, 11.2, -18.0, 2.2, 0xe2e8f0, 0x7b93b3],
    [18.5, 9.6, -15.0, 2.4, 0xcbd5e1, 0x526b8c],
    [16.0, 10.8, 14.5, 2.0, 0xdbeafe, 0x627c9e],
    [4.0, -0.7, -14.5, 1.45, 0xcbd5e1, 0x4b6280],
    [5.5, -0.65, 13.8, 1.35, 0xcbd5e1, 0x4b6280],
    [-13.5, 10.6, -10.0, 1.85, 0xf1f5f9, 0x8ea4bf],
  ];
  for (const [cx, cy, cz, sc, tint, shade] of cloudPlacements) {
    const cl = createCloudCluster(sc, tint, shade);
    cl.position.set(cx, cy, cz);
    cl.rotation.y = (cx + cz) * 0.08;
    archGroup.add(cl);
  }

  // Subtle ambient warm-daylight fill for the outdoor scene
  const sunFill = new THREE.DirectionalLight(0xfff1d6, 1.15);
  sunFill.position.set(-18, 16, 12);
  archGroup.add(sunFill);
  const hemiFill = new THREE.HemisphereLight(0x93c5fd, 0x2d4a36, 0.85);
  archGroup.add(hemiFill);

  // Wooden observation platform + Observer standing at (-7.8, -1.6, 0)
  archGroup.add(createWoodenPlatform(ARCH_FEET_POS.x, GROUND_Y, ARCH_FEET_POS.z, 2.6, 2.1, woodTex));
  archGroup.add(createObserverFigure(ARCH_FEET_POS, 1));

  const obsLabel = createTextSprite('Observer', {
    fontSize: 25,
    color: '#e2e8f0',
    bg: 'rgba(8, 16, 30, 0.72)',
    borderColor: 'rgba(148, 163, 184, 0.35)',
    scale: 0.009,
  });
  obsLabel.position.set(ARCH_FEET_POS.x - 0.1, GROUND_Y - 0.58, 0.6);
  archGroup.add(obsLabel);

  // Soft interior brightened sky disk (inside primary bow)
  archInteriorMat = createSolidBandShaderMaterial(0xbae6fd, 0.14, 0.0, 0.15);
  archInteriorMesh = new THREE.Mesh(createArchRibbonGeometry(96, 6), archInteriorMat);
  archInteriorMesh.renderOrder = 1;
  archGroup.add(archInteriorMesh);

  // Alexander's Dark Band (between primary outer red & secondary inner red)
  archAlexMat = createSolidBandShaderMaterial(0x030816, 0.44, 0.14, 0.14);
  archAlexMesh = new THREE.Mesh(createArchRibbonGeometry(96, 6), archAlexMat);
  archAlexMesh.renderOrder = 2;
  archGroup.add(archAlexMesh);

  // Primary Rainbow Arch (Red outer, Violet inner, luminous additive blend)
  const primaryTex = createSpectrumBandTexture(false);
  archPrimaryMat = createArchBowShaderMaterial(primaryTex, 0.92, true);
  archPrimaryMesh = new THREE.Mesh(createArchRibbonGeometry(), archPrimaryMat);
  archPrimaryMesh.renderOrder = 4;
  archGroup.add(archPrimaryMesh);

  // Secondary Rainbow Arch (Reversed Red inner / Violet outer, dimmer ~42%)
  const secondaryTex = createSpectrumBandTexture(true);
  archSecondaryMat = createArchBowShaderMaterial(secondaryTex, 0.42, true);
  archSecondaryMesh = new THREE.Mesh(createArchRibbonGeometry(), archSecondaryMat);
  archSecondaryMesh.renderOrder = 4;
  archGroup.add(archSecondaryMesh);

  // Subtle glowing 42° viewing cone shell from observer's eye to primary bow
  archConeMesh = createConeShellMesh();
  archGroup.add(archConeMesh);

  // Anti-solar axis & target marker
  archAntiSolarLine = createDashedLine(
    ARCH_EYE_POS,
    new THREE.Vector3(ARCH_EYE_POS.x + ARCH_DIST, ARCH_EYE_POS.y, 0),
    0x93c5fd,
    0.34,
    0.2,
    0.88
  );
  archAntiSolarLine.material.fog = false;
  archGroup.add(archAntiSolarLine);
  archAntiSolarDot = createMarkerDot(0x7dd3fc, 0.14, 0.95);
  archGroup.add(archAntiSolarDot);

  // Compact glowing Sun indicator behind-left-above the observer
  archSunMarker = new THREE.Group();
  const sCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.52, 20, 16),
    new THREE.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false, fog: false })
  );
  const sGlowTex = createRadialGlowTexture(
    'rgba(255, 250, 210, 0.95)',
    'rgba(251, 191, 36, 0.35)',
    'rgba(251, 191, 36, 0.0)'
  );
  const sHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sHalo.scale.set(3.2, 3.2, 1);
  archSunMarker.add(sCore, sHalo);
  const sunLbl = createTextSprite('Sunlight', {
    fontSize: 26,
    color: '#fef08a',
    bg: 'rgba(20, 16, 6, 0.72)',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    scale: 0.009,
  });
  sunLbl.position.set(0, 0.92, 0);
  archSunMarker.add(sunLbl);
  archGroup.add(archSunMarker);

  // Cone rays & parallel sunlight rays group (toggled by showConeRays)
  archConeRayGroup = new THREE.Group();
  archSunRays = [];
  archSunArrowheads = [];
  archConeRays = [];
  archConeSecondaryRays = [];
  for (let i = 0; i < ARCH_CONE_RAY_COUNT; i += 1) {
    const sunRay = createLaserRay(0xfef08a, 0.026, 0.068);
    archSunRays.push(sunRay);
    archConeRayGroup.add(sunRay);

    const arrow = createArrowheadCone(0xfde047, 0.11, 0.32);
    archSunArrowheads.push(arrow);
    archConeRayGroup.add(arrow);

    const coneRay = createLaserRay(0xf87171, 0.032, 0.085);
    archConeRays.push(coneRay);
    archConeRayGroup.add(coneRay);
  }
  for (let i = 0; i < 3; i += 1) {
    const sConeRay = createLaserRay(0xa78bfa, 0.022, 0.056);
    archConeSecondaryRays.push(sConeRay);
    archConeRayGroup.add(sConeRay);
  }

  archAngleArc1 = createArcLine(0xfca5a5, 0.92);
  archAngleArc2 = createArcLine(0xfde047, 0.8);
  archConeRayGroup.add(archAngleArc1, archAngleArc2);
  archGroup.add(archConeRayGroup);

  // Subtle animated rain curtain streaks in the mid-distance
  const rainPos = new Float32Array(RAIN_STREAK_COUNT * 2 * 3);
  archRainBase = [];
  let rSeed = 9001;
  const rRand = () => {
    rSeed = (rSeed * 48271) % 2147483647;
    return (rSeed - 1) / 2147483646;
  };
  for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
    const rx = -2.0 + rRand() * 11.5;
    const ry = GROUND_Y + rRand() * 11.5;
    const rz = -12.0 + rRand() * 24.0;
    const len = 0.45 + rRand() * 0.45;
    archRainBase.push({ x: rx, y: ry, z: rz, len, speed: 3.8 + rRand() * 2.5 });
    rainPos[i * 6] = rx;
    rainPos[i * 6 + 1] = ry;
    rainPos[i * 6 + 2] = rz;
    rainPos[i * 6 + 3] = rx - 0.1;
    rainPos[i * 6 + 4] = ry - len;
    rainPos[i * 6 + 5] = rz;
  }
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  archRainLines = new THREE.LineSegments(
    rainGeom,
    new THREE.LineBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
      fog: false,
    })
  );
  archRainLines.renderOrder = 5;
  archGroup.add(archRainLines);

  root.add(archGroup);
}

// ─── Build Mode 2: Two-Droplet Color Ordering Diagram ────────────────
function buildTwoDropScene(woodTex) {
  twoDropGroup = new THREE.Group();
  twoDropGroup.name = 'rainbowTwoDroplet';

  // Crisp studio-sky lighting for glass raindrops
  const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.45);
  sunLight.position.copy(TD_SUN_POS);
  twoDropGroup.add(sunLight);
  twoDropGroup.add(new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.9));

  // Glowing 3D Sun high-left
  tdSunGroup = new THREE.Group();
  tdSunGroup.position.copy(TD_SUN_POS);
  const sunCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 28, 22),
    new THREE.MeshBasicMaterial({ color: 0xfffce8, toneMapped: false, fog: false })
  );
  const sunHaloTex = createRadialGlowTexture(
    'rgba(255, 248, 196, 0.95)',
    'rgba(251, 191, 36, 0.42)',
    'rgba(251, 191, 36, 0.0)'
  );
  tdSunCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: sunHaloTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  tdSunCorona.scale.set(5.4, 5.4, 1);

  // Subtle decorative corona rays around Sun
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.95, 6), rayMat);
    spike.position.set(Math.cos(a) * 1.45, Math.sin(a) * 1.45, -0.05);
    spike.rotation.z = a - Math.PI / 2;
    tdSunGroup.add(spike);
  }
  tdSunGroup.add(sunCore, tdSunCorona);
  twoDropGroup.add(tdSunGroup);

  const sunLabel = createTextSprite('Sun', {
    fontSize: 28,
    color: '#fef08a',
    bg: 'rgba(20, 14, 4, 0.72)',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    scale: 0.0095,
  });
  sunLabel.position.set(TD_SUN_POS.x, TD_SUN_POS.y - 1.45, 0);
  twoDropGroup.add(sunLabel);

  // Wooden platform + Observer on left
  twoDropGroup.add(createWoodenPlatform(TD_OBS_POS.x, TD_PLATFORM_Y, 0, 2.5, 2.0, woodTex));
  twoDropGroup.add(createObserverFigure(TD_OBS_POS, 1));

  const obsLbl = createTextSprite('Observer', {
    fontSize: 26,
    color: '#e2e8f0',
    bg: 'rgba(8, 16, 30, 0.74)',
    borderColor: 'rgba(148, 163, 184, 0.35)',
    scale: 0.009,
  });
  obsLbl.position.set(TD_OBS_POS.x, TD_PLATFORM_Y - 0.62, 0.2);
  twoDropGroup.add(obsLbl);

  // Helper to build a glossy suspended glass raindrop
  const makeDrop = (yPos) => {
    const g = new THREE.Group();
    g.position.set(TD_DROP_X, yPos, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xcbeeff,
      roughness: 0.03,
      metalness: 0.0,
      transmission: 0.9,
      ior: 1.333,
      thickness: 0.9,
      transparent: true,
      opacity: 0.48,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.4,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(TD_DROP_R, 32, 24), mat);
    sphere.renderOrder = 3;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(TD_DROP_R, 0.022, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85, fog: false })
    );
    const gloss = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.52, fog: false })
    );
    gloss.position.set(-0.26, 0.28, TD_DROP_R * 0.9);
    g.add(sphere, rim, gloss);
    return { g, mat };
  };

  const topDrop = makeDrop(TD_DROP_TOP_Y);
  const botDrop = makeDrop(TD_DROP_BOT_Y);
  tdDropTopGroup = topDrop.g;
  tdDropBotGroup = botDrop.g;
  tdDropTopMat = topDrop.mat;
  tdDropBotMat = botDrop.mat;
  twoDropGroup.add(tdDropTopGroup, tdDropBotGroup);

  // Incoming golden sunlight rays from Sun area → both droplets
  tdSunRayTop = createLaserRay(0xfde047, 0.034, 0.09);
  tdSunRayBot = createLaserRay(0xfde047, 0.034, 0.09);
  twoDropGroup.add(tdSunRayTop, tdSunRayBot);

  // Subtle internal bounce rays inside each drop
  tdTopInternalA = createLaserRay(0xfef08a, 0.018, 0.045);
  tdTopInternalB = createLaserRay(0xf87171, 0.018, 0.045);
  tdTopInternalC = createLaserRay(0xa78bfa, 0.018, 0.045);
  tdBotInternalA = createLaserRay(0xfef08a, 0.018, 0.045);
  tdBotInternalB = createLaserRay(0xa78bfa, 0.018, 0.045);
  tdBotInternalC = createLaserRay(0xf87171, 0.018, 0.045);
  twoDropGroup.add(
    tdTopInternalA,
    tdTopInternalB,
    tdTopInternalC,
    tdBotInternalA,
    tdBotInternalB,
    tdBotInternalC
  );

  // Emerging rays (Eye-hitting ray bold + passing ray clear)
  tdTopEyeRay = createLaserRay(0xf87171, 0.042, 0.11);
  tdTopMissRay = createLaserRay(0xa78bfa, 0.028, 0.072);
  tdBotEyeRay = createLaserRay(0xa78bfa, 0.042, 0.11);
  tdBotMissRay = createLaserRay(0xf87171, 0.028, 0.072);
  twoDropGroup.add(tdTopEyeRay, tdTopMissRay, tdBotEyeRay, tdBotMissRay);

  // Dashed horizontal reference line from eye & angle arcs
  tdEyeHorizLine = createDashedLine(
    TD_EYE_POS,
    new THREE.Vector3(TD_BAR_X - 0.5, TD_EYE_POS.y, 0),
    0x94a3b8,
    0.26,
    0.18,
    0.65
  );
  tdEyeHorizLine.material.fog = false;
  twoDropGroup.add(tdEyeHorizLine);

  tdExtTop = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xf87171, 0.22, 0.16, 0.85);
  tdExtBot = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xa78bfa, 0.22, 0.16, 0.85);
  tdExtTop.material.fog = false;
  tdExtBot.material.fog = false;
  twoDropGroup.add(tdExtTop, tdExtBot);

  tdArcTop = createArcLine(0xf87171, 0.88);
  tdArcBot = createArcLine(0xa78bfa, 0.88);
  twoDropGroup.add(tdArcTop, tdArcBot);

  // Tall glowing vertical Perceived Spectrum Bar on the right
  tdBarTexPrimary = createVerticalSpectrumBarTexture(false);
  tdBarTexSecondary = createVerticalSpectrumBarTexture(true);
  tdBarMat = new THREE.MeshBasicMaterial({
    map: tdBarTexPrimary,
    transparent: true,
    opacity: 0.94,
    toneMapped: false,
    fog: false,
  });
  tdBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.68, TD_BAR_HEIGHT, 0.18), tdBarMat);
  tdBarMesh.position.set(TD_BAR_X, TD_BAR_CENTER_Y, 0);
  const barFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.82, TD_BAR_HEIGHT + 0.16, 0.12),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.72, fog: false })
  );
  barFrame.position.set(TD_BAR_X, TD_BAR_CENTER_Y, -0.06);
  twoDropGroup.add(barFrame, tdBarMesh);

  // Static pedagogical scale note
  const scaleNote = createTextSprite('Angular spread magnified for clarity', {
    fontSize: 22,
    color: '#94a3b8',
    bg: 'rgba(8, 16, 30, 0.55)',
    borderColor: 'rgba(148, 163, 184, 0.2)',
    scale: 0.008,
    mono: false,
  });
  scaleNote.position.set(1.3, TD_PLATFORM_Y - 0.58, 0);
  twoDropGroup.add(scaleNote);

  root.add(twoDropGroup);
}

// ─── Build Mode 3: Zoomed Single Spherical Droplet Ray Trace ─────────
function buildSingleDropScene() {
  singleDropGroup = new THREE.Group();
  singleDropGroup.name = 'rainbowSingleDroplet';

  const dropletGroup = new THREE.Group();
  dropletGroup.position.set(DROP_CX, DROP_CY, 0);

  dropletMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbeeff,
    roughness: 0.03,
    metalness: 0.0,
    transmission: 0.88,
    ior: 1.333,
    thickness: 1.8,
    transparent: true,
    opacity: 0.34,
    attenuationColor: new THREE.Color(0x38bdf8),
    attenuationDistance: 9.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.35,
    depthWrite: false,
  });
  const sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(DROP_R, 40, 28), dropletMat);
  sphereMesh.renderOrder = 3;
  dropletGroup.add(sphereMesh);

  rimMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.78,
    toneMapped: false,
    fog: false,
  });
  dropletGroup.add(new THREE.Mesh(new THREE.TorusGeometry(DROP_R, 0.024, 12, 96), rimMat));

  const yzRim = new THREE.Mesh(
    new THREE.TorusGeometry(DROP_R, 0.012, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.16, fog: false })
  );
  yzRim.rotation.y = Math.PI / 2;
  dropletGroup.add(yzRim);

  dropletGroup.add(createMarkerDot(0x94a3b8, 0.055, 0.7));

  const axisLine = createDashedLine(
    new THREE.Vector3(-DROP_R - 3.6, 0, 0),
    new THREE.Vector3(DROP_R + 2.0, 0, 0),
    0x64748b,
    0.24,
    0.16,
    0.58
  );
  axisLine.material.fog = false;
  dropletGroup.add(axisLine);
  singleDropGroup.add(dropletGroup);

  const dropLabel = createTextSprite('Water Droplet', {
    fontSize: 28,
    color: '#bae6fd',
    bg: 'rgba(8, 16, 30, 0.72)',
    borderColor: 'rgba(56, 189, 248, 0.38)',
    scale: 0.0095,
  });
  dropLabel.position.set(DROP_CX, DROP_CY + DROP_R + 0.52, 0);
  singleDropGroup.add(dropLabel);

  const axisLabel = createTextSprite('Anti-solar axis', {
    fontSize: 24,
    color: '#94a3b8',
    bg: 'rgba(8, 13, 24, 0.6)',
    borderColor: 'rgba(148, 163, 184, 0.25)',
    scale: 0.0085,
  });
  axisLabel.position.set(DROP_CX + DROP_R + 1.4, DROP_CY + 0.36, 0);
  singleDropGroup.add(axisLabel);

  const sunLabel = createTextSprite('Sunlight →', {
    fontSize: 28,
    color: '#fef08a',
    bg: 'rgba(15, 23, 42, 0.76)',
    borderColor: 'rgba(250, 204, 21, 0.4)',
    scale: 0.0095,
  });
  sunLabel.position.set(INCIDENT_START_X + 1.3, DROP_CY, 0);
  singleDropGroup.add(sunLabel);

  // Primary ray pool (1 internal reflection)
  primaryGroup = new THREE.Group();
  pIncidentRay = createLaserRay(0xf8fafc, 0.036, 0.095);
  primaryGroup.add(pIncidentRay);
  pSeg1Rays = [];
  pSeg2Rays = [];
  pExitRays = [];
  for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
    const col = spectralSamples[i].rgb.hex;
    const r1 = createLaserRay(col, 0.02, 0.052);
    const r2 = createLaserRay(col, 0.02, 0.052);
    const rOut = createLaserRay(col, 0.026, 0.072);
    pSeg1Rays.push(r1);
    pSeg2Rays.push(r2);
    pExitRays.push(rOut);
    primaryGroup.add(r1, r2, rOut);
  }
  pRefLine = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x94a3b8, 0.18, 0.14, 0.72);
  pArcLine = createArcLine(0x7dd3fc, 0.9);
  pBounceDot = createMarkerDot(0xf8fafc, 0.075, 0.9);
  pBounceGlow = createMarkerHalo(0x7dd3fc, 0.24, 0.4);
  pEntryDot = createMarkerDot(0xfef08a, 0.06, 0.85);
  pExitDot = createMarkerDot(0xf8fafc, 0.065, 0.88);
  primaryGroup.add(pRefLine, pArcLine, pBounceDot, pBounceGlow, pEntryDot, pExitDot);
  singleDropGroup.add(primaryGroup);

  // Secondary ray pool (2 internal reflections)
  secondaryGroup = new THREE.Group();
  sIncidentRay = createLaserRay(0xf8fafc, 0.032, 0.085);
  secondaryGroup.add(sIncidentRay);
  sSeg1Rays = [];
  sSeg2Rays = [];
  sSeg3Rays = [];
  sExitRays = [];
  for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
    const col = spectralSamples[i].rgb.hex;
    const r1 = createLaserRay(col, 0.017, 0.045);
    const r2 = createLaserRay(col, 0.017, 0.045);
    const r3 = createLaserRay(col, 0.017, 0.045);
    const rOut = createLaserRay(col, 0.022, 0.062);
    sSeg1Rays.push(r1);
    sSeg2Rays.push(r2);
    sSeg3Rays.push(r3);
    sExitRays.push(rOut);
    secondaryGroup.add(r1, r2, r3, rOut);
  }
  sRefLine = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x94a3b8, 0.18, 0.14, 0.65);
  sArcLine = createArcLine(0xfbbf24, 0.88);
  sBounce1Dot = createMarkerDot(0xfde68a, 0.065, 0.85);
  sBounce2Dot = createMarkerDot(0xfde68a, 0.065, 0.85);
  sBounceGlow1 = createMarkerHalo(0xfbbf24, 0.21, 0.32);
  sBounceGlow2 = createMarkerHalo(0xfbbf24, 0.21, 0.32);
  sEntryDot = createMarkerDot(0xfef08a, 0.055, 0.8);
  sExitDot = createMarkerDot(0xfde68a, 0.06, 0.82);
  secondaryGroup.add(
    sRefLine,
    sArcLine,
    sBounce1Dot,
    sBounce2Dot,
    sBounceGlow1,
    sBounceGlow2,
    sEntryDot,
    sExitDot
  );
  singleDropGroup.add(secondaryGroup);

  root.add(singleDropGroup);
}

// ─── Per-Mode Update Routines ────────────────────────────────────────
function updateArchMode(params, bounds) {
  const { rainbowOrder, sunAltitude, showConeRays } = params;
  const { phi1Red, phi1Violet, phi2Red, phi2Violet } = bounds;
  const showPrimary = rainbowOrder === 'primary' || rainbowOrder === 'both';
  const showSecondary = rainbowOrder === 'secondary' || rainbowOrder === 'both';

  const alt = degToRad(sunAltitude);
  const sunDir = new THREE.Vector3(Math.cos(alt), -Math.sin(alt), 0).normalize();
  const vAxis = new THREE.Vector3(-sunDir.y, sunDir.x, 0).normalize();
  const center = ARCH_EYE_POS.clone().addScaledVector(sunDir, ARCH_DIST);

  // Convert exact Descartes angles into exact arch radii at ARCH_DIST
  const tanD = (deg) => ARCH_DIST * Math.tan(degToRad(Math.max(1, Math.min(78, deg))));
  const r1In = tanD(Number.isFinite(phi1Violet) ? phi1Violet - 0.35 : 40.2);
  const r1Out = tanD(Number.isFinite(phi1Red) ? phi1Red + 0.35 : 42.6);
  const r2In = tanD(Number.isFinite(phi2Red) ? phi2Red - 0.35 : 50.2);
  const r2Out = tanD(Number.isFinite(phi2Violet) ? phi2Violet + 0.35 : 53.7);
  const r1Mid = 0.5 * (r1In + r1Out);
  const r2Mid = 0.5 * (r2In + r2Out);

  // Update luminous interior sky disk inside Primary Bow
  archInteriorMesh.visible = showPrimary;
  if (showPrimary) {
    updateArchRibbonGeometry(archInteriorMesh, center, vAxis, 0.1, Math.max(0.5, r1In + 0.2));
  }

  // Update Alexander's Dark Band strictly between Primary & Secondary
  archAlexMesh.visible = showPrimary && showSecondary && r2In > r1Out;
  if (archAlexMesh.visible) {
    updateArchRibbonGeometry(archAlexMesh, center, vAxis, r1Out - 0.15, r2In + 0.15);
  }

  // Update Primary Rainbow Bow
  archPrimaryMesh.visible = showPrimary;
  if (showPrimary) {
    updateArchRibbonGeometry(archPrimaryMesh, center, vAxis, r1In, r1Out);
  }

  // Update Secondary Rainbow Bow (dimmer reversed spectrum)
  archSecondaryMesh.visible = showSecondary;
  if (showSecondary) {
    updateArchRibbonGeometry(archSecondaryMesh, center, vAxis, r2In, r2Out);
  }

  // Update anti-solar axis & target marker
  archAntiSolarLine.setEndpoints(ARCH_EYE_POS, center);
  archAntiSolarDot.position.copy(center);
  archAntiSolarDot.visible = center.y >= GROUND_Y - 0.3;

  const antiLblPos = center.clone().add(new THREE.Vector3(0, center.y >= GROUND_Y ? 0.55 : 0.9, 0));
  archAntiSolarLabel = replaceLabel(archGroup, archAntiSolarLabel, 'Anti-solar Point', antiLblPos, {
    fontSize: 22,
    color: '#bae6fd',
    bg: 'rgba(8, 18, 34, 0.72)',
    borderColor: 'rgba(125, 211, 252, 0.42)',
    scale: 0.0082,
  });
  archAntiSolarLabel.visible = center.y >= GROUND_Y - 1.2;

  // Position glowing Sun indicator high-left-behind along -sunDir
  const sunPos = ARCH_EYE_POS.clone().addScaledVector(sunDir, -9.2);
  sunPos.y = Math.max(2.6, Math.min(9.5, sunPos.y + 4.8));
  archSunMarker.position.copy(sunPos);

  // Floating bow labels near top apex (only when apex is cleanly above ground!)
  const pApex = center.clone().addScaledVector(vAxis, r1Mid);
  if (archBowPrimaryLabel) archBowPrimaryLabel.visible = false;
  if (showPrimary && pApex.y > GROUND_Y + 0.9) {
    archBowPrimaryLabel = replaceLabel(
      archGroup,
      archBowPrimaryLabel,
      `Primary Bow  φ₁ ≈ ${(phi1Red || 42.2).toFixed(1)}°`,
      pApex.clone().add(new THREE.Vector3(0, 0.85, 0)),
      {
        fontSize: 24,
        color: '#fecaca',
        bg: 'rgba(18, 12, 24, 0.72)',
        borderColor: 'rgba(248, 113, 113, 0.48)',
        scale: 0.0084,
      }
    );
    archBowPrimaryLabel.visible = true;
  }

  const sApex = center.clone().addScaledVector(vAxis, r2Mid);
  if (archBowSecondaryLabel) archBowSecondaryLabel.visible = false;
  if (showSecondary && sApex.y > GROUND_Y + 0.9) {
    archBowSecondaryLabel = replaceLabel(
      archGroup,
      archBowSecondaryLabel,
      `Secondary Bow  φ₂ ≈ ${(phi2Red || 50.6).toFixed(1)}°`,
      sApex.clone().add(new THREE.Vector3(0, 0.85, 0)),
      {
        fontSize: 23,
        color: '#fef08a',
        bg: 'rgba(20, 18, 10, 0.68)',
        borderColor: 'rgba(250, 204, 21, 0.42)',
        scale: 0.008,
      }
    );
    archBowSecondaryLabel.visible = true;
  }

  if (archAlexLabel) archAlexLabel.visible = false;
  const bandMid = center.clone().addScaledVector(vAxis, 0.5 * (r1Out + r2In));
  if (showPrimary && showSecondary && bandMid.y > GROUND_Y + 1.0) {
    archAlexLabel = replaceLabel(
      archGroup,
      archAlexLabel,
      "Alexander's Dark Band",
      bandMid.clone().add(new THREE.Vector3(0, 0, 3.6)),
      {
        fontSize: 21,
        color: '#cbd5e1',
        bg: 'rgba(4, 9, 22, 0.72)',
        borderColor: 'rgba(148, 163, 184, 0.35)',
        scale: 0.0076,
      }
    );
    archAlexLabel.visible = true;
  }

  // Cone rays & parallel sunlight rays
  archConeRayGroup.visible = Boolean(showConeRays);
  archConeMesh.visible = Boolean(showConeRays && showPrimary);

  if (showConeRays) {
    const activeR = showPrimary ? r1Out - 0.12 : r2Mid;
    const activeRayColor = showPrimary ? 0xf87171 : 0xa78bfa;

    if (showPrimary) {
      updateConeShell(archConeMesh, ARCH_EYE_POS, center, vAxis, activeR);
    }

    // Evenly sample points along the visible upper arch above ground
    const upQuat = new THREE.Vector3(0, 1, 0);
    const arrowQuat = new THREE.Quaternion().setFromUnitVectors(upQuat, sunDir);
    const rayAngles = [-0.95, -0.58, -0.2, 0.0, 0.42, 0.85];

    for (let i = 0; i < ARCH_CONE_RAY_COUNT; i += 1) {
      const a = rayAngles[i];
      const hitPt = new THREE.Vector3(
        center.x + activeR * Math.cos(a) * vAxis.x,
        center.y + activeR * Math.cos(a) * vAxis.y,
        center.z + activeR * Math.sin(a)
      );
      const above = hitPt.y >= GROUND_Y + 0.15;
      archSunRays[i].visible = above;
      archSunArrowheads[i].visible = above;
      archConeRays[i].visible = above;
      if (!above) continue;

      // Parallel sunlight sweeps from behind-left-above onto the raindrop arch point
      const sunStart = hitPt.clone().addScaledVector(sunDir, -10.5);
      archSunRays[i].setEndpoints(sunStart, hitPt, 0.62, 0xfef08a);
      const arrowPos = hitPt.clone().addScaledVector(sunDir, -3.2);
      archSunArrowheads[i].position.copy(arrowPos);
      archSunArrowheads[i].quaternion.copy(arrowQuat);

      // Converging cone ray straight from arch back into Observer's eye
      archConeRays[i].setEndpoints(hitPt, ARCH_EYE_POS, 0.88, activeRayColor);
    }

    // Optional 3 secondary cone rays when showing both bows
    const sAngles = [-0.55, 0.0, 0.55];
    for (let i = 0; i < 3; i += 1) {
      const showSecRay = showPrimary && showSecondary;
      if (!showSecRay) {
        archConeSecondaryRays[i].visible = false;
        continue;
      }
      const a = sAngles[i];
      const hitPt = new THREE.Vector3(
        center.x + r2Mid * Math.cos(a) * vAxis.x,
        center.y + r2Mid * Math.cos(a) * vAxis.y,
        center.z + r2Mid * Math.sin(a)
      );
      if (hitPt.y < GROUND_Y + 0.25) {
        archConeSecondaryRays[i].visible = false;
        continue;
      }
      archConeSecondaryRays[i].setEndpoints(hitPt, ARCH_EYE_POS, 0.52, 0xfbbf24);
    }

    // Viewing angle arcs at observer's eye in the XY plane
    const baseAngle = Math.atan2(sunDir.y, sunDir.x);
    if (showPrimary && Number.isFinite(phi1Red)) {
      const topAngle1 = baseAngle + degToRad(phi1Red);
      setArcGeometry(archAngleArc1, ARCH_EYE_POS, 2.75, baseAngle, topAngle1, 0.05);
      archAngleArc1.visible = true;
      const mid1 = 0.5 * (baseAngle + topAngle1);
      archAngleLabel1 = replaceLabel(
        archConeRayGroup,
        archAngleLabel1,
        `φ₁ ≈ ${phi1Red.toFixed(1)}°`,
        new THREE.Vector3(
          ARCH_EYE_POS.x + Math.cos(mid1) * 3.55,
          ARCH_EYE_POS.y + Math.sin(mid1) * 3.55,
          0.08
        ),
        {
          fontSize: 24,
          color: '#fecaca',
          bg: 'rgba(18, 12, 22, 0.82)',
          borderColor: 'rgba(248, 113, 113, 0.5)',
          scale: 0.0082,
        }
      );
      archAngleLabel1.visible = true;
    } else {
      archAngleArc1.visible = false;
      if (archAngleLabel1) archAngleLabel1.visible = false;
    }

    if (showSecondary && Number.isFinite(phi2Red)) {
      const topAngle2 = baseAngle + degToRad(phi2Red);
      setArcGeometry(archAngleArc2, ARCH_EYE_POS, 4.15, baseAngle, topAngle2, 0.05);
      archAngleArc2.visible = true;
      const mid2 = 0.5 * (baseAngle + topAngle2);
      archAngleLabel2 = replaceLabel(
        archConeRayGroup,
        archAngleLabel2,
        `φ₂ ≈ ${phi2Red.toFixed(1)}°`,
        new THREE.Vector3(
          ARCH_EYE_POS.x + Math.cos(mid2) * 5.05,
          ARCH_EYE_POS.y + Math.sin(mid2) * 5.05,
          0.08
        ),
        {
          fontSize: 23,
          color: '#fef08a',
          bg: 'rgba(20, 16, 6, 0.82)',
          borderColor: 'rgba(250, 204, 21, 0.45)',
          scale: 0.008,
        }
      );
      archAngleLabel2.visible = true;
    } else {
      archAngleArc2.visible = false;
      if (archAngleLabel2) archAngleLabel2.visible = false;
    }
  }

  return {
    apex1Alt: Number.isFinite(phi1Red) ? phi1Red - sunAltitude : NaN,
    apex2Alt: Number.isFinite(phi2Red) ? phi2Red - sunAltitude : NaN,
  };
}

function updateTwoDropMode(params, bounds) {
  const { rainbowOrder, nWater } = params;
  const { phi1Red, phi1Violet, phi2Red, phi2Violet } = bounds;
  const isSecondary = rainbowOrder === 'secondary';

  if (tdDropTopMat && tdDropBotMat) {
    tdDropTopMat.ior = nWater;
    tdDropBotMat.ior = nWater;
  }

  const topDrop = new THREE.Vector3(TD_DROP_X, TD_DROP_TOP_Y, 0);
  const botDrop = new THREE.Vector3(TD_DROP_X, TD_DROP_BOT_Y, 0);

  // Parallel incoming golden sunlight rays (from high-left Sun direction down-right)
  const sunDir = new THREE.Vector3(0.92, -0.39, 0).normalize();
  const topHitIn = topDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.85, TD_DROP_R * 0.4, 0));
  const botHitIn = botDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.85, TD_DROP_R * 0.4, 0));
  tdSunRayTop.setEndpoints(topHitIn.clone().addScaledVector(sunDir, -9.8), topHitIn, 0.94, 0xfde047);
  tdSunRayBot.setEndpoints(botHitIn.clone().addScaledVector(sunDir, -9.8), botHitIn, 0.94, 0xfde047);

  // Exact exit vertices facing observer's eye
  const topExit = topDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.82, -TD_DROP_R * 0.48, 0));
  const botExit = botDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.82, -TD_DROP_R * 0.48, 0));

  // Color & angle assignments:
  // Primary: Red steeper (φ₁_red > φ₁_violet) → Upper drop sends Red to eye, Violet OVER head;
  //          Lower drop sends Violet to eye, Red BELOW eye.
  // Secondary: Violet steeper (φ₂_violet > φ₂_red) → Upper drop sends Violet to eye, Red OVER head;
  //          Lower drop sends Red to eye, Violet BELOW eye.
  const topHitColor = isSecondary ? 0xa78bfa : 0xf87171;
  const topMissColor = isSecondary ? 0xf87171 : 0xa78bfa;
  const botHitColor = isSecondary ? 0xf87171 : 0xa78bfa;
  const botMissColor = isSecondary ? 0xa78bfa : 0xf87171;

  const topHitName = isSecondary ? 'Violet' : 'Red';
  const topMissName = isSecondary ? 'Red (over eye)' : 'Violet (over eye)';
  const botHitName = isSecondary ? 'Red' : 'Violet';
  const botMissName = isSecondary ? 'Violet (below eye)' : 'Red (below eye)';

  const topAngleVal = isSecondary ? phi2Violet : phi1Red;
  const botAngleVal = isSecondary ? phi2Red : phi1Violet;

  // Rays to eye (bold)
  tdTopEyeRay.setEndpoints(topExit, TD_EYE_POS, 0.98, topHitColor);
  tdBotEyeRay.setEndpoints(botExit, TD_EYE_POS, 0.98, botHitColor);

  // Passing (missed) rays with clearly exaggerated vertical miss so students instantly read it
  const topMissEnd = new THREE.Vector3(TD_EYE_POS.x - 1.2, TD_EYE_POS.y + 1.55, 0);
  const botMissEnd = new THREE.Vector3(TD_EYE_POS.x - 1.2, TD_EYE_POS.y - 1.45, 0);
  tdTopMissRay.setEndpoints(topExit, topMissEnd, 0.78, topMissColor);
  tdBotMissRay.setEndpoints(botExit, botMissEnd, 0.78, botMissColor);

  // Subtle internal bounce trace inside each magnified droplet
  if (!isSecondary) {
    const tB = topDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.94, 0.05, 0));
    tdTopInternalA.setEndpoints(topHitIn, tB, 0.7, 0xfef08a);
    tdTopInternalB.setEndpoints(tB, topExit, 0.78, topHitColor);
    tdTopInternalC.visible = false;

    const bB = botDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.94, 0.05, 0));
    tdBotInternalA.setEndpoints(botHitIn, bB, 0.7, 0xfef08a);
    tdBotInternalB.setEndpoints(bB, botExit, 0.78, botHitColor);
    tdBotInternalC.visible = false;
  } else {
    const tB1 = topDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.65, TD_DROP_R * 0.68, 0));
    const tB2 = topDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.68, -TD_DROP_R * 0.62, 0));
    tdTopInternalA.setEndpoints(topHitIn, tB1, 0.68, 0xfef08a);
    tdTopInternalB.setEndpoints(tB1, tB2, 0.68, 0xfde047);
    tdTopInternalC.setEndpoints(tB2, topExit, 0.76, topHitColor);

    const bB1 = botDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.65, TD_DROP_R * 0.68, 0));
    const bB2 = botDrop.clone().add(new THREE.Vector3(TD_DROP_R * 0.68, -TD_DROP_R * 0.62, 0));
    tdBotInternalA.setEndpoints(botHitIn, bB1, 0.68, 0xfef08a);
    tdBotInternalB.setEndpoints(bB1, bB2, 0.68, 0xfde047);
    tdBotInternalC.setEndpoints(bB2, botExit, 0.76, botHitColor);
  }

  // Collinear dashed backward extensions projecting onto the vertical Perceived Spectrum Bar
  const barLeftX = TD_BAR_X - 0.36;
  const topSlope = (topDrop.y - TD_EYE_POS.y) / (topDrop.x - TD_EYE_POS.x);
  const botSlope = (botDrop.y - TD_EYE_POS.y) / (botDrop.x - TD_EYE_POS.x);
  const barTopPt = new THREE.Vector3(barLeftX, TD_EYE_POS.y + topSlope * (barLeftX - TD_EYE_POS.x), 0);
  const barBotPt = new THREE.Vector3(barLeftX, TD_EYE_POS.y + botSlope * (barLeftX - TD_EYE_POS.x), 0);
  tdExtTop.setEndpoints(topDrop, barTopPt, topHitColor, 0.85);
  tdExtBot.setEndpoints(botDrop, barBotPt, botHitColor, 0.85);

  tdBarMat.map = isSecondary ? tdBarTexSecondary : tdBarTexPrimary;
  tdBarMat.needsUpdate = true;

  // Angle arcs from horizontal eye line to each droplet line-of-sight
  const angTop = Math.atan2(topExit.y - TD_EYE_POS.y, topExit.x - TD_EYE_POS.x);
  const angBot = Math.atan2(botExit.y - TD_EYE_POS.y, botExit.x - TD_EYE_POS.x);
  setArcGeometry(tdArcTop, TD_EYE_POS, 2.25, 0, angTop, 0.04);
  setArcGeometry(tdArcBot, TD_EYE_POS, 3.25, 0, angBot, 0.04);
  tdArcTop.material.color.setHex(topHitColor);
  tdArcBot.material.color.setHex(botHitColor);

  // Floating crisp annotations
  tdTopDropLabel = replaceLabel(
    twoDropGroup,
    tdTopDropLabel,
    'Upper Droplet',
    new THREE.Vector3(TD_DROP_X, TD_DROP_TOP_Y + 1.12, 0),
    { fontSize: 23, color: '#bae6fd', bg: 'rgba(8, 16, 30, 0.74)', borderColor: 'rgba(56, 189, 248, 0.38)', scale: 0.008 }
  );
  tdBotDropLabel = replaceLabel(
    twoDropGroup,
    tdBotDropLabel,
    'Lower Droplet',
    new THREE.Vector3(TD_DROP_X, TD_DROP_BOT_Y - 1.12, 0),
    { fontSize: 23, color: '#bae6fd', bg: 'rgba(8, 16, 30, 0.74)', borderColor: 'rgba(56, 189, 248, 0.38)', scale: 0.008 }
  );

  tdTopHitLabel = replaceLabel(
    twoDropGroup,
    tdTopHitLabel,
    `${topHitName} → Eye`,
    new THREE.Vector3(-0.35, 3.28, 0),
    {
      fontSize: 23,
      color: isSecondary ? '#ddd6fe' : '#fecaca',
      bg: 'rgba(12, 16, 28, 0.8)',
      borderColor: isSecondary ? 'rgba(167, 139, 250, 0.5)' : 'rgba(248, 113, 113, 0.5)',
      scale: 0.008,
    }
  );
  tdTopMissLabel = replaceLabel(
    twoDropGroup,
    tdTopMissLabel,
    topMissName,
    new THREE.Vector3(-1.35, 4.15, 0),
    { fontSize: 21, color: '#cbd5e1', bg: 'rgba(8, 14, 26, 0.65)', borderColor: 'rgba(148, 163, 184, 0.3)', scale: 0.0074 }
  );
  tdBotHitLabel = replaceLabel(
    twoDropGroup,
    tdBotHitLabel,
    `${botHitName} → Eye`,
    new THREE.Vector3(0.45, 2.08, 0),
    {
      fontSize: 23,
      color: isSecondary ? '#fecaca' : '#ddd6fe',
      bg: 'rgba(12, 16, 28, 0.8)',
      borderColor: isSecondary ? 'rgba(248, 113, 113, 0.5)' : 'rgba(167, 139, 250, 0.5)',
      scale: 0.008,
    }
  );
  tdBotMissLabel = replaceLabel(
    twoDropGroup,
    tdBotMissLabel,
    botMissName,
    new THREE.Vector3(-1.45, 0.15, 0),
    { fontSize: 21, color: '#cbd5e1', bg: 'rgba(8, 14, 26, 0.65)', borderColor: 'rgba(148, 163, 184, 0.3)', scale: 0.0074 }
  );

  tdAngleTopLabel = replaceLabel(
    twoDropGroup,
    tdAngleTopLabel,
    `${isSecondary ? 'φ₂' : 'φ₁'} ≈ ${topAngleVal.toFixed(1)}°`,
    new THREE.Vector3(TD_EYE_POS.x + Math.cos(angTop * 0.55) * 2.95, TD_EYE_POS.y + Math.sin(angTop * 0.55) * 2.95, 0.05),
    { fontSize: 22, color: isSecondary ? '#ddd6fe' : '#fecaca', bg: 'rgba(8, 14, 26, 0.78)', borderColor: 'rgba(226, 232, 240, 0.3)', scale: 0.0076 }
  );
  tdAngleBotLabel = replaceLabel(
    twoDropGroup,
    tdAngleBotLabel,
    `${isSecondary ? 'φ₂' : 'φ₁'} ≈ ${botAngleVal.toFixed(1)}°`,
    new THREE.Vector3(TD_EYE_POS.x + 3.55, TD_EYE_POS.y - 0.38, 0.05),
    { fontSize: 22, color: isSecondary ? '#fecaca' : '#ddd6fe', bg: 'rgba(8, 14, 26, 0.78)', borderColor: 'rgba(226, 232, 240, 0.3)', scale: 0.0076 }
  );

  tdBarTitleLabel = replaceLabel(
    twoDropGroup,
    tdBarTitleLabel,
    isSecondary ? 'Secondary (Reversed)' : 'Primary Bow',
    new THREE.Vector3(TD_BAR_X, TD_BAR_CENTER_Y + TD_BAR_HEIGHT * 0.5 + 0.68, 0),
    { fontSize: 24, color: '#f8fafc', bg: 'rgba(8, 16, 30, 0.8)', borderColor: 'rgba(148, 163, 184, 0.38)', scale: 0.0082 }
  );

  const noteText =
    rainbowOrder === 'both'
      ? 'Showing Primary ordering (Secondary reverses Red ↔ Violet)'
      : isSecondary
        ? '2 internal reflections → Violet appears above Red'
        : '1 internal reflection → Red appears above Violet';
  tdModeNoteLabel = replaceLabel(
    twoDropGroup,
    tdModeNoteLabel,
    noteText,
    new THREE.Vector3(0.4, 7.15, 0),
    { fontSize: 24, color: '#e2e8f0', bg: 'rgba(12, 20, 38, 0.82)', borderColor: 'rgba(125, 211, 252, 0.42)', scale: 0.0082, mono: false }
  );
}

function updateSingleDropMode(params) {
  const { rainbowOrder, sourceMode, impactB, nWater, wavelength } = params;
  const isWhite = sourceMode === 'white';
  const showPrimary = rainbowOrder === 'primary' || rainbowOrder === 'both';
  const showSecondary = rainbowOrder === 'secondary' || rainbowOrder === 'both';
  const monoRgb = wavelengthToRGB(wavelength);

  if (dropletMat) {
    dropletMat.ior = nWater;
    dropletMat.needsUpdate = true;
  }

  const activeNm = isWhite ? 650 : wavelength;
  const nActive = nWaterAt(nWater, activeNm);
  const nearPrimaryPeak = Math.abs(impactB - 0.86) < 0.03;
  const nearSecondaryPeak = Math.abs(impactB - 0.95) < 0.025;
  causticPrimaryActive = showPrimary && nearPrimaryPeak;
  causticSecondaryActive = showSecondary && nearSecondaryPeak;

  // Primary ray trace (1 internal reflection, enters upper half)
  primaryGroup.visible = showPrimary;
  const pRefTrace = traceDropletRay(impactB, nActive, 1, 1);
  if (showPrimary) {
    const incStart = new THREE.Vector3(INCIDENT_START_X, pRefTrace.worldPoints[0].y, 0);
    pIncidentRay.setEndpoints(incStart, pRefTrace.worldPoints[0], isWhite ? 0.96 : 0.98, isWhite ? 0xf8fafc : monoRgb.hex);
    pEntryDot.position.copy(pRefTrace.worldPoints[0]);
    pBounceDot.position.copy(pRefTrace.worldPoints[1]);
    pBounceGlow.position.copy(pRefTrace.worldPoints[1]);
    pExitDot.position.copy(pRefTrace.worldPoints[2]);

    const activeOpacity = nearPrimaryPeak ? 1.0 : 0.84;
    for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
      if (!isWhite && i > 0) {
        pSeg1Rays[i].visible = false;
        pSeg2Rays[i].visible = false;
        pExitRays[i].visible = false;
        continue;
      }
      const nm = isWhite ? spectralSamples[i].nm : wavelength;
      const col = isWhite ? spectralSamples[i].rgb.hex : monoRgb.hex;
      const tr = traceDropletRay(impactB, nWaterAt(nWater, nm), 1, 1);
      const [p0, p1, p2] = tr.worldPoints;
      const outEnd = p2.clone().addScaledVector(tr.dirOut, EMERGENT_PRIMARY_LEN);
      pSeg1Rays[i].setEndpoints(p0, p1, isWhite ? 0.68 : 0.95, col);
      pSeg2Rays[i].setEndpoints(p1, p2, isWhite ? 0.68 : 0.95, col);
      pExitRays[i].setEndpoints(p2, outEnd, (isWhite ? 0.86 : 1.0) * activeOpacity, col);
    }

    const exitP = pRefTrace.worldPoints[2];
    pRefLine.setEndpoints(exitP, new THREE.Vector3(exitP.x - 2.6, exitP.y, 0.01));
    const outAngle = Math.atan2(pRefTrace.dirOut.y, pRefTrace.dirOut.x);
    const arcStart = outAngle <= 0 ? -Math.PI : Math.PI;
    setArcGeometry(pArcLine, exitP, 1.35, arcStart, outAngle);
    const midAngle = 0.5 * (arcStart + outAngle);
    pPhiLabel = replaceLabel(
      primaryGroup,
      pPhiLabel,
      `φ₁ = ${pRefTrace.phiDeg.toFixed(1)}°`,
      new THREE.Vector3(exitP.x + Math.cos(midAngle) * 1.98, exitP.y + Math.sin(midAngle) * 1.98, 0.04),
      { fontSize: 28, color: '#7dd3fc', bg: 'rgba(6, 14, 28, 0.86)', borderColor: 'rgba(56, 189, 248, 0.55)', scale: 0.0096 }
    );
  }

  // Secondary ray trace (2 internal reflections, enters lower half)
  secondaryGroup.visible = showSecondary;
  const sRefTrace = traceDropletRay(impactB, nActive, 2, -1);
  if (showSecondary) {
    const incStart = new THREE.Vector3(INCIDENT_START_X, sRefTrace.worldPoints[0].y, 0);
    sIncidentRay.setEndpoints(incStart, sRefTrace.worldPoints[0], isWhite ? 0.92 : 0.94, isWhite ? 0xf8fafc : monoRgb.hex);
    sEntryDot.position.copy(sRefTrace.worldPoints[0]);
    sBounce1Dot.position.copy(sRefTrace.worldPoints[1]);
    sBounceGlow1.position.copy(sRefTrace.worldPoints[1]);
    sBounce2Dot.position.copy(sRefTrace.worldPoints[2]);
    sBounceGlow2.position.copy(sRefTrace.worldPoints[2]);
    sExitDot.position.copy(sRefTrace.worldPoints[3]);

    const activeOpacity = nearSecondaryPeak ? 0.92 : 0.72;
    for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
      if (!isWhite && i > 0) {
        sSeg1Rays[i].visible = false;
        sSeg2Rays[i].visible = false;
        sSeg3Rays[i].visible = false;
        sExitRays[i].visible = false;
        continue;
      }
      const nm = isWhite ? spectralSamples[i].nm : wavelength;
      const col = isWhite ? spectralSamples[i].rgb.hex : monoRgb.hex;
      const tr = traceDropletRay(impactB, nWaterAt(nWater, nm), 2, -1);
      const [p0, p1, p2, p3] = tr.worldPoints;
      const outEnd = p3.clone().addScaledVector(tr.dirOut, EMERGENT_SECONDARY_LEN);
      sSeg1Rays[i].setEndpoints(p0, p1, isWhite ? 0.56 : 0.85, col);
      sSeg2Rays[i].setEndpoints(p1, p2, isWhite ? 0.56 : 0.85, col);
      sSeg3Rays[i].setEndpoints(p2, p3, isWhite ? 0.56 : 0.85, col);
      sExitRays[i].setEndpoints(p3, outEnd, (isWhite ? 0.76 : 0.92) * activeOpacity, col);
    }

    const exitP = sRefTrace.worldPoints[3];
    sRefLine.setEndpoints(exitP, new THREE.Vector3(exitP.x - 2.6, exitP.y, 0.01));
    const outAngle = Math.atan2(sRefTrace.dirOut.y, sRefTrace.dirOut.x);
    const arcStart = outAngle <= 0 ? -Math.PI : Math.PI;
    setArcGeometry(sArcLine, exitP, 1.25, arcStart, outAngle);
    const midAngle = 0.5 * (arcStart + outAngle);
    sPhiLabel = replaceLabel(
      secondaryGroup,
      sPhiLabel,
      `φ₂ = ${sRefTrace.phiDeg.toFixed(1)}°`,
      new THREE.Vector3(exitP.x + Math.cos(midAngle) * 1.92, exitP.y + Math.sin(midAngle) * 1.92, 0.04),
      { fontSize: 28, color: '#fde047', bg: 'rgba(18, 14, 6, 0.86)', borderColor: 'rgba(250, 204, 21, 0.55)', scale: 0.0096 }
    );
  }

  return { pRefTrace, sRefTrace, nearPrimaryPeak, nearSecondaryPeak };
}

// ─── Experiment Module Export ────────────────────────────────────────
const rainbowExperiment = {
  id: 'rainbow',
  hideOpticalBench: true,
  title: 'Primary & Secondary Rainbow',
  shortTitle: 'Rainbow',
  formulaPreview: 'φ₁ ≈ 42° · φ₂ ≈ 51°',
  description:
    'Explore the 3D rainbow cone over an open meadow, compare why the primary (42°) and secondary (51°) bows reverse color order with two droplets, or zoom into a single raindrop to trace Descartes caustics.',
  iconSvg: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M2 14A7 7 0 0 1 16 14" stroke="#f87171" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M4.1 14A4.9 4.9 0 0 1 13.9 14" stroke="#facc15" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M6.2 14A2.8 2.8 0 0 1 11.8 14" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="1" y1="14" x2="17" y2="14" stroke="#64748b" stroke-width="1" stroke-linecap="round"/>
  </svg>`,
  cameraPreset: {
    pos3D: [-8.5, 5.2, 21.5],
    target3D: [1.0, 2.8, 0],
    view2D: 'side',
    orthoHeight: 13.8,
    target2D: [0.5, 2.8, 0],
  },
  defaultParams: {
    sceneMode: 'arch3d',
    rainbowOrder: 'both',
    sunAltitude: 12,
    impactB: 0.86,
    nWater: 1.333,
    showConeRays: true,
    sourceMode: 'white',
    wavelength: 650,
  },
  controls: [
    {
      key: 'sceneMode',
      type: 'segmented',
      label: 'Scene View',
      options: [
        { label: '3D Arch & Cone', value: 'arch3d' },
        { label: 'Two-Droplet', value: 'twoDrop' },
        { label: 'Single Droplet', value: 'singleDrop' },
      ],
    },
    {
      key: 'rainbowOrder',
      type: 'segmented',
      label: 'Rainbow Order',
      options: [
        { label: 'Primary (1×)', value: 'primary' },
        { label: 'Secondary (2×)', value: 'secondary' },
        { label: 'Both', value: 'both' },
      ],
    },
    {
      key: 'sunAltitude',
      type: 'range',
      label: 'Sun Altitude',
      min: 0,
      max: 46,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Higher Sun lowers the anti-solar point and rainbow arch',
      enabledWhen: (p) => p.sceneMode === 'arch3d',
    },
    {
      key: 'showConeRays',
      type: 'toggle',
      label: 'Show Cone Rays',
      enabledWhen: (p) => p.sceneMode === 'arch3d',
    },
    {
      key: 'impactB',
      type: 'range',
      label: 'Impact Parameter b',
      min: 0.0,
      max: 0.98,
      step: 0.01,
      decimals: 2,
      hint: '0 = center · ≈0.86 primary Descartes peak · ≈0.95 secondary',
      enabledWhen: (p) => p.sceneMode === 'singleDrop',
    },
    {
      key: 'nWater',
      type: 'range',
      label: 'Droplet Index n',
      min: 1.25,
      max: 1.5,
      step: 0.005,
      decimals: 3,
      hint: 'Water ≈ 1.333',
    },
    {
      key: 'sourceMode',
      type: 'segmented',
      label: 'Light Source',
      options: [
        { label: 'White Light', value: 'white' },
        { label: 'Monochromatic', value: 'mono' },
      ],
      enabledWhen: (p) => p.sceneMode === 'singleDrop',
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
      enabledWhen: (p) => p.sceneMode === 'singleDrop' && p.sourceMode === 'mono',
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    managedTextures = [];
    root = new THREE.Group();
    root.name = 'rainbowExperimentRoot';
    scene.add(root);

    spectralSamples = whiteLightSamples(SPECTRAL_COUNT, 400, 680);

    // Curved open-sky backdrop sphere (swaps texture smoothly per sceneMode)
    skyTexOutdoor = createSkyTexture('outdoor');
    skyTexTwoDrop = createSkyTexture('twodrop');
    skyTexSingle = createSkyTexture('single');
    skyDomeMat = new THREE.MeshBasicMaterial({
      map: skyTexOutdoor,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(92, 48, 32), skyDomeMat);
    skyDomeMesh.renderOrder = -10;
    root.add(skyDomeMesh);

    const meadowTex = createMeadowTexture();
    const woodTex = createWoodTexture();

    buildArchScene(woodTex, meadowTex);
    buildTwoDropScene(woodTex);
    buildSingleDropScene();
  },

  update(params) {
    if (!root) return;
    latestParams = params;

    const { sceneMode, rainbowOrder, sunAltitude, impactB, nWater, sourceMode, wavelength } = params;
    const isWhite = sceneMode !== 'singleDrop' || sourceMode === 'white';
    const showPrimary = rainbowOrder === 'primary' || rainbowOrder === 'both';
    const showSecondary = rainbowOrder === 'secondary' || rainbowOrder === 'both';
    const monoRgb = wavelengthToRGB(wavelength);

    const bounds = rainbowBounds(nWater);
    const { phi1Red, phi2Red, bC1Red, bC2Red } = bounds;

    // Toggle visible 3D scene & sky backdrop
    archGroup.visible = sceneMode === 'arch3d';
    twoDropGroup.visible = sceneMode === 'twoDrop';
    singleDropGroup.visible = sceneMode === 'singleDrop';

    const targetSkyTex =
      sceneMode === 'arch3d' ? skyTexOutdoor : sceneMode === 'twoDrop' ? skyTexTwoDrop : skyTexSingle;
    if (skyDomeMat.map !== targetSkyTex) {
      skyDomeMat.map = targetSkyTex;
      skyDomeMat.needsUpdate = true;
    }

    let archMetrics = { apex1Alt: NaN, apex2Alt: NaN };
    let dropMetrics = null;
    if (sceneMode === 'arch3d') {
      archMetrics = updateArchMode(params, bounds);
    } else if (sceneMode === 'twoDrop') {
      updateTwoDropMode(params, bounds);
    } else {
      dropMetrics = updateSingleDropMode(params);
    }

    // ─── HUD Readouts ────────────────────────────────────────────────
    let badge;
    let metrics;
    let note;

    if (sceneMode === 'arch3d') {
      const belowHorizon = Number.isFinite(archMetrics.apex1Alt) && archMetrics.apex1Alt <= 0;
      badge = belowHorizon
        ? { text: 'Sun Too High (> 42°)', tone: 'warn' }
        : { text: '3D Viewing Cone', tone: 'good' };
      metrics = [
        { label: 'Sun Altitude', value: `${sunAltitude}°` },
        {
          label: 'Primary Apex',
          value: Number.isFinite(archMetrics.apex1Alt)
            ? `${Math.max(0, archMetrics.apex1Alt).toFixed(1)}°`
            : '—',
          tone: belowHorizon ? 'warn' : 'accent',
        },
        { label: 'φ₁ (Red)', value: Number.isFinite(phi1Red) ? `${phi1Red.toFixed(1)}°` : '—' },
        { label: 'φ₂ (Red)', value: Number.isFinite(phi2Red) ? `${phi2Red.toFixed(1)}°` : '—' },
        { label: 'n(589 nm)', value: nWater.toFixed(3) },
      ];
      note = belowHorizon
        ? 'Above ~42° solar altitude the primary rainbow lies completely below the horizon! Only the faint top of the secondary bow (51°) can remain.'
        : "Every raindrop at φ₁ ≈ 42° from the anti-solar point directs red light to the observer's eye — forming a cone centered on the shadow of your head.";
    } else if (sceneMode === 'twoDrop') {
      const isSec = rainbowOrder === 'secondary';
      badge = { text: isSec ? 'Reversed Order (2×)' : 'Primary Order (1×)', tone: 'info' };
      metrics = [
        { label: 'Bow Order', value: isSec ? 'Secondary (2×)' : 'Primary (1×)' },
        {
          label: 'Top Color',
          value: isSec ? 'Violet' : 'Red',
          tone: 'accent',
        },
        { label: 'φ₁ (Red / V)', value: `${phi1Red.toFixed(1)}° / ${bounds.phi1Violet.toFixed(1)}°` },
        { label: 'φ₂ (Red / V)', value: `${phi2Red.toFixed(1)}° / ${bounds.phi2Violet.toFixed(1)}°` },
        { label: 'n(589 nm)', value: nWater.toFixed(3) },
      ];
      note = isSec
        ? 'With 2 internal reflections, violet bends to a larger angle (53°) than red (51°) — so the upper drop sends violet to your eye and red appears on the bottom!'
        : 'With 1 internal reflection, red bends to a larger angle (42°) than violet (41°) — so the upper drop sends red to your eye while violet passes over your head.';
    } else {
      const { pRefTrace, sRefTrace, nearPrimaryPeak, nearSecondaryPeak } = dropMetrics;
      const isCaustic = nearPrimaryPeak || nearSecondaryPeak;
      badge = isCaustic
        ? { text: 'Descartes Caustic Peak!', tone: 'good' }
        : { text: 'Tracing Rays', tone: 'info' };
      metrics = [
        { label: 'Impact b', value: impactB.toFixed(2) },
        { label: 'φ₁ (Primary)', value: `${pRefTrace.phiDeg.toFixed(1)}°`, tone: 'accent' },
        { label: 'φ₂ (Secondary)', value: `${sRefTrace.phiDeg.toFixed(1)}°` },
        {
          label: 'Max φ₁ (Red)',
          value: Number.isFinite(phi1Red) ? `${phi1Red.toFixed(1)}°` : '—',
          tone: nearPrimaryPeak ? 'good' : '',
        },
        {
          label: 'Min φ₂ (Red)',
          value: Number.isFinite(phi2Red) ? `${phi2Red.toFixed(1)}°` : '—',
          tone: nearSecondaryPeak ? 'good' : '',
        },
        { label: 'n(589 nm)', value: nWater.toFixed(3) },
      ];
      note = nearPrimaryPeak
        ? 'At b ≈ 0.86, dφ₁/db = 0 so rays bunch near 42° — forming the bright Primary Rainbow (Red outside, Violet inside).'
        : nearSecondaryPeak
          ? 'At b ≈ 0.95, dφ₂/db = 0 so rays bunch near 51° — forming the dimmer Secondary Rainbow (Red inside, Violet outside).'
          : 'Drag b toward 0.86 (primary peak) or 0.95 (secondary minimum) to observe Descartes caustic bunching.';
    }

    uiBridge?.setHUD({
      formulaLatex: '\\phi_1 = 4r - 2i, \\quad \\phi_2 = 180^\\circ + 2i - 6r',
      formulaText: 'φ₁ = 4r − 2i,  φ₂ = 180° + 2i − 6r',
      badge,
      metrics,
      note,
    });

    // ─── Sky Preview Window ──────────────────────────────────────────
    const isCaustic =
      sceneMode === 'singleDrop' &&
      (dropMetrics.nearPrimaryPeak || dropMetrics.nearSecondaryPeak);
    uiBridge?.setImagePreview({
      title: 'Sky View (Looking Away from Sun)',
      badge: isCaustic ? 'Caustic!' : sceneMode === 'arch3d' ? `Alt ${sunAltitude}°` : '40°–53°',
      badgeTone: isCaustic ? 'real' : '',
      caption:
        "Primary bow (42°, Red outside) · Alexander's Dark Band · Secondary bow (51°, Red inside).",
      draw: (ctx, w, h) =>
        drawSkyPreview(ctx, w, h, params, bounds, {
          phi1Active: dropMetrics ? dropMetrics.pRefTrace.phiDeg : phi1Red,
          phi2Active: dropMetrics ? dropMetrics.sRefTrace.phiDeg : phi2Red,
        }),
    });

    // ─── Lab Graph (φ vs Impact Parameter b) ─────────────────────────
    const curveDefs = [
      { nm: 650, color: '#f87171', label: 'Red 650 nm' },
      { nm: 550, color: '#4ade80', label: 'Green 550 nm' },
      { nm: 400, color: '#a78bfa', label: 'Violet 400 nm' },
    ];
    const samplesN = 90;
    const makeSeries = (yMaxClip) => {
      const series = [];
      for (const cd of curveDefs) {
        const nC = nWaterAt(nWater, cd.nm);
        if (showPrimary) {
          const pts = [];
          for (let k = 0; k <= samplesN; k += 1) {
            const bVal = (k / samplesN) * 0.995;
            const phi = rainbowAngleDeg(bVal, nC, 1);
            if (Number.isFinite(phi) && phi <= yMaxClip + 2) pts.push({ x: bVal, y: phi });
          }
          series.push({ points: pts, color: cd.color, width: 1.8 });
        }
        if (showSecondary) {
          const pts = [];
          for (let k = 0; k <= samplesN; k += 1) {
            const bVal = (k / samplesN) * 0.995;
            const phi = rainbowAngleDeg(bVal, nC, 2);
            if (Number.isFinite(phi) && phi <= yMaxClip + 8) pts.push({ x: bVal, y: phi });
          }
          series.push({ points: pts, color: cd.color, width: 1.5, dash: [4, 3] });
        }
      }
      return series;
    };

    const guides = [];
    if (showPrimary && bC1Red !== null) {
      guides.push({
        x: bC1Red,
        color: 'rgba(125, 211, 252, 0.72)',
        label: `b₁=${bC1Red.toFixed(2)}`,
        dash: [3, 3],
      });
    }
    if (showSecondary && bC2Red !== null) {
      guides.push({
        x: bC2Red,
        color: 'rgba(251, 191, 36, 0.72)',
        label: `b₂=${bC2Red.toFixed(2)}`,
        dash: [3, 3],
      });
    }

    const scatter = [];
    if (showPrimary && bC1Red !== null && Number.isFinite(phi1Red)) {
      scatter.push({ x: bC1Red, y: phi1Red, color: '#38bdf8', r: 4.2 });
    }
    if (showSecondary && bC2Red !== null && Number.isFinite(phi2Red)) {
      scatter.push({ x: bC2Red, y: phi2Red, color: '#fbbf24', r: 4.2 });
    }
    if (dropMetrics && showPrimary && showSecondary && Number.isFinite(dropMetrics.sRefTrace.phiDeg)) {
      scatter.push({
        x: impactB,
        y: dropMetrics.sRefTrace.phiDeg,
        color: isWhite ? '#fde047' : monoRgb.hexString,
        r: 4.0,
      });
    }

    const currentPoint = dropMetrics
      ? {
          x: impactB,
          y: showPrimary ? dropMetrics.pRefTrace.phiDeg : dropMetrics.sRefTrace.phiDeg,
          color: isWhite ? '#f8fafc' : monoRgb.hexString,
        }
      : {
          x: showPrimary ? (bC1Red ?? 0.86) : (bC2Red ?? 0.95),
          y: showPrimary ? phi1Red : phi2Red,
          color: '#f8fafc',
        };

    const badgeText =
      showPrimary && showSecondary && Number.isFinite(phi1Red) && Number.isFinite(phi2Red)
        ? `Peak φ₁ ${phi1Red.toFixed(1)}° · Min φ₂ ${phi2Red.toFixed(1)}°`
        : showPrimary && Number.isFinite(phi1Red)
          ? `Descartes Peak φ₁ = ${phi1Red.toFixed(1)}°`
          : Number.isFinite(phi2Red)
            ? `Descartes Min φ₂ = ${phi2Red.toFixed(1)}°`
            : '';

    uiBridge?.setGraph({
      modes: [
        {
          tabLabel: 'Overview (0°–95°)',
          title: 'Viewing Angle φ vs Impact Parameter b',
          subtitle: 'Solid: Primary φ₁ (1×) · Dashed: Secondary φ₂ (2×) · R / G / V',
          xMin: 0,
          xMax: 1,
          xTicks: 5,
          yMin: 0,
          yMax: 95,
          yTicks: 5,
          xLabel: 'Impact parameter b',
          yLabel: 'Viewing angle φ (°)',
          formatX: (v) => v.toFixed(1),
          formatY: (v) => `${Math.round(v)}°`,
          series: makeSeries(95),
          guides,
          scatter,
          currentPoint,
          badgeText,
        },
        {
          tabLabel: 'Caustic Zoom (34°–64°)',
          title: 'Descartes Caustic Dispersion Zoom',
          subtitle: 'Rays bunch at extrema (dφ/db = 0) → bright dispersed bows',
          xMin: 0.6,
          xMax: 1.0,
          xTicks: 4,
          yMin: 34,
          yMax: 64,
          yTicks: 6,
          xLabel: 'Impact parameter b',
          yLabel: 'Viewing angle φ (°)',
          formatX: (v) => v.toFixed(2),
          formatY: (v) => `${Math.round(v)}°`,
          series: makeSeries(64),
          guides,
          scatter,
          currentPoint,
          badgeText,
        },
      ],
    });
  },

  tick(elapsed) {
    if (!root || !latestParams) return;

    if (latestParams.sceneMode === 'arch3d') {
      // Gentle falling rain curtain shimmer
      if (archRainLines && archRainBase) {
        const pos = archRainLines.geometry.attributes.position;
        const heightSpan = 12.0;
        for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
          const r = archRainBase[i];
          const fall = ((elapsed * r.speed + i * 0.7) % heightSpan);
          const yTop = GROUND_Y + heightSpan - fall;
          const xTop = r.x - fall * 0.14;
          pos.setXYZ(i * 2, xTop, yTop, r.z);
          pos.setXYZ(i * 2 + 1, xTop - 0.08, yTop - r.len, r.z);
        }
        pos.needsUpdate = true;
      }
      // Subtle warm pulse on anti-solar marker
      if (archAntiSolarDot) {
        archAntiSolarDot.scale.setScalar(1 + 0.12 * Math.sin(elapsed * 2.6));
      }
    } else if (latestParams.sceneMode === 'twoDrop') {
      // Gentle solar corona breathing
      if (tdSunCorona) {
        const sc = 5.4 + 0.25 * Math.sin(elapsed * 2.2);
        tdSunCorona.scale.set(sc, sc, 1);
      }
    } else {
      // Single-droplet Descartes caustic glow pulse
      const pulse = 1 + 0.12 * Math.sin(elapsed * 4.5);
      if (pBounceGlow) {
        pBounceGlow.scale.setScalar(causticPrimaryActive ? pulse * 1.25 : 0.9);
        pBounceGlow.material.opacity = causticPrimaryActive ? 0.55 : 0.24;
      }
      if (sBounceGlow1 && sBounceGlow2) {
        const sScale = causticSecondaryActive ? pulse * 1.25 : 0.85;
        const sOp = causticSecondaryActive ? 0.48 : 0.2;
        sBounceGlow1.scale.setScalar(sScale);
        sBounceGlow2.scale.setScalar(sScale);
        sBounceGlow1.material.opacity = sOp;
        sBounceGlow2.material.opacity = sOp;
      }
      if (rimMat) {
        rimMat.opacity = causticPrimaryActive || causticSecondaryActive ? 0.92 : 0.72;
      }
    }
  },

  dispose(scene) {
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
    }
    // Explicitly dispose textures held inside ShaderMaterial uniforms & cached swaps
    for (const tex of managedTextures) {
      tex?.dispose?.();
    }
    managedTextures = [];

    root = null;
    uiBridge = null;
    latestParams = null;

    skyDomeMesh = null;
    skyDomeMat = null;
    skyTexOutdoor = null;
    skyTexTwoDrop = null;
    skyTexSingle = null;
    archGroup = null;
    twoDropGroup = null;
    singleDropGroup = null;

    archPrimaryMesh = null;
    archSecondaryMesh = null;
    archAlexMesh = null;
    archInteriorMesh = null;
    archPrimaryMat = null;
    archSecondaryMat = null;
    archAlexMat = null;
    archInteriorMat = null;
    archConeMesh = null;
    archConeMat = null;
    archAntiSolarLine = null;
    archAntiSolarDot = null;
    archAntiSolarLabel = null;
    archBowPrimaryLabel = null;
    archBowSecondaryLabel = null;
    archAlexLabel = null;
    archSunMarker = null;
    archSunRays = [];
    archSunArrowheads = [];
    archConeRays = [];
    archConeSecondaryRays = [];
    archAngleArc1 = null;
    archAngleArc2 = null;
    archAngleLabel1 = null;
    archAngleLabel2 = null;
    archRainLines = null;
    archRainBase = null;
    archConeRayGroup = null;

    tdSunGroup = null;
    tdSunCorona = null;
    tdDropTopGroup = null;
    tdDropBotGroup = null;
    tdDropTopMat = null;
    tdDropBotMat = null;
    tdSunRayTop = null;
    tdSunRayBot = null;
    tdTopEyeRay = null;
    tdTopMissRay = null;
    tdBotEyeRay = null;
    tdBotMissRay = null;
    tdTopInternalA = null;
    tdTopInternalB = null;
    tdTopInternalC = null;
    tdBotInternalA = null;
    tdBotInternalB = null;
    tdBotInternalC = null;
    tdExtTop = null;
    tdExtBot = null;
    tdEyeHorizLine = null;
    tdBarMesh = null;
    tdBarMat = null;
    tdBarTexPrimary = null;
    tdBarTexSecondary = null;
    tdArcTop = null;
    tdArcBot = null;
    tdTopHitLabel = null;
    tdTopMissLabel = null;
    tdBotHitLabel = null;
    tdBotMissLabel = null;
    tdAngleTopLabel = null;
    tdAngleBotLabel = null;
    tdBarTitleLabel = null;
    tdModeNoteLabel = null;
    tdTopDropLabel = null;
    tdBotDropLabel = null;

    dropletMat = null;
    rimMat = null;
    primaryGroup = null;
    secondaryGroup = null;
    pIncidentRay = null;
    pSeg1Rays = [];
    pSeg2Rays = [];
    pExitRays = [];
    pRefLine = null;
    pArcLine = null;
    pPhiLabel = null;
    pBounceDot = null;
    pBounceGlow = null;
    pEntryDot = null;
    pExitDot = null;

    sIncidentRay = null;
    sSeg1Rays = [];
    sSeg2Rays = [];
    sSeg3Rays = [];
    sExitRays = [];
    sRefLine = null;
    sArcLine = null;
    sPhiLabel = null;
    sBounce1Dot = null;
    sBounce2Dot = null;
    sBounceGlow1 = null;
    sBounceGlow2 = null;
    sEntryDot = null;
    sExitDot = null;

    spectralSamples = [];
    causticPrimaryActive = false;
    causticSecondaryActive = false;
  },
};

export default rainbowExperiment;
