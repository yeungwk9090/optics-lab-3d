import * as THREE from 'three';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Optical & Structural Geometry Constants ─────────────────────────
const SHAFT_X = 1.4;
const M1_Y = 4.6;
const M2_Y = 0.6;
const M1_POS = new THREE.Vector3(SHAFT_X, M1_Y, 0);
const M2_POS = new THREE.Vector3(SHAFT_X, M2_Y, 0);

// Mirror face dimensions (width along horizontal Z axis, height along tilted face)
const MIRROR_WIDTH = 2.6;
const MIRROR_HEIGHT = 3.6;
const MIRROR_HALF_W = MIRROR_WIDTH / 2;   // 1.3
const MIRROR_HALF_H = MIRROR_HEIGHT / 2;  // 1.8
const MIRROR_THICK = 0.06;
const GHOST_GLASS_OFFSET = 0.13;          // Front-surface glass cover plane offset (+N) for ~4% ghost ray
const TIR_GLASS_N = 1.50;
const TIR_CRITICAL_DEG = radToDeg(Math.asin(1 / TIR_GLASS_N)); // ~41.8° critical angle in glass

// Translucent wireframe housing inner half-width (square cross-section 2.76 × 2.76)
const HALF_SEC = 1.38;
const SHAFT_LEFT = SHAFT_X - HALF_SEC;    // +0.02
const SHAFT_RIGHT = SHAFT_X + HALF_SEC;   // +2.78
const UPPER_BOT = M1_Y - HALF_SEC;        // +3.22
const UPPER_TOP = M1_Y + HALF_SEC;        // +5.98
const LOWER_BOT = M2_Y - HALF_SEC;        // -0.78
const LOWER_TOP = M2_Y + HALF_SEC;        // +1.98

const INLET_OPEN_X = -2.8;                // Open end of upper horizontal inlet arm
const ARM_LEN = SHAFT_LEFT - INLET_OPEN_X; // 2.82 (lower arm matches upper arm length)

// Object 'F' card standing in YZ plane at x = -3.8, facing +X into the upper inlet
const OBJECT_X = -3.8;
const CARD_HEIGHT = 2.4;
const CARD_WIDTH = 1.85;
const RAY_OFFSET_Y = 0.72;                // Top bar y = 5.32 (red), bottom stem y = 3.88 (blue)
const RAY_RED_Y = M1_Y + RAY_OFFSET_Y;    // 5.32
const RAY_BLUE_Y = M1_Y - RAY_OFFSET_Y;   // 3.88
const RAY_OFFSET_Z = 0.48;                // Left spine z = +0.48 (green), right bar tip z = -0.48 (amber)

// Outgoing ray display distance measured from shaft center along horizontal exit direction
const EXIT_DIST = 5.2;                    // Reaches x = -3.8 in C-mode (directly beneath 'F')
const EYE_OFFSET_DIST = 0.58;             // Eye pupil sits just behind the ray-tip convergence plane
const NORMAL_LEN = 1.55;

const PRESETS = Object.freeze({
  cShape: { m1Tilt: 45, m2Tilt: -45, m2Yaw: 0 },
  zShape: { m1Tilt: 45, m2Tilt: 45, m2Yaw: 0 },
});

