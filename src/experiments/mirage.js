import * as THREE from 'three';
import { BENCH_CONSTANTS } from '../assetLoader.js';
import {
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Scene Geometry Constants (XY Side Plane, z = 0) ─────────────────
const SCENE_X_MIN = -7.5;
const SCENE_X_MAX = 7.5;
const SCENE_WIDTH = SCENE_X_MAX - SCENE_X_MIN; // 15.0
const ATMO_HEIGHT = 4.8;
const GROUND_Y = 0.0;
const RAY_Z = 0.06;
const BACKDROP_Z = -1.25;

const OBJ_X = -6.6;
const EYE_X = 6.6;
const N_BASE = 1.0003;
const MAX_DELTA_N_SCALE = 55; // (n - n_min) * 1000 graph X-axis ceiling

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M1.8 12.6 Q5.2 11.4 9 12.6 T16.2 12.6" stroke-opacity="0.7" />
  <path d="M2.2 14.8 Q5.8 13.8 9.2 14.8 T15.8 14.8" stroke-opacity="0.45" />
  <path d="M2.5 7.4 Q9 13.2 15.5 6.8" />
  <path d="M2.8 10.6 L15.5 6.8" stroke-dasharray="1.8 1.6" stroke-opacity="0.65" />
  <circle cx="9" cy="9.9" r="1.2" fill="currentColor" stroke="none" />
</svg>`;

const COLORS = Object.freeze({
  inferiorRay: 0xfbbf24,
  superiorRay: 0x38bdf8,
  groundHitRay: 0xfb7185,
  directRef: 0x94a3b8,
  virtualExt: 0xfde68a,
  virtualExtSup: 0x7dd3fc,
  turnDot: 0xf97316,
  turnDotSup: 0x22d3ee,
  good: 0x34d399,
});

// ─── Module State ────────────────────────────────────────────────────
let state = null;

// ─── Optical Physics Model ───────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Educational exaggerated refractive index profile n(y) with exact C∞ derivative dn/dy.
 * Real air Δn ≈ 10⁻⁴ over ~100 m – 1 km; scaled smoothly so curved rays bend clearly in one screen.
 */
function buildIndexProfile(mirageType, tempDelta) {
  const deltaNMax = 0.004 + (tempDelta / 80) * 0.048;
  const isInferior = mirageType === 'inferior';
  const scaleH = isInferior ? 1.35 : 1.8;
  const nRef = N_BASE + deltaNMax;

  const nOfY = (y) => {
    const yc = Math.max(0, y);
    if (isInferior) {
      // Hot road below -> less dense warm air -> n increases with height y
      return nRef - deltaNMax * Math.exp(-yc / scaleH);
    }
    // Cold sea below -> denser cold air -> n decreases with height y
    return nRef - deltaNMax * (1 - Math.exp(-yc / scaleH));
  };

  const dnDy = (y) => {
    const yc = Math.max(0, y);
    const slope = (deltaNMax / scaleH) * Math.exp(-yc / scaleH);
    return isInferior ? slope : -slope;
  };

  const nMin = isInferior ? nOfY(0) : nOfY(ATMO_HEIGHT);
  const nMax = isInferior ? nOfY(ATMO_HEIGHT) : nOfY(0);

  return { deltaNMax, scaleH, nOfY, dnDy, nMin, nMax, isInferior };
}

/**
 * Exact continuous Snell's Law ray trace in the XY plane from eye (EYE_X, eyeY) toward -X.
 * Conserves invariant C = n(y) * cos(α) using RK4 integration of:
 *   dp/ds = (n(y) * dn/dy(y)) / C²,   where s = EYE_X - x, p = dy/ds = tan(α).
 * Passes smoothly through gradual TIR turning points (p = 0, cos(α) = 1).
 */
function traceMirageRay(mirageType, launchDeg, tempDelta, eyeY) {
  const profile = buildIndexProfile(mirageType, tempDelta);
  const { nOfY, dnDy } = profile;

  const alpha0 = degToRad(launchDeg);
  const n0 = nOfY(eyeY);
  const C = n0 * Math.cos(alpha0);
  const stepTarget = 0.1;

  let x = EYE_X;
  let y = clamp(eyeY, 0.08, ATMO_HEIGHT - 0.08);
  let p = Math.tan(alpha0);

  const points = [new THREE.Vector3(x, y, RAY_Z)];
  let turned = false;
  let turnPoint = null;
  let status = 'direct'; // 'mirage' | 'ground' | 'sky' | 'direct'
  let minY = y;
  let maxY = y;
  let maxCosDrift = 0;

  const acc = (yy) => (nOfY(yy) * dnDy(yy)) / (C * C);

  for (let i = 0; i < 200 && x > OBJ_X + 1e-6; i += 1) {
    const step = Math.min(stepTarget, x - OBJ_X);

    // RK4 integration over horizontal distance s = EYE_X - x
    const k1y = p;
    const k1p = acc(y);

    const k2y = p + 0.5 * step * k1p;
    const k2p = acc(y + 0.5 * step * k1y);

    const k3y = p + 0.5 * step * k2p;
    const k3p = acc(y + 0.5 * step * k2y);

    const k4y = p + step * k3p;
    const k4p = acc(y + step * k3y);

    const yNext = y + (step / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
    const pNext = p + (step / 6) * (k1p + 2 * k2p + 2 * k3p + k4p);
    const xNext = x - step;

    // Detect exact smooth turning point (gradual TIR: vertical slope crosses 0, cos(α) -> 1)
    if (!turned && ((p < 0 && pNext >= 0) || (p > 0 && pNext <= 0))) {
      const denom = Math.abs(p) + Math.abs(pNext) + 1e-9;
      const frac = Math.abs(p) / denom;
      const tx = x - frac * step;
      const ty = y + frac * (yNext - y);
      if (ty > 0.025 && ty < ATMO_HEIGHT - 0.025) {
        turned = true;
        turnPoint = new THREE.Vector3(tx, ty, RAY_Z);
        minY = Math.min(minY, ty);
        maxY = Math.max(maxY, ty);
      }
    }

    // Ground absorption (road / icy sea)
    if (yNext <= 0.02) {
      const frac = clamp((y - 0.02) / Math.max(1e-6, y - yNext), 0, 1);
      const gx = x - frac * step;
      points.push(new THREE.Vector3(gx, 0.02, RAY_Z));
      x = gx;
      y = 0.02;
      minY = 0.02;
      status = 'ground';
      break;
    }

    // Upper atmosphere exit
    if (yNext >= ATMO_HEIGHT) {
      const frac = clamp((ATMO_HEIGHT - y) / Math.max(1e-6, yNext - y), 0, 1);
      const sx = x - frac * step;
      points.push(new THREE.Vector3(sx, ATMO_HEIGHT, RAY_Z));
      x = sx;
      y = ATMO_HEIGHT;
      maxY = ATMO_HEIGHT;
      status = 'sky';
      break;
    }

    x = xNext;
    y = yNext;
    p = pNext;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);

    const cosHere = 1 / Math.sqrt(1 + p * p);
    maxCosDrift = Math.max(maxCosDrift, Math.abs(nOfY(y) * cosHere - C));
    points.push(new THREE.Vector3(x, y, RAY_Z));
  }

  if (status !== 'ground' && status !== 'sky') {
    status = turned ? 'mirage' : 'direct';
  }

  // Straight virtual line-of-sight extension from observer eye along initial launchAngle
  const horizSpan = EYE_X - OBJ_X; // 13.2
  const yExtAtObj = eyeY + horizSpan * Math.tan(alpha0);
  const endAngleDeg = radToDeg(Math.atan(p));

  // Analytical turning height y_turn where n(y) = C (even if ray hits object plane before reaching it)
  let analyticalTurnY = null;
  if (C >= profile.nMin && C <= profile.nMax) {
    if (profile.isInferior) {
      const ratio = clamp((N_BASE + profile.deltaNMax - C) / profile.deltaNMax, 1e-6, 1);
      analyticalTurnY = -profile.scaleH * Math.log(ratio);
    } else {
      const ratio = clamp((N_BASE + profile.deltaNMax - C) / profile.deltaNMax, 0, 0.999999);
      analyticalTurnY = -profile.scaleH * Math.log(1 - ratio);
    }
  }

  return {
    profile,
    C,
    n0,
    points,
    turned,
    turnPoint,
    analyticalTurnY,
    status,
    yExtAtObj,
    endX: x,
    endY: y,
    endAngleDeg,
    minY,
    maxY,
    maxCosDrift,
  };
}

// ─── Procedural Backdrop CanvasTexture ───────────────────────────────
function drawAtmosphereBackdrop(ctx, w, h, mirageType, tempDelta) {
  const isInferior = mirageType === 'inferior';
  const strength = clamp((tempDelta - 10) / 70, 0, 1);

  ctx.clearRect(0, 0, w, h);

  // Sky / air gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (isInferior) {
    // Cool deep navy-indigo sky aloft -> peach/gold -> glowing hot amber near asphalt road
    skyGrad.addColorStop(0.0, '#07142b');
    skyGrad.addColorStop(0.42, '#0f2847');
    skyGrad.addColorStop(0.68, `rgba(${Math.round(52 + 88 * strength)}, ${Math.round(48 + 38 * strength)}, ${Math.round(62 - 14 * strength)}, 1)`);
    skyGrad.addColorStop(0.86, `rgba(${Math.round(145 + 90 * strength)}, ${Math.round(78 + 46 * strength)}, ${Math.round(28 + 10 * strength)}, 1)`);
    skyGrad.addColorStop(0.95, `rgba(${Math.round(215 + 38 * strength)}, ${Math.round(115 + 42 * strength)}, 26, 1)`);
    skyGrad.addColorStop(1.0, '#1e1b18');
  } else {
    // Warm amber inversion layer aloft -> cool slate-blue -> pale icy cyan near Arctic sea
    skyGrad.addColorStop(0.0, `rgba(${Math.round(148 + 68 * strength)}, ${Math.round(86 + 38 * strength)}, ${Math.round(42 - 6 * strength)}, 1)`);
    skyGrad.addColorStop(0.24, `rgba(${Math.round(72 + 54 * strength)}, ${Math.round(74 + 28 * strength)}, ${Math.round(92 - 12 * strength)}, 1)`);
    skyGrad.addColorStop(0.55, '#11304f');
    skyGrad.addColorStop(0.84, `rgba(28, ${Math.round(92 + 48 * strength)}, ${Math.round(132 + 54 * strength)}, 1)`);
    skyGrad.addColorStop(0.94, `rgba(56, ${Math.round(154 + 44 * strength)}, ${Math.round(196 + 36 * strength)}, 1)`);
    skyGrad.addColorStop(1.0, '#0c3556');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal atmospheric strata / isothermal lines
  const layers = [0.16, 0.34, 0.52, 0.70, 0.85];
  ctx.save();
  ctx.setLineDash([8, 10]);
  ctx.lineWidth = 1.4;
  for (let i = 0; i < layers.length; i += 1) {
    const ly = layers[i] * h;
    ctx.strokeStyle = isInferior
      ? `rgba(253, 224, 171, ${0.08 + i * 0.032})`
      : `rgba(186, 230, 253, ${0.08 + (layers.length - i) * 0.028})`;
    ctx.beginPath();
    ctx.moveTo(0, ly);
    ctx.lineTo(w, ly);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle bottom road / ocean strip painted along bottom edge of backdrop
  const stripH = Math.round(h * 0.055);
  if (isInferior) {
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, h - stripH, w, stripH);
    ctx.fillStyle = `rgba(251, 146, 60, ${0.28 + 0.35 * strength})`;
    ctx.fillRect(0, h - stripH, w, 3);
    // Faint dashed road markings
    ctx.fillStyle = 'rgba(253, 224, 71, 0.55)';
    for (let x = 24; x < w; x += 72) {
      ctx.fillRect(x, h - Math.round(stripH * 0.52), 34, 3);
    }
  } else {
    const seaGrad = ctx.createLinearGradient(0, h - stripH, 0, h);
    seaGrad.addColorStop(0, '#0ea5e9');
    seaGrad.addColorStop(0.25, '#075985');
    seaGrad.addColorStop(1, '#082f49');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, h - stripH, w, stripH);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
    ctx.lineWidth = 1.6;
    for (let x = 16; x < w; x += 54) {
      ctx.beginPath();
      ctx.moveTo(x, h - stripH * 0.45);
      ctx.quadraticCurveTo(x + 14, h - stripH * 0.65, x + 28, h - stripH * 0.45);
      ctx.stroke();
    }
  }

  // Clean thermal layer annotations embedded in backdrop corners
  ctx.save();
  ctx.font = "600 18px 'JetBrains Mono', monospace";
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (isInferior) {
    ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
    ctx.fillText('Cooler, denser air  (higher n)', 22, 18);
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(254, 215, 170, 0.9)';
    ctx.fillText(`Hot road layer  (lower n, ΔT = ${Math.round(tempDelta)}°C)`, 22, h - stripH - 12);
  } else {
    ctx.fillStyle = 'rgba(254, 215, 170, 0.88)';
    ctx.fillText(`Warm inversion aloft  (lower n, ΔT = ${Math.round(tempDelta)}°C)`, 22, 18);
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(186, 230, 253, 0.88)';
    ctx.fillText('Cold, dense sea air  (higher n)', 22, h - stripH - 12);
  }

  // Right-side altitude ticks
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = "600 15px 'JetBrains Mono', monospace";
  ctx.fillStyle = 'rgba(203, 213, 225, 0.48)';
  for (let m = 1; m <= 4; m += 1) {
    const py = h - (m / ATMO_HEIGHT) * h;
    ctx.fillText(`${m} m`, w - 16, py);
  }
  ctx.restore();
}

// ─── 3D Stylized Prop Builders ───────────────────────────────────────
function buildPalmTreeGroup({ isGhost = false } = {}) {
  const g = new THREE.Group();
  const op = isGhost ? 0.46 : 1.0;
  const trunkMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0xfbbf24 : 0x8b5a2b,
    roughness: 0.8,
    metalness: 0.05,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
  });
  const leafMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x38bdf8 : 0x16a34a,
    emissive: isGhost ? 0x0284c7 : 0x052e16,
    emissiveIntensity: isGhost ? 0.45 : 0.15,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
  });

  // Slightly curved segmented trunk rising from y = 0 to y = 2.05
  const segs = 7;
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < segs; i += 1) {
    const t = (i + 1) / segs;
    const nextX = Math.sin(t * 1.15) * 0.24;
    const nextY = t * 2.08;
    const dx = nextX - prevX;
    const dy = nextY - prevY;
    const len = Math.hypot(dx, dy);
    const rBot = 0.145 * (1 - t * 0.42);
    const rTop = 0.13 * (1 - t * 0.46);
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len + 0.03, 10), trunkMat);
    seg.position.set((prevX + nextX) * 0.5, (prevY + nextY) * 0.5, 0);
    seg.rotation.z = -Math.atan2(dx, dy);
    g.add(seg);
    prevX = nextX;
    prevY = nextY;
  }

  // Crown cluster of arching palm fronds
  const crown = new THREE.Group();
  crown.position.set(prevX, prevY, 0);
  const frondAngles = [
    [0.0, 0.35],
    [0.65, 0.72],
    [1.35, 1.05],
    [2.1, 0.68],
    [2.95, 0.42],
    [3.8, 0.78],
    [4.65, 1.02],
    [5.5, 0.65],
  ];
  const frondShape = new THREE.Shape();
  frondShape.moveTo(0, 0);
  frondShape.quadraticCurveTo(0.45, 0.22, 1.02, 0.0);
  frondShape.quadraticCurveTo(0.45, -0.14, 0, 0);
  const frondGeom = new THREE.ShapeGeometry(frondShape, 8);

  for (const [yaw, droop] of frondAngles) {
    const fWrap = new THREE.Group();
    fWrap.rotation.y = yaw;
    const blade = new THREE.Mesh(frondGeom, leafMat);
    blade.rotation.z = droop;
    fWrap.add(blade);
    crown.add(fWrap);
  }

  // Coconuts tucked under the crown
  const nutMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0xfbbf24 : 0x5c3a21,
    roughness: 0.8,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
  });
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), nutMat);
    nut.position.set(Math.cos(a) * 0.1, -0.06, Math.sin(a) * 0.1);
    crown.add(nut);
  }

  g.add(crown);
  g.userData.crownLocalY = prevY;
  return g;
}

function buildCargoShipGroup({ isGhost = false } = {}) {
  const g = new THREE.Group();
  const op = isGhost ? 0.5 : 1.0;
  const makeMat = (color, emissive = 0x000000, rough = 0.55) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: isGhost ? color : emissive,
      emissiveIntensity: isGhost ? 0.35 : 0.08,
      roughness: rough,
      metalness: isGhost ? 0.1 : 0.35,
      transparent: isGhost,
      opacity: op,
      depthWrite: !isGhost,
    });

  // Waterline red keel
  const keel = new THREE.Mesh(
    new THREE.BoxGeometry(1.72, 0.18, 0.52),
    makeMat(isGhost ? 0x38bdf8 : 0xb91c1c)
  );
  keel.position.set(0, 0.09, 0);
  g.add(keel);

  // Dark hull body
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.88, 0.32, 0.56),
    makeMat(isGhost ? 0x7dd3fc : 0x0f172a)
  );
  hull.position.set(0.06, 0.34, 0);
  g.add(hull);

  // Pointed bow facing +X (toward observer)
  const bowShape = new THREE.Shape();
  bowShape.moveTo(0, -0.25);
  bowShape.lineTo(0.45, -0.25);
  bowShape.lineTo(0.62, 0.25);
  bowShape.lineTo(0, 0.25);
  bowShape.closePath();
  const bowGeom = new THREE.ExtrudeGeometry(bowShape, { depth: 0.52, bevelEnabled: false });
  bowGeom.translate(0, 0, -0.26);
  const bow = new THREE.Mesh(bowGeom, makeMat(isGhost ? 0x7dd3fc : 0x1e293b));
  bow.position.set(0.84, 0.25, 0);
  g.add(bow);

  // Stacked colorful shipping containers
  const colors = isGhost
    ? [0x38bdf8, 0x7dd3fc, 0x0ea5e9]
    : [0xf97316, 0x0ea5e9, 0x10b981, 0xeab308];
  const rows = [
    [-0.12, 0.61, colors[0]],
    [0.34, 0.61, colors[1]],
    [0.78, 0.61, colors[2]],
    [-0.12, 0.82, colors[3 % colors.length]],
    [0.34, 0.82, colors[0]],
  ];
  for (const [cx, cy, c] of rows) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.19, 0.44), makeMat(c));
    box.position.set(cx, cy, 0);
    g.add(box);
  }

  // White bridge superstructure aft (-X side)
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.72, 0.48),
    makeMat(isGhost ? 0xe0f2fe : 0xe2e8f0, 0x000000, 0.4)
  );
  bridge.position.set(-0.62, 0.86, 0);
  g.add(bridge);

  const bridgeTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.18, 0.58),
    makeMat(isGhost ? 0xe0f2fe : 0xf8fafc, 0x000000, 0.4)
  );
  bridgeTop.position.set(-0.62, 1.28, 0);
  g.add(bridgeTop);

  // Dark bridge window band
  const winBand = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.06, 0.54),
    makeMat(isGhost ? 0x0284c7 : 0x0f172a)
  );
  winBand.position.set(-0.62, 1.28, 0);
  g.add(winBand);

  // Funnel with stripe
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.1, 0.42, 12),
    makeMat(isGhost ? 0x38bdf8 : 0xdc2626)
  );
  funnel.position.set(-0.82, 1.32, 0);
  funnel.rotation.z = 0.08;
  g.add(funnel);

  // Radar mast
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.52, 8),
    makeMat(isGhost ? 0xbae6fd : 0xcbd5e1)
  );
  mast.position.set(-0.56, 1.63, 0);
  g.add(mast);

  g.userData.refY = 1.0;
  return g;
}

function buildObserverEyeGroup() {
  const g = new THREE.Group();

  // Sclera slightly flattened facing -X
  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.05 })
  );
  sclera.scale.set(0.84, 0.72, 0.72);
  g.add(sclera);

  // Bright iris disc facing -X
  const iris = new THREE.Mesh(
    new THREE.CircleGeometry(0.185, 24),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.5,
      roughness: 0.2,
    })
  );
  iris.rotation.y = -Math.PI / 2;
  iris.position.set(-0.34, 0, 0);
  g.add(iris);

  // Pupil
  const pupil = new THREE.Mesh(
    new THREE.CircleGeometry(0.095, 20),
    new THREE.MeshBasicMaterial({ color: 0x020617 })
  );
  pupil.rotation.y = -Math.PI / 2;
  pupil.position.set(-0.346, 0, 0);
  g.add(pupil);

  // Specular glint
  const glint = new THREE.Mesh(
    new THREE.CircleGeometry(0.032, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  glint.rotation.y = -Math.PI / 2;
  glint.position.set(-0.35, 0.06, 0.05);
  g.add(glint);

  // Stylized upper and lower eyelid arcs
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.3 });
  const upperLid = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.042, 10, 22, Math.PI), lidMat);
  upperLid.position.set(-0.04, 0.02, 0);
  upperLid.rotation.y = Math.PI / 2;
  upperLid.rotation.x = -0.18;
  g.add(upperLid);

  const lowerLid = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.038, 10, 22, Math.PI), lidMat);
  lowerLid.position.set(-0.04, -0.02, 0);
  lowerLid.rotation.y = Math.PI / 2;
  lowerLid.rotation.x = Math.PI + 0.18;
  g.add(lowerLid);

  return g;
}

// ─── Image Preview Canvas (What Observer Eye Actually Sees) ──────────
function drawPalm2D(ctx, x, baseY, scale, inverted, alpha = 1.0, shimmerPhase = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, baseY);
  if (inverted) ctx.scale(1, -1);

  // Curved trunk
  ctx.strokeStyle = inverted ? '#d97706' : '#713f12';
  ctx.lineWidth = Math.max(2, 6 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(10 * scale + shimmerPhase, -28 * scale, 6 * scale, -56 * scale);
  ctx.stroke();

  // Crown fronds
  const cx = 6 * scale;
  const cy = -56 * scale;
  const frondSpecs = [
    [-26, -12, -16, -24],
    [-28, 6, -15, -6],
    [-12, -28, -2, -16],
    [16, -28, 6, -14],
    [28, -8, 18, -18],
    [24, 12, 14, -4],
  ];
  ctx.strokeStyle = inverted ? '#0ea5e9' : '#16a34a';
  ctx.lineWidth = Math.max(1.5, 4 * scale);
  for (const [ex, ey, qx, qy] of frondSpecs) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx + qx * scale, cy + qy * scale, cx + ex * scale, cy + ey * scale);
    ctx.stroke();
  }
  ctx.restore();
}

function drawShip2D(ctx, x, waterY, scale, alpha = 1.0, isGhost = false) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, waterY);
  ctx.scale(scale, scale);

  // Hull
  ctx.fillStyle = isGhost ? '#7dd3fc' : '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-30, -8);
  ctx.lineTo(28, -8);
  ctx.lineTo(36, -16);
  ctx.lineTo(-30, -16);
  ctx.closePath();
  ctx.fill();

  // Red waterline
  ctx.fillStyle = isGhost ? '#38bdf8' : '#b91c1c';
  ctx.fillRect(-30, -8, 58, 6);

  // Containers
  ctx.fillStyle = isGhost ? '#bae6fd' : '#f97316';
  ctx.fillRect(-10, -24, 13, 8);
  ctx.fillStyle = isGhost ? '#7dd3fc' : '#0ea5e9';
  ctx.fillRect(5, -24, 13, 8);
  ctx.fillStyle = isGhost ? '#e0f2fe' : '#eab308';
  ctx.fillRect(-2, -31, 13, 7);

  // Bridge & funnel
  ctx.fillStyle = isGhost ? '#e0f2fe' : '#f1f5f9';
  ctx.fillRect(-28, -32, 13, 16);
  ctx.fillStyle = isGhost ? '#38bdf8' : '#dc2626';
  ctx.fillRect(-30, -40, 6, 9);

  // Mast
  ctx.strokeStyle = isGhost ? '#e0f2fe' : '#cbd5e1';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-21, -32);
  ctx.lineTo(-21, -46);
  ctx.stroke();

  ctx.restore();
}

function drawImagePreview(ctx, w, h, params, trace) {
  const isInferior = params.mirageType === 'inferior';
  const strength = clamp((params.tempDelta - 10) / 70, 0, 1);
  const hasMirage = trace.turned || Math.abs(trace.endAngleDeg) < 2.2;

  ctx.clearRect(0, 0, w, h);

  if (isInferior) {
    const horizonY = Math.round(h * 0.56);

    // Sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#0c2748');
    sky.addColorStop(0.55, '#2563eb');
    sky.addColorStop(1, '#fbbf24');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // Sun glow
    const sunGrad = ctx.createRadialGradient(w * 0.28, horizonY * 0.36, 4, w * 0.28, horizonY * 0.36, 34);
    sunGrad.addColorStop(0, 'rgba(255, 251, 235, 0.98)');
    sunGrad.addColorStop(0.45, 'rgba(251, 191, 36, 0.55)');
    sunGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(w * 0.28, horizonY * 0.36, 34, 0, Math.PI * 2);
    ctx.fill();

    // Hot desert asphalt road
    const road = ctx.createLinearGradient(0, horizonY, 0, h);
    road.addColorStop(0, '#44403c');
    road.addColorStop(0.28, '#292524');
    road.addColorStop(1, '#1c1917');
    ctx.fillStyle = road;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Perspective dashed road centerline
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, horizonY + 8);
    ctx.lineTo(w * 0.5, horizonY + 20);
    ctx.moveTo(w * 0.5, horizonY + 34);
    ctx.lineTo(w * 0.5, horizonY + 54);
    ctx.stroke();

    // Shimmering fake "water puddle" reflection of sky on road
    if (hasMirage) {
      const puddleOp = 0.28 + 0.5 * strength;
      const puddle = ctx.createLinearGradient(0, horizonY, 0, horizonY + 46);
      puddle.addColorStop(0, `rgba(125, 211, 252, ${puddleOp})`);
      puddle.addColorStop(0.55, `rgba(253, 224, 71, ${puddleOp * 0.58})`);
      puddle.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.fillStyle = puddle;
      ctx.beginPath();
      ctx.ellipse(w * 0.55, horizonY + 18, w * 0.36, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Real upright palm tree above horizon
    drawPalm2D(ctx, w * 0.58, horizonY, 0.96, false, 1.0);

    // Shimmering inverted mirage palm below horizon
    const mirAlpha = trace.turned ? 0.58 + 0.28 * strength : hasMirage ? 0.32 : 0.08;
    if (mirAlpha > 0.1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();
      drawPalm2D(ctx, w * 0.58, horizonY + 2, 0.86, true, mirAlpha, 1.5);
      // Subtle wavy heat scanlines slicing through reflection
      ctx.fillStyle = 'rgba(41, 37, 36, 0.32)';
      for (let yy = horizonY + 5; yy < h; yy += 6) {
        ctx.fillRect(0, yy, w, 1.6);
      }
      ctx.restore();
    }

    // Crisp horizon label
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText('REAL OBJECT', 8, 14);
    ctx.fillStyle = trace.turned ? '#fde68a' : 'rgba(203, 213, 225, 0.65)';
    ctx.fillText(trace.turned ? 'INVERTED MIRAGE ↓' : 'FAINT HEAT SHIMMER', 8, h - 8);
  } else {
    const horizonY = Math.round(h * 0.72);

    // Arctic sky with warm inversion glow aloft
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#92400e');
    sky.addColorStop(0.28, '#334155');
    sky.addColorStop(0.7, '#38bdf8');
    sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // Cold Arctic sea below horizon
    const sea = ctx.createLinearGradient(0, horizonY, 0, h);
    sea.addColorStop(0, '#0284c7');
    sea.addColorStop(0.45, '#075985');
    sea.addColorStop(1, '#082f49');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Subtle icy sea wave glints
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.35)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i += 1) {
      const rx = 18 + (i * 34) % (w - 30);
      const ry = horizonY + 8 + (i % 3) * 11;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 20, ry);
      ctx.stroke();
    }

    // Real cargo ship sitting on horizon
    drawShip2D(ctx, w * 0.5, horizonY + 3, 1.0, 1.0, false);

    // Floating elevated superior mirage ship hovering in sky above horizon
    const elevOffset = clamp((params.launchAngle + 1) * 4.5, 36, 74);
    const mirAlpha = trace.turned ? 0.65 + 0.25 * strength : hasMirage ? 0.34 : 0.1;
    if (mirAlpha > 0.12) {
      // Soft atmospheric shimmer halo behind floating ship
      const halo = ctx.createRadialGradient(w * 0.5, horizonY - elevOffset, 6, w * 0.5, horizonY - elevOffset, 42);
      halo.addColorStop(0, `rgba(186, 230, 253, ${0.35 * mirAlpha})`);
      halo.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(w * 0.5, horizonY - elevOffset, 42, 0, Math.PI * 2);
      ctx.fill();

      drawShip2D(ctx, w * 0.5, horizonY - elevOffset + 12, 0.92, mirAlpha, true);

      // Dashed vertical displacement hint
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.45)';
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + 36, horizonY - 12);
      ctx.lineTo(w * 0.5 + 36, horizonY - elevOffset + 4);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = trace.turned ? '#bae6fd' : 'rgba(226, 232, 240, 0.65)';
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText(trace.turned ? 'FLOATING MIRAGE ↑' : 'ELEVATED SKY LAYER', 8, 14);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText('REAL SHIP (HORIZON)', 8, h - 8);
  }
}

// ─── Ray Arrow Marker Builder ────────────────────────────────────────
function buildArrowCone(color) {
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.3, 12),
    new THREE.MeshBasicMaterial({ color, toneMapped: false })
  );
  cone.rotation.z = -Math.PI / 2; // Default tip points +X (light travels from object -> eye)
  return cone;
}

// ─── Helper to replace TextSprite cleanly ────────────────────────────
function replaceSprite(key, parent, text, pos, opts) {
  if (state[key]) {
    parent.remove(state[key]);
    disposeObject3D(state[key]);
    state[key] = null;
  }
  if (!text) return;
  const sp = createTextSprite(text, opts);
  sp.position.copy(pos);
  parent.add(sp);
  state[key] = sp;
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'mirage',
  title: 'Mirage (Inferior & Superior)',
  shortTitle: 'Mirage',
  formulaPreview: 'n(y) sinθ(y) = const',
  description:
    'Trace curved light rays through thermally stratified air using exact continuous Snell’s Law to form desert road (inferior) and icy sea (superior) mirages.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [0.2, 4.4, 16.5],
    target3D: [0.0, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.6, 0],
    view2D: 'side',
    orthoHeight: 9.8,
    target2D: [0.0, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.6, 0],
  },
  defaultParams: {
    mirageType: 'inferior',
    launchAngle: -4.5,
    tempDelta: 45,
    observerHeight: 2.2,
    showVirtualExt: true,
  },
  controls: [
    {
      key: 'mirageType',
      type: 'segmented',
      label: 'Mirage Type',
      options: [
        { label: 'Inferior (Hot Road)', value: 'inferior' },
        { label: 'Superior (Cold Sea)', value: 'superior' },
      ],
    },
    {
      key: 'launchAngle',
      type: 'range',
      label: 'Ray Angle from Horizontal',
      min: -12,
      max: 12,
      step: 0.2,
      unit: '°',
      decimals: 1,
      hint: 'Inferior: aim slightly downward · Superior: aim slightly upward',
    },
    {
      key: 'tempDelta',
      type: 'range',
      label: 'Temp Gradient ΔT',
      min: 10,
      max: 80,
      step: 1,
      unit: '°C',
      hint: 'Stronger ΔT increases refractive index curvature',
    },
    {
      key: 'observerHeight',
      type: 'range',
      label: 'Eye Height h_eye',
      min: 0.6,
      max: 3.6,
      step: 0.1,
      unit: 'm',
      decimals: 1,
    },
    {
      key: 'showVirtualExt',
      type: 'toggle',
      label: 'Show Virtual Image Extension',
      hint: 'Straight dashed line of sight from observer eye',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'mirageExperimentRoot';
    scene.add(root);

    // 1. Dynamic Atmospheric Gradient Backdrop CanvasTexture
    const backdropCanvas = document.createElement('canvas');
    backdropCanvas.width = 1024;
    backdropCanvas.height = 384;
    const backdropCtx = backdropCanvas.getContext('2d');
    const backdropTex = new THREE.CanvasTexture(backdropCanvas);
    backdropTex.colorSpace = THREE.SRGBColorSpace;
    backdropTex.minFilter = THREE.LinearFilter;

    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(SCENE_WIDTH, ATMO_HEIGHT),
      new THREE.MeshBasicMaterial({ map: backdropTex })
    );
    backdrop.position.set(0, ATMO_HEIGHT / 2, BACKDROP_Z);
    root.add(backdrop);

    // Crisp slim border frame around the atmospheric chamber
    const frameEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(SCENE_WIDTH, ATMO_HEIGHT, 0.04)),
      new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.72 })
    );
    frameEdges.position.set(0, ATMO_HEIGHT / 2, BACKDROP_Z + 0.02);
    root.add(frameEdges);

    // 2. Physical ground slab resting with top surface flush at y = 0.0
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      roughness: 0.85,
      metalness: 0.15,
    });
    const groundSlab = new THREE.Mesh(new THREE.BoxGeometry(SCENE_WIDTH + 0.2, 0.24, 2.4), groundMat);
    groundSlab.position.set(0, GROUND_Y - 0.12, -0.1);
    groundSlab.receiveShadow = true;
    root.add(groundSlab);

    // Animated shimmer sheet hovering just above y = 0
    const shimmerMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shimmerPlane = new THREE.Mesh(new THREE.PlaneGeometry(SCENE_WIDTH - 0.4, 0.7), shimmerMat);
    shimmerPlane.rotation.x = -Math.PI / 2;
    shimmerPlane.position.set(0, 0.03, -0.1);
    root.add(shimmerPlane);

    // Subtle ground horizon reference line along z = 0
    const horizonLine = createDashedLine(
      new THREE.Vector3(SCENE_X_MIN, GROUND_Y + 0.01, RAY_Z - 0.02),
      new THREE.Vector3(SCENE_X_MAX, GROUND_Y + 0.01, RAY_Z - 0.02),
      0x94a3b8,
      0.35,
      0.22,
      0.55
    );
    root.add(horizonLine);

    // 3. Distant Object Models (Inferior: Palm + Sun, Superior: Cargo Ship)
    const palmReal = buildPalmTreeGroup({ isGhost: false });
    palmReal.position.set(OBJ_X, GROUND_Y, 0);
    root.add(palmReal);

    const sunGroup = new THREE.Group();
    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false })
    );
    const sunHalo = new THREE.Mesh(
      new THREE.CircleGeometry(0.76, 28),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sunHalo.position.z = -0.02;
    sunGroup.add(sunHalo, sunDisc);
    sunGroup.position.set(OBJ_X - 0.15, 3.95, -0.55);
    root.add(sunGroup);

    const shipReal = buildCargoShipGroup({ isGhost: false });
    shipReal.position.set(OBJ_X + 0.1, GROUND_Y, 0);
    root.add(shipReal);

    // Ghosted Virtual Mirage Images
    const palmGhost = buildPalmTreeGroup({ isGhost: true });
    palmGhost.scale.set(0.92, -0.92, 0.92); // Inverted inferior mirage
    root.add(palmGhost);

    const shipGhost = buildCargoShipGroup({ isGhost: true });
    shipGhost.scale.setScalar(0.92); // Upright elevated superior mirage
    root.add(shipGhost);

    // 4. Stylized Observer Eye & vertical support stand
    const eyeGroup = buildObserverEyeGroup();
    root.add(eyeGroup);

    const standMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.8 });
    const eyeStand = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1, 10), standMat);
    root.add(eyeStand);
    const eyeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 16), standMat);
    eyeBase.position.set(EYE_X, GROUND_Y + 0.06, 0);
    root.add(eyeBase);

    // 5. Curved Ray Line + Glowing Tube Mesh + Arrow Cones
    const rayLineGeom = new THREE.BufferGeometry();
    const rayLineMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
    const rayLine = new THREE.Line(rayLineGeom, rayLineMat);
    root.add(rayLine);

    const rayTubeMat = new THREE.MeshBasicMaterial({
      color: COLORS.inferiorRay,
      transparent: true,
      opacity: 0.88,
      toneMapped: false,
    });
    const rayHaloMat = new THREE.MeshBasicMaterial({
      color: COLORS.inferiorRay,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const rayTubeMesh = new THREE.Mesh(new THREE.BufferGeometry(), rayTubeMat);
    const rayHaloMesh = new THREE.Mesh(new THREE.BufferGeometry(), rayHaloMat);
    root.add(rayHaloMesh, rayTubeMesh);

    const arrowCones = [buildArrowCone(COLORS.inferiorRay), buildArrowCone(COLORS.inferiorRay)];
    arrowCones.forEach((c) => root.add(c));

    // Faint straight direct reference ray from real object to eye
    const directRefRay = createLaserRay(COLORS.directRef, 0.018, 0.048);
    root.add(directRefRay);

    // Straight dashed backward extension from observer eye showing apparent virtual image
    const virtualExtLine = createDashedLine(
      new THREE.Vector3(EYE_X, 2.2, RAY_Z),
      new THREE.Vector3(OBJ_X, 1.1, RAY_Z),
      COLORS.virtualExt,
      0.24,
      0.16,
      0.88
    );
    root.add(virtualExtLine);

    // Apparent virtual image target ring at x = OBJ_X
    const virtualMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.175, 24),
      new THREE.MeshBasicMaterial({
        color: COLORS.virtualExt,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        toneMapped: false,
      })
    );
    virtualMarker.position.set(OBJ_X, 1.1, RAY_Z + 0.02);
    root.add(virtualMarker);

    // Turning-point glow sphere + halo + drop guide line
    const turnDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 18, 18),
      new THREE.MeshBasicMaterial({ color: COLORS.turnDot, toneMapped: false })
    );
    const turnHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 18, 18),
      new THREE.MeshBasicMaterial({
        color: COLORS.turnDot,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    turnDot.add(turnHalo);
    root.add(turnDot);

    const turnDropLine = createDashedLine(
      new THREE.Vector3(0, 0, RAY_Z),
      new THREE.Vector3(0, 1, RAY_Z),
      COLORS.turnDot,
      0.16,
      0.12,
      0.6
    );
    root.add(turnDropLine);

    state = {
      ui,
      root,
      backdropCanvas,
      backdropCtx,
      backdropTex,
      groundMat,
      shimmerMat,
      shimmerPlane,
      palmReal,
      sunGroup,
      shipReal,
      palmGhost,
      shipGhost,
      eyeGroup,
      eyeStand,
      rayLine,
      rayTubeMesh,
      rayHaloMesh,
      rayTubeMat,
      rayHaloMat,
      arrowCones,
      directRefRay,
      virtualExtLine,
      virtualMarker,
      turnDot,
      turnHalo,
      turnDropLine,
      eyeLabel: null,
      objLabel: null,
      turnLabel: null,
      virtualLabel: null,
      groundLabel: null,
      lastMirageType: null,
      lastTempDelta: null,
      currentMirageType: 'inferior',
      currentTurned: false,
      currentGhostBaseOp: 0.45,
    };
  },

  update(params) {
    if (!state) return;
    const {
      mirageType = 'inferior',
      launchAngle = -4.5,
      tempDelta = 45,
      observerHeight = 2.2,
      showVirtualExt = true,
    } = params;

    const isInferior = mirageType === 'inferior';
    state.currentMirageType = mirageType;

    // 1. Redraw backdrop CanvasTexture only when mirageType or tempDelta changes
    if (state.lastMirageType !== mirageType || state.lastTempDelta !== tempDelta) {
      drawAtmosphereBackdrop(
        state.backdropCtx,
        state.backdropCanvas.width,
        state.backdropCanvas.height,
        mirageType,
        tempDelta
      );
      state.backdropTex.needsUpdate = true;
      state.lastMirageType = mirageType;
      state.lastTempDelta = tempDelta;

      // Update slab & thermal shimmer aesthetics
      if (isInferior) {
        state.groundMat.color.setHex(0x1c1917);
        state.groundMat.roughness = 0.88;
        state.shimmerMat.color.setHex(0xfb923c);
      } else {
        state.groundMat.color.setHex(0x075985);
        state.groundMat.roughness = 0.25;
        state.shimmerMat.color.setHex(0x7dd3fc);
      }
    }

    // 2. Trace exact continuous Snell's Law curved ray
    const trace = traceMirageRay(mirageType, launchAngle, tempDelta, observerHeight);
    state.currentTurned = trace.turned;

    // 3. Position Observer Eye & optical stand
    state.eyeGroup.position.set(EYE_X, observerHeight, 0);
    const standH = Math.max(0.1, observerHeight - 0.24);
    state.eyeStand.scale.set(1, standH, 1);
    state.eyeStand.position.set(EYE_X, standH / 2, 0);

    // 4. Toggle real distant object for active mode
    state.palmReal.visible = isInferior;
    state.sunGroup.visible = isInferior;
    state.shipReal.visible = !isInferior;

    // 5. Build smooth glowing curved ray ribbon (TubeGeometry + core Line)
    const rayHex =
      trace.status === 'ground'
        ? COLORS.groundHitRay
        : isInferior
          ? COLORS.inferiorRay
          : COLORS.superiorRay;
    state.rayTubeMat.color.setHex(rayHex);
    state.rayHaloMat.color.setHex(rayHex);

    if (trace.points.length >= 2) {
      state.rayLine.visible = true;
      state.rayTubeMesh.visible = true;
      state.rayHaloMesh.visible = true;

      const oldLineGeom = state.rayLine.geometry;
      state.rayLine.geometry = new THREE.BufferGeometry().setFromPoints(trace.points);
      oldLineGeom.dispose();

      const curve = new THREE.CatmullRomCurve3(trace.points);
      const tubularSegs = Math.max(24, Math.min(120, trace.points.length));

      const oldTube = state.rayTubeMesh.geometry;
      state.rayTubeMesh.geometry = new THREE.TubeGeometry(curve, tubularSegs, 0.036, 8, false);
      oldTube.dispose();

      const oldHalo = state.rayHaloMesh.geometry;
      state.rayHaloMesh.geometry = new THREE.TubeGeometry(curve, tubularSegs, 0.095, 8, false);
      oldHalo.dispose();

      // Orient directional arrow cones from object -> observer eye (physical light direction)
      const tSamples = [0.28, 0.72];
      tSamples.forEach((tVal, idx) => {
        const cone = state.arrowCones[idx];
        const pt = curve.getPoint(tVal);
        // curve goes eye (+X) -> object (-X), so physical light direction is -tangent
        const lightDir = curve.getTangent(tVal).negate().normalize();
        cone.position.copy(pt);
        cone.rotation.set(0, 0, Math.atan2(lightDir.y, lightDir.x));
        cone.material.color.setHex(rayHex);
        cone.visible = true;
      });
    } else {
      state.rayLine.visible = false;
      state.rayTubeMesh.visible = false;
      state.rayHaloMesh.visible = false;
      state.arrowCones.forEach((c) => (c.visible = false));
    }

    // 6. Faint straight direct reference ray from real object to eye
    const objAnchorY = isInferior ? 2.15 : 1.05;
    state.directRefRay.setEndpoints(
      new THREE.Vector3(OBJ_X + 0.15, objAnchorY, RAY_Z - 0.02),
      new THREE.Vector3(EYE_X - 0.28, observerHeight, RAY_Z - 0.02),
      0.34,
      COLORS.directRef
    );

    // 7. Virtual backward extension line & ghosted mirage image
    const extColor = isInferior ? COLORS.virtualExt : COLORS.virtualExtSup;
    const extTargetY = trace.yExtAtObj;
    const clampedVisY = clamp(extTargetY, -1.35, ATMO_HEIGHT + 0.65);

    state.virtualExtLine.visible = Boolean(showVirtualExt);
    state.virtualMarker.visible = Boolean(showVirtualExt);

    if (showVirtualExt) {
      // Draw straight ray from eye along launchAngle; stop visually at x = OBJ_X
      const slope = Math.tan(degToRad(launchAngle));
      let endX = OBJ_X;
      let endY = extTargetY;
      if (endY < -1.45) {
        endY = -1.45;
        endX = EYE_X - (observerHeight - endY) / Math.abs(slope);
      } else if (endY > ATMO_HEIGHT + 0.85) {
        endY = ATMO_HEIGHT + 0.85;
        endX = EYE_X - (endY - observerHeight) / Math.abs(slope);
      }
      state.virtualExtLine.setEndpoints(
        new THREE.Vector3(EYE_X - 0.25, observerHeight, RAY_Z),
        new THREE.Vector3(endX, endY, RAY_Z),
        extColor,
        0.88
      );
      state.virtualMarker.position.set(endX, endY, RAY_Z + 0.02);
      state.virtualMarker.material.color.setHex(extColor);
    }

    // Ghosted mirage positioning (aligned along virtual sightline at x = OBJ_X)
    state.palmGhost.visible = Boolean(showVirtualExt && isInferior);
    state.shipGhost.visible = Boolean(showVirtualExt && !isInferior);
    const ghostOp = trace.turned ? 0.56 : 0.34;
    state.currentGhostBaseOp = ghostOp;

    if (showVirtualExt) {
      if (isInferior) {
        // Inverted palm hangs upside down so its canopy aligns near clamped virtual sightline
        const trunkTopAt = clamp(clampedVisY + 1.55, 0.02, 1.85);
        state.palmGhost.position.set(OBJ_X + 0.45, trunkTopAt, -0.15);
      } else {
        // Upright floating ship elevated along virtual sightline above real ship
        const shipFloatY = clamp(clampedVisY - 0.65, 1.75, ATMO_HEIGHT - 0.9);
        state.shipGhost.position.set(OBJ_X + 0.1, shipFloatY, -0.12);
      }
    }

    // 8. Turning-point glow marker
    const turnColor = isInferior ? COLORS.turnDot : COLORS.turnDotSup;
    if (trace.turned && trace.turnPoint) {
      state.turnDot.visible = true;
      state.turnDropLine.visible = true;
      state.turnDot.position.copy(trace.turnPoint);
      state.turnDot.material.color.setHex(turnColor);
      state.turnHalo.material.color.setHex(turnColor);
      state.turnDropLine.setEndpoints(
        new THREE.Vector3(trace.turnPoint.x, GROUND_Y, RAY_Z - 0.01),
        new THREE.Vector3(trace.turnPoint.x, trace.turnPoint.y, RAY_Z - 0.01),
        turnColor,
        0.65
      );
      replaceSprite(
        'turnLabel',
        state.root,
        `Turning pt (y = ${trace.turnPoint.y.toFixed(2)} m)`,
        new THREE.Vector3(
          clamp(trace.turnPoint.x, -5.2, 4.6),
          trace.turnPoint.y + (isInferior ? -0.44 : 0.44),
          RAY_Z + 0.1
        ),
        {
          fontSize: 28,
          color: isInferior ? '#fed7aa' : '#a5f3fc',
          borderColor: isInferior ? 'rgba(249,115,22,0.75)' : 'rgba(34,211,238,0.75)',
          scale: 0.0088,
        }
      );
    } else {
      state.turnDot.visible = false;
      state.turnDropLine.visible = false;
      replaceSprite('turnLabel', state.root, null);
    }

    // 9. Clean floating labels
    replaceSprite(
      'eyeLabel',
      state.root,
      `Eye (h = ${observerHeight.toFixed(1)} m)`,
      new THREE.Vector3(EYE_X - 0.1, observerHeight + 0.58, 0.15),
      { fontSize: 28, color: '#e0f2fe', borderColor: 'rgba(56,189,248,0.6)', scale: 0.0086 }
    );
    replaceSprite(
      'objLabel',
      state.root,
      isInferior ? 'Real Palm' : 'Real Ship',
      new THREE.Vector3(OBJ_X + 0.15, isInferior ? 3.25 : 2.25, 0.15),
      { fontSize: 28, color: '#d1fae5', borderColor: 'rgba(52,211,153,0.55)', scale: 0.0084 }
    );
    if (showVirtualExt) {
      replaceSprite(
        'virtualLabel',
        state.root,
        isInferior ? 'Apparent Mirage (Inverted)' : 'Apparent Mirage (Elevated)',
        new THREE.Vector3(
          OBJ_X + 1.55,
          isInferior ? clamp(clampedVisY - 0.3, -1.15, 0.85) : clamp(clampedVisY + 0.4, 2.0, ATMO_HEIGHT + 0.4),
          0.18
        ),
        {
          fontSize: 26,
          color: isInferior ? '#fde68a' : '#bae6fd',
          borderColor: isInferior ? 'rgba(251,191,36,0.55)' : 'rgba(56,189,248,0.55)',
          scale: 0.008,
        }
      );
    } else {
      replaceSprite('virtualLabel', state.root, null);
    }
    replaceSprite(
      'groundLabel',
      state.root,
      isInferior ? 'y = 0 m · Hot Asphalt Road' : 'y = 0 m · Cold Arctic Sea',
      new THREE.Vector3(0, -0.52, 0.15),
      {
        fontSize: 28,
        color: isInferior ? '#fed7aa' : '#bae6fd',
        borderColor: isInferior ? 'rgba(251,146,60,0.45)' : 'rgba(56,189,248,0.45)',
        scale: 0.0084,
      }
    );

    // 10. Live Image Preview Window
    state.ui.setImagePreview({
      title: isInferior ? 'Observer View (Road Horizon)' : 'Observer View (Sea Horizon)',
      badge: trace.turned
        ? isInferior
          ? 'Inverted'
          : 'Elevated'
        : trace.status === 'ground'
          ? 'Blocked'
          : 'Partial',
      badgeTone: trace.turned ? 'virtual' : trace.status === 'ground' ? 'infinity' : 'real',
      caption: isInferior
        ? trace.turned
          ? 'Upside-down sky & palm shimmer on the hot road like a water puddle.'
          : 'Adjust angle closer to 0°, lower h_eye, or raise ΔT for a full turning point.'
        : trace.turned
          ? 'Distant ship appears elevated and floating above the icy horizon.'
          : 'Aim slightly upward (+α) or raise ΔT to bend rays back downward.',
      draw: (ctx, w, h) => drawImagePreview(ctx, w, h, params, trace),
    });

    // 11. Lab Graph: Refractive index offset (n - n_min) * 1000 vs Height y (m)
    const { nOfY, nMin } = trace.profile;
    const curvePts = [];
    for (let i = 0; i <= 60; i += 1) {
      const yy = (i / 60) * ATMO_HEIGHT;
      curvePts.push({ x: (nOfY(yy) - nMin) * 1000, y: yy });
    }
    const guides = [
      {
        y: observerHeight,
        color: 'rgba(56, 189, 248, 0.85)',
        dash: [4, 3],
        label: `Eye h = ${observerHeight.toFixed(1)} m`,
      },
    ];
    if (trace.turned && trace.turnPoint) {
      guides.push({
        y: trace.turnPoint.y,
        color: isInferior ? 'rgba(249, 115, 22, 0.9)' : 'rgba(34, 211, 238, 0.9)',
        dash: [3, 3],
        label: `Turn y = ${trace.turnPoint.y.toFixed(2)} m`,
      });
    } else if (trace.analyticalTurnY !== null && trace.analyticalTurnY > 0.02 && trace.analyticalTurnY < ATMO_HEIGHT) {
      guides.push({
        y: trace.analyticalTurnY,
        color: 'rgba(250, 204, 21, 0.5)',
        dash: [2, 4],
        label: `n=C @ ${trace.analyticalTurnY.toFixed(2)} m`,
      });
    }

    state.ui.setGraph({
      title: isInferior ? 'Inferior Index Profile: n(y) vs Height' : 'Superior Index Profile: n(y) vs Height',
      subtitle: isInferior
        ? 'n increases with height (hot road below → rays bend UP)'
        : 'n decreases with height (cold sea below → rays bend DOWN)',
      xLabel: 'Index Offset (n − n_min) × 1000',
      yLabel: 'Height y (m)',
      xMin: 0,
      xMax: MAX_DELTA_N_SCALE,
      yMin: 0,
      yMax: ATMO_HEIGHT,
      xTicks: 5,
      yTicks: 4,
      formatX: (v) => `+${v.toFixed(0)}`,
      formatY: (v) => `${v.toFixed(1)}`,
      guides,
      series: [
        {
          points: curvePts,
          color: isInferior ? '#fb923c' : '#38bdf8',
          width: 2.3,
        },
      ],
      currentPoint: {
        x: (nOfY(observerHeight) - nMin) * 1000,
        y: observerHeight,
        color: isInferior ? '#fde047' : '#7dd3fc',
      },
      badgeText: `Δn_max = ${trace.profile.deltaNMax.toFixed(3)} · ΔT = ${Math.round(tempDelta)}°C`,
    });

    // 12. HUD Readout
    let badge;
    if (trace.turned) {
      badge = { text: 'Mirage Formed!', tone: 'good' };
    } else if (trace.status === 'ground') {
      badge = { text: 'Hits Ground', tone: 'warn' };
    } else {
      badge = { text: 'Escapes Sky', tone: 'info' };
    }

    const apparentImageText = !showVirtualExt
      ? 'Hidden'
      : isInferior
        ? trace.turned
          ? 'Inverted (Below)'
          : `Low (y=${trace.yExtAtObj.toFixed(1)} m)`
        : trace.turned
          ? 'Elevated (Floating)'
          : `High (y=${trace.yExtAtObj.toFixed(1)} m)`;

    const note = trace.turned
      ? `Continuous Snell’s Law invariant C = n(y)cosα = ${trace.C.toFixed(4)} causes gradual total internal reflection at y = ${trace.turnPoint.y.toFixed(2)} m. (Educational Δn ≈ ${trace.profile.deltaNMax.toFixed(3)}; real air Δn ≈ 10⁻⁴ over long distances!)`
      : trace.status === 'ground'
        ? 'Ray hits the surface before bending back (α too steep or ΔT too low). Make |α| smaller or increase ΔT. (Educational Δn scaled vs real air ~10⁻⁴.)'
        : trace.status === 'direct'
          ? `Ray bends toward horizontal (exiting at ${trace.endAngleDeg >= 0 ? '+' : ''}${trace.endAngleDeg.toFixed(1)}°) without yet turning inside x ∈ [-6.6, +6.6]. Try higher ΔT, shallower α, or lower eye height. (Real air Δn ≈ 10⁻⁴.)`
          : 'Ray exits the upper atmosphere before turning back. Aim closer to horizontal or raise ΔT. (Real air Δn ≈ 10⁻⁴.)';

    state.ui.setHUD({
      formulaLatex: 'n(y)\\cos\\alpha(y) = \\text{const}',
      formulaText: 'n(y) cos α(y) = const',
      badge,
      metrics: [
        { label: 'Mirage Type', value: isInferior ? 'Inferior' : 'Superior', tone: isInferior ? 'amber' : 'accent' },
        { label: 'Eye Height', value: `${observerHeight.toFixed(1)} m` },
        { label: 'Launch α', value: `${launchAngle >= 0 ? '+' : ''}${launchAngle.toFixed(1)}°` },
        { label: 'ΔT', value: `${Math.round(tempDelta)} °C`, tone: isInferior ? 'amber' : 'accent' },
        {
          label: 'Turns (TIR)?',
          value: trace.turned ? `Yes (${trace.turnPoint.y.toFixed(2)} m)` : 'No',
          tone: trace.turned ? 'emerald' : 'amber',
        },
        {
          label: 'Apparent Image',
          value: apparentImageText,
          tone: trace.turned ? 'emerald' : '',
        },
      ],
      note,
    });
  },

  tick(elapsed) {
    if (!state) return;
    // Gentle atmospheric shimmer pulse on ground layer & turning-point glow
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.8);
    state.shimmerMat.opacity = (state.currentMirageType === 'inferior' ? 0.16 : 0.12) + 0.14 * pulse;
    state.shimmerPlane.position.y = 0.03 + 0.015 * Math.sin(elapsed * 2.5);

    if (state.turnDot.visible) {
      const s = 0.92 + 0.28 * Math.sin(elapsed * 4.5);
      state.turnHalo.scale.setScalar(s);
    }

    // Subtle heat/inversion shimmer on ghosted mirage meshes
    const ghostOp = state.currentGhostBaseOp + 0.06 * Math.sin(elapsed * 3.1);
    const activeGhost = state.currentMirageType === 'inferior' ? state.palmGhost : state.shipGhost;
    if (activeGhost.visible) {
      activeGhost.traverse((child) => {
        if (child.isMesh && child.material && child.material.transparent) {
          child.material.opacity = ghostOp;
        }
      });
    }
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state.backdropTex = null;
    state = null;
  },
};
