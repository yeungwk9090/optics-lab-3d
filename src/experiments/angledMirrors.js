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
const FLOOR_Y = 0.0;                 // Studio protractor floor surface height
const Y_PLANE = 1.45;                // Horizontal optical ray plane (human chest/badge height)
const MIRROR_LEN = 5.4;              // Radial mirror length from hinge (0, 0)
const MIRROR_HEIGHT = 2.6;           // Vertical mirror panel height (seated cleanly at y = 0)
const MIRROR_CENTER_Y = FLOOR_Y + MIRROR_HEIGHT / 2;
const MIRROR_THICK = 0.055;          // Glass panel thickness
const MIRROR_BACK_THICK = 0.04;      // Metallic non-reflective backing thickness
const MIRROR_HIT_MAX = 5.6;          // Ray-segment tolerance matching spec
const PROTRACTOR_RADIUS = 5.85;      // Studio floor protractor radius

const DEFAULT_OBJ_DIST = 3.0;        // Default object distance from hinge (cm)
const MIN_EYE_DIST = 4.6;            // Minimum observer eye distance from hinge
const MAX_BOUNCES = 24;              // Safety guard for image chains
const DEDUP_ANGLE_DEG = 1.5;         // Merge angle tolerance between chains

// Parallel Mirrors (θ = 0° Infinity Mirror) geometry constants
const PARALLEL_HALF_GAP = 2.2;       // M₁ at z = -2.2, M₂ at z = +2.2 (gap = 4.4 cm)
const PARALLEL_IMAGES_PER_SIDE = 6;  // 6 virtual humans each side (12 rendered → ∞)
const PARALLEL_OBJ_X_MIN = -2.1;     // Leftmost lateral real human X inside parallel corridor
const PARALLEL_OBJ_X_MAX = 1.3;      // Rightmost lateral real human X (clear of observer eye)
const PARALLEL_EYE_X = 2.35;         // Observer eye lateral X near open corridor edge

const TWO_PI = Math.PI * 2;
const UP_VEC = new THREE.Vector3(0, 1, 0);
const SUBSCRIPTS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

const COLORS = Object.freeze({
  mirrorGlass: 0x38bdf8,
  mirrorBorder: 0x7dd3fc,
  mirrorBack: 0x1e293b,
  hingeMetal: 0x94a3b8,
  objectCoral: 0xff4d5e,
  objectGlow: 0xfb7185,
  oddCyan: 0x38bdf8,       // Laterally inverted (odd bounces)
  evenAmber: 0xfbbf24,     // Unflipped (even bounces)
  selectedGold: 0xfde047,  // Pulsing selection ring
  virtualDash: 0x94a3b8,
  circleDash: 0x64748b,
  angleArc: 0x38bdf8,
  eyeWhite: 0xe2e8f0,
  eyeIris: 0x38bdf8,
  bounceCore: 0xffffff,
  clippedRay: 0xfb7185,
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <line x1="9" y1="9.5" x2="15.8" y2="9.5" stroke-width="1.8" />
  <line x1="9" y1="9.5" x2="12.4" y2="3.6" stroke-width="1.8" />
  <circle cx="9" cy="9.5" r="1.2" fill="currentColor" stroke="none" />
  <circle cx="9" cy="9.5" r="5.3" stroke-dasharray="1.5 1.8" stroke-opacity="0.5" stroke-width="1.0" />
  <circle cx="13.8" cy="7.0" r="1.15" fill="#fb7185" stroke="none" />
  <circle cx="13.8" cy="12.0" r="0.95" fill="#38bdf8" stroke="none" />
  <circle cx="7.4" cy="4.4" r="0.95" fill="#38bdf8" stroke="none" />
  <circle cx="4.3" cy="11.9" r="0.95" fill="#fbbf24" stroke="none" />
  <circle cx="10.2" cy="14.7" r="0.95" fill="#fbbf24" stroke="none" />
</svg>`;

let state = null;

// ─── Math & Formatting Helpers ───────────────────────────────────────
function normAngle(rad) {
  let a = rad % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

function angularDist(a, b) {
  const diff = Math.abs(normAngle(a) - normAngle(b));
  return Math.min(diff, TWO_PI - diff);
}

function polarToXZ(r, phiRad) {
  return { x: r * Math.cos(phiRad), z: r * Math.sin(phiRad) };
}

function cross2(ax, az, bx, bz) {
  return ax * bz - az * bx;
}

function toSubscript(num) {
  return String(num)
    .split('')
    .map((ch) => SUBSCRIPTS[Number(ch)] ?? ch)
    .join('');
}

function formatChain(chain) {
  return chain.map((idx) => (idx === 0 ? 'M₁' : 'M₂')).join(' → ');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Reflect a 2D XZ vector across a mirror line passing through the origin at angle alpha.
 * Mirror line direction u = (cos alpha, sin alpha), normal n = (-sin alpha, cos alpha).
 */
function reflectVecXZ(vx, vz, alpha) {
  const nx = -Math.sin(alpha);
  const nz = Math.cos(alpha);
  const dot = vx * nx + vz * nz;
  const rx = vx - 2 * dot * nx;
  const rz = vz - 2 * dot * nz;
  const len = Math.hypot(rx, rz) || 1;
  return { x: rx / len, z: rz / len };
}

/**
 * Convert a desired XZ forward unit vector F = (fx, fz) into Three.js rotation.y
 * for a mesh whose local forward axis is +X.
 * Rotating (1, 0, 0) around +Y by beta yields (cos beta, 0, -sin beta),
 * so beta = atan2(-fz, fx).
 */
function forwardToRotationY(fx, fz) {
  return Math.atan2(-fz, fx);
}

// ─── Exact Method-of-Images Recursive Solver ─────────────────────────
/**
 * Check if polar angle phi falls in the dead sector behind BOTH mirrors:
 * M1 lies at alpha=0 facing +Z (front: (0, pi), behind: [pi, 2*pi]).
 * M2 lies at alpha=theta facing inward (front: (theta-pi, theta), behind: [theta, theta+pi]).
 * Behind BOTH mirrors <=> phi_norm in [pi, pi + theta].
 */
function isInDeadSector(phiRad, thetaRad) {
  const eps = degToRad(0.25);
  const a = normAngle(phiRad);
  return a >= Math.PI - eps && a <= thetaRad + Math.PI + eps;
}

/**
 * Compute all unique virtual images formed by two hinged plane mirrors
 * at alpha_0 = 0 (M1) and alpha_1 = theta (M2), including exact reflected
 * 3D heading vectors and mirror-handedness (chirality) for every image.
 */
function solveImages(thetaDeg, objPosRatio, objDist = DEFAULT_OBJ_DIST, objYawDeg = 0) {
  const thetaRad = degToRad(clamp(thetaDeg, 20, 180));
  const rObj = clamp(objDist, 1.2, 4.5);
  const mirrorAngles = [0, thetaRad];
  const phiObj = objPosRatio * thetaRad;
  const objXZ = polarToXZ(rObj, phiObj);

  // Real human forward unit vector: objYaw = 0° faces directly into the mirror hinge
  const psi0 = phiObj + Math.PI + degToRad(objYawDeg);
  const objForward = { x: Math.cos(psi0), z: Math.sin(psi0) };
  const objRotationY = forwardToRotationY(objForward.x, objForward.z);

  const rawImages = [];

  function runChain(firstMirror) {
    let currPhi = phiObj;
    let currF = { x: objForward.x, z: objForward.z };
    let currMirrored = false;
    const chain = [];
    const points = [{ x: objXZ.x, z: objXZ.z, phi: phiObj }];

    for (let bounce = 1; bounce <= MAX_BOUNCES; bounce += 1) {
      const mIdx = (firstMirror + bounce - 1) % 2;
      const alpha = mirrorAngles[mIdx];

      // Exact reflection of position angle: phi' = 2*alpha - phi
      currPhi = 2 * alpha - currPhi;
      // Exact reflection of heading vector F across mirror normal
      currF = reflectVecXZ(currF.x, currF.z, alpha);
      // Every plane-mirror reflection flips handedness (chirality)
      currMirrored = !currMirrored;
      chain.push(mIdx);

      const pos = polarToXZ(rObj, currPhi);
      points.push({ x: pos.x, z: pos.z, phi: currPhi });

      rawImages.push({
        phi: currPhi,
        phiNorm: normAngle(currPhi),
        x: pos.x,
        z: pos.z,
        forward: { x: currF.x, z: currF.z },
        rotationY: forwardToRotationY(currF.x, currF.z),
        mirrored: currMirrored,
        bounces: bounce,
        chain: [...chain],
        chainKey: firstMirror === 0 ? 'A' : 'B',
        points: points.map((p) => ({ ...p })),
      });

      if (isInDeadSector(currPhi, thetaRad)) {
        break;
      }
    }
  }

  runChain(0); // Chain A: starts at M1
  runChain(1); // Chain B: starts at M2

  // Sort by bounce count, then Chain A before Chain B
  rawImages.sort((a, b) => {
    if (a.bounces !== b.bounces) return a.bounces - b.bounces;
    return a.chainKey.localeCompare(b.chainKey);
  });

  // Deduplicate overlapping images (e.g., symmetric even 360°/θ back image)
  const dedupTolRad = degToRad(DEDUP_ANGLE_DEG);
  const uniqueImages = [];
  for (const img of rawImages) {
    const existing = uniqueImages.find((u) => angularDist(u.phiNorm, img.phiNorm) <= dedupTolRad);
    if (existing) {
      existing.merged = true;
      existing.altCandidates.push({
        chain: img.chain,
        chainKey: img.chainKey,
        points: img.points,
      });
    } else {
      uniqueImages.push({
        ...img,
        merged: false,
        altCandidates: [
          {
            chain: img.chain,
            chainKey: img.chainKey,
            points: img.points,
          },
        ],
      });
    }
  }

  // Assign labels I₁..I_N and parity metadata
  uniqueImages.forEach((img, idx) => {
    const num = idx + 1;
    const isOdd = img.bounces % 2 === 1;
    img.index = num;
    img.label = `I${toSubscript(num)}`;
    img.isOdd = isOdd;
    img.mirrored = isOdd;
    img.parity = isOdd ? 'Inverted' : 'Unflipped';
    img.chainLabel = formatChain(img.chain);
  });

  return {
    thetaRad,
    rObj,
    mirrorAngles,
    phiObj,
    objXZ,
    objForward,
    objRotationY,
    images: uniqueImages,
  };
}

// ─── Parallel Mirrors (θ = 0° Infinity Mirror) Solver ────────────────
function objDistToParallelX(objDist) {
  const t = (clamp(objDist, 1.2, 4.5) - 1.2) / (4.5 - 1.2);
  return PARALLEL_OBJ_X_MIN + t * (PARALLEL_OBJ_X_MAX - PARALLEL_OBJ_X_MIN);
}

function parallelXToObjDist(wx) {
  const clampedX = clamp(wx, PARALLEL_OBJ_X_MIN, PARALLEL_OBJ_X_MAX);
  const t = (clampedX - PARALLEL_OBJ_X_MIN) / (PARALLEL_OBJ_X_MAX - PARALLEL_OBJ_X_MIN);
  return clamp(Math.round((1.2 + t * (4.5 - 1.2)) * 10) / 10, 1.2, 4.5);
}

/**
 * Exact Method-of-Images solver for two strictly parallel plane mirrors facing each other:
 * M₁ at z = -PARALLEL_HALF_GAP (-2.2, facing +Z) and M₂ at z = +PARALLEL_HALF_GAP (+2.2, facing -Z).
 * Generates PARALLEL_IMAGES_PER_SIDE alternating mirrored/unflipped virtual humans on each side.
 */
function solveParallelImages(objPosRatio, objDist = DEFAULT_OBJ_DIST, objYawDeg = 0) {
  const ratio = clamp(objPosRatio, 0.15, 0.85);
  const objX = objDistToParallelX(objDist);
  const objZ = (ratio - 0.5) * (2 * PARALLEL_HALF_GAP);
  const objXZ = { x: objX, z: objZ };
  const mirrorZ = [-PARALLEL_HALF_GAP, PARALLEL_HALF_GAP];

  // objYaw = 0° faces straight into M₁ (-Z) so the human sees their reflection face-to-face
  const psi0 = -Math.PI / 2 + degToRad(objYawDeg);
  const objForward = { x: Math.cos(psi0), z: Math.sin(psi0) };
  const objRotationY = forwardToRotationY(objForward.x, objForward.z);

  const rawImages = [];

  function runParallelChain(firstMirror) {
    let currZ = objZ;
    let currF = { x: objForward.x, z: objForward.z };
    let currMirrored = false;
    const chain = [];
    const points = [{ x: objX, z: objZ }];

    for (let bounce = 1; bounce <= PARALLEL_IMAGES_PER_SIDE; bounce += 1) {
      const mIdx = (firstMirror + bounce - 1) % 2;
      const zm = mirrorZ[mIdx];

      // Exact planar reflection across z = zm: x' = x, z' = 2*zm - z, fz' = -fz
      currZ = 2 * zm - currZ;
      currF = { x: currF.x, z: -currF.z };
      currMirrored = !currMirrored;
      chain.push(mIdx);
      points.push({ x: objX, z: currZ });

      rawImages.push({
        x: objX,
        z: currZ,
        forward: { x: currF.x, z: currF.z },
        rotationY: forwardToRotationY(currF.x, currF.z),
        mirrored: currMirrored,
        bounces: bounce,
        side: currZ < 0 ? -1 : 1,
        fade: clamp(1.0 - (bounce - 1) * 0.135, 0.24, 1.0),
        chain: [...chain],
        chainKey: firstMirror === 0 ? 'A' : 'B',
        points: points.map((p) => ({ ...p })),
        merged: false,
        altCandidates: [
          {
            chain: [...chain],
            chainKey: firstMirror === 0 ? 'A' : 'B',
            points: points.map((p) => ({ ...p })),
          },
        ],
      });
    }
  }

  runParallelChain(0); // Starts at M₁ (-Z)
  runParallelChain(1); // Starts at M₂ (+Z)

  // Order by bounce count, with M₁ (-Z) side first then M₂ (+Z) side
  rawImages.sort((a, b) => {
    if (a.bounces !== b.bounces) return a.bounces - b.bounces;
    return a.side - b.side;
  });

  rawImages.forEach((img, idx) => {
    const num = idx + 1;
    const isOdd = img.bounces % 2 === 1;
    img.index = num;
    img.label = `I${toSubscript(num)}`;
    img.isOdd = isOdd;
    img.mirrored = isOdd;
    img.parity = isOdd ? 'Inverted' : 'Unflipped';
    img.chainLabel = formatChain(img.chain);
  });

  return {
    objXZ,
    objForward,
    objRotationY,
    images: rawImages,
  };
}

/**
 * Exact multi-bounce zig-zag ray back-tracer for parallel mirrors M₁ (z = -2.2) & M₂ (z = +2.2).
 */
function traceParallelImageRay(eyeXZ, targetImage) {
  if (!targetImage) return null;
  const { chain, points } = targetImage;
  const k = chain.length;
  const halfLen = MIRROR_LEN / 2 + 0.08;

  let currOx = eyeXZ.x;
  let currOz = eyeXZ.z;
  let currTx = points[k].x;
  let currTz = points[k].z;

  const backwardRealSegs = [];
  const virtualExtensions = [];
  const bouncePoints = [];
  let clipped = false;

  for (let step = k - 1; step >= 0; step -= 1) {
    const mIdx = chain[step];
    const zMirror = mIdx === 0 ? -PARALLEL_HALF_GAP : PARALLEL_HALF_GAP;
    const dz = currTz - currOz;

    if (Math.abs(dz) < 1e-7) {
      clipped = true;
      break;
    }

    const t = (zMirror - currOz) / dz;
    const hx = currOx + t * (currTx - currOx);
    const hz = zMirror;

    if (t <= 1e-4 || !Number.isFinite(hx) || !Number.isFinite(hz)) {
      clipped = true;
      break;
    }

    const isHitValid = Math.abs(hx) <= halfLen && t > 1e-4 && t <= 1.001;
    if (!isHitValid) clipped = true;

    backwardRealSegs.push({
      from: { x: hx, z: hz },
      to: { x: currOx, z: currOz },
      mirrorIdx: mIdx,
      clipped: !isHitValid,
    });

    virtualExtensions.push({
      from: { x: hx, z: hz },
      to: { x: currTx, z: currTz },
      isPrimary: step === k - 1,
      mirrorIdx: mIdx,
      clipped: !isHitValid,
    });

    bouncePoints.push({
      x: hx,
      z: hz,
      mirrorIdx: mIdx,
      clipped: !isHitValid,
    });

    currOx = hx;
    currOz = hz;
    currTx = points[step].x;
    currTz = points[step].z;
  }

  backwardRealSegs.push({
    from: { x: points[0].x, z: points[0].z },
    to: { x: currOx, z: currOz },
    mirrorIdx: -1,
    clipped: false,
  });

  return {
    realSegments: backwardRealSegs.reverse(),
    virtualExtensions,
    bouncePoints: bouncePoints.reverse(),
    clipped,
    chain,
    chainLabel: formatChain(chain),
  };
}

// ─── Exact Back-Traced Multi-Bounce Ray Solver ───────────────────────
/**
 * Attempt to back-trace rays from Eye -> target virtual image through a specific bounce chain.
 */
function traceCandidateChain(eyeXZ, candidate, mirrorAngles) {
  const { chain, points } = candidate;
  const k = chain.length;
  let currOx = eyeXZ.x;
  let currOz = eyeXZ.z;
  let currTx = points[k].x;
  let currTz = points[k].z;

  const backwardRealSegs = [];
  const virtualExtensions = [];
  const bouncePoints = [];
  let clipped = false;

  for (let step = k - 1; step >= 0; step -= 1) {
    const mIdx = chain[step];
    const alpha = mirrorAngles[mIdx];
    const ux = Math.cos(alpha);
    const uz = Math.sin(alpha);
    const dx = currTx - currOx;
    const dz = currTz - currOz;

    const denom = cross2(dx, dz, ux, uz);
    if (Math.abs(denom) < 1e-7) {
      clipped = true;
      break;
    }

    const t = cross2(ux, uz, currOx, currOz) / denom;
    const rHit = cross2(dx, dz, currOx, currOz) / denom;

    if (t <= 1e-4 || rHit <= 0 || rHit >= MIRROR_HIT_MAX) {
      clipped = true;
    }

    const hx = currOx + t * dx;
    const hz = currOz + t * dz;

    if (t <= 1e-4 || !Number.isFinite(hx) || !Number.isFinite(hz)) {
      clipped = true;
      break;
    }

    const isHitValid = rHit > 0 && rHit < MIRROR_HIT_MAX && t > 1e-4 && t <= 1.001;
    if (!isHitValid) clipped = true;

    backwardRealSegs.push({
      from: { x: hx, z: hz },
      to: { x: currOx, z: currOz },
      mirrorIdx: mIdx,
      clipped: !isHitValid,
    });

    virtualExtensions.push({
      from: { x: hx, z: hz },
      to: { x: currTx, z: currTz },
      isPrimary: step === k - 1,
      mirrorIdx: mIdx,
      clipped: !isHitValid,
    });

    bouncePoints.push({
      x: hx,
      z: hz,
      mirrorIdx: mIdx,
      rHit,
      clipped: !isHitValid,
    });

    // Reflect direction back toward previous image point in chain
    currOx = hx;
    currOz = hz;
    currTx = points[step].x;
    currTz = points[step].z;
  }

  // Final segment from real Object O to first bounce point
  backwardRealSegs.push({
    from: { x: points[0].x, z: points[0].z },
    to: { x: currOx, z: currOz },
    mirrorIdx: -1,
    clipped: false,
  });

  // Reverse real segments to forward photon path: O -> M -> ... -> E
  const realSegments = backwardRealSegs.reverse();
  bouncePoints.reverse();

  return {
    realSegments,
    virtualExtensions,
    bouncePoints,
    clipped,
    chain,
    chainLabel: formatChain(chain),
  };
}

/**
 * Trace eye-to-image rays; for merged back images, automatically choose the chain
 * whose reflection path lies physically in front of the observer's sightline.
 */
function traceImageRay(eyeXZ, targetImage, mirrorAngles) {
  if (!targetImage) return null;
  let best = null;
  for (const cand of targetImage.altCandidates) {
    const res = traceCandidateChain(eyeXZ, cand, mirrorAngles);
    if (!res.clipped) return res;
    if (!best) best = res;
  }
  return best;
}

// ─── Procedural Studio Floor Protractor ──────────────────────────────
function createProtractorMesh() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.475;

  // Radial dark studio plate gradient
  const bgGrad = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, maxR * 1.04);
  bgGrad.addColorStop(0, '#0f1c32');
  bgGrad.addColorStop(0.68, '#0b1424');
  bgGrad.addColorStop(0.95, '#070d18');
  bgGrad.addColorStop(1, '#040811');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 1.04, 0, TWO_PI);
  ctx.fill();

  // Outer brass/cyan bezel ring
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, TWO_PI);
  ctx.stroke();

  // Concentric radius grid rings matching physical cm scale (1.5, 3.0, 4.5, 5.4)
  const ringRadii = [
    { r: 1.5, alpha: 0.14, dash: [6, 8] },
    { r: 3.0, alpha: 0.22, dash: [8, 6] },
    { r: 4.5, alpha: 0.16, dash: [4, 8] },
    { r: MIRROR_LEN, alpha: 0.34, dash: [] },
  ];
  for (const ring of ringRadii) {
    const pxR = (ring.r / PROTRACTOR_RADIUS) * maxR;
    ctx.save();
    ctx.strokeStyle = `rgba(125, 211, 252, ${ring.alpha})`;
    ctx.lineWidth = ring.r === MIRROR_LEN ? 2 : 1.5;
    ctx.setLineDash(ring.dash);
    ctx.beginPath();
    ctx.arc(cx, cy, pxR, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle crosshairs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - maxR, cy);
  ctx.lineTo(cx + maxR, cy);
  ctx.moveTo(cx, cy - maxR);
  ctx.lineTo(cx, cy + maxR);
  ctx.stroke();

  // 0°–360° protractor radial ticks (note: +Z maps downward on plane texture)
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = degToRad(deg);
    const isMajor = deg % 30 === 0;
    const isMid = deg % 15 === 0;
    const isUpperHalf = deg <= 180; // Active mirror sweep sector 0°–180°

    const inner = maxR - (isMajor ? 28 : isMid ? 18 : 10);
    const outer = maxR - 3;
    ctx.strokeStyle = isUpperHalf
      ? isMajor
        ? 'rgba(125, 211, 252, 0.85)'
        : isMid
          ? 'rgba(125, 211, 252, 0.45)'
          : 'rgba(148, 163, 184, 0.28)'
      : isMajor
        ? 'rgba(100, 116, 139, 0.38)'
        : 'rgba(100, 116, 139, 0.16)';
    ctx.lineWidth = isMajor ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + inner * Math.cos(rad), cy + inner * Math.sin(rad));
    ctx.lineTo(cx + outer * Math.cos(rad), cy + outer * Math.sin(rad));
    ctx.stroke();

    // Label 0°–180° every 30°
    if (isMajor && deg <= 180) {
      const labelR = maxR - 50;
      const lx = cx + labelR * Math.cos(rad);
      const ly = cy + labelR * Math.sin(rad);
      ctx.save();
      ctx.font = "600 22px 'JetBrains Mono', monospace";
      ctx.fillStyle = deg === 0 || deg === 180 ? '#7dd3fc' : 'rgba(203, 213, 225, 0.88)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${deg}°`, lx, ly);
      ctx.restore();
    }
  }

  // Faint radial spokes every 30° inside 0°–180°
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1.2;
  for (let deg = 30; deg < 180; deg += 30) {
    const rad = degToRad(deg);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + (maxR - 66) * Math.cos(rad), cy + (maxR - 66) * Math.sin(rad));
    ctx.stroke();
  }

  // Back dead-sector subtle tint note
  ctx.save();
  ctx.font = "500 18px 'Inter', sans-serif";
  ctx.fillStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VIRTUAL IMAGE SPACE', cx, cy - maxR * 0.62);
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const group = new THREE.Group();
  const discGeom = new THREE.CircleGeometry(PROTRACTOR_RADIUS, 96);
  const discMat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.72,
    metalness: 0.25,
  });
  const disc = new THREE.Mesh(discGeom, discMat);
  disc.rotation.x = -Math.PI / 2;
  disc.receiveShadow = true;
  group.add(disc);

  // Thin metallic plinth cylinder beneath the protractor disk
  const baseGeom = new THREE.CylinderGeometry(
    PROTRACTOR_RADIUS * 1.006,
    PROTRACTOR_RADIUS * 1.028,
    0.18,
    72
  );
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.6,
  });
  const base = new THREE.Mesh(baseGeom, baseMat);
  base.position.y = -0.095;
  group.add(base);

  group.position.set(0, FLOOR_Y, 0);
  return group;
}

