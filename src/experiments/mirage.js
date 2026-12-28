import * as THREE from 'three';
import {
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
  snellRefract,
} from '../utils/opticsMath.js';

// ─── Scene Geometry Constants (XY Side Plane, z = 0) ─────────────────
const SCENE_X_MIN = -7.5;
const SCENE_X_MAX = 7.5;
const ATMO_HEIGHT = 4.8;
const GROUND_Y = 0.0;
const RAY_Z = 0.08;

const SLAB_COUNT = 5;
const SLAB_DY = 0.72; // 5 discrete air slabs spanning y ∈ [0, 3.6 m]
const SLAB_TOP = SLAB_COUNT * SLAB_DY; // 3.60 m
const SUBSCRIPTS = ['₁', '₂', '₃', '₄', '₅'];

const OBJ_X = -6.6;
const EYE_X = 6.6;
const N_BASE = 1.0003;
const MAX_DELTA_N_SCALE = 55; // (n - n_min) * 1000 graph X-axis ceiling
const PHOTON_COUNT = 5;

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M1.8 12.6 Q5.2 11.4 9 12.6 T16.2 12.6" stroke-opacity="0.7" />
  <path d="M2.2 14.8 Q5.8 13.8 9.2 14.8 T15.8 14.8" stroke-opacity="0.45" />
  <path d="M2.5 7.4 Q9 13.2 15.5 6.8" />
  <path d="M2.8 10.6 L15.5 6.8" stroke-dasharray="1.8 1.6" stroke-opacity="0.65" />
  <circle cx="9" cy="9.9" r="1.2" fill="currentColor" stroke="none" />
</svg>`;

const COLORS = Object.freeze({
  inferiorRay: 0xfbbf24,
  inferiorCore: 0xfffbeb,
  superiorRay: 0x38bdf8,
  superiorCore: 0xf0f9ff,
  groundHitRay: 0xfb7185,
  directRef: 0x94a3b8,
  virtualExt: 0xfde68a,
  virtualExtSup: 0x7dd3fc,
  turnDot: 0xf59e0b,
  turnDotSup: 0x22d3ee,
  good: 0x34d399,
});

// Reusable scratch math objects (zero per-frame GC allocations in tick)
const _vPos = new THREE.Vector3();
const _vTan = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _qRot = new THREE.Quaternion();

// ─── Module State ────────────────────────────────────────────────────
let state = null;

// ─── Optical Physics Model (Exact Continuous RK4 Eikonal Solver) ─────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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

/**
 * Pick an ideal turning launchAngle (0.2° quantized) when switching between Inferior & Superior
 * so students immediately see a centered, dramatic U-bend mirage curve in either mode.
 */
function chooseIdealLaunchAngle(mirageType, tempDelta, eyeY, atmoModel = 'continuous') {
  const isInferior = mirageType === 'inferior';
  const sign = isInferior ? -1 : 1;
  let bestAngle = isInferior ? -7.0 : 4.6;
  let bestScore = Infinity;

  for (let mag = 1.6; mag <= 9.6; mag += 0.2) {
    const a = Number((sign * mag).toFixed(1));
    const tr =
      atmoModel === 'discrete'
        ? traceDiscreteMirageRay(mirageType, a, tempDelta, eyeY)
        : traceMirageRay(mirageType, a, tempDelta, eyeY);
    if (tr.status === 'mirage' && tr.turned && tr.turnPoint) {
      const centerErr = Math.abs(tr.turnPoint.x);
      const bendDepth = isInferior
        ? Math.min(eyeY - tr.turnPoint.y, tr.endY - tr.turnPoint.y)
        : Math.min(tr.turnPoint.y - eyeY, tr.turnPoint.y - tr.endY);
      const hitBonus = atmoModel === 'discrete' && Array.isArray(tr.hits) ? tr.hits.length * 0.55 : 0;
      const score = centerErr - bendDepth * 1.4 - hitBonus;
      if (score < bestScore) {
        bestScore = score;
        bestAngle = a;
      }
    }
  }
  return bestAngle;
}

// ─── Discrete 5-Layer Slab Model (HKDSE Step-by-Step Snell + TIR) ────
function buildDiscreteSlabs(profile) {
  const slabs = [];
  for (let k = 0; k < SLAB_COUNT; k += 1) {
    const yBottom = k * SLAB_DY;
    const yTop = (k + 1) * SLAB_DY;
    const yMid = (k + 0.5) * SLAB_DY;
    const n = profile.nOfY(yMid);
    // Label rank 1..5 in optically denser → rarer order (n₁ > n₂ > n₃ > n₄ > n₅)
    const rank = profile.isInferior ? SLAB_COUNT - k : k + 1;
    slabs.push({
      k,
      rank,
      label: `n${SUBSCRIPTS[rank - 1]}`,
      yBottom,
      yTop,
      yMid,
      n,
    });
  }
  return slabs;
}

/**
 * Exact piecewise-straight discrete Snell's Law ray trace through 5 constant-index air slabs
 * spanning y ∈ [0, 3.6 m] (Δy = 0.72 m each), applying snellRefract at every horizontal boundary.
 */
function traceDiscreteMirageRay(mirageType, launchDeg, tempDelta, eyeY) {
  const profile = buildIndexProfile(mirageType, tempDelta);
  const slabs = buildDiscreteSlabs(profile);

  const alpha0 = degToRad(launchDeg);
  let x = EYE_X;
  let y = clamp(eyeY, 0.08, ATMO_HEIGHT - 0.08);
  let dir = new THREE.Vector3(-Math.cos(alpha0), Math.sin(alpha0), 0).normalize();

  // Determine initial constant-index slab (air above SLAB_TOP = 3.6 m matches top slab n)
  let slabIdx;
  if (y >= SLAB_TOP - 1e-6) {
    slabIdx = SLAB_COUNT - 1;
  } else {
    const rawIdx = y / SLAB_DY;
    const nearest = Math.round(rawIdx);
    if (Math.abs(rawIdx - nearest) < 1e-6) {
      slabIdx = clamp(dir.y < 0 ? nearest - 1 : nearest, 0, SLAB_COUNT - 1);
    } else {
      slabIdx = clamp(Math.floor(rawIdx), 0, SLAB_COUNT - 1);
    }
  }

  const n0 = slabs[slabIdx].n;
  const C = n0 * Math.cos(alpha0);

  const points = [new THREE.Vector3(x, y, RAY_Z)];
  const hits = [];
  let turned = false;
  let turnPoint = null;
  let tirBoundaryIndex = -1;
  let status = 'direct';
  let minY = y;
  let maxY = y;

  for (let iter = 0; iter < 40 && x > OBJ_X + 1e-6; iter += 1) {
    const goingDown = dir.y < -1e-7;
    const goingUp = dir.y > 1e-7;

    // Perfectly horizontal segment goes straight to OBJ_X
    if (!goingDown && !goingUp) {
      x = OBJ_X;
      points.push(new THREE.Vector3(x, y, RAY_Z));
      break;
    }

    let nextY;
    let nextSlab;
    let boundaryIndex = -1; // 0..4 for y = 0.72, 1.44, 2.16, 2.88, 3.60

    if (goingDown) {
      if (slabIdx === 0) {
        nextY = 0.02;
        nextSlab = -1; // Ground absorption
      } else {
        nextY = slabIdx * SLAB_DY;
        nextSlab = slabIdx - 1;
        boundaryIndex = slabIdx - 1;
      }
    } else if (slabIdx >= SLAB_COUNT - 1) {
      nextY = ATMO_HEIGHT;
      nextSlab = SLAB_COUNT; // Upper atmosphere exit
    } else {
      nextY = (slabIdx + 1) * SLAB_DY;
      nextSlab = slabIdx + 1;
      boundaryIndex = slabIdx;
    }

    const tBoundary = (nextY - y) / dir.y;
    const tObj = (OBJ_X - x) / dir.x;

    // Reaches distant object plane x = OBJ_X before hitting the next horizontal boundary
    if (tObj <= tBoundary + 1e-6) {
      y += dir.y * tObj;
      x = OBJ_X;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      points.push(new THREE.Vector3(x, y, RAY_Z));
      break;
    }

    // Advance straight across the current constant-index slab to the boundary hit point
    x += dir.x * tBoundary;
    y = nextY;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    points.push(new THREE.Vector3(x, y, RAY_Z));

    if (nextSlab < 0) {
      status = 'ground';
      break;
    }
    if (nextSlab >= SLAB_COUNT) {
      status = 'sky';
      break;
    }

    const nCurr = slabs[slabIdx].n;
    const nNext = slabs[nextSlab].n;
    const normal = new THREE.Vector3(0, goingDown ? 1 : -1, 0);
    const res = snellRefract(dir, normal, nCurr, nNext);

    // Direction vectors leaving the hit point along the right (eye) and left (object) ray segments
    const rightDir = dir.clone().negate().normalize();

    if (res.tir) {
      const leftDir = res.reflected.clone().normalize();
      hits.push({
        x,
        y,
        type: 'tir',
        boundaryIndex,
        thetaInRad: res.theta1,
        thetaOutRad: res.theta1,
        thetaDenseRad: res.theta1,
        thetaRareRad: res.theta1,
        criticalRad: res.criticalAngle,
        nFrom: nCurr,
        nTo: nNext,
        slabFrom: slabIdx,
        slabTo: nextSlab,
        leftDir,
        rightDir,
      });
      if (!turned) {
        turned = true;
        turnPoint = new THREE.Vector3(x, y, RAY_Z);
        tirBoundaryIndex = boundaryIndex;
      }
      dir = leftDir;
      // Ray stays inside slabIdx after reflecting cleanly off the horizontal boundary
    } else {
      const leftDir = res.refracted.clone().normalize();
      hits.push({
        x,
        y,
        type: 'refract',
        boundaryIndex,
        thetaInRad: res.theta1,
        thetaOutRad: res.theta2,
        thetaDenseRad: Math.min(res.theta1, res.theta2),
        thetaRareRad: Math.max(res.theta1, res.theta2),
        criticalRad: res.criticalAngle,
        nFrom: nCurr,
        nTo: nNext,
        slabFrom: slabIdx,
        slabTo: nextSlab,
        leftDir,
        rightDir,
      });
      dir = leftDir;
      slabIdx = nextSlab;
    }
  }

  if (status !== 'ground' && status !== 'sky') {
    status = turned ? 'mirage' : 'direct';
  }

  // Annotate hits in physical light travel order (Left/Object -> Right/Eye) with θ₁ < θ₂ < ... → TIR
  const physicalHits = [...hits].reverse();
  const tirIdx = physicalHits.findIndex((h) => h.type === 'tir');
  const annotatedHits = physicalHits.map((h) => ({ ...h, markerLabel: '', displayDeg: 0, isReturn: false }));

  if (tirIdx >= 0) {
    const boundaryToSub = new Map();
    for (let i = 0; i < tirIdx; i += 1) {
      const subIdx = i + 1;
      const deg = radToDeg(annotatedHits[i].thetaDenseRad);
      annotatedHits[i].markerLabel = `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]} ${deg.toFixed(1)}°`;
      annotatedHits[i].shortSym = `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]}`;
      annotatedHits[i].displayDeg = deg;
      boundaryToSub.set(annotatedHits[i].boundaryIndex, subIdx);
    }
    const tirDeg = radToDeg(annotatedHits[tirIdx].thetaInRad);
    annotatedHits[tirIdx].markerLabel = `TIR ${tirDeg.toFixed(1)}°`;
    annotatedHits[tirIdx].shortSym = 'TIR';
    annotatedHits[tirIdx].displayDeg = tirDeg;

    // Symmetric return boundaries from TIR back to observer eye
    const postCount = annotatedHits.length - 1 - tirIdx;
    for (let j = 0; j < postCount; j += 1) {
      const idx = tirIdx + 1 + j;
      const h = annotatedHits[idx];
      const deg = radToDeg(h.thetaDenseRad);
      const matched = boundaryToSub.get(h.boundaryIndex);
      const subIdx = matched || postCount - j;
      h.isReturn = true;
      h.markerLabel = matched
        ? `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]}' ${deg.toFixed(1)}°`
        : `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]} ${deg.toFixed(1)}°`;
      h.shortSym = matched
        ? `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]}'`
        : `θ${SUBSCRIPTS[Math.min(subIdx - 1, 4)]}`;
      h.displayDeg = deg;
    }
  } else if (annotatedHits.length > 0) {
    // Non-turning ray: number refraction hits strictly in order of increasing θ (denser -> rarer)
    const order = annotatedHits
      .map((h, i) => ({ i, theta: h.thetaDenseRad }))
      .sort((a, b) => a.theta - b.theta);
    order.forEach((entry, rank) => {
      const h = annotatedHits[entry.i];
      const deg = radToDeg(h.thetaDenseRad);
      h.markerLabel = `θ${SUBSCRIPTS[Math.min(rank, 4)]} ${deg.toFixed(1)}°`;
      h.shortSym = `θ${SUBSCRIPTS[Math.min(rank, 4)]}`;
      h.displayDeg = deg;
    });
  }

  const tirHit = annotatedHits.find((h) => h.type === 'tir') || null;
  const horizSpan = EYE_X - OBJ_X;
  const yExtAtObj = eyeY + horizSpan * Math.tan(alpha0);
  const endAngleDeg = radToDeg(Math.atan2(dir.y, Math.abs(dir.x)));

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
    slabs,
    C,
    n0,
    points,
    hits,
    annotatedHits,
    tirHit,
    tirBoundaryIndex,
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
    maxCosDrift: 0,
  };
}

/**
 * Exact arc-length parameterized piecewise-linear curve sampler for discrete slab rays
 * (zero spline rounding at sharp refraction/TIR corners; zero per-frame allocations in tick).
 */
function createPolylineCurve(points) {
  const segs = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const len = a.distanceTo(b);
    if (len < 1e-6) continue;
    const dir = new THREE.Vector3().subVectors(b, a).divideScalar(len);
    segs.push({ a, b, len, startDist: totalLen, endDist: totalLen + len, dir });
    totalLen += len;
  }
  const sampleAt = (u) => {
    if (segs.length === 0) return null;
    const d = clamp(u, 0, 1) * totalLen;
    for (let i = 0; i < segs.length; i += 1) {
      if (d <= segs[i].endDist || i === segs.length - 1) {
        const localT = clamp((d - segs[i].startDist) / segs[i].len, 0, 1);
        return { seg: segs[i], localT };
      }
    }
    return { seg: segs[segs.length - 1], localT: 1 };
  };
  return {
    getPoint(u, target = new THREE.Vector3()) {
      const s = sampleAt(u);
      if (!s) return target.copy(points[0] || new THREE.Vector3());
      return target.lerpVectors(s.seg.a, s.seg.b, s.localT);
    },
    getPointAt(u, target = new THREE.Vector3()) {
      return this.getPoint(u, target);
    },
    getTangent(u, target = new THREE.Vector3()) {
      const s = sampleAt(u);
      if (!s) return target.set(-1, 0, 0);
      return target.copy(s.seg.dir);
    },
    getTangentAt(u, target = new THREE.Vector3()) {
      return this.getTangent(u, target);
    },
    totalLen,
    segs,
  };
}

function clearGroup(group) {
  if (group.children.length === 0) return;
  disposeObject3D(group);
  while (group.children.length > 0) {
    group.remove(group.children[group.children.length - 1]);
  }
}

/**
 * 5 glass-like translucent air slabs + 5 crisp glowing horizontal slab boundary lines
 * spanning y ∈ [0, 3.6 m] (Δy = 0.72 m each).
 */
