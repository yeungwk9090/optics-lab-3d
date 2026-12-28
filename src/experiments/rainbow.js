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
// Observer stands on a slightly elevated wooden overlook deck clear of the bottom-left Sky View card.
const ARCH_FEET_POS = new THREE.Vector3(-5.0, -1.1, 0);
const ARCH_EYE_POS = new THREE.Vector3(-5.0, 1.4, 0);
// Scaled so the entire primary (42°) and secondary (51°) arches + observer + Sun
// frame cleanly inside cameraPreset while preserving exact Descartes angles.
const ARCH_DIST = 7.4;
const ARCH_ANGULAR_SEGS = 128;
const ARCH_RADIAL_SEGS = 24;
const ARCH_BAND_RADIAL_SEGS = 12;
const ARCH_CONE_RAY_COUNT = 6;
const RAIN_STREAK_COUNT = 240;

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
let archSunCoronaInner = null;
let archSunCoronaOuter = null;
let archSunBurstSprite = null;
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
let archClouds = [];
let archTerrainGroup = null;
let archGroundDeck = null;
let archSkyPlatform = null;
let archObsLabel = null;
let archLowerClouds = [];
let archPolaroidLens = null;
let archPolaroidRotor = null;
let archWingNavPort = null;
let archWingNavStbd = null;

// Mode 2: Two-Droplet references
let tdSunGroup = null;
let tdSunCorona = null;
let tdSunOuterHalo = null;
let tdSunBurstSprite = null;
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
let dropletFresnelMat = null;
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

/**
 * Enhanced laser ray with a third soft additive outer bloom aura sheath
 * for lush dispersed spectral trails in twoDrop and singleDrop modes.
 */