// ─── Mirror Panel Builder ────────────────────────────────────────────
/**
 * Build a hinged plane mirror extending from local x=0 to x=MIRROR_LEN,
 * seated cleanly on FLOOR_Y = 0 up to y = MIRROR_HEIGHT (2.6).
 * Front reflective face points toward local +Z (`frontSign = +1`) or -Z (`frontSign = -1`).
 */
function createMirrorPanel(labelText, frontSign = 1) {
  const pivot = new THREE.Group();

  // Translucent sky-blue glass sheet
  const glassGeom = new THREE.BoxGeometry(MIRROR_LEN, MIRROR_HEIGHT, MIRROR_THICK);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.mirrorGlass,
    metalness: 0.15,
    roughness: 0.08,
    transmission: 0.35,
    transparent: true,
    opacity: 0.42,
    reflectivity: 0.95,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glass = new THREE.Mesh(glassGeom, glassMat);
  glass.position.set(MIRROR_LEN / 2, MIRROR_CENTER_Y, (frontSign * MIRROR_THICK) / 2);
  pivot.add(glass);

  // Metallic reflective backing plate on non-reflective rear side
  const backGeom = new THREE.BoxGeometry(MIRROR_LEN, MIRROR_HEIGHT, MIRROR_BACK_THICK);
  const backMat = new THREE.MeshStandardMaterial({
    color: COLORS.mirrorBack,
    metalness: 0.72,
    roughness: 0.38,
    transparent: true,
    opacity: 0.72,
  });
  const back = new THREE.Mesh(backGeom, backMat);
  back.position.set(MIRROR_LEN / 2, MIRROR_CENTER_Y, (-frontSign * MIRROR_BACK_THICK) / 2);
  pivot.add(back);

  // Subtle hatched backing lines on rear face to denote opaque back side
  const hatchPts = [];
  for (let x = 0.25; x < MIRROR_LEN; x += 0.35) {
    const zBack = -frontSign * (MIRROR_BACK_THICK + 0.008);
    hatchPts.push(
      new THREE.Vector3(x, FLOOR_Y + 0.06, zBack),
      new THREE.Vector3(Math.min(MIRROR_LEN - 0.04, x + 0.24), FLOOR_Y + MIRROR_HEIGHT - 0.06, zBack)
    );
  }
  const hatchGeom = new THREE.BufferGeometry().setFromPoints(hatchPts);
  const hatchMat = new THREE.LineBasicMaterial({
    color: 0x64748b,
    transparent: true,
    opacity: 0.45,
  });
  pivot.add(new THREE.LineSegments(hatchGeom, hatchMat));

  // Crisp glowing cyan perimeter frame around glass pane
  const edgesGeom = new THREE.EdgesGeometry(
    new THREE.BoxGeometry(MIRROR_LEN, MIRROR_HEIGHT, MIRROR_THICK + 0.015)
  );
  const edgesMat = new THREE.LineBasicMaterial({
    color: COLORS.mirrorBorder,
    transparent: true,
    opacity: 0.92,
  });
  const frame = new THREE.LineSegments(edgesGeom, edgesMat);
  frame.position.set(MIRROR_LEN / 2, MIRROR_CENTER_Y, (frontSign * MIRROR_THICK) / 2);
  pivot.add(frame);

  // Thin bright mirror edge strips along top & bottom for crisp visibility in 2D top-down
  const edgeStripGeom = new THREE.BoxGeometry(MIRROR_LEN, 0.055, 0.075);
  const edgeStripMat = new THREE.MeshBasicMaterial({
    color: COLORS.mirrorBorder,
    toneMapped: false,
  });
  const topEdge = new THREE.Mesh(edgeStripGeom, edgeStripMat);
  topEdge.position.set(MIRROR_LEN / 2, FLOOR_Y + MIRROR_HEIGHT + 0.01, frontSign * 0.025);
  pivot.add(topEdge);

  const botEdge = new THREE.Mesh(edgeStripGeom, edgeStripMat);
  botEdge.position.set(MIRROR_LEN / 2, FLOOR_Y + 0.025, frontSign * 0.025);
  pivot.add(botEdge);

  // Floating mirror label near far end
  const label = createTextSprite(labelText, {
    fontSize: 34,
    color: '#bae6fd',
    bg: 'rgba(8, 22, 42, 0.85)',
    borderColor: 'rgba(56, 189, 248, 0.6)',
    scale: 0.0115,
  });
  label.position.set(MIRROR_LEN + 0.42, MIRROR_CENTER_Y + 0.78, 0);
  pivot.add(label);

  return pivot;
}