const COLORS = Object.freeze({
  redRay: 0xff3b4e,
  blueRay: 0x38a3ff,
  greenRay: 0x22c55e,
  amberRay: 0xfbbf24,
  redCss: '#ff4d5e',
  blueCss: '#38a3ff',
  greenCss: '#4ade80',
  amberCss: '#fcd34d',
  mirrorGlass: 0x5cc8ff,
  mirrorEdge: 0x7ce8ff,
  prismGlass: 0xdff6ff,
  prismEdge: 0xe0f2fe,
  prismHypSheen: 0x67e8f9,
  wireEdge: 0xdbeafe,
  glassWall: 0xbddcff,
  normal1: 0x7dd3fc,
  normal2: 0xfbbf24,
  alert: 0xfb7185,
  blockedLos: 0xf87171,
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 2.5H14V15.5H3" />
  <path d="M3 6.2H10.3V11.8H3" />
  <line x1="10.4" y1="2.8" x2="13.7" y2="6.1" stroke-width="1.6" />
  <line x1="10.4" y1="15.2" x2="13.7" y2="11.9" stroke-width="1.6" />
  <path d="M2.2 4.3H12V13.7H2.2" stroke-opacity="0.7" stroke-dasharray="1.4 1.3" />
</svg>`;

// Reusable math temporaries
const _Y_AXIS = new THREE.Vector3(0, 1, 0);
const _basisMat = new THREE.Matrix4();
const _yawQuat = new THREE.Quaternion();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();
const _tmpD = new THREE.Vector3();
const _tmpE = new THREE.Vector3();
const _tmpF = new THREE.Vector3();

// Module state
let state = null;

// ─── Small Math Utilities ────────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Compute exact orthonormal basis (U = width 2.6, V = height 3.6, N = outward front normal)
 * for Mirror 1 or Mirror 2.
 */
function getMirror1Frame(m1TiltDeg) {
  const th1 = degToRad(m1TiltDeg);
  const N = new THREE.Vector3(-Math.sin(th1), -Math.cos(th1), 0).normalize();
  const U = new THREE.Vector3(0, 0, 1);
  const V = new THREE.Vector3().crossVectors(N, U).normalize();
  return { center: M1_POS, N, U, V };
}

function getMirror2Frame(m2TiltDeg, m2YawDeg) {
  const th2 = degToRad(m2TiltDeg);
  const phi2 = degToRad(m2YawDeg);
  _yawQuat.setFromAxisAngle(_Y_AXIS, phi2);

  const N = new THREE.Vector3(Math.sin(th2), Math.cos(th2), 0).applyQuaternion(_yawQuat).normalize();
  const U = new THREE.Vector3(0, 0, 1).applyQuaternion(_yawQuat).normalize();
  const V = new THREE.Vector3().crossVectors(N, U).normalize();
  return { center: M2_POS, N, U, V };
}

function orientObjectToFrame(obj, frame) {
  _basisMat.makeBasis(frame.U, frame.V, frame.N);
  obj.quaternion.setFromRotationMatrix(_basisMat);
}

/**
 * Exact 3D ray vs. finite rectangular mirror plane intersection.
 */
function intersectMirror3D(origin, dir, frame) {
  const denom = dir.dot(frame.N);
  // Only reflect off the front silvered face (opposing incoming ray)
  if (denom >= -1e-5) {
    return { hit: false, reason: 'backface' };
  }

  const diff = _tmpA.subVectors(frame.center, origin);
  const t = diff.dot(frame.N) / denom;
  if (!Number.isFinite(t) || t <= 0.02) {
    return { hit: false, reason: 'behind' };
  }

  const point = origin.clone().addScaledVector(dir, t);
  const rel = _tmpB.subVectors(point, frame.center);
  const u = rel.dot(frame.U);
  const v = rel.dot(frame.V);

  if (Math.abs(u) > MIRROR_HALF_W + 1e-4 || Math.abs(v) > MIRROR_HALF_H + 1e-4) {
    return { hit: false, reason: 'bounds', t, point };
  }

  // Exact 3D reflection law: R = I - 2(I · N)N
  const reflected = dir.clone().addScaledVector(frame.N, -2 * denom).normalize();
  const incAngleDeg = radToDeg(Math.acos(clamp(-denom, -1, 1)));

  return { hit: true, t, point, reflected, incAngleDeg, u, v };
}

/**
 * Clip a missed ray cleanly to the enclosing shaft/housing walls so it terminates neatly.
 */
function clipToBounds3D(origin, dir, minX, maxX, minY, maxY, minZ, maxZ, fallbackDist = 4.2) {
  let tMin = fallbackDist;
  if (dir.x > 1e-6) tMin = Math.min(tMin, (maxX - origin.x) / dir.x);
  else if (dir.x < -1e-6) tMin = Math.min(tMin, (minX - origin.x) / dir.x);

  if (dir.y > 1e-6) tMin = Math.min(tMin, (maxY - origin.y) / dir.y);
  else if (dir.y < -1e-6) tMin = Math.min(tMin, (minY - origin.y) / dir.y);

  if (dir.z > 1e-6) tMin = Math.min(tMin, (maxZ - origin.z) / dir.z);
  else if (dir.z < -1e-6) tMin = Math.min(tMin, (minZ - origin.z) / dir.z);

  const dist = Math.max(0.15, Math.min(tMin, 8.5));
  return origin.clone().addScaledVector(dir, dist);
}

/**
 * Full 3D two-mirror ray trace for a ray leaving the Object 'F' card at (OBJECT_X, y0, z0).
 */
function traceRay3D(y0, m1Frame, m2Frame, z0 = 0) {
  const origin = new THREE.Vector3(OBJECT_X, y0, z0);
  const d1 = new THREE.Vector3(1, 0, 0);

  const r1 = intersectMirror3D(origin, d1, m1Frame);
  if (!r1.hit) {
    const end1 = clipToBounds3D(
      origin, d1,
      OBJECT_X - 1, SHAFT_RIGHT,
      LOWER_BOT, UPPER_TOP,
      -HALF_SEC, HALF_SEC,
      6.6
    );
    return { status: 'miss1', origin, end1, d1 };
  }

  const r2 = intersectMirror3D(r1.point, r1.reflected, m2Frame);
  if (!r2.hit) {
    const end2 = clipToBounds3D(
      r1.point, r1.reflected,
      SHAFT_LEFT, SHAFT_RIGHT,
      LOWER_BOT, UPPER_TOP,
      -HALF_SEC, HALF_SEC,
      4.5
    );
    return {
      status: 'miss2',
      origin,
      hit1: r1.point,
      end2,
      d1,
      d2: r1.reflected,
      inc1: r1.incAngleDeg,
    };
  }

  // Terminate outgoing ray at the observation plane distance measured from M₂ center
  // along its horizontal projection (or fallback fixed length if shooting nearly vertically).
  const dir3 = r2.reflected;
  const horizLen = Math.hypot(dir3.x, dir3.z);
  let tOut;
  if (horizLen > 0.25) {
    const projFromM2 =
      ((r2.point.x - M2_POS.x) * dir3.x + (r2.point.z - M2_POS.z) * dir3.z) / horizLen;
    tOut = clamp((EXIT_DIST - projFromM2) / horizLen, 1.4, 7.6);
  } else {
    tOut = 3.2;
  }
  const end3 = r2.point.clone().addScaledVector(dir3, tOut);
  const elevDeg = radToDeg(Math.asin(clamp(dir3.y, -1, 1)));

  return {
    status: 'ok',
    origin,
    hit1: r1.point,
    hit2: r2.point,
    end3,
    d1,
    d2: r1.reflected,
    d3: dir3,
    inc1: r1.incAngleDeg,
    inc2: r2.incAngleDeg,
    elevDeg,
  };
}

/**
 * Trace the subtle (~4%) front-surface glass cover ghost reflection ray off M₁'s front glass face,
 * continuing down the shaft and reflecting off M₂ to exit parallel and slightly offset from the main ray.
 */
function traceGhostRay3D(y0, m1Frame, m2Frame, z0 = 0) {
  const origin = new THREE.Vector3(OBJECT_X, y0, z0);
  const d1 = new THREE.Vector3(1, 0, 0);

  const m1FrontFrame = {
    center: m1Frame.center.clone().addScaledVector(m1Frame.N, GHOST_GLASS_OFFSET),
    N: m1Frame.N,
    U: m1Frame.U,
    V: m1Frame.V,
  };

  const r1 = intersectMirror3D(origin, d1, m1FrontFrame);
  if (!r1.hit) {
    return { status: 'miss1' };
  }

  const r2 = intersectMirror3D(r1.point, r1.reflected, m2Frame);
  if (!r2.hit) {
    const end2 = clipToBounds3D(
      r1.point,
      r1.reflected,
      SHAFT_LEFT,
      SHAFT_RIGHT,
      LOWER_BOT,
      UPPER_TOP,
      -HALF_SEC,
      HALF_SEC,
      4.5
    );
    return {
      status: 'miss2',
      hit1: r1.point,
      end2,
    };
  }

  const dir3 = r2.reflected;
  const horizLen = Math.hypot(dir3.x, dir3.z);
  let tOut;
  if (horizLen > 0.25) {
    const projFromM2 =
      ((r2.point.x - M2_POS.x) * dir3.x + (r2.point.z - M2_POS.z) * dir3.z) / horizLen;
    tOut = clamp((EXIT_DIST - projFromM2) / horizLen, 1.4, 7.6);
  } else {
    tOut = 3.2;
  }
  const end3 = r2.point.clone().addScaledVector(dir3, tOut);

  return {
    status: 'ok',
    hit1: r1.point,
    hit2: r2.point,
    end3,
  };
}

/**
 * Exact ray vs. axis-aligned bounding box (AABB) intersection for blocked line-of-sight clamping.
 */
function intersectRayAABB(origin, dir, box, maxDist) {
  let tMin = 0.01;
  let tMax = maxDist;

  const axes = [
    [origin.x, dir.x, box.minX, box.maxX],
    [origin.y, dir.y, box.minY, box.maxY],
    [origin.z, dir.z, box.minZ, box.maxZ],
  ];
  for (let i = 0; i < 3; i += 1) {
    const [o, d, lo, hi] = axes[i];
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return null;
    } else {
      let t1 = (lo - o) / d;
      let t2 = (hi - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  if (tMin > maxDist) return null;
  return origin.clone().addScaledVector(dir, tMin);
}

/**
 * Pure analytical center-ray exit elevation for the Lab Graph (independent of bounds).
 */
function computeExitElevationDeg(m1TiltDeg, m2TiltDeg, m2YawDeg) {
  const m1 = getMirror1Frame(m1TiltDeg);
  const m2 = getMirror2Frame(m2TiltDeg, m2YawDeg);
  const d1 = new THREE.Vector3(1, 0, 0);
  const dot1 = d1.dot(m1.N);
  const d2 = d1.clone().addScaledVector(m1.N, -2 * dot1).normalize();
  const dot2 = d2.dot(m2.N);
  if (dot2 >= -1e-5) return null;
  const d3 = d2.clone().addScaledVector(m2.N, -2 * dot2).normalize();
  return radToDeg(Math.asin(clamp(d3.y, -1, 1)));
}

// ─── Procedural 3D Builders ──────────────────────────────────────────

/**
 * Add a translucent glass quad + crisp edges helper (no messy diagonal triangulation lines).
 */
function makeGlassQuad(w, h, glassMat) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
}

/**
 * Create explicit edge line segments from pairs of [x1,y1,z1, x2,y2,z2].
 */
function makeLineSegments(segments, mat) {
  const pos = new Float32Array(segments.length * 6);
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    const idx = i * 6;
    pos[idx] = s[0];
    pos[idx + 1] = s[1];
    pos[idx + 2] = s[2];
    pos[idx + 3] = s[3];
    pos[idx + 4] = s[4];
    pos[idx + 5] = s[5];
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geom, mat);
  lines.renderOrder = 8;
  return lines;
}

/**
 * Build the static upper arm + central vertical shaft as a sleek translucent wireframe housing.
 */
function buildStaticHousing() {
  const g = new THREE.Group();
  g.name = 'periscopeStaticHousing';

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.glassWall,
    roughness: 0.14,
    metalness: 0.05,
    transparent: true,
    opacity: 0.055,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: COLORS.wireEdge,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });

  // Subtle dashed/faint internal joint ring lines where the arms meet the shaft
  const jointMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
  });

  const D = HALF_SEC * 2;

  // 1. Vertical shaft box walls (open on lower arm side is handled cleanly by translucent glass)
  // Top cap
  const topCap = makeGlassQuad(D, D, glassMat);
  topCap.rotation.x = -Math.PI / 2;
  topCap.position.set(SHAFT_X, UPPER_TOP, 0);
  g.add(topCap);

  // Bottom cap
  const botCap = makeGlassQuad(D, D, glassMat);
  botCap.rotation.x = Math.PI / 2;
  botCap.position.set(SHAFT_X, LOWER_BOT, 0);
  g.add(botCap);

  // Right outer wall of vertical shaft
  const shaftH = UPPER_TOP - LOWER_BOT;
  const rightWall = makeGlassQuad(D, shaftH, glassMat);
  rightWall.rotation.y = Math.PI / 2;
  rightWall.position.set(SHAFT_RIGHT, (UPPER_TOP + LOWER_BOT) / 2, 0);
  g.add(rightWall);

  // Front & back vertical shaft walls
  const frontShaft = makeGlassQuad(D, shaftH, glassMat);
  frontShaft.position.set(SHAFT_X, (UPPER_TOP + LOWER_BOT) / 2, HALF_SEC);
  g.add(frontShaft);

  const backShaft = makeGlassQuad(D, shaftH, glassMat);
  backShaft.position.set(SHAFT_X, (UPPER_TOP + LOWER_BOT) / 2, -HALF_SEC);
  g.add(backShaft);

  // Left wall of vertical shaft ONLY between LOWER_TOP and UPPER_BOT (leaving both arm openings clear!)
  const midH = UPPER_BOT - LOWER_TOP;
  if (midH > 0.05) {
    const midLeftWall = makeGlassQuad(D, midH, glassMat);
    midLeftWall.rotation.y = -Math.PI / 2;
    midLeftWall.position.set(SHAFT_LEFT, (UPPER_BOT + LOWER_TOP) / 2, 0);
    g.add(midLeftWall);
  }

  // 2. Upper horizontal inlet arm (INLET_OPEN_X .. SHAFT_LEFT, open at INLET_OPEN_X)
  const upperMidX = (INLET_OPEN_X + SHAFT_LEFT) / 2;
  const uTop = makeGlassQuad(ARM_LEN, D, glassMat);
  uTop.rotation.x = -Math.PI / 2;
  uTop.position.set(upperMidX, UPPER_TOP, 0);
  g.add(uTop);

  const uBot = makeGlassQuad(ARM_LEN, D, glassMat);
  uBot.rotation.x = Math.PI / 2;
  uBot.position.set(upperMidX, UPPER_BOT, 0);
  g.add(uBot);

  const uFront = makeGlassQuad(ARM_LEN, D, glassMat);
  uFront.position.set(upperMidX, M1_Y, HALF_SEC);
  g.add(uFront);

  const uBack = makeGlassQuad(ARM_LEN, D, glassMat);
  uBack.position.set(upperMidX, M1_Y, -HALF_SEC);
  g.add(uBack);

  // Crisp outer wireframe edges (no cluttering cross-lines)
  const segs = [];
  const pushEdge = (x1, y1, z1, x2, y2, z2) => segs.push([x1, y1, z1, x2, y2, z2]);

  for (const z of [-HALF_SEC, HALF_SEC]) {
    // Upper outer horizontal edge (INLET -> SHAFT_RIGHT)
    pushEdge(INLET_OPEN_X, UPPER_TOP, z, SHAFT_RIGHT, UPPER_TOP, z);
    // Upper arm bottom edge (INLET -> SHAFT_LEFT)
    pushEdge(INLET_OPEN_X, UPPER_BOT, z, SHAFT_LEFT, UPPER_BOT, z);
    // Upper arm open mouth vertical edge
    pushEdge(INLET_OPEN_X, UPPER_BOT, z, INLET_OPEN_X, UPPER_TOP, z);
    // Vertical shaft right edge (top -> bottom)
    pushEdge(SHAFT_RIGHT, UPPER_TOP, z, SHAFT_RIGHT, LOWER_BOT, z);
    // Vertical shaft left edge (between arms)
    pushEdge(SHAFT_LEFT, UPPER_BOT, z, SHAFT_LEFT, LOWER_BOT, z);
    // Vertical shaft bottom cap horizontal edge
    pushEdge(SHAFT_LEFT, LOWER_BOT, z, SHAFT_RIGHT, LOWER_BOT, z);
  }

  // Depth edges (along Z)
  const zCorners = [
    [INLET_OPEN_X, UPPER_TOP],
    [INLET_OPEN_X, UPPER_BOT],
    [SHAFT_RIGHT, UPPER_TOP],
    [SHAFT_RIGHT, LOWER_BOT],
    [SHAFT_LEFT, LOWER_BOT],
  ];
  for (const [cx, cy] of zCorners) {
    pushEdge(cx, cy, -HALF_SEC, cx, cy, HALF_SEC);
  }
  g.add(makeLineSegments(segs, edgeMat));

  // Subtle joint ring marking upper arm / shaft boundary + shaft bottom ring
  const jointSegs = [
    [SHAFT_LEFT, UPPER_TOP, -HALF_SEC, SHAFT_LEFT, UPPER_TOP, HALF_SEC],
    [SHAFT_LEFT, UPPER_BOT, -HALF_SEC, SHAFT_LEFT, UPPER_BOT, HALF_SEC],
    [SHAFT_LEFT, UPPER_BOT, -HALF_SEC, SHAFT_LEFT, UPPER_TOP, -HALF_SEC],
    [SHAFT_LEFT, UPPER_BOT, HALF_SEC, SHAFT_LEFT, UPPER_TOP, HALF_SEC],
  ];
  g.add(makeLineSegments(jointSegs, jointMat));

  // Subtle vertical centerline guide along back wall of shaft
  const axisGuide = createDashedLine(
    new THREE.Vector3(SHAFT_X, LOWER_BOT + 0.12, -HALF_SEC + 0.02),
    new THREE.Vector3(SHAFT_X, UPPER_TOP - 0.12, -HALF_SEC + 0.02),
    0x64748b,
    0.2,
    0.18,
    0.26
  );
  g.add(axisGuide);

  // Clean glass render order so rays inside shine brightly
  g.traverse((o) => {
    if (o.isMesh) o.renderOrder = 3;
  });

  return g;
}

/**
 * Build the dynamic lower horizontal outlet arm attached to a pivot at M2_POS = (1.4, 0.6, 0).
 * In local coordinates, the arm opens along -X from -HALF_SEC to -(HALF_SEC + ARM_LEN).
 * Rotating pivot.rotation.y by φ₂ sweeps it smoothly in 3D around Y!
 */
function buildLowerArmPivot() {
  const pivot = new THREE.Group();
  pivot.name = 'periscopeLowerArmPivot';
  pivot.position.copy(M2_POS);

  const D = HALF_SEC * 2;
  const xNear = -HALF_SEC;
  const xFar = -(HALF_SEC + ARM_LEN);
  const xMid = (xNear + xFar) / 2;

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.glassWall,
    roughness: 0.14,
    metalness: 0.05,
    transparent: true,
    opacity: 0.055,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const lTop = makeGlassQuad(ARM_LEN, D, glassMat);
  lTop.rotation.x = -Math.PI / 2;
  lTop.position.set(xMid, HALF_SEC, 0);
  lTop.renderOrder = 3;
  pivot.add(lTop);

  const lBot = makeGlassQuad(ARM_LEN, D, glassMat);
  lBot.rotation.x = Math.PI / 2;
  lBot.position.set(xMid, -HALF_SEC, 0);
  lBot.renderOrder = 3;
  pivot.add(lBot);

  const lFront = makeGlassQuad(ARM_LEN, D, glassMat);
  lFront.position.set(xMid, 0, HALF_SEC);
  lFront.renderOrder = 3;
  pivot.add(lFront);

  const lBack = makeGlassQuad(ARM_LEN, D, glassMat);
  lBack.position.set(xMid, 0, -HALF_SEC);
  lBack.renderOrder = 3;
  pivot.add(lBack);

  const edgeMat = new THREE.LineBasicMaterial({
    color: COLORS.wireEdge,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const segs = [];
  for (const z of [-HALF_SEC, HALF_SEC]) {
    segs.push([xFar, HALF_SEC, z, xNear, HALF_SEC, z]);
    segs.push([xFar, -HALF_SEC, z, xNear, -HALF_SEC, z]);
    segs.push([xFar, -HALF_SEC, z, xFar, HALF_SEC, z]);
  }
  for (const y of [-HALF_SEC, HALF_SEC]) {
    segs.push([xFar, y, -HALF_SEC, xFar, y, HALF_SEC]);
  }
  pivot.add(makeLineSegments(segs, edgeMat));

  // Subtle cyan collar outline at open outlet mouth to emphasize swivel motion in 3D
  const mouthMat = new THREE.LineBasicMaterial({
    color: COLORS.mirrorEdge,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const mouthSegs = [
    [xFar, HALF_SEC, -HALF_SEC, xFar, HALF_SEC, HALF_SEC],
    [xFar, -HALF_SEC, -HALF_SEC, xFar, -HALF_SEC, HALF_SEC],
    [xFar, -HALF_SEC, HALF_SEC, xFar, HALF_SEC, HALF_SEC],
    [xFar, -HALF_SEC, -HALF_SEC, xFar, HALF_SEC, -HALF_SEC],
  ];
  pivot.add(makeLineSegments(mouthSegs, mouthMat));

  // Subtle joint ring where lower arm meets the central shaft
  const jointMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const jointSegs = [
    [xNear, HALF_SEC, -HALF_SEC, xNear, HALF_SEC, HALF_SEC],
    [xNear, -HALF_SEC, -HALF_SEC, xNear, -HALF_SEC, HALF_SEC],
    [xNear, -HALF_SEC, HALF_SEC, xNear, HALF_SEC, HALF_SEC],
    [xNear, -HALF_SEC, -HALF_SEC, xNear, HALF_SEC, -HALF_SEC],
  ];
  pivot.add(makeLineSegments(jointSegs, jointMat));

  return pivot;
}

/**
 * Build a crisp translucent sky-blue glass plane mirror with glowing cyan border edges.
 * Local X = width (2.6), local Y = height (3.6), local +Z = reflective front normal!
 */
function buildMirrorGlass(name) {
  const grp = new THREE.Group();
  grp.name = name;

  const boxGeom = new THREE.BoxGeometry(MIRROR_WIDTH, MIRROR_HEIGHT, MIRROR_THICK);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.mirrorGlass,
    emissive: 0x0b4b75,
    emissiveIntensity: 0.42,
    roughness: 0.08,
    metalness: 0.16,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pane = new THREE.Mesh(boxGeom, glassMat);
  pane.renderOrder = 6;
  grp.add(pane);

  // Thin crisp front silver sheen plane strictly at local z = +MIRROR_THICK/2 + 0.002
  const frontSheen = new THREE.Mesh(
    new THREE.PlaneGeometry(MIRROR_WIDTH - 0.08, MIRROR_HEIGHT - 0.08),
    new THREE.MeshBasicMaterial({
      color: 0x9ee8ff,
      transparent: true,
      opacity: 0.12,
      side: THREE.FrontSide,
      depthWrite: false,
    })
  );
  frontSheen.position.z = MIRROR_THICK / 2 + 0.002;
  frontSheen.renderOrder = 7;
  grp.add(frontSheen);

  // Glowing cyan border edges around the entire glass pane
  const borderEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeom),
    new THREE.LineBasicMaterial({
      color: COLORS.mirrorEdge,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    })
  );
  borderEdges.renderOrder = 9;
  grp.add(borderEdges);

  // Extra razor-sharp glowing perimeter bezel tubes along the front rim
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xa5f3fc,
    transparent: true,
    opacity: 0.78,
    toneMapped: false,
  });
  const rimR = 0.022;
  const leftRim = new THREE.Mesh(new THREE.BoxGeometry(rimR * 2, MIRROR_HEIGHT + rimR, rimR * 2), rimMat);
  leftRim.position.set(-MIRROR_HALF_W, 0, MIRROR_THICK / 2);
  const rightRim = leftRim.clone();
  rightRim.position.x = MIRROR_HALF_W;
  const topRim = new THREE.Mesh(new THREE.BoxGeometry(MIRROR_WIDTH + rimR, rimR * 2, rimR * 2), rimMat);
  topRim.position.set(0, MIRROR_HALF_H, MIRROR_THICK / 2);
  const botRim = topRim.clone();
  botRim.position.y = -MIRROR_HALF_H;
  grp.add(leftRim, rightRim, topRim, botRim);

  // Subtle etched crosshair center dot so pivot center is legible
  const centerDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.055, 16),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
  );
  centerDot.position.z = MIRROR_THICK / 2 + 0.005;
  grp.add(centerDot);

  // Subtle clear protective front glass cover layer flush on the reflective front face
  // (strictly aligning its outer surface at local z = +GHOST_GLASS_OFFSET where the ~4% ghost ray reflects)
  const coverThick = Math.max(0.02, GHOST_GLASS_OFFSET - MIRROR_THICK / 2);
  const coverGeom = new THREE.BoxGeometry(MIRROR_WIDTH - 0.02, MIRROR_HEIGHT - 0.02, coverThick);
  const coverMesh = new THREE.Mesh(
    coverGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0xdff6ff,
      roughness: 0.05,
      metalness: 0.04,
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  coverMesh.position.z = MIRROR_THICK / 2 + coverThick / 2;
  coverMesh.renderOrder = 6;
  grp.add(coverMesh);

  const coverOutline = new THREE.LineSegments(
    new THREE.EdgesGeometry(coverGeom),
    new THREE.LineBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    })
  );
  coverOutline.position.z = coverMesh.position.z;
  coverOutline.renderOrder = 8;
  grp.add(coverOutline);

  return grp;
}

/**
 * Build a sleek crystal-clear 45°-90°-45° right-angle optical glass prism.
 * Mounted strictly to a mirror frame (U, V, N) = (local X, local Y, local Z):
 *  - Hypotenuse lies strictly on local z = 0 from y = -MIRROR_HALF_H to +MIRROR_HALF_H (exact M₁/M₂ reflection plane!)
 *  - 90° right-angle apex sits at (y = 0, z = +MIRROR_HALF_H), pointing into +N (facing incoming & outgoing rays!)
 *  - Extruded cleanly across local x ∈ [-MIRROR_HALF_W, +MIRROR_HALF_W]
 */
function buildTirPrism(name) {
  const grp = new THREE.Group();
  grp.name = name;

  const h = MIRROR_HALF_H;
  const w = MIRROR_WIDTH;

  const shape = new THREE.Shape();
  shape.moveTo(0, -h);
  shape.lineTo(h, 0);
  shape.lineTo(0, h);
  shape.closePath();

  const prismGeom = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: false,
  });
  prismGeom.translate(0, 0, -w / 2);
  prismGeom.rotateY(-Math.PI / 2);
  prismGeom.computeVertexNormals();

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.prismGlass,
    emissive: 0x0e4f6e,
    emissiveIntensity: 0.22,
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.20,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const body = new THREE.Mesh(prismGeom, crystalMat);
  body.renderOrder = 6;
  grp.add(body);

  // Crisp optical-glass outer prism edges (highlights the triangular 45°-90°-45° profile in 3D & 2D!)
  const prismEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(prismGeom, 12),
    new THREE.LineBasicMaterial({
      color: COLORS.prismEdge,
      transparent: true,
      opacity: 0.90,
      toneMapped: false,
    })
  );
  prismEdges.renderOrder = 9;
  grp.add(prismEdges);

  // Subtle glowing Total Internal Reflection (TIR) sheen strictly on the hypotenuse (z = 0)
  const hypSheen = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.08, h * 2 - 0.08),
    new THREE.MeshBasicMaterial({
      color: COLORS.prismHypSheen,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  hypSheen.position.z = 0.002;
  hypSheen.renderOrder = 7;
  grp.add(hypSheen);

  // Sleek cyan highlight border strictly framing the TIR hypotenuse face
  const hypRimMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const hw = w / 2;
  const hypSegs = [
    [-hw, -h, 0, hw, -h, 0],
    [hw, -h, 0, hw, h, 0],
    [hw, h, 0, -hw, h, 0],
    [-hw, h, 0, -hw, -h, 0],
  ];
  const hypLines = makeLineSegments(hypSegs, hypRimMat);
  hypLines.renderOrder = 10;
  grp.add(hypLines);

  // Etched 90° right-angle corner symbol on both triangular end-caps (x = ±hw)
  const s = 0.28;
  const d = s / Math.SQRT2;
  const rightAngleSegs = [];
  for (const sign of [-1, 1]) {
    const xFace = sign * (hw + 0.005);
    rightAngleSegs.push([xFace, -d, h - d, xFace, 0, h - 2 * d]);
    rightAngleSegs.push([xFace, 0, h - 2 * d, xFace, d, h - d]);
  }
  const raMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    toneMapped: false,
  });
  const raLines = makeLineSegments(rightAngleSegs, raMat);
  raLines.renderOrder = 11;
  grp.add(raLines);

  // Subtle etched center dot at the hypotenuse reflection pivot
  const centerDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.052, 16),
    new THREE.MeshBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
  );
  centerDot.position.z = 0.005;
  grp.add(centerDot);

  return grp;
}

/**
 * Create the crisp white backlit 'F' Object card texture with exact bar alignment
 * so the red ray leaves the top bar (y = +0.72) and blue ray leaves the bottom (y = -0.72).
 */
function createObjectFCardTexture() {
  const w = 384;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Crisp bright backlit white card
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, 24, w * 0.5, h * 0.5, h * 0.65);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#e8f1fb');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Clean subtle slate border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Exact pixel positions matching RAY_OFFSET_Y = 0.72 on CARD_HEIGHT = 2.4
  // (+0.72 / 1.2) = 0.60 -> top = 256 * (1 - 0.60) = 102.4, bottom = 256 * (1 + 0.60) = 409.6
  const topY = Math.round((h / 2) * (1 - RAY_OFFSET_Y / (CARD_HEIGHT / 2)));
  const botY = Math.round((h / 2) * (1 + RAY_OFFSET_Y / (CARD_HEIGHT / 2)));
  const span = botY - topY;

  const stemX = 108;
  const stemW = 54;
  const barH = 48;
  const topBarW = 192;
  const midBarW = 148;
  const midY = Math.round(topY + span * 0.45);

  ctx.fillStyle = '#0f172a';
  // Vertical stem
  ctx.fillRect(stemX, topY, stemW, span);
  // Top bar (exact top edge at topY -> red ray anchor!)
  ctx.fillRect(stemX, topY, topBarW, barH);
  // Middle bar
  ctx.fillRect(stemX, midY, midBarW, Math.round(barH * 0.88));

  // Subtle glowing red/blue reference dots marking exact ray origin points
  ctx.fillStyle = COLORS.redCss;
  ctx.beginPath();
  ctx.arc(stemX + stemW / 2, topY + 6, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = COLORS.blueCss;
  ctx.beginPath();
  ctx.arc(stemX + stemW / 2, botY - 6, 10, 0, Math.PI * 2);
  ctx.fill();

  // Green (Left spine) & Amber (Right bar tip) dots matching z = ±RAY_OFFSET_Z
  const leftPx = Math.round((w / 2) * (1 - RAY_OFFSET_Z / (CARD_WIDTH / 2)));
  const rightPx = Math.round((w / 2) * (1 + RAY_OFFSET_Z / (CARD_WIDTH / 2)));
  ctx.fillStyle = COLORS.greenCss;
  ctx.beginPath();
  ctx.arc(leftPx, h / 2, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = COLORS.amberCss;
  ctx.beginPath();
  ctx.arc(rightPx, h / 2, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Build the standing white backlit Object 'F' card at (OBJECT_X, M1_Y, 0) in the YZ plane.
 */
function buildObjectFCard() {
  const grp = new THREE.Group();
  grp.name = 'objectFCard';
  grp.position.set(OBJECT_X, M1_Y, 0);

  const cardTex = createObjectFCardTexture();
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.35,
    metalness: 0.1,
  });

  // Thin white card slab
  const cardThick = 0.08;
  const slabGeom = new THREE.BoxGeometry(cardThick, CARD_HEIGHT, CARD_WIDTH);
  const slab = new THREE.Mesh(slabGeom, edgeMat);
  slab.renderOrder = 5;
  grp.add(slab);

  // Subtle backlit outer rim glow
  const glowBorder = new THREE.LineSegments(
    new THREE.EdgesGeometry(slabGeom),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 })
  );
  grp.add(glowBorder);

  const faceMat = new THREE.MeshBasicMaterial({ map: cardTex });
  // +X face (facing into the periscope inlet)
  const facePlus = new THREE.Mesh(new THREE.PlaneGeometry(CARD_WIDTH, CARD_HEIGHT), faceMat);
  facePlus.rotation.y = Math.PI / 2;
  facePlus.position.x = cardThick / 2 + 0.003;
  grp.add(facePlus);

  // -X face (facing camera from 3/4 front-left view so 'F' reads crisply upright & unmirrored)
  const faceMinus = new THREE.Mesh(new THREE.PlaneGeometry(CARD_WIDTH, CARD_HEIGHT), faceMat);
  faceMinus.rotation.y = -Math.PI / 2;
  faceMinus.position.x = -(cardThick / 2 + 0.003);
  grp.add(faceMinus);

  // Crisp glowing label above the card
  const label = createTextSprite('Object F', {
    fontSize: 28,
    color: '#f8fafc',
    bg: 'rgba(15, 23, 42, 0.82)',
    borderColor: 'rgba(226, 232, 240, 0.5)',
    scale: 0.011,
    mono: false,
  });
  label.position.set(0, CARD_HEIGHT / 2 + 0.42, 0);
  grp.add(label);

  return grp;
}

/**
 * Create a luminous bounce-point sphere with crisp white core + colored outer halo.
 */
function createBounceNode(colorHex, coreR = 0.088, haloR = 0.21) {
  const grp = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(coreR, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  );
  const inner = new THREE.Mesh(
    new THREE.SphereGeometry(coreR * 1.45, 14, 14),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(haloR, 14, 14),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  core.renderOrder = 24;
  inner.renderOrder = 23;
  halo.renderOrder = 22;
  grp.add(halo, inner, core);
  return grp;
}

/**
 * Create a ray direction indicator cone aligned between p1 and p2.
 */
function createDirCone(colorHex) {
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.095, 0.27, 12),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    })
  );
  cone.renderOrder = 23;
  return cone;
}

const _coneDir = new THREE.Vector3();
function placeDirCone(cone, p1, p2, frac = 0.5) {
  _coneDir.subVectors(p2, p1);
  if (_coneDir.length() < 0.7) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.position.copy(p1).addScaledVector(_coneDir, frac);
  _coneDir.normalize();
  cone.quaternion.setFromUnitVectors(_Y_AXIS, _coneDir);
}

/**
 * Build a crisp stylized 3D Observer Eye (white sclera + blue iris + dark pupil + eyelashes)
 * oriented with its gaze looking along local +X toward the incoming emergent rays!
 */
function buildObserverEye() {
  const eye = new THREE.Group();
  eye.name = 'observerEye';

  // True 3D glossy eyeball sitting slightly behind the iris plane
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 24, 24),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.05 })
  );
  ball.scale.set(0.95, 0.92, 0.92);
  eye.add(ball);

  // Blue iris cap facing local +X (into the emerging rays!)
  const iris = new THREE.Mesh(
    new THREE.CircleGeometry(0.26, 24),
    new THREE.MeshBasicMaterial({ color: 0x0ea5e9, side: THREE.DoubleSide })
  );
  iris.rotation.y = Math.PI / 2;
  iris.position.x = 0.43;
  eye.add(iris);

  const pupil = new THREE.Mesh(
    new THREE.CircleGeometry(0.115, 20),
    new THREE.MeshBasicMaterial({ color: 0x020617, side: THREE.DoubleSide })
  );
  pupil.rotation.y = Math.PI / 2;
  pupil.position.x = 0.44;
  eye.add(pupil);

  const glint = new THREE.Mesh(
    new THREE.CircleGeometry(0.04, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  glint.rotation.y = Math.PI / 2;
  glint.position.set(0.446, 0.085, 0.075);
  eye.add(glint);

  // Upper & lower stylized eyelid curves embracing the eyeball in XY plane
  const makeLidArc = (sign) => {
    const pts = [];
    for (let i = 0; i <= 16; i += 1) {
      const t = i / 16;
      const a = -0.78 + t * 1.56;
      pts.push(new THREE.Vector3(Math.cos(a) * 0.50 - 0.04, sign * (0.14 + Math.cos(a * 1.1) * 0.36), Math.sin(a) * 0.48));
    }
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.9 })
    );
  };
  eye.add(makeLidArc(1), makeLidArc(-1));

  // Eyelash ticks pointing forward along +X from upper lid
  const lashMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  for (const ang of [-0.45, 0, 0.45]) {
    const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.16, 6), lashMat);
    lash.position.set(0.32, 0.46, Math.sin(ang) * 0.34);
    lash.rotation.z = -0.7;
    lash.rotation.y = -ang * 0.6;
    eye.add(lash);
  }

  // Subtle floating caption right below the eye
  const tag = createTextSprite('Observer Eye', {
    fontSize: 24,
    color: '#bae6fd',
    bg: 'rgba(15, 23, 42, 0.80)',
    borderColor: 'rgba(56, 189, 248, 0.45)',
    scale: 0.0102,
    mono: false,
  });
  tag.position.set(0, -0.82, 0);
  eye.add(tag);

  return eye;
}

/**
 * Draw the live Observer Eye view of 'F' (inverted in C-shaped mode, upright in Z-shaped mode).
 */
function drawEyePreview(ctx, w, h, info) {
  ctx.clearRect(0, 0, w, h);

  // Crisp dark studio eyepiece background
  const bg = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.56);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#020617');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Circular eyepiece reticle
  const r = Math.min(w, h) * 0.43;
  ctx.save();
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
  ctx.clip();

  // Subtle crosshair grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(w / 2 - r, h / 2);
  ctx.lineTo(w / 2 + r, h / 2);
  ctx.moveTo(w / 2, h / 2 - r);
  ctx.lineTo(w / 2, h / 2 + r);
  ctx.stroke();
  ctx.setLineDash([]);

  if (info.missed) {
    ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fda4af';
    ctx.font = "700 18px 'Inter', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO IMAGE', w / 2, h / 2 - 12);
    ctx.font = "500 12px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#fecdd3';
    ctx.fillText('Ray missed mirror', w / 2, h / 2 + 14);
  } else {
    // Shift vertically based on vertical ray elevation deviation Δθ
    const shiftY = clamp(-info.elevDeg * 1.45, -r * 0.65, r * 0.65);

    // Subtle white backlit card rectangle inside eyepiece
    const cardW = r * 1.08;
    const cardH = r * 1.32;
    const cx = w / 2;
    const cy = h / 2 + shiftY;

    ctx.save();
    ctx.translate(cx, cy);
    // Exact continuous 3D affine basis computed from the traced Top/Bottom & Left/Right rays!
    // Automatically produces:
    //   • C-shaped (45°, -45°, 0°):  180° rotated upside-down 'F'
    //   • Swivel 90° (45°, -45°, 90°): sideways rotated 'F' (Red left, Blue right!)
    //   • Z-shaped (45°, +45°, 0°):  upright 0° 'F'
    //   • Any arbitrary tilt / swivel φ₂: exact continuous rotation!
    const a = info.basis ? info.basis.ux : (info.hFlipped ? -1 : 1);
    const b = info.basis ? info.basis.uy : 0;
    const c = info.basis ? info.basis.vx : 0;
    const d = info.basis ? info.basis.vy : (info.inverted ? -1 : 1);

    const drawFCard = (isGhost) => {
      if (!isGhost) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
        ctx.beginPath();
        ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 10);
        ctx.fill();
      }

      // Draw bold crisp 'F' with exact tracking dots for Top (Red), Bottom (Blue), Left (Green), Right (Amber)
      const topY = -cardH * 0.30;
      const botY = cardH * 0.30;
      const span = botY - topY;
      const stemX = -cardW * 0.23;
      const stemW = cardW * 0.15;
      const barH = span * 0.16;

      ctx.fillStyle = isGhost ? 'rgba(15, 23, 42, 0.55)' : '#0f172a';
      ctx.fillRect(stemX, topY, stemW, span);
      ctx.fillRect(stemX, topY, cardW * 0.50, barH);
      ctx.fillRect(stemX, topY + span * 0.44, cardW * 0.38, barH * 0.88);

      if (!isGhost) {
        // Top (Red) & Bottom (Blue)
        ctx.fillStyle = COLORS.redCss;
        ctx.beginPath();
        ctx.arc(stemX + stemW / 2, topY + 3, 5.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = COLORS.blueCss;
        ctx.beginPath();
        ctx.arc(stemX + stemW / 2, botY - 3, 5.2, 0, Math.PI * 2);
        ctx.fill();

        // Left (Green) & Right (Amber)
        ctx.fillStyle = COLORS.greenCss;
        ctx.beginPath();
        ctx.arc(-cardW * 0.26, 0, 4.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = COLORS.amberCss;
        ctx.beginPath();
        ctx.arc(cardW * 0.26, 0, 4.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.transform(a, b, c, d, 0, 0);
    drawFCard(false);

    // Subtle ~4% front-surface glass ghost double-image in Plane Mirrors mode (zero ghosting in TIR Prisms mode!)
    if (!info.isPrisms) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.translate(6.5, 5.0);
      drawFCard(true);
      ctx.restore();
    }

    ctx.restore();
  }

  ctx.restore();

  // Outer reticle bezel ring
  ctx.strokeStyle = info.missed
    ? 'rgba(251, 113, 133, 0.72)'
    : info.inverted
      ? 'rgba(251, 191, 36, 0.72)'
      : 'rgba(52, 211, 153, 0.75)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
  ctx.stroke();

  // Compact corner legend showing exact live rotation angle + color key
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.redCss;
  ctx.fillText('● RED = top', 8, 8);
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = COLORS.blueCss;
  ctx.fillText('● BLUE = bot', 8, h - 8);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.greenCss;
  ctx.fillText('● GRN = left', w - 8, 8);
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = COLORS.amberCss;
  ctx.fillText('● AMB = right', w - 8, h - 8);
}

/**
 * Helper to create a compact ray bundle (3 segments + 2 bounce nodes + origin node + 3 cones).
 */
function buildRayBundle(colorHex, namePrefix) {
  const g = new THREE.Group();
  g.name = `${namePrefix}RayBundle`;

  const seg1 = createLaserRay(colorHex, 0.044, 0.115);
  const seg2 = createLaserRay(colorHex, 0.044, 0.115);
  const seg3 = createLaserRay(colorHex, 0.044, 0.115);
  g.add(seg1, seg2, seg3);

  const originNode = createBounceNode(colorHex, 0.068, 0.16);
  const hit1Node = createBounceNode(colorHex, 0.088, 0.22);
  const hit2Node = createBounceNode(colorHex, 0.088, 0.22);
  const endNode = createBounceNode(colorHex, 0.060, 0.15);
  const missNode = createBounceNode(COLORS.alert, 0.082, 0.20);
  g.add(originNode, hit1Node, hit2Node, endNode, missNode);

  const cone1 = createDirCone(colorHex);
  const cone2 = createDirCone(colorHex);
  const cone3 = createDirCone(colorHex);
  g.add(cone1, cone2, cone3);

  const sightline = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    colorHex,
    0.12,
    0.10,
    0.58
  );
  sightline.renderOrder = 18;
  g.add(sightline);

  return {
    group: g,
    seg1,
    seg2,
    seg3,
    originNode,
    hit1Node,
    hit2Node,
    endNode,
    missNode,
    cone1,
    cone2,
    cone3,
    sightline,
    colorHex,
  };
}

function applyRayBundle(bundle, res, eyePupilPos) {
  bundle.seg1.visible = false;
  bundle.seg2.visible = false;
  bundle.seg3.visible = false;
  bundle.hit1Node.visible = false;
  bundle.hit2Node.visible = false;
  bundle.endNode.visible = false;
  bundle.missNode.visible = false;
  bundle.cone1.visible = false;
  bundle.cone2.visible = false;
  bundle.cone3.visible = false;
  bundle.sightline.visible = false;

  bundle.originNode.visible = true;
  bundle.originNode.position.copy(res.origin);

  if (res.status === 'miss1') {
    bundle.seg1.setEndpoints(res.origin, res.end1, 0.85, bundle.colorHex);
    placeDirCone(bundle.cone1, res.origin, res.end1, 0.5);
    bundle.missNode.visible = true;
    bundle.missNode.position.copy(res.end1);
  } else if (res.status === 'miss2') {
    bundle.seg1.setEndpoints(res.origin, res.hit1, 1.0, bundle.colorHex);
    bundle.seg2.setEndpoints(res.hit1, res.end2, 0.88, bundle.colorHex);
    placeDirCone(bundle.cone1, res.origin, res.hit1, 0.52);
    placeDirCone(bundle.cone2, res.hit1, res.end2, 0.5);
    bundle.hit1Node.visible = true;
    bundle.hit1Node.position.copy(res.hit1);
    bundle.missNode.visible = true;
    bundle.missNode.position.copy(res.end2);
  } else {
    bundle.seg1.setEndpoints(res.origin, res.hit1, 1.0, bundle.colorHex);
    bundle.seg2.setEndpoints(res.hit1, res.hit2, 1.0, bundle.colorHex);
    bundle.seg3.setEndpoints(res.hit2, res.end3, 1.0, bundle.colorHex);
    placeDirCone(bundle.cone1, res.origin, res.hit1, 0.50);
    placeDirCone(bundle.cone2, res.hit1, res.hit2, 0.50);
    placeDirCone(bundle.cone3, res.hit2, res.end3, 0.52);
    bundle.hit1Node.visible = true;
    bundle.hit1Node.position.copy(res.hit1);
    bundle.hit2Node.visible = true;
    bundle.hit2Node.position.copy(res.hit2);
    bundle.endNode.visible = true;
    bundle.endNode.position.copy(res.end3);

    if (eyePupilPos) {
      bundle.sightline.visible = true;
      bundle.sightline.setEndpoints(res.end3, eyePupilPos, bundle.colorHex, 0.6);
    }
  }
}

/**
 * Build a subtle (~4%) thick-glass front-surface ghost reflection bundle (offset seg2 + seg3 + faint dots).
 */
function buildGhostRayBundle(colorHex, namePrefix) {
  const g = new THREE.Group();
  g.name = `${namePrefix}GhostRayBundle`;

  const seg2 = createLaserRay(colorHex, 0.017, 0.044);
  const seg3 = createLaserRay(colorHex, 0.017, 0.044);
  g.add(seg2, seg3);

  const makeGhostDot = () => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, 10, 10),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        toneMapped: false,
      })
    );
    dot.renderOrder = 21;
    return dot;
  };
  const hit1Dot = makeGhostDot();
  const hit2Dot = makeGhostDot();
  g.add(hit1Dot, hit2Dot);

  const sightline = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    colorHex,
    0.10,
    0.12,
    0.24
  );
  sightline.renderOrder = 17;
  g.add(sightline);

  return { group: g, seg2, seg3, hit1Dot, hit2Dot, sightline, colorHex };
}

function applyGhostRayBundle(bundle, res, eyePupilPos, visible) {
  bundle.group.visible = visible;
  if (!visible || !res || res.status === 'miss1') {
    bundle.seg2.visible = false;
    bundle.seg3.visible = false;
    bundle.hit1Dot.visible = false;
    bundle.hit2Dot.visible = false;
    bundle.sightline.visible = false;
    return;
  }

  bundle.hit1Dot.visible = true;
  bundle.hit1Dot.position.copy(res.hit1);

  if (res.status === 'miss2') {
    bundle.seg2.setEndpoints(res.hit1, res.end2, 0.32, bundle.colorHex);
    bundle.seg3.visible = false;
    bundle.hit2Dot.visible = false;
    bundle.sightline.visible = false;
  } else {
    bundle.seg2.setEndpoints(res.hit1, res.hit2, 0.36, bundle.colorHex);
    bundle.seg3.setEndpoints(res.hit2, res.end3, 0.36, bundle.colorHex);
    bundle.hit2Dot.visible = true;
    bundle.hit2Dot.position.copy(res.hit2);
    if (eyePupilPos) {
      bundle.sightline.visible = true;
      bundle.sightline.setEndpoints(res.end3, eyePupilPos, bundle.colorHex, 0.24);
    } else {
      bundle.sightline.visible = false;
    }
  }
}

/**
 * Procedural dark architectural concrete/brick diffuse + bump maps (deterministic grain, zero flicker).
 */
function createBrickConcreteTextures() {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  // Deep slate mortar joints
  ctx.fillStyle = '#0f141e';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#1a1a1a';
  bCtx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 5;

  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const bx = Math.round(c * colW + offset + mortar / 2);
      const by = Math.round(r * rowH + mortar / 2);
      const bw = Math.round(colW - mortar);
      const bh = Math.round(rowH - mortar);

      // Subtle architectural dark concrete-brick tone variation (keeps red laser rays high-contrast!)
      const v = rand();
      const warm = rand() * 10;
      const baseR = Math.round(36 + v * 18 + warm);
      const baseG = Math.round(42 + v * 16 + warm * 0.35);
      const baseB = Math.round(54 + v * 18);

      const grad = ctx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, `rgb(${baseR + 8}, ${baseG + 8}, ${baseB + 10})`);
      grad.addColorStop(1, `rgb(${Math.max(18, baseR - 7)}, ${Math.max(20, baseG - 7)}, ${Math.max(26, baseB - 6)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(bx, by, bw, bh);

      // Crisp top highlight & lower shadow lip per brick
      ctx.fillStyle = 'rgba(203, 213, 225, 0.09)';
      ctx.fillRect(bx, by, bw, 2);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
      ctx.fillRect(bx, by + bh - 3, bw, 3);

      // Raised brick face in bump map
      const bVal = Math.round(185 + v * 45);
      bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
      bCtx.fillRect(bx + 1, by + 1, Math.max(2, bw - 2), Math.max(2, bh - 2));
    }
  }

  // Fine weathered concrete speckle grain
  for (let i = 0; i < 2400; i += 1) {
    const px = Math.floor(rand() * size);
    const py = Math.floor(rand() * size);
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(226, 232, 240, 0.055)' : 'rgba(2, 6, 23, 0.08)';
    ctx.fillRect(px, py, 2, 2);
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

/**
 * Scale BoxGeometry UVs proportionally to real world face dimensions so bricks never stretch.
 */
function scaleBoxUVs(geom, w, h, d, tileSize = 1.65) {
  const uv = geom.attributes.uv;
  // Three.js BoxGeometry face order: +X (d,h), -X (d,h), +Y (w,d), -Y (w,d), +Z (w,h), -Z (w,h)
  const faceDims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f += 1) {
    const [fw, fh] = faceDims[f];
    const su = fw / tileSize;
    const sv = fh / tileSize;
    for (let k = 0; k < 4; k += 1) {
      const idx = f * 4 + k;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
}

/**
 * Build the sleek dark concrete/brick opaque obstacle wall + Blocked Line of Sight visual.
 * Adapts cleanly between:
 *  - Standing vertical brick/concrete wall (Z-shaped & side-swivel poses, stopping just below upper inlet!)
 *  - Horizontal concrete/brick parapet barrier (C-shaped pose, slotting cleanly between lower Eye & upper inlet!)
 */
function buildObstacleSystem() {
  const grp = new THREE.Group();
  grp.name = 'periscopeObstacleSystem';
  grp.visible = false;

  const { map, bumpMap } = createBrickConcreteTextures();
  const brickMat = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.055,
    roughness: 0.86,
    metalness: 0.08,
  });

  const copingMat = new THREE.MeshStandardMaterial({
    color: 0x3b4759,
    roughness: 0.72,
    metalness: 0.12,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  const addBoxWithEdges = (parent, w, h, d, cx, cy, cz, mat, tileUV = false) => {
    const geom = new THREE.BoxGeometry(w, h, d);
    if (tileUV) scaleBoxUVs(geom, w, h, d);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(cx, cy, cz);
    mesh.renderOrder = 4;
    parent.add(mesh);

    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), edgeMat);
    edges.position.set(cx, cy, cz);
    edges.renderOrder = 5;
    parent.add(edges);
    return mesh;
  };

  // 1. Standing vertical brick/concrete wall (Z-shaped & side-swivel: stands flush left of shaft, stops just below UPPER_BOT = 3.22!)
  const verticalWall = new THREE.Group();
  verticalWall.name = 'verticalObstacleWall';
  addBoxWithEdges(verticalWall, 0.84, 4.56, 4.20, -0.48, 0.74, 0, brickMat, true);     // y ∈ [-1.54, +3.02]
  addBoxWithEdges(verticalWall, 0.92, 0.16, 4.32, -0.48, 3.10, 0, copingMat, false);   // top concrete cap y ∈ [3.02, 3.18]
  addBoxWithEdges(verticalWall, 1.02, 0.16, 4.40, -0.48, -1.62, 0, copingMat, false);  // ground plinth y ∈ [-1.70, -1.54]
  const vWallTag = createTextSprite('Obstacle Wall', {
    fontSize: 22,
    color: '#cbd5e1',
    bg: 'rgba(15, 23, 42, 0.84)',
    borderColor: 'rgba(100, 116, 139, 0.55)',
    scale: 0.0092,
    mono: false,
  });
  vWallTag.position.set(-0.48, -1.20, 2.26);
  verticalWall.add(vWallTag);
  grp.add(verticalWall);

  const verticalBox = {
    minX: -0.94,
    maxX: -0.02,
    minY: -1.70,
    maxY: 3.18,
    minZ: -2.16,
    maxZ: 2.16,
  };

  // 2. Horizontal concrete/brick barrier wall (C-shaped: slots strictly in the C-notch y ∈ [2.02, 3.14] between lower arm & upper inlet!)
  const horizontalWall = new THREE.Group();
  horizontalWall.name = 'horizontalObstacleWall';
  addBoxWithEdges(horizontalWall, 5.00, 0.92, 4.10, -2.56, 2.54, 0, brickMat, true);   // y ∈ [2.08, 3.00]
  addBoxWithEdges(horizontalWall, 5.08, 0.14, 4.20, -2.56, 3.07, 0, copingMat, false); // top concrete cap y ∈ [3.00, 3.14]
  addBoxWithEdges(horizontalWall, 5.08, 0.08, 4.16, -2.56, 2.06, 0, copingMat, false); // lower concrete soffit y ∈ [2.02, 2.10]
  const hWallTag = createTextSprite('Obstacle Wall', {
    fontSize: 22,
    color: '#cbd5e1',
    bg: 'rgba(15, 23, 42, 0.84)',
    borderColor: 'rgba(100, 116, 139, 0.55)',
    scale: 0.0092,
    mono: false,
  });
  hWallTag.position.set(-2.56, 2.58, 2.22);
  horizontalWall.add(hWallTag);
  grp.add(horizontalWall);

  const horizontalBox = {
    minX: -5.10,
    maxX: -0.02,
    minY: 2.02,
    maxY: 3.14,
    minZ: -2.10,
    maxZ: 2.10,
  };

  // 3. Faint red dashed "Blocked Line of Sight" stopping cleanly at the wall + crisp red ✕ stop marker
  const losGroup = new THREE.Group();
  const losLine = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    COLORS.blockedLos,
    0.22,
    0.16,
    0.72
  );
  losLine.renderOrder = 19;
  losGroup.add(losLine);

  const stopMarker = new THREE.Group();
  const barMat = new THREE.MeshBasicMaterial({
    color: COLORS.blockedLos,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const barGeom = new THREE.BoxGeometry(0.32, 0.055, 0.055);
  const barA = new THREE.Mesh(barGeom, barMat);
  barA.rotation.z = Math.PI / 4;
  const barB = new THREE.Mesh(barGeom, barMat);
  barB.rotation.z = -Math.PI / 4;
  const stopHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshBasicMaterial({
      color: COLORS.blockedLos,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  barA.renderOrder = 23;
  barB.renderOrder = 23;
  stopHalo.renderOrder = 22;
  stopMarker.add(stopHalo, barA, barB);
  losGroup.add(stopMarker);

  const losLabel = createTextSprite('Blocked Line of Sight', {
    fontSize: 22,
    color: '#fecaca',
    bg: 'rgba(69, 10, 10, 0.85)',
    borderColor: 'rgba(248, 113, 113, 0.72)',
    scale: 0.0092,
    mono: false,
  });
  losLabel.renderOrder = 25;
  losGroup.add(losLabel);
  grp.add(losGroup);

  return {
    group: grp,
    verticalWall,
    horizontalWall,
    verticalBox,
    horizontalBox,
    losGroup,
    losLine,
    stopMarker,
    losLabel,
  };
}

/**
 * Build a crisp normal vector indicator (dashed line + cone tip + floating label).
 */
function buildNormalHelper(colorHex, labelText) {
  const grp = new THREE.Group();
  const line = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    colorHex,
    0.18,
    0.12,
    0.92
  );
  line.renderOrder = 20;
  grp.add(line);

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.22, 12),
    new THREE.MeshBasicMaterial({ color: colorHex, toneMapped: false })
  );
  tip.renderOrder = 21;
  grp.add(tip);

  const tag = createTextSprite(labelText, {
    fontSize: 24,
    color: colorHex === COLORS.normal1 ? '#7dd3fc' : '#fde68a',
    bg: 'rgba(15, 23, 42, 0.82)',
    borderColor: colorHex === COLORS.normal1 ? 'rgba(125, 211, 252, 0.55)' : 'rgba(251, 191, 36, 0.55)',
    scale: 0.0098,
  });
  grp.add(tag);

  return { group: grp, line, tip, tag };
}

// ─── 3D Virtual Image Helpers (Exact Householder Reflection) ─────────
function reflectPointPlane(pt, planeCenter, planeNormal) {
  const rel = new THREE.Vector3().subVectors(pt, planeCenter);
  const dist = rel.dot(planeNormal);
  return pt.clone().addScaledVector(planeNormal, -2 * dist);
}

/**
 * Create a translucent ghost 'F' virtual image card whose 4 quad corners are updated
 * directly in world space from reflected Object F corners (zero winding/scale issues!).
 */
function buildVirtualFCard(labelText, tintHex, borderHex) {
  const grp = new THREE.Group();
  const cardTex = createObjectFCardTexture();

  // Dynamic quad geometry (TL, TR, BL, BR -> matches PlaneGeometry UV layout!)
  const geom = new THREE.PlaneGeometry(CARD_WIDTH, CARD_HEIGHT);
  const mat = new THREE.MeshBasicMaterial({
    map: cardTex,
    color: tintHex,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 10;
  grp.add(mesh);

  // Clean glowing outline loop (TL -> TR -> BR -> BL -> TL)
  const borderPos = new Float32Array(5 * 3);
  const borderGeom = new THREE.BufferGeometry();
  borderGeom.setAttribute('position', new THREE.BufferAttribute(borderPos, 3));
  const border = new THREE.Line(
    borderGeom,
    new THREE.LineBasicMaterial({ color: borderHex, transparent: true, opacity: 0.88 })
  );
  border.renderOrder = 11;
  grp.add(border);

  // Floating pill label
  const label = createTextSprite(labelText, {
    fontSize: 25,
    color: '#f8fafc',
    bg: 'rgba(15, 23, 42, 0.85)',
    borderColor: `#${borderHex.toString(16).padStart(6, '0')}`,
    scale: 0.0102,
    mono: false,
  });
  label.renderOrder = 22;
  grp.add(label);

  // 4 dashed virtual backward extension lines (Red, Blue, Green, Amber)
  const extColors = [COLORS.redRay, COLORS.blueRay, COLORS.greenRay, COLORS.amberRay];
  const extLines = extColors.map((c) => {
    const l = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), c, 0.16, 0.14, 0.44);
    l.renderOrder = 9;
    grp.add(l);
    return l;
  });

  // Update vertex positions from exact reflected corners: tl, tr, bl, br
  grp.setCorners = (tl, tr, bl, br, labelPos) => {
    const attr = geom.attributes.position;
    // Default PlaneGeometry vertex order: 0=TL, 1=TR, 2=BL, 3=BR
    attr.setXYZ(0, tl.x, tl.y, tl.z);
    attr.setXYZ(1, tr.x, tr.y, tr.z);
    attr.setXYZ(2, bl.x, bl.y, bl.z);
    attr.setXYZ(3, br.x, br.y, br.z);
    attr.needsUpdate = true;
    geom.computeBoundingSphere();

    const bp = borderGeom.attributes.position;
    bp.setXYZ(0, tl.x, tl.y, tl.z);
    bp.setXYZ(1, tr.x, tr.y, tr.z);
    bp.setXYZ(2, br.x, br.y, br.z);
    bp.setXYZ(3, bl.x, bl.y, bl.z);
    bp.setXYZ(4, tl.x, tl.y, tl.z);
    bp.needsUpdate = true;
    borderGeom.computeBoundingSphere();

    label.position.copy(labelPos);
  };

  grp.extLines = extLines;
  return grp;
}

function updateNormalHelper(helper, frame, visible) {
  helper.group.visible = visible;
  if (!visible) return;
  _tmpA.copy(frame.center).addScaledVector(frame.N, -0.35);
  _tmpB.copy(frame.center).addScaledVector(frame.N, NORMAL_LEN);
  helper.line.setEndpoints(_tmpA, _tmpB);
  helper.tip.position.copy(_tmpB);
  helper.tip.quaternion.setFromUnitVectors(_Y_AXIS, frame.N);
  helper.tag.position.copy(frame.center).addScaledVector(frame.N, NORMAL_LEN + 0.34);
}

// ─── Experiment Module Contract ──────────────────────────────────────
export default {
  id: 'periscope',
  title: 'Periscope (3D Mirror Reflection)',
  shortTitle: 'Periscope',
  formulaPreview: 'R = I − 2(I·N)N',
  hideOpticalBench: true,
  description:
    'Explore exact 3D vector reflection inside a translucent C-shaped or Z-shaped periscope. Compare how the red (top) and blue (bottom) rays from Object F swap vertically in C-shaped mode (inverted F) versus Z-shaped mode (upright F), and swivel Mirror 2 in 3D around the vertical shaft.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [-8.2, 8.4, 21.5],
    target3D: [2.6, 4.5, 0],
    view2D: 'side',
    orthoHeight: 14.8,
    target2D: [2.8, 4.6, 0],
  },
  defaultParams: {
    configPreset: 'cShape',
    reflectorType: 'mirrors',
    m1Tilt: 45,
    m2Tilt: -45,
    m2Yaw: 0,
    showTopBottomRays: true,
    showLeftRightRays: true,
    showVirtualImages: true,
    showNormals: true,
    showObstacle: false,
  },
  controls: [
    {
      key: 'configPreset',
      type: 'segmented',
      label: 'Periscope Shape',
      options: [
        { label: 'C-Shaped (Inverted)', value: 'cShape' },
        { label: 'Z-Shaped (Upright)', value: 'zShape' },
        { label: 'Custom', value: 'custom' },
      ],
    },
    {
      key: 'reflectorType',
      type: 'segmented',
      label: 'Reflector Type',
      options: [
        { label: 'Plane Mirrors', value: 'mirrors' },
        { label: '45° TIR Prisms', value: 'prisms' },
      ],
    },
    {
      key: 'm1Tilt',
      type: 'range',
      label: 'Mirror 1 Tilt θ₁',
      min: 15,
      max: 75,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      key: 'm2Tilt',
      type: 'range',
      label: 'Mirror 2 Tilt θ₂',
      min: -75,
      max: 75,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: '−45° = C-shaped (inverted) · +45° = Z-shaped (upright)',
    },
    {
      key: 'm2Yaw',
      type: 'range',
      label: 'Mirror 2 Swivel φ₂',
      min: -180,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Rotate lower mirror horizontally in 3D around Y-axis',
    },
    {
      key: 'showTopBottomRays',
      type: 'toggle',
      label: 'Show Top & Bottom Rays (Red / Blue)',
    },
    {
      key: 'showLeftRightRays',
      type: 'toggle',
      label: 'Show Left & Right Rays (Green / Amber)',
    },
    {
      key: 'showVirtualImages',
      type: 'toggle',
      label: 'Show Virtual Images (I₁ & I₂)',
      hint: 'Show intermediate image I₁ behind M₁ and final image I₂ behind M₂ with dashed extensions',
    },
    {
      key: 'showNormals',
      type: 'toggle',
      label: 'Show Surface Normals',
    },
    {
      key: 'showObstacle',
      type: 'toggle',
      label: 'Show Opaque Obstacle Wall',
      hint: 'Visualize viewing over a brick/concrete wall blocking direct line of sight',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'periscopeExperiment';
    scene.add(root);

    // 1. Clean studio lighting boost so glass edges, blue mirrors & white eye pop
    const keyLight = new THREE.DirectionalLight(0xf0f7ff, 1.35);
    keyLight.position.set(-7, 10, 9);
    root.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.55);
    fillLight.position.set(8, -2, 6);
    root.add(fillLight);

    // 2. Translucent wireframe housing (upper arm + vertical shaft + swiveling lower arm)
    const staticHousing = buildStaticHousing();
    root.add(staticHousing);

    const lowerArmPivot = buildLowerArmPivot();
    root.add(lowerArmPivot);

    // 3. Sky-blue glass plane mirrors M₁ & M₂ AND crystal-clear 45° TIR glass prisms P₁ & P₂
    const mirror1Mesh = buildMirrorGlass('mirror1');
    mirror1Mesh.position.copy(M1_POS);
    root.add(mirror1Mesh);

    const mirror2Mesh = buildMirrorGlass('mirror2');
    mirror2Mesh.position.copy(M2_POS);
    root.add(mirror2Mesh);

    const prism1Mesh = buildTirPrism('prism1');
    prism1Mesh.position.copy(M1_POS);
    prism1Mesh.visible = false;
    root.add(prism1Mesh);

    const prism2Mesh = buildTirPrism('prism2');
    prism2Mesh.position.copy(M2_POS);
    prism2Mesh.visible = false;
    root.add(prism2Mesh);

    // Crisp reflector labels right beside the panes / prisms
    const m1Label = createTextSprite('M₁', {
      fontSize: 30,
      color: '#e0f2fe',
      bg: 'rgba(12, 74, 110, 0.78)',
      borderColor: 'rgba(125, 211, 252, 0.72)',
      scale: 0.0115,
    });
    m1Label.position.set(SHAFT_RIGHT + 0.55, M1_Y + 0.95, 0.25);
    root.add(m1Label);

    const m2Label = createTextSprite('M₂', {
      fontSize: 30,
      color: '#e0f2fe',
      bg: 'rgba(12, 74, 110, 0.78)',
      borderColor: 'rgba(125, 211, 252, 0.72)',
      scale: 0.0115,
    });
    m2Label.position.set(SHAFT_RIGHT + 0.55, M2_Y - 0.95, 0.25);
    root.add(m2Label);

    const p1Label = createTextSprite('P₁ (45° TIR)', {
      fontSize: 24,
      color: '#a5f3fc',
      bg: 'rgba(8, 51, 68, 0.84)',
      borderColor: 'rgba(103, 232, 249, 0.75)',
      scale: 0.0102,
    });
    p1Label.position.set(SHAFT_RIGHT + 0.82, M1_Y + 0.95, 0.25);
    p1Label.visible = false;
    root.add(p1Label);

    const p2Label = createTextSprite('P₂ (45° TIR)', {
      fontSize: 24,
      color: '#a5f3fc',
      bg: 'rgba(8, 51, 68, 0.84)',
      borderColor: 'rgba(103, 232, 249, 0.75)',
      scale: 0.0102,
    });
    p2Label.position.set(SHAFT_RIGHT + 0.82, M2_Y - 0.95, 0.25);
    p2Label.visible = false;
    root.add(p2Label);

    // 4. White backlit Object 'F' card at (-3.8, 4.6, 0)
    const objectFCard = buildObjectFCard();
    root.add(objectFCard);

    // 5. Dual-pair ray bundles (Red/Blue = Top/Bottom of 'F', Green/Amber = Left/Right of 'F')
    const redBundle = buildRayBundle(COLORS.redRay, 'red');
    const blueBundle = buildRayBundle(COLORS.blueRay, 'blue');
    const greenBundle = buildRayBundle(COLORS.greenRay, 'green');
    const amberBundle = buildRayBundle(COLORS.amberRay, 'amber');
    root.add(redBundle.group, blueBundle.group, greenBundle.group, amberBundle.group);

    // Subtle (~4%) front-surface glass ghost rays (active in Plane Mirrors mode when Top/Bottom rays are ON)
    const redGhostBundle = buildGhostRayBundle(COLORS.redRay, 'red');
    const blueGhostBundle = buildGhostRayBundle(COLORS.blueRay, 'blue');
    root.add(redGhostBundle.group, blueGhostBundle.group);

    const ghostTag = createTextSprite('~4% glass ghost', {
      fontSize: 19,
      color: '#e2e8f0',
      bg: 'rgba(15, 23, 42, 0.80)',
      borderColor: 'rgba(148, 163, 184, 0.50)',
      scale: 0.0084,
      mono: false,
    });
    ghostTag.visible = false;
    root.add(ghostTag);

    // 6. Observer Eye (positioned dynamically in front of emergent rays)
    const observerEye = buildObserverEye();
    root.add(observerEye);

    // 7. Surface normal helpers (N₁, N₂)
    const normal1Helper = buildNormalHelper(COLORS.normal1, 'N₁');
    const normal2Helper = buildNormalHelper(COLORS.normal2, 'N₂');
    root.add(normal1Helper.group, normal2Helper.group);

    // 8. 3D Virtual Images I₁ (behind M₁) & I₂ (final image behind M₂)
    const virtualI1 = buildVirtualFCard('I₁ (behind M₁)', 0x7dd3fc, 0x38bdf8);
    const virtualI2 = buildVirtualFCard('I₂ (final image)', 0xfde68a, 0xfbbf24);
    root.add(virtualI1, virtualI2);

    // 9. Opaque dark concrete/brick obstacle wall + Blocked Line of Sight visual
    const obstacleSystem = buildObstacleSystem();
    root.add(obstacleSystem.group);

    // Dynamic alert tag for missed rays
    const missLabel = createTextSprite('Missed Mirror', {
      fontSize: 24,
      color: '#fecdd3',
      bg: 'rgba(136, 19, 55, 0.88)',
      borderColor: 'rgba(251, 113, 133, 0.75)',
      scale: 0.0102,
      mono: false,
    });
    missLabel.visible = false;
    root.add(missLabel);

    state = {
      root,
      ui,
      lowerArmPivot,
      mirror1Mesh,
      mirror2Mesh,
      prism1Mesh,
      prism2Mesh,
      m1Label,
      m2Label,
      p1Label,
      p2Label,
      redBundle,
      blueBundle,
      greenBundle,
      amberBundle,
      redGhostBundle,
      blueGhostBundle,
      ghostTag,
      observerEye,
      normal1Helper,
      normal2Helper,
      virtualI1,
      virtualI2,
      obstacleSystem,
      missLabel,
      lastPreset: 'cShape',
      isApplyingPreset: false,
    };
  },

  update(params) {
    if (!state) return;

    // ── Preset synchronization ───────────────────────────────────────
    const incomingPreset = String(params.configPreset ?? 'cShape');
    if (!state.isApplyingPreset && incomingPreset !== state.lastPreset) {
      state.lastPreset = incomingPreset;
      const spec = PRESETS[incomingPreset];
      if (spec && typeof state.ui.setParams === 'function') {
        state.isApplyingPreset = true;
        state.ui.setParams({ ...spec, configPreset: incomingPreset });
        state.isApplyingPreset = false;
        return;
      }
    } else if (!state.isApplyingPreset && incomingPreset !== 'custom') {
      const spec = PRESETS[incomingPreset];
      if (spec) {
        const drifted =
          Math.abs(Number(params.m1Tilt ?? spec.m1Tilt) - spec.m1Tilt) > 0.01 ||
          Math.abs(Number(params.m2Tilt ?? spec.m2Tilt) - spec.m2Tilt) > 0.01 ||
          Math.abs(Number(params.m2Yaw ?? spec.m2Yaw) - spec.m2Yaw) > 0.01;
        if (drifted && typeof state.ui.setParams === 'function') {
          state.lastPreset = 'custom';
          state.isApplyingPreset = true;
          state.ui.setParams({ configPreset: 'custom' });
          state.isApplyingPreset = false;
          return;
        }
      }
    }

    // ── Clamped parameters ───────────────────────────────────────────
    const reflectorType = params.reflectorType === 'prisms' ? 'prisms' : 'mirrors';
    const isPrisms = reflectorType === 'prisms';
    const m1Tilt = clamp(Number(params.m1Tilt ?? 45), 15, 75);
    const m2Tilt = clamp(Number(params.m2Tilt ?? -45), -75, 75);
    const m2Yaw = clamp(Number(params.m2Yaw ?? 0), -180, 180);
    const showTopBottomRays = params.showTopBottomRays !== false;
    const showLeftRightRays = params.showLeftRightRays !== false;
    const showVirtualImages = params.showVirtualImages !== false;
    const showNormals = Boolean(params.showNormals ?? true);
    const showObstacle = Boolean(params.showObstacle ?? false);

    // ── Exact 3D mirror / TIR prism frames & orientation ─────────────
    const m1Frame = getMirror1Frame(m1Tilt);
    const m2Frame = getMirror2Frame(m2Tilt, m2Yaw);
    orientObjectToFrame(state.mirror1Mesh, m1Frame);
    orientObjectToFrame(state.mirror2Mesh, m2Frame);
    orientObjectToFrame(state.prism1Mesh, m1Frame);
    orientObjectToFrame(state.prism2Mesh, m2Frame);

    state.mirror1Mesh.visible = !isPrisms;
    state.mirror2Mesh.visible = !isPrisms;
    state.prism1Mesh.visible = isPrisms;
    state.prism2Mesh.visible = isPrisms;
    state.m1Label.visible = !isPrisms;
    state.m2Label.visible = !isPrisms;
    state.p1Label.visible = isPrisms;
    state.p2Label.visible = isPrisms;

    // ── Dynamic lower arm rotation around +Y ─────────────────────────
    // Local arm points along -X (C-shaped). Smoothly flips by π across θ₂ ∈ [-10°, +10°]
    // to point along +X (Z-shaped), then swivels around +Y by m2Yaw!
    const flipBlend = smoothstep(-10, 10, m2Tilt);
    const armAngle = degToRad(m2Yaw) + flipBlend * Math.PI;
    state.lowerArmPivot.rotation.y = armAngle;

    // ── Surface normal helpers ───────────────────────────────────────
    updateNormalHelper(state.normal1Helper, m1Frame, showNormals);
    updateNormalHelper(state.normal2Helper, m2Frame, showNormals);

    // ── Exact 3D ray tracing from Top (red), Bottom (blue), Left (green) & Right (amber) of 'F' ──
    const redRes = traceRay3D(RAY_RED_Y, m1Frame, m2Frame, 0);
    const blueRes = traceRay3D(RAY_BLUE_Y, m1Frame, m2Frame, 0);
    const greenRes = traceRay3D(M1_Y, m1Frame, m2Frame, +RAY_OFFSET_Z);
    const amberRes = traceRay3D(M1_Y, m1Frame, m2Frame, -RAY_OFFSET_Z);

    const redHit = redRes.status === 'ok';
    const blueHit = blueRes.status === 'ok';
    const greenHit = greenRes.status === 'ok';
    const amberHit = amberRes.status === 'ok';
    const bothHit = redHit && blueHit;
    const hitCount = (redHit ? 1 : 0) + (blueHit ? 1 : 0);

    // ── Observer Eye placement in front of emergent rays ────────────
    let eyePupilPos = null;
    if (bothHit) {
      _tmpC.addVectors(redRes.end3, blueRes.end3).multiplyScalar(0.5); // midpoint
      _tmpD.addVectors(redRes.d3, blueRes.d3).normalize();            // mean exit dir
      _tmpE.copy(_tmpC).addScaledVector(_tmpD, EYE_OFFSET_DIST);      // eyeball center

      state.observerEye.visible = true;
      state.observerEye.position.copy(_tmpE);

      // Rotate eye so local +X faces opposite to mean exit ray (looking back into periscope)
      _tmpF.copy(_tmpD).negate();
      state.observerEye.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), _tmpF);

      // Iris/pupil world position for subtle converging sightlines
      eyePupilPos = _tmpE.clone().addScaledVector(_tmpF, 0.44);
    } else if (redHit || blueHit) {
      const okRes = redHit ? redRes : blueRes;
      _tmpD.copy(okRes.d3).normalize();
      _tmpE.copy(okRes.end3).addScaledVector(_tmpD, EYE_OFFSET_DIST);
      state.observerEye.visible = true;
      state.observerEye.position.copy(_tmpE);
      _tmpF.copy(_tmpD).negate();
      state.observerEye.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), _tmpF);
      eyePupilPos = _tmpE.clone().addScaledVector(_tmpF, 0.44);
    } else {
      state.observerEye.visible = false;
    }

    // Apply ray visuals respecting Top/Bottom and Left/Right toggles
    state.redBundle.group.visible = showTopBottomRays;
    state.blueBundle.group.visible = showTopBottomRays;
    state.greenBundle.group.visible = showLeftRightRays;
    state.amberBundle.group.visible = showLeftRightRays;

    applyRayBundle(state.redBundle, redRes, eyePupilPos);
    applyRayBundle(state.blueBundle, blueRes, eyePupilPos);
    applyRayBundle(state.greenBundle, greenRes, eyePupilPos);
    applyRayBundle(state.amberBundle, amberRes, eyePupilPos);

    // Subtle (~4%) thick-glass front-surface ghost reflection rays (Plane Mirrors mode + Top/Bottom ON)
    const showGhosts = !isPrisms && showTopBottomRays;
    if (showGhosts) {
      const redGhostRes = traceGhostRay3D(RAY_RED_Y, m1Frame, m2Frame, 0);
      const blueGhostRes = traceGhostRay3D(RAY_BLUE_Y, m1Frame, m2Frame, 0);
      applyGhostRayBundle(state.redGhostBundle, redGhostRes, eyePupilPos, true);
      applyGhostRayBundle(state.blueGhostBundle, blueGhostRes, eyePupilPos, true);
      if (blueGhostRes.status === 'ok') {
        state.ghostTag.visible = true;
        state.ghostTag.position.set(
          (blueGhostRes.hit1.x + blueGhostRes.hit2.x) * 0.5,
          (blueGhostRes.hit1.y + blueGhostRes.hit2.y) * 0.5 + 0.55,
          0.35
        );
      } else {
        state.ghostTag.visible = false;
      }
    } else {
      applyGhostRayBundle(state.redGhostBundle, null, null, false);
      applyGhostRayBundle(state.blueGhostBundle, null, null, false);
      state.ghostTag.visible = false;
    }

    // ── Opaque Concrete/Brick Obstacle Wall + Blocked Line of Sight ──
    const obs = state.obstacleSystem;
    obs.group.visible = showObstacle;
    if (showObstacle) {
      // Lower arm world X direction: -cos(armAngle) (>= 0 in Z-shape & side-swivel, < 0 in C-shape)
      const armDirX = -Math.cos(armAngle);
      const useVerticalWall = armDirX >= -0.02;
      obs.verticalWall.visible = useVerticalWall;
      obs.horizontalWall.visible = !useVerticalWall;

      if (eyePupilPos) {
        const activeBox = useVerticalWall ? obs.verticalBox : obs.horizontalBox;
        // Aim from Observer Eye directly into Object 'F' stem (strictly on the 'F' card!)
        const targetPt = new THREE.Vector3(OBJECT_X, 4.05, 0);
        const losVec = new THREE.Vector3().subVectors(targetPt, eyePupilPos);
        const losDist = losVec.length();
        const losDir = losVec.clone().normalize();
        const hitPt = intersectRayAABB(eyePupilPos, losDir, activeBox, losDist);

        if (hitPt) {
          obs.losGroup.visible = true;
          obs.losLine.setEndpoints(eyePupilPos, hitPt);
          // Offset stop ✕ slightly toward Eye so it sits crisp on the wall face without z-fighting
          obs.stopMarker.position.copy(hitPt).addScaledVector(losDir, -0.05);

          const mid = new THREE.Vector3().addVectors(eyePupilPos, hitPt).multiplyScalar(0.5);
          if (useVerticalWall) {
            obs.losLabel.position.set(mid.x, mid.y + 0.46, mid.z + 0.28);
          } else {
            obs.losLabel.position.set(mid.x - 1.48, mid.y + 0.08, mid.z + 0.22);
          }
        } else {
          obs.losGroup.visible = false;
        }
      } else {
        obs.losGroup.visible = false;
      }
    }

    // ── Exact 3D Virtual Images I₁ (reflected by M₁) & I₂ (reflected by M₂) ──
    // Object 'F' card corners matching facePlus (rotation.y = +π/2: u=0 at +Z, u=1 at -Z)
    const hw = CARD_WIDTH / 2;
    const hh = CARD_HEIGHT / 2;
    const objTL = new THREE.Vector3(OBJECT_X, M1_Y + hh, +hw);
    const objTR = new THREE.Vector3(OBJECT_X, M1_Y + hh, -hw);
    const objBL = new THREE.Vector3(OBJECT_X, M1_Y - hh, +hw);
    const objBR = new THREE.Vector3(OBJECT_X, M1_Y - hh, -hw);
    const objLabelRef = new THREE.Vector3(OBJECT_X, M1_Y + hh + 0.52, 0);

    // Reflect across Mirror 1 -> I₁
    const i1TL = reflectPointPlane(objTL, m1Frame.center, m1Frame.N);
    const i1TR = reflectPointPlane(objTR, m1Frame.center, m1Frame.N);
    const i1BL = reflectPointPlane(objBL, m1Frame.center, m1Frame.N);
    const i1BR = reflectPointPlane(objBR, m1Frame.center, m1Frame.N);
    const i1LabelPos = reflectPointPlane(objLabelRef, m1Frame.center, m1Frame.N);

    // Reflect I₁ across Mirror 2 -> I₂ (final image seen by Observer Eye!)
    const i2TL = reflectPointPlane(i1TL, m2Frame.center, m2Frame.N);
    const i2TR = reflectPointPlane(i1TR, m2Frame.center, m2Frame.N);
    const i2BL = reflectPointPlane(i1BL, m2Frame.center, m2Frame.N);
    const i2BR = reflectPointPlane(i1BR, m2Frame.center, m2Frame.N);
    const i2LabelPos = reflectPointPlane(i1LabelPos, m2Frame.center, m2Frame.N);

    // Put labels nicely above each virtual card center
    const i1Mid = new THREE.Vector3().add(i1TL).add(i1TR).add(i1BL).add(i1BR).multiplyScalar(0.25);
    const i2Mid = new THREE.Vector3().add(i2TL).add(i2TR).add(i2BL).add(i2BR).multiplyScalar(0.25);
    state.virtualI1.visible = showVirtualImages;
    state.virtualI2.visible = showVirtualImages;
    if (showVirtualImages) {
      state.virtualI1.setCorners(i1TL, i1TR, i1BL, i1BR, new THREE.Vector3(i1Mid.x, Math.max(i1TL.y, i1TR.y, i1BL.y, i1BR.y) + 0.45, i1Mid.z));
      state.virtualI2.setCorners(i2TL, i2TR, i2BL, i2BR, new THREE.Vector3(i2Mid.x, Math.max(i2TL.y, i2TR.y, i2BL.y, i2BR.y) + 0.45, i2Mid.z));
      // Keep labelPos refs lint-clean
      void i1LabelPos;
      void i2LabelPos;

      // Dashed virtual backward extensions from mirror bounce points to exact reflected anchor dots!
      const raySets = [
        { res: redRes, vis: showTopBottomRays },
        { res: blueRes, vis: showTopBottomRays },
        { res: greenRes, vis: showLeftRightRays },
        { res: amberRes, vis: showLeftRightRays },
      ];
      raySets.forEach(({ res, vis }, idx) => {
        const l1 = state.virtualI1.extLines[idx];
        const l2 = state.virtualI2.extLines[idx];
        if (vis && res.hit1) {
          const pI1 = reflectPointPlane(res.origin, m1Frame.center, m1Frame.N);
          l1.visible = true;
          l1.setEndpoints(res.hit1, pI1);
        } else {
          l1.visible = false;
        }
        if (vis && res.hit2) {
          const pI1 = reflectPointPlane(res.origin, m1Frame.center, m1Frame.N);
          const pI2 = reflectPointPlane(pI1, m2Frame.center, m2Frame.N);
          l2.visible = true;
          l2.setEndpoints(res.hit2, pI2);
        } else {
          l2.visible = false;
        }
      });
    }

    // Missed-mirror floating alert tag
    if (!bothHit) {
      const missRes = !redHit ? redRes : blueRes;
      const missPos = missRes.status === 'miss1' ? missRes.end1 : missRes.end2;
      state.missLabel.visible = true;
      state.missLabel.position.set(missPos.x, missPos.y + 0.52, missPos.z + 0.15);
    } else {
      state.missLabel.visible = false;
    }

    // ── Image orientation & vertical deviation metrics ───────────────
    const meanElevDeg = bothHit
      ? (redRes.elevDeg + blueRes.elevDeg) * 0.5
      : redHit
        ? redRes.elevDeg
        : blueHit
          ? blueRes.elevDeg
          : null;

    const redBelowBlue = bothHit && redRes.end3.y < blueRes.end3.y - 0.05;
    const redAboveBlue = bothHit && redRes.end3.y > blueRes.end3.y + 0.05;

    let badge;
    let imageLabel = 'Missing';
    let imageTone = 'rose';
    let note;

    if (!bothHit) {
      badge = { text: 'Missed Mirror', tone: 'alert' };
      imageLabel = hitCount === 1 ? 'Partial' : 'Missing';
      note =
        hitCount === 0
          ? 'Both rays missed a mirror. Keep θ₁ near 45° so light reflects down the vertical shaft onto M₂.'
          : 'One edge ray from Object F clipped outside the mirror bounds. Adjust θ₁ or θ₂ closer to ±45°.';
    } else if (redBelowBlue) {
      badge = { text: 'C-Shaped (Inverted F)', tone: 'warn' };
      imageLabel = 'Inverted F';
      imageTone = 'amber';
      note =
        'Because M₁ and M₂ face opposite horizontal sides (θ₂ < 0), the BLUE ray (bottom of F) emerges ABOVE the RED ray (top of F) — producing an upside-down inverted F!';
    } else if (redAboveBlue) {
      badge = { text: 'Z-Shaped (Upright F)', tone: 'good' };
      imageLabel = 'Upright F';
      imageTone = 'emerald';
      note =
        'With M₁ and M₂ parallel (Z-shaped, θ₂ > 0), the RED ray (top of F) remains ABOVE the BLUE ray (bottom of F) — preserving an upright F!';
    } else {
      badge = { text: 'Custom Angle', tone: 'info' };
      imageLabel = 'Overlapped';
      imageTone = 'accent';
      note = 'Both rays emerge nearly at the same height. Tilt M₂ toward −45° (C-shaped) or +45° (Z-shaped).';
    }

    const devText =
      meanElevDeg !== null
        ? `${meanElevDeg >= 0 ? '+' : ''}${meanElevDeg.toFixed(1)}°`
        : '—';

    // Append concise practical-optics explanation for Reflector Type & Obstacle Wall
    const incRef = redHit ? redRes.inc1 : blueHit ? blueRes.inc1 : Math.abs(90 - m1Tilt);
    const tirNote =
      incRef >= TIR_CRITICAL_DEG - 0.1
        ? ` 45° glass prisms reflect via 100% Total Internal Reflection (i = ${incRef.toFixed(1)}° > θc ≈ ${TIR_CRITICAL_DEG.toFixed(1)}°) — zero ghosting and zero silver tarnish.`
        : ` At i = ${incRef.toFixed(1)}° < θc (${TIR_CRITICAL_DEG.toFixed(1)}°), crown glass drops below the TIR limit; keep tilts near ±45° for 100% TIR.`;
    const mirrorNote =
      ' Plane mirrors reflect ~96% at the silvered back and ~4% at the front glass cover, producing faint offset ghost rays.';
    const obstacleNote = showObstacle
      ? ' Direct line of sight is blocked by the opaque wall — the periscope peeks right over it.'
      : '';
    note = `${note}${isPrisms ? tirNote : mirrorNote}${obstacleNote}`;

    // ── Exact 3D ray tracing through Observer Eye perpendicular plane ──
    // Compute exact continuous 2D basis (ux, uy) = Left->Right, (vx, vy) = Top->Bottom
    // in the Observer's retina coordinate frame (eyeRight = lookDir × eyeUp, eyeDown = -eyeUp)!
    let hFlipped = false;
    let imageBasis = null;
    let rotDeg = 0;
    let usePureRot = false;
    if (bothHit) {
      const meanDir = _tmpD.addVectors(redRes.d3, blueRes.d3).normalize();
      const lookDir = meanDir.clone().negate();
      // Construct orthonormal Observer view frame (eyeRight, eyeUp)
      let worldUp = new THREE.Vector3(0, 1, 0);
      if (Math.abs(lookDir.dot(worldUp)) > 0.96) worldUp = new THREE.Vector3(0, 0, -1);
      const eyeRight = new THREE.Vector3().crossVectors(lookDir, worldUp).normalize();
      const eyeUp = new THREE.Vector3().crossVectors(eyeRight, lookDir).normalize();
      const eyeDown = eyeUp.clone().negate(); // canvas +y points downward

      // Project arrival vector onto the perpendicular view plane to avoid foreshortening skew
      const projPerp = (v) => v.clone().addScaledVector(meanDir, -v.dot(meanDir));
      const tbDir = projPerp(new THREE.Vector3().subVectors(blueRes.end3, redRes.end3)); // Top -> Bottom
      const tbNorm = tbDir.lengthSq() > 1e-6 ? tbDir.normalize() : eyeDown.clone();

      let vx = tbNorm.dot(eyeRight);
      let vy = tbNorm.dot(eyeDown);

      // Left -> Right vector (from Green/Amber rays when hitting, or perpendicular fallback)
      let ux = vy;
      let uy = -vx;
      if (greenHit && amberHit) {
        const lrDir = projPerp(new THREE.Vector3().subVectors(amberRes.end3, greenRes.end3));
        if (lrDir.lengthSq() > 1e-6) {
          lrDir.normalize();
          ux = lrDir.dot(eyeRight);
          uy = lrDir.dot(eyeDown);
          hFlipped = ux < 0;
        }
      }

      // Compute continuous rotation angle of Left->Right vector relative to upright (+1, 0)
      rotDeg = Math.round(radToDeg(Math.atan2(uy, ux)) * 10) / 10;
      const normRot = ((rotDeg % 360) + 360) % 360;
      imageBasis = { ux, uy, vx, vy, rotDeg: normRot };
      usePureRot = true;
    }

    // ── Image Preview Window ─────────────────────────────────────────
    if (typeof state.ui.setImagePreview === 'function') {
      const previewInfo = {
        missed: !bothHit,
        inverted: redBelowBlue,
        hFlipped,
        basis: imageBasis,
        elevDeg: meanElevDeg ?? 0,
        isPrisms,
      };
      const rotDisplay = imageBasis ? `${Math.round(imageBasis.rotDeg)}°` : '—';
      let previewBadge = `Rotated ${rotDisplay}`;
      let previewTone = 'infinity';
      let previewCaption =
        usePureRot && Math.abs(m2Yaw) > 3
          ? `Swivelling M₂ by φ₂ = ${m2Yaw}° rotates the observed 'F' image continuously (current rotation: ${rotDisplay}).`
          : redBelowBlue
            ? 'C-shaped periscope flips BOTH top↔bottom AND left↔right — a true 180° rotated F!'
            : 'Z-shaped periscope keeps RED (top) above BLUE (bottom) and LEFT on left — true upright F!';

      if (!bothHit) {
        previewBadge = 'Missed Mirror';
        previewTone = 'real';
        previewCaption = 'One or both rays from Object F fail to hit M₁ or M₂.';
      } else {
        if (redAboveBlue && Math.abs(imageBasis?.rotDeg ?? 0) < 10) {
          previewBadge = 'Upright · 0°';
          previewTone = '';
        } else if (redBelowBlue && Math.abs((imageBasis?.rotDeg ?? 180) - 180) < 10) {
          previewBadge = '180° Rotated · C-Shape';
          previewTone = 'infinity';
        }
        previewCaption += isPrisms
          ? ' 45° TIR prisms give 100% reflection with zero ghosting.'
          : ' Faint offset double-image shows ~4% front-glass ghost reflection.';
      }

      state.ui.setImagePreview({
        title: "Observer Eye 'F' View",
        badge: previewBadge,
        badgeTone: previewTone,
        caption: previewCaption,
        draw: (ctx, w, h) => drawEyePreview(ctx, w, h, previewInfo),
      });
    }

    // ── Lab Graph: Output Elevation Δθ (°) vs M₂ Tilt θ₂ (−75° to +75°) ──
    if (typeof state.ui.setGraph === 'function') {
      const pts = [];
      for (let t2 = -75; t2 <= 75; t2 += 1.5) {
        const el = computeExitElevationDeg(m1Tilt, t2, m2Yaw);
        if (el !== null) pts.push({ x: t2, y: el });
      }
      const cCross = -m1Tilt;            // exact C-shaped horizontal crossing at θ₂ = −θ₁
      const zCross = 90 - m1Tilt;          // exact Z-shaped horizontal crossing (equals +θ₁ when θ₁ = 45°)
      const curY = meanElevDeg ?? computeExitElevationDeg(m1Tilt, m2Tilt, m2Yaw) ?? 0;

      const guides = [
        {
          y: 0,
          color: 'rgba(148, 163, 184, 0.55)',
          dash: [4, 3],
          label: 'Horizontal (Δθ = 0°)',
        },
      ];
      if (cCross >= -75 && cCross <= 75) {
        guides.push({
          x: cCross,
          color: 'rgba(251, 191, 36, 0.72)',
          dash: [3, 3],
          label: `C (−θ₁ = ${cCross.toFixed(0)}°)`,
        });
      }
      if (zCross >= -75 && zCross <= 75) {
        guides.push({
          x: zCross,
          color: 'rgba(52, 211, 153, 0.72)',
          dash: [3, 3],
          label: Math.abs(zCross - m1Tilt) < 0.5
            ? `Z (+θ₁ = +${zCross.toFixed(0)}°)`
            : `Z (${zCross >= 0 ? '+' : ''}${zCross.toFixed(0)}°)`,
        });
      }

      state.ui.setGraph({
        title: 'Output Elevation Δθ vs M₂ Tilt θ₂',
        subtitle: `Exact 3D reflection at θ₁ = ${m1Tilt.toFixed(0)}°, φ₂ = ${m2Yaw.toFixed(0)}°`,
        xLabel: 'Mirror 2 Tilt θ₂ (°)',
        yLabel: 'Output Elevation Δθ (°)',
        xMin: -75,
        xMax: 75,
        yMin: -90,
        yMax: 90,
        xTicks: 6,
        yTicks: 6,
        formatX: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}°`,
        formatY: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}°`,
        guides,
        series: [{ points: pts, color: '#38bdf8', width: 2.2 }],
        currentPoint: {
          x: m2Tilt,
          y: curY,
          color: !bothHit ? '#fb7185' : redBelowBlue ? '#fbbf24' : '#34d399',
        },
        badgeText: `θ₁ = ${m1Tilt.toFixed(0)}° | φ₂ = ${m2Yaw.toFixed(0)}°`,
      });
    }

    // ── HUD Readout ──────────────────────────────────────────────────
    state.ui.setHUD({
      formulaLatex: '\\mathbf{R} = \\mathbf{I} - 2(\\mathbf{I}\\cdot\\mathbf{N})\\mathbf{N}',
      formulaText: 'R = I − 2(I · N)N',
      badge,
      metrics: [
        { label: 'M₁ θ₁', value: `${m1Tilt.toFixed(0)}°`, tone: 'accent' },
        { label: 'M₂ θ₂', value: `${m2Tilt > 0 ? '+' : ''}${m2Tilt.toFixed(0)}°`, tone: m2Tilt < 0 ? 'amber' : 'emerald' },
        { label: 'Swivel φ₂', value: `${m2Yaw > 0 ? '+' : ''}${m2Yaw.toFixed(0)}°` },
        {
          label: 'Reflector',
          value: isPrisms ? '45° TIR (100%)' : 'Mirror (~4% ghost)',
          tone: isPrisms ? 'emerald' : 'accent',
        },
        {
          label: 'Vertical Dev',
          value: devText,
          tone: !bothHit ? 'rose' : Math.abs(meanElevDeg ?? 0) < 1.0 ? 'emerald' : 'amber',
        },
        { label: 'Image', value: imageLabel, tone: imageTone },
        { label: 'Rays Hit', value: `${hitCount}/2`, tone: bothHit ? 'emerald' : 'rose' },
      ],
      note,
    });
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