const _rayUp = new THREE.Vector3(0, 1, 0);
const _rayDir = new THREE.Vector3();
function createSpectralGlowRay(color = 0x38bdf8, radius = 0.03, haloRadius = 0.085, auraRadius = 0.19) {
  const base = createLaserRay(color, radius, haloRadius);
  const auraGeom = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  const auraMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const aura = new THREE.Mesh(auraGeom, auraMat);
  aura.renderOrder = 2;
  base.add(aura);

  // Ensure inner meshes never fog out
  if (base.userData.core?.material) base.userData.core.material.fog = false;
  if (base.userData.halo?.material) base.userData.halo.material.fog = false;

  const origSet = base.setEndpoints;
  base.setEndpoints = (p1, p2, opacity = 1.0, hexColor = null) => {
    origSet(p1, p2, opacity, hexColor);
    if (!base.visible) {
      aura.visible = false;
      return;
    }
    _rayDir.subVectors(p2, p1);
    const len = _rayDir.length();
    if (len < 1e-4) {
      aura.visible = false;
      return;
    }
    aura.visible = true;
    aura.position.copy(p1).addScaledVector(_rayDir, 0.5);
    _rayDir.normalize();
    aura.quaternion.setFromUnitVectors(_rayUp, _rayDir);
    aura.scale.set(auraRadius, len, auraRadius);
    auraMat.opacity = Math.min(0.2, 0.12 * opacity);
    if (hexColor !== null) {
      auraMat.color.set(hexColor);
    }
  };
  return base;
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
  canvas.width = variant === 'outdoor' ? 1024 : 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  const g = ctx.createLinearGradient(0, 0, 0, H);
  if (variant === 'outdoor') {
    // Rich painterly atmospheric sky: deep stormy twilight indigo overhead → misty horizon haze
    g.addColorStop(0.0, '#09132a');
    g.addColorStop(0.20, '#12264d');
    g.addColorStop(0.36, '#1f3e6e');
    g.addColorStop(0.46, '#345d8f');
    g.addColorStop(0.51, '#587fa6');
    g.addColorStop(0.545, '#426082');
    g.addColorStop(0.60, '#1e324a');
    g.addColorStop(1.0, '#101d30');
  } else if (variant === 'twodrop') {
    // Atmospheric twilight-indigo studio sky so sunlit corona, glass drops & rays pop
    g.addColorStop(0.0, '#0a162e');
    g.addColorStop(0.30, '#152e58');
    g.addColorStop(0.52, '#224578');
    g.addColorStop(0.72, '#172f52');
    g.addColorStop(1.0, '#0d1b33');
  } else {
    // Deep optical observatory slate-navy for high-contrast laser ray tracing
    g.addColorStop(0.0, '#070f21');
    g.addColorStop(0.50, '#10213d');
    g.addColorStop(1.0, '#081226');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (variant === 'outdoor') {
    // Three.js SphereGeometry equirectangular azimuth mapping:
    // u=0 / u=1 → -X (Sun side behind observer to the left)
    // u=0.50    → +X (Rainbow / rainstorm curtain side)
    // u=0.75    → -Z (Directly behind rainbow arch from camera's viewpoint)

    // 1. Dark misty blue-slate storm cloud bands behind the rainbow (+X / -Z: u ≈ 0.42..0.86)
    const stormWash = ctx.createRadialGradient(W * 0.64, H * 0.44, 18, W * 0.64, H * 0.44, W * 0.34);
    stormWash.addColorStop(0.0, 'rgba(10, 20, 42, 0.56)');
    stormWash.addColorStop(0.55, 'rgba(18, 34, 64, 0.34)');
    stormWash.addColorStop(1.0, 'rgba(18, 34, 64, 0.0)');
    ctx.fillStyle = stormWash;
    ctx.fillRect(0, 0, W, H * 0.62);

    // Sweeping horizontal storm strata behind rainbow for dramatic contrast
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 30; i += 1) {
      const cx = W * (0.40 + rand() * 0.48);
      const cy = H * (0.18 + rand() * 0.31);
      const rx = 75 + rand() * 140;
      const ry = 10 + rand() * 24;
      const dark = rand() > 0.32;
      const sg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
      sg.addColorStop(0, dark ? 'rgba(14, 26, 52, 0.24)' : 'rgba(116, 150, 188, 0.14)');
      sg.addColorStop(1, 'rgba(14, 26, 52, 0.0)');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Warm golden-amber sunlit scatter behind the observer (-X: wraps seamlessly at x=0 and x=W)
    for (const sx of [0, W]) {
      const sunGlowOuter = ctx.createRadialGradient(sx, H * 0.43, 12, sx, H * 0.43, W * 0.32);
      sunGlowOuter.addColorStop(0.0, 'rgba(255, 226, 158, 0.62)');
      sunGlowOuter.addColorStop(0.25, 'rgba(251, 182, 102, 0.38)');
      sunGlowOuter.addColorStop(0.55, 'rgba(218, 134, 96, 0.16)');
      sunGlowOuter.addColorStop(1.0, 'rgba(218, 134, 96, 0.0)');
      ctx.fillStyle = sunGlowOuter;
      ctx.fillRect(0, 0, W, H * 0.65);

      const horizonGold = ctx.createRadialGradient(sx, H * 0.50, 8, sx, H * 0.50, W * 0.24);
      horizonGold.addColorStop(0.0, 'rgba(255, 238, 196, 0.50)');
      horizonGold.addColorStop(0.5, 'rgba(245, 174, 98, 0.22)');
      horizonGold.addColorStop(1.0, 'rgba(245, 174, 98, 0.0)');
      ctx.fillStyle = horizonGold;
      ctx.fillRect(0, H * 0.30, W, H * 0.32);
    }

    // 3. Soft sunlit cirrus wisps wrapped seamlessly across azimuth
    for (let i = 0; i < 28; i += 1) {
      const u = rand();
      const cx = u * W;
      const cy = H * (0.28 + rand() * 0.20);
      const rx = 50 + rand() * 90;
      const ry = 7 + rand() * 14;
      const nearSun = u < 0.22 || u > 0.82;
      const col = nearSun ? 'rgba(255, 224, 172, 0.16)' : 'rgba(176, 204, 234, 0.11)';
      for (const offset of [-W, 0, W]) {
        const px = cx + offset;
        if (px + rx < 0 || px - rx > W) continue;
        const cg = ctx.createRadialGradient(px, cy, 2, px, cy, rx);
        cg.addColorStop(0, col);
        cg.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(px, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 4. Gentle atmospheric horizon mist ribbon
    const mist = ctx.createLinearGradient(0, H * 0.45, 0, H * 0.58);
    mist.addColorStop(0.0, 'rgba(130, 168, 206, 0.0)');
    mist.addColorStop(0.45, 'rgba(130, 168, 206, 0.18)');
    mist.addColorStop(1.0, 'rgba(22, 36, 61, 0.0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, H * 0.45, W, H * 0.14);
  } else if (variant === 'twodrop') {
    // Subtle warm sunlight glow on the left + deeper indigo on the right
    for (const sx of [0, W]) {
      const warmL = ctx.createRadialGradient(sx, H * 0.38, 10, sx, H * 0.38, W * 0.34);
      warmL.addColorStop(0.0, 'rgba(253, 210, 128, 0.26)');
      warmL.addColorStop(0.5, 'rgba(251, 174, 88, 0.09)');
      warmL.addColorStop(1.0, 'rgba(251, 174, 88, 0.0)');
      ctx.fillStyle = warmL;
      ctx.fillRect(0, 0, W, H);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return registerTexture(tex);
}

/**
 * Seamless tileable fine grass-blade meadow texture — ZERO polka dots!
 * Combines subtle organic painterly washes with thousands of delicate grass-blade strokes.
 */
function createMeadowTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Neutral-bright lush base (multiplied smoothly with sculpted terrain vertex colors)
  ctx.fillStyle = '#7fa16e';
  ctx.fillRect(0, 0, size, size);

  let seed = 7331;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Soft low-contrast organic soil/clover tone variations (feathered wide gradients, never dots)
  for (let i = 0; i < 48; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 46 + rand() * 84;
    const warm = rand() > 0.45;
    const col = warm ? 'rgba(164, 186, 108, 0.09)' : 'rgba(42, 78, 52, 0.09)';
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        const rg = ctx.createRadialGradient(px, py, 4, px, py, r);
        rg.addColorStop(0, col);
        rg.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = rg;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
  }

  // Thousands of fine hair-thin directional grass-blade strokes (seamlessly tile-wrapped)
  ctx.lineCap = 'round';
  const palette = [
    'rgba(62, 108, 66, 0.34)',
    'rgba(86, 134, 76, 0.32)',
    'rgba(128, 166, 94, 0.28)',
    'rgba(168, 188, 112, 0.22)',
    'rgba(44, 82, 54, 0.30)',
  ];
  for (let i = 0; i < 3200; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 7 + rand() * 14;
    const tilt = (rand() - 0.38) * 7.5;
    const curve = (rand() - 0.5) * 4.5;
    ctx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    ctx.lineWidth = 0.7 + rand() * 1.1;

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const sx = x + ox;
        const sy = y + oy;
        if (sx < -22 || sx > size + 22 || sy < -22 || sy > size + 22) continue;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + tilt * 0.5 + curve, sy - len * 0.55, sx + tilt, sy - len);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = 4;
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
    ctx.strokeStyle = 'rgba(42, 26, 14, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, row * plankH + plankH * 0.45);
    ctx.bezierCurveTo(
      85,
      row * plankH + plankH * 0.32,
      170,
      row * plankH + plankH * 0.62,
      256,
      row * plankH + plankH * 0.44
    );
    ctx.stroke();
    ctx.fillStyle = 'rgba(28, 16, 8, 0.55)';
    ctx.fillRect(0, row * plankH, 256, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

/**
 * Soft-feathered painterly billowing cloud puff sprite texture.
 * Multi-lobed organic cumulus shape with sunlit upper-left warmth & cool misty underbelly.
 */
function createCloudPuffTexture(sunlitWarm = false) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const lobes = [
    [128, 134, 78, 0.42, false],
    [82, 136, 62, 0.36, true],
    [174, 140, 60, 0.32, false],
    [108, 102, 66, 0.44, true],
    [152, 108, 58, 0.36, false],
    [126, 152, 72, 0.28, false],
  ];

  for (const [cx, cy, r, alpha, isRim] of lobes) {
    const g = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.22, r * 0.08, cx, cy, r);
    if (isRim && sunlitWarm) {
      g.addColorStop(0.0, `rgba(255, 246, 224, ${alpha})`);
      g.addColorStop(0.45, `rgba(252, 232, 196, ${alpha * 0.68})`);
      g.addColorStop(1.0, 'rgba(252, 232, 196, 0.0)');
    } else if (isRim) {
      g.addColorStop(0.0, `rgba(248, 250, 255, ${alpha})`);
      g.addColorStop(0.48, `rgba(222, 234, 248, ${alpha * 0.62})`);
      g.addColorStop(1.0, 'rgba(200, 218, 240, 0.0)');
    } else {
      g.addColorStop(0.0, `rgba(210, 224, 242, ${alpha * 0.92})`);
      g.addColorStop(0.52, `rgba(148, 172, 204, ${alpha * 0.48})`);
      g.addColorStop(1.0, 'rgba(116, 142, 178, 0.0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

/**
 * Soft feathery golden sunburst diffraction flare texture for radiant Sun corona.
 */
function createSunburstTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Soft inner aureole
  const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, 96);
  core.addColorStop(0.0, 'rgba(255, 252, 224, 0.72)');
  core.addColorStop(0.32, 'rgba(253, 224, 128, 0.28)');
  core.addColorStop(1.0, 'rgba(251, 191, 36, 0.0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // Feathery tapered radial light shafts (12 alternating long/short beams)
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 12; i += 1) {
    ctx.save();
    ctx.rotate((i / 12) * Math.PI * 2);
    const len = i % 2 === 0 ? 118 : 84;
    const halfW = i % 2 === 0 ? 11 : 8;
    const rg = ctx.createLinearGradient(0, 0, len, 0);
    rg.addColorStop(0.0, 'rgba(255, 248, 204, 0.50)');
    rg.addColorStop(0.35, 'rgba(253, 224, 110, 0.20)');
    rg.addColorStop(1.0, 'rgba(251, 191, 36, 0.0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, -halfW * 0.45);
    ctx.quadraticCurveTo(len * 0.5, -halfW * 0.18, len, 0);
    ctx.quadraticCurveTo(len * 0.5, halfW * 0.18, 0, halfW * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return registerTexture(tex);
}

/**
 * 1D radial spectrum texture for the 3D rainbow arc shader.
 * reverse = false → Primary (inner pastel supernumerary fringes → vivid violet..red → warm outer halo)
 * reverse = true  → Secondary (softly feathered reversed red inner → violet outer)
 */
function createSpectrumBandTexture(reverse = false) {
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(4, height);

  const smooth = (edge0, edge1, x) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  for (let py = 0; py < height; py += 1) {
    // Canvas y=0 is top (v=1 in UV with flipY=true)
    const v = 1 - py / (height - 1);

    let rf = 0;
    let gf = 0;
    let bf = 0;
    let af = 0;

    if (!reverse) {
      // Primary Bow mapped across expanded ribbon [r1In - 0.55, r1Out + 0.35]:
      // v ∈ [0.00, 0.28]: delicate pastel supernumerary fringes just inside violet
      // v ∈ [0.24, 0.86]: rich luminous main Descartes spectrum (400 nm → 680 nm)
      // v ∈ [0.80, 1.00]: soft warm crimson-amber outer halo bloom
      const mainT = (v - 0.24) / (0.86 - 0.24);
      if (mainT >= -0.08 && mainT <= 1.12) {
        const clampedT = Math.max(0, Math.min(1, mainT));
        const nm = 400 + clampedT * 276;
        const rgb = wavelengthToRGB(nm);
        const envIn = smooth(0.18, 0.34, v);
        const envOut = 1.0 - smooth(0.76, 0.96, v);
        const env = envIn * envOut;
        // Rich perceptual saturation with gentle warm luminance lift
        const satBoost = 1.18;
        const lum = (0.34 + 0.66 * env) * (0.94 + 0.12 * Math.sin(clampedT * Math.PI));
        rf += rgb.r * lum * satBoost;
        gf += rgb.g * lum * satBoost;
        bf += rgb.b * lum * satBoost;
        af += env * 0.96;
      }

      // Soft wide luminous rainbow halo envelope
      const haloEnv = smooth(0.16, 0.54, v) * (1.0 - smooth(0.58, 0.99, v));
      const haloNm = 415 + Math.max(0, Math.min(1, (v - 0.20) / 0.72)) * 245;
      const hRgb = wavelengthToRGB(haloNm);
      rf += hRgb.r * haloEnv * 0.22;
      gf += hRgb.g * haloEnv * 0.22;
      bf += hRgb.b * haloEnv * 0.22;
      af += haloEnv * 0.16;

      // Subtle pastel Airy supernumerary interference fringes just inside violet (v < 0.28)
      if (v < 0.30) {
        const distIn = Math.max(0, 0.27 - v) / 0.27; // 0 at violet edge, 1 toward interior
        const damp = Math.exp(-distIn * 3.1) * smooth(0.01, 0.08, v) * (1.0 - smooth(0.24, 0.30, v));
        const wave = 0.5 + 0.5 * Math.cos(distIn * Math.PI * 4.4 - 0.4);
        const fringe = damp * Math.pow(wave, 1.5) * 0.26;
        // Alternate gentle pastel mint-cyan & soft lavender-rose tints
        const alt = 0.5 + 0.5 * Math.sin(distIn * Math.PI * 2.2);
        rf += fringe * (0.68 + 0.26 * alt);
        gf += fringe * (0.94 - 0.16 * alt);
        bf += fringe * (0.98 - 0.04 * alt);
        af += fringe * 0.85;
      }
    } else {
      // Secondary Bow: softer reversed spectrum (red inner v≈0.14 → violet outer v≈0.86)
      const mainT = Math.max(0, Math.min(1, (v - 0.14) / 0.72));
      const nm = 672 - mainT * 272;
      const rgb = wavelengthToRGB(nm);
      const envIn = smooth(0.02, 0.25, v);
      const envOut = 1.0 - smooth(0.74, 0.98, v);
      const env = envIn * envOut;
      const boost = 0.30 + 0.70 * env;
      rf = rgb.r * boost * 1.12;
      gf = rgb.g * boost * 1.10;
      bf = rgb.b * boost * 1.15;
      af = env * 0.92;
    }

    const r = Math.min(255, Math.round(Math.max(0, rf) * 255));
    const g = Math.min(255, Math.round(Math.max(0, gf) * 255));
    const b = Math.min(255, Math.round(Math.max(0, bf) * 255));
    const a = Math.min(255, Math.round(Math.max(0, af) * 255));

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
  const sheen = ctx.createLinearGradient(0, 0, 64, 0);
  sheen.addColorStop(0.0, 'rgba(255,255,255,0.32)');
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.75, 'rgba(0,0,0,0.05)');
  sheen.addColorStop(1.0, 'rgba(0,0,0,0.24)');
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

// ─── Sculpted 3D Meadow Terrain & Distant Misty Mountains ────────────
function sampleMeadowHeight(x, z) {
  const distObs = Math.hypot(x - ARCH_FEET_POS.x, z - ARCH_FEET_POS.z);
  // Keep terrain flat right under the observer's wooden platform posts
  const obsFlat = Math.max(0, Math.min(1, (distObs - 2.6) / 3.8));
  const obsSmooth = obsFlat * obsFlat * (3 - 2 * obsFlat);

  const r = Math.hypot(x, z);
  // Gentle valley undulation near meadow center, rising gracefully into distant hills near horizon
  const nearRoll =
    (Math.sin(x * 0.085 + 0.4) * Math.cos(z * 0.075 - 0.3) * 0.22 +
      Math.sin(x * 0.16 - z * 0.14 + 1.1) * 0.09) *
    obsSmooth;

  const farT = Math.max(0, Math.min(1, (r - 17.5) / 48.0));
  const farCurve = farT * farT;
  const farWave =
    1.55 +
    1.05 * Math.sin(x * 0.055 + z * 0.042 + 0.6) +
    0.65 * Math.cos(x * 0.09 - z * 0.075 - 0.8) +
    0.35 * Math.sin(x * 0.13 + z * 0.11);
  const farHills = farCurve * Math.max(0.18, farWave);

  // Keep rainbow footprint valley gently nestled near GROUND_Y so feet dissolve into mist cleanly
  const archZone = Math.exp(-Math.pow((x - 2.4) / 7.2, 2) - Math.pow(z / 13.5, 2));
  const localH = Math.max(-0.08, nearRoll * (1 - 0.55 * archZone)) + farHills * (1 - 0.45 * archZone);

  return GROUND_Y + localH;
}

function createSculptedMeadowTerrain(meadowTex) {
  const angSegs = 96;
  const radSegs = 46;
  const maxR = 76;
  const vertCount = (angSegs + 1) * (radSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  const colSunlit = new THREE.Color(0x6e944b); // Warm sunlit golden-olive meadow
  const colEmerald = new THREE.Color(0x3a6d45); // Rich lush emerald grass
  const colDeep = new THREE.Color(0x234937); // Shaded storm-side pine emerald
  const colMist = new THREE.Color(0x203552); // Atmospheric horizon blend into 0x16243d
  const tmpCol = new THREE.Color();

  for (let j = 0; j <= radSegs; j += 1) {
    const tr = j / radSegs;
    const radius = maxR * Math.pow(tr, 1.42);
    for (let i = 0; i <= angSegs; i += 1) {
      const ta = i / angSegs;
      const theta = ta * Math.PI * 2;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;
      const y = sampleMeadowHeight(x, z);

      const vi = j * (angSegs + 1) + i;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;

      uvs[vi * 2] = (x + maxR) / (maxR * 2);
      uvs[vi * 2 + 1] = (z + maxR) / (maxR * 2);

      // Sunlit golden-olive bias on the left (-X) & crests, deep wet emerald under the storm (+X)
      const sunBias = Math.max(0, Math.min(1, 0.52 - x / 38 + (y - GROUND_Y) * 0.22));
      const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + z * 0.085) * Math.cos(x * 0.06 - z * 0.09);
      tmpCol.copy(colDeep).lerp(colEmerald, 0.45 + 0.55 * patch);
      tmpCol.lerp(colSunlit, sunBias * 0.62);

      // Soft horizon atmospheric perspective toward indigo fog
      const horizonFade = Math.max(0, Math.min(1, (radius - 30) / 42));
      tmpCol.lerp(colMist, horizonFade * horizonFade * 0.85);

      colors[vi * 3] = tmpCol.r;
      colors[vi * 3 + 1] = tmpCol.g;
      colors[vi * 3 + 2] = tmpCol.b;
    }
  }

  for (let j = 0; j < radSegs; j += 1) {
    for (let i = 0; i < angSegs; i += 1) {
      const a = j * (angSegs + 1) + i;
      const b = (j + 1) * (angSegs + 1) + i;
      const c = (j + 1) * (angSegs + 1) + (i + 1);
      const d = j * (angSegs + 1) + (i + 1);
      // Counter-clockwise when viewed from +Y so normals point upward
      indices.push(a, d, b, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: meadowTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

/**
 * Panoramic misty blue-purple distant mountain ridge silhouette ring.
 */
function createMountainRidgeRing(radius, baseHeight, peakScale, baseHex, crestHex, phaseOffset) {
  const segs = 168;
  const vertCount = (segs + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  const cBase = new THREE.Color(baseHex);
  const cCrest = new THREE.Color(crestHex);
  const cWarmRim = new THREE.Color(0x6d698c); // Hint of warm sunset-lavender on sun-facing ridges
  const tmp = new THREE.Color();

  for (let i = 0; i <= segs; i += 1) {
    const theta = (i / segs) * Math.PI * 2;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;

    // Multi-octave organic alpine ridge silhouette (higher across far -Z/+X vista behind rainbow)
    const vistaBoost = 0.72 + 0.42 * Math.max(0, -Math.sin(theta) * 0.75 + Math.cos(theta) * 0.55);
    const ridge =
      0.48 +
      0.34 * Math.sin(theta * 3.0 + phaseOffset) +
      0.24 * Math.sin(theta * 7.0 + phaseOffset * 1.7 + 1.2) +
      0.14 * Math.sin(theta * 13.0 - phaseOffset * 0.9 + 2.4) +
      0.07 * Math.cos(theta * 23.0 + phaseOffset * 2.1);
    const peakY = GROUND_Y + baseHeight + Math.max(0.4, ridge) * peakScale * vistaBoost;

    // Bottom vertex buried neatly below distant terrain
    const bi = i * 2;
    positions[bi * 3] = x;
    positions[bi * 3 + 1] = GROUND_Y - 2.2;
    positions[bi * 3 + 2] = z;
    colors[bi * 3] = cBase.r;
    colors[bi * 3 + 1] = cBase.g;
    colors[bi * 3 + 2] = cBase.b;

    // Top silhouette ridge vertex
    const ti = i * 2 + 1;
    positions[ti * 3] = x;
    positions[ti * 3 + 1] = peakY;
    positions[ti * 3 + 2] = z;
    const sunSide = Math.max(0, -Math.cos(theta));
    tmp.copy(cCrest).lerp(cWarmRim, sunSide * 0.35);
    colors[ti * 3] = tmp.r;
    colors[ti * 3 + 1] = tmp.g;
    colors[ti * 3 + 2] = tmp.b;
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
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: true,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = -4;
  return mesh;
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

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.285, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.rotation.z = 0.42 * facing;
  hair.position.set(-0.03 * facing, 0.03, 0);
  headGroup.add(hair);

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

function createWoodenPlatform(x, yTop, z, width = 2.6, depth = 2.2, woodTex = null, groundY = null) {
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

  // Grounded corner timber support posts when elevated above the meadow
  if (groundY !== null && yTop > groundY + 0.08) {
    const postH = yTop - groundY + 0.24;
    const postGeom = new THREE.BoxGeometry(0.16, postH, 0.16);
    const hx = width * 0.44;
    const hz = depth * 0.42;
    for (const [px, pz] of [
      [-hx, -hz],
      [hx, -hz],
      [-hx, hz],
      [hx, hz],
    ]) {
      const post = new THREE.Mesh(postGeom, trimMat);
      post.position.set(px, -0.18 - postH * 0.5, pz);
      g.add(post);
    }
    // Small welcoming entry step on the back-left side of the deck
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, depth * 0.62), deckMat);
    step.position.set(-width * 0.5 - 0.26, -(yTop - groundY) * 0.52, 0);
    g.add(step);
  }

  return g;
}

/**
 * Stylized sleek airplane wing / high-altitude sky viewing platform silhouette.
 * Shown under the observer's feet when Airplane View (Full 360° Circle) is enabled.
 */
function createSkyWingPlatform(feetPos) {
  const g = new THREE.Group();
  g.position.copy(feetPos);

  const wingMat = new THREE.MeshStandardMaterial({
    color: 0xdce6f2,
    roughness: 0.34,
    metalness: 0.42,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.5,
    metalness: 0.35,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.2,
  });
  const accentMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    toneMapped: false,
    fog: false,
  });

  // Swept airfoil planform extruded vertically to form a sleek aerodynamic airplane wing
  const wingShape = new THREE.Shape();
  wingShape.moveTo(1.15, 0.0);
  wingShape.lineTo(0.28, 2.35);
  wingShape.lineTo(-0.52, 2.35);
  wingShape.lineTo(-0.88, 0.0);
  wingShape.lineTo(-0.52, -2.35);
  wingShape.lineTo(0.28, -2.35);
  wingShape.closePath();

  const wingGeom = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.055,
    bevelSegments: 3,
  });
  // ExtrudeGeometry builds in XY and extrudes along +Z; rotate so planform lies in XZ plane
  wingGeom.rotateX(-Math.PI / 2);
  const wingMesh = new THREE.Mesh(wingGeom, wingMat);
  wingMesh.position.y = -0.22;
  g.add(wingMesh);

  // Subtle dark observation deck pad right beneath the observer's shoes
  const pad = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.06, 1.35), deckMat);
  pad.position.set(0.05, -0.04, 0);
  g.add(pad);

  // Sleek tapered under-fuselage cradle fairing
  const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.55, 8, 16), trimMat);
  fuselage.rotation.z = Math.PI / 2;
  fuselage.scale.set(0.85, 1.0, 1.25);
  fuselage.position.set(0.06, -0.34, 0);
  g.add(fuselage);

  // Glowing sky-blue leading-edge safety rail / telemetry trim
  const noseArc = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 1.4), accentMat);
  noseArc.position.set(0.82, -0.05, 0);
  g.add(noseArc);

  // Sleek upturned winglets at port (-Z) and starboard (+Z) tips
  const wingletGeom = new THREE.BoxGeometry(0.68, 0.42, 0.06);
  for (const side of [-1, 1]) {
    const winglet = new THREE.Mesh(wingletGeom, wingMat);
    winglet.position.set(-0.14, 0.03, side * 2.38);
    winglet.rotation.x = side * -0.26;
    winglet.rotation.y = side * 0.18;
    g.add(winglet);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.055, 0.075), accentMat);
    stripe.position.set(-0.12, 0.16, side * 2.41);
    stripe.rotation.x = side * -0.26;
    stripe.rotation.y = side * 0.18;
    g.add(stripe);
  }

  // Aviation wingtip navigation lights (red port -Z, emerald starboard +Z)
  archWingNavPort = createMarkerDot(0xf87171, 0.065, 0.95);
  archWingNavPort.position.set(0.22, 0.18, -2.44);
  archWingNavStbd = createMarkerDot(0x4ade80, 0.065, 0.95);
  archWingNavStbd.position.set(0.22, 0.18, 2.44);
  g.add(archWingNavPort, archWingNavStbd);

  // Soft wispy contrail puffs trailing aft (-X) from wingtips
  const trailTex = createRadialGlowTexture(
    'rgba(226, 240, 255, 0.42)',
    'rgba(186, 218, 250, 0.14)',
    'rgba(186, 218, 250, 0.0)'
  );
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k += 1) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: trailTex,
          transparent: true,
          opacity: 0.36 - k * 0.12,
          depthWrite: false,
          fog: false,
        })
      );
      sp.position.set(-1.35 - k * 1.15, -0.02, side * (2.25 + k * 0.18));
      sp.scale.set(2.1 + k * 0.9, 0.55 + k * 0.22, 1);
      sp.renderOrder = 1;
      g.add(sp);
    }
  }

  g.visible = false;
  return g;
}