// ─── Hinge Pillar at Origin (0, 0) ───────────────────────────────────
function createHingePillar() {
  const group = new THREE.Group();
  const bodyGeom = new THREE.CylinderGeometry(0.14, 0.17, MIRROR_HEIGHT + 0.12, 24);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: COLORS.hingeMetal,
    metalness: 0.85,
    roughness: 0.24,
  });
  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.position.y = MIRROR_CENTER_Y + 0.02;
  group.add(body);

  // Glowing top & bottom collar rings
  const capGeom = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 24);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.85,
    metalness: 0.5,
    roughness: 0.2,
  });
  const topCap = new THREE.Mesh(capGeom, capMat);
  topCap.position.y = FLOOR_Y + MIRROR_HEIGHT + 0.05;
  group.add(topCap);

  const botCap = new THREE.Mesh(capGeom, capMat);
  botCap.position.y = FLOOR_Y + 0.04;
  group.add(botCap);

  return group;
}

// ─── Sculpted Asymmetric 3D Human Body Figure ────────────────────────
/**
 * Add a positive-scale tapered cylinder segment connecting exact 3D points p1 -> p2.
 * Because p1 and p2 already carry explicit z-negation when mirrored=true,
 * vertex normals and lighting remain 100% outward and crisp with zero negative scales.
 */
function addLimbSegment(parent, p1, p2, rStart, rEnd, material, castShadow) {
  const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
  const v2 = new THREE.Vector3(p2[0], p2[1], p2[2]);
  const delta = new THREE.Vector3().subVectors(v2, v1);
  const len = delta.length();
  if (len < 1e-4) return null;

  const geom = new THREE.CylinderGeometry(rEnd, rStart, len, 12);
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.copy(v1).addScaledVector(delta, 0.5);
  mesh.quaternion.setFromUnitVectors(UP_VEC, delta.normalize());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Add a positive-scale vertical pennant flag panel connecting horizontal points p1 -> p2.
 */
function addFlagPanel(parent, p1, p2, height, thickness, material, castShadow) {
  const dx = p2[0] - p1[0];
  const dz = p2[2] - p1[2];
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return null;

  const geom = new THREE.BoxGeometry(len, height, thickness);
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.set((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, (p1[2] + p2[2]) / 2);
  mesh.rotation.y = Math.atan2(-dz, dx);
  mesh.castShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

/**
 * Build a sculpted, unmistakable, asymmetric 3D Human Body figure standing on y = 0.0
 * up to head at y ≈ 2.24, chest/badge at y = 1.45, facing strictly along local +X.
 *
 * Unmirrored (mirrored = false, s = +1):
 *   - RIGHT arm (+Z) raised outward & upward waving, holding a vivid glowing coral-red flag/baton.
 *   - LEFT arm (-Z) resting calmly down by the hip (cool slate-blue sleeve).
 *   - Glowing golden-yellow badge on LEFT chest (-Z, y = 1.45).
 *
 * Mirrored (mirrored = true, s = -1):
 *   - All z coordinates negated explicitly (NO negative scale!).
 *   - LEFT arm (-Z) raised waving the glowing flag, RIGHT arm (+Z) down at hip, badge on RIGHT chest (+Z).
 */
function buildHumanFigure({
  mirrored = false,
  ghost = false,
  tintHex = null,
  isSelected = false,
  fade = 1.0,
} = {}) {
  const group = new THREE.Group();
  const s = mirrored ? -1 : 1;
  const castShadow = !ghost;
  const fadeFactor = clamp(fade, 0.2, 1.0);
  const ghostOpacity = (isSelected ? 0.9 : 0.68) * fadeFactor;
  const tintColor = tintHex !== null ? new THREE.Color(tintHex) : null;
  const rimEmissive = tintHex !== null
    ? (tintHex === COLORS.oddCyan ? 0x0284c7 : 0xd97706)
    : 0x000000;

  function makeMat(baseHex, opts = {}) {
    const {
      roughness = 0.45,
      metalness = 0.1,
      emissive = null,
      emissiveIntensity = 0,
      tintBlend = 0.52,
      opacityBoost = 0,
    } = opts;

    const col = new THREE.Color(baseHex);
    if (ghost && tintColor) {
      col.lerp(tintColor, tintBlend);
    }

    const finalEmissive = emissive !== null
      ? emissive
      : ghost
        ? rimEmissive
        : 0x000000;
    const finalEmissiveIntensity = emissive !== null
      ? (ghost ? emissiveIntensity * (isSelected ? 1.15 : 0.92) * fadeFactor : emissiveIntensity)
      : ghost
        ? (isSelected ? 0.36 : 0.22) * fadeFactor
        : 0;

    return new THREE.MeshStandardMaterial({
      color: col,
      roughness: ghost ? Math.min(0.28, roughness) : roughness,
      metalness: ghost ? 0.18 : metalness,
      emissive: finalEmissive,
      emissiveIntensity: finalEmissiveIntensity,
      transparent: ghost,
      opacity: ghost ? clamp(ghostOpacity + opacityBoost * fadeFactor, 0.16, 0.96) : 1.0,
      depthWrite: !ghost || fadeFactor >= 0.48,
    });
  }

  // Distinct materials for sculpted visual clarity in solid & holographic modes
  const skinMat = makeMat(0xf5cfb4, { roughness: 0.52, tintBlend: 0.46 });
  const hairMat = makeMat(0x1e293b, { roughness: 0.62, tintBlend: 0.56 });
  const eyeMat = makeMat(0x0b1120, { roughness: 0.16, metalness: 0.25, tintBlend: 0.3 });
  const jacketMat = makeMat(0x2563eb, { roughness: 0.42, metalness: 0.08, tintBlend: 0.58 });
  const restSleeveMat = makeMat(0x475569, { roughness: 0.52, tintBlend: 0.6 });
  const shirtMat = makeMat(0xf8fafc, { roughness: 0.38, tintBlend: 0.36 });
  const pantsMat = makeMat(0x1e293b, { roughness: 0.58, tintBlend: 0.56 });
  const beltMat = makeMat(0x0f172a, { roughness: 0.42, metalness: 0.3, tintBlend: 0.5 });
  const shoeMat = makeMat(0xf1f5f9, { roughness: 0.44, tintBlend: 0.42 });
  const baseDiscMat = makeMat(0x0f172a, { roughness: 0.5, metalness: 0.45, tintBlend: 0.55 });
  const poleMat = makeMat(0xe2e8f0, { roughness: 0.25, metalness: 0.65, tintBlend: 0.35 });

  // Glowing golden-yellow chest badge (LEFT chest when not mirrored)
  const badgeMat = makeMat(0xfde047, {
    roughness: 0.22,
    metalness: 0.35,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.95,
    tintBlend: 0.18,
    opacityBoost: 0.14,
  });

  // Vivid glowing coral-red waving flag/baton (clearly visible even in 2D top-down!)
  const flagHex = ghost
    ? (tintHex === COLORS.oddCyan ? 0xff5a87 : 0xff5e57)
    : COLORS.objectCoral;
  const flagMat = makeMat(flagHex, {
    roughness: 0.22,
    metalness: 0.08,
    emissive: COLORS.objectGlow,
    emissiveIntensity: ghost ? 0.72 : 0.8,
    tintBlend: 0.14,
    opacityBoost: 0.16,
  });

  // ── 1. Slim Base Disc + Subtle Etched Forward Arrow (+X) ───────────
  const discMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.4, 0.04, 28), baseDiscMat);
  discMesh.position.set(0, 0.02, 0);
  discMesh.receiveShadow = true;
  group.add(discMesh);

  const rimColor = ghost ? (tintHex ?? COLORS.oddCyan) : COLORS.objectGlow;
  const baseRimMat = new THREE.MeshBasicMaterial({
    color: rimColor,
    transparent: true,
    opacity: ghost ? (isSelected ? 0.92 : 0.68) * fadeFactor : 0.82,
  });
  const baseRim = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.016, 8, 32), baseRimMat);
  baseRim.rotation.x = Math.PI / 2;
  baseRim.position.set(0, 0.036, 0);
  group.add(baseRim);

  // Forward direction arrow etched on top of base disc pointing strictly +X
  const arrowMat = new THREE.MeshBasicMaterial({
    color: ghost ? (tintHex === COLORS.oddCyan ? 0xe0f2fe : 0xfef3c7) : 0xf8fafc,
    transparent: true,
    opacity: ghost ? (isSelected ? 0.95 : 0.75) * fadeFactor : 0.9,
  });
  const arrowShaft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.044), arrowMat);
  arrowShaft.position.set(0.14, 0.044, 0);
  group.add(arrowShaft);

  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0.365, 0);
  arrowShape.lineTo(0.215, 0.095);
  arrowShape.lineTo(0.215, -0.095);
  arrowShape.closePath();
  const arrowHead = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), arrowMat);
  arrowHead.rotation.x = -Math.PI / 2;
  arrowHead.position.set(0, 0.046, 0);
  group.add(arrowHead);

  // ── 2. Shoes & Sculpted Trousers/Legs ──────────────────────────────
  const shoeGeom = new THREE.CapsuleGeometry(0.056, 0.12, 6, 12);
  for (const side of [1, -1]) {
    const zLeg = side * 0.115 * s;
    const shoe = new THREE.Mesh(shoeGeom, shoeMat);
    shoe.rotation.z = Math.PI / 2;
    shoe.position.set(0.045, 0.096, zLeg);
    shoe.castShadow = castShadow;
    group.add(shoe);

    // Lower + upper trouser leg
    addLimbSegment(group, [0.0, 0.14, zLeg], [0.0, 0.96, zLeg], 0.082, 0.096, pantsMat, castShadow);
  }

  // Pelvis / hip connector
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.112, 0.21, 6, 12), pantsMat);
  pelvis.rotation.x = Math.PI / 2;
  pelvis.position.set(0, 0.97, 0);
  pelvis.castShadow = castShadow;
  group.add(pelvis);

  // Waist belt + small golden front buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.204, 0.204, 0.064, 20), beltMat);
  belt.scale.set(0.74, 1.0, 1.08);
  belt.position.set(0, 1.03, 0);
  group.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.056, 0.072), badgeMat);
  buckle.position.set(0.156, 1.03, 0);
  group.add(buckle);

  // ── 3. Rounded Torso + Two-Tone Jacket + LEFT Chest Badge ──────────
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.195, 0.62, 20), jacketMat);
  torso.scale.set(0.72, 1.0, 1.12);
  torso.position.set(0, 1.36, 0);
  torso.castShadow = castShadow;
  torso.receiveShadow = castShadow;
  group.add(torso);

  // Sculpted shoulder cap bar
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.112, 0.36, 8, 14), jacketMat);
  shoulders.rotation.x = Math.PI / 2;
  shoulders.position.set(0, 1.62, 0);
  shoulders.castShadow = castShadow;
  group.add(shoulders);

  // Crisp two-tone inner front shirt strip (+X face)
  const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.54, 0.132), shirtMat);
  shirtFront.position.set(0.156, 1.37, 0);
  group.add(shirtFront);

  // Crisp white collar ring
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 8, 20), shirtMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 1.685, 0);
  group.add(collar);

  // Glowing golden-yellow badge on LEFT chest (-Z when unmirrored, +Z when mirrored) at y = 1.45
  const badgeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.028, 16), badgeMat);
  badgeDisc.rotation.z = Math.PI / 2;
  badgeDisc.position.set(0.172, Y_PLANE, -0.145 * s);
  group.add(badgeDisc);

  const badgeCore = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), badgeMat);
  badgeCore.position.set(0.19, Y_PLANE, -0.145 * s);
  group.add(badgeCore);

  // ── 4. Neck & Sculpted Head (Hair Cap, Visor/Eyes, Nose -> +X) ─────
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.084, 0.15, 14), skinMat);
  neck.position.set(0, 1.76, 0);
  neck.castShadow = castShadow;
  group.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.198, 20, 16), skinMat);
  head.scale.set(1.02, 1.09, 0.96);
  head.position.set(0.01, 2.02, 0);
  head.castShadow = castShadow;
  group.add(head);

  // Stylized hair cap tilted slightly back toward -X, exposing face along +X
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.214, 20, 14, 0, TWO_PI, 0, Math.PI * 0.58),
    hairMat
  );
  hairCap.position.set(-0.022, 2.045, 0);
  hairCap.rotation.z = 0.36;
  hairCap.castShadow = castShadow;
  group.add(hairCap);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.142, 14, 12), hairMat);
  hairBack.position.set(-0.128, 1.98, 0);
  group.add(hairBack);

  // Front visor brow + glossy eyes strictly on local +X face
  const visor = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.145, 6, 10), eyeMat);
  visor.rotation.x = Math.PI / 2;
  visor.position.set(0.184, 2.055, 0);
  group.add(visor);

  const eyeGeom = new THREE.SphereGeometry(0.028, 10, 8);
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeom, eyeMat);
    eye.position.set(0.192, 2.032, side * 0.064 * s);
    group.add(eye);
  }

  // Tiny sculpted nose pointing strictly along local +X
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.082, 10), skinMat);
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.228, 1.98, 0);
  group.add(nose);

  // ── 5. RIGHT Arm (+Z * s) — Raised Waving + Coral-Red Flag/Baton ───
  const rShoulder = [0.0, 1.59, 0.285 * s];
  const rElbow = [0.05, 1.79, 0.5 * s];
  const rWrist = [0.11, 2.08, 0.64 * s];

  const rShoulderOrb = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), jacketMat);
  rShoulderOrb.position.set(rShoulder[0], rShoulder[1], rShoulder[2]);
  group.add(rShoulderOrb);

  addLimbSegment(group, rShoulder, rElbow, 0.068, 0.058, jacketMat, castShadow);

  const rElbowOrb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), jacketMat);
  rElbowOrb.position.set(rElbow[0], rElbow[1], rElbow[2]);
  group.add(rElbowOrb);

  addLimbSegment(group, rElbow, rWrist, 0.058, 0.05, jacketMat, castShadow);

  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 10), skinMat);
  rHand.position.set(rWrist[0], rWrist[1] + 0.01, rWrist[2] + 0.005 * s);
  rHand.castShadow = castShadow;
  group.add(rHand);

  // Baton pole + vivid glowing coral-red waving flag pennant
  const poleBot = [0.1, 1.97, 0.625 * s];
  const poleTop = [0.15, 2.47, 0.725 * s];
  addLimbSegment(group, poleBot, poleTop, 0.022, 0.02, poleMat, castShadow);

  const beaconCore = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 10), flagMat);
  beaconCore.position.set(poleTop[0], poleTop[1] + 0.02, poleTop[2]);
  group.add(beaconCore);

  const flagHaloMat = new THREE.MeshBasicMaterial({
    color: flagHex,
    transparent: true,
    opacity: ghost ? (isSelected ? 0.34 : 0.22) * fadeFactor : 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flagHalo = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), flagHaloMat);
  flagHalo.position.set(poleTop[0], poleTop[1] + 0.02, poleTop[2]);
  group.add(flagHalo);

  // Two-panel fluttering coral-red flag extending clearly outward laterally (+Z * s)
  const flagP0 = [0.145, 2.33, 0.705 * s];
  const flagP1 = [0.085, 2.33, 0.885 * s];
  const flagP2 = [-0.005, 2.33, 1.02 * s];
  addFlagPanel(group, flagP0, flagP1, 0.24, 0.048, flagMat, castShadow);
  addFlagPanel(group, flagP1, flagP2, 0.175, 0.042, flagMat, castShadow);

  // ── 6. LEFT Arm (-Z * s) — Resting Calmly Down by Hip ──────────────
  const lShoulder = [0.0, 1.59, -0.285 * s];
  const lElbow = [-0.02, 1.29, -0.34 * s];
  const lWrist = [0.03, 1.0, -0.305 * s];

  const lShoulderOrb = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), restSleeveMat);
  lShoulderOrb.position.set(lShoulder[0], lShoulder[1], lShoulder[2]);
  group.add(lShoulderOrb);

  addLimbSegment(group, lShoulder, lElbow, 0.064, 0.056, restSleeveMat, castShadow);

  const lElbowOrb = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), restSleeveMat);
  lElbowOrb.position.set(lElbow[0], lElbow[1], lElbow[2]);
  group.add(lElbowOrb);

  addLimbSegment(group, lElbow, lWrist, 0.056, 0.048, restSleeveMat, castShadow);

  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), skinMat);
  lHand.position.set(lWrist[0], lWrist[1] - 0.015, lWrist[2]);
  lHand.castShadow = castShadow;
  group.add(lHand);

  group.userData.flagHalo = flagHalo;
  group.userData.baseRim = baseRim;
  return group;
}

