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
const Y_PLANE = 2.0;                 // Horizontal optical plane height
const MIRROR_LEN = 5.4;              // Radial mirror length from hinge (0, 0)
const MIRROR_HEIGHT = 2.1;           // Vertical mirror panel height
const MIRROR_THICK = 0.055;          // Glass panel thickness
const MIRROR_BACK_THICK = 0.04;      // Metallic non-reflective backing thickness
const MIRROR_HIT_MAX = 5.6;          // Ray-segment tolerance matching spec
const PROTRACTOR_RADIUS = 5.85;      // Studio floor protractor radius
const FLOOR_Y = Y_PLANE - MIRROR_HEIGHT / 2 - 0.04; // Just beneath mirror bases

const R_OBJ = 3.1;                   // Object distance from hinge
const R_EYE = 4.6;                   // Observer eye distance from hinge
const MAX_BOUNCES = 24;              // Safety guard for image chains
const DEDUP_ANGLE_DEG = 1.5;         // Merge angle tolerance between chains

const TWO_PI = Math.PI * 2;
const SUBSCRIPTS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

const COLORS = Object.freeze({
  mirrorGlass: 0x38bdf8,
  mirrorBorder: 0x7dd3fc,
  mirrorBack: 0x1e293b,
  hingeMetal: 0x94a3b8,
  objectCoral: 0xf43f5e,
  objectGlow: 0xfb7185,
  oddCyan: 0x38bdf8,       // Laterally inverted (odd bounces)
  evenAmber: 0xfbbf24,     // Unflipped (even bounces)
  selectedGold: 0xfde047,  // Pulsing selection halo
  virtualDash: 0x94a3b8,
  circleDash: 0x475569,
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
  // Check if behind (or on the non-reflective edge of) both mirrors
  return a >= Math.PI - eps && a <= thetaRad + Math.PI + eps;
}

/**
 * Compute all unique virtual images formed by two hinged plane mirrors
 * at alpha_0 = 0 (M1) and alpha_1 = theta (M2).
 */
function solveImages(thetaDeg, objPosRatio) {
  const thetaRad = degToRad(clamp(thetaDeg, 20, 180));
  const mirrorAngles = [0, thetaRad];
  const phiObj = objPosRatio * thetaRad;
  const objXZ = polarToXZ(R_OBJ, phiObj);

  const rawImages = [];

  function runChain(firstMirror) {
    let currPhi = phiObj;
    const chain = [];
    const points = [{ x: objXZ.x, z: objXZ.z, phi: phiObj }];

    for (let bounce = 1; bounce <= MAX_BOUNCES; bounce += 1) {
      const mIdx = (firstMirror + bounce - 1) % 2;
      const alpha = mirrorAngles[mIdx];
      // Exact reflection across line through origin at angle alpha: phi' = 2*alpha - phi
      currPhi = 2 * alpha - currPhi;
      chain.push(mIdx);

      const pos = polarToXZ(R_OBJ, currPhi);
      points.push({ x: pos.x, z: pos.z, phi: currPhi });

      rawImages.push({
        phi: currPhi,
        phiNorm: normAngle(currPhi),
        x: pos.x,
        z: pos.z,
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
    img.parity = isOdd ? 'Inverted' : 'Unflipped';
    img.chainLabel = formatChain(img.chain);
  });

  return {
    thetaRad,
    mirrorAngles,
    phiObj,
    objXZ,
    images: uniqueImages,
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

    // Clamp visual bounce point slightly only if rHit is wildly out of bounds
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

  // Concentric radius grid rings matching physical radii (R_OBJ=3.1, R_EYE=4.6, MIRROR_LEN=5.4)
  const ringRadii = [
    { r: 1.5, alpha: 0.14, dash: [6, 8] },
    { r: R_OBJ, alpha: 0.24, dash: [] },
    { r: R_EYE, alpha: 0.16, dash: [4, 8] },
    { r: MIRROR_LEN, alpha: 0.34, dash: [] },
  ];
  for (const ring of ringRadii) {
    const pxR = (ring.r / PROTRACTOR_RADIUS) * maxR;
    ctx.save();
    ctx.strokeStyle = `rgba(125, 211, 252, ${ring.alpha})`;
    ctx.lineWidth = ring.r === R_OBJ ? 2 : 1.5;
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
 * Build a hinged plane mirror extending from local x=0 to x=MIRROR_LEN.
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
  glass.position.set(MIRROR_LEN / 2, Y_PLANE, (frontSign * MIRROR_THICK) / 2);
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
  back.position.set(MIRROR_LEN / 2, Y_PLANE, (-frontSign * MIRROR_BACK_THICK) / 2);
  pivot.add(back);

  // Subtle hatched backing lines on rear face to denote opaque back side
  const hatchPts = [];
  for (let x = 0.25; x < MIRROR_LEN; x += 0.35) {
    const zBack = -frontSign * (MIRROR_BACK_THICK + 0.008);
    hatchPts.push(
      new THREE.Vector3(x, Y_PLANE - MIRROR_HEIGHT / 2 + 0.05, zBack),
      new THREE.Vector3(Math.min(MIRROR_LEN - 0.04, x + 0.22), Y_PLANE + MIRROR_HEIGHT / 2 - 0.05, zBack)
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
  frame.position.set(MIRROR_LEN / 2, Y_PLANE, (frontSign * MIRROR_THICK) / 2);
  pivot.add(frame);

  // Thin bright mirror edge strip along top & bottom for clear visibility in 2D top-down
  const topEdgeGeom = new THREE.BoxGeometry(MIRROR_LEN, 0.055, 0.075);
  const topEdgeMat = new THREE.MeshBasicMaterial({
    color: COLORS.mirrorBorder,
    toneMapped: false,
  });
  const topEdge = new THREE.Mesh(topEdgeGeom, topEdgeMat);
  topEdge.position.set(MIRROR_LEN / 2, Y_PLANE + MIRROR_HEIGHT / 2 + 0.01, (frontSign * 0.025));
  pivot.add(topEdge);

  const botEdge = new THREE.Mesh(topEdgeGeom, topEdgeMat);
  botEdge.position.set(MIRROR_LEN / 2, Y_PLANE - MIRROR_HEIGHT / 2 - 0.01, (frontSign * 0.025));
  pivot.add(botEdge);

  // Floating mirror label near far end
  const label = createTextSprite(labelText, {
    fontSize: 34,
    color: '#bae6fd',
    bg: 'rgba(8, 22, 42, 0.85)',
    borderColor: 'rgba(56, 189, 248, 0.6)',
    scale: 0.0115,
  });
  label.position.set(MIRROR_LEN + 0.42, Y_PLANE + 0.55, 0);
  pivot.add(label);

  return pivot;
}

// ─── Hinge Pillar at Origin (0, 0) ───────────────────────────────────
function createHingePillar() {
  const group = new THREE.Group();
  const bodyGeom = new THREE.CylinderGeometry(0.14, 0.17, MIRROR_HEIGHT + 0.18, 24);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: COLORS.hingeMetal,
    metalness: 0.85,
    roughness: 0.24,
  });
  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.position.y = Y_PLANE;
  group.add(body);

  // Glowing top collar ring
  const capGeom = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 24);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.85,
    metalness: 0.5,
    roughness: 0.2,
  });
  const topCap = new THREE.Mesh(capGeom, capMat);
  topCap.position.y = Y_PLANE + MIRROR_HEIGHT / 2 + 0.05;
  group.add(topCap);

  const botCap = new THREE.Mesh(capGeom, capMat);
  botCap.position.y = Y_PLANE - MIRROR_HEIGHT / 2 - 0.04;
  group.add(botCap);

  return group;
}

// ─── Real Object Marker ('O') ────────────────────────────────────────
function createObjectMarker() {
  const group = new THREE.Group();
  const postH = Y_PLANE - FLOOR_Y;

  // Vertical stand post
  const postGeom = new THREE.CylinderGeometry(0.036, 0.048, postH, 16);
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x9f1239,
    metalness: 0.55,
    roughness: 0.35,
  });
  const post = new THREE.Mesh(postGeom, postMat);
  post.position.y = FLOOR_Y + postH / 2;
  group.add(post);

  // Base ring on floor
  const baseGeom = new THREE.TorusGeometry(0.22, 0.028, 12, 28);
  const baseMat = new THREE.MeshBasicMaterial({
    color: COLORS.objectGlow,
    transparent: true,
    opacity: 0.72,
  });
  const baseRing = new THREE.Mesh(baseGeom, baseMat);
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = FLOOR_Y + 0.02;
  group.add(baseRing);

  // Glowing coral-red sphere at optical plane
  const sphereGeom = new THREE.SphereGeometry(0.22, 28, 22);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: COLORS.objectCoral,
    emissive: COLORS.objectCoral,
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.12,
  });
  const sphere = new THREE.Mesh(sphereGeom, sphereMat);
  sphere.position.y = Y_PLANE;
  group.add(sphere);

  // Subtle outer halo glow
  const haloGeom = new THREE.SphereGeometry(0.32, 20, 16);
  const haloMat = new THREE.MeshBasicMaterial({
    color: COLORS.objectGlow,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(haloGeom, haloMat);
  halo.position.y = Y_PLANE;
  group.add(halo);

  // Small directional fin to visually convey handedness / lateral inversion
  const finGeom = new THREE.ConeGeometry(0.09, 0.24, 12);
  const finMat = new THREE.MeshBasicMaterial({ color: 0xffe4e6, toneMapped: false });
  const fin = new THREE.Mesh(finGeom, finMat);
  fin.rotation.z = -Math.PI / 2;
  fin.position.set(0.24, Y_PLANE, 0.08);
  group.add(fin);

  const label = createTextSprite('O', {
    fontSize: 38,
    color: '#ffe4e6',
    bg: 'rgba(76, 5, 25, 0.86)',
    borderColor: 'rgba(251, 113, 133, 0.8)',
    scale: 0.0118,
  });
  label.position.set(0, Y_PLANE + 0.56, 0);
  group.add(label);

  group.userData.halo = halo;
  group.userData.fin = fin;
  return group;
}

// ─── Stylized Observer Eye ───────────────────────────────────────────
function createObserverEye() {
  const group = new THREE.Group();

  // Sclera dome pointing along local +X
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

  // Eyelid arc brackets above and below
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

  // Subtle vertical stand down to floor
  const standH = Y_PLANE - FLOOR_Y - 0.22;
  const standGeom = new THREE.CylinderGeometry(0.03, 0.045, standH, 12);
  const standMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.6,
    roughness: 0.4,
  });
  const stand = new THREE.Mesh(standGeom, standMat);
  stand.position.y = FLOOR_Y + standH / 2;
  group.add(stand);

  const label = createTextSprite('Eye E', {
    fontSize: 30,
    color: '#e2e8f0',
    bg: 'rgba(15, 23, 42, 0.85)',
    borderColor: 'rgba(148, 163, 184, 0.55)',
    scale: 0.0102,
  });
  label.position.set(0, Y_PLANE + 0.52, 0);
  group.add(label);

  // Keep label upright regardless of eye group rotation by referencing it
  group.userData.label = label;
  return group;
}