function createDiscreteSlabsVisual() {
  const group = new THREE.Group();
  group.name = 'discreteAirSlabs';

  const slabWidth = 14.6;
  const lineWidth = 14.8;
  const centerX = 0.05;
  const slabUniformsList = [];
  const boundaryUniformsList = [];

  // 1. Subtle glass-like translucent tinted slab bands filling [0, 0.72] .. [2.88, 3.60]
  for (let k = 0; k < SLAB_COUNT; k += 1) {
    const uniforms = {
      uColor: { value: new THREE.Color(0x38bdf8) },
      uOpacity: { value: 0.08 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float xFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          float glassEdge = pow(1.0 - vUv.y, 4.5) * 0.42 + pow(vUv.y, 4.5) * 0.48;
          float alpha = xFade * uOpacity * (0.62 + glassEdge);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const band = new THREE.Mesh(new THREE.PlaneGeometry(slabWidth, SLAB_DY - 0.014), mat);
    band.position.set(centerX, (k + 0.5) * SLAB_DY, -0.32);
    band.renderOrder = 4;
    group.add(band);
    slabUniformsList.push(uniforms);
  }

  // 2. Five crisp horizontal glowing glass-like slab boundary lines at y = 0.72, 1.44, 2.16, 2.88, 3.60
  for (let b = 0; b < SLAB_COUNT; b += 1) {
    const yB = (b + 1) * SLAB_DY;
    const uniforms = {
      uColor: { value: new THREE.Color(0x7dd3fc) },
      uCoreColor: { value: new THREE.Color(0xe0f2fe) },
      uBoost: { value: 0.0 },
    };

    const coreMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uCoreColor;
        uniform float uBoost;
        varying vec2 vUv;
        void main() {
          float xFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
          float yProfile = exp(-pow((vUv.y - 0.5) * 3.4, 2.0));
          vec3 col = mix(uColor, uCoreColor, 0.48 + 0.35 * uBoost);
          float alpha = xFade * yProfile * (0.68 + 0.28 * uBoost);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
        }
      `,
    });
    const coreLine = new THREE.Mesh(new THREE.PlaneGeometry(lineWidth, 0.032), coreMat);
    coreLine.position.set(centerX, yB, -0.05);
    coreLine.renderOrder = 5;

    const glowMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uBoost;
        varying vec2 vUv;
        void main() {
          float xFade = smoothstep(0.0, 0.07, vUv.x) * smoothstep(1.0, 0.93, vUv.x);
          float yGlow = exp(-pow((vUv.y - 0.5) * 3.2, 2.0));
          float alpha = xFade * yGlow * (0.22 + 0.34 * uBoost);
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const glowBand = new THREE.Mesh(new THREE.PlaneGeometry(lineWidth, 0.16), glowMat);
    glowBand.position.set(centerX, yB, -0.06);
    glowBand.renderOrder = 4;

    group.add(glowBand, coreLine);
    boundaryUniformsList.push(uniforms);
  }

  return { group, slabUniformsList, boundaryUniformsList };
}

function buildDiscreteBeam(group, points, coreHex, rayHex) {
  clearGroup(group);
  if (!points || points.length < 2) return;

  const coreMat = new THREE.MeshBasicMaterial({
    color: coreHex,
    transparent: true,
    opacity: 0.98,
    toneMapped: false,
  });
  const tubeMat = new THREE.MeshBasicMaterial({
    color: rayHex,
    transparent: true,
    opacity: 0.90,
    toneMapped: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: rayHex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const up = new THREE.Vector3(0, 1, 0);
  const segDir = new THREE.Vector3();

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    segDir.subVectors(b, a);
    const len = segDir.length();
    if (len < 1e-5) continue;

    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, segDir.clone().divideScalar(len));

    const makeSeg = (r, mat, order) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10, 1, false), mat);
      m.position.copy(mid);
      m.quaternion.copy(quat);
      m.renderOrder = order;
      return m;
    };

    group.add(
      makeSeg(0.135, haloMat, 7),
      makeSeg(0.048, tubeMat, 8),
      makeSeg(0.023, coreMat, 9)
    );
  }

  // Seamless glowing joint spheres at every refraction / TIR vertex
  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i];
    const jHalo = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 12), haloMat);
    const jTube = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 12), tubeMat);
    const jCore = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), coreMat);
    jHalo.position.copy(p);
    jTube.position.copy(p);
    jCore.position.copy(p);
    jHalo.renderOrder = 7;
    jTube.renderOrder = 8;
    jCore.renderOrder = 9;
    group.add(jHalo, jTube, jCore);
  }
}

function createAngleArc(cx, cy, z, radius, rayVec, colorHex, lineOpacity, fillOpacity) {
  const g = new THREE.Group();
  const sy = rayVec.y >= 0 ? 1 : -1;
  const angN = sy > 0 ? Math.PI / 2 : -Math.PI / 2;
  const angV = Math.atan2(rayVec.y, rayVec.x);
  let dAng = angV - angN;
  while (dAng > Math.PI) dAng -= Math.PI * 2;
  while (dAng < -Math.PI) dAng += Math.PI * 2;

  const segs = 18;
  const arcPts = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = angN + (i / segs) * dAng;
    arcPts.push(new THREE.Vector3(cx + radius * Math.cos(a), cy + radius * Math.sin(a), z));
  }

  const arcGeom = new THREE.BufferGeometry().setFromPoints(arcPts);
  const arcLine = new THREE.Line(
    arcGeom,
    new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: lineOpacity,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  );
  arcLine.renderOrder = 13;
  g.add(arcLine);

  if (fillOpacity > 0.01) {
    const verts = [];
    for (let i = 0; i < segs; i += 1) {
      verts.push(cx, cy, z - 0.002);
      verts.push(arcPts[i].x, arcPts[i].y, z - 0.002);
      verts.push(arcPts[i + 1].x, arcPts[i + 1].y, z - 0.002);
    }
    const fanGeom = new THREE.BufferGeometry();
    fanGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const fanMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: fillOpacity,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const fanMesh = new THREE.Mesh(fanGeom, fanMat);
    fanMesh.renderOrder = 11;
    g.add(fanMesh);
  }

  return g;
}

function buildDiscreteHitMarkers(group, trace, isInferior) {
  clearGroup(group);
  if (!trace || !Array.isArray(trace.annotatedHits) || trace.annotatedHits.length === 0) return;

  const placedLabels = [];
  const accentHex = isInferior ? 0xfbbf24 : 0x38bdf8;
  const tirHex = isInferior ? 0xf97316 : 0x22d3ee;

  for (const hit of trace.annotatedHits) {
    const isTir = hit.type === 'tir';
    const normalLen = 0.50;
    const yLo = Math.max(0.04, hit.y - normalLen);
    const yHi = Math.min(ATMO_HEIGHT - 0.12, hit.y + normalLen);

    // 1. Crisp dashed vertical surface normal right through boundary hit point
    const normalLine = createDashedLine(
      new THREE.Vector3(hit.x, yLo, RAY_Z + 0.015),
      new THREE.Vector3(hit.x, yHi, RAY_Z + 0.015),
      isTir ? (isInferior ? 0xfde68a : 0x67e8f9) : 0xe2e8f0,
      0.085,
      0.065,
      isTir ? 0.94 : 0.84
    );
    normalLine.material.depthTest = false;
    normalLine.renderOrder = 12;
    group.add(normalLine);

    // 2. Small glowing boundary intersection vertex dot + outer ring
    const hitDot = new THREE.Mesh(
      new THREE.CircleGeometry(isTir ? 0.062 : 0.048, 18),
      new THREE.MeshBasicMaterial({
        color: isTir ? 0xffffff : 0xf8fafc,
        side: THREE.DoubleSide,
        depthTest: false,
        toneMapped: false,
      })
    );
    hitDot.position.set(hit.x, hit.y, RAY_Z + 0.03);
    hitDot.renderOrder = 14;

    const hitRing = new THREE.Mesh(
      new THREE.RingGeometry(isTir ? 0.075 : 0.06, isTir ? 0.125 : 0.095, 22),
      new THREE.MeshBasicMaterial({
        color: isTir ? tirHex : accentHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: isTir ? 0.95 : 0.82,
        depthTest: false,
        toneMapped: false,
      })
    );
    hitRing.position.set(hit.x, hit.y, RAY_Z + 0.028);
    hitRing.renderOrder = 13;
    group.add(hitRing, hitDot);

    // 3. Glowing angle arcs measured from the vertical normal
    if (isTir) {
      group.add(
        createAngleArc(hit.x, hit.y, RAY_Z + 0.025, 0.30, hit.leftDir, tirHex, 0.96, 0.22),
        createAngleArc(hit.x, hit.y, RAY_Z + 0.025, 0.30, hit.rightDir, tirHex, 0.96, 0.22)
      );
    } else {
      // Distinguish denser (smaller θ) vs rarer (larger θ) arc radii for instant visual readability
      const leftAngle = Math.acos(clamp(Math.abs(hit.leftDir.y), 0, 1));
      const rightAngle = Math.acos(clamp(Math.abs(hit.rightDir.y), 0, 1));
      const leftIsLarger = leftAngle >= rightAngle;
      group.add(
        createAngleArc(
          hit.x,
          hit.y,
          RAY_Z + 0.025,
          leftIsLarger ? 0.29 : 0.22,
          hit.leftDir,
          leftIsLarger ? accentHex : 0xe2e8f0,
          leftIsLarger ? 0.92 : 0.62,
          leftIsLarger ? 0.16 : 0.08
        ),
        createAngleArc(
          hit.x,
          hit.y,
          RAY_Z + 0.025,
          leftIsLarger ? 0.22 : 0.29,
          hit.rightDir,
          leftIsLarger ? 0xe2e8f0 : accentHex,
          leftIsLarger ? 0.62 : 0.92,
          leftIsLarger ? 0.08 : 0.16
        )
      );
    }

    // 4. Compact glowing angle marker pill (θ₁, θ₂, ..., TIR) with gentle anti-collision nudging
    let lx = clamp(hit.x, OBJ_X + 1.15, EYE_X - 1.15);
    const dirY = isInferior ? 1 : -1;
    let ly = clamp(hit.y + dirY * 0.34, 0.26, SLAB_TOP + 0.38);

    for (const prev of placedLabels) {
      if (Math.abs(lx - prev.x) < 1.25 && Math.abs(ly - prev.y) < 0.42) {
        lx = clamp(lx + (lx >= prev.x ? 0.85 : -0.85), OBJ_X + 1.1, EYE_X - 1.1);
      }
    }
    placedLabels.push({ x: lx, y: ly });

    const pill = createTextSprite(hit.markerLabel, {
      fontSize: isTir ? 23 : 21,
      color: isTir ? (isInferior ? '#fef08a' : '#a5f3fc') : isInferior ? '#fde68a' : '#bae6fd',
      bg: isTir ? 'rgba(15, 23, 42, 0.90)' : 'rgba(8, 13, 26, 0.82)',
      borderColor: isTir
        ? isInferior
          ? 'rgba(249, 115, 22, 0.92)'
          : 'rgba(34, 211, 238, 0.92)'
        : isInferior
          ? 'rgba(251, 191, 36, 0.65)'
          : 'rgba(56, 189, 248, 0.65)',
      paddingX: 10,
      paddingY: 5,
      scale: isTir ? 0.0074 : 0.0069,
    });
    pill.position.set(lx, ly, RAY_Z + 0.15);
    group.add(pill);
  }
}

function rebuildSlabIndexPills(group, slabs, isInferior) {
  clearGroup(group);
  const rankStyles = [
    { text: '#bae6fd', border: 'rgba(56, 189, 248, 0.75)' },   // n₁ (densest / coolest)
    { text: '#a5f3fc', border: 'rgba(34, 211, 238, 0.65)' },   // n₂
    { text: '#e2e8f0', border: 'rgba(148, 163, 184, 0.60)' },  // n₃
    { text: '#fde68a', border: 'rgba(251, 191, 36, 0.70)' },   // n₄
    { text: '#fed7aa', border: 'rgba(249, 115, 22, 0.82)' },   // n₅ (rarest / warmest)
  ];

  for (const slab of slabs) {
    const st = rankStyles[clamp(slab.rank - 1, 0, 4)];
    const pill = createTextSprite(`${slab.label} = ${slab.n.toFixed(4)}`, {
      fontSize: 21,
      color: st.text,
      bg: 'rgba(8, 13, 26, 0.84)',
      borderColor: st.border,
      paddingX: 10,
      paddingY: 5,
      scale: 0.0070,
    });
    pill.position.set(SCENE_X_MAX + 0.16, slab.yMid, 0.14);
    group.add(pill);
  }

  // Subtle thermal legend above top slab boundary (clear of Eye label even at max h_eye = 3.6 m)
  const capText = isInferior ? '5 Air Slabs · n₁ > n₂ > n₃ > n₄ > n₅ (Cool → Hot)' : '5 Air Slabs · n₁ > n₂ > n₃ > n₄ > n₅ (Cold → Warm)';
  const cap = createTextSprite(capText, {
    fontSize: 20,
    color: isInferior ? '#fed7aa' : '#bae6fd',
    bg: 'rgba(8, 13, 26, 0.76)',
    borderColor: isInferior ? 'rgba(251, 146, 60, 0.45)' : 'rgba(56, 189, 248, 0.45)',
    paddingX: 11,
    paddingY: 5,
    scale: 0.0070,
  });
  cap.position.set(1.85, SLAB_TOP + 0.48, 0.12);
  group.add(cap);
}

// ─── Procedural Canvas Textures ──────────────────────────────────────
function createStarburstFlareTexture({
  inner = 'rgba(255, 253, 235, 1.0)',
  mid = 'rgba(251, 191, 36, 0.52)',
  outer = 'rgba(245, 158, 11, 0.0)',
  rays = true,
} = {}) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const rad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
  rad.addColorStop(0.0, inner);
  rad.addColorStop(0.24, mid);
  rad.addColorStop(0.62, outer);
  rad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  if (rays) {
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 4; i += 1) {
      ctx.rotate(Math.PI / 4);
      const g = ctx.createLinearGradient(-cx * 0.92, 0, cx * 0.92, 0);
      g.addColorStop(0.0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, i % 2 === 0 ? 'rgba(255, 250, 220, 0.42)' : 'rgba(255, 240, 190, 0.22)');
      g.addColorStop(1.0, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-cx * 0.92, -3.2, size * 0.92, 6.4);
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAsphaltTexture() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Sun-baked charcoal asphalt gradient across road width (V = Z across highway)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#6e4e32');
  baseGrad.addColorStop(0.055, '#3b332d');
  baseGrad.addColorStop(0.12, '#272524');
  baseGrad.addColorStop(0.5, '#1d1c1b');
  baseGrad.addColorStop(0.88, '#272524');
  baseGrad.addColorStop(0.945, '#3b332d');
  baseGrad.addColorStop(1.0, '#6e4e32');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark tire-wear tracks in both lanes
  ctx.fillStyle = 'rgba(10, 9, 9, 0.24)';
  ctx.fillRect(0, h * 0.24, w, h * 0.14);
  ctx.fillRect(0, h * 0.62, w, h * 0.14);

  // Deterministic asphalt mineral aggregate speckle
  let seed = 88213;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i += 1) {
    const px = rand() * w;
    const py = h * 0.06 + rand() * h * 0.88;
    const sz = 1 + rand() * 2.2;
    const bright = rand() > 0.55;
    ctx.fillStyle = bright
      ? `rgba(175, 162, 145, ${0.06 + rand() * 0.11})`
      : `rgba(8, 7, 7, ${0.14 + rand() * 0.16})`;
    ctx.fillRect(px, py, sz, sz);
  }

  // Crisp weathered white outer shoulder stripes
  ctx.fillStyle = 'rgba(241, 245, 249, 0.82)';
  ctx.fillRect(0, Math.round(h * 0.105), w, 9);
  ctx.fillRect(0, Math.round(h * 0.895) - 9, w, 9);

  // Iconic desert highway double-yellow centerline (one solid + one passing dashed)
  const midY = Math.round(h * 0.5);
  ctx.fillStyle = 'rgba(250, 204, 21, 0.90)';
  ctx.fillRect(0, midY - 12, w, 8);
  for (let x = 20; x < w; x += 128) {
    ctx.fillRect(x, midY + 4, 72, 8);
  }

  // Subtle dusty desert sand blow-over near shoulders
  for (let i = 0; i < 240; i += 1) {
    const px = rand() * w;
    const topEdge = rand() > 0.5;
    const py = topEdge ? rand() * h * 0.16 : h * 0.84 + rand() * h * 0.16;
    ctx.fillStyle = `rgba(212, 152, 86, ${0.05 + rand() * 0.08})`;
    ctx.beginPath();
    ctx.ellipse(px, py, 12 + rand() * 34, 3 + rand() * 8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(9, 1);
  tex.anisotropy = 8;
  return tex;
}

function createSapphireIrisTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.48;

  // Base sapphire radial gradient
  const grad = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
  grad.addColorStop(0.0, '#020617');
  grad.addColorStop(0.38, '#38bdf8');
  grad.addColorStop(0.62, '#0ea5e9');
  grad.addColorStop(0.84, '#0369a1');
  grad.addColorStop(0.96, '#082f49');
  grad.addColorStop(1.0, '#020617');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris stroma fibers
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 84; i += 1) {
    const ang = (i / 84) * Math.PI * 2;
    const bright = i % 3 === 0;
    ctx.strokeStyle = bright ? 'rgba(186, 230, 253, 0.42)' : 'rgba(7, 89, 133, 0.38)';
    ctx.lineWidth = bright ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * r * 0.36, Math.sin(ang) * r * 0.36);
    ctx.lineTo(Math.cos(ang) * r * 0.90, Math.sin(ang) * r * 0.90);
    ctx.stroke();
  }
  // Luminous inner collarette ring
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ─── Open-World Atmospheric Sky Dome (Custom GLSL Shader) ────────────
function createSkyDome() {
  const skyUniforms = {
    uIsInferior: { value: 1.0 },
    uStrength: { value: 0.85 },
    uTime: { value: 0.0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIsInferior;
      uniform float uStrength;
      uniform float uTime;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = dir.y;
        float hPos = max(0.0, h);

        // ── INFERIOR: Desert Golden-Hour Thermal Sky ──
        vec3 infZenith  = vec3(0.038, 0.085, 0.195);
        vec3 infUpper   = vec3(0.082, 0.195, 0.385);
        vec3 infMid     = mix(vec3(0.28, 0.24, 0.30), vec3(0.68, 0.36, 0.18), uStrength);
        vec3 infHorizon = mix(vec3(0.66, 0.38, 0.17), vec3(0.95, 0.54, 0.16), uStrength);
        vec3 infGround  = vec3(0.24, 0.14, 0.09);

        vec3 infCol = mix(infHorizon, infMid, smoothstep(0.0, 0.075, hPos));
        infCol = mix(infCol, infUpper, smoothstep(0.065, 0.18, hPos));
        infCol = mix(infCol, infZenith, smoothstep(0.16, 0.44, hPos));
        if (h < 0.0) {
          infCol = mix(infHorizon * 0.72, infGround, smoothstep(0.0, -0.14, h));
        }

        // Warm desert solar scattering around left-upper sun azimuth
        vec3 sunDir = normalize(vec3(-0.62, 0.12, -0.77));
        float sunDot = max(0.0, dot(dir, sunDir));
        infCol += vec3(1.0, 0.72, 0.28) * pow(sunDot, 10.0) * (0.28 + 0.18 * uStrength);
        infCol += vec3(1.0, 0.88, 0.56) * pow(sunDot, 52.0) * 0.35;

        // Soft desert high-altitude wisps
        float infCloud = noise(vec2(dir.x * 4.5 + uTime * 0.015, dir.y * 18.0 + dir.z * 2.0));
        float infCloudMask = smoothstep(0.04, 0.12, hPos) * smoothstep(0.24, 0.12, hPos);
        infCol += vec3(0.95, 0.65, 0.36) * smoothstep(0.54, 0.86, infCloud) * infCloudMask * 0.14;

        // ── SUPERIOR: Frozen Arctic Polar Sky + Warm Inversion Aloft ──
        vec3 supZenith  = vec3(0.028, 0.068, 0.155);
        vec3 supWarmInv = mix(vec3(0.42, 0.27, 0.22), vec3(0.84, 0.49, 0.21), uStrength);
        vec3 supMid     = vec3(0.075, 0.215, 0.365);
        vec3 supHorizon = mix(vec3(0.16, 0.46, 0.64), vec3(0.36, 0.74, 0.90), uStrength);
        vec3 supSea     = vec3(0.025, 0.12, 0.22);

        vec3 supCol = mix(supHorizon, supMid, smoothstep(0.0, 0.075, hPos));
        // Distinct warm golden temperature-inversion band hovering aloft!
        float invBand = exp(-pow((hPos - 0.125) / 0.052, 2.0));
        supCol = mix(supCol, supWarmInv, invBand * (0.42 + 0.42 * uStrength));
        supCol = mix(supCol, supZenith, smoothstep(0.18, 0.44, hPos));
        if (h < 0.0) {
          supCol = mix(supHorizon * 0.62, supSea, smoothstep(0.0, -0.14, h));
        }

        // Delicate high-polar aurora / ice-crystal shimmer veil
        float auroraWave = noise(vec2(dir.x * 3.8 - uTime * 0.04, dir.y * 11.0 + sin(dir.x * 3.0 + uTime * 0.15) * 0.6));
        float auroraMask = smoothstep(0.14, 0.26, hPos) * smoothstep(0.45, 0.26, hPos);
        supCol += vec3(0.18, 0.72, 0.85) * smoothstep(0.56, 0.88, auroraWave) * auroraMask * 0.16;

        // Subtle horizon atmospheric shimmer glow right at elevation 0
        float horGlow = exp(-abs(h) * 28.0);
        infCol += vec3(1.0, 0.62, 0.22) * horGlow * (0.14 + 0.16 * uStrength);
        supCol += vec3(0.45, 0.84, 0.98) * horGlow * (0.12 + 0.14 * uStrength);

        vec3 finalCol = mix(supCol, infCol, uIsInferior);
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(68, 48, 32), skyMat);
  mesh.name = 'atmosphericSkyDome';
  mesh.renderOrder = -12;
  return { mesh, uniforms: skyUniforms };
}

// ─── Inferior Environment: 3D Desert Dunes, Highway, Heat Puddle & Wisps ──
function createDesertHighwayEnvironment(managedTextures) {
  const group = new THREE.Group();
  group.name = 'inferiorDesertEnvironment';

  // 1. Wide sculpted 3D rolling ochre desert sand dunes (flat sandy verge along highway & foreground z > 0)
  const terrainW = 112;
  const terrainD = 88;
  const terrainGeom = new THREE.PlaneGeometry(terrainW, terrainD, 110, 84);
  terrainGeom.rotateX(-Math.PI / 2);

  const posAttr = terrainGeom.attributes.position;
  for (let i = 0; i < posAttr.count; i += 1) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const wz = z - 4.0; // World Z after desertTerrain.position.z = -4.0
    let y = -0.025;

    // Keep highway corridor (wz in [-1.05, +2.65]) and foreground (wz > 0) cleanly flat so 2D side-view & virtual mirage never occlude
    if (wz < -1.05) {
      const backFactor = smoothstep(-1.05, -8.5, wz);
      const farRise = smoothstep(-7.0, -32.0, wz) * 2.15;
      const duneA = Math.sin(x * 0.16 + wz * 0.11) * 0.85 + Math.cos(x * 0.085 - wz * 0.14) * 0.72;
      const duneB = Math.sin(x * 0.34 - wz * 0.26 + 1.4) * 0.28;
      // Sculpt crisp wind-swept dune crests
      const ridge = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(x * 0.14 + wz * 0.19)), 1.6) * 0.95;
      y = -0.02 + backFactor * (Math.max(0, duneA * 0.55 + ridge + duneB) + farRise);
    } else if (wz > 2.65) {
      // Gentle low foreground desert sand verge that stays strictly below y = 0
      const fgWave = (Math.sin(x * 0.25 + wz * 0.3) * 0.04 - 0.045) * smoothstep(2.65, 7.5, wz);
      y = -0.03 + fgWave;
    }
    posAttr.setY(i, y);
  }
  terrainGeom.computeVertexNormals();

  const desertUniforms = {
    uStrength: { value: 0.85 },
    uTime: { value: 0.0 },
  };
  const desertMat = new THREE.ShaderMaterial({
    uniforms: desertUniforms,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      void main() {
        // Warm desert sunset directional sunlight from upper-left (-X, +Y, -Z)
        vec3 sunDir = normalize(vec3(-0.62, 0.42, -0.45));
        float ndl = max(0.0, dot(vNormalW, sunDir));
        float fill = max(0.0, dot(vNormalW, normalize(vec3(0.4, 0.85, 0.45))));

        // Fine wind-blown sand ripples
        float ripple = sin(vWorldPos.x * 3.4 + vWorldPos.z * 2.1 + sin(vWorldPos.z * 0.7) * 1.4) * 0.5 + 0.5;
        float grain = fract(sin(dot(floor(vWorldPos.xz * 12.0), vec2(12.9898, 78.233))) * 43758.5453);

        vec3 shadowSand = vec3(0.32, 0.17, 0.095);
        vec3 midSand    = vec3(0.68, 0.42, 0.20);
        vec3 litSand    = vec3(0.92, 0.64, 0.34);

        vec3 col = mix(shadowSand, midSand, clamp(0.28 + fill * 0.55 + ripple * 0.08, 0.0, 1.0));
        col = mix(col, litSand, smoothstep(0.18, 0.85, ndl) * 0.78);
        col += vec3(0.08, 0.05, 0.02) * (grain - 0.5) * 0.45;

        // Warm golden rim glow on dune crests facing the sun
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = pow(1.0 - max(0.0, dot(vNormalW, viewDir)), 2.8);
        col += vec3(0.95, 0.52, 0.18) * rim * 0.22 * smoothstep(-2.0, -14.0, vWorldPos.z);

        // Seamless radial atmospheric perspective blending right into the sky dome's warm desert horizon
        float distXZ = length(vWorldPos.xz * vec2(0.85, 1.05));
        float hazeT = smoothstep(14.0, 44.0, distXZ);
        vec3 horColor = mix(vec3(0.64, 0.37, 0.17), vec3(0.90, 0.51, 0.17), uStrength);
        // Darken foreground horizon fade smoothly so bottom of screen blends cleanly
        vec3 nearFgFade = vec3(0.22, 0.13, 0.09);
        vec3 fadeTarget = mix(horColor, nearFgFade, smoothstep(-1.0, 14.0, vWorldPos.z));
        col = mix(col, fadeTarget, hazeT);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const desertTerrain = new THREE.Mesh(terrainGeom, desertMat);
  desertTerrain.position.set(0, 0, -4.0);
  group.add(desertTerrain);

  // 2. Detailed 3D Sun-Baked Asphalt Highway flush at y = 0.0
  const asphaltTex = createAsphaltTexture();
  managedTextures.push(asphaltTex);

  const roadUniforms = {
    uMap: { value: asphaltTex },
    uStrength: { value: 0.85 },
  };
  const roadMat = new THREE.ShaderMaterial({
    uniforms: roadUniforms,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uStrength;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 tiledUv = vec2(vUv.x * 11.0, vUv.y);
        vec3 texCol = texture2D(uMap, tiledUv).rgb;

        // Subtle warm desert sun grazing sheen along asphalt surface
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(vec3(-0.65, 0.25, -0.55));
        vec3 halfVec = normalize(viewDir + sunDir);
        float spec = pow(max(0.0, halfVec.y), 22.0) * 0.26;
        vec3 col = texCol * (0.95 + 0.12 * uStrength) + vec3(1.0, 0.68, 0.30) * spec;

        // Soft glowing heated asphalt shimmer tint right near the central mirage zone
        float heatCore = exp(-pow(vWorldPos.x / 7.2, 2.0)) * exp(-pow((vWorldPos.z - 0.88) / 1.5, 2.0));
        col += vec3(0.32, 0.14, 0.04) * heatCore * uStrength * 0.55;

        // Smooth distance dissolve into desert horizon along ±X
        float distFade = smoothstep(14.0, 42.0, abs(vWorldPos.x));
        vec3 horColor = mix(vec3(0.64, 0.37, 0.17), vec3(0.90, 0.51, 0.17), uStrength);
        col = mix(col, horColor, distFade);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(92, 3.35, 1, 1), roadMat);
  roadMesh.rotation.x = -Math.PI / 2;
  roadMesh.position.set(0, GROUND_Y, 0.88);
  roadMesh.renderOrder = 1;
  group.add(roadMesh);

  // Subtle roadside desert reflector posts lining the far shoulder (skipping oasis palm zone)
  const postMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.2 });
  const refMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false });
  for (let px = -14; px <= 14; px += 4.6) {
    if (px > -8.4 && px < -4.8) continue;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.055), postMat);
    post.position.set(px, 0.17, -0.88);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.075, 0.062), refMat);
    reflector.position.set(px, 0.28, -0.88);
    group.add(post, reflector);
  }

  // 3. Live Animated Shimmering Liquid-Mirror Heat-Puddle Shader right on the hot road!
  const puddleUniforms = {
    uTime: { value: 0.0 },
    uStrength: { value: 0.85 },
    uTurnX: { value: 0.0 },
    uMirageActive: { value: 1.0 },
  };
  const puddleMat = new THREE.ShaderMaterial({
    uniforms: puddleUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      uniform float uTurnX;
      uniform float uMirageActive;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Organic shimmering elliptical puddle centered near the optical turning zone on the highway
        vec2 p = vec2((vWorldPos.x - (uTurnX * 0.45 - 0.8)) / 6.2, (vWorldPos.z - 0.65) / 1.25);
        float warpA = sin(vWorldPos.x * 2.4 + uTime * 3.1) * 0.07 + cos(vWorldPos.z * 5.2 - uTime * 2.6) * 0.09;
        float warpB = (noise(vec2(vWorldPos.x * 1.4 - uTime * 0.9, vWorldPos.z * 3.8 + uTime * 0.7)) - 0.5) * 0.24;
        float rad = length(p + vec2(warpA, warpB));
        float poolMask = 1.0 - smoothstep(0.42, 0.98, rad);

        // Animated horizontal liquid-mirror heat-convection ripples
        float wave1 = sin(vWorldPos.z * 19.0 + sin(vWorldPos.x * 2.8 + uTime * 2.9) * 2.2 - uTime * 4.4);
        float wave2 = sin(vWorldPos.z * 34.0 - vWorldPos.x * 1.9 + uTime * 5.6);
        float shimmer = 0.5 + 0.32 * wave1 + 0.18 * wave2;

        // Sky-blue + warm molten gold reflection palette
        vec3 skyBlue  = vec3(0.38, 0.76, 0.98);
        vec3 brightSky = vec3(0.76, 0.93, 1.0);
        vec3 warmGold = vec3(1.0, 0.84, 0.34);
        vec3 amberRim = vec3(0.98, 0.56, 0.18);

        // Blend sky reflection across center, golden solar shimmer on left (-X) and crests
        float leftSun = smoothstep(3.5, -5.8, vWorldPos.x);
        vec3 reflCol = mix(skyBlue, warmGold, clamp(leftSun * 0.58 + smoothstep(0.62, 0.96, shimmer) * 0.32, 0.0, 1.0));
        reflCol = mix(reflCol, brightSky, smoothstep(0.68, 0.98, shimmer) * 0.55);

        // Warm glowing mirage rim right along puddle shoreline
        float rimGlow = smoothstep(0.95, 0.65, rad) * smoothstep(0.35, 0.72, rad);
        reflCol = mix(reflCol, amberRim, rimGlow * 0.45);

        // Crisp sparkling horizontal mirror streaks
        float streak = smoothstep(0.76, 0.98, wave1 * 0.65 + wave2 * 0.35);
        reflCol += vec3(0.95, 0.97, 1.0) * streak * 0.48;

        // Turning-point thermal hotspot highlight
        float turnBoost = exp(-pow((vWorldPos.x - uTurnX) / 2.2, 2.0)) * 0.25 * uMirageActive;

        float alpha = poolMask * (0.28 + 0.48 * uStrength + turnBoost) * (0.68 + 0.32 * shimmer);
        alpha *= mix(0.68, 1.0, uMirageActive);

        if (alpha < 0.01) discard;
        gl_FragColor = vec4(reflCol, clamp(alpha, 0.0, 0.86));
      }
    `,
  });

  const puddleMesh = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 3.05, 1, 1), puddleMat);
  puddleMesh.rotation.x = -Math.PI / 2;
  puddleMesh.position.set(-0.6, GROUND_Y + 0.018, 0.72);
  puddleMesh.renderOrder = 2;
  group.add(puddleMesh);

  // 4. Delicate Animated Rising Heat-Shimmer Wisps drifting upward above hot asphalt
  const wispUniforms = {
    uTime: { value: 0.0 },
    uStrength: { value: 0.85 },
  };
  const wispMat = new THREE.ShaderMaterial({
    uniforms: wispUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vPhase;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPhase = wp.x * 0.7 + wp.z * 1.3;
        // Subtle rising convection sway
        wp.x += sin(uv.y * 5.0 - uTime * 2.8 + vPhase) * 0.14 * uv.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        // Horizontal Gaussian feather + vertical rise-and-dissipate envelope
        float xEnv = exp(-pow((vUv.x - 0.5) * 3.6, 2.0));
        float yEnv = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.18, vUv.y);

        // Rising shimmering heat tendrils
        float w1 = sin(vUv.y * 14.0 - uTime * 3.6 + vPhase + sin(vUv.x * 7.0) * 1.6);
        float w2 = cos(vUv.y * 9.0 - uTime * 2.2 - vPhase * 0.8);
        float tendril = smoothstep(-0.2, 0.9, w1 * 0.6 + w2 * 0.4);

        vec3 col = mix(vec3(1.0, 0.52, 0.14), vec3(1.0, 0.84, 0.46), vUv.y);
        float alpha = xEnv * yEnv * tendril * (0.055 + 0.115 * uStrength);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const wispSpecs = [
    [-4.6, 0.25, 2.4, 1.25],
    [-2.0, 0.55, 2.8, 1.45],
    [0.2, 0.35, 3.1, 1.5],
    [2.6, 0.60, 2.6, 1.35],
    [4.4, 0.20, 2.2, 1.15],
  ];
  for (const [wx, wz, ww, wh] of wispSpecs) {
    const wisp = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh, 6, 14), wispMat);
    wisp.position.set(wx, GROUND_Y + wh * 0.5 + 0.02, wz);
    wisp.renderOrder = 3;
    group.add(wisp);
  }

  return {
    group,
    desertUniforms,
    roadUniforms,
    puddleUniforms,
    wispUniforms,
  };
}