// ─── Real Human Object Marker ('O') ──────────────────────────────────
function createObjectMarker() {
  const group = new THREE.Group();

  const figure = buildHumanFigure({ mirrored: false, ghost: false });
  group.add(figure);

  // Subtle coral floor pulse halo beneath Real Human's feet
  const floorHaloGeom = new THREE.RingGeometry(0.42, 0.56, 32);
  const floorHaloMat = new THREE.MeshBasicMaterial({
    color: COLORS.objectGlow,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const floorHalo = new THREE.Mesh(floorHaloGeom, floorHaloMat);
  floorHalo.rotation.x = -Math.PI / 2;
  floorHalo.position.y = FLOOR_Y + 0.025;
  group.add(floorHalo);

  const label = createTextSprite('O', {
    fontSize: 38,
    color: '#ffe4e6',
    bg: 'rgba(76, 5, 25, 0.88)',
    borderColor: 'rgba(251, 113, 133, 0.85)',
    scale: 0.0118,
  });
  label.position.set(0, 2.78, 0);
  group.add(label);

  // Generous invisible raycast collider attached to Real Human O for direct 3D XZ dragging
  const realHumanMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.64, 0.64, 2.58, 16),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    })
  );
  realHumanMesh.position.set(0, 1.29, 0);
  realHumanMesh.name = 'dragHandle_humanObj';
  realHumanMesh.userData.dragId = 'humanObj';
  realHumanMesh.castShadow = false;
  realHumanMesh.receiveShadow = false;
  realHumanMesh.renderOrder = -1;
  group.add(realHumanMesh);

  group.userData.figure = figure;
  group.userData.halo = floorHalo;
  group.userData.flagHalo = figure.userData.flagHalo;
  group.userData.realHumanMesh = realHumanMesh;
  return group;
}

// ─── Stylized Observer Eye ───────────────────────────────────────────
function createObserverEye() {
  const group = new THREE.Group();

  // Sclera dome pointing along local +X at chest/ray height Y_PLANE (1.45)
  const scleraGeom = new THREE.SphereGeometry(0.28, 24, 18);
  scleraGeom.scale(0.88, 0.82, 1.0);
  const scleraMat = new THREE.MeshStandardMaterial({
    color: COLORS.eyeWhite,
    roughness: 0.28,
    metalness: 0.08,
  });
  const sclera = new THREE.Mesh(scleraGeom, scleraMat);
  sclera.position.y = Y_PLANE;
  group.add(sclera);

  // Iris disc on +X face
  const irisGeom = new THREE.SphereGeometry(0.145, 18, 14);
  irisGeom.scale(0.45, 1.0, 1.0);
  const irisMat = new THREE.MeshStandardMaterial({
    color: COLORS.eyeIris,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });
  const iris = new THREE.Mesh(irisGeom, irisMat);
  iris.position.set(0.21, Y_PLANE, 0);
  group.add(iris);

  // Dark pupil
  const pupilGeom = new THREE.SphereGeometry(0.078, 16, 12);
  pupilGeom.scale(0.4, 1.0, 1.0);
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x020617 });
  const pupil = new THREE.Mesh(pupilGeom, pupilMat);
  pupil.position.set(0.26, Y_PLANE, 0);
  group.add(pupil);

  // Eyelid arc bracket
  const lidGeom = new THREE.TorusGeometry(0.31, 0.022, 10, 24, Math.PI * 0.9);
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.4,
    metalness: 0.5,
  });
  const lid = new THREE.Mesh(lidGeom, lidMat);
  lid.rotation.y = Math.PI / 2;
  lid.rotation.z = -Math.PI * 0.45;
  lid.position.set(0.05, Y_PLANE, 0);
  group.add(lid);

  // Vertical stand seated cleanly on protractor floor y = 0.0
  const standH = Y_PLANE - FLOOR_Y - 0.22;
  const standMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.6,
    roughness: 0.4,
  });
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, standH, 12), standMat);
  stand.position.y = FLOOR_Y + standH / 2;
  group.add(stand);

  const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 20), standMat);
  standBase.position.y = FLOOR_Y + 0.02;
  group.add(standBase);

  const label = createTextSprite('Eye E', {
    fontSize: 30,
    color: '#e2e8f0',
    bg: 'rgba(15, 23, 42, 0.85)',
    borderColor: 'rgba(148, 163, 184, 0.55)',
    scale: 0.0102,
  });
  label.position.set(0, Y_PLANE + 0.56, 0);
  group.add(label);

  group.userData.label = label;
  return group;
}

// ─── Dynamic Dashed Image Circle (r = objDist) ───────────────────────
function rebuildImageCircle(group, radius) {
  clearGroup(group);

  const segs = 128;
  const pts = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * TWO_PI;
    pts.push(new THREE.Vector3(radius * Math.cos(a), FLOOR_Y + 0.045, radius * Math.sin(a)));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color: COLORS.circleDash,
    dashSize: 0.22,
    gapSize: 0.16,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.computeLineDistances();

  const label = createTextSprite(`r = ${radius.toFixed(1)} cm`, {
    fontSize: 28,
    color: '#cbd5e1',
    bg: 'rgba(8, 13, 24, 0.82)',
    borderColor: 'rgba(100, 116, 139, 0.55)',
    scale: 0.0095,
  });
  label.position.set(-radius - 0.52, 0.24, -0.42);

  group.add(line, label);
}

// ─── Virtual Human Image Marker Builder ──────────────────────────────
function createImageMarker(img, isSelected) {
  const group = new THREE.Group();
  const tintHex = img.isOdd ? COLORS.oddCyan : COLORS.evenAmber;
  const rawFade = img.fade ?? 1.0;
  const fade = isSelected ? Math.max(rawFade, 0.72) : rawFade;

  // Build explicit mirrored (odd-bounce) or unflipped (even-bounce) holographic human figure
  const figure = buildHumanFigure({
    mirrored: img.mirrored,
    ghost: true,
    tintHex,
    isSelected,
    fade,
  });
  figure.rotation.y = img.rotationY;
  group.add(figure);

  // Pulsing glowing golden selection ring on the floor beneath its feet when selected
  let selectHalo = null;
  let selectRing = null;
  if (isSelected) {
    const haloGeom = new THREE.RingGeometry(0.42, 0.72, 36);
    const haloMat = new THREE.MeshBasicMaterial({
      color: COLORS.selectedGold,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    selectHalo = new THREE.Mesh(haloGeom, haloMat);
    selectHalo.rotation.x = -Math.PI / 2;
    selectHalo.position.y = FLOOR_Y + 0.032;
    group.add(selectHalo);

    const ringGeom = new THREE.TorusGeometry(0.52, 0.034, 12, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: COLORS.selectedGold,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    });
    selectRing = new THREE.Mesh(ringGeom, ringMat);
    selectRing.rotation.x = Math.PI / 2;
    selectRing.position.y = FLOOR_Y + 0.042;
    group.add(selectRing);
  }

  // Label I₁..I_N floating neatly above the human's head
  const label = createTextSprite(img.label, {
    fontSize: isSelected ? 36 : 30,
    color: isSelected ? '#fef08a' : img.isOdd ? '#bae6fd' : '#fde68a',
    bg: isSelected
      ? 'rgba(66, 32, 6, 0.92)'
      : img.isOdd
        ? 'rgba(8, 28, 48, 0.84)'
        : 'rgba(54, 30, 8, 0.84)',
    borderColor: isSelected
      ? 'rgba(253, 224, 71, 0.92)'
      : img.isOdd
        ? 'rgba(56, 189, 248, 0.58)'
        : 'rgba(251, 191, 36, 0.58)',
    scale: isSelected ? 0.0114 : 0.0098,
  });
  label.position.set(0, isSelected ? 2.82 : 2.72, 0);
  if (label.material && fade < 1.0) {
    label.material.opacity = clamp(fade + 0.22, 0.36, 1.0);
  }
  group.add(label);

  group.position.set(img.x, 0, img.z);
  return { group, selectHalo, selectRing };
}

// ─── Parallel Infinity-Corridor Floor & Perspective Guides ───────────
function rebuildParallelGuides(group, objX) {
  clearGroup(group);

  const halfW = MIRROR_LEN / 2;
  const maxZ = (2 * PARALLEL_IMAGES_PER_SIDE + 1.2) * PARALLEL_HALF_GAP; // ~29.0 cm

  // Translucent fading corridor floor runway extending along ±Z
  const texCanvas = document.createElement('canvas');
  texCanvas.width = 128;
  texCanvas.height = 512;
  const tctx = texCanvas.getContext('2d');
  const grad = tctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, 'rgba(14, 165, 233, 0.0)');
  grad.addColorStop(0.16, 'rgba(14, 165, 233, 0.14)');
  grad.addColorStop(0.42, 'rgba(30, 58, 138, 0.28)');
  grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.34)');
  grad.addColorStop(0.58, 'rgba(30, 58, 138, 0.28)');
  grad.addColorStop(0.84, 'rgba(14, 165, 233, 0.14)');
  grad.addColorStop(1.0, 'rgba(14, 165, 233, 0.0)');
  tctx.fillStyle = grad;
  tctx.fillRect(0, 0, 128, 512);

  // Subtle glowing corridor edge strips on texture
  tctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
  tctx.fillRect(0, 0, 3, 512);
  tctx.fillRect(125, 0, 3, 512);

  const runwayTex = new THREE.CanvasTexture(texCanvas);
  runwayTex.colorSpace = THREE.SRGBColorSpace;
  const runway = new THREE.Mesh(
    new THREE.PlaneGeometry(MIRROR_LEN, maxZ * 2),
    new THREE.MeshBasicMaterial({
      map: runwayTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(0, FLOOR_Y + 0.018, 0);
  group.add(runway);

  // Virtual mirror bay threshold bars every 2*D = 4.4 cm fading outward
  for (let bay = 1; bay <= PARALLEL_IMAGES_PER_SIDE; bay += 1) {
    const zBay = (2 * bay + 1) * PARALLEL_HALF_GAP;
    const alpha = clamp(0.42 - (bay - 1) * 0.06, 0.08, 0.42);
    const barMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: alpha,
    });
    for (const side of [-1, 1]) {
      const z = side * zBay;
      const barGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-halfW, FLOOR_Y + 0.032, z),
        new THREE.Vector3(halfW, FLOOR_Y + 0.032, z),
      ]);
      group.add(new THREE.Line(barGeom, barMat));
    }
  }

  // Straight dashed alignment axis at x = objX (r → ∞ limit of the image circle!)
  const axisDash = createDashedLine(
    new THREE.Vector3(objX, FLOOR_Y + 0.045, -maxZ + 1.0),
    new THREE.Vector3(objX, FLOOR_Y + 0.045, maxZ - 1.0),
    COLORS.circleDash,
    0.34,
    0.24,
    0.72
  );
  group.add(axisDash);

  // Parallel gap dimension bracket on the -X edge between M₁ (z=-2.2) and M₂ (z=+2.2)
  const gx = -halfW - 0.34;
  const bracketPts = [
    new THREE.Vector3(gx, FLOOR_Y + 0.05, -PARALLEL_HALF_GAP),
    new THREE.Vector3(gx, FLOOR_Y + 0.05, PARALLEL_HALF_GAP),
    new THREE.Vector3(gx - 0.14, FLOOR_Y + 0.05, -PARALLEL_HALF_GAP),
    new THREE.Vector3(gx + 0.14, FLOOR_Y + 0.05, -PARALLEL_HALF_GAP),
    new THREE.Vector3(gx - 0.14, FLOOR_Y + 0.05, PARALLEL_HALF_GAP),
    new THREE.Vector3(gx + 0.14, FLOOR_Y + 0.05, PARALLEL_HALF_GAP),
  ];
  const bracketGeom = new THREE.BufferGeometry().setFromPoints(bracketPts);
  const bracketMat = new THREE.LineBasicMaterial({
    color: COLORS.angleArc,
    transparent: true,
    opacity: 0.88,
  });
  group.add(new THREE.LineSegments(bracketGeom, bracketMat));

  const gapLabel = createTextSprite(`d = ${(2 * PARALLEL_HALF_GAP).toFixed(1)} cm · θ = 0°`, {
    fontSize: 28,
    color: '#bae6fd',
    bg: 'rgba(8, 22, 42, 0.88)',
    borderColor: 'rgba(56, 189, 248, 0.65)',
    scale: 0.0096,
  });
  gapLabel.position.set(gx - 0.95, FLOOR_Y + 0.32, 0);
  group.add(gapLabel);

  // Luminous infinity markers at both far ends of the image corridor
  for (const side of [-1, 1]) {
    const infLabel = createTextSprite('··· ∞', {
      fontSize: 36,
      color: '#fde68a',
      bg: 'rgba(54, 30, 8, 0.82)',
      borderColor: 'rgba(251, 191, 36, 0.62)',
      scale: 0.0115,
    });
    infLabel.position.set(objX, Y_PLANE + 0.25, side * (maxZ - 0.5));
    group.add(infLabel);
  }
}