/**
 * Compact 3D Polaroid filter analyzer disc floating in front of the observer's eye.
 * Its inner rotor aligns the visible transmission axis grid & arrow to Polaroid Axis φ.
 */
function createPolaroidLensProp() {
  const g = new THREE.Group();
  const radius = 0.44;

  // Translucent dark-tinted Polaroid glass disc
  const lensMesh = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 36),
    new THREE.MeshBasicMaterial({
      color: 0x0b162a,
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    })
  );
  lensMesh.renderOrder = 6;
  g.add(lensMesh);

  // Sleek circular bezel frame
  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.032, 12, 48),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.45,
      roughness: 0.3,
      metalness: 0.65,
    })
  );
  bezel.renderOrder = 7;
  g.add(bezel);

  // Rotating polarising transmission axis assembly (local +X = transmission axis)
  const rotor = new THREE.Group();
  const slatMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    fog: false,
  });
  for (let i = -3; i <= 3; i += 1) {
    if (i === 0) continue;
    const y = i * 0.11;
    const halfX = Math.sqrt(Math.max(0.01, (radius - 0.04) * (radius - 0.04) - y * y));
    const lineGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-halfX, y, 0.01),
      new THREE.Vector3(halfX, y, 0.01),
    ]);
    const line = new THREE.Line(lineGeom, slatMat);
    line.renderOrder = 8;
    rotor.add(line);
  }

  // Prominent glowing cyan-white transmission axis bar & double arrowheads
  const axisMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
    fog: false,
  });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.56, 0.034, 0.018), axisMat);
  bar.position.z = 0.015;
  bar.renderOrder = 9;
  rotor.add(bar);

  const tipGeom = new THREE.ConeGeometry(0.065, 0.15, 8);
  const tipPos = new THREE.Mesh(tipGeom, axisMat);
  tipPos.rotation.z = -Math.PI / 2;
  tipPos.position.set(radius * 0.84, 0, 0.015);
  tipPos.renderOrder = 9;
  const tipNeg = new THREE.Mesh(tipGeom, axisMat);
  tipNeg.rotation.z = Math.PI / 2;
  tipNeg.position.set(-radius * 0.84, 0, 0.015);
  tipNeg.renderOrder = 9;
  rotor.add(tipPos, tipNeg);

  g.add(rotor);
  g.visible = false;
  return { group: g, rotor };
}

/**
 * Combines rim-lit vapor-edged volumetric core puffs (soft Fresnel edge fade, golden -X sunlit rim,
 * cool misty blue-gray belly) + layered translucent painterly radial cloud sprites.
 */
function createVolumetricCloudMaterial(sunlitBoost = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTopColor: { value: new THREE.Color(sunlitBoost > 1.0 ? 0xfff5e0 : 0xebf3fc) },
      uSunRimColor: { value: new THREE.Color(0xffdfa8) },
      uBellyColor: { value: new THREE.Color(0x4b6486) },
      uSunDir: { value: new THREE.Vector3(-0.82, 0.52, 0.24).normalize() },
      uOpacity: { value: 0.64 },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mvPos = viewMatrix * wp;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uSunRimColor;
      uniform vec3 uBellyColor;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec3 wn = normalize(vWorldNormal);
        float upFactor = smoothstep(-0.65, 0.72, wn.y);
        float sunFace = smoothstep(-0.25, 0.85, dot(wn, uSunDir));
        vec3 col = mix(uBellyColor, uTopColor, upFactor);
        col = mix(col, uSunRimColor, sunFace * (0.35 + 0.45 * upFactor));
        // Soft vapor silhouette feathering (zero hard plastic sphere edges!)
        float facing = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
        float edgeFeather = pow(facing, 1.35);
        float alpha = uOpacity * edgeFeather;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

function createVolumetricCloudCluster(scale, sunlitSide, puffTexWarm, puffTexCool) {
  const g = new THREE.Group();
  const coreMat = createVolumetricCloudMaterial(sunlitSide ? 1.2 : 0.95);

  // Soft vapor-feathered inner volumetric lobes
  const coreLobes = [
    [-1.35, -0.08, 0.05, 1.05, 0.68, 0.78],
    [-0.45, 0.28, 0.12, 1.28, 0.88, 0.92],
    [0.58, 0.34, -0.1, 1.38, 0.92, 0.95],
    [1.48, -0.02, 0.08, 1.0, 0.66, 0.8],
    [0.05, -0.28, 0.02, 1.95, 0.56, 0.95],
  ];
  for (const [px, py, pz, sx, sy, sz] of coreLobes) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), coreMat);
    mesh.position.set(px, py, pz);
    mesh.scale.set(sx, sy, sz);
    mesh.renderOrder = -1;
    g.add(mesh);
  }

  // Layered translucent radial-gradient cloud billboard sprites (golden sunlit rims on -X, cool bellies below)
  const spriteSpecs = [
    // [x, y, z, scaleX, scaleY, colorHex, opacity, warmTex]
    [-1.55, 0.16, 0.22, 3.0, 2.15, sunlitSide ? 0xfff0d0 : 0xfdebd0, 0.42, true],
    [-0.55, 0.56, 0.28, 3.4, 2.35, sunlitSide ? 0xfff6e2 : 0xf1f5f9, 0.44, true],
    [0.52, 0.52, 0.15, 3.5, 2.35, 0xe2ecf8, 0.38, false],
    [1.52, 0.10, 0.10, 2.9, 2.05, 0xcbd9eb, 0.34, false],
    [-0.35, -0.36, 0.32, 3.6, 1.75, 0x5c769a, 0.36, false],
    [0.75, -0.38, 0.25, 3.4, 1.65, 0x486284, 0.34, false],
  ];
  for (const [px, py, pz, sx, sy, hex, op, warm] of spriteSpecs) {
    const smat = new THREE.SpriteMaterial({
      map: warm ? puffTexWarm : puffTexCool,
      color: hex,
      transparent: true,
      opacity: op,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(smat);
    sp.position.set(px, py, pz);
    sp.scale.set(sx, sy, 1);
    sp.renderOrder = 0;
    g.add(sp);
  }

  g.scale.setScalar(scale);
  return g;
}

/**
 * Radiant multi-layered Sun assembly (photosphere core + golden chromosphere +
 * inner aureole + outer atmospheric corona + feathery animated sunburst diffraction flare).
 */
function createRadiantSunAssembly(coreRadius, innerHaloScale, outerHaloScale, burstScale) {
  const group = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius, 28, 22),
    new THREE.MeshBasicMaterial({ color: 0xfffff2, toneMapped: false, fog: false })
  );
  core.renderOrder = 8;

  const chromo = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius * 1.18, 24, 18),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    })
  );
  chromo.renderOrder = 7;

  const innerTex = createRadialGlowTexture(
    'rgba(255, 252, 220, 0.96)',
    'rgba(253, 214, 102, 0.48)',
    'rgba(251, 191, 36, 0.0)'
  );
  const innerHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: innerTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  innerHalo.scale.set(innerHaloScale, innerHaloScale, 1);
  innerHalo.renderOrder = 7;

  const outerTex = createRadialGlowTexture(
    'rgba(253, 206, 114, 0.42)',
    'rgba(245, 158, 72, 0.16)',
    'rgba(245, 158, 72, 0.0)'
  );
  const outerHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: outerTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  outerHalo.scale.set(outerHaloScale, outerHaloScale, 1);
  outerHalo.renderOrder = 6;

  const burstTex = createSunburstTexture();
  const burstSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: burstTex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  burstSprite.scale.set(burstScale, burstScale, 1);
  burstSprite.renderOrder = 7;

  group.add(outerHalo, burstSprite, innerHalo, chromo, core);
  return { group, innerHalo, outerHalo, burstSprite };
}

/**
 * Crystal-clear Fresnel-rimmed glossy raindrop shell shader + specular glint sprites.
 */