// ─── Superior Environment: 3D Arctic Ocean, Icebergs, Mist & Inversion Band ──
function createSculptedIceberg(radiusX, height, radiusZ, seed = 1) {
  const g = new THREE.Group();

  // Multi-peaked faceted crystalline geometry (crisp angular glacial ridges)
  const geom = new THREE.CylinderGeometry(radiusX * 0.22, radiusX, height, 7, 4, false);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = (y + height * 0.5) / height; // 0 = base, 1 = peak
    const ang = Math.atan2(z, x);
    const facet = 1.0 + 0.32 * Math.sin(ang * 3.0 + seed * 1.7) + 0.22 * Math.cos(ang * 5.0 - seed * 2.3);
    x *= facet * (1.0 - t * 0.18);
    z *= (radiusZ / radiusX) * facet * (1.0 - t * 0.14);
    if (t > 0.85) {
      y += Math.sin(ang * 2.0 + seed) * height * 0.14;
      x += Math.cos(seed * 3.1) * radiusX * 0.12;
    }
    pos.setXYZ(i, x, y + height * 0.42, z);
  }
  const flatGeom = geom.toNonIndexed();
  geom.dispose();
  flatGeom.computeVertexNormals();

  // Vertex color gradient: glowing translucent cyan glacial base -> crisp pure snow-white crown
  const fPos = flatGeom.attributes.position;
  const fNorm = flatGeom.attributes.normal;
  const colors = new Float32Array(fPos.count * 3);
  const cDeep = new THREE.Color(0x0ea5e9);
  const cIce = new THREE.Color(0xbae6fd);
  const cSnow = new THREE.Color(0xf8fafc);
  const tmp = new THREE.Color();

  for (let i = 0; i < fPos.count; i += 1) {
    const py = fPos.getY(i);
    const ny = fNorm.getY(i);
    const hFrac = clamp(py / Math.max(0.2, height * 0.95), 0, 1);
    tmp.copy(cDeep).lerp(cIce, smoothstep(0.0, 0.55, hFrac));
    tmp.lerp(cSnow, clamp(smoothstep(0.45, 0.95, hFrac) * 0.72 + Math.max(0, ny) * 0.55, 0, 1));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  flatGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const iceMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.26,
    metalness: 0.08,
    emissive: 0x0369a1,
    emissiveIntensity: 0.16,
    flatShading: true,
  });
  const mainPeak = new THREE.Mesh(flatGeom, iceMat);
  g.add(mainPeak);

  // Secondary shoulder spire for dramatic natural silhouette
  const shoulder = mainPeak.clone();
  shoulder.scale.set(0.62, 0.56, 0.65);
  shoulder.position.set(radiusX * 0.55 * (seed % 2 === 0 ? 1 : -1), -0.05, radiusZ * 0.22);
  shoulder.rotation.y = seed * 1.4;
  g.add(shoulder);

  return g;
}