// ─── Angle Arc Indicator inside Mirror Wedge ─────────────────────────
function rebuildAngleArc(group, thetaRad, objDist) {
  clearGroup(group);

  const arcR = Math.min(1.22, Math.max(0.62, objDist * 0.52));
  const segs = Math.max(12, Math.round(radToDeg(thetaRad) / 3));
  const pts = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * thetaRad;
    pts.push(new THREE.Vector3(arcR * Math.cos(a), FLOOR_Y + 0.05, arcR * Math.sin(a)));
  }
  const arcGeom = new THREE.BufferGeometry().setFromPoints(pts);
  const arcMat = new THREE.LineBasicMaterial({
    color: COLORS.angleArc,
    transparent: true,
    opacity: 0.9,
  });
  group.add(new THREE.Line(arcGeom, arcMat));

  // Subtle translucent sector fill on protractor floor
  const wedgeShape = new THREE.Shape();
  wedgeShape.moveTo(0, 0);
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * thetaRad;
    wedgeShape.lineTo(arcR * Math.cos(a), -arcR * Math.sin(a));
  }
  wedgeShape.closePath();
  const fillGeom = new THREE.ShapeGeometry(wedgeShape);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fill = new THREE.Mesh(fillGeom, fillMat);
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = FLOOR_Y + 0.03;
  group.add(fill);

  // Angle readout sprite
  const mid = thetaRad / 2;
  const label = createTextSprite(`θ = ${Math.round(radToDeg(thetaRad))}°`, {
    fontSize: 30,
    color: '#bae6fd',
    bg: 'rgba(8, 22, 42, 0.86)',
    borderColor: 'rgba(56, 189, 248, 0.6)',
    scale: 0.0102,
  });
  label.position.set(
    (arcR + 0.44) * Math.cos(mid),
    FLOOR_Y + 0.25,
    (arcR + 0.44) * Math.sin(mid)
  );
  group.add(label);
}

// ─── First-Person Observer Kaleidoscope Preview (220×170 Canvas) ─────
function makePreviewCamera(camPos, lookAt, fovXRad, w, h) {
  const fx = lookAt.x - camPos.x;
  const fy = lookAt.y - camPos.y;
  const fz = lookAt.z - camPos.z;
  const fLen = Math.hypot(fx, fy, fz) || 1;
  const fwd = { x: fx / fLen, y: fy / fLen, z: fz / fLen };

  // Right-handed camera basis: right = normalize(fwd × worldUp(0,1,0)) = (-fwd.z, 0, fwd.x)
  const rLen = Math.hypot(-fwd.z, fwd.x) || 1;
  const right = { x: -fwd.z / rLen, y: 0, z: fwd.x / rLen };

  // camUp = right × fwd
  const up = {
    x: right.y * fwd.z - right.z * fwd.y,
    y: right.z * fwd.x - right.x * fwd.z,
    z: right.x * fwd.y - right.y * fwd.x,
  };

  const focal = (w * 0.5) / Math.tan(fovXRad * 0.5);
  const cx = w * 0.5;
  const cy = h * 0.5;

  return {
    pos: camPos,
    fwd,
    right,
    up,
    focal,
    project(px, py, pz) {
      const dx = px - camPos.x;
      const dy = py - camPos.y;
      const dz = pz - camPos.z;
      const zCam = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (zCam <= 0.18) return null;
      const xCam = dx * right.x + dy * right.y + dz * right.z;
      const yCam = dx * up.x + dy * up.y + dz * up.z;
      return {
        x: cx + (xCam / zCam) * focal,
        y: cy - (yCam / zCam) * focal,
        z: zCam,
        scale: focal / zCam,
      };
    },
  };
}

/**
 * Render a 3D-projected miniature of the asymmetric human figure onto the circular
 * first-person kaleidoscope viewport, preserving exact front/back visibility,
 * golden chest badge side, and waving coral-red flag hand chirality.
 */