function createDropletFresnelMaterial(rimColorHex = 0xbae6fd, rimIntensity = 0.9) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRimColor: { value: new THREE.Color(rimColorHex) },
      uCoreTint: { value: new THREE.Color(0x38bdf8) },
      uIntensity: { value: rimIntensity },
    },
    vertexShader: `
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uRimColor;
      uniform vec3 uCoreTint;
      uniform float uIntensity;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      void main() {
        float ndv = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.55);
        float sheen = pow(1.0 - ndv, 5.2);
        vec3 col = mix(uCoreTint, uRimColor, fresnel) + vec3(0.45, 0.55, 0.65) * sheen;
        float alpha = (0.04 + 0.76 * fresnel + 0.25 * sheen) * uIntensity;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

function createGlintSprite(scale, innerRgba = 'rgba(255,255,255,0.96)', midRgba = 'rgba(224,242,254,0.38)') {
  const tex = createRadialGlowTexture(innerRgba, midRgba, 'rgba(255,255,255,0.0)');
  const sp = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sp.scale.set(scale, scale * 0.75, 1);
  sp.renderOrder = 6;
  return sp;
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
  // Store exact dimensions so updateArchRibbonGeometry ALWAYS matches the vertex buffer stride!
  geom.userData.angSegs = angSegs;
  geom.userData.radSegs = radSegs;
  return geom;
}

function updateArchRibbonGeometry(mesh, center, vAxis, rIn, rOut, maxAlphaAngle = Math.PI) {
  const angSegs = mesh.geometry.userData.angSegs ?? ARCH_ANGULAR_SEGS;
  const radSegs = mesh.geometry.userData.radSegs ?? ARCH_RADIAL_SEGS;
  const pos = mesh.geometry.attributes.position;
  let vi = 0;
  for (let i = 0; i <= angSegs; i += 1) {
    const t = i / angSegs;
    const alpha = -maxAlphaAngle + 2 * maxAlphaAngle * t;
    const ca = Math.cos(alpha);
    const sa = Math.sin(alpha);
    for (let j = 0; j <= radSegs; j += 1) {
      const vr = j / radSegs;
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

function createArchBowShaderMaterial(spectrumTex, opacity = 0.92, additive = true) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: spectrumTex },
      uOpacity: { value: opacity },
      uClipGroundY: { value: -1.58 },
      uPolaroidOn: { value: 0.0 },
      uPolaroidRad: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uTex;
      uniform float uOpacity;
      uniform float uClipGroundY;
      uniform float uPolaroidOn;
      uniform float uPolaroidRad;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        if (vWorldPos.y < uClipGroundY) discard;
        float groundFade = smoothstep(uClipGroundY + 0.03, uClipGroundY + 1.03, vWorldPos.y);
        if (groundFade <= 0.002) discard;
        vec4 c = texture2D(uTex, vec2(0.5, vUv.y));
        // Subtle atmospheric bloom lift along radial center
        float halo = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        vec3 col = c.rgb * (1.0 + 0.14 * halo);
        // Tangential polarisation (~96% polarised along (-sin alpha, cos alpha))
        float thetaFromTop = (vUv.x * 2.0 - 1.0) * 3.14159265;
        float alpha = 1.57079633 - thetaFromTop;
        float tangentAngle = atan(cos(alpha), -sin(alpha));
        float cosPol = cos(tangentAngle - uPolaroidRad);
        float polFactor = mix(1.0, 0.06 + 0.94 * (cosPol * cosPol), uPolaroidOn);
        float outAlpha = c.a * uOpacity * groundFade * polFactor;
        gl_FragColor = vec4(col * groundFade, outAlpha);
      }
    `,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
}

function createSolidBandShaderMaterial(colorHex, opacity = 0.35, innerFeather = 0.16, outerFeather = 0.16, isInterior = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uInF: { value: innerFeather },
      uOutF: { value: outerFeather },
      uIsInterior: { value: isInterior ? 1.0 : 0.0 },
      uClipGroundY: { value: -1.58 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uInF;
      uniform float uOutF;
      uniform float uIsInterior;
      uniform float uClipGroundY;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        if (vWorldPos.y < uClipGroundY) discard;
        float gFade = smoothstep(uClipGroundY + 0.03, uClipGroundY + 1.03, vWorldPos.y);
        if (gFade <= 0.002) discard;
        float eIn = uInF > 0.001 ? smoothstep(0.0, uInF, vUv.y) : 1.0;
        float eOut = uOutF > 0.001 ? smoothstep(1.0, 1.0 - uOutF, vUv.y) : 1.0;
        float profile;
        if (uIsInterior > 0.5) {
          // Softly luminous misty sky glow brightening naturally just inside the primary bow
          float innerMist = 0.58 + 0.42 * smoothstep(0.15, 0.82, vUv.y);
          profile = innerMist * eOut;
        } else {
          // Smooth bell-feathered Alexander's Dark Band with zero harsh boundaries
          float bell = pow(sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265), 1.25);
          profile = bell * eIn * eOut;
        }
        float a = uOpacity * gFade * profile;
        if (a <= 0.002) discard;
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
  const segs = 80;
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
      uOpacity: { value: 0.075 },
      uClipGroundY: { value: -1.58 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uClipGroundY;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        if (vWorldPos.y < uClipGroundY) discard;
        float gFade = smoothstep(uClipGroundY + 0.03, uClipGroundY + 1.03, vWorldPos.y);
        if (gFade <= 0.002) discard;
        float lenFade = 0.28 + 0.72 * vUv.y;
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
    const py = center.y + radius * Math.cos(alpha) * vAxis.y;
    const pz = center.z + radius * Math.sin(alpha);
    pos.setXYZ(i * 2, apex.x, apex.y, apex.z);
    pos.setXYZ(i * 2 + 1, px, py, pz);
  }
  pos.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

function createArrowheadCone(color = 0xfef08a, radius = 0.12, height = 0.34) {
  const mesh = new THREE.Mesh(
    new THREE.ConeGeometry(radius, height, 10),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, toneMapped: false, fog: false })
  );
  mesh.renderOrder = 10;
  return mesh;
}