function createArcticOceanEnvironment() {
  const group = new THREE.Group();
  group.name = 'superiorArcticEnvironment';

  // 1. Wide 3D Rippling Dark-Arctic Ocean Plane (Custom Animated Wave Shader)
  const oceanUniforms = {
    uTime: { value: 0.0 },
    uStrength: { value: 0.85 },
  };
  const oceanGeom = new THREE.PlaneGeometry(116, 94, 96, 78);
  oceanGeom.rotateX(-Math.PI / 2);

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    fog: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Gentle polar swell (kept subtle near z=0 so y=0 optical sea horizon stays crisp)
        float swell =
          sin(wp.x * 0.55 + uTime * 1.25) * 0.032 +
          cos(wp.z * 0.72 - uTime * 1.05 + wp.x * 0.22) * 0.026 +
          sin((wp.x - wp.z) * 1.35 + uTime * 1.85) * 0.012;
        float calmBand = smoothstep(0.0, 2.5, abs(wp.z));
        wp.y += swell * (0.25 + 0.75 * calmBand);
        vWaveH = swell;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec3 vWorldPos;
      varying float vWaveH;

      void main() {
        vec2 p = vWorldPos.xz;
        // Analytical multi-directional capillary ripple normal for sparkling polar glints
        float d1 = cos(p.x * 1.45 + p.y * 0.65 + uTime * 1.75) * 0.14;
        float d2 = sin(p.x * 2.8 - p.y * 2.1 - uTime * 2.35) * 0.09;
        float d3 = cos(p.x * 5.2 + p.y * 4.4 + uTime * 3.2) * 0.055;
        vec3 n = normalize(vec3(-(d1 + d2 * 0.7 + d3), 1.0, -(d2 - d1 * 0.45 + d3 * 0.8)));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(n, viewDir)), 3.2);

        // Deep Arctic polar navy troughs -> icy sapphire slopes -> frosted cyan-white Fresnel reflection
        vec3 deepSea   = vec3(0.018, 0.085, 0.175);
        vec3 midSea    = vec3(0.045, 0.215, 0.365);
        vec3 skyRefl   = mix(vec3(0.22, 0.58, 0.78), vec3(0.46, 0.82, 0.96), uStrength);
        vec3 col = mix(deepSea, midSea, clamp(0.42 + vWaveH * 8.0, 0.0, 1.0));
        col = mix(col, skyRefl, clamp(fresnel * 0.72, 0.0, 0.82));

        // Sparkling ice-blue & warm-inversion specular wave highlights
        vec3 light1 = normalize(vec3(-0.45, 0.36, -0.82));
        vec3 half1 = normalize(viewDir + light1);
        float glint1 = pow(max(0.0, dot(n, half1)), 54.0);
        float glint2 = pow(max(0.0, dot(n, normalize(viewDir + normalize(vec3(0.35, 0.48, -0.75))))), 36.0);
        col += vec3(0.82, 0.95, 1.0) * glint1 * 0.95;
        col += vec3(0.98, 0.78, 0.48) * glint2 * 0.26 * uStrength;

        // Subtle icy wave-crest foam glint
        float crest = smoothstep(0.032, 0.068, vWaveH + abs(d3) * 0.35);
        col += vec3(0.62, 0.88, 0.98) * crest * 0.22;

        // Seamless radial atmospheric fade into cold Arctic horizon mist
        float distXZ = length(p * vec2(0.84, 1.04));
        float hazeT = smoothstep(14.5, 45.0, distXZ);
        vec3 horColor = mix(vec3(0.16, 0.46, 0.64), vec3(0.36, 0.74, 0.90), uStrength);
        vec3 fgFade = vec3(0.024, 0.105, 0.205);
        vec3 fadeTarget = mix(horColor, fgFade, smoothstep(-1.0, 15.0, vWorldPos.z));
        col = mix(col, fadeTarget, hazeT);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const oceanMesh = new THREE.Mesh(oceanGeom, oceanMat);
  oceanMesh.position.set(0, GROUND_Y, -4.0);
  oceanMesh.renderOrder = 1;
  group.add(oceanMesh);

  // 2. Sculpted Crystalline 3D Icebergs in mid/far background (z < -4 so ray plane stays completely clear!)
  const icebergSpecs = [
    { x: -13.2, z: -9.5, rx: 2.2, h: 2.9, rz: 1.6, seed: 1.3 },
    { x: -7.8, z: -15.5, rx: 3.1, h: 3.8, rz: 2.2, seed: 2.7 },
    { x: -1.6, z: -12.8, rx: 1.9, h: 2.2, rz: 1.4, seed: 4.1 },
    { x: 4.8, z: -16.2, rx: 2.8, h: 3.4, rz: 1.9, seed: 5.6 },
    { x: 11.4, z: -10.4, rx: 2.3, h: 2.7, rz: 1.7, seed: 7.2 },
    { x: 16.5, z: -18.0, rx: 3.4, h: 4.1, rz: 2.5, seed: 8.9 },
    { x: -17.5, z: -19.5, rx: 3.3, h: 3.9, rz: 2.4, seed: 10.4 },
  ];
  for (const s of icebergSpecs) {
    const berg = createSculptedIceberg(s.rx, s.h, s.rz, s.seed);
    berg.position.set(s.x, GROUND_Y - 0.08, s.z);
    group.add(berg);
  }

  // 3. Floating Polygonal Ice Floes bobbing gently on the Arctic sea
  const floes = [];
  const floeMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x0284c7,
    emissiveIntensity: 0.14,
    roughness: 0.32,
    metalness: 0.06,
    flatShading: true,
  });
  const floeSpecs = [
    [-9.2, -3.8, 1.35, 0.72, 0.4],
    [-4.1, -5.2, 1.15, 0.68, 1.8],
    [0.8, -4.4, 1.45, 0.78, 3.1],
    [5.2, -5.8, 1.25, 0.72, 4.5],
    [9.6, -3.6, 1.5, 0.85, 5.2],
    [-2.4, 3.4, 1.1, 0.6, 2.3],
    [3.8, 3.8, 1.25, 0.65, 3.9],
  ];
  for (const [fx, fz, sx, sz, phase] of floeSpecs) {
    const floe = new THREE.Mesh(new THREE.CylinderGeometry(sx * 0.88, sx, 0.12, 6), floeMat);
    floe.scale.set(1, 1, sz / sx);
    floe.position.set(fx, GROUND_Y + 0.03, fz);
    floe.rotation.y = phase;
    floe.userData.baseY = GROUND_Y + 0.03;
    floe.userData.phase = phase;
    group.add(floe);
    floes.push(floe);
  }

  // 4. Cold Cyan Arctic Sea-Mist Wisps hovering softly over the cold water
  const mistUniforms = {
    uTime: { value: 0.0 },
    uStrength: { value: 0.85 },
  };
  const mistMat = new THREE.ShaderMaterial({
    uniforms: mistUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;

      void main() {
        float xEnv = smoothstep(0.0, 0.24, vUv.x) * smoothstep(1.0, 0.76, vUv.x);
        float yEnv = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
        float drift = sin(vUv.x * 11.0 - uTime * 0.85 + vUv.y * 3.0) * 0.5 + 0.5;
        float drift2 = cos(vUv.x * 18.0 + uTime * 0.55) * 0.5 + 0.5;
        vec3 col = vec3(0.45, 0.85, 0.98);
        float alpha = xEnv * yEnv * (0.45 + 0.55 * drift * drift2) * (0.065 + 0.095 * uStrength);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const mistRibbon = new THREE.Mesh(new THREE.PlaneGeometry(18.5, 1.15), mistMat);
  mistRibbon.position.set(0, 0.52, -1.6);
  mistRibbon.renderOrder = 2;
  group.add(mistRibbon);

  // 5. Soft Warm Golden Temperature-Inversion Band glowing high aloft (y ≈ 3.1..4.7)
  const invUniforms = {
    uTime: { value: 0.0 },
    uStrength: { value: 0.85 },
  };
  const invMat = new THREE.ShaderMaterial({
    uniforms: invUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      varying vec2 vUv;

      void main() {
        float xEnv = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float yEnv = exp(-pow((vUv.y - 0.52) * 2.9, 2.0));
        float wave = 0.72 + 0.28 * sin(vUv.x * 7.5 + uTime * 0.65);
        vec3 col = mix(vec3(0.95, 0.56, 0.22), vec3(1.0, 0.82, 0.44), vUv.y);
        float alpha = xEnv * yEnv * wave * (0.06 + 0.13 * uStrength);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const inversionVeil = new THREE.Mesh(new THREE.PlaneGeometry(21.0, 2.2), invMat);
  inversionVeil.position.set(0, 3.85, -2.6);
  inversionVeil.renderOrder = 2;
  group.add(inversionVeil);

  return {
    group,
    oceanUniforms,
    mistUniforms,
    invUniforms,
    floes,
  };
}

// ─── Sleek Atmospheric Thermal Strata Overlay (Zero Boxy Frame!) ─────
function createThermalStrataOverlay() {
  const group = new THREE.Group();
  group.name = 'thermalStrataOverlay';

  // 5 feather-faded horizontal isothermal/index strata lines in the atmospheric slice
  const strataHeights = [0.65, 1.45, 2.25, 3.05, 3.85];
  const strataLines = [];
  for (let i = 0; i < strataHeights.length; i += 1) {
    const y = strataHeights[i];
    const line = createDashedLine(
      new THREE.Vector3(SCENE_X_MIN + 0.6, y, -0.45),
      new THREE.Vector3(SCENE_X_MAX - 0.2, y, -0.45),
      0xfde68a,
      0.34,
      0.38,
      0.22
    );
    line.userData.strataIndex = i;
    group.add(line);
    strataLines.push(line);
  }

  // Crisp subtle altitude ticks (1 m – 4 m) cleanly aligned on far-right margin
  for (let m = 1; m <= 4; m += 1) {
    const tickGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(SCENE_X_MAX - 0.15, m, -0.35),
      new THREE.Vector3(SCENE_X_MAX + 0.12, m, -0.35),
    ]);
    const tick = new THREE.Line(
      tickGeom,
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.42 })
    );
    group.add(tick);

    const lbl = createTextSprite(`${m} m`, {
      fontSize: 22,
      color: 'rgba(203, 213, 225, 0.72)',
      bg: null,
      borderColor: null,
      scale: 0.0074,
    });
    lbl.position.set(SCENE_X_MAX + 0.56, m, -0.25);
    group.add(lbl);
  }

  return { group, strataLines };
}

// ─── Detailed 3D Stylized Prop Builders ──────────────────────────────
function createArchedFrondGeometry() {
  const segs = 12;
  const length = 1.28;
  const positions = [];
  const indices = [];

  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    // Graceful upward arch then natural palm-frond droop
    const x = t * length;
    const y = Math.sin(t * Math.PI * 0.82) * 0.34 - t * t * 0.48;
    const halfW = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.24;
    const foldDrop = halfW * 0.34; // V-shaped natural leaflet fold along midrib

    // 3 vertices per cross-section: left leaflet tip, midrib ridge, right leaflet tip
    positions.push(x, y - foldDrop, -halfW);
    positions.push(x, y + 0.025 * (1 - t), 0);
    positions.push(x, y - foldDrop, halfW);

    if (i < segs) {
      const row = i * 3;
      const next = (i + 1) * 3;
      // Left blade quads
      indices.push(row, next, row + 1, row + 1, next, next + 1);
      // Right blade quads
      indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildPalmTreeGroup({ isGhost = false } = {}) {
  const g = new THREE.Group();
  const op = isGhost ? 0.50 : 1.0;

  const trunkMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0xfbbf24 : 0x8c5a32,
    emissive: isGhost ? 0xd97706 : 0x241307,
    emissiveIntensity: isGhost ? 0.48 : 0.12,
    roughness: 0.82,
    metalness: 0.04,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
    depthTest: !isGhost,
  });

  const ringMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0xfde68a : 0x5f3b1e,
    emissive: isGhost ? 0xb45309 : 0x000000,
    emissiveIntensity: isGhost ? 0.35 : 0.0,
    roughness: 0.9,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
    depthTest: !isGhost,
  });

  const leafMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x38bdf8 : 0x1e8e46,
    emissive: isGhost ? 0x0284c7 : 0x0a3818,
    emissiveIntensity: isGhost ? 0.55 : 0.22,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
    depthTest: !isGhost,
  });

  const youngLeafMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x7dd3fc : 0x4ade80,
    emissive: isGhost ? 0x0ea5e9 : 0x14532d,
    emissiveIntensity: isGhost ? 0.55 : 0.22,
    roughness: 0.48,
    metalness: 0.04,
    side: THREE.DoubleSide,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
    depthTest: !isGhost,
  });

  // Small desert oasis sand mound + shrub tufts at base of real palm
  if (!isGhost) {
    const mound = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: 0xc28446, roughness: 0.92 })
    );
    mound.scale.set(1.25, 0.32, 1.15);
    mound.position.set(0.02, -0.02, 0);
    g.add(mound);

    const tuftMat = new THREE.MeshStandardMaterial({
      color: 0x3f7d3a,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 5), tuftMat);
      blade.position.set(Math.cos(ang) * 0.26, 0.14, Math.sin(ang) * 0.24);
      blade.rotation.z = -Math.cos(ang) * 0.42;
      blade.rotation.x = Math.sin(ang) * 0.42;
      g.add(blade);
    }
  }

  // Gracefully curved segmented organic trunk rising from y = 0 to y = 2.18
  const segs = 10;
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < segs; i += 1) {
    const t = (i + 1) / segs;
    const nextX = Math.sin(t * 1.25) * 0.30;
    const nextY = t * 2.18;
    const dx = nextX - prevX;
    const dy = nextY - prevY;
    const len = Math.hypot(dx, dy);
    const rBot = 0.16 * (1 - t * 0.44);
    const rTop = 0.142 * (1 - t * 0.46);
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len + 0.035, 10), trunkMat);
    seg.position.set((prevX + nextX) * 0.5, (prevY + nextY) * 0.5, 0);
    seg.rotation.z = -Math.atan2(dx, dy);
    g.add(seg);

    // Subtle organic bark growth ring
    if (i < segs - 1) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rTop * 0.96, 0.018, 6, 12), ringMat);
      ring.position.set(nextX, nextY, 0);
      ring.rotation.x = Math.PI / 2;
      ring.rotation.y = Math.atan2(dx, dy);
      g.add(ring);
    }

    prevX = nextX;
    prevY = nextY;
  }

  // Multi-tiered lush 3D arching palm crown (12 fronds that gently sway in tick!)
  const crown = new THREE.Group();
  crown.position.set(prevX, prevY, 0);
  const frondGeom = createArchedFrondGeometry();
  const fronds = [];

  // Lower outer tier (7 fuller darker fronds) + upper inner tier (5 sun-kissed bright fronds)
  const lowerCount = 7;
  for (let i = 0; i < lowerCount; i += 1) {
    const yaw = (i / lowerCount) * Math.PI * 2 + 0.18;
    const fWrap = new THREE.Group();
    fWrap.rotation.y = yaw;
    const blade = new THREE.Mesh(frondGeom, leafMat);
    const basePitch = -0.14 + (i % 2) * 0.08;
    blade.rotation.z = basePitch;
    blade.scale.set(1.02, 1.0, 1.08);
    blade.userData.basePitch = basePitch;
    blade.userData.swayPhase = i * 1.1;
    fWrap.add(blade);
    crown.add(fWrap);
    fronds.push(blade);
  }

  const upperCount = 5;
  for (let i = 0; i < upperCount; i += 1) {
    const yaw = (i / upperCount) * Math.PI * 2 + 0.55;
    const fWrap = new THREE.Group();
    fWrap.rotation.y = yaw;
    const blade = new THREE.Mesh(frondGeom, youngLeafMat);
    const basePitch = 0.34 + (i % 2) * 0.10;
    blade.rotation.z = basePitch;
    blade.scale.set(0.82, 0.92, 0.88);
    blade.userData.basePitch = basePitch;
    blade.userData.swayPhase = i * 1.3 + 2.1;
    fWrap.add(blade);
    crown.add(fWrap);
    fronds.push(blade);
  }

  // Cluster of coconuts tucked right beneath the fronds
  const nutMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0xfbbf24 : 0x5c361a,
    roughness: 0.78,
    transparent: isGhost,
    opacity: op,
    depthWrite: !isGhost,
    depthTest: !isGhost,
  });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), nutMat);
    nut.position.set(Math.cos(a) * 0.11, -0.075, Math.sin(a) * 0.11);
    crown.add(nut);
  }

  g.add(crown);
  if (isGhost) {
    g.traverse((o) => {
      if (o.isMesh) o.renderOrder = 6;
    });
  }
  g.userData.crown = crown;
  g.userData.fronds = fronds;
  g.userData.crownLocalY = prevY;
  return g;
}