// ─── Dashed Image Circle (r = R_OBJ) ─────────────────────────────────
function createImageCircle() {
  const segs = 128;
  const pts = [];
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * TWO_PI;
    pts.push(new THREE.Vector3(R_OBJ * Math.cos(a), Y_PLANE - 0.02, R_OBJ * Math.sin(a)));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color: COLORS.circleDash,
    dashSize: 0.22,
    gapSize: 0.16,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.computeLineDistances();

  const label = createTextSprite('r = 3.1', {
    fontSize: 28,
    color: '#94a3b8',
    bg: 'rgba(8, 13, 24, 0.76)',
    borderColor: 'rgba(71, 85, 105, 0.45)',
    scale: 0.0095,
  });
  label.position.set(-R_OBJ - 0.48, Y_PLANE + 0.12, -0.35);

  const group = new THREE.Group();
  group.add(line, label);
  return group;
}

// ─── Virtual Image Marker Builder ────────────────────────────────────
function createImageMarker(img, isSelected) {
  const group = new THREE.Group();
  const baseColor = img.isOdd ? COLORS.oddCyan : COLORS.evenAmber;
  const postH = Y_PLANE - FLOOR_Y;

  // Faint translucent vertical post
  const postGeom = new THREE.CylinderGeometry(0.022, 0.028, postH, 10);
  const postMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: isSelected ? 0.42 : 0.18,
    depthWrite: false,
  });
  const post = new THREE.Mesh(postGeom, postMat);
  post.position.y = FLOOR_Y + postH / 2;
  group.add(post);

  // Translucent glowing virtual sphere
  const sphereGeom = new THREE.SphereGeometry(isSelected ? 0.21 : 0.175, 22, 16);
  const sphereMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: baseColor,
    emissiveIntensity: isSelected ? 0.95 : 0.55,
    transparent: true,
    opacity: isSelected ? 0.9 : 0.68,
    roughness: 0.25,
    metalness: 0.15,
  });
  const sphere = new THREE.Mesh(sphereGeom, sphereMat);
  sphere.position.y = Y_PLANE;
  group.add(sphere);

  // Subtle parity indicator ring on XZ plane (solid for unflipped even, dashed-like tick or cyan ring for odd)
  const parityRingGeom = new THREE.TorusGeometry(0.24, 0.018, 8, 28);
  const parityRingMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: isSelected ? 0.9 : 0.48,
  });
  const parityRing = new THREE.Mesh(parityRingGeom, parityRingMat);
  parityRing.rotation.x = Math.PI / 2;
  parityRing.position.y = Y_PLANE;
  group.add(parityRing);

  // Handedness arrow mirroring parity (flipped for odd bounces)
  const finGeom = new THREE.ConeGeometry(0.068, 0.18, 10);
  const finMat = new THREE.MeshBasicMaterial({
    color: isSelected ? 0xfef08a : 0xe2e8f0,
    transparent: true,
    opacity: isSelected ? 0.95 : 0.72,
  });
  const fin = new THREE.Mesh(finGeom, finMat);
  fin.rotation.z = img.isOdd ? Math.PI / 2 : -Math.PI / 2;
  fin.position.set(img.isOdd ? -0.2 : 0.2, Y_PLANE, 0.07);
  group.add(fin);

  // Pulsing gold halo when selected
  let selectHalo = null;
  let selectRing = null;
  if (isSelected) {
    const haloGeom = new THREE.SphereGeometry(0.38, 24, 18);
    const haloMat = new THREE.MeshBasicMaterial({
      color: COLORS.selectedGold,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    selectHalo = new THREE.Mesh(haloGeom, haloMat);
    selectHalo.position.y = Y_PLANE;
    group.add(selectHalo);

    const ringGeom = new THREE.TorusGeometry(0.42, 0.032, 12, 36);
    const ringMat = new THREE.MeshBasicMaterial({
      color: COLORS.selectedGold,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    });
    selectRing = new THREE.Mesh(ringGeom, ringMat);
    selectRing.rotation.x = Math.PI / 2;
    selectRing.position.y = Y_PLANE;
    group.add(selectRing);
  }

  // Label I₁..I_N
  const label = createTextSprite(img.label, {
    fontSize: isSelected ? 36 : 30,
    color: isSelected ? '#fef08a' : img.isOdd ? '#bae6fd' : '#fde68a',
    bg: isSelected
      ? 'rgba(66, 32, 6, 0.9)'
      : img.isOdd
        ? 'rgba(8, 28, 48, 0.82)'
        : 'rgba(54, 30, 8, 0.82)',
    borderColor: isSelected
      ? 'rgba(253, 224, 71, 0.9)'
      : img.isOdd
        ? 'rgba(56, 189, 248, 0.55)'
        : 'rgba(251, 191, 36, 0.55)',
    scale: isSelected ? 0.0114 : 0.0098,
  });
  label.position.set(0, Y_PLANE + (isSelected ? 0.62 : 0.48), 0);
  group.add(label);

  group.position.set(img.x, 0, img.z);
  return { group, selectHalo, selectRing };
}

// ─── Angle Arc Indicator inside Mirror Wedge ─────────────────────────
function rebuildAngleArc(group, thetaRad) {
  while (group.children.length > 0) {
    const ch = group.children[0];
    group.remove(ch);
    disposeObject3D(ch);
  }

  const arcR = 1.25;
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
  label.position.set((arcR + 0.52) * Math.cos(mid), FLOOR_Y + 0.25, (arcR + 0.52) * Math.sin(mid));
  group.add(label);
}

// ─── Lab Graph Spec Builder ──────────────────────────────────────────
function buildGraphSpec(thetaDeg, images) {
  const stepPoints = [];
  const contPoints = [];

  for (let deg = 20; deg <= 180; deg += 1) {
    stepPoints.push({ x: deg, y: Math.floor(360 / deg) - 1 });
    contPoints.push({ x: deg, y: 360 / deg - 1 });
  }

  const rows = images.map((img) => [
    { text: img.label, tone: img.isOdd ? 'cyan' : 'amber' },
    img.merged
      ? `${img.chainLabel} (merged)`
      : img.chainLabel,
    String(img.bounces),
    { text: img.parity, tone: img.isOdd ? 'cyan' : 'amber' },
  ]);

  return {
    title: 'Images N vs Mirror Angle θ',
    subtitle: 'Step-hyperbola N = ⌊360°/θ⌋ − 1 with continuous reference 360°/θ − 1',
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
    badgeText: `θ=${Math.round(thetaDeg)}° → N=${images.length}`,
    guides: [
      { x: 90, color: 'rgba(148, 163, 184, 0.35)', label: '90° (3)' },
      { x: 60, color: 'rgba(56, 189, 248, 0.38)', label: '60° (5)' },
      { x: 45, color: 'rgba(251, 191, 36, 0.35)', label: '45° (7)' },
    ],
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
    currentPoint: {
      x: thetaDeg,
      y: images.length,
      color: '#fde047',
    },
    table: {
      title: `Visible Virtual Images (${images.length})`,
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

  const thetaDeg = clamp(Number(params.mirrorAngle ?? 60), 20, 180);
  const objPosRatio = clamp(Number(params.objPosRatio ?? 0.5), 0.15, 0.85);
  const observerRatio = clamp(Number(params.observerRatio ?? 0.55), 0.15, 0.85);
  const showImageCircle = Boolean(params.showImageCircle);
  const showRays = Boolean(params.showRays);

  // Solve exact method-of-images positions
  const solution = solveImages(thetaDeg, objPosRatio);
  const { thetaRad, mirrorAngles, objXZ, images } = solution;

  // Mirror 2 rotates in XZ plane around Y axis: (cos θ, 0, sin θ) => rotation.y = -θ
  state.mirror2Pivot.rotation.y = -thetaRad;

  // Update wedge angle arc
  rebuildAngleArc(state.angleArcGroup, thetaRad);

  // Position Real Object O
  state.objectGroup.position.set(objXZ.x, 0, objXZ.z);

  // Image Circle visibility
  state.imageCircle.visible = showImageCircle;

  // Selected image clamping
  const selIndex = clamp(Math.round(Number(params.selectedImage ?? 1)), 1, Math.max(1, images.length));
  const selectedImg = images[selIndex - 1] || images[0] || null;

  // Rebuild virtual image markers
  clearGroup(state.imagesGroup);
  state.selectedVisual = null;
  for (const img of images) {
    const isSel = Boolean(selectedImg && img.index === selectedImg.index && showRays);
    const marker = createImageMarker(img, isSel);
    state.imagesGroup.add(marker.group);
    if (isSel) state.selectedVisual = marker;
  }

  // Position Observer Eye E and orient it toward selected image (or hinge)
  const phiEye = observerRatio * thetaRad;
  const eyeXZ = polarToXZ(R_EYE, phiEye);
  state.eyeGroup.position.set(eyeXZ.x, 0, eyeXZ.z);
  const lookTargetX = showRays && selectedImg ? selectedImg.x : 0;
  const lookTargetZ = showRays && selectedImg ? selectedImg.z : 0;
  const lookYaw = Math.atan2(lookTargetZ - eyeXZ.z, lookTargetX - eyeXZ.x);
  state.eyeGroup.rotation.y = -lookYaw;

  // Rebuild multi-bounce rays & virtual backward extensions
  clearGroup(state.raysGroup);
  state.bounceDots = [];
  let trace = null;

  if (showRays && selectedImg) {
    trace = traceImageRay(eyeXZ, selectedImg, mirrorAngles);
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
    note = `${selectedImg.label} lies at the symmetric overlap of two mirror chains (360°/θ even).`;
  } else if (showRays && selectedImg) {
    note = `Tracing ${selectedImg.label}: ${selectedImg.bounces} bounce${selectedImg.bounces > 1 ? 's' : ''} (${selectedImg.parity.toLowerCase()}).`;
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

  // Update Lab Graph & Image Table
  state.ui.setGraph(buildGraphSpec(thetaDeg, images));
}

// ─── Module Export (src/main.js contract) ────────────────────────────
export default {
  id: 'angledMirrors',
  hideOpticalBench: true,
  title: 'Two Angled Plane Mirrors',
  shortTitle: 'Angled Mirrors',
  formulaPreview: 'N = 360°/θ − 1',
  description:
    'Explore multiple reflections between two hinged plane mirrors using the exact method of images and back-traced multi-bounce ray diagrams.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [0.6, 11.4, 9.8],
    target3D: [0.0, 2.0, 0.0],
    view2D: 'top',
    orthoHeight: 11.6,
    target2D: [0.0, 2.0, 0.0],
  },

  defaultParams: {
    mirrorAngle: 60,
    objPosRatio: 0.5,
    observerRatio: 0.55,
    showImageCircle: true,
    showRays: true,
    selectedImage: 2,
  },

  controls: [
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

    // Studio floor protractor disk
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

    // Dashed image circle (r = 3.1)
    const imageCircle = createImageCircle();
    root.add(imageCircle);

    // Real Object O
    const objectGroup = createObjectMarker();
    root.add(objectGroup);

    // Stylized Observer Eye E
    const eyeGroup = createObserverEye();
    root.add(eyeGroup);

    // Dynamic containers for virtual images and ray diagram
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
      angleArcGroup,
      imageCircle,
      objectGroup,
      eyeGroup,
      imagesGroup,
      raysGroup,
      selectedVisual: null,
      bounceDots: [],
    };
  },

  update(params) {
    updateScene(params);
  },

  tick(elapsed) {
    if (!state) return;

    // Gentle pulse on real Object O halo
    const objHalo = state.objectGroup?.userData?.halo;
    if (objHalo) {
      const s = 1 + 0.08 * Math.sin(elapsed * 2.6);
      objHalo.scale.setScalar(s);
    }

    // Pulsing gold halo and ring on currently selected virtual image
    if (state.selectedVisual) {
      const { selectHalo, selectRing } = state.selectedVisual;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4.2);
      if (selectHalo) {
        selectHalo.scale.setScalar(0.95 + 0.22 * pulse);
        selectHalo.material.opacity = 0.16 + 0.18 * pulse;
      }
      if (selectRing) {
        selectRing.scale.setScalar(0.96 + 0.12 * pulse);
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

  dispose(sceneGroup) {
    if (!state) return;
    sceneGroup.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