// ─── Sky / Observer Preview Canvas ───────────────────────────────────
function drawSkyPreviewPill(ctx, text, x, y, align, dotColor, borderColor, textColor) {
  ctx.save();
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  const textW = ctx.measureText(text).width;
  const padX = 5;
  const dotSpace = dotColor ? 8 : 0;
  const pillW = Math.ceil(textW + padX * 2 + dotSpace);
  const pillH = 14;
  let rx = x;
  if (align === 'right') rx = x - pillW;
  else if (align === 'center') rx = x - pillW * 0.5;

  ctx.fillStyle = 'rgba(7, 14, 28, 0.82)';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.roundRect(rx, y, pillW, pillH, 4);
  ctx.fill();
  ctx.stroke();

  if (dotColor) {
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    ctx.arc(rx + padX + 2.5, y + pillH * 0.5, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, rx + padX + dotSpace, y + pillH * 0.5 + 0.5);
  ctx.restore();
}

function drawSkyPreview(ctx, w, h, params, bounds, metrics) {
  ctx.clearRect(0, 0, w, h);

  const isWhite = params.sceneMode !== 'singleDrop' || params.sourceMode === 'white';
  const showPrimary = params.rainbowOrder === 'primary' || params.rainbowOrder === 'both';
  const showSecondary = params.rainbowOrder === 'secondary' || params.rainbowOrder === 'both';
  const nRef = params.nWater;
  const isFullCircle = params.sceneMode === 'arch3d' && Boolean(params.highAltitude);
  const isPolaroid = params.sceneMode === 'arch3d' && Boolean(params.polaroidView);
  const polaroidDeg = params.polaroidAngle ?? 0;
  const polaroidRad = degToRad(polaroidDeg);

  // Atmospheric twilight-storm sky gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if (isFullCircle) {
    bg.addColorStop(0.0, '#071124');
    bg.addColorStop(0.42, '#132d56');
    bg.addColorStop(0.75, '#1e426f');
    bg.addColorStop(1.0, '#0c1c36');
  } else {
    bg.addColorStop(0.0, '#09152c');
    bg.addColorStop(0.52, '#16335e');
    bg.addColorStop(0.84, '#2a507d');
    bg.addColorStop(1.0, '#172e28');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (isPolaroid) {
    // Subtle dark polariser lens tint so contrast pops realistically
    ctx.fillStyle = 'rgba(3, 8, 20, 0.18)';
    ctx.fillRect(0, 0, w, h);
  }

  const horizonY = h * 0.86;
  const antiX = w * 0.5;
  const maxVisibleDeg = 64;
  const sunAltOffset = params.sceneMode === 'arch3d' ? params.sunAltitude : 0;

  let degToPx;
  let antiY;
  if (isFullCircle) {
    antiY = h * 0.52;
    degToPx = Math.min(w * 0.44, antiY - 22, h - antiY - 18) / 57;
  } else {
    degToPx = Math.min(w * 0.46, horizonY - 26) / maxVisibleDeg;
    // In arch3d, lower the anti-solar point below the horizon as Sun climbs
    antiY = horizonY + sunAltOffset * degToPx;
  }

  const { phi1Red, phi1Violet, phi2Red, phi2Violet } = bounds;

  // Clip sky strictly above horizon when grounded; unclipped full sky in Airplane View
  ctx.save();
  if (!isFullCircle) {
    ctx.beginPath();
    ctx.rect(0, 0, w, horizonY + 1);
    ctx.clip();
  }

  const arcStart = isFullCircle ? 0 : Math.PI;
  const arcEnd = isFullCircle ? Math.PI * 2 : 0;

  // Brightened sky inside Primary Bow
  if (showPrimary && Number.isFinite(phi1Violet) && phi1Violet > 1) {
    const innerR = Math.max(1, phi1Violet * degToPx);
    const brightGrad = ctx.createRadialGradient(antiX, antiY, 0, antiX, antiY, innerR);
    brightGrad.addColorStop(0, 'rgba(196, 230, 255, 0.25)');
    brightGrad.addColorStop(0.82, 'rgba(147, 197, 253, 0.17)');
    brightGrad.addColorStop(1, 'rgba(147, 197, 253, 0.04)');
    ctx.fillStyle = brightGrad;
    ctx.beginPath();
    ctx.arc(antiX, antiY, innerR, arcStart, arcEnd, false);
    ctx.fill();
  }

  // Alexander's Dark Band strictly between φ₁_red and φ₂_red
  if (showPrimary && showSecondary && Number.isFinite(phi1Red) && Number.isFinite(phi2Red) && phi2Red > phi1Red) {
    const rIn = phi1Red * degToPx;
    const rOut = phi2Red * degToPx;
    ctx.strokeStyle = 'rgba(3, 8, 22, 0.64)';
    ctx.lineWidth = Math.max(2, rOut - rIn);
    ctx.beginPath();
    ctx.arc(antiX, antiY, 0.5 * (rIn + rOut), arcStart, arcEnd, false);
    ctx.stroke();
  }

  const strokeModulatedArc = (radius, r255, g255, b255, baseAlpha, lineWidth) => {
    ctx.lineWidth = lineWidth;
    if (!isPolaroid) {
      ctx.strokeStyle = `rgba(${r255}, ${g255}, ${b255}, ${baseAlpha})`;
      ctx.beginPath();
      ctx.arc(antiX, antiY, radius, arcStart, arcEnd, false);
      ctx.stroke();
      return;
    }
    // Mirror exact tangential polarisation Malus's law around the arc
    const segs = isFullCircle ? 72 : 36;
    const aBegin = isFullCircle ? 0 : Math.PI;
    const aSpan = isFullCircle ? Math.PI * 2 : Math.PI;
    const overlap = 0.015;
    for (let k = 0; k < segs; k += 1) {
      const a0 = aBegin + (k / segs) * aSpan;
      const a1 = aBegin + ((k + 1) / segs) * aSpan;
      const aMid = 0.5 * (a0 + a1);
      // Canvas +y is downward → sky azimuth α (CCW from +right, +y UP) is -aMid
      const alpha = -aMid;
      const tangentAngle = Math.atan2(Math.cos(alpha), -Math.sin(alpha));
      const polFactor = 0.06 + 0.94 * Math.pow(Math.cos(tangentAngle - polaroidRad), 2);
      ctx.strokeStyle = `rgba(${r255}, ${g255}, ${b255}, ${(baseAlpha * polFactor).toFixed(4)})`;
      ctx.beginPath();
      ctx.arc(antiX, antiY, radius, a0 - overlap, a1 + overlap, false);
      ctx.stroke();
    }
  };

  const drawSpectralArc = (order, alphaScale) => {
    if (isWhite) {
      const steps = 28;
      const samples = whiteLightSamples(steps, 400, 680);
      const bandPx = Math.max(1.2, 0.36 * degToPx);
      for (const s of samples) {
        const phi = descartesAngleDeg(nRef, s.nm, order);
        if (!Number.isFinite(phi) || phi <= 0.5 || phi > maxVisibleDeg + 6) continue;
        strokeModulatedArc(phi * degToPx, s.rgb.r255, s.rgb.g255, s.rgb.b255, 0.6 * alphaScale, bandPx);
      }
    } else {
      const monoRgb = wavelengthToRGB(params.wavelength);
      const phi = descartesAngleDeg(nRef, params.wavelength, order);
      if (Number.isFinite(phi) && phi > 0.5) {
        strokeModulatedArc(phi * degToPx, monoRgb.r255, monoRgb.g255, monoRgb.b255, 0.28 * alphaScale, 6);
        strokeModulatedArc(phi * degToPx, monoRgb.r255, monoRgb.g255, monoRgb.b255, 0.95 * alphaScale, 2.2);
      }
    }
  };

  drawSpectralArc(1, showPrimary ? 1.0 : 0.2);
  drawSpectralArc(2, showSecondary ? 0.56 : 0.14);

  // Subtle dashed reference rings
  ctx.setLineDash([2, 3]);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.2)';
  for (const ang of [phi1Red, phi2Red]) {
    if (!Number.isFinite(ang)) continue;
    ctx.beginPath();
    if (isFullCircle) {
      ctx.arc(antiX, antiY, ang * degToPx, 0, Math.PI * 2, false);
    } else {
      ctx.arc(antiX, antiY, ang * degToPx, Math.PI * 1.1, Math.PI * 1.9, false);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Non-overlapping callouts & compact legend pills
  if (params.sceneMode === 'singleDrop') {
    const markerAngle = -0.92;
    const markerColor = isWhite ? '#f8fafc' : wavelengthToRGB(params.wavelength).hexString;
    const p1Y = Number.isFinite(metrics.phi1Active) ? antiY + Math.sin(markerAngle) * metrics.phi1Active * degToPx : -99;
    const p2Y = Number.isFinite(metrics.phi2Active) ? antiY + Math.sin(markerAngle) * metrics.phi2Active * degToPx : -99;
    const closeTogether = showPrimary && showSecondary && Math.abs(p1Y - p2Y) < 13;

    const drawMarker = (phi, label, ringColor, yNudge = 0) => {
      if (!Number.isFinite(phi) || phi < 0 || phi > maxVisibleDeg + 2) return;
      const mx = antiX + Math.cos(markerAngle) * phi * degToPx;
      const my = antiY + Math.sin(markerAngle) * phi * degToPx;
      if (my < 10 || my > horizonY - 2) return;
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ringColor;
      ctx.beginPath();
      ctx.arc(mx, my, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "600 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, mx + 7, Math.max(10, Math.min(horizonY - 7, my + yNudge)));
    };
    if (showPrimary) drawMarker(metrics.phi1Active, `φ₁ ${metrics.phi1Active.toFixed(1)}°`, markerColor, closeTogether ? 5 : 0);
    if (showSecondary) drawMarker(metrics.phi2Active, `φ₂ ${metrics.phi2Active.toFixed(1)}°`, '#fbbf24', closeTogether ? -6 : 0);
  } else {
    // Compact top legend pills (left = Primary, right = Secondary) — guaranteed zero overlap!
    if (showPrimary && Number.isFinite(phi1Red)) {
      const pTxt =
        params.sceneMode === 'arch3d' && !isFullCircle
          ? `1° ${Math.max(0, phi1Red - sunAltOffset).toFixed(0)}° alt`
          : `1° ${phi1Red.toFixed(1)}°`;
      drawSkyPreviewPill(ctx, pTxt, 5, 5, 'left', '#f87171', 'rgba(248, 113, 113, 0.5)', '#fecaca');
    }
    if (showSecondary && Number.isFinite(phi2Red)) {
      const sTxt =
        params.sceneMode === 'arch3d' && !isFullCircle
          ? `2° ${Math.max(0, phi2Red - sunAltOffset).toFixed(0)}° alt`
          : `2° ${phi2Red.toFixed(1)}°`;
      drawSkyPreviewPill(ctx, sTxt, w - 5, 5, 'right', '#fbbf24', 'rgba(250, 204, 21, 0.45)', '#fef08a');
    }

    if (isFullCircle) {
      // Center anti-solar crosshair inside the complete 360° concentric circles
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(antiX, antiY, 3.2, 0, Math.PI * 2);
      ctx.moveTo(antiX - 6, antiY);
      ctx.lineTo(antiX + 6, antiY);
      ctx.moveTo(antiX, antiY - 6);
      ctx.lineTo(antiX, antiY + 6);
      ctx.stroke();

      ctx.font = "500 8px 'Inter', sans-serif";
      ctx.fillStyle = 'rgba(186, 230, 253, 0.82)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('Anti-solar', antiX, antiY + 6);
    } else {
      // Clean Alexander's Band callout positioned above the secondary bow with a delicate pointer
      if (showPrimary && showSecondary && Number.isFinite(phi1Red) && Number.isFinite(phi2Red) && phi2Red > phi1Red) {
        const bandR = 0.5 * (phi1Red + phi2Red) * degToPx;
        const bandTopY = antiY - bandR;
        if (bandTopY < horizonY - 6 && bandTopY > 36) {
          const pillY = 23;
          drawSkyPreviewPill(
            ctx,
            "Alexander's Band",
            antiX,
            pillY,
            'center',
            null,
            'rgba(148, 163, 184, 0.36)',
            '#cbd5e1'
          );
          // Subtle dotted leader down into the dark band center
          ctx.save();
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
          ctx.lineWidth = 0.85;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(antiX, pillY + 14);
          ctx.lineTo(antiX, bandTopY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#94a3b8';
          ctx.beginPath();
          ctx.arc(antiX, bandTopY, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Subtle interior sky brightness label when arch has generous clearance above horizon
      if (showPrimary && Number.isFinite(phi1Violet)) {
        const innerTopY = antiY - phi1Violet * degToPx;
        if (horizonY - innerTopY > 26) {
          ctx.font = "500 8px 'Inter', sans-serif";
          ctx.fillStyle = 'rgba(219, 234, 254, 0.72)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText('Brighter interior', antiX, horizonY - 5);
        }
      }
    }
  }

  // If primary sunk below horizon in grounded arch3d, show concise indicator
  if (params.sceneMode === 'arch3d' && !isFullCircle && Number.isFinite(phi1Red) && sunAltOffset >= phi1Red) {
    ctx.font = "600 9.5px 'Inter', sans-serif";
    ctx.fillStyle = 'rgba(252, 165, 165, 0.95)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Primary bow below horizon!', antiX, horizonY - 8);
  }

  // Compact Polaroid Axis indicator dial when Polaroid Filter is active
  if (isPolaroid) {
    const dialR = 11.5;
    const dialX = w - dialR - 7;
    const dialY = isFullCircle ? h - dialR - 17 : horizonY - dialR - 6;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 15, 30, 0.84)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(dialX, dialY, dialR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Transmission axis double arrow (canvas -y is UP → dx = cos φ, dy = -sin φ)
    const dx = Math.cos(polaroidRad) * (dialR - 3);
    const dy = -Math.sin(polaroidRad) * (dialR - 3);
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(dialX - dx, dialY - dy);
    ctx.lineTo(dialX + dx, dialY + dy);
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(dialX + dx, dialY + dy, 1.8, 0, Math.PI * 2);
    ctx.arc(dialX - dx, dialY - dy, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "600 8px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#bae6fd';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`φ=${Math.round(polaroidDeg)}°`, dialX - dialR - 4, dialY + 0.5);
    ctx.restore();
  }

  ctx.restore();

  if (isFullCircle) {
    // Full-sky bottom caption (no horizon strip!)
    ctx.font = "500 8.5px 'Inter', sans-serif";
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const caption = isPolaroid
      ? `Airplane View · 360° Circle · Polaroid φ=${Math.round(polaroidDeg)}°`
      : 'Airplane View · Complete 360° Rainbow Cone';
    ctx.fillText(caption, antiX, h - 4);
  } else {
    // Soft meadow horizon silhouette strip
    const groundGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    groundGrad.addColorStop(0, '#1f3e2e');
    groundGrad.addColorStop(1, '#10231b');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizonY + 1, w, h - horizonY);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 0.5);
    ctx.lineTo(w, horizonY + 0.5);
    ctx.stroke();

    // Anti-solar marker on horizon
    if (antiY <= horizonY + 6) {
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
      ctx.beginPath();
      ctx.arc(antiX, horizonY, 2.8, 0, Math.PI * 2);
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
    ctx.fillText(caption, antiX, horizonY + 5);
  }
}

// ─── Build Mode 1: Open-Air 3D Rainbow Arch & Cone ───────────────────
function buildArchScene(woodTex, meadowTex) {
  archGroup = new THREE.Group();
  archGroup.name = 'rainbowArch3D';

  // Sculpted sunlit rolling 3D meadow terrain + misty mountain rings (lowered far below in Airplane View)
  archTerrainGroup = new THREE.Group();
  const terrain = createSculptedMeadowTerrain(meadowTex);
  archTerrainGroup.add(terrain);
  archTerrainGroup.add(createMountainRidgeRing(54, 0.6, 5.4, 0x1a2d47, 0x354b70, 0.4));
  archTerrainGroup.add(createMountainRidgeRing(67, 1.5, 7.6, 0x203454, 0x4b5e85, 2.1));
  archGroup.add(archTerrainGroup);

  // Volumetric soft-feathered billowing sunlit clouds
  const puffTexWarm = createCloudPuffTexture(true);
  const puffTexCool = createCloudPuffTexture(false);
  archClouds = [];
  const cloudPlacements = [
    // [x, y, z, scale, sunlitSide, driftSpeed]
    [-11.5, 9.6, -13.5, 1.85, true, 0.14],
    [-2.0, 11.4, -22.0, 2.35, true, 0.11],
    [13.5, 10.2, -19.0, 2.55, false, 0.09],
    [22.5, 8.2, -11.5, 2.25, false, 0.10],
    [16.0, 1.5, -14.5, 1.65, false, 0.08],
    [17.5, 1.8, 13.5, 1.70, false, 0.08],
    [19.0, 10.6, 15.5, 2.15, false, 0.10],
    [-16.0, 6.2, -18.5, 1.75, true, 0.12],
  ];
  for (const [cx, cy, cz, sc, sunlit, drift] of cloudPlacements) {
    const cl = createVolumetricCloudCluster(sc, sunlit, puffTexWarm, puffTexCool);
    cl.position.set(cx, cy, cz);
    cl.rotation.y = (cx + cz) * 0.06;
    cl.userData.baseX = cx;
    cl.userData.baseZ = cz;
    cl.userData.drift = drift;
    archClouds.push(cl);
    archGroup.add(cl);
  }

  // Lower-altitude misty cloud bank revealed beneath the full 360° rainbow in Airplane View
  archLowerClouds = [];
  const lowerCloudPlacements = [
    [-8.5, -7.8, -14.0, 2.1, true, 0.11],
    [7.5, -9.2, -17.5, 2.45, false, 0.09],
    [15.5, -7.6, 11.5, 2.2, false, 0.08],
    [-2.5, -10.0, 13.0, 2.0, true, 0.10],
  ];
  for (const [cx, cy, cz, sc, sunlit, drift] of lowerCloudPlacements) {
    const cl = createVolumetricCloudCluster(sc, sunlit, puffTexWarm, puffTexCool);
    cl.position.set(cx, cy, cz);
    cl.rotation.y = (cx - cz) * 0.05;
    cl.userData.baseX = cx;
    cl.userData.baseZ = cz;
    cl.userData.drift = drift;
    cl.visible = false;
    archLowerClouds.push(cl);
    archGroup.add(cl);
  }

  // Warm golden afternoon sunlight + cool atmospheric sky hemisphere fill
  const sunFill = new THREE.DirectionalLight(0xffebd0, 1.3);
  sunFill.position.set(-20, 15, 10);
  archGroup.add(sunFill);
  const hemiFill = new THREE.HemisphereLight(0x9ec5f8, 0x284735, 0.9);
  archGroup.add(hemiFill);

  // Elevated wooden overlook platform (grounded) + sleek airplane wing sky platform (Airplane View) + Observer
  archGroundDeck = createWoodenPlatform(ARCH_FEET_POS.x, ARCH_FEET_POS.y, ARCH_FEET_POS.z, 2.5, 2.0, woodTex, GROUND_Y);
  archGroup.add(archGroundDeck);
  archSkyPlatform = createSkyWingPlatform(ARCH_FEET_POS);
  archGroup.add(archSkyPlatform);
  archGroup.add(createObserverFigure(ARCH_FEET_POS, 1));

  // Optional 3D Polaroid analyzer disc positioned ahead of observer's eye when Polaroid Filter is ON
  const polLens = createPolaroidLensProp();
  archPolaroidLens = polLens.group;
  archPolaroidRotor = polLens.rotor;
  archGroup.add(archPolaroidLens);

  archObsLabel = createTextSprite('Observer', {
    fontSize: 25,
    color: '#e2e8f0',
    bg: 'rgba(8, 16, 30, 0.76)',
    borderColor: 'rgba(148, 163, 184, 0.38)',
    scale: 0.0088,
  });
  archObsLabel.position.set(ARCH_FEET_POS.x, GROUND_Y - 0.12, 1.05);
  archGroup.add(archObsLabel);

  // Soft interior brightened misty sky disk (inside primary bow)
  archInteriorMat = createSolidBandShaderMaterial(0xc2e6ff, 0.16, 0.0, 0.24, true);
  archInteriorMesh = new THREE.Mesh(
    createArchRibbonGeometry(ARCH_ANGULAR_SEGS, ARCH_BAND_RADIAL_SEGS),
    archInteriorMat
  );
  archInteriorMesh.renderOrder = 1;
  archGroup.add(archInteriorMesh);

  // Alexander's Dark Band (softly feathered stormy darkening between Primary & Secondary)
  archAlexMat = createSolidBandShaderMaterial(0x04091a, 0.48, 0.20, 0.20, false);
  archAlexMesh = new THREE.Mesh(
    createArchRibbonGeometry(ARCH_ANGULAR_SEGS, ARCH_BAND_RADIAL_SEGS),
    archAlexMat
  );
  archAlexMesh.renderOrder = 2;
  archGroup.add(archAlexMesh);

  // Primary Rainbow Arch (Red outer, Violet inner + delicate pastel supernumerary fringes)
  const primaryTex = createSpectrumBandTexture(false);
  archPrimaryMat = createArchBowShaderMaterial(primaryTex, 0.96, true);
  archPrimaryMesh = new THREE.Mesh(
    createArchRibbonGeometry(ARCH_ANGULAR_SEGS, ARCH_RADIAL_SEGS),
    archPrimaryMat
  );
  archPrimaryMesh.renderOrder = 4;
  archGroup.add(archPrimaryMesh);

  // Secondary Rainbow Arch (Reversed Red inner / Violet outer, dimmer ~42%)
  const secondaryTex = createSpectrumBandTexture(true);
  archSecondaryMat = createArchBowShaderMaterial(secondaryTex, 0.44, true);
  archSecondaryMesh = new THREE.Mesh(
    createArchRibbonGeometry(ARCH_ANGULAR_SEGS, ARCH_RADIAL_SEGS),
    archSecondaryMat
  );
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

  // Radiant layered Sun corona indicator behind-left-above the observer
  const archSun = createRadiantSunAssembly(0.54, 3.2, 6.2, 4.4);
  archSunMarker = archSun.group;
  archSunCoronaInner = archSun.innerHalo;
  archSunCoronaOuter = archSun.outerHalo;
  archSunBurstSprite = archSun.burstSprite;
  const sunLbl = createTextSprite('Sunlight', {
    fontSize: 25,
    color: '#fef08a',
    bg: 'rgba(20, 16, 6, 0.74)',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    scale: 0.0086,
  });
  sunLbl.position.set(0, 1.08, 0);
  archSunMarker.add(sunLbl);
  archGroup.add(archSunMarker);

  // Cone rays & parallel sunlight rays group (toggled by showConeRays)
  archConeRayGroup = new THREE.Group();
  archSunRays = [];
  archSunArrowheads = [];
  archConeRays = [];
  archConeSecondaryRays = [];
  for (let i = 0; i < ARCH_CONE_RAY_COUNT; i += 1) {
    const sunRay = createLaserRay(0xfef08a, 0.024, 0.064);
    archSunRays.push(sunRay);
    archConeRayGroup.add(sunRay);

    const arrow = createArrowheadCone(0xfde047, 0.1, 0.3);
    archSunArrowheads.push(arrow);
    archConeRayGroup.add(arrow);

    const coneRay = createLaserRay(0xf87171, 0.03, 0.082);
    archConeRays.push(coneRay);
    archConeRayGroup.add(coneRay);
  }
  for (let i = 0; i < 3; i += 1) {
    const sConeRay = createLaserRay(0xa78bfa, 0.02, 0.054);
    archConeSecondaryRays.push(sConeRay);
    archConeRayGroup.add(sConeRay);
  }

  archAngleArc1 = createArcLine(0xfca5a5, 0.92);
  archAngleArc2 = createArcLine(0xfde047, 0.82);
  archConeRayGroup.add(archAngleArc1, archAngleArc2);
  archGroup.add(archConeRayGroup);

  // Shimmering animated diagonal rain curtain streaks catching sunlight (vertex-colored tapered shafts)
  const rainPos = new Float32Array(RAIN_STREAK_COUNT * 2 * 3);
  const rainCols = new Float32Array(RAIN_STREAK_COUNT * 2 * 3);
  archRainBase = [];
  let rSeed = 9001;
  const rRand = () => {
    rSeed = (rSeed * 48271) % 2147483647;
    return (rSeed - 1) / 2147483646;
  };
  for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
    const rx = -1.2 + rRand() * 12.2;
    const ry = GROUND_Y + 0.4 + rRand() * 12.0;
    const rz = -13.5 + rRand() * 27.0;
    const len = 0.5 + rRand() * 0.58;
    const glint = 0.55 + rRand() * 0.45;
    const warm = rRand() > 0.65;
    archRainBase.push({
      x: rx,
      y: ry,
      z: rz,
      len,
      speed: 4.0 + rRand() * 2.8,
      phase: rRand() * 14.0,
      glint,
      warm,
    });
    rainPos[i * 6] = rx;
    rainPos[i * 6 + 1] = ry;
    rainPos[i * 6 + 2] = rz;
    rainPos[i * 6 + 3] = rx - 0.11;
    rainPos[i * 6 + 4] = Math.max(GROUND_Y + 0.05, ry - len);
    rainPos[i * 6 + 5] = rz;

    // Faded upper tail → sunlit glistening lower droplet tip
    rainCols[i * 6] = 0.16 * glint;
    rainCols[i * 6 + 1] = 0.24 * glint;
    rainCols[i * 6 + 2] = 0.34 * glint;
    rainCols[i * 6 + 3] = (warm ? 0.96 : 0.72) * glint;
    rainCols[i * 6 + 4] = (warm ? 0.92 : 0.88) * glint;
    rainCols[i * 6 + 5] = (warm ? 0.78 : 1.0) * glint;
  }
  const rainGeom = new THREE.BufferGeometry();
  rainGeom.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  rainGeom.setAttribute('color', new THREE.BufferAttribute(rainCols, 3));
  archRainLines = new THREE.LineSegments(
    rainGeom,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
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

  // Crisp studio-sky lighting for glossy raindrops
  const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.5);
  sunLight.position.copy(TD_SUN_POS);
  twoDropGroup.add(sunLight);
  twoDropGroup.add(new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.95));

  // Radiant multi-layered 3D Sun corona high-left
  const tdSun = createRadiantSunAssembly(0.95, 4.8, 8.4, 6.2);
  tdSunGroup = tdSun.group;
  tdSunCorona = tdSun.innerHalo;
  tdSunOuterHalo = tdSun.outerHalo;
  tdSunBurstSprite = tdSun.burstSprite;
  tdSunGroup.position.copy(TD_SUN_POS);
  twoDropGroup.add(tdSunGroup);

  const sunLabel = createTextSprite('Sun', {
    fontSize: 28,
    color: '#fef08a',
    bg: 'rgba(20, 14, 4, 0.74)',
    borderColor: 'rgba(250, 204, 21, 0.45)',
    scale: 0.0095,
  });
  sunLabel.position.set(TD_SUN_POS.x, TD_SUN_POS.y - 1.5, 0);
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

  // Crystal-clear Fresnel-rimmed glossy suspended raindrops with tiny specular glint highlights
  const makeDrop = (yPos) => {
    const g = new THREE.Group();
    g.position.set(TD_DROP_X, yPos, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xdaf4ff,
      roughness: 0.02,
      metalness: 0.0,
      transmission: 0.92,
      ior: 1.333,
      thickness: 0.95,
      transparent: true,
      opacity: 0.44,
      attenuationColor: new THREE.Color(0x7dd3fc),
      attenuationDistance: 4.8,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.55,
      depthWrite: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(TD_DROP_R, 36, 26), mat);
    sphere.renderOrder = 3;

    // 3D Fresnel water-meniscus glow rim (visible from all orbit angles)
    const fresnelShell = new THREE.Mesh(
      new THREE.SphereGeometry(TD_DROP_R * 1.015, 36, 26),
      createDropletFresnelMaterial(0xcffafe, 0.95)
    );
    fresnelShell.renderOrder = 4;

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(TD_DROP_R, 0.018, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.62, fog: false })
    );

    // Primary sun specular glint + subtle warm internal counter-glint
    const primaryGlint = createGlintSprite(0.46);
    primaryGlint.position.set(-0.27, 0.3, TD_DROP_R * 0.88);
    const secondaryGlint = createGlintSprite(0.24, 'rgba(254,243,199,0.72)', 'rgba(186,230,253,0.22)');
    secondaryGlint.position.set(0.32, -0.26, TD_DROP_R * 0.72);

    g.add(sphere, fresnelShell, rim, primaryGlint, secondaryGlint);
    return { g, mat };
  };

  const topDrop = makeDrop(TD_DROP_TOP_Y);
  const botDrop = makeDrop(TD_DROP_BOT_Y);
  tdDropTopGroup = topDrop.g;
  tdDropBotGroup = botDrop.g;
  tdDropTopMat = topDrop.mat;
  tdDropBotMat = botDrop.mat;
  twoDropGroup.add(tdDropTopGroup, tdDropBotGroup);

  // Incoming golden sunlight rays with soft additive glow trails
  tdSunRayTop = createSpectralGlowRay(0xfde047, 0.034, 0.09, 0.19);
  tdSunRayBot = createSpectralGlowRay(0xfde047, 0.034, 0.09, 0.19);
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

  // Emerging dispersed spectral rays with soft additive bloom trails
  tdTopEyeRay = createSpectralGlowRay(0xf87171, 0.042, 0.11, 0.24);
  tdTopMissRay = createSpectralGlowRay(0xa78bfa, 0.028, 0.072, 0.16);
  tdBotEyeRay = createSpectralGlowRay(0xa78bfa, 0.042, 0.11, 0.24);
  tdBotMissRay = createSpectralGlowRay(0xf87171, 0.028, 0.072, 0.16);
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
    opacity: 0.96,
    toneMapped: false,
    fog: false,
  });
  tdBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.68, TD_BAR_HEIGHT, 0.18), tdBarMat);
  tdBarMesh.position.set(TD_BAR_X, TD_BAR_CENTER_Y, 0);
  const barFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, TD_BAR_HEIGHT + 0.18, 0.12),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.78, fog: false })
  );
  barFrame.position.set(TD_BAR_X, TD_BAR_CENTER_Y, -0.06);
  const barGlowTex = createRadialGlowTexture(
    'rgba(186, 230, 253, 0.24)',
    'rgba(147, 197, 253, 0.08)',
    'rgba(0, 0, 0, 0.0)'
  );
  const barGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: barGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  barGlow.position.set(TD_BAR_X, TD_BAR_CENTER_Y, -0.15);
  barGlow.scale.set(2.4, TD_BAR_HEIGHT + 1.8, 1);
  twoDropGroup.add(barGlow, barFrame, tdBarMesh);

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
    color: 0xd8f3ff,
    roughness: 0.02,
    metalness: 0.0,
    transmission: 0.9,
    ior: 1.333,
    thickness: 1.9,
    transparent: true,
    opacity: 0.34,
    attenuationColor: new THREE.Color(0x38bdf8),
    attenuationDistance: 8.5,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.5,
    depthWrite: false,
  });
  const sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(DROP_R, 44, 32), dropletMat);
  sphereMesh.renderOrder = 3;
  dropletGroup.add(sphereMesh);

  // Crystal-clear Fresnel water-rim shell + tiny dual specular glints
  dropletFresnelMat = createDropletFresnelMaterial(0xbae6fd, 0.85);
  const fresnelSphere = new THREE.Mesh(new THREE.SphereGeometry(DROP_R * 1.008, 44, 32), dropletFresnelMat);
  fresnelSphere.renderOrder = 4;
  dropletGroup.add(fresnelSphere);

  const dropGlintA = createGlintSprite(1.15);
  dropGlintA.position.set(-DROP_R * 0.42, DROP_R * 0.48, DROP_R * 0.82);
  const dropGlintB = createGlintSprite(0.55, 'rgba(254,249,195,0.70)', 'rgba(186,230,253,0.18)');
  dropGlintB.position.set(DROP_R * 0.46, -DROP_R * 0.38, DROP_R * 0.72);
  dropletGroup.add(dropGlintA, dropGlintB);

  rimMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.72,
    toneMapped: false,
    fog: false,
  });
  dropletGroup.add(new THREE.Mesh(new THREE.TorusGeometry(DROP_R, 0.022, 12, 96), rimMat));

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

  // Primary ray pool (1 internal reflection) with soft additive spectral glow trails
  primaryGroup = new THREE.Group();
  pIncidentRay = createSpectralGlowRay(0xf8fafc, 0.036, 0.095, 0.21);
  primaryGroup.add(pIncidentRay);
  pSeg1Rays = [];
  pSeg2Rays = [];
  pExitRays = [];
  for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
    const col = spectralSamples[i].rgb.hex;
    const r1 = createLaserRay(col, 0.02, 0.056);
    const r2 = createLaserRay(col, 0.02, 0.056);
    const rOut = createSpectralGlowRay(col, 0.026, 0.074, 0.165);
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

  // Secondary ray pool (2 internal reflections) with soft additive spectral glow trails
  secondaryGroup = new THREE.Group();
  sIncidentRay = createSpectralGlowRay(0xf8fafc, 0.032, 0.085, 0.18);
  secondaryGroup.add(sIncidentRay);
  sSeg1Rays = [];
  sSeg2Rays = [];
  sSeg3Rays = [];
  sExitRays = [];
  for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
    const col = spectralSamples[i].rgb.hex;
    const r1 = createLaserRay(col, 0.017, 0.048);
    const r2 = createLaserRay(col, 0.017, 0.048);
    const r3 = createLaserRay(col, 0.017, 0.048);
    const rOut = createSpectralGlowRay(col, 0.022, 0.064, 0.14);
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
  const { rainbowOrder, sunAltitude, showConeRays, highAltitude, polaroidView, polaroidAngle } = params;
  const { phi1Red, phi1Violet, phi2Red, phi2Violet } = bounds;
  const showPrimary = rainbowOrder === 'primary' || rainbowOrder === 'both';
  const showSecondary = rainbowOrder === 'secondary' || rainbowOrder === 'both';
  const isHigh = Boolean(highAltitude);
  const isPol = Boolean(polaroidView);
  const clipGroundY = isHigh ? -30.0 : -1.58;
  const activeFloorY = isHigh ? -30.0 : GROUND_Y;
  const polaroidRad = degToRad(polaroidAngle ?? 0);

  // Update ShaderMaterial ground-clip & Polaroid polarisation uniforms
  archPrimaryMat.uniforms.uClipGroundY.value = clipGroundY;
  archPrimaryMat.uniforms.uPolaroidOn.value = isPol ? 1.0 : 0.0;
  archPrimaryMat.uniforms.uPolaroidRad.value = polaroidRad;
  archSecondaryMat.uniforms.uClipGroundY.value = clipGroundY;
  archSecondaryMat.uniforms.uPolaroidOn.value = isPol ? 1.0 : 0.0;
  archSecondaryMat.uniforms.uPolaroidRad.value = polaroidRad;
  archInteriorMat.uniforms.uClipGroundY.value = clipGroundY;
  archAlexMat.uniforms.uClipGroundY.value = clipGroundY;
  archConeMat.uniforms.uClipGroundY.value = clipGroundY;

  // Lower meadow terrain & distant mountains to y = -14 in Airplane View, swapping wooden deck → airplane wing
  if (archTerrainGroup) {
    archTerrainGroup.position.y = isHigh ? -14.0 - GROUND_Y : 0;
  }
  if (archGroundDeck) archGroundDeck.visible = !isHigh;
  if (archSkyPlatform) archSkyPlatform.visible = isHigh;
  if (archObsLabel) {
    archObsLabel.position.y = isHigh ? ARCH_FEET_POS.y - 0.62 : GROUND_Y - 0.12;
  }
  for (let i = 0; i < archLowerClouds.length; i += 1) {
    archLowerClouds[i].visible = isHigh;
  }

  const alt = degToRad(sunAltitude);
  const sunDir = new THREE.Vector3(Math.cos(alt), -Math.sin(alt), 0).normalize();
  const vAxis = new THREE.Vector3(-sunDir.y, sunDir.x, 0).normalize();
  const center = ARCH_EYE_POS.clone().addScaledVector(sunDir, ARCH_DIST);

  // Position & orient the 3D Polaroid analyzer lens directly in front of observer's eye when enabled
  if (archPolaroidLens && archPolaroidRotor) {
    archPolaroidLens.visible = isPol;
    if (isPol) {
      archPolaroidLens.position.copy(ARCH_EYE_POS).addScaledVector(sunDir, 0.85);
      const rightAxis = new THREE.Vector3(0, 0, 1);
      const normalAxis = sunDir.clone().negate();
      const basis = new THREE.Matrix4().makeBasis(rightAxis, vAxis, normalAxis);
      archPolaroidLens.quaternion.setFromRotationMatrix(basis);
      archPolaroidRotor.rotation.z = polaroidRad;
    }
  }

  // Convert exact Descartes angles into exact arch radii at ARCH_DIST
  const tanD = (deg) => ARCH_DIST * Math.tan(degToRad(Math.max(1, Math.min(78, deg))));
  const r1In = tanD(Number.isFinite(phi1Violet) ? phi1Violet - 0.35 : 40.2);
  const r1Out = tanD(Number.isFinite(phi1Red) ? phi1Red + 0.35 : 42.6);
  const r2In = tanD(Number.isFinite(phi2Red) ? phi2Red - 0.35 : 50.2);
  const r2Out = tanD(Number.isFinite(phi2Violet) ? phi2Violet + 0.35 : 53.7);
  const r1Mid = 0.5 * (r1In + r1Out);
  const r2Mid = 0.5 * (r2In + r2Out);

  // Update luminous interior sky disk inside Primary Bow (strictly clipped at ground in shader)
  archInteriorMesh.visible = showPrimary;
  if (showPrimary) {
    updateArchRibbonGeometry(archInteriorMesh, center, vAxis, 0.05, Math.max(0.5, r1In + 0.28));
  }

  // Update Alexander's Dark Band strictly between Primary & Secondary
  archAlexMesh.visible = showPrimary && showSecondary && r2In > r1Out;
  if (archAlexMesh.visible) {
    updateArchRibbonGeometry(archAlexMesh, center, vAxis, r1Out - 0.12, r2In + 0.14);
  }

  // Update Primary Rainbow Bow (expanded subtly inward for delicate supernumerary fringes + outer halo)
  archPrimaryMesh.visible = showPrimary;
  if (showPrimary) {
    updateArchRibbonGeometry(archPrimaryMesh, center, vAxis, Math.max(0.35, r1In - 0.48), r1Out + 0.28);
  }

  // Update Secondary Rainbow Bow (dimmer reversed spectrum, wider feathered halo)
  archSecondaryMesh.visible = showSecondary;
  if (showSecondary) {
    updateArchRibbonGeometry(archSecondaryMesh, center, vAxis, r2In - 0.24, r2Out + 0.28);
  }

  // Update anti-solar axis & target marker
  archAntiSolarLine.setEndpoints(ARCH_EYE_POS, center);
  archAntiSolarDot.position.copy(center);
  archAntiSolarDot.visible = center.y >= activeFloorY + 0.05;

  const antiLblPos = center.clone().add(new THREE.Vector3(0, center.y >= activeFloorY ? 0.52 : 0.9, 0));
  archAntiSolarLabel = replaceLabel(archGroup, archAntiSolarLabel, 'Anti-solar Point', antiLblPos, {
    fontSize: 22,
    color: '#bae6fd',
    bg: 'rgba(8, 18, 34, 0.74)',
    borderColor: 'rgba(125, 211, 252, 0.42)',
    scale: 0.008,
  });
  archAntiSolarLabel.visible = center.y >= activeFloorY - 0.8;

  // Position radiant Sun indicator visibly high-left-behind the observer (above Sky View card, below HUD)
  const sunPos = ARCH_EYE_POS.clone().addScaledVector(sunDir, -4.8);
  sunPos.y = Math.max(3.6, Math.min(8.2, sunPos.y + 3.8));
  archSunMarker.position.copy(sunPos);

  // Floating bow labels near top apex (only when apex is cleanly above active floor)
  const pApex = center.clone().addScaledVector(vAxis, r1Mid);
  if (archBowPrimaryLabel) archBowPrimaryLabel.visible = false;
  if (showPrimary && pApex.y > activeFloorY + 0.9) {
    archBowPrimaryLabel = replaceLabel(
      archGroup,
      archBowPrimaryLabel,
      `Primary Bow  φ₁ ≈ ${(phi1Red || 42.2).toFixed(1)}°`,
      pApex.clone().add(new THREE.Vector3(0, 0.72, 0)),
      {
        fontSize: 23,
        color: '#fecaca',
        bg: 'rgba(18, 12, 24, 0.76)',
        borderColor: 'rgba(248, 113, 113, 0.48)',
        scale: 0.008,
      }
    );
    archBowPrimaryLabel.visible = true;
  }

  const sApex = center.clone().addScaledVector(vAxis, r2Mid);
  if (archBowSecondaryLabel) archBowSecondaryLabel.visible = false;
  if (showSecondary && sApex.y > activeFloorY + 0.9) {
    archBowSecondaryLabel = replaceLabel(
      archGroup,
      archBowSecondaryLabel,
      `Secondary Bow  φ₂ ≈ ${(phi2Red || 50.6).toFixed(1)}°`,
      sApex.clone().add(new THREE.Vector3(0, 0.72, 0)),
      {
        fontSize: 22,
        color: '#fef08a',
        bg: 'rgba(20, 18, 10, 0.74)',
        borderColor: 'rgba(250, 204, 21, 0.42)',
        scale: 0.0078,
      }
    );
    archBowSecondaryLabel.visible = true;
  }

  // Place Alexander's Dark Band label along the right flank of the dark band (zero collision with apex labels)
  if (archAlexLabel) archAlexLabel.visible = false;
  const bandR = 0.5 * (r1Out + r2In);
  const alexAlpha = 0.56;
  const bandFlank = new THREE.Vector3(
    center.x + bandR * Math.cos(alexAlpha) * vAxis.x,
    center.y + bandR * Math.cos(alexAlpha) * vAxis.y,
    center.z + bandR * Math.sin(alexAlpha)
  );
  if (showPrimary && showSecondary && bandFlank.y > activeFloorY + 1.0) {
    archAlexLabel = replaceLabel(archGroup, archAlexLabel, "Alexander's Dark Band", bandFlank, {
      fontSize: 21,
      color: '#cbd5e1',
      bg: 'rgba(4, 9, 22, 0.78)',
      borderColor: 'rgba(148, 163, 184, 0.38)',
      scale: 0.0074,
    });
    archAlexLabel.visible = true;
  }

  // Cone rays & parallel sunlight rays
  archConeRayGroup.visible = Boolean(showConeRays);
  archConeMesh.visible = Boolean(showConeRays && showPrimary);

  if (showConeRays) {
    const activeR = showPrimary ? r1Out - 0.1 : r2Mid;
    const activeRayColor = showPrimary ? 0xf87171 : 0xa78bfa;

    if (showPrimary) {
      updateConeShell(archConeMesh, ARCH_EYE_POS, center, vAxis, activeR);
    }

    const upQuat = new THREE.Vector3(0, 1, 0);
    const arrowQuat = new THREE.Quaternion().setFromUnitVectors(upQuat, sunDir);
    const rayAngles = isHigh
      ? [-2.15, -1.15, -0.35, 0.45, 1.45, 2.55]
      : [-0.95, -0.58, -0.2, 0.0, 0.42, 0.85];

    for (let i = 0; i < ARCH_CONE_RAY_COUNT; i += 1) {
      const a = rayAngles[i];
      const hitPt = new THREE.Vector3(
        center.x + activeR * Math.cos(a) * vAxis.x,
        center.y + activeR * Math.cos(a) * vAxis.y,
        center.z + activeR * Math.sin(a)
      );
      const above = hitPt.y >= activeFloorY + 0.2;
      archSunRays[i].visible = above;
      archSunArrowheads[i].visible = above;
      archConeRays[i].visible = above;
      if (!above) continue;

      const sunStart = hitPt.clone().addScaledVector(sunDir, -9.2);
      archSunRays[i].setEndpoints(sunStart, hitPt, 0.58, 0xfef08a);
      const arrowPos = hitPt.clone().addScaledVector(sunDir, -2.9);
      archSunArrowheads[i].position.copy(arrowPos);
      archSunArrowheads[i].quaternion.copy(arrowQuat);

      archConeRays[i].setEndpoints(hitPt, ARCH_EYE_POS, 0.86, activeRayColor);
    }

    const sAngles = isHigh ? [-2.05, 0.0, 2.05] : [-0.55, 0.0, 0.55];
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
      if (hitPt.y < activeFloorY + 0.25) {
        archConeSecondaryRays[i].visible = false;
        continue;
      }
      archConeSecondaryRays[i].setEndpoints(hitPt, ARCH_EYE_POS, 0.5, 0xfbbf24);
    }

    // Viewing angle arcs at observer's eye in the XY plane (well-spaced labels)
    const baseAngle = Math.atan2(sunDir.y, sunDir.x);
    if (showPrimary && Number.isFinite(phi1Red)) {
      const topAngle1 = baseAngle + degToRad(phi1Red);
      setArcGeometry(archAngleArc1, ARCH_EYE_POS, 2.45, baseAngle, topAngle1, 0.05);
      archAngleArc1.visible = true;
      const lblAng1 = baseAngle + degToRad(phi1Red) * 0.36;
      archAngleLabel1 = replaceLabel(
        archConeRayGroup,
        archAngleLabel1,
        `φ₁ ≈ ${phi1Red.toFixed(1)}°`,
        new THREE.Vector3(
          ARCH_EYE_POS.x + Math.cos(lblAng1) * 3.18,
          ARCH_EYE_POS.y + Math.sin(lblAng1) * 3.18,
          0.08
        ),
        {
          fontSize: 23,
          color: '#fecaca',
          bg: 'rgba(18, 12, 22, 0.82)',
          borderColor: 'rgba(248, 113, 113, 0.5)',
          scale: 0.0078,
        }
      );
      archAngleLabel1.visible = true;
    } else {
      archAngleArc1.visible = false;
      if (archAngleLabel1) archAngleLabel1.visible = false;
    }

    if (showSecondary && Number.isFinite(phi2Red)) {
      const topAngle2 = baseAngle + degToRad(phi2Red);
      setArcGeometry(archAngleArc2, ARCH_EYE_POS, 3.75, baseAngle, topAngle2, 0.05);
      archAngleArc2.visible = true;
      const lblAng2 = baseAngle + degToRad(phi2Red) * 0.72;
      archAngleLabel2 = replaceLabel(
        archConeRayGroup,
        archAngleLabel2,
        `φ₂ ≈ ${phi2Red.toFixed(1)}°`,
        new THREE.Vector3(
          ARCH_EYE_POS.x + Math.cos(lblAng2) * 4.55,
          ARCH_EYE_POS.y + Math.sin(lblAng2) * 4.55,
          0.08
        ),
        {
          fontSize: 22,
          color: '#fef08a',
          bg: 'rgba(20, 16, 6, 0.82)',
          borderColor: 'rgba(250, 204, 21, 0.45)',
          scale: 0.0076,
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

  const sunDir = new THREE.Vector3(0.92, -0.39, 0).normalize();
  const topHitIn = topDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.85, TD_DROP_R * 0.4, 0));
  const botHitIn = botDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.85, TD_DROP_R * 0.4, 0));
  tdSunRayTop.setEndpoints(topHitIn.clone().addScaledVector(sunDir, -9.8), topHitIn, 0.94, 0xfde047);
  tdSunRayBot.setEndpoints(botHitIn.clone().addScaledVector(sunDir, -9.8), botHitIn, 0.94, 0xfde047);

  const topExit = topDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.82, -TD_DROP_R * 0.48, 0));
  const botExit = botDrop.clone().add(new THREE.Vector3(-TD_DROP_R * 0.82, -TD_DROP_R * 0.48, 0));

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

  tdTopEyeRay.setEndpoints(topExit, TD_EYE_POS, 0.98, topHitColor);
  tdBotEyeRay.setEndpoints(botExit, TD_EYE_POS, 0.98, botHitColor);

  const topMissEnd = new THREE.Vector3(TD_EYE_POS.x - 1.2, TD_EYE_POS.y + 1.55, 0);
  const botMissEnd = new THREE.Vector3(TD_EYE_POS.x - 1.2, TD_EYE_POS.y - 1.45, 0);
  tdTopMissRay.setEndpoints(topExit, topMissEnd, 0.78, topMissColor);
  tdBotMissRay.setEndpoints(botExit, botMissEnd, 0.78, botMissColor);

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

  const barLeftX = TD_BAR_X - 0.36;
  const topSlope = (topDrop.y - TD_EYE_POS.y) / (topDrop.x - TD_EYE_POS.x);
  const botSlope = (botDrop.y - TD_EYE_POS.y) / (botDrop.x - TD_EYE_POS.x);
  const barTopPt = new THREE.Vector3(barLeftX, TD_EYE_POS.y + topSlope * (barLeftX - TD_EYE_POS.x), 0);
  const barBotPt = new THREE.Vector3(barLeftX, TD_EYE_POS.y + botSlope * (barLeftX - TD_EYE_POS.x), 0);
  tdExtTop.setEndpoints(topDrop, barTopPt, topHitColor, 0.85);
  tdExtBot.setEndpoints(botDrop, barBotPt, botHitColor, 0.85);

  tdBarMat.map = isSecondary ? tdBarTexSecondary : tdBarTexPrimary;
  tdBarMat.needsUpdate = true;

  const angTop = Math.atan2(topExit.y - TD_EYE_POS.y, topExit.x - TD_EYE_POS.x);
  const angBot = Math.atan2(botExit.y - TD_EYE_POS.y, botExit.x - TD_EYE_POS.x);
  setArcGeometry(tdArcTop, TD_EYE_POS, 2.25, 0, angTop, 0.04);
  setArcGeometry(tdArcBot, TD_EYE_POS, 3.25, 0, angBot, 0.04);
  tdArcTop.material.color.setHex(topHitColor);
  tdArcBot.material.color.setHex(botHitColor);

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
      pExitRays[i].setEndpoints(p2, outEnd, (isWhite ? 0.88 : 1.0) * activeOpacity, col);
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
      sExitRays[i].setEndpoints(p3, outEnd, (isWhite ? 0.78 : 0.92) * activeOpacity, col);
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
  sceneBackground: 0x16243d,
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
    pos3D: [-8.4, 5.4, 24.4],
    target3D: [-0.8, 3.6, 0],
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
    highAltitude: false,
    polaroidView: false,
    polaroidAngle: 0,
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
      key: 'highAltitude',
      type: 'toggle',
      label: 'Airplane View (Full 360° Circle)',
      hint: 'Lift observer high into the sky to reveal the complete circular 42° rainbow cone!',
      enabledWhen: (p) => p.sceneMode === 'arch3d',
    },
    {
      key: 'polaroidView',
      type: 'toggle',
      label: 'View Through Polaroid Filter',
      enabledWhen: (p) => p.sceneMode === 'arch3d',
    },
    {
      key: 'polaroidAngle',
      type: 'range',
      label: 'Polaroid Axis φ',
      min: 0,
      max: 180,
      step: 5,
      unit: '°',
      decimals: 0,
      hint: 'Rainbow light is ~96% tangentially polarised — rotating Polaroid dims segments perpendicular to its axis!',
      enabledWhen: (p) => p.sceneMode === 'arch3d' && Boolean(p.polaroidView),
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
    skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(92, 56, 36), skyDomeMat);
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
      const isHigh = Boolean(params.highAltitude);
      const isPol = Boolean(params.polaroidView);
      const polAngle = params.polaroidAngle ?? 0;
      const belowHorizon = !isHigh && Number.isFinite(archMetrics.apex1Alt) && archMetrics.apex1Alt <= 0;
      badge = belowHorizon
        ? { text: 'Sun Too High (> 42°)', tone: 'warn' }
        : isHigh && isPol
          ? { text: '360° Circle · Polaroid', tone: 'good' }
          : isHigh
            ? { text: 'Full 360° Rainbow Cone', tone: 'good' }
            : isPol
              ? { text: 'Polaroid Filter Active', tone: 'info' }
              : { text: '3D Viewing Cone', tone: 'good' };
      metrics = [
        { label: 'Sun Altitude', value: `${sunAltitude}°` },
        {
          label: isHigh ? 'Bow Geometry' : 'Primary Apex',
          value: isHigh
            ? 'Full 360°'
            : Number.isFinite(archMetrics.apex1Alt)
              ? `${Math.max(0, archMetrics.apex1Alt).toFixed(1)}°`
              : '—',
          tone: belowHorizon ? 'warn' : isHigh ? 'good' : 'accent',
        },
        { label: 'φ₁ (Red)', value: Number.isFinite(phi1Red) ? `${phi1Red.toFixed(1)}°` : '—' },
        { label: 'φ₂ (Red)', value: Number.isFinite(phi2Red) ? `${phi2Red.toFixed(1)}°` : '—' },
        isPol
          ? { label: 'Polaroid φ', value: `${polAngle}°`, tone: 'accent' }
          : { label: 'n(589 nm)', value: nWater.toFixed(3) },
      ];
      note = belowHorizon
        ? 'Above ~42° solar altitude the primary rainbow lies completely below the horizon! Only the faint top of the secondary bow (51°) can remain.'
        : isPol
          ? `Internal reflection near Brewster's angle makes rainbow light ~96% tangentially polarised! At Polaroid Axis φ = ${polAngle}°, segments perpendicular to the filter axis dim via Malus's law.`
          : isHigh
            ? 'Rainbows are complete 360° cones centered on the anti-solar point! From an airplane high above the ground, the horizon no longer cuts off the lower half — revealing full concentric Primary (42°) and Secondary (51°) circles.'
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
    const isArchHigh = sceneMode === 'arch3d' && Boolean(params.highAltitude);
    const isArchPol = sceneMode === 'arch3d' && Boolean(params.polaroidView);
    const skyBadge = isCaustic
      ? 'Caustic!'
      : isArchHigh && isArchPol
        ? `360° · φ ${params.polaroidAngle ?? 0}°`
        : isArchHigh
          ? 'Full 360°'
          : isArchPol
            ? `Polaroid ${params.polaroidAngle ?? 0}°`
            : sceneMode === 'arch3d'
              ? `Alt ${sunAltitude}°`
              : '40°–53°';
    const skyCaption = isArchPol
      ? `Tangential polarisation modulated by Polaroid filter (φ = ${params.polaroidAngle ?? 0}°).`
      : isArchHigh
        ? 'Complete concentric 360° Primary (42°) & Secondary (51°) circles around the anti-solar point.'
        : "Primary bow (42°, Red outside) · Alexander's Dark Band · Secondary bow (51°, Red inside).";
    uiBridge?.setImagePreview({
      title: 'Sky View (Looking Away from Sun)',
      badge: skyBadge,
      badgeTone: isCaustic || isArchHigh ? 'real' : '',
      caption: skyCaption,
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
      const isHigh = Boolean(latestParams.highAltitude);
      // Shimmering diagonal rain curtain falling gently across the rain shaft & clipped strictly at active floor
      if (archRainLines && archRainBase) {
        const pos = archRainLines.geometry.attributes.position;
        const floorY = isHigh ? -12.0 : GROUND_Y;
        const heightSpan = isHigh ? 23.0 : 12.6;
        for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
          const r = archRainBase[i];
          const fall = (elapsed * r.speed + r.phase) % heightSpan;
          const yTop = floorY + heightSpan - fall;
          const yBot = Math.max(floorY + 0.04, yTop - r.len);
          const xTop = r.x - fall * 0.14;
          const xBot = xTop - (yTop - yBot) * 0.14;
          pos.setXYZ(i * 2, xTop, yTop, r.z);
          pos.setXYZ(i * 2 + 1, xBot, yBot, r.z);
        }
        pos.needsUpdate = true;
        archRainLines.material.opacity = 0.25 + 0.05 * Math.sin(elapsed * 2.1);
      }

      // Gentle breathing on radiant Sun corona & slow starburst shimmer
      if (archSunCoronaInner && archSunCoronaOuter && archSunBurstSprite) {
        const breath = 1 + 0.045 * Math.sin(elapsed * 2.0);
        archSunCoronaInner.scale.set(3.2 * breath, 3.2 * breath, 1);
        archSunCoronaOuter.scale.set(6.2 * (1 + 0.03 * Math.cos(elapsed * 1.4)), 6.2 * (1 + 0.03 * Math.cos(elapsed * 1.4)), 1);
        archSunBurstSprite.material.rotation = elapsed * 0.06;
        archSunBurstSprite.material.opacity = 0.64 + 0.1 * Math.sin(elapsed * 2.3);
      }

      // Tranquil cloud drift (plus lower cloud bank & subtle aviation nav-light pulse in Airplane View)
      for (let i = 0; i < archClouds.length; i += 1) {
        const cl = archClouds[i];
        cl.position.x = cl.userData.baseX + Math.sin(elapsed * cl.userData.drift + i * 1.3) * 0.45;
      }
      if (isHigh) {
        for (let i = 0; i < archLowerClouds.length; i += 1) {
          const lc = archLowerClouds[i];
          lc.position.x = lc.userData.baseX + Math.sin(elapsed * lc.userData.drift + i * 1.7) * 0.55;
        }
        const navPulse = 0.78 + 0.22 * Math.sin(elapsed * 4.2);
        if (archWingNavPort) archWingNavPort.material.opacity = navPulse;
        if (archWingNavStbd) archWingNavStbd.material.opacity = navPulse;
      }

      // Subtle warm pulse on anti-solar marker
      if (archAntiSolarDot) {
        archAntiSolarDot.scale.setScalar(1 + 0.12 * Math.sin(elapsed * 2.6));
      }
    } else if (latestParams.sceneMode === 'twoDrop') {
      // Radiant layered solar corona breathing & slow diffraction shimmer
      if (tdSunCorona) {
        const sc = 4.8 + 0.22 * Math.sin(elapsed * 2.1);
        tdSunCorona.scale.set(sc, sc, 1);
      }
      if (tdSunOuterHalo) {
        const scOut = 8.4 + 0.3 * Math.cos(elapsed * 1.5);
        tdSunOuterHalo.scale.set(scOut, scOut, 1);
      }
      if (tdSunBurstSprite) {
        tdSunBurstSprite.material.rotation = elapsed * 0.08;
        tdSunBurstSprite.material.opacity = 0.66 + 0.1 * Math.sin(elapsed * 2.4);
      }
    } else {
      // Single-droplet Descartes caustic glow pulse + Fresnel shimmer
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
        rimMat.opacity = causticPrimaryActive || causticSecondaryActive ? 0.88 : 0.68;
      }
      if (dropletFresnelMat) {
        dropletFresnelMat.uniforms.uIntensity.value =
          causticPrimaryActive || causticSecondaryActive
            ? 0.96 + 0.08 * Math.sin(elapsed * 4.2)
            : 0.82;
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
    archSunCoronaInner = null;
    archSunCoronaOuter = null;
    archSunBurstSprite = null;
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
    archClouds = [];
    archTerrainGroup = null;
    archGroundDeck = null;
    archSkyPlatform = null;
    archObsLabel = null;
    archLowerClouds = [];
    archPolaroidLens = null;
    archPolaroidRotor = null;
    archWingNavPort = null;
    archWingNavStbd = null;

    tdSunGroup = null;
    tdSunCorona = null;
    tdSunOuterHalo = null;
    tdSunBurstSprite = null;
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
    dropletFresnelMat = null;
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