function buildDesertSunGroup(flareTex, { isGhost = false } = {}) {
  const g = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(isGhost ? 0.28 : 0.38, 24, 24),
    new THREE.MeshBasicMaterial({
      color: isGhost ? 0xfde68a : 0xfffbeb,
      transparent: isGhost,
      opacity: isGhost ? 0.58 : 1.0,
      depthWrite: !isGhost,
      depthTest: !isGhost,
      toneMapped: false,
    })
  );
  g.add(core);

  const innerCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flareTex,
      color: isGhost ? 0xfbbf24 : 0xfde047,
      transparent: true,
      opacity: isGhost ? 0.42 : 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: !isGhost,
      toneMapped: false,
    })
  );
  innerCorona.scale.setScalar(isGhost ? 1.55 : 2.35);
  g.add(innerCorona);

  const outerCorona = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flareTex,
      color: 0xf97316,
      transparent: true,
      opacity: isGhost ? 0.22 : 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: !isGhost,
      toneMapped: false,
    })
  );
  outerCorona.scale.setScalar(isGhost ? 2.4 : 4.2);
  g.add(outerCorona);

  if (isGhost) {
    g.traverse((o) => {
      o.renderOrder = 6;
    });
  }
  g.userData.innerCorona = innerCorona;
  g.userData.outerCorona = outerCorona;
  return g;
}

function buildCargoShipGroup({ isGhost = false, auraTex = null } = {}) {
  const g = new THREE.Group();
  const op = isGhost ? 0.54 : 1.0;

  const makeMat = (color, emissive = 0x000000, rough = 0.52, metal = 0.35) =>
    new THREE.MeshStandardMaterial({
      color,
      emissive: isGhost ? color : emissive,
      emissiveIntensity: isGhost ? 0.48 : 0.1,
      roughness: rough,
      metalness: isGhost ? 0.08 : metal,
      transparent: isGhost,
      opacity: op,
      depthWrite: !isGhost,
    });

  // Icebreaker-style raked red waterline keel
  const keel = new THREE.Mesh(
    new THREE.BoxGeometry(1.84, 0.18, 0.54),
    makeMat(isGhost ? 0x38bdf8 : 0xb91c1c, 0x220404, 0.55)
  );
  keel.position.set(0.02, 0.09, 0);
  g.add(keel);

  // Dark polar hull body
  const hull = new THREE.Mesh(
    new THREE.BoxGeometry(1.98, 0.34, 0.58),
    makeMat(isGhost ? 0x7dd3fc : 0x0f172a, 0x020617, 0.48, 0.45)
  );
  hull.position.set(0.06, 0.35, 0);
  g.add(hull);

  // Crisp white polar bulwark deck stripe
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(2.02, 0.045, 0.60),
    makeMat(isGhost ? 0xe0f2fe : 0xe2e8f0, 0x000000, 0.38, 0.15)
  );
  trim.position.set(0.07, 0.53, 0);
  g.add(trim);

  // Sculpted flared bow facing +X (toward observer)
  const bowShape = new THREE.Shape();
  bowShape.moveTo(0, -0.26);
  bowShape.lineTo(0.46, -0.26);
  bowShape.lineTo(0.72, 0.28);
  bowShape.lineTo(0, 0.28);
  bowShape.closePath();
  const bowGeom = new THREE.ExtrudeGeometry(bowShape, { depth: 0.54, bevelEnabled: false });
  bowGeom.translate(0, 0, -0.27);
  const bow = new THREE.Mesh(bowGeom, makeMat(isGhost ? 0x7dd3fc : 0x1e293b, 0x020617, 0.48, 0.45));
  bow.position.set(0.92, 0.26, 0);
  g.add(bow);

  // Stacked colorful polar cargo containers
  const colors = isGhost
    ? [0x38bdf8, 0x7dd3fc, 0xbae6fd]
    : [0xf97316, 0x0ea5e9, 0x10b981, 0xeab308];
  const rows = [
    [-0.14, 0.65, colors[0]],
    [0.34, 0.65, colors[1]],
    [0.82, 0.65, colors[2]],
    [-0.14, 0.87, colors[3 % colors.length]],
    [0.34, 0.87, colors[0]],
    [0.82, 0.87, colors[1]],
  ];
  for (const [cx, cy, c] of rows) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.20, 0.46), makeMat(c, 0x000000, 0.5, 0.22));
    box.position.set(cx, cy, 0);
    g.add(box);
  }

  // Multi-tier white Arctic bridge superstructure aft (-X side)
  const bridge = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.78, 0.52),
    makeMat(isGhost ? 0xe0f2fe : 0xe2e8f0, 0x000000, 0.38, 0.12)
  );
  bridge.position.set(-0.66, 0.90, 0);
  g.add(bridge);

  const bridgeWing = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.20, 0.66),
    makeMat(isGhost ? 0xf0f9ff : 0xf8fafc, 0x000000, 0.36, 0.12)
  );
  bridgeWing.position.set(-0.66, 1.36, 0);
  g.add(bridgeWing);

  // Warm glowing illuminated cabin & bridge windows (high contrast against cold Arctic twilight!)
  const winGlowMat = new THREE.MeshBasicMaterial({
    color: isGhost ? 0xe0f2fe : 0xfde047,
    transparent: isGhost,
    opacity: isGhost ? 0.72 : 1.0,
    toneMapped: false,
  });
  const bridgeWin = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.065, 0.58), winGlowMat);
  bridgeWin.position.set(-0.66, 1.36, 0);
  g.add(bridgeWin);

  // Individual cabin porthole lights along bridge side
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const pLight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.545), winGlowMat);
      pLight.position.set(-0.80 + col * 0.14, 0.78 + row * 0.22, 0);
      g.add(pLight);
    }
  }

  // Red polar funnel with crisp white band
  const funnel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.105, 0.48, 12),
    makeMat(isGhost ? 0x38bdf8 : 0xdc2626, 0x220404, 0.45)
  );
  funnel.position.set(-0.88, 1.38, 0);
  funnel.rotation.z = 0.08;
  g.add(funnel);

  const funnelBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.095, 0.098, 0.09, 12),
    makeMat(isGhost ? 0xe0f2fe : 0xf8fafc, 0x000000, 0.4)
  );
  funnelBand.position.set(-0.88, 1.44, 0);
  funnelBand.rotation.z = 0.08;
  g.add(funnelBand);

  // Radar mast + glowing navigation beacon
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.03, 0.58, 8),
    makeMat(isGhost ? 0xbae6fd : 0xcbd5e1, 0x000000, 0.4, 0.6)
  );
  mast.position.set(-0.58, 1.72, 0);
  g.add(mast);

  const crossArm = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.025, 0.34),
    makeMat(isGhost ? 0xbae6fd : 0xcbd5e1, 0x000000, 0.4, 0.6)
  );
  crossArm.position.set(-0.58, 1.84, 0);
  g.add(crossArm);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.042, 10, 10),
    new THREE.MeshBasicMaterial({
      color: isGhost ? 0x7dd3fc : 0xf97316,
      transparent: isGhost,
      opacity: op,
      toneMapped: false,
    })
  );
  beacon.position.set(-0.58, 2.02, 0);
  g.add(beacon);

  // Animated chimney smoke plume puffs (real polar vessel)
  const smokePuffs = [];
  if (!isGhost) {
    for (let i = 0; i < 6; i += 1) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 10, 10),
        new THREE.MeshBasicMaterial({
          color: 0xcbd5e1,
          transparent: true,
          opacity: 0.25,
          depthWrite: false,
        })
      );
      puff.userData.phase = i / 6;
      g.add(puff);
      smokePuffs.push(puff);
    }
  }

  // Ethereal looming atmospheric halo behind floating ghost ship
  if (isGhost && auraTex) {
    const aura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: auraTex,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    aura.position.set(0.05, 0.85, -0.15);
    aura.scale.set(4.2, 2.4, 1);
    g.add(aura);
    g.userData.aura = aura;
  }

  g.userData.smokePuffs = smokePuffs;
  g.userData.beacon = beacon;
  g.userData.refY = 1.05;
  return g;
}

/**
 * Glossy 3D Observer Eye matching Periscope's rich sclera, sapphire iris, pupil,
 * specular glints, curved 3D eyelids, and upper eyelashes (gaze facing -X).
 */
function buildObserverEyeGroup(irisTex) {
  const g = new THREE.Group();
  g.name = 'observerEye';

  // Glossy porcelain-white 3D Sclera
  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.45, 28, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.14,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    })
  );
  sclera.scale.set(0.92, 0.86, 0.86);
  g.add(sclera);

  // Rich procedural Sapphire Iris disc facing -X
  const iris = new THREE.Mesh(
    new THREE.CircleGeometry(0.245, 32),
    new THREE.MeshBasicMaterial({
      map: irisTex,
      side: THREE.DoubleSide,
    })
  );
  iris.rotation.y = -Math.PI / 2;
  iris.position.set(-0.412, 0, 0);
  g.add(iris);

  // Deep obsidian pupil
  const pupil = new THREE.Mesh(
    new THREE.CircleGeometry(0.112, 24),
    new THREE.MeshBasicMaterial({ color: 0x020617, side: THREE.DoubleSide })
  );
  pupil.rotation.y = -Math.PI / 2;
  pupil.position.set(-0.422, 0, 0);
  g.add(pupil);

  // Primary & secondary crisp white specular window catchlights
  const glint1 = new THREE.Mesh(
    new THREE.CircleGeometry(0.042, 14),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false })
  );
  glint1.rotation.y = -Math.PI / 2;
  glint1.position.set(-0.43, 0.082, 0.072);
  g.add(glint1);

  const glint2 = new THREE.Mesh(
    new THREE.CircleGeometry(0.018, 12),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, side: THREE.DoubleSide, toneMapped: false })
  );
  glint2.rotation.y = -Math.PI / 2;
  glint2.position.set(-0.43, -0.055, -0.068);
  g.add(glint2);

  // Glossy transparent cornea dome curving slightly outward over iris
  const cornea = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.42),
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.04,
      metalness: 0.0,
      transparent: true,
      opacity: 0.24,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );
  cornea.rotation.z = Math.PI / 2;
  cornea.position.set(-0.24, 0, 0);
  g.add(cornea);

  // Stylized upper & lower 3D eyelid rims embracing the eyeball
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0x1e293b,
    emissiveIntensity: 0.3,
    roughness: 0.35,
    metalness: 0.35,
  });
  const makeLidTube = (sign) => {
    const pts = [];
    for (let i = 0; i <= 18; i += 1) {
      const t = i / 18;
      const a = -0.82 + t * 1.64;
      pts.push(
        new THREE.Vector3(
          -(Math.cos(a) * 0.48 - 0.04),
          sign * (0.14 + Math.cos(a * 1.1) * 0.34),
          Math.sin(a) * 0.44
        )
      );
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.024, 8, false), lidMat);
  };
  g.add(makeLidTube(1), makeLidTube(-1));

  // Crisp upper eyelashes fanning gently toward -X
  const lashMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  for (const ang of [-0.52, -0.18, 0.18, 0.52]) {
    const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.007, 0.17, 6), lashMat);
    lash.position.set(-0.31, 0.44, Math.sin(ang) * 0.33);
    lash.rotation.z = 0.72;
    lash.rotation.y = ang * 0.55;
    g.add(lash);
  }

  return g;
}