function drawProjectedHuman(ctx, cam, item) {
  const baseP = cam.project(item.x, 0.04, item.z);
  const headP = cam.project(item.x, 2.02, item.z);
  if (!baseP || !headP) return;

  const s = item.mirrored ? -1 : 1;
  const fx = item.forward.x;
  const fz = item.forward.z;

  const projLocal = (lx, ly, lz) => {
    const lzm = lz * s;
    const wx = item.x + lx * fx + lzm * -fz;
    const wz = item.z + lx * fz + lzm * fx;
    return cam.project(wx, ly, wz);
  };

  // Determine whether observer sees the human's front (+faceCos) or back (-faceCos)
  const toCamX = cam.pos.x - item.x;
  const toCamZ = cam.pos.z - item.z;
  const toCamLen = Math.hypot(toCamX, toCamZ) || 1;
  const faceCos = (fx * toCamX + fz * toCamZ) / toCamLen;
  const isFront = faceCos > -0.08;

  const isReal = Boolean(item.isReal);
  const isSel = Boolean(item.isSelected);
  const alpha = clamp(item.alpha ?? (isReal ? 1.0 : 0.86), 0.16, 1.0);
  const sc = headP.scale;

  // Color palette matching the 3D scene (solid real vs odd-cyan vs even-amber)
  const jacketCol = isReal ? '#3b82f6' : item.isOdd ? '#38bdf8' : '#f59e0b';
  const jacketDark = isReal ? '#1d4ed8' : item.isOdd ? '#0284c7' : '#b45309';
  const pantsCol = isReal ? '#1e293b' : item.isOdd ? '#164e63' : '#78350f';
  const skinCol = isReal ? '#f5cfb4' : item.isOdd ? '#bae6fd' : '#fde68a';
  const hairCol = isReal ? '#0f172a' : item.isOdd ? '#082f49' : '#451a03';
  const restArmCol = isReal ? '#64748b' : item.isOdd ? '#0ea5e9' : '#d97706';
  const flagCol = isReal ? '#ff4d5e' : item.isOdd ? '#ff5a87' : '#ff6b57';

  // Project key 3D body joints
  const lFoot = projLocal(0.03, 0.08, -0.115);
  const rFoot = projLocal(0.03, 0.08, 0.115);
  const lHip = projLocal(0, 0.96, -0.115);
  const rHip = projLocal(0, 0.96, 0.115);
  const pelvisP = projLocal(0, 0.98, 0);
  const chestP = projLocal(0, 1.4, 0);
  const rSh = projLocal(0, 1.59, 0.285);
  const rEl = projLocal(0.05, 1.79, 0.5);
  const rWr = projLocal(0.11, 2.08, 0.64);
  const poleBot = projLocal(0.1, 1.97, 0.625);
  const poleTop = projLocal(0.15, 2.47, 0.725);
  const flagTip = projLocal(0.0, 2.33, 1.03);
  const flagMid = projLocal(0.1, 2.33, 0.86);
  const lSh = projLocal(0, 1.59, -0.285);
  const lEl = projLocal(-0.02, 1.29, -0.34);
  const lWr = projLocal(0.03, 1.0, -0.305);
  const badgeP = projLocal(0.19, 1.45, -0.145);
  const eyeL = projLocal(0.2, 2.04, -0.065);
  const eyeR = projLocal(0.2, 2.04, 0.065);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Floor base disc / selection glow halo
  const discRx = Math.max(2.2, 0.39 * sc);
  const discRy = Math.max(0.9, discRx * 0.28);
  if (isSel) {
    ctx.save();
    ctx.strokeStyle = '#fde047';
    ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(baseP.x, baseP.y, discRx * 1.42, discRy * 1.45, 0, 0, TWO_PI);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else {
    ctx.fillStyle = isReal
      ? 'rgba(251, 113, 133, 0.28)'
      : item.isOdd
        ? 'rgba(56, 189, 248, 0.22)'
        : 'rgba(251, 191, 36, 0.22)';
    ctx.beginPath();
    ctx.ellipse(baseP.x, baseP.y, discRx, discRy, 0, 0, TWO_PI);
    ctx.fill();
  }

  // Helper to stroke a 3D limb segment
  const drawLimb = (p1, p2, radiusWorld, color) => {
    if (!p1 || !p2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.1, radiusWorld * 2 * ((p1.scale + p2.scale) * 0.5));
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  };

  // Legs
  drawLimb(lFoot, lHip, 0.088, pantsCol);
  drawLimb(rFoot, rHip, 0.088, pantsCol);

  // Resting arm (-Z * s)
  drawLimb(lSh, lEl, 0.062, restArmCol);
  drawLimb(lEl, lWr, 0.052, restArmCol);

  // Torso polygon/capsule connecting shoulders & pelvis
  if (pelvisP && chestP && lSh && rSh) {
    const torsoW = Math.max(2.6, Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y) * 0.72, 0.34 * sc);
    const torsoH = Math.max(3.4, Math.abs(pelvisP.y - (lSh.y + rSh.y) * 0.5));
    const topY = (lSh.y + rSh.y) * 0.5 - 0.05 * sc;
    ctx.fillStyle = isFront ? jacketCol : jacketDark;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(chestP.x - torsoW * 0.5, topY, torsoW, torsoH, Math.min(3.5, torsoW * 0.35));
    } else {
      ctx.rect(chestP.x - torsoW * 0.5, topY, torsoW, torsoH);
    }
    ctx.fill();

    // Crisp white front shirt strip & glowing golden chest badge when facing observer
    if (isFront && torsoW >= 3.2) {
      ctx.fillStyle = isReal ? '#f8fafc' : item.isOdd ? '#e0f2fe' : '#fef3c7';
      ctx.fillRect(chestP.x - torsoW * 0.14, topY + torsoH * 0.06, torsoW * 0.28, torsoH * 0.84);
    }
    if (isFront && badgeP) {
      const br = Math.max(1.3, 0.068 * badgeP.scale);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(badgeP.x, badgeP.y, br, 0, TWO_PI);
      ctx.fill();
    }
  }

  // Waving arm (+Z * s) raised high + glowing coral-red pennant flag
  drawLimb(rSh, rEl, 0.064, jacketCol);
  drawLimb(rEl, rWr, 0.054, jacketCol);
  if (rWr) {
    ctx.fillStyle = skinCol;
    ctx.beginPath();
    ctx.arc(rWr.x, rWr.y, Math.max(1.1, 0.068 * rWr.scale), 0, TWO_PI);
    ctx.fill();
  }

  // Flag pole + bright waving coral-red pennant (unmistakable chirality beacon!)
  if (poleBot && poleTop) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = Math.max(0.85, 0.028 * poleTop.scale);
    ctx.beginPath();
    ctx.moveTo(poleBot.x, poleBot.y);
    ctx.lineTo(poleTop.x, poleTop.y);
    ctx.stroke();

    if (flagTip && flagMid) {
      const fh = Math.max(2.6, 0.25 * poleTop.scale);
      ctx.save();
      ctx.fillStyle = flagCol;
      ctx.shadowColor = flagCol;
      ctx.shadowBlur = isSel ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(poleTop.x, poleTop.y + fh * 0.12);
      ctx.lineTo(flagMid.x, flagMid.y - fh * 0.45);
      ctx.lineTo(flagTip.x, flagTip.y - fh * 0.34);
      ctx.lineTo(flagTip.x, flagTip.y + fh * 0.34);
      ctx.lineTo(flagMid.x, flagMid.y + fh * 0.45);
      ctx.lineTo(poleTop.x, poleTop.y + fh * 0.96);
      ctx.closePath();
      ctx.fill();

      // Luminous coral beacon dot at pole tip
      ctx.fillStyle = '#fff1f2';
      ctx.beginPath();
      ctx.arc(poleTop.x, poleTop.y, Math.max(1.1, 0.06 * poleTop.scale), 0, TWO_PI);
      ctx.fill();
      ctx.restore();
    }
  }

  // Head + Hair Cap + Eyes (front vs back)
  const headR = Math.max(2.0, 0.21 * headP.scale);
  ctx.fillStyle = isFront ? skinCol : hairCol;
  ctx.beginPath();
  ctx.arc(headP.x, headP.y, headR, 0, TWO_PI);
  ctx.fill();

  if (isFront) {
    // Hair cap across top of head
    ctx.fillStyle = hairCol;
    ctx.beginPath();
    ctx.arc(headP.x, headP.y - headR * 0.14, headR * 0.96, Math.PI * 1.06, TWO_PI - 0.06);
    ctx.fill();

    // Eyes when large enough to resolve
    if (headR >= 3.2 && eyeL && eyeR) {
      ctx.fillStyle = '#020617';
      const er = Math.max(0.75, headR * 0.16);
      ctx.beginPath();
      ctx.arc(eyeL.x, eyeL.y, er, 0, TWO_PI);
      ctx.arc(eyeR.x, eyeR.y, er, 0, TWO_PI);
      ctx.fill();
    }
  }

  // Compact tag above Real Human O or Selected Image
  if (item.showTag && item.tag && headR >= 2.2) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha + 0.15, 0.55, 1.0);
    ctx.font = `700 ${isReal || isSel ? 9 : 8}px 'JetBrains Mono', monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const ty = (poleTop ? Math.min(headP.y - headR - 2, poleTop.y - 2) : headP.y - headR - 2);
    const labelColor = isReal ? '#fda4af' : isSel ? '#fef08a' : item.isOdd ? '#7dd3fc' : '#fcd34d';
    ctx.fillStyle = 'rgba(4, 9, 20, 0.72)';
    const tw = ctx.measureText(item.tag).width + 6;
    ctx.fillRect(headP.x - tw * 0.5, ty - 10, tw, 10);
    ctx.fillStyle = labelColor;
    ctx.fillText(item.tag, headP.x, ty);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draw the circular First-Person Observer Kaleidoscope / Infinity Tunnel Preview
 * onto the 220×170 preview canvas.
 */
function drawObserverPreview(ctx, w, h, data) {
  ctx.clearRect(0, 0, w, h);

  // Dark studio exterior backdrop
  ctx.fillStyle = '#04070d';
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const R = Math.min(w, h) * 0.455; // Sleek circular eyepiece aperture

  // Clip all first-person scene rendering inside the circular kaleidoscope aperture
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TWO_PI);
  ctx.clip();

  if (data.parallelMode) {
    // ── PARALLEL MODE: Receding Infinite Glowing Mirror Hallway ──────
    const { objXZ, objForward, images, selectedImg, showRays, observerRatio } = data;
    const dirZ = showRays && selectedImg && selectedImg.z > 0 ? 1 : -1;

    // Slight lateral offset from corridor centerline so observer looks past O down the tunnel
    const camOffsetX = 0.52 + (observerRatio - 0.5) * 1.1;
    const camPos = {
      x: clamp(objXZ.x + camOffsetX, -2.2, 2.35),
      y: 2.08,
      z: -dirZ * (PARALLEL_HALF_GAP - 0.08),
    };
    const lookAt = {
      x: objXZ.x * 0.65,
      y: 1.24,
      z: dirZ * 18.0,
    };
    const cam = makePreviewCamera(camPos, lookAt, degToRad(62), w, h);

    // Deep atmospheric tunnel sky/floor gradient
    const bgGrad = ctx.createRadialGradient(cx, cy - 2, 2, cx, cy, R * 1.15);
    bgGrad.addColorStop(0, '#10294a');
    bgGrad.addColorStop(0.38, '#09162a');
    bgGrad.addColorStop(1, '#030712');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const halfW = MIRROR_LEN / 2;
    const wallH = MIRROR_HEIGHT + 0.15;

    // Vanishing point glow at infinity
    const vp = cam.project(objXZ.x * 0.5, 1.32, dirZ * 90);
    if (vp) {
      const vpGrad = ctx.createRadialGradient(vp.x, vp.y, 1, vp.x, vp.y, 26);
      vpGrad.addColorStop(0, 'rgba(253, 224, 71, 0.36)');
      vpGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.2)');
      vpGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = vpGrad;
      ctx.beginPath();
      ctx.arc(vp.x, vp.y, 26, 0, TWO_PI);
      ctx.fill();
    }

    // Converging hallway floor/ceiling guide lines into infinity
    const nearCorners = [
      cam.project(-halfW, 0, dirZ * PARALLEL_HALF_GAP),
      cam.project(halfW, 0, dirZ * PARALLEL_HALF_GAP),
      cam.project(halfW, wallH, dirZ * PARALLEL_HALF_GAP),
      cam.project(-halfW, wallH, dirZ * PARALLEL_HALF_GAP),
    ];
    const farZ = dirZ * (PARALLEL_HALF_GAP + 8 * 2 * PARALLEL_HALF_GAP);
    const farCorners = [
      cam.project(-halfW, 0, farZ),
      cam.project(halfW, 0, farZ),
      cam.project(halfW, wallH, farZ),
      cam.project(-halfW, wallH, farZ),
    ];
    if (nearCorners.every(Boolean) && farCorners.every(Boolean)) {
      // Translucent perspective hallway floor
      const floorGrad = ctx.createLinearGradient(0, nearCorners[0].y, 0, farCorners[0].y);
      floorGrad.addColorStop(0, 'rgba(30, 58, 138, 0.42)');
      floorGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
      ctx.fillStyle = floorGrad;
      ctx.beginPath();
      ctx.moveTo(nearCorners[0].x, nearCorners[0].y);
      ctx.lineTo(nearCorners[1].x, nearCorners[1].y);
      ctx.lineTo(farCorners[1].x, farCorners[1].y);
      ctx.lineTo(farCorners[0].x, farCorners[0].y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i += 1) {
        ctx.beginPath();
        ctx.moveTo(nearCorners[i].x, nearCorners[i].y);
        ctx.lineTo(farCorners[i].x, farCorners[i].y);
        ctx.stroke();
      }
    }

    // Concentric receding glowing mirror-frame portals
    for (let bay = 7; bay >= 0; bay -= 1) {
      const zPlane = dirZ * (PARALLEL_HALF_GAP + bay * 2 * PARALLEL_HALF_GAP);
      const bl = cam.project(-halfW, 0, zPlane);
      const br = cam.project(halfW, 0, zPlane);
      const tr = cam.project(halfW, wallH, zPlane);
      const tl = cam.project(-halfW, wallH, zPlane);
      if (!bl || !br || !tr || !tl) continue;

      const bayAlpha = clamp(0.62 - bay * 0.068, 0.12, 0.62);
      ctx.strokeStyle = bay % 2 === 0
        ? `rgba(125, 211, 252, ${bayAlpha})`
        : `rgba(251, 191, 36, ${bayAlpha * 0.85})`;
      ctx.lineWidth = bay === 0 ? 1.8 : 1.05;
      ctx.beginPath();
      ctx.moveTo(bl.x, bl.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(tr.x, tr.y);
      ctx.lineTo(tl.x, tl.y);
      ctx.closePath();
      ctx.stroke();
    }

    // Gather virtual humans down the viewed corridor (+ 2 ultra-deep fading echoes for ∞ illusion)
    const tunnelHumans = images
      .filter((img) => img.side === dirZ)
      .map((img) => {
        const isSel = Boolean(showRays && selectedImg && img.index === selectedImg.index);
        return {
          x: img.x,
          z: img.z,
          forward: img.forward,
          mirrored: img.mirrored,
          isOdd: img.isOdd,
          isReal: false,
          isSelected: isSel,
          alpha: isSel ? 0.98 : clamp(0.92 - (img.bounces - 1) * 0.12, 0.24, 0.92),
          showTag: isSel || img.bounces <= 2,
          tag: img.label,
        };
      });

    for (let extraB = PARALLEL_IMAGES_PER_SIDE + 1; extraB <= PARALLEL_IMAGES_PER_SIDE + 2; extraB += 1) {
      const isOdd = extraB % 2 === 1;
      const zExtra = dirZ * (2 * extraB * PARALLEL_HALF_GAP) + (isOdd ? -objXZ.z : objXZ.z);
      tunnelHumans.push({
        x: objXZ.x,
        z: zExtra,
        forward: { x: objForward.x, z: isOdd ? -objForward.z : objForward.z },
        mirrored: isOdd,
        isOdd,
        isReal: false,
        isSelected: false,
        alpha: extraB === PARALLEL_IMAGES_PER_SIDE + 1 ? 0.22 : 0.14,
        showTag: false,
        tag: '',
      });
    }

    // Painter's algorithm: farthest virtual humans first
    tunnelHumans.sort((a, b) => Math.abs(b.z - camPos.z) - Math.abs(a.z - camPos.z));
    for (const hItem of tunnelHumans) {
      drawProjectedHuman(ctx, cam, hItem);
    }

    // Subtle mirror glass reflection sweep across the front mirror plane
    const glassSheen = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    glassSheen.addColorStop(0, 'rgba(125, 211, 252, 0.08)');
    glassSheen.addColorStop(0.48, 'rgba(56, 189, 248, 0.0)');
    glassSheen.addColorStop(1, 'rgba(125, 211, 252, 0.06)');
    ctx.fillStyle = glassSheen;
    ctx.fillRect(0, 0, w, h);

    // Draw Real Human O in foreground (in front of the mirror glass!)
    drawProjectedHuman(ctx, cam, {
      x: objXZ.x,
      z: objXZ.z,
      forward: objForward,
      mirrored: false,
      isOdd: false,
      isReal: true,
      isSelected: false,
      alpha: 1.0,
      showTag: true,
      tag: 'O',
    });

    // Subtle glowing ∞ glyph near vanishing point
    if (vp) {
      ctx.save();
      ctx.font = "700 11px 'JetBrains Mono', monospace";
      ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('∞', vp.x, vp.y - 10);
      ctx.restore();
    }
  } else {
    // ── ANGLED WEDGE MODE: First-Person Kaleidoscope View into Hinge ─
    const {
      thetaRad,
      rObj,
      objXZ,
      objForward,
      eyeXZ,
      images,
      selectedImg,
      showRays,
      mirrorAngles,
    } = data;

    const rEye = Math.hypot(eyeXZ.x, eyeXZ.z) || MIN_EYE_DIST;
    // Observer stands at Eye E slightly elevated to look cleanly over O into the mirror wedge
    const camPos = { x: eyeXZ.x, y: 2.28, z: eyeXZ.z };
    const lookAt = { x: 0, y: 1.12, z: 0 };
    const spanHalf = Math.asin(clamp(rObj / Math.max(rEye, rObj + 0.35), 0.25, 0.92));
    const fovX = clamp(spanHalf * 2.38, degToRad(66), degToRad(112));
    const cam = makePreviewCamera(camPos, lookAt, fovX, w, h);

    // Atmospheric optics studio backdrop
    const bgGrad = ctx.createRadialGradient(cx, cy - 10, 4, cx, cy, R * 1.1);
    bgGrad.addColorStop(0, '#0f2039');
    bgGrad.addColorStop(0.55, '#091324');
    bgGrad.addColorStop(1, '#040811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Project floor horizon & subtle virtual image circle ring on studio floor
    const circlePts = [];
    for (let i = 0; i <= 48; i += 1) {
      const a = (i / 48) * TWO_PI;
      const p = cam.project(rObj * Math.cos(a), 0.02, rObj * Math.sin(a));
      if (p) circlePts.push(p);
    }
    if (circlePts.length > 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.32)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(circlePts[0].x, circlePts[0].y);
      for (let i = 1; i < circlePts.length; i += 1) {
        ctx.lineTo(circlePts[i].x, circlePts[i].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Prepare all virtual humans sorted farthest-to-nearest from Eye E
    const virtualItems = images.map((img) => {
      const isSel = Boolean(showRays && selectedImg && img.index === selectedImg.index);
      const rayCheck = traceImageRay(eyeXZ, img, mirrorAngles);
      const isClipped = Boolean(rayCheck && rayCheck.clipped);
      const dist = Math.hypot(img.x - camPos.x, img.z - camPos.z);
      return {
        x: img.x,
        z: img.z,
        forward: img.forward,
        mirrored: img.mirrored,
        isOdd: img.isOdd,
        isReal: false,
        isSelected: isSel,
        dist,
        alpha: isSel ? 0.98 : isClipped ? 0.36 : clamp(0.88 - (img.bounces - 1) * 0.05, 0.56, 0.88),
        showTag: isSel || (images.length <= 7 && img.bounces <= 2),
        tag: img.label,
      };
    });
    virtualItems.sort((a, b) => b.dist - a.dist);

    // Draw virtual humans behind the mirrors first
    for (const vItem of virtualItems) {
      drawProjectedHuman(ctx, cam, vItem);
    }

    // Draw translucent mirror panels M₁ & M₂ and the central metallic hinge seam
    const drawMirrorWall = (alphaRad) => {
      const ex = MIRROR_LEN * Math.cos(alphaRad);
      const ez = MIRROR_LEN * Math.sin(alphaRad);
      const p0b = cam.project(0, 0, 0);
      const p0t = cam.project(0, MIRROR_HEIGHT, 0);
      const p1b = cam.project(ex, 0, ez);
      const p1t = cam.project(ex, MIRROR_HEIGHT, ez);
      if (!p0b || !p0t || !p1b || !p1t) return;

      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.065)';
      ctx.beginPath();
      ctx.moveTo(p0b.x, p0b.y);
      ctx.lineTo(p1b.x, p1b.y);
      ctx.lineTo(p1t.x, p1t.y);
      ctx.lineTo(p0t.x, p0t.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(125, 211, 252, 0.58)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(p0t.x, p0t.y);
      ctx.lineTo(p1t.x, p1t.y);
      ctx.moveTo(p0b.x, p0b.y);
      ctx.lineTo(p1b.x, p1b.y);
      ctx.stroke();
      ctx.restore();
    };
    drawMirrorWall(0);
    drawMirrorWall(thetaRad);

    // Central hinge vertical line where M₁ and M₂ meet
    const hingeBot = cam.project(0, 0, 0);
    const hingeTop = cam.project(0, MIRROR_HEIGHT + 0.08, 0);
    if (hingeBot && hingeTop) {
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(hingeBot.x, hingeBot.y);
      ctx.lineTo(hingeTop.x, hingeTop.y);
      ctx.stroke();
      ctx.restore();
    }

    // Draw Real Human O in the foreground (strictly in front of the mirrors!)
    drawProjectedHuman(ctx, cam, {
      x: objXZ.x,
      z: objXZ.z,
      forward: objForward,
      mirrored: false,
      isOdd: false,
      isReal: true,
      isSelected: false,
      alpha: 1.0,
      showTag: true,
      tag: 'O',
    });
  }

  // Subtle curved eyepiece glass vignette inside circle
  const vig = ctx.createRadialGradient(cx, cy, R * 0.62, cx, cy, R);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(2, 6, 18, 0.52)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle specular eyepiece arc sheen at upper-left
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.16)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 4, Math.PI * 1.12, Math.PI * 1.48);
  ctx.stroke();

  ctx.restore(); // End circular clip

  // Sleek outer circular kaleidoscope bezel + reticle tick marks
  ctx.save();
  ctx.strokeStyle = data.parallelMode
    ? 'rgba(251, 191, 36, 0.72)'
    : 'rgba(56, 189, 248, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TWO_PI);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 4, 0, TWO_PI);
  ctx.stroke();

  // Four subtle cardinal reticle ticks on outer ring
  for (let i = 0; i < 4; i += 1) {
    const a = i * (Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(cx + (R + 1) * Math.cos(a), cy + (R + 1) * Math.sin(a));
    ctx.lineTo(cx + (R + 6) * Math.cos(a), cy + (R + 6) * Math.sin(a));
    ctx.stroke();
  }

  // Minimal high-contrast outer corner legends (well clear of circular aperture)
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('EYE', 6, 6);
  ctx.fillText('POV', 6, 16);

  ctx.textAlign = 'right';
  ctx.fillStyle = data.parallelMode ? '#fde68a' : '#7dd3fc';
  ctx.fillText(data.parallelMode ? 'θ=0°' : `θ=${Math.round(data.thetaDeg)}°`, w - 6, 6);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.fillText(data.parallelMode ? '∞' : `N=${data.images.length}`, w - 6, 16);

  // Bottom-left / bottom-right chirality dot cues
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(10, h - 10, 3, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = 'rgba(186, 230, 253, 0.8)';
  ctx.fillText('Flip', 16, h - 6);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.arc(w - 30, h - 10, 3, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = 'rgba(253, 230, 138, 0.8)';
  ctx.fillText('Same', w - 5, h - 6);
  ctx.restore();
}

// ─── Lab Graph Spec Builder ──────────────────────────────────────────
function buildGraphSpec(thetaDeg, images, parallelMode = false) {
  const stepPoints = [];
  const contPoints = [];

  for (let deg = 20; deg <= 180; deg += 1) {
    stepPoints.push({ x: deg, y: Math.floor(360 / deg) - 1 });
    contPoints.push({ x: deg, y: 360 / deg - 1 });
  }

  const rows = images.map((img) => [
    { text: img.label, tone: img.isOdd ? 'cyan' : 'amber' },
    img.merged ? `${img.chainLabel} (merged)` : img.chainLabel,
    String(img.bounces),
    { text: img.parity, tone: img.isOdd ? 'cyan' : 'amber' },
  ]);

  const guides = [
    { x: 90, color: 'rgba(148, 163, 184, 0.35)', label: '90° (3)' },
    { x: 60, color: 'rgba(56, 189, 248, 0.38)', label: '60° (5)' },
    { x: 45, color: 'rgba(251, 191, 36, 0.35)', label: '45° (7)' },
  ];
  if (parallelMode) {
    guides.unshift({ x: 20, color: 'rgba(251, 191, 36, 0.72)', label: 'θ → 0° (∞)' });
  }

  return {
    title: 'Images N vs Mirror Angle θ',
    subtitle: parallelMode
      ? 'Parallel mirrors (θ = 0°): vertical asymptote lim(360°/θ − 1) = ∞'
      : 'Step-hyperbola N = ⌊360°/θ⌋ − 1 with continuous reference 360°/θ − 1',
    xLabel: 'Mirror Angle θ (°)',
    yLabel: 'Number of Images N',
    xMin: 20,
    xMax: 180,
    yMin: 0,
    yMax: 18,
    xTicks: 8,
    yTicks: 6,
    formatX: (v) => `${Math.round(v)}°`,
    formatY: (v) => `${Math.round(v)}`,
    badgeText: parallelMode ? 'θ=0° → N=∞' : `θ=${Math.round(thetaDeg)}° → N=${images.length}`,
    guides,
    series: [
      {
        points: contPoints,
        color: 'rgba(148, 163, 184, 0.55)',
        width: 1.4,
        dash: [5, 4],
      },
      {
        points: stepPoints,
        color: '#38bdf8',
        width: 2.2,
      },
    ],
    currentPoint: parallelMode
      ? null
      : {
          x: thetaDeg,
          y: images.length,
          color: '#fde047',
        },
    table: {
      title: parallelMode
        ? `Infinity Tunnel Images (${images.length} shown · ∞ total)`
        : `Visible Virtual Images (${images.length})`,
      headers: ['Image', 'Mirror Chain', 'Bounces', 'Parity'],
      rows,
    },
  };
}

// ─── Dynamic Scene Rebuild ───────────────────────────────────────────
function clearGroup(grp) {
  while (grp.children.length > 0) {
    const ch = grp.children[0];
    grp.remove(ch);
    disposeObject3D(ch);
  }
}

function updateScene(params) {
  if (!state) return;

  const parallelMode = Boolean(params.parallelMode);
  const thetaDeg = clamp(Number(params.mirrorAngle ?? 60), 20, 180);
  const objPosRatio = clamp(Number(params.objPosRatio ?? 0.5), 0.15, 0.85);
  const objDist = clamp(Number(params.objDist ?? DEFAULT_OBJ_DIST), 1.2, 4.5);
  const objYaw = Number(params.objYaw ?? 0);
  const observerRatio = clamp(Number(params.observerRatio ?? 0.55), 0.15, 0.85);
  const showImageCircle = Boolean(params.showImageCircle);
  const showRays = Boolean(params.showRays);

  state.lastParams = {
    parallelMode,
    mirrorAngle: thetaDeg,
    objPosRatio,
    objDist,
    objYaw,
    observerRatio,
    showImageCircle,
    showRays,
  };

  let thetaRad = 0;
  let rObj = objDist;
  let mirrorAngles = null;
  let objXZ;
  let objForward;
  let objRotationY;
  let images;
  let eyeXZ;

  if (parallelMode) {
    // Strictly parallel facing mirrors along X: M₁ at z = -2.2 (+Z face), M₂ at z = +2.2 (-Z face)
    const solution = solveParallelImages(objPosRatio, objDist, objYaw);
    ({ objXZ, objForward, objRotationY, images } = solution);

    state.mirror1Pivot.position.set(-MIRROR_LEN / 2, 0, -PARALLEL_HALF_GAP);
    state.mirror1Pivot.rotation.y = 0;
    state.mirror2Pivot.position.set(-MIRROR_LEN / 2, 0, PARALLEL_HALF_GAP);
    state.mirror2Pivot.rotation.y = 0;

    state.hinge.visible = false;
    state.angleArcGroup.visible = false;
    state.imageCircle.visible = false;
    state.parallelGuidesGroup.visible = true;
    rebuildParallelGuides(state.parallelGuidesGroup, objXZ.x);

    // Position Observer Eye E near the open +X edge looking obliquely into the mirror corridor
    const eyeZ = (observerRatio - 0.5) * 3.2;
    eyeXZ = { x: PARALLEL_EYE_X, z: eyeZ };
  } else {
    // Classic hinged wedge mirrors at α = 0 (M₁) and α = θ (M₂)
    const solution = solveImages(thetaDeg, objPosRatio, objDist, objYaw);
    ({ thetaRad, rObj, mirrorAngles, objXZ, objForward, objRotationY, images } = solution);

    state.mirror1Pivot.position.set(0, 0, 0);
    state.mirror1Pivot.rotation.y = 0;
    state.mirror2Pivot.position.set(0, 0, 0);
    state.mirror2Pivot.rotation.y = -thetaRad;

    state.hinge.visible = true;
    state.angleArcGroup.visible = true;
    state.parallelGuidesGroup.visible = false;

    // Update wedge angle arc
    rebuildAngleArc(state.angleArcGroup, thetaRad, rObj);

    // Smoothly resize dashed Image Circle when objDist changes
    if (state.lastCircleRadius === null || Math.abs(state.lastCircleRadius - rObj) > 1e-4) {
      rebuildImageCircle(state.imageCircle, rObj);
      state.lastCircleRadius = rObj;
    }
    state.imageCircle.visible = showImageCircle;

    // Position Observer Eye E cleanly outside/behind the real human figure
    const rEye = Math.max(MIN_EYE_DIST, rObj + 1.2);
    const phiEye = observerRatio * thetaRad;
    eyeXZ = polarToXZ(rEye, phiEye);
  }

  // Position & orient Real Human Figure O
  state.objectGroup.position.set(objXZ.x, 0, objXZ.z);
  if (state.objectGroup.userData.figure) {
    state.objectGroup.userData.figure.rotation.y = objRotationY;
  }

  // Selected image clamping
  const selIndex = clamp(Math.round(Number(params.selectedImage ?? 1)), 1, Math.max(1, images.length));
  const selectedImg = images[selIndex - 1] || images[0] || null;

  // Rebuild virtual human image figures
  clearGroup(state.imagesGroup);
  state.selectedVisual = null;
  for (const img of images) {
    const isSel = Boolean(selectedImg && img.index === selectedImg.index && showRays);
    const marker = createImageMarker(img, isSel);
    state.imagesGroup.add(marker.group);
    if (isSel) state.selectedVisual = marker;
  }

  // Position & aim Observer Eye E
  state.eyeGroup.position.set(eyeXZ.x, 0, eyeXZ.z);
  const lookTargetX = showRays && selectedImg ? selectedImg.x : parallelMode ? objXZ.x : 0;
  const lookTargetZ = showRays && selectedImg ? selectedImg.z : parallelMode ? -4.4 : 0;
  state.eyeGroup.rotation.y = forwardToRotationY(lookTargetX - eyeXZ.x, lookTargetZ - eyeXZ.z);

  // Rebuild multi-bounce rays & virtual backward extensions at chest/eye height (Y_PLANE = 1.45)
  clearGroup(state.raysGroup);
  state.bounceDots = [];
  let trace = null;

  if (showRays && selectedImg) {
    trace = parallelMode
      ? traceParallelImageRay(eyeXZ, selectedImg)
      : traceImageRay(eyeXZ, selectedImg, mirrorAngles);
    if (trace) {
      const baseColor = selectedImg.isOdd ? COLORS.oddCyan : COLORS.evenAmber;
      const bounceCount = Math.max(1, trace.chain.length);

      // Solid glowing real photon path: O -> M -> ... -> Eye
      trace.realSegments.forEach((seg, idx) => {
        const p1 = new THREE.Vector3(seg.from.x, Y_PLANE, seg.from.z);
        const p2 = new THREE.Vector3(seg.to.x, Y_PLANE, seg.to.z);
        const intensity = clamp(1.0 - (bounceCount - 1 - idx) * 0.08, 0.58, 1.0);
        const rayColor = seg.clipped ? COLORS.clippedRay : baseColor;
        const radius = seg.clipped ? 0.024 : 0.036;
        const glowRadius = seg.clipped ? 0.06 : 0.095;

        if (seg.clipped) {
          const dashed = createDashedLine(p1, p2, COLORS.clippedRay, 0.16, 0.14, 0.72);
          state.raysGroup.add(dashed);
        } else {
          const ray = createLaserRay(rayColor, radius, glowRadius);
          ray.setEndpoints(p1, p2, intensity, rayColor);
          state.raysGroup.add(ray);
        }
      });

      // Dashed virtual backward extensions from mirror bounce point(s) back to I_k
      for (const ext of trace.virtualExtensions) {
        const p1 = new THREE.Vector3(ext.from.x, Y_PLANE, ext.from.z);
        const p2 = new THREE.Vector3(ext.to.x, Y_PLANE, ext.to.z);
        const extColor = ext.isPrimary ? COLORS.selectedGold : COLORS.virtualDash;
        const extOpacity = ext.isPrimary ? 0.92 : 0.42;
        const dash = createDashedLine(p1, p2, extColor, 0.18, 0.14, extOpacity);
        state.raysGroup.add(dash);
      }

      // Glowing white-cored bounce dots at every mirror reflection point
      const dotCoreGeom = new THREE.SphereGeometry(0.085, 16, 12);
      const dotHaloGeom = new THREE.SphereGeometry(0.19, 16, 12);
      for (const bp of trace.bouncePoints) {
        const dotColor = bp.clipped ? COLORS.clippedRay : baseColor;
        const coreMat = new THREE.MeshBasicMaterial({ color: COLORS.bounceCore, toneMapped: false });
        const haloMat = new THREE.MeshBasicMaterial({
          color: dotColor,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const core = new THREE.Mesh(dotCoreGeom, coreMat);
        core.position.set(bp.x, Y_PLANE, bp.z);
        const halo = new THREE.Mesh(dotHaloGeom, haloMat);
        halo.position.set(bp.x, Y_PLANE, bp.z);
        state.raysGroup.add(halo, core);
        state.bounceDots.push(halo);
      }
    }
  }

  // Update HUD
  if (parallelMode) {
    const handText = selectedImg?.isOdd
      ? 'laterally inverted · left hand raised'
      : 'unflipped · right hand raised';
    const note = showRays && selectedImg
      ? `Tracing ${selectedImg.label}: ${selectedImg.bounces}-bounce zig-zag reflection between M₁ & M₂ (${handText}). Tunnel extends to ∞!`
      : 'Parallel facing mirrors (θ = 0°) generate an infinite corridor of alternating inverted/unflipped images fading with distance.';

    state.ui.setHUD({
      formulaLatex: '\\theta = 0^\\circ \\implies N = \\lim_{\\theta \\to 0}\\left(\\frac{360^\\circ}{\\theta} - 1\\right) = \\infty',
      formulaText: 'θ = 0° ⇒ N = ∞',
      badge: {
        text: '∞ Images (Parallel Mirrors)',
        tone: 'warn',
      },
      metrics: [
        { label: 'Angle θ', value: '0° (Parallel)' },
        { label: 'Mirror Gap', value: `${(2 * PARALLEL_HALF_GAP).toFixed(1)} cm` },
        { label: 'Images N', value: '∞ (12 shown)', tone: 'warn' },
        { label: 'Selected', value: selectedImg ? selectedImg.label : '—', tone: selectedImg ? 'accent' : '' },
        {
          label: 'Chain',
          value: trace ? trace.chainLabel : selectedImg ? selectedImg.chainLabel : '—',
        },
        {
          label: 'Parity',
          value: selectedImg ? selectedImg.parity : '—',
          tone: selectedImg ? (selectedImg.isOdd ? 'accent' : 'warn') : '',
        },
      ],
      note,
    });
  } else {
    const ratio = 360 / thetaDeg;
    const ratioRounded = Math.round(ratio);
    const isNearInt = Math.abs(ratio - ratioRounded) < 0.02;
    const isSymmetric = Math.abs(objPosRatio - 0.5) < 0.02;

    let note = '';
    if (trace && trace.clipped) {
      note = 'Sightline misses a finite mirror segment (r > 5.4). Move Observer or Object to see this image clearly.';
    } else if (isNearInt && ratioRounded % 2 === 1 && !isSymmetric) {
      note = `Odd 360°/θ = ${ratioRounded} with off-center object produces ${images.length} images instead of ${ratioRounded - 1}!`;
    } else if (selectedImg?.merged && showRays) {
      note = `${selectedImg.label} lies at the symmetric overlap of two mirror chains (${selectedImg.isOdd ? 'left' : 'right'} hand raised).`;
    } else if (showRays && selectedImg) {
      const handText = selectedImg.isOdd ? 'laterally inverted · left hand raised' : 'unflipped · right hand raised';
      note = `Tracing ${selectedImg.label}: ${selectedImg.bounces} bounce${selectedImg.bounces > 1 ? 's' : ''} (${handText}).`;
    }

    state.ui.setHUD({
      formulaLatex: 'N = \\frac{360^\\circ}{\\theta} - 1',
      formulaText: 'N = 360°/θ − 1',
      badge: {
        text: `N = ${images.length} Images`,
        tone: 'good',
      },
      metrics: [
        { label: 'Angle θ', value: `${Math.round(thetaDeg)}°` },
        { label: '360° / θ', value: isNearInt ? `${ratioRounded}.00` : ratio.toFixed(2) },
        { label: 'Images N', value: String(images.length), tone: 'good' },
        { label: 'Selected', value: selectedImg ? selectedImg.label : '—', tone: selectedImg ? 'accent' : '' },
        {
          label: 'Chain',
          value: trace ? trace.chainLabel : selectedImg ? selectedImg.chainLabel : '—',
        },
        {
          label: 'Parity',
          value: selectedImg ? selectedImg.parity : '—',
          tone: selectedImg ? (selectedImg.isOdd ? 'accent' : 'warn') : '',
        },
      ],
      note,
    });
  }

  // Update First-Person Observer Kaleidoscope Preview Window (220×170)
  if (typeof state.ui.setImagePreview === 'function') {
    const tunnelMirror = showRays && selectedImg && selectedImg.z > 0 ? 'M₂' : 'M₁';
    const previewTitle = parallelMode
      ? 'Observer Infinity Tunnel View'
      : 'Observer Kaleidoscope View';
    const previewBadge = parallelMode
      ? `∞ Corridor (${tunnelMirror})`
      : `${images.length} Virtual + O`;
    const previewTone = parallelMode ? 'infinity' : 'virtual';
    const previewCaption = parallelMode
      ? `First-person view into ${tunnelMirror}: alternating flipped (cyan) & unflipped (amber) figures recede to ∞.`
      : 'First-person eye POV into mirror wedge: compare waving coral flags & left/right hand inversion!';

    const previewData = {
      parallelMode,
      thetaDeg,
      thetaRad,
      rObj,
      objXZ,
      objForward,
      eyeXZ,
      images,
      selectedImg,
      showRays,
      mirrorAngles,
      observerRatio,
    };

    state.ui.setImagePreview({
      title: previewTitle,
      badge: previewBadge,
      badgeTone: previewTone,
      caption: previewCaption,
      draw: (ctx, w, h) => drawObserverPreview(ctx, w, h, previewData),
    });
  }

  // Update Lab Graph & Image Table
  state.ui.setGraph(buildGraphSpec(thetaDeg, images, parallelMode));
}

// ─── Module Export (src/main.js contract) ────────────────────────────
export default {
  id: 'angledMirrors',
  hideOpticalBench: true,
  title: 'Two Angled Plane Mirrors',
  shortTitle: 'Angled Mirrors',
  formulaPreview: 'N = 360°/θ − 1',
  description:
    'Explore multiple reflections and lateral inversion between two hinged plane mirrors using an asymmetric 3D human figure, the exact method of images, and back-traced multi-bounce ray diagrams.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [0.8, 8.8, 11.8],
    target3D: [0.0, 1.3, 0.0],
    view2D: 'top',
    orthoHeight: 12.2,
    target2D: [0.0, 1.3, 0.0],
  },

  defaultParams: {
    parallelMode: false,
    mirrorAngle: 60,
    objPosRatio: 0.5,
    objDist: DEFAULT_OBJ_DIST,
    objYaw: 0,
    observerRatio: 0.55,
    showImageCircle: true,
    showRays: true,
    selectedImage: 2,
  },

  controls: [
    {
      key: 'parallelMode',
      type: 'toggle',
      label: 'Parallel Mirrors (θ = 0° Infinity Mirror)',
      hint: 'Place M₁ and M₂ parallel facing each other to form infinite tunnel of images!',
    },
    {
      key: 'mirrorAngle',
      type: 'range',
      label: 'Angle Between Mirrors θ',
      min: 20,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Try 90° (3), 72° (4), 60° (5), 45° (7), 30° (11)',
      enabledWhen: (p) => !p.parallelMode,
    },
    {
      key: 'objPosRatio',
      type: 'range',
      label: 'Object Position Ratio',
      min: 0.15,
      max: 0.85,
      step: 0.05,
      decimals: 2,
      hint: '0.50 = bisector (symmetric) · Move off-center to test odd 360°/θ!',
    },
    {
      key: 'objDist',
      type: 'range',
      label: 'Object Distance r',
      min: 1.2,
      max: 4.5,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
      hint: 'Move human figure toward or away from the mirror hinge',
    },
    {
      key: 'objYaw',
      type: 'range',
      label: 'Object Rotation (Yaw)',
      min: 0,
      max: 360,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Rotate human around vertical Y-axis (0° faces mirror hinge)',
    },
    {
      key: 'observerRatio',
      type: 'range',
      label: 'Observer Position Ratio',
      min: 0.15,
      max: 0.85,
      step: 0.05,
      decimals: 2,
    },
    {
      key: 'showImageCircle',
      type: 'toggle',
      label: 'Show Image Circle (r = const)',
      enabledWhen: (p) => !p.parallelMode,
    },
    {
      key: 'showRays',
      type: 'toggle',
      label: 'Show Ray Diagram',
      hint: 'Trace exact multi-bounce light path from Object → Mirrors → Eye',
    },
    {
      key: 'selectedImage',
      type: 'range',
      label: 'Trace Rays to Image #',
      min: 1,
      max: 17,
      step: 1,
      decimals: 0,
      enabledWhen: (p) => Boolean(p.showRays),
    },
  ],

  init(sceneGroup, ui) {
    const root = new THREE.Group();
    root.name = 'angledMirrorsRoot';

    // Studio floor protractor disk seated at y = 0.0
    const protractor = createProtractorMesh();
    root.add(protractor);

    // Mirror 1 along +X (α = 0), reflective face pointing toward +Z
    const mirror1Pivot = createMirrorPanel('M₁', 1);
    root.add(mirror1Pivot);

    // Mirror 2 hinged at origin (α = θ), reflective face pointing inward (-Z local)
    const mirror2Pivot = createMirrorPanel('M₂', -1);
    root.add(mirror2Pivot);

    // Central metallic hinge pillar
    const hinge = createHingePillar();
    root.add(hinge);

    // Wedge angle arc indicator
    const angleArcGroup = new THREE.Group();
    root.add(angleArcGroup);

    // Parallel infinity-corridor floor & perspective guides
    const parallelGuidesGroup = new THREE.Group();
    parallelGuidesGroup.visible = false;
    root.add(parallelGuidesGroup);

    // Dynamically resized dashed image circle (r = objDist)
    const imageCircle = new THREE.Group();
    root.add(imageCircle);

    // Real Human Object O
    const objectGroup = createObjectMarker();
    root.add(objectGroup);

    // Stylized Observer Eye E
    const eyeGroup = createObserverEye();
    root.add(eyeGroup);

    // Dynamic containers for virtual human images and ray diagram
    const imagesGroup = new THREE.Group();
    root.add(imagesGroup);

    const raysGroup = new THREE.Group();
    root.add(raysGroup);

    sceneGroup.add(root);

    state = {
      ui,
      root,
      mirror1Pivot,
      mirror2Pivot,
      hinge,
      angleArcGroup,
      parallelGuidesGroup,
      imageCircle,
      lastCircleRadius: null,
      objectGroup,
      realHumanMesh: objectGroup.userData.realHumanMesh,
      eyeGroup,
      imagesGroup,
      raysGroup,
      selectedVisual: null,
      bounceDots: [],
      lastParams: null,
    };
  },

  update(params) {
    updateScene(params);
  },

  tick(elapsed) {
    if (!state) return;

    // Gentle pulse on Real Human O floor halo & raised flag beacon
    const objHalo = state.objectGroup?.userData?.halo;
    if (objHalo) {
      const s = 1 + 0.08 * Math.sin(elapsed * 2.6);
      objHalo.scale.setScalar(s);
    }
    const flagHalo = state.objectGroup?.userData?.flagHalo;
    if (flagHalo) {
      const s = 1 + 0.14 * Math.sin(elapsed * 3.4);
      flagHalo.scale.setScalar(s);
    }

    // Pulsing golden selection ring & floor halo beneath currently selected virtual human
    if (state.selectedVisual) {
      const { selectHalo, selectRing } = state.selectedVisual;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);
      if (selectHalo) {
        selectHalo.scale.setScalar(0.94 + 0.16 * pulse);
        selectHalo.material.opacity = 0.2 + 0.22 * pulse;
      }
      if (selectRing) {
        selectRing.scale.setScalar(0.96 + 0.08 * pulse);
      }
    }

    // Subtle shimmer on mirror bounce dots
    if (state.bounceDots.length > 0) {
      const p = 1 + 0.18 * Math.sin(elapsed * 5.0);
      for (const dot of state.bounceDots) {
        dot.scale.setScalar(p);
      }
    }
  },

  getDragHandles() {
    if (!state || !state.realHumanMesh) return [];
    return [
      {
        id: 'humanObj',
        object: state.realHumanMesh,
        mesh: state.realHumanMesh,
        plane: 'xz',
        cursor: 'grab',
        label: 'Drag Human Figure O',
      },
    ];
  },

  onDrag(id, worldPos) {
    if (!state || id !== 'humanObj' || !worldPos) return null;
    const wx = Number(worldPos.x);
    const wz = Number(worldPos.z);
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;

    let nextObjDist;
    let nextObjPosRatio;

    if (state.lastParams?.parallelMode) {
      nextObjDist = parallelXToObjDist(wx);
      const rawRatio = 0.5 + wz / (2 * PARALLEL_HALF_GAP);
      nextObjPosRatio = clamp(Math.round(rawRatio * 100) / 100, 0.15, 0.85);
    } else {
      const thetaDeg = clamp(Number(state.lastParams?.mirrorAngle ?? 60), 20, 180);
      const thetaRad = degToRad(thetaDeg);
      const r = Math.hypot(wx, wz);
      nextObjDist = clamp(Math.round(r * 10) / 10, 1.2, 4.5);

      // Unwrap angle smoothly around the wedge bisector to avoid 0°/360° jump glitches
      const mid = thetaRad / 2;
      let delta = Math.atan2(wz, wx) - mid;
      while (delta > Math.PI) delta -= TWO_PI;
      while (delta < -Math.PI) delta += TWO_PI;
      const rawRatio = (mid + delta) / thetaRad;
      nextObjPosRatio = clamp(Math.round(rawRatio * 100) / 100, 0.15, 0.85);
    }

    const nextParams = { objDist: nextObjDist, objPosRatio: nextObjPosRatio };
    if (state.ui && typeof state.ui.setParams === 'function') {
      state.ui.setParams(nextParams);
    }
    return nextParams;
  },

  dispose(sceneGroup) {
    if (!state) return;
    sceneGroup.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