// ─── Upgraded Observer Horizon Preview Canvas (Bottom-Left Card) ─────
function drawPalm2D(ctx, x, baseY, scale, inverted, alpha = 1.0, shimmerPhase = 0) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, baseY);
  if (inverted) ctx.scale(1, -1);

  // Curved textured trunk
  ctx.strokeStyle = inverted ? '#d97706' : '#78350f';
  ctx.lineWidth = Math.max(2, 5.8 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(10 * scale + shimmerPhase, -28 * scale, 6 * scale, -55 * scale);
  ctx.stroke();

  // Warm sunlit trunk rim highlight
  if (!inverted) {
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = Math.max(1, 1.8 * scale);
    ctx.beginPath();
    ctx.moveTo(-1 * scale, -3 * scale);
    ctx.quadraticCurveTo(8 * scale, -28 * scale, 4.5 * scale, -54 * scale);
    ctx.stroke();
  }

  // Lush arching fronds
  const cx = 6 * scale;
  const cy = -55 * scale;
  const frondSpecs = [
    [-28, -10, -16, -24],
    [-30, 8, -16, -6],
    [-14, -30, -3, -17],
    [16, -30, 6, -16],
    [30, -8, 19, -20],
    [26, 12, 15, -4],
    [0, -24, 4, -14],
  ];
  ctx.strokeStyle = inverted ? '#38bdf8' : '#15803d';
  ctx.lineWidth = Math.max(1.5, 3.8 * scale);
  for (const [ex, ey, qx, qy] of frondSpecs) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.quadraticCurveTo(cx + qx * scale, cy + qy * scale, cx + ex * scale, cy + ey * scale);
    ctx.stroke();
  }
  if (!inverted) {
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = Math.max(1, 1.6 * scale);
    for (let i = 0; i < 4; i += 1) {
      const [ex, ey, qx, qy] = frondSpecs[i];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + qx * scale * 0.85, cy + qy * scale * 0.85, cx + ex * scale * 0.82, cy + ey * scale * 0.82);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawShip2D(ctx, x, waterY, scale, alpha = 1.0, isGhost = false) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, waterY);
  ctx.scale(scale, scale);

  // Dark hull with flared bow
  ctx.fillStyle = isGhost ? '#7dd3fc' : '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-31, -8);
  ctx.lineTo(29, -8);
  ctx.lineTo(38, -17);
  ctx.lineTo(-31, -17);
  ctx.closePath();
  ctx.fill();

  // Red waterline
  ctx.fillStyle = isGhost ? '#38bdf8' : '#b91c1c';
  ctx.fillRect(-31, -8, 60, 6);

  // White bulwark trim
  ctx.fillStyle = isGhost ? '#e0f2fe' : '#e2e8f0';
  ctx.fillRect(-31, -18, 68, 1.8);

  // Stacked polar cargo containers
  ctx.fillStyle = isGhost ? '#bae6fd' : '#f97316';
  ctx.fillRect(-10, -25, 13, 7);
  ctx.fillStyle = isGhost ? '#7dd3fc' : '#0ea5e9';
  ctx.fillRect(5, -25, 13, 7);
  ctx.fillStyle = isGhost ? '#e0f2fe' : '#eab308';
  ctx.fillRect(-2, -32, 13, 7);

  // White bridge & glowing amber cabin windows
  ctx.fillStyle = isGhost ? '#e0f2fe' : '#f1f5f9';
  ctx.fillRect(-29, -34, 14, 16);
  ctx.fillStyle = isGhost ? '#f0f9ff' : '#fde047';
  ctx.fillRect(-28, -32, 12, 2.5);
  ctx.fillRect(-27, -26, 3, 2);
  ctx.fillRect(-22, -26, 3, 2);

  // Funnel
  ctx.fillStyle = isGhost ? '#38bdf8' : '#dc2626';
  ctx.fillRect(-31, -42, 6, 9);

  // Mast & beacon
  ctx.strokeStyle = isGhost ? '#e0f2fe' : '#cbd5e1';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-22, -34);
  ctx.lineTo(-22, -48);
  ctx.stroke();

  if (!isGhost) {
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(-22, -48, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawImagePreview(ctx, w, h, params, trace) {
  const isInferior = params.mirageType === 'inferior';
  const strength = clamp((params.tempDelta - 10) / 70, 0, 1);
  const hasMirage = trace.turned || Math.abs(trace.endAngleDeg) < 2.2;

  ctx.clearRect(0, 0, w, h);

  if (isInferior) {
    const horizonY = Math.round(h * 0.52);

    // Rich desert golden-hour sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0.0, '#091b38');
    sky.addColorStop(0.45, '#1d4ed8');
    sky.addColorStop(0.78, '#ea8c32');
    sky.addColorStop(1.0, '#fde047');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // Radiant layered desert sun glow
    const sunX = w * 0.25;
    const sunY = horizonY * 0.36;
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 38);
    sunGlow.addColorStop(0.0, 'rgba(255, 253, 235, 1.0)');
    sunGlow.addColorStop(0.28, 'rgba(253, 224, 71, 0.72)');
    sunGlow.addColorStop(0.65, 'rgba(251, 146, 60, 0.24)');
    sunGlow.addColorStop(1.0, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 38, 0, Math.PI * 2);
    ctx.fill();

    // Silhouetted distant rolling ochre desert dunes along the horizon
    ctx.fillStyle = '#9a5425';
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.quadraticCurveTo(w * 0.18, horizonY - 14, w * 0.36, horizonY - 4);
    ctx.quadraticCurveTo(w * 0.58, horizonY - 12, w * 0.78, horizonY - 6);
    ctx.quadraticCurveTo(w * 0.90, horizonY - 15, w, horizonY - 4);
    ctx.lineTo(w, horizonY + 2);
    ctx.lineTo(0, horizonY + 2);
    ctx.closePath();
    ctx.fill();

    // Sun-baked ochre desert sand flanking perspective asphalt highway
    const desertFloor = ctx.createLinearGradient(0, horizonY, 0, h);
    desertFloor.addColorStop(0.0, '#b86b32');
    desertFloor.addColorStop(0.45, '#8c4b21');
    desertFloor.addColorStop(1.0, '#542c15');
    ctx.fillStyle = desertFloor;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Perspective trapezoidal asphalt highway converging toward horizon
    const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    roadGrad.addColorStop(0.0, '#44403c');
    roadGrad.addColorStop(0.32, '#292524');
    roadGrad.addColorStop(1.0, '#181615');
    ctx.fillStyle = roadGrad;
    ctx.beginPath();
    ctx.moveTo(w * 0.34, horizonY);
    ctx.lineTo(w * 0.70, horizonY);
    ctx.lineTo(w * 0.98, h);
    ctx.lineTo(w * 0.04, h);
    ctx.closePath();
    ctx.fill();

    // Crisp perspective white shoulder lines + foreshortened yellow center dashes
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(w * 0.355, horizonY);
    ctx.lineTo(w * 0.09, h);
    ctx.moveTo(w * 0.685, horizonY);
    ctx.lineTo(w * 0.93, h);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(w * 0.52, horizonY + 12);
    ctx.lineTo(w * 0.517, horizonY + 22);
    ctx.moveTo(w * 0.515, horizonY + 34);
    ctx.lineTo(w * 0.51, horizonY + 52);
    ctx.moveTo(w * 0.506, horizonY + 64);
    ctx.lineTo(w * 0.50, h - 2);
    ctx.stroke();

    // Shimmering liquid-mirror "water puddle" reflection of blue sky & gold sun on the hot road
    if (hasMirage) {
      const puddleOp = 0.36 + 0.48 * strength;
      const puddle = ctx.createLinearGradient(0, horizonY, 0, horizonY + 48);
      puddle.addColorStop(0.0, `rgba(125, 211, 252, ${puddleOp})`);
      puddle.addColorStop(0.38, `rgba(186, 230, 253, ${puddleOp * 0.85})`);
      puddle.addColorStop(0.68, `rgba(253, 224, 71, ${puddleOp * 0.55})`);
      puddle.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = puddle;
      ctx.beginPath();
      ctx.ellipse(w * 0.53, horizonY + 17, w * 0.34, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wavy golden inverted sun glint shimmering in the puddle
      ctx.fillStyle = `rgba(254, 240, 138, ${0.42 * puddleOp})`;
      for (let i = 0; i < 4; i += 1) {
        const wy = horizonY + 7 + i * 6;
        const ww = 18 - i * 3;
        ctx.fillRect(w * 0.34 - ww * 0.5 + (i % 2) * 3, wy, ww, 2);
      }
    }

    // Real upright oasis palm tree above horizon
    drawPalm2D(ctx, w * 0.58, horizonY, 0.94, false, 1.0);

    // Shimmering wave-sliced inverted mirage palm beneath horizon
    const mirAlpha = trace.turned ? 0.64 + 0.26 * strength : hasMirage ? 0.32 : 0.08;
    if (mirAlpha > 0.1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();
      drawPalm2D(ctx, w * 0.58, horizonY + 2, 0.86, true, mirAlpha, 1.8);
      // Horizontal heat-wave refraction scan ripples slicing the reflection
      for (let yy = horizonY + 4; yy < h; yy += 5) {
        ctx.fillStyle = yy % 10 < 5 ? 'rgba(41, 37, 36, 0.32)' : 'rgba(186, 230, 253, 0.16)';
        ctx.fillRect(0, yy, w, 1.5);
      }
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText('REAL OBJECT', 8, 13);
    ctx.fillStyle = trace.turned ? '#fde68a' : 'rgba(203, 213, 225, 0.65)';
    ctx.fillText(trace.turned ? 'INVERTED MIRAGE ↓' : 'FAINT HEAT SHIMMER', 8, h - 7);
  } else {
    const horizonY = Math.round(h * 0.68);

    // Polar twilight sky with glowing warm golden temperature-inversion band aloft!
    const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0.0, '#071326');
    sky.addColorStop(0.24, `rgba(${Math.round(165 + 65 * strength)}, ${Math.round(98 + 42 * strength)}, 42, 1)`);
    sky.addColorStop(0.46, '#1e3a5f');
    sky.addColorStop(0.78, '#38bdf8');
    sky.addColorStop(1.0, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizonY);

    // Distant sculpted crystalline Arctic icebergs lining the icy horizon
    const drawBerg2D = (bx, bw, bh, shade) => {
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(bx - bw * 0.5, horizonY + 1);
      ctx.lineTo(bx - bw * 0.18, horizonY - bh);
      ctx.lineTo(bx + bw * 0.08, horizonY - bh * 0.72);
      ctx.lineTo(bx + bw * 0.25, horizonY - bh * 0.88);
      ctx.lineTo(bx + bw * 0.5, horizonY + 1);
      ctx.closePath();
      ctx.fill();
    };
    drawBerg2D(w * 0.16, 46, 20, 'rgba(224, 242, 254, 0.82)');
    drawBerg2D(w * 0.84, 52, 24, 'rgba(186, 230, 253, 0.80)');
    drawBerg2D(w * 0.72, 28, 12, 'rgba(125, 211, 252, 0.62)');

    // Rippling dark-Arctic ocean below horizon
    const sea = ctx.createLinearGradient(0, horizonY, 0, h);
    sea.addColorStop(0.0, '#0369a1');
    sea.addColorStop(0.35, '#07406b');
    sea.addColorStop(1.0, '#041b33');
    ctx.fillStyle = sea;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Sparkling horizontal Arctic ocean wave glints
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.45)';
    ctx.lineWidth = 1.25;
    for (let i = 0; i < 9; i += 1) {
      const rx = 12 + ((i * 39) % (w - 34));
      const ry = horizonY + 6 + (i % 4) * 11;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 18 + (i % 3) * 8, ry);
      ctx.stroke();
    }

    // Real Arctic cargo ship sitting on the horizon
    drawShip2D(ctx, w * 0.5, horizonY + 4, 0.98, 1.0, false);

    // Ethereal luminous elevated superior mirage ship hovering in the sky above
    const elevOffset = clamp((params.launchAngle + 0.8) * 5.2, 38, 72);
    const mirAlpha = trace.turned ? 0.68 + 0.25 * strength : hasMirage ? 0.34 : 0.1;
    if (mirAlpha > 0.12) {
      const halo = ctx.createRadialGradient(
        w * 0.5,
        horizonY - elevOffset,
        6,
        w * 0.5,
        horizonY - elevOffset,
        46
      );
      halo.addColorStop(0.0, `rgba(186, 230, 253, ${0.42 * mirAlpha})`);
      halo.addColorStop(0.6, `rgba(56, 189, 248, ${0.18 * mirAlpha})`);
      halo.addColorStop(1.0, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(w * 0.5, horizonY - elevOffset, 46, 0, Math.PI * 2);
      ctx.fill();

      drawShip2D(ctx, w * 0.5, horizonY - elevOffset + 13, 0.92, mirAlpha, true);

      // Subtle atmospheric looming shimmer lines across ghost ship
      ctx.fillStyle = 'rgba(224, 242, 254, 0.22)';
      for (let sy = horizonY - elevOffset - 18; sy < horizonY - elevOffset + 8; sy += 6) {
        ctx.fillRect(w * 0.5 - 36, sy, 72, 1.1);
      }

      // Dashed vertical looming displacement indicator
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.52)';
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + 38, horizonY - 10);
      ctx.lineTo(w * 0.5 + 38, horizonY - elevOffset + 4);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = trace.turned ? '#bae6fd' : 'rgba(226, 232, 240, 0.65)';
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillText(trace.turned ? 'FLOATING MIRAGE ↑' : 'ELEVATED SKY LAYER', 8, 13);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
    ctx.fillText('REAL SHIP (HORIZON)', 8, h - 7);
  }
}

// ─── Ray Arrow Cone & Travelling Photon Pulse Builders ───────────────
function buildArrowCone(color) {
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.115, 0.32, 14),
    new THREE.MeshBasicMaterial({ color, toneMapped: false })
  );
  cone.rotation.z = -Math.PI / 2;
  cone.renderOrder = 10;
  return cone;
}

function buildPhotonPulse(flareTex) {
  const g = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.048, 0.22, 6, 10),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    })
  );
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: flareTex,
      color: COLORS.inferiorRay,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  halo.scale.setScalar(0.68);
  g.add(halo, core);
  g.renderOrder = 11;
  g.userData.core = core;
  g.userData.halo = halo;
  return g;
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
  hideOpticalBench: true,
  sceneBackground: 0x0a1324,
  description:
    'Trace curved light rays through thermally stratified air using exact continuous Snell’s Law to form desert road (inferior) and icy sea (superior) mirages.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [0.55, 3.35, 16.2],
    target3D: [0.0, 1.65, 0],
    view2D: 'side',
    orthoHeight: 10.6,
    target2D: [0.0, 1.65, 0],
  },
  defaultParams: {
    mirageType: 'inferior',
    atmoModel: 'continuous',
    launchAngle: -7.0,
    tempDelta: 70,
    observerHeight: 1.1,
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
      key: 'atmoModel',
      type: 'segmented',
      label: 'Atmosphere Model',
      options: [
        { label: 'Continuous Gradient', value: 'continuous' },
        { label: 'Discrete 5-Layer Slabs', value: 'discrete' },
      ],
      hint: 'Switch to 5 discrete air slabs to see step-by-step θ₁ < θ₂ < θ₃ → TIR exam ray diagram!',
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

    const managedTextures = [];

    // Procedural glow & iris textures
    const sunFlareTex = createStarburstFlareTexture({
      inner: 'rgba(255, 253, 235, 1.0)',
      mid: 'rgba(251, 191, 36, 0.56)',
      outer: 'rgba(249, 115, 22, 0.0)',
      rays: true,
    });
    const cyanFlareTex = createStarburstFlareTexture({
      inner: 'rgba(240, 249, 255, 1.0)',
      mid: 'rgba(56, 189, 248, 0.55)',
      outer: 'rgba(14, 165, 233, 0.0)',
      rays: true,
    });
    const softGlowTex = createStarburstFlareTexture({
      inner: 'rgba(255, 255, 255, 0.92)',
      mid: 'rgba(186, 230, 253, 0.42)',
      outer: 'rgba(56, 189, 248, 0.0)',
      rays: false,
    });
    const irisTex = createSapphireIrisTexture();
    managedTextures.push(sunFlareTex, cyanFlareTex, softGlowTex, irisTex);

    // 1. Full 3D Open-World Atmospheric Sky Dome (ZERO rectangular card edges!)
    const skyDome = createSkyDome();
    root.add(skyDome.mesh);

    // 2. Open-World Environments (Inferior Desert Highway & Superior Arctic Ocean)
    const desertEnv = createDesertHighwayEnvironment(managedTextures);
    root.add(desertEnv.group);

    const arcticEnv = createArcticOceanEnvironment();
    arcticEnv.group.visible = false;
    root.add(arcticEnv.group);

    // 3. Sleek Translucent Horizontal Thermal/Index Strata Guide Lines
    const strata = createThermalStrataOverlay();
    root.add(strata.group);

    // 3b. Discrete 5-Layer Air Slabs Exam Overlay (hidden in continuous mode)
    const discreteGroup = new THREE.Group();
    discreteGroup.name = 'discreteModeOverlay';
    discreteGroup.visible = false;
    const discreteSlabs = createDiscreteSlabsVisual();
    const discreteRayGroup = new THREE.Group();
    discreteRayGroup.name = 'discretePiecewiseRay';
    const discreteNormalsGroup = new THREE.Group();
    discreteNormalsGroup.name = 'discreteBoundaryMarkers';
    const slabPillsGroup = new THREE.Group();
    slabPillsGroup.name = 'discreteSlabIndexPills';
    discreteGroup.add(discreteSlabs.group, discreteRayGroup, discreteNormalsGroup, slabPillsGroup);
    root.add(discreteGroup);

    // Subtle ground horizon guide along y = 0 in the ray plane
    const horizonLine = createDashedLine(
      new THREE.Vector3(SCENE_X_MIN, GROUND_Y + 0.025, RAY_Z - 0.02),
      new THREE.Vector3(SCENE_X_MAX, GROUND_Y + 0.025, RAY_Z - 0.02),
      0xfde68a,
      0.38,
      0.26,
      0.42
    );
    root.add(horizonLine);

    // 4. Distant 3D Props (Inferior: Oasis Palm on golden roadside sand + Glowing Sun; Superior: Polar Cargo Ship)
    const palmReal = buildPalmTreeGroup({ isGhost: false });
    palmReal.position.set(OBJ_X - 0.12, GROUND_Y, -0.92);
    root.add(palmReal);

    const sunReal = buildDesertSunGroup(sunFlareTex, { isGhost: false });
    sunReal.position.set(OBJ_X - 0.45, 3.85, -1.65);
    root.add(sunReal);

    const shipReal = buildCargoShipGroup({ isGhost: false });
    shipReal.position.set(OBJ_X + 0.15, GROUND_Y, 0);
    root.add(shipReal);

    // Shimmering Ghosted Virtual Mirage Images
    const palmGhost = buildPalmTreeGroup({ isGhost: true });
    palmGhost.scale.set(0.88, -0.82, 0.88); // Inverted inferior mirage beneath the hot road
    root.add(palmGhost);

    const sunGhost = buildDesertSunGroup(sunFlareTex, { isGhost: true });
    sunGhost.position.set(OBJ_X - 0.45, -1.65, -1.25);
    root.add(sunGhost);

    const shipGhost = buildCargoShipGroup({ isGhost: true, auraTex: softGlowTex });
    shipGhost.scale.setScalar(0.94); // Ethereal floating superior mirage above Arctic sea
    root.add(shipGhost);

    // 5. Glossy 3D Observer Eye & Sleek Titanium Altitude Post
    const eyeGroup = buildObserverEyeGroup(irisTex);
    root.add(eyeGroup);

    const standMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.32,
      metalness: 0.82,
    });
    const eyeStand = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 1, 12), standMat);
    root.add(eyeStand);
    const eyeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 0.10, 18), standMat);
    eyeBase.position.set(EYE_X, GROUND_Y + 0.05, 0);
    root.add(eyeBase);

    // 6. Luminous Multi-Layered Curved Optical Ray + Travelling Photon Pulses
    const rayCoreMat = new THREE.MeshBasicMaterial({
      color: COLORS.inferiorCore,
      transparent: true,
      opacity: 0.98,
      toneMapped: false,
    });
    const rayTubeMat = new THREE.MeshBasicMaterial({
      color: COLORS.inferiorRay,
      transparent: true,
      opacity: 0.90,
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
    const rayCoreMesh = new THREE.Mesh(new THREE.BufferGeometry(), rayCoreMat);
    const rayTubeMesh = new THREE.Mesh(new THREE.BufferGeometry(), rayTubeMat);
    const rayHaloMesh = new THREE.Mesh(new THREE.BufferGeometry(), rayHaloMat);
    rayCoreMesh.renderOrder = 9;
    rayTubeMesh.renderOrder = 8;
    rayHaloMesh.renderOrder = 7;
    root.add(rayHaloMesh, rayTubeMesh, rayCoreMesh);

    const arrowCones = [buildArrowCone(COLORS.inferiorRay), buildArrowCone(COLORS.inferiorRay)];
    arrowCones.forEach((c) => root.add(c));

    const photonPulses = [];
    for (let i = 0; i < PHOTON_COUNT; i += 1) {
      const p = buildPhotonPulse(softGlowTex);
      p.visible = false;
      root.add(p);
      photonPulses.push(p);
    }

    // Faint straight direct reference ray from real object to observer eye
    const directRefRay = createLaserRay(COLORS.directRef, 0.016, 0.042);
    root.add(directRefRay);

    // Straight dashed virtual backward line-of-sight extension from observer eye
    const virtualExtLine = createDashedLine(
      new THREE.Vector3(EYE_X, 1.1, RAY_Z),
      new THREE.Vector3(OBJ_X, -0.5, RAY_Z),
      COLORS.virtualExt,
      0.24,
      0.16,
      0.9
    );
    virtualExtLine.material.depthTest = false;
    virtualExtLine.renderOrder = 9;
    root.add(virtualExtLine);

    // Apparent virtual image target ring at x = OBJ_X
    const virtualMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.18, 28),
      new THREE.MeshBasicMaterial({
        color: COLORS.virtualExt,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        toneMapped: false,
      })
    );
    virtualMarker.position.set(OBJ_X, -0.5, RAY_Z + 0.02);
    virtualMarker.renderOrder = 10;
    root.add(virtualMarker);

    // Pulsing Golden / Cyan Turning-Point Flare + Drop Guide Line
    const turnDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false })
    );
    const turnHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 18, 18),
      new THREE.MeshBasicMaterial({
        color: COLORS.turnDot,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const turnFlare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sunFlareTex,
        color: COLORS.turnDot,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    turnFlare.scale.setScalar(1.35);
    turnDot.add(turnHalo, turnFlare);
    turnDot.renderOrder = 12;
    root.add(turnDot);

    const turnDropLine = createDashedLine(
      new THREE.Vector3(0, 0, RAY_Z),
      new THREE.Vector3(0, 1, RAY_Z),
      COLORS.turnDot,
      0.16,
      0.12,
      0.68
    );
    turnDropLine.renderOrder = 7;
    root.add(turnDropLine);

    state = {
      ui,
      root,
      managedTextures,
      sunFlareTex,
      cyanFlareTex,
      skyDome,
      desertEnv,
      arcticEnv,
      strata,
      discreteGroup,
      discreteSlabs,
      discreteRayGroup,
      discreteNormalsGroup,
      slabPillsGroup,
      horizonLine,
      palmReal,
      sunReal,
      shipReal,
      palmGhost,
      sunGhost,
      shipGhost,
      eyeGroup,
      eyeStand,
      rayCoreMesh,
      rayTubeMesh,
      rayHaloMesh,
      rayCoreMat,
      rayTubeMat,
      rayHaloMat,
      arrowCones,
      photonPulses,
      rayCurve: null,
      turnCurveU: 0.5,
      directRefRay,
      virtualExtLine,
      virtualMarker,
      turnDot,
      turnHalo,
      turnFlare,
      turnDropLine,
      eyeLabel: null,
      objLabel: null,
      turnLabel: null,
      virtualLabel: null,
      groundLabel: null,
      topStrataLabel: null,
      lowStrataLabel: null,
      lastMirageType: null,
      lastStrataKey: null,
      lastDiscretePillKey: null,
      currentMirageType: 'inferior',
      currentAtmoModel: 'continuous',
      tirBoundaryIndex: -1,
      currentTurned: false,
      currentGhostBaseOp: 0.5,
      currentPalmGhostBaseX: OBJ_X - 0.12,
      currentShipGhostBaseY: 2.05,
    };
  },

  update(params) {
    if (!state) return;
    const {
      mirageType = 'inferior',
      atmoModel = 'continuous',
      launchAngle = -7.0,
      tempDelta = 70,
      observerHeight = 1.1,
      showVirtualExt = true,
    } = params;

    const isInferior = mirageType === 'inferior';
    const isDiscrete = atmoModel === 'discrete';

    // Smoothly auto-select an ideal turning angle whenever user switches Inferior <-> Superior
    if (state.lastMirageType !== null && state.lastMirageType !== mirageType) {
      state.lastMirageType = mirageType;
      const probe = isDiscrete
        ? traceDiscreteMirageRay(mirageType, launchAngle, tempDelta, observerHeight)
        : traceMirageRay(mirageType, launchAngle, tempDelta, observerHeight);
      const wrongSign = isInferior ? launchAngle >= 0 : launchAngle <= 0;
      if (wrongSign || !probe.turned) {
        const idealAngle = chooseIdealLaunchAngle(mirageType, tempDelta, observerHeight, atmoModel);
        if (Math.abs(idealAngle - launchAngle) > 0.05 && typeof state.ui.setParams === 'function') {
          state.ui.setParams({ launchAngle: idealAngle });
          return;
        }
      }
    }

    state.currentMirageType = mirageType;
    state.currentAtmoModel = atmoModel;
    const strength = clamp((tempDelta - 10) / 70, 0, 1);

    // 1. Update 3D Open-World Atmosphere & Environment Shaders
    state.skyDome.uniforms.uIsInferior.value = isInferior ? 1.0 : 0.0;
    state.skyDome.uniforms.uStrength.value = strength;

    state.desertEnv.group.visible = isInferior;
    state.arcticEnv.group.visible = !isInferior;
    state.desertEnv.desertUniforms.uStrength.value = strength;
    state.desertEnv.roadUniforms.uStrength.value = strength;
    state.desertEnv.puddleUniforms.uStrength.value = strength;
    state.desertEnv.wispUniforms.uStrength.value = strength;
    state.arcticEnv.oceanUniforms.uStrength.value = strength;
    state.arcticEnv.mistUniforms.uStrength.value = strength;
    state.arcticEnv.invUniforms.uStrength.value = strength;

    // Toggle continuous strata guide lines vs crisp discrete 5-slab overlay
    state.strata.group.visible = !isDiscrete;
    state.discreteGroup.visible = isDiscrete;

    // Update subtle strata guide lines & right/top margin labels when mode, model, or ΔT changes
    state.lastMirageType = mirageType;
    const strataKey = `${mirageType}:${atmoModel}:${Math.round(tempDelta)}`;
    if (state.lastStrataKey !== strataKey) {
      state.lastStrataKey = strataKey;

      state.strata.strataLines.forEach((line, idx) => {
        const t = idx / (state.strata.strataLines.length - 1); // 0 = bottom, 1 = top
        if (isInferior) {
          line.material.color.setHex(t < 0.45 ? 0xfb923c : 0x7dd3fc);
          line.material.opacity = 0.14 + (1 - t) * 0.14;
        } else {
          line.material.color.setHex(t > 0.55 ? 0xfbbf24 : 0x38bdf8);
          line.material.opacity = 0.14 + t * 0.14;
        }
      });
      state.horizonLine.material.color.setHex(isInferior ? 0xfde68a : 0x7dd3fc);

      if (!isDiscrete) {
        // Sleek unobtrusive strata annotations on the RIGHT / TOP margin (ZERO overlap with bottom-left Preview Card!)
        replaceSprite(
          'topStrataLabel',
          state.root,
          isInferior ? 'Cool, dense air · High n' : `Warm inversion · Low n (ΔT=${Math.round(tempDelta)}°C)`,
          new THREE.Vector3(3.75, 4.35, -0.1),
          {
            fontSize: 23,
            color: isInferior ? '#bae6fd' : '#fed7aa',
            bg: 'rgba(8, 15, 29, 0.62)',
            borderColor: isInferior ? 'rgba(56, 189, 248, 0.35)' : 'rgba(251, 146, 60, 0.42)',
            scale: 0.0076,
          }
        );
        replaceSprite(
          'lowStrataLabel',
          state.root,
          isInferior ? `Hot, less dense air · Low n (ΔT=${Math.round(tempDelta)}°C)` : 'Cold, dense air · High n',
          new THREE.Vector3(3.45, 0.28, -0.1),
          {
            fontSize: 23,
            color: isInferior ? '#fed7aa' : '#bae6fd',
            bg: 'rgba(8, 15, 29, 0.66)',
            borderColor: isInferior ? 'rgba(251, 146, 60, 0.45)' : 'rgba(56, 189, 248, 0.4)',
            scale: 0.0076,
          }
        );
      } else {
        // In discrete mode, right-margin n₁..n₅ pills & top caption carry the strata readout cleanly
        replaceSprite('topStrataLabel', state.root, null);
        replaceSprite('lowStrataLabel', state.root, null);
      }
    }

    // 2. Trace ray: exact continuous RK4 (default) or piecewise-straight discrete 5-slab Snell + TIR
    const trace = isDiscrete
      ? traceDiscreteMirageRay(mirageType, launchAngle, tempDelta, observerHeight)
      : traceMirageRay(mirageType, launchAngle, tempDelta, observerHeight);
    state.currentTurned = trace.turned;
    state.tirBoundaryIndex = isDiscrete ? trace.tirBoundaryIndex : -1;

    // Update discrete 5-slab glass shading & live n₁..n₅ right-margin pills
    if (isDiscrete) {
      const coolCol = new THREE.Color(0x38bdf8);
      const midCol = new THREE.Color(0x94a3b8);
      const warmCol = new THREE.Color(0xf97316);
      const tmpCol = new THREE.Color();

      for (let k = 0; k < SLAB_COUNT; k += 1) {
        const slab = trace.slabs[k];
        // tWarm = 0 (densest cool n₁) .. 1 (rarest warm n₅)
        const tWarm = (slab.rank - 1) / (SLAB_COUNT - 1);
        if (tWarm < 0.5) {
          tmpCol.copy(coolCol).lerp(midCol, tWarm * 2);
        } else {
          tmpCol.copy(midCol).lerp(warmCol, (tWarm - 0.5) * 2);
        }
        state.discreteSlabs.slabUniformsList[k].uColor.value.copy(tmpCol);
        state.discreteSlabs.slabUniformsList[k].uOpacity.value = 0.065 + 0.04 * strength;
      }

      for (let b = 0; b < SLAB_COUNT; b += 1) {
        const u = state.discreteSlabs.boundaryUniformsList[b];
        const isTirBoundary = b === trace.tirBoundaryIndex;
        if (isTirBoundary) {
          u.uColor.value.setHex(isInferior ? 0xfbbf24 : 0x22d3ee);
          u.uCoreColor.value.setHex(isInferior ? 0xfffbeb : 0xecfeff);
          u.uBoost.value = 0.95;
        } else {
          const frac = b / (SLAB_COUNT - 1);
          const hotFrac = isInferior ? 1 - frac : frac;
          u.uColor.value.copy(coolCol).lerp(warmCol, hotFrac * 0.72);
          u.uCoreColor.value.setHex(0xe2e8f0);
          u.uBoost.value = 0.0;
        }
      }

      const pillKey = `${mirageType}:${Math.round(tempDelta)}`;
      if (state.lastDiscretePillKey !== pillKey) {
        state.lastDiscretePillKey = pillKey;
        rebuildSlabIndexPills(state.slabPillsGroup, trace.slabs, isInferior);
      }
    } else {
      clearGroup(state.discreteRayGroup);
      clearGroup(state.discreteNormalsGroup);
    }

    // Feed live turning position & mirage activity to the shimmering asphalt liquid-mirror shader
    state.desertEnv.puddleUniforms.uTurnX.value = trace.turnPoint ? trace.turnPoint.x : 0.0;
    state.desertEnv.puddleUniforms.uMirageActive.value = trace.turned ? 1.0 : 0.38;

    // 3. Position Observer Eye, pitch gaze along launchAngle & adjust altitude stand
    state.eyeGroup.position.set(EYE_X, observerHeight, 0);
    state.eyeGroup.rotation.set(0, 0, -degToRad(clamp(launchAngle, -14, 14)));
    const standH = Math.max(0.08, observerHeight - 0.36);
    state.eyeStand.scale.set(1, standH, 1);
    state.eyeStand.position.set(EYE_X, standH / 2, 0);

    // 4. Toggle real distant object for active mode
    state.palmReal.visible = isInferior;
    state.sunReal.visible = isInferior;
    state.shipReal.visible = !isInferior;

    // 5. Build luminous multi-layered optical ray (smooth RK4 tube OR crisp piecewise-straight discrete beam) + travelling photons
    const rayHex =
      trace.status === 'ground'
        ? COLORS.groundHitRay
        : isInferior
          ? COLORS.inferiorRay
          : COLORS.superiorRay;
    const coreHex =
      trace.status === 'ground'
        ? 0xffe4e6
        : isInferior
          ? COLORS.inferiorCore
          : COLORS.superiorCore;

    state.rayCoreMat.color.setHex(coreHex);
    state.rayTubeMat.color.setHex(rayHex);
    state.rayHaloMat.color.setHex(rayHex);

    if (trace.points.length >= 2) {
      let curve;
      if (isDiscrete) {
        state.rayCoreMesh.visible = false;
        state.rayTubeMesh.visible = false;
        state.rayHaloMesh.visible = false;
        buildDiscreteBeam(state.discreteRayGroup, trace.points, coreHex, rayHex);
        buildDiscreteHitMarkers(state.discreteNormalsGroup, trace, isInferior);
        curve = createPolylineCurve(trace.points);
      } else {
        state.rayCoreMesh.visible = true;
        state.rayTubeMesh.visible = true;
        state.rayHaloMesh.visible = true;

        curve = new THREE.CatmullRomCurve3(trace.points);
        const tubularSegs = Math.max(32, Math.min(130, trace.points.length));

        const oldCore = state.rayCoreMesh.geometry;
        state.rayCoreMesh.geometry = new THREE.TubeGeometry(curve, tubularSegs, 0.023, 8, false);
        oldCore.dispose();

        const oldTube = state.rayTubeMesh.geometry;
        state.rayTubeMesh.geometry = new THREE.TubeGeometry(curve, tubularSegs, 0.048, 10, false);
        oldTube.dispose();

        const oldHalo = state.rayHaloMesh.geometry;
        state.rayHaloMesh.geometry = new THREE.TubeGeometry(curve, tubularSegs, 0.135, 10, false);
        oldHalo.dispose();
      }

      state.rayCurve = curve;

      // Track approximate curve u of turning point for pulse brightening
      if (trace.turned && trace.turnPoint) {
        const span = Math.max(0.5, EYE_X - trace.endX);
        state.turnCurveU = clamp((EYE_X - trace.turnPoint.x) / span, 0.08, 0.92);
      } else {
        state.turnCurveU = -1;
      }

      // Orient directional arrow cones from object -> observer eye (physical light direction)
      const tSamples = [0.26, 0.74];
      if (isDiscrete && Array.isArray(curve.segs) && curve.segs.length > 0 && curve.totalLen > 1e-4) {
        // Snap arrow cones cleanly to midpoints of the two longest straight slab segments (never straddling a vertex)
        const ranked = curve.segs
          .map((s) => ({ uMid: (s.startDist + s.len * 0.5) / curve.totalLen, len: s.len }))
          .sort((a, b) => b.len - a.len);
        if (ranked.length >= 2) {
          tSamples[0] = Math.min(ranked[0].uMid, ranked[1].uMid);
          tSamples[1] = Math.max(ranked[0].uMid, ranked[1].uMid);
        } else {
          tSamples[0] = 0.30;
          tSamples[1] = 0.70;
        }
      }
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

      // Tint travelling photon pulses to match active ray
      state.photonPulses.forEach((p) => {
        p.visible = true;
        p.userData.core.material.color.setHex(coreHex);
        p.userData.halo.material.color.setHex(rayHex);
      });
    } else {
      state.rayCoreMesh.visible = false;
      state.rayTubeMesh.visible = false;
      state.rayHaloMesh.visible = false;
      state.rayCurve = null;
      state.arrowCones.forEach((c) => (c.visible = false));
      state.photonPulses.forEach((p) => (p.visible = false));
    }

    // 6. Faint straight direct reference ray from real object to eye
    const objAnchorY = isInferior ? 2.18 : 1.08;
    state.directRefRay.setEndpoints(
      new THREE.Vector3(OBJ_X + 0.18, objAnchorY, RAY_Z - 0.02),
      new THREE.Vector3(EYE_X - 0.38, observerHeight, RAY_Z - 0.02),
      0.30,
      COLORS.directRef
    );

    // 7. Virtual backward extension line & shimmering ghosted mirage image
    const extColor = isInferior ? COLORS.virtualExt : COLORS.virtualExtSup;
    const extTargetY = trace.yExtAtObj;
    const clampedVisY = clamp(extTargetY, -1.45, ATMO_HEIGHT + 0.55);

    state.virtualExtLine.visible = Boolean(showVirtualExt);
    state.virtualMarker.visible = Boolean(showVirtualExt);

    if (showVirtualExt) {
      const slope = Math.tan(degToRad(launchAngle));
      let endX = OBJ_X;
      let endY = extTargetY;
      if (endY < -1.55) {
        endY = -1.55;
        endX = EYE_X - (observerHeight - endY) / Math.abs(slope);
      } else if (endY > ATMO_HEIGHT + 0.75) {
        endY = ATMO_HEIGHT + 0.75;
        endX = EYE_X - (endY - observerHeight) / Math.abs(slope);
      }
      state.virtualExtLine.setEndpoints(
        new THREE.Vector3(EYE_X - 0.32, observerHeight, RAY_Z),
        new THREE.Vector3(endX, endY, RAY_Z),
        extColor,
        0.9
      );
      state.virtualMarker.position.set(endX, endY, RAY_Z + 0.02);
      state.virtualMarker.material.color.setHex(extColor);
    }

    // Ghosted mirage positioning (aligned along virtual sightline at x = OBJ_X)
    state.palmGhost.visible = Boolean(showVirtualExt && isInferior);
    state.sunGhost.visible = Boolean(showVirtualExt && isInferior);
    state.shipGhost.visible = Boolean(showVirtualExt && !isInferior);
    const ghostOp = trace.turned ? 0.56 : 0.34;
    state.currentGhostBaseOp = ghostOp;

    if (showVirtualExt) {
      if (isInferior) {
        // Inverted palm hangs cleanly beneath y = 0 directly under the real oasis palm & road mirage
        const trunkTopAt = clamp(clampedVisY + 0.65, -0.32, 0.0);
        state.currentPalmGhostBaseX = OBJ_X - 0.12;
        state.palmGhost.position.set(state.currentPalmGhostBaseX, trunkTopAt, -0.82);
        state.sunGhost.position.set(OBJ_X - 0.45, clamp(clampedVisY - 1.1, -2.1, -1.15), -1.25);
      } else {
        // Ethereal floating ship elevated cleanly above the real polar vessel
        const shipFloatY = clamp(clampedVisY - 0.25, 2.05, ATMO_HEIGHT - 1.15);
        state.currentShipGhostBaseY = shipFloatY;
        state.shipGhost.position.set(OBJ_X + 0.15, shipFloatY, -0.10);
      }
    }

    // 8. Pulsing Turning-Point Flare & Drop Guide Line
    const turnColor = isInferior ? COLORS.turnDot : COLORS.turnDotSup;
    if (trace.turned && trace.turnPoint) {
      state.turnDot.visible = true;
      state.turnDropLine.visible = true;
      state.turnDot.position.copy(trace.turnPoint);
      state.turnHalo.material.color.setHex(turnColor);
      state.turnFlare.material.map = isInferior ? state.sunFlareTex : state.cyanFlareTex;
      state.turnFlare.material.color.setHex(turnColor);
      state.turnDropLine.setEndpoints(
        new THREE.Vector3(trace.turnPoint.x, GROUND_Y, RAY_Z - 0.01),
        new THREE.Vector3(trace.turnPoint.x, trace.turnPoint.y, RAY_Z - 0.01),
        turnColor,
        0.72
      );
      const tirCritText =
        isDiscrete && trace.tirHit && trace.tirHit.criticalRad
          ? ` (θc=${radToDeg(trace.tirHit.criticalRad).toFixed(1)}°)`
          : '';
      replaceSprite(
        'turnLabel',
        state.root,
        isDiscrete
          ? `TIR boundary y = ${trace.turnPoint.y.toFixed(2)} m${tirCritText}`
          : `Turning pt (y = ${trace.turnPoint.y.toFixed(2)} m)`,
        new THREE.Vector3(
          clamp(trace.turnPoint.x, -2.8, 3.2),
          isInferior
            ? Math.max(0.24, trace.turnPoint.y - 0.38)
            : Math.min(3.95, trace.turnPoint.y + 0.46),
          RAY_Z + 0.12
        ),
        {
          fontSize: isDiscrete ? 23 : 26,
          color: isInferior ? '#fed7aa' : '#a5f3fc',
          bg: 'rgba(8, 13, 26, 0.80)',
          borderColor: isInferior ? 'rgba(249, 115, 22, 0.78)' : 'rgba(34, 211, 238, 0.78)',
          scale: isDiscrete ? 0.0076 : 0.0084,
        }
      );
    } else {
      state.turnDot.visible = false;
      state.turnDropLine.visible = false;
      replaceSprite('turnLabel', state.root, null);
    }

    // 9. Clean Floating Labels (positioned with ZERO collision against bottom-left Preview Card!)
    replaceSprite(
      'eyeLabel',
      state.root,
      `Eye (h = ${observerHeight.toFixed(1)} m)`,
      new THREE.Vector3(EYE_X - 0.25, observerHeight + 0.72, 0.16),
      { fontSize: 26, color: '#e0f2fe', borderColor: 'rgba(56,189,248,0.62)', scale: 0.0084 }
    );
    replaceSprite(
      'objLabel',
      state.root,
      isInferior ? 'Real Palm' : 'Real Ship',
      new THREE.Vector3(OBJ_X + 0.25, isInferior ? 3.22 : 2.28, 0.16),
      { fontSize: 26, color: '#d1fae5', borderColor: 'rgba(52,211,153,0.58)', scale: 0.0082 }
    );
    if (showVirtualExt) {
      replaceSprite(
        'virtualLabel',
        state.root,
        isInferior ? 'Apparent Mirage (Inverted)' : 'Apparent Mirage (Elevated)',
        new THREE.Vector3(
          isInferior ? -2.35 : OBJ_X + 1.55,
          isInferior
            ? clamp(clampedVisY - 0.22, -1.05, 0.42)
            : clamp(state.currentShipGhostBaseY + 1.95, 3.25, 4.48),
          0.18
        ),
        {
          fontSize: 24,
          color: isInferior ? '#fde68a' : '#bae6fd',
          borderColor: isInferior ? 'rgba(251,191,36,0.58)' : 'rgba(56,189,248,0.58)',
          scale: 0.0078,
        }
      );
    } else {
      replaceSprite('virtualLabel', state.root, null);
    }
    replaceSprite(
      'groundLabel',
      state.root,
      isInferior ? 'y = 0 m · Hot Asphalt Road' : 'y = 0 m · Cold Arctic Sea',
      new THREE.Vector3(2.2, -0.58, 0.16),
      {
        fontSize: 25,
        color: isInferior ? '#fed7aa' : '#bae6fd',
        borderColor: isInferior ? 'rgba(251,146,60,0.48)' : 'rgba(56,189,248,0.48)',
        scale: 0.0080,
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
        label: isDiscrete
          ? `TIR @ y = ${trace.turnPoint.y.toFixed(2)} m`
          : `Turn y = ${trace.turnPoint.y.toFixed(2)} m`,
      });
    } else if (
      trace.analyticalTurnY !== null &&
      trace.analyticalTurnY > 0.02 &&
      trace.analyticalTurnY < ATMO_HEIGHT
    ) {
      guides.push({
        y: trace.analyticalTurnY,
        color: 'rgba(250, 204, 21, 0.5)',
        dash: [2, 4],
        label: `n=C @ ${trace.analyticalTurnY.toFixed(2)} m`,
      });
    }

    let graphSeries;
    let graphScatter;
    if (isDiscrete && Array.isArray(trace.slabs)) {
      const stairPts = [];
      graphScatter = [];
      for (let k = 0; k < SLAB_COUNT; k += 1) {
        const slab = trace.slabs[k];
        const xVal = (slab.n - nMin) * 1000;
        stairPts.push({ x: xVal, y: slab.yBottom });
        stairPts.push({ x: xVal, y: slab.yTop });
        graphScatter.push({
          x: xVal,
          y: slab.yMid,
          color: isInferior ? '#fde047' : '#7dd3fc',
          r: 3.1,
        });
      }
      graphSeries = [
        {
          points: curvePts,
          color: isInferior ? 'rgba(251, 146, 60, 0.52)' : 'rgba(56, 189, 248, 0.52)',
          width: 1.6,
          dash: [5, 4],
        },
        {
          points: stairPts,
          color: isInferior ? '#fbbf24' : '#38bdf8',
          width: 2.5,
        },
      ];
    } else {
      graphSeries = [
        {
          points: curvePts,
          color: isInferior ? '#fb923c' : '#38bdf8',
          width: 2.3,
        },
      ];
    }

    state.ui.setGraph({
      title: isInferior ? 'Inferior Index Profile: n(y) vs Height' : 'Superior Index Profile: n(y) vs Height',
      subtitle: isDiscrete
        ? '5-layer slab staircase n₁..n₅ (solid) vs continuous n(y) (dashed)'
        : isInferior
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
      series: graphSeries,
      scatter: graphScatter,
      currentPoint: {
        x: ((isDiscrete ? trace.n0 : nOfY(observerHeight)) - nMin) * 1000,
        y: observerHeight,
        color: isInferior ? '#fde047' : '#7dd3fc',
      },
      badgeText: isDiscrete
        ? `5 Slabs (Δy=0.72 m) · ΔT = ${Math.round(tempDelta)}°C`
        : `Δn_max = ${trace.profile.deltaNMax.toFixed(3)} · ΔT = ${Math.round(tempDelta)}°C`,
    });

    // 12. HUD Readout (all existing i18n keys preserved verbatim!)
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

    let note;
    if (isDiscrete) {
      const seqParts = (trace.annotatedHits || [])
        .filter((h) => !h.isReturn)
        .map((h) => (h.type === 'tir' ? `TIR (${h.displayDeg.toFixed(1)}°)` : `${h.shortSym}=${h.displayDeg.toFixed(1)}°`));
      const seqText = seqParts.length > 0 ? ` (${seqParts.join(' < ').replace(' < TIR', ' → TIR')})` : '';
      if (trace.turned) {
        const critStr =
          trace.tirHit && trace.tirHit.criticalRad
            ? ` > θc = ${radToDeg(trace.tirHit.criticalRad).toFixed(1)}°`
            : '';
        note = `Discrete 5-slab exam model: ray bends away from each vertical normal${seqText} until θ${critStr} causes exact Total Internal Reflection at y = ${trace.turnPoint.y.toFixed(2)} m!`;
      } else if (trace.status === 'ground') {
        note = `Discrete 5-slab model: ray hits the ground before reaching θc${seqText}. Try a shallower |α| or higher ΔT.`;
      } else {
        note = `Discrete 5-slab model: ray refracts across slabs${seqText} without yet exceeding θc inside x ∈ [-6.6, +6.6]. Raise ΔT or aim closer to horizontal for TIR!`;
      }
    } else {
      note = trace.turned
        ? `Continuous Snell’s Law invariant C = n(y)cosα = ${trace.C.toFixed(4)} causes gradual total internal reflection at y = ${trace.turnPoint.y.toFixed(2)} m. (Educational Δn ≈ ${trace.profile.deltaNMax.toFixed(3)}; real air Δn ≈ 10⁻⁴ over long distances!)`
        : trace.status === 'ground'
          ? 'Ray hits the surface before bending back (α too steep or ΔT too low). Make |α| smaller or increase ΔT. (Educational Δn scaled vs real air ~10⁻⁴.)'
          : trace.status === 'direct'
            ? `Ray bends toward horizontal (exiting at ${trace.endAngleDeg >= 0 ? '+' : ''}${trace.endAngleDeg.toFixed(1)}°) without yet turning inside x ∈ [-6.6, +6.6]. Try higher ΔT, shallower α, or lower eye height. (Real air Δn ≈ 10⁻⁴.)`
            : 'Ray exits the upper atmosphere before turning back. Aim closer to horizontal or raise ΔT. (Real air Δn ≈ 10⁻⁴.)';
    }

    state.ui.setHUD({
      formulaLatex: isDiscrete
        ? 'n_1\\sin\\theta_1 = n_2\\sin\\theta_2 = \\cdots \\;(\\theta > \\theta_c \\Rightarrow \\text{TIR})'
        : 'n(y)\\cos\\alpha(y) = \\text{const}',
      formulaText: isDiscrete
        ? 'n₁ sin θ₁ = n₂ sin θ₂ = ... (θ > θc → TIR)'
        : 'n(y) cos α(y) = const',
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

    // 1. Drive live open-world GLSL shaders (sky dome, heat puddle, heat wisps, Arctic ocean & mist)
    state.skyDome.uniforms.uTime.value = elapsed;

    if (state.currentMirageType === 'inferior') {
      state.desertEnv.desertUniforms.uTime.value = elapsed;
      state.desertEnv.puddleUniforms.uTime.value = elapsed;
      state.desertEnv.wispUniforms.uTime.value = elapsed;

      // Gentle desert breeze swaying the 3D oasis palm fronds
      const realFronds = state.palmReal.userData.fronds;
      if (realFronds) {
        for (let i = 0; i < realFronds.length; i += 1) {
          const f = realFronds[i];
          f.rotation.z = f.userData.basePitch + Math.sin(elapsed * 1.9 + f.userData.swayPhase) * 0.055;
        }
      }

      // Radiant desert Sun volumetric corona breath
      const sunPulse = 1.0 + 0.08 * Math.sin(elapsed * 2.2);
      state.sunReal.userData.innerCorona.scale.setScalar(2.35 * sunPulse);
      state.sunReal.userData.outerCorona.scale.setScalar(4.2 * (1.0 + 0.05 * Math.cos(elapsed * 1.5)));

      // Soft horizontal heat-ripple shimmer on the inverted virtual palm & sun mirage
      if (state.palmGhost.visible) {
        const rippleX = Math.sin(elapsed * 4.4) * 0.065 + Math.sin(elapsed * 7.1) * 0.025;
        state.palmGhost.position.x = state.currentPalmGhostBaseX + rippleX;
        state.palmGhost.rotation.z = Math.sin(elapsed * 3.6) * 0.032;
        const ghostOp = state.currentGhostBaseOp + 0.07 * Math.sin(elapsed * 3.4);
        state.palmGhost.traverse((child) => {
          if (child.isMesh && child.material && child.material.transparent) {
            child.material.opacity = ghostOp;
          }
        });
      }
      if (state.sunGhost.visible) {
        state.sunGhost.scale.set(
          1.05 + 0.12 * Math.sin(elapsed * 4.6),
          0.78 + 0.08 * Math.cos(elapsed * 3.9),
          1.0
        );
      }
    } else {
      state.arcticEnv.oceanUniforms.uTime.value = elapsed;
      state.arcticEnv.mistUniforms.uTime.value = elapsed;
      state.arcticEnv.invUniforms.uTime.value = elapsed;

      // Gentle Arctic ocean swell bobbing on ice floes & real polar vessel
      for (const floe of state.arcticEnv.floes) {
        floe.position.y = floe.userData.baseY + Math.sin(elapsed * 1.4 + floe.userData.phase) * 0.035;
        floe.rotation.z = Math.sin(elapsed * 1.1 + floe.userData.phase) * 0.025;
      }

      state.shipReal.position.y = GROUND_Y + Math.sin(elapsed * 1.5) * 0.032;
      state.shipReal.rotation.z = Math.sin(elapsed * 1.2 + 0.5) * 0.018;

      // Pulsing polar ship masthead beacon & drifting funnel smoke puffs
      if (state.shipReal.userData.beacon) {
        const blink = 0.65 + 0.35 * Math.sin(elapsed * 4.2);
        state.shipReal.userData.beacon.scale.setScalar(0.85 + 0.3 * blink);
      }
      const puffs = state.shipReal.userData.smokePuffs;
      if (puffs) {
        for (let i = 0; i < puffs.length; i += 1) {
          const puff = puffs[i];
          const t = (elapsed * 0.28 + puff.userData.phase) % 1.0;
          puff.position.set(
            -0.88 - t * 0.95 + Math.sin(elapsed * 1.8 + i) * 0.06,
            1.64 + t * 0.92,
            Math.cos(elapsed * 1.4 + i) * 0.05
          );
          const sc = 0.65 + t * 1.75;
          puff.scale.setScalar(sc);
          puff.material.opacity = (1.0 - t) * smoothstep(0.0, 0.18, t) * 0.32;
        }
      }

      // Ethereal hovering & shimmering glow on floating Arctic ghost ship
      if (state.shipGhost.visible) {
        state.shipGhost.position.y = state.currentShipGhostBaseY + Math.sin(elapsed * 2.1) * 0.075;
        const ghostOp = state.currentGhostBaseOp + 0.08 * Math.sin(elapsed * 3.1);
        state.shipGhost.traverse((child) => {
          if (child.isMesh && child.material && child.material.transparent) {
            child.material.opacity = ghostOp;
          }
        });
        if (state.shipGhost.userData.aura) {
          state.shipGhost.userData.aura.material.opacity = 0.28 + 0.14 * Math.sin(elapsed * 2.8);
        }
      }
    }

    // 2. Pulsing Turning-Point Starburst Flare & Discrete TIR Boundary Glow
    if (state.turnDot.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.6);
      state.turnHalo.scale.setScalar(0.88 + 0.34 * pulse);
      state.turnFlare.scale.setScalar(1.15 + 0.42 * pulse);
      state.turnFlare.material.rotation = elapsed * 0.35;
    }
    if (state.discreteGroup.visible && state.tirBoundaryIndex >= 0) {
      const u = state.discreteSlabs.boundaryUniformsList[state.tirBoundaryIndex];
      if (u) u.uBoost.value = 0.72 + 0.28 * Math.sin(elapsed * 4.2);
    }

    // 3. Stream Animated Travelling Photon Light-Pulses from Object -> Turning Pt -> Observer Eye!
    if (state.rayCurve) {
      for (let i = 0; i < state.photonPulses.length; i += 1) {
        const pulse = state.photonPulses[i];
        // Curve u=1 is object (-X), u=0 is Observer Eye (+X); photons move u: 1 -> 0
        const u = 1.0 - ((elapsed * 0.24 + i / PHOTON_COUNT) % 1.0);
        state.rayCurve.getPointAt(u, _vPos);
        state.rayCurve.getTangentAt(u, _vTan).negate().normalize();

        pulse.position.copy(_vPos);
        _qRot.setFromUnitVectors(_vUp, _vTan);
        pulse.userData.core.quaternion.copy(_qRot);

        const edgeFade = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.94, u);
        const turnBoost =
          state.turnCurveU > 0 ? Math.exp(-Math.pow((u - state.turnCurveU) / 0.09, 2)) * 0.42 : 0;
        pulse.userData.core.material.opacity = 0.94 * edgeFade;
        pulse.userData.halo.material.opacity = (0.72 + turnBoost) * edgeFade;
        pulse.userData.halo.scale.setScalar(0.62 + turnBoost * 0.55);
      }
    }
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    if (Array.isArray(state.managedTextures)) {
      for (const tex of state.managedTextures) {
        if (tex && typeof tex.dispose === 'function') tex.dispose();
      }
    }
    state = null;
  },
};
