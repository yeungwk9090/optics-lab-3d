import * as THREE from 'three';
import {
  snellRefract,
  wavelengthToRGB,
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Optical & Structural Constants ──────────────────────────────────
const PRISM_DEPTH = 1.65;
const SQRT2 = Math.SQRT2;
const N_AIR = 1.0;
const EPS = 1e-4;
const MAX_RAY_DEPTH = 12;

const COLORS = Object.freeze({
  redRay: 0xff3b5c,
  blueRay: 0x38a3ff,
  redCss: '#ff526f',
  blueCss: '#4db3ff',
  cyanEdge: 0x38bdf8,
  cyanGlow: 0x7dd3fc,
  tirFailEdge: 0xfb7185,
  leakAmber: 0xfbbf24,
  normalColor: 0x94a3b8,
  normalWarn: 0xfb7185,
  mirrorSilver: 0xe2e8f0,
  mirrorBack: 0x1e293b,
  retroRim: 0xe11d48,
  emerald: 0x34d399,
});

const MODE_LABELS = Object.freeze({
  periscope90: '90° Periscope',
  porro180: '180° Porro',
  retroreflector: 'Retroreflector',
  mirrorCompare: 'Ghost vs TIR',
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <polygon points="4,3 14,13 4,13" fill="currentColor" fill-opacity="0.14" />
  <line x1="1.5" y1="8.2" x2="9" y2="8.2" stroke="#38bdf8" stroke-width="1.6" />
  <line x1="9" y1="8.2" x2="9" y2="16.2" stroke="#38bdf8" stroke-width="1.6" />
  <polyline points="4,10.6 6.4,10.6 6.4,13" stroke-width="1.0" stroke-opacity="0.7" />
</svg>`;

// Reusable vectors to avoid per-frame allocations
const _upVec = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpMid = new THREE.Vector3();

let state = null;

// ─── Math & Geometry Helpers ─────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function cross2(ax, ay, bx, by) {
  return ax * by - ay * bx;
}

/**
 * Compute exact unpolarized Fresnel reflectance at a glass -> air interface
 * for a given refractive index n_g and internal incidence angle (deg).
 */
function computeGlassToAirReflectance(nGlass, angleDeg = 45) {
  const rad = degToRad(angleDeg);
  const inc = new THREE.Vector3(Math.sin(rad), -Math.cos(rad), 0);
  const norm = new THREE.Vector3(0, 1, 0);
  const res = snellRefract(inc, norm, nGlass, N_AIR);
  return {
    R: res.fresnelR,
    T: res.fresnelT,
    tir: res.tir,
    criticalAngleDeg: res.criticalAngle !== null ? radToDeg(res.criticalAngle) : 90,
  };
}

/**
 * Build a convex 2D polygon optical body (CCW vertices) with analytical outward normals.
 * Each faceSpec entry corresponds to edge vertices[i] -> vertices[(i + 1) % n].
 */
function makeOpticalPolygon({ id, vertices, n, faceSpecs = [], emitFrontGhost = false, emitInternalGhost = false }) {
  const faces = [];
  const count = vertices.length;
  for (let i = 0; i < count; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % count];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const len = Math.hypot(ex, ey) || 1;
    // Outward normal for CCW polygon edge (ex, ey) is (+ey, -ex) / len
    const normal = new THREE.Vector3(ey / len, -ex / len, 0);
    const spec = faceSpecs[i] || {};
    faces.push({
      index: i,
      a,
      b,
      normal,
      label: spec.label || `face${i}`,
      isTirFace: Boolean(spec.isTirFace),
      silvered: Boolean(spec.silvered),
      reflectivity: spec.reflectivity ?? 0.94,
    });
  }
  return { id, vertices, faces, n, emitFrontGhost, emitInternalGhost };
}

/**
 * Build a standalone front-surface mirror segment in XY plane.
 * Normal points to the reflective side.
 */
function makeMirrorSegment({ id, a, b, normal, reflectivity = 0.99, label = 'mirror' }) {
  return {
    id,
    a,
    b,
    normal: normal.clone().normalize(),
    reflectivity,
    label,
  };
}

/**
 * Exact 2D ray-segment intersection in XY plane:
 * Ray: O + t * D (t > EPS), Segment: A + u * (B - A) (u in [-1e-5, 1 + 1e-5]).
 */
function intersectRaySegment2D(ox, oy, dx, dy, ax, ay, bx, by) {
  const ex = bx - ax;
  const ey = by - ay;
  const denom = cross2(dx, dy, ex, ey);
  if (Math.abs(denom) < 1e-9) return null;
  const aox = ax - ox;
  const aoy = ay - oy;
  const t = cross2(aox, aoy, ex, ey) / denom;
  if (t <= EPS) return null;
  const u = cross2(aox, aoy, dx, dy) / denom;
  if (u < -1e-4 || u > 1 + 1e-4) return null;
  return {
    t,
    u: clamp(u, 0, 1),
    x: ox + dx * t,
    y: oy + dy * t,
  };
}

/**
 * Intersect ray with a horizontal detector screen segment y = screenY, x in [xMin, xMax].
 */
function intersectHorizontalScreen(origin, dir, screen) {
  if (!screen || Math.abs(dir.y) < 1e-6) return null;
  const t = (screen.y - origin.y) / dir.y;
  if (t <= EPS) return null;
  const x = origin.x + dir.x * t;
  if (x < screen.xMin - 0.05 || x > screen.xMax + 0.05) return null;
  return { t, point: new THREE.Vector3(x, screen.y, 0), x };
}

/**
 * Exact recursive ray tracer using real `snellRefract` at EVERY prism & glass face.
 *
 * Returns:
 * - segments: Array<{ p1, p2, dir, opacity, colorHex, kind, intensity, showArrow, radiusScale }>
 * - events:   Array<{ point, normal, incDir, outDir, tir, isTirFace, theta1Deg, theta2Deg, fresnelR, faceLabel, bodyId, kind }>
 * - screenHits: Array<{ x, y, intensity, kind, screenId, colorHex }>
 * - finalMainDir: THREE.Vector3 | null
 * - tirFailed: boolean
 */
function traceOpticalRay({
  origin,
  dir,
  colorHex,
  polygons = [],
  mirrors = [],
  screens = [],
  maxExitLen = 4.6,
  bounds = { minX: -6.4, maxX: 6.4, minY: -3.9, maxY: 3.9 },
}) {
  const segments = [];
  const events = [];
  const screenHits = [];
  let finalMainDir = null;
  let tirFailed = false;
  let primaryTirEvent = null;

  function clipFreeEnd(o, d, defaultLen) {
    let t = defaultLen;
    if (d.x > 1e-6) t = Math.min(t, (bounds.maxX - o.x) / d.x);
    else if (d.x < -1e-6) t = Math.min(t, (bounds.minX - o.x) / d.x);
    if (d.y > 1e-6) t = Math.min(t, (bounds.maxY - o.y) / d.y);
    else if (d.y < -1e-6) t = Math.min(t, (bounds.minY - o.y) / d.y);
    t = clamp(t, 0.35, defaultLen);
    return new THREE.Vector3(o.x + d.x * t, o.y + d.y * t, 0);
  }

  function traceBranch(o, d, currentPoly, intensity, depth, branchKind, internalGhostCount = 0) {
    if (depth > MAX_RAY_DEPTH || intensity < 0.002) return;
    const dirN = d.clone().normalize();

    let bestHit = null;

    if (currentPoly) {
      // Inside a glass polygon: only intersect outward-facing edges of currentPoly
      for (const face of currentPoly.faces) {
        if (dirN.dot(face.normal) <= 1e-6) continue;
        const hit = intersectRaySegment2D(o.x, o.y, dirN.x, dirN.y, face.a.x, face.a.y, face.b.x, face.b.y);
        if (hit && (!bestHit || hit.t < bestHit.t)) {
          bestHit = { ...hit, type: 'polyFace', poly: currentPoly, face };
        }
      }
    } else {
      // In air: check entering edges of all polygons
      for (const poly of polygons) {
        for (const face of poly.faces) {
          if (dirN.dot(face.normal) >= -1e-6) continue;
          const hit = intersectRaySegment2D(o.x, o.y, dirN.x, dirN.y, face.a.x, face.a.y, face.b.x, face.b.y);
          if (hit && (!bestHit || hit.t < bestHit.t)) {
            bestHit = { ...hit, type: 'polyFace', poly, face };
          }
        }
      }
      // Check standalone front-surface mirrors
      for (const mirror of mirrors) {
        if (dirN.dot(mirror.normal) >= -1e-6) continue;
        const hit = intersectRaySegment2D(o.x, o.y, dirN.x, dirN.y, mirror.a.x, mirror.a.y, mirror.b.x, mirror.b.y);
        if (hit && (!bestHit || hit.t < bestHit.t)) {
          bestHit = { ...hit, type: 'mirror', mirror };
        }
      }
      // Check detector screens (only in air)
      for (const screen of screens) {
        const sHit = intersectHorizontalScreen(o, dirN, screen);
        if (sHit && (!bestHit || sHit.t < bestHit.t)) {
          bestHit = { ...sHit, type: 'screen', screen };
        }
      }
    }

    if (!bestHit) {
      // Free ray propagating out into air
      const endPt = clipFreeEnd(o, dirN, maxExitLen);
      segments.push({
        p1: o.clone(),
        p2: endPt,
        dir: dirN,
        intensity,
        colorHex,
        kind: branchKind,
        showArrow: endPt.distanceTo(o) > 0.7,
      });
      if (branchKind === 'main' || branchKind === 'leak') {
        if (!finalMainDir) finalMainDir = dirN.clone();
      }
      return;
    }

    const hitPt = new THREE.Vector3(bestHit.x, bestHit.y, 0);

    // Hit detector screen
    if (bestHit.type === 'screen') {
      segments.push({
        p1: o.clone(),
        p2: hitPt,
        dir: dirN,
        intensity,
        colorHex,
        kind: branchKind,
        showArrow: hitPt.distanceTo(o) > 0.8,
      });
      screenHits.push({
        x: bestHit.x,
        y: bestHit.screen.y,
        intensity,
        kind: branchKind,
        screenId: bestHit.screen.id,
        colorHex,
      });
      if ((branchKind === 'main' || branchKind === 'weakReflect') && !finalMainDir) {
        finalMainDir = dirN.clone();
      }
      return;
    }

    // Record segment leading up to optical surface hit
    segments.push({
      p1: o.clone(),
      p2: hitPt,
      dir: dirN,
      intensity,
      colorHex,
      kind: branchKind,
      showArrow: hitPt.distanceTo(o) > 0.75 && (branchKind === 'main' || branchKind === 'ghost' || branchKind === 'leak'),
    });

    // Hit standalone front-surface mirror (e.g. Retroreflector orthogonal corner mirrors)
    if (bestHit.type === 'mirror') {
      const m = bestHit.mirror;
      const res = snellRefract(dirN, m.normal, N_AIR, N_AIR);
      const ev = {
        point: hitPt,
        normal: m.normal.clone(),
        incDir: dirN,
        outDir: res.reflected.clone(),
        tir: false,
        isMirror: true,
        isTirFace: false,
        theta1Deg: radToDeg(res.theta1),
        theta2Deg: radToDeg(res.theta1),
        fresnelR: m.reflectivity,
        faceLabel: m.label,
        bodyId: m.id,
        kind: branchKind,
      };
      events.push(ev);
      traceBranch(hitPt, res.reflected, null, intensity * m.reflectivity, depth + 1, branchKind, internalGhostCount);
      return;
    }

    // Hit a glass polygon face
    const { poly, face } = bestHit;
    const entering = currentPoly === null;

    if (face.silvered) {
      // Metallic silvered back face of a thick mirror
      const res = snellRefract(dirN, face.normal, poly.n, poly.n);
      events.push({
        point: hitPt,
        normal: face.normal.clone().negate(),
        incDir: dirN,
        outDir: res.reflected.clone(),
        tir: false,
        isSilvered: true,
        isTirFace: false,
        theta1Deg: radToDeg(res.theta1),
        theta2Deg: radToDeg(res.theta1),
        fresnelR: face.reflectivity,
        faceLabel: face.label,
        bodyId: poly.id,
        kind: branchKind,
      });
      traceBranch(hitPt, res.reflected, poly, intensity * face.reflectivity, depth + 1, branchKind, internalGhostCount);
      return;
    }

    const n1 = entering ? N_AIR : poly.n;
    const n2 = entering ? poly.n : N_AIR;
    const res = snellRefract(dirN, face.normal, n1, n2);
    const theta1Deg = radToDeg(res.theta1);
    const theta2Deg = res.theta2 !== null ? radToDeg(res.theta2) : null;

    if (entering) {
      // Air -> Glass entry
      events.push({
        point: hitPt,
        normal: face.normal.clone(),
        incDir: dirN,
        outDir: res.refracted ? res.refracted.clone() : res.reflected.clone(),
        tir: res.tir,
        isEntry: true,
        isTirFace: false,
        theta1Deg,
        theta2Deg,
        fresnelR: res.fresnelR,
        faceLabel: face.label,
        bodyId: poly.id,
        kind: branchKind,
      });

      // Front-surface ghost reflection for Thick Plane Mirror comparison!
      if (poly.emitFrontGhost && branchKind === 'main') {
        traceBranch(hitPt, res.reflected, null, intensity * res.fresnelR, depth + 1, 'ghost', internalGhostCount);
      }

      if (res.refracted) {
        traceBranch(hitPt, res.refracted, poly, intensity * res.fresnelT, depth + 1, branchKind, internalGhostCount);
      }
      return;
    }

    // Exiting Glass -> Air
    const ev = {
      point: hitPt,
      normal: face.normal.clone(),
      incDir: dirN,
      outDir: res.tir ? res.reflected.clone() : res.refracted.clone(),
      tir: res.tir,
      isExit: true,
      isTirFace: face.isTirFace,
      theta1Deg,
      theta2Deg,
      fresnelR: res.fresnelR,
      fresnelT: res.fresnelT,
      faceLabel: face.label,
      bodyId: poly.id,
      kind: branchKind,
    };
    events.push(ev);

    if (face.isTirFace && branchKind === 'main' && !primaryTirEvent) {
      primaryTirEvent = ev;
    }

    if (res.tir) {
      // 100% Total Internal Reflection! Stays inside glass polygon.
      traceBranch(hitPt, res.reflected, poly, intensity, depth + 1, branchKind, internalGhostCount);
    } else if (face.isTirFace && branchKind === 'main') {
      // TIR PHYSICALLY FAILED at the 45° reflecting face!
      tirFailed = true;
      // 1) Dominant leaked beam refracts straight OUT of the hypotenuse into air!
      traceBranch(hitPt, res.refracted, null, intensity * res.fresnelT, depth + 1, 'leak', internalGhostCount);
      // 2) Weak Fresnel partial internal reflection continues inside the prism!
      traceBranch(hitPt, res.reflected, poly, intensity * res.fresnelR, depth + 1, 'weakReflect', internalGhostCount);
    } else {
      // Normal refraction out of an exit face into air
      traceBranch(hitPt, res.refracted, null, intensity * res.fresnelT, depth + 1, branchKind, internalGhostCount);

      // Optional 2nd internal ghost reflection for Thick Plane Mirror
      if (poly.emitInternalGhost && branchKind === 'main' && internalGhostCount < 1) {
        traceBranch(hitPt, res.reflected, poly, intensity * res.fresnelR, depth + 1, 'ghost2', internalGhostCount + 1);
      }
    }
  }

  traceBranch(origin, dir, null, 1.0, 0, 'main', 0);

  return {
    segments,
    events,
    screenHits,
    finalMainDir,
    tirFailed,
    primaryTirEvent,
  };
}

// ─── 3D Visual Builders ──────────────────────────────────────────────

/**
 * Create a crystal-clear 3D right-angle glass prism extruded along Z with glowing cyan edges
 * and a highlighted hypotenuse TIR edge + crisp 90° right-angle corner symbol.
 */
function createGlassPrism3D(vertices, rightAngleIndex = 0, tirFaceIndices = [1]) {
  const group = new THREE.Group();

  const shape = new THREE.Shape();
  shape.moveTo(vertices[0].x, vertices[0].y);
  for (let i = 1; i < vertices.length; i += 1) {
    shape.lineTo(vertices[i].x, vertices[i].y);
  }
  shape.closePath();

  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: PRISM_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.032,
    bevelSegments: 2,
  });
  extrudeGeom.translate(0, 0, -PRISM_DEPTH / 2);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa5e8ff,
    transmission: 0.88,
    opacity: 1.0,
    transparent: true,
    roughness: 0.04,
    metalness: 0.0,
    ior: 1.52,
    thickness: 1.5,
    reflectivity: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    attenuationColor: new THREE.Color(0x38bdf8),
    attenuationDistance: 7.5,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(extrudeGeom, glassMat);
  mesh.renderOrder = 3;
  group.add(mesh);

  // Clean sharp outline on an unbeveled base prism geometry for crisp glowing cyan edges
  const sharpGeom = new THREE.ExtrudeGeometry(shape, {
    depth: PRISM_DEPTH,
    bevelEnabled: false,
  });
  sharpGeom.translate(0, 0, -PRISM_DEPTH / 2);
  const edgesGeom = new THREE.EdgesGeometry(sharpGeom, 15);
  sharpGeom.dispose();

  const edgeMat = new THREE.LineBasicMaterial({
    color: COLORS.cyanEdge,
    transparent: true,
    opacity: 0.85,
  });
  const edgesLine = new THREE.LineSegments(edgesGeom, edgeMat);
  edgesLine.renderOrder = 5;
  group.add(edgesLine);

  // Dedicated glowing accent bars along the TIR reflecting face(s) — shifts cyan <-> coral when TIR fails
  const tirFaceHighlights = [];
  const halfD = PRISM_DEPTH / 2 + 0.015;
  for (const fi of tirFaceIndices) {
    const a = vertices[fi];
    const b = vertices[(fi + 1) % vertices.length];
    const pts = [
      new THREE.Vector3(a.x, a.y, halfD),
      new THREE.Vector3(b.x, b.y, halfD),
      new THREE.Vector3(b.x, b.y, -halfD),
      new THREE.Vector3(a.x, a.y, -halfD),
      new THREE.Vector3(a.x, a.y, halfD),
    ];
    const hlGeom = new THREE.BufferGeometry().setFromPoints(pts);
    const hlMat = new THREE.LineBasicMaterial({
      color: COLORS.cyanGlow,
      transparent: true,
      opacity: 0.95,
    });
    const hlLine = new THREE.Line(hlGeom, hlMat);
    hlLine.renderOrder = 6;
    group.add(hlLine);

    // Subtle glowing translucent sheen strip on the TIR face
    const faceLen = Math.hypot(b.x - a.x, b.y - a.y);
    const faceAngle = Math.atan2(b.y - a.y, b.x - a.x);
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const nx = ey / faceLen;
    const ny = -ex / faceLen;
    const stripGeom = new THREE.PlaneGeometry(faceLen, PRISM_DEPTH);
    const stripMat = new THREE.MeshBasicMaterial({
      color: COLORS.cyanEdge,
      transparent: true,
      opacity: 0.09,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const strip = new THREE.Mesh(stripGeom, stripMat);
    strip.position.set((a.x + b.x) / 2 + nx * 0.012, (a.y + b.y) / 2 + ny * 0.012, 0);
    // Align plane X with edge, plane Y with Z axis
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(Math.cos(faceAngle), Math.sin(faceAngle), 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(nx, ny, 0)
    );
    strip.quaternion.setFromRotationMatrix(basis);
    strip.renderOrder = 4;
    group.add(strip);

    tirFaceHighlights.push({ lineMat: hlMat, stripMat });
  }

  // Crisp 90° corner square marker on the front face (z = halfD + 0.02)
  const vC = vertices[rightAngleIndex];
  const vPrev = vertices[(rightAngleIndex + vertices.length - 1) % vertices.length];
  const vNext = vertices[(rightAngleIndex + 1) % vertices.length];
  const u1 = new THREE.Vector2(vPrev.x - vC.x, vPrev.y - vC.y).normalize().multiplyScalar(0.28);
  const u2 = new THREE.Vector2(vNext.x - vC.x, vNext.y - vC.y).normalize().multiplyScalar(0.28);
  const zMark = PRISM_DEPTH / 2 + 0.025;
  const sqPts = [
    new THREE.Vector3(vC.x + u1.x, vC.y + u1.y, zMark),
    new THREE.Vector3(vC.x + u1.x + u2.x, vC.y + u1.y + u2.y, zMark),
    new THREE.Vector3(vC.x + u2.x, vC.y + u2.y, zMark),
  ];
  const sqLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(sqPts),
    new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.85 })
  );
  sqLine.renderOrder = 7;
  group.add(sqLine);

  group.userData = { glassMat, edgeMat, tirFaceHighlights };
  return group;
}

/**
 * Create a 3D Thick Silvered Plane Mirror slab (crystal glass layer + gleaming silver coating + dark backing).
 */
function createThickMirror3D(vertices) {
  // vertices: [frontTopLeft, frontBotRight, backBotRight, backTopLeft] in CCW order
  const group = new THREE.Group();

  const shape = new THREE.Shape();
  shape.moveTo(vertices[0].x, vertices[0].y);
  for (let i = 1; i < vertices.length; i += 1) shape.lineTo(vertices[i].x, vertices[i].y);
  shape.closePath();

  const glassGeom = new THREE.ExtrudeGeometry(shape, {
    depth: PRISM_DEPTH,
    bevelEnabled: false,
  });
  glassGeom.translate(0, 0, -PRISM_DEPTH / 2);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa5e8ff,
    transmission: 0.84,
    opacity: 1.0,
    transparent: true,
    roughness: 0.05,
    metalness: 0.0,
    ior: 1.52,
    thickness: 0.9,
    clearcoat: 1.0,
    attenuationColor: new THREE.Color(0x60a5fa),
    attenuationDistance: 6.0,
    depthWrite: false,
  });
  const glassMesh = new THREE.Mesh(glassGeom, glassMat);
  glassMesh.renderOrder = 3;
  group.add(glassMesh);

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(glassGeom, 15),
    new THREE.LineBasicMaterial({ color: COLORS.cyanEdge, transparent: true, opacity: 0.72 })
  );
  edges.renderOrder = 5;
  group.add(edges);

  // Silvered metallic coating + opaque dark protective backing along edge 2 -> 3 (back face)
  const b0 = vertices[2];
  const b1 = vertices[3];
  const dx = b1.x - b0.x;
  const dy = b1.y - b0.y;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  // Outward normal of edge b0 -> b1 (CCW) points toward the rear of the mirror
  const nx = dy / len;
  const ny = -dx / len;
  const midX = (b0.x + b1.x) / 2;
  const midY = (b0.y + b1.y) / 2;

  const silverThickness = 0.075;
  const silverMesh = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.02, silverThickness, PRISM_DEPTH + 0.02),
    new THREE.MeshStandardMaterial({
      color: COLORS.mirrorSilver,
      metalness: 0.96,
      roughness: 0.12,
      emissive: 0x334155,
      emissiveIntensity: 0.35,
    })
  );
  silverMesh.position.set(midX + nx * (silverThickness * 0.5), midY + ny * (silverThickness * 0.5), 0);
  silverMesh.rotation.z = angle;
  group.add(silverMesh);

  const backThickness = 0.14;
  const backMesh = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.06, backThickness, PRISM_DEPTH + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.65,
      roughness: 0.45,
    })
  );
  backMesh.position.set(
    midX + nx * (silverThickness + backThickness * 0.5),
    midY + ny * (silverThickness + backThickness * 0.5),
    0
  );
  backMesh.rotation.z = angle;
  group.add(backMesh);

  // Hatch tick marks behind the silver coating (classic textbook mirror symbol!)
  const hatchPts = [];
  const hatchCount = 11;
  const tx = dx / len;
  const ty = dy / len;
  for (let i = 0; i < hatchCount; i += 1) {
    const frac = (i + 0.5) / hatchCount;
    const px = b0.x + dx * frac + nx * (silverThickness + backThickness);
    const py = b0.y + dy * frac + ny * (silverThickness + backThickness);
    hatchPts.push(
      new THREE.Vector3(px, py, PRISM_DEPTH / 2 + 0.02),
      new THREE.Vector3(px + (nx * 0.22 - tx * 0.16), py + (ny * 0.22 - ty * 0.16), PRISM_DEPTH / 2 + 0.02)
    );
  }
  const hatchLines = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(hatchPts),
    new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.65 })
  );
  group.add(hatchLines);

  group.userData = { glassMat };
  return group;
}

/**
 * Create a single front-surface mirror panel in XY plane for the 90° corner-cube retroreflector.
 */
function createCornerMirrorPanel3D(a, b, inwardNormal) {
  const group = new THREE.Group();
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const outX = -inwardNormal.x;
  const outY = -inwardNormal.y;

  // Gleaming front-surface mirror glass layer
  const glassThick = 0.08;
  const frontMesh = new THREE.Mesh(
    new THREE.BoxGeometry(len, glassThick, PRISM_DEPTH),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      metalness: 0.92,
      roughness: 0.08,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.5,
    })
  );
  frontMesh.position.set(midX + outX * (glassThick / 2), midY + outY * (glassThick / 2), 0);
  frontMesh.rotation.z = angle;
  group.add(frontMesh);

  // Subtle glowing reflective surface border
  const edgePts = [
    new THREE.Vector3(a.x, a.y, PRISM_DEPTH / 2 + 0.01),
    new THREE.Vector3(b.x, b.y, PRISM_DEPTH / 2 + 0.01),
    new THREE.Vector3(b.x, b.y, -PRISM_DEPTH / 2 - 0.01),
    new THREE.Vector3(a.x, a.y, -PRISM_DEPTH / 2 - 0.01),
    new THREE.Vector3(a.x, a.y, PRISM_DEPTH / 2 + 0.01),
  ];
  const edgeLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(edgePts),
    new THREE.LineBasicMaterial({ color: COLORS.cyanGlow, transparent: true, opacity: 0.92 })
  );
  group.add(edgeLine);

  // Metallic dark chassis backing + red bicycle-reflector trim
  const backThick = 0.14;
  const backMesh = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.08, backThick, PRISM_DEPTH + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.72,
      roughness: 0.35,
    })
  );
  backMesh.position.set(
    midX + outX * (glassThick + backThick / 2),
    midY + outY * (glassThick + backThick / 2),
    0
  );
  backMesh.rotation.z = angle;
  group.add(backMesh);

  const trimThick = 0.08;
  const trimMesh = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.14, trimThick, PRISM_DEPTH + 0.08),
    new THREE.MeshStandardMaterial({
      color: COLORS.retroRim,
      metalness: 0.3,
      roughness: 0.25,
      emissive: 0x881337,
      emissiveIntensity: 0.55,
    })
  );
  trimMesh.position.set(
    midX + outX * (glassThick + backThick + trimThick / 2),
    midY + outY * (glassThick + backThick + trimThick / 2),
    0
  );
  trimMesh.rotation.z = angle;
  group.add(trimMesh);

  return group;
}

/**
 * Create a compact sleek 3D laser emitter / headlight barrel oriented along +X in local space.
 */
function createLaserEmitter3D(isHeadlight = false) {
  const group = new THREE.Group();

  if (isHeadlight) {
    // Stylized car headlight + observer receiver bar
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 1.95, 0.76),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.75, roughness: 0.3 })
    );
    housing.position.x = -0.32;
    group.add(housing);

    // Upper emitter lamp bezel (at y = +0.65)
    const lampLensMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
    const lampLens = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.12, 20), lampLensMat);
    lampLens.rotation.z = -Math.PI / 2;
    lampLens.position.set(-0.02, 0.65, 0);
    group.add(lampLens);

    const lampHaloMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const lampHalo = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 16), lampHaloMat);
    lampHalo.position.set(0.02, 0.65, 0);
    group.add(lampHalo);

    // Lower driver eye / receiver sensor (at y = -0.65)
    const eyeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.2, 0.045, 12, 24),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.2 })
    );
    eyeRing.rotation.y = Math.PI / 2;
    eyeRing.position.set(-0.02, -0.65, 0);
    group.add(eyeRing);

    const eyeCoreMat = new THREE.MeshBasicMaterial({ color: 0x34d399, toneMapped: false });
    const eyeCore = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), eyeCoreMat);
    eyeCore.position.set(-0.01, -0.65, 0);
    group.add(eyeCore);

    group.userData = { lensMat: lampLensMat, haloMat: lampHaloMat, halo: lampHalo, eyeCoreMat };
    return group;
  }

  // Sleek cylindrical laser diode barrel
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 0.72, 20),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.82, roughness: 0.28 })
  );
  body.rotation.z = Math.PI / 2;
  body.position.x = -0.38;
  group.add(body);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.1, 20),
    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.88, roughness: 0.22 })
  );
  collar.rotation.z = Math.PI / 2;
  collar.position.x = -0.06;
  group.add(collar);

  const lensMat = new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false });
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16), lensMat);
  lens.rotation.z = Math.PI / 2;
  lens.position.x = -0.01;
  group.add(lens);

  group.userData = { lensMat };
  return group;
}

/**
 * Create a glowing multi-ray input object bar (Red top, λ center, Blue bottom) for Periscope & Porro modes.
 */
function createObjectBarEmitter3D(spacing = 0.48) {
  const group = new THREE.Group();

  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, spacing * 2 + 0.44, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.3 })
  );
  bar.position.x = -0.16;
  group.add(bar);

  const mkDot = (y, hex) => {
    const mat = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 14), mat);
    m.position.set(-0.02, y, 0);
    group.add(m);
    return mat;
  };

  mkDot(spacing, COLORS.redRay);
  const centerMat = mkDot(0, 0x22c55e);
  mkDot(-spacing, COLORS.blueRay);

  // Subtle upward arrow etched on front of object bar so student sees orientation
  const arrowPts = [
    new THREE.Vector3(-0.16, -spacing + 0.05, 0.23),
    new THREE.Vector3(-0.16, spacing - 0.05, 0.23),
    new THREE.Vector3(-0.26, spacing - 0.18, 0.23),
    new THREE.Vector3(-0.16, spacing - 0.05, 0.23),
    new THREE.Vector3(-0.06, spacing - 0.18, 0.23),
  ];
  const arrowLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(arrowPts),
    new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.9 })
  );
  group.add(arrowLine);

  group.userData = { centerMat };
  return group;
}

/**
 * Create a dark horizontal viewing screen / detector plate for Ghost vs TIR comparison.
 */
function createDetectorPlate3D(xMin, xMax, y) {
  const group = new THREE.Group();
  const width = xMax - xMin;
  const cx = (xMin + xMax) / 2;

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.12, PRISM_DEPTH + 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.55, roughness: 0.45 })
  );
  plate.position.set(cx, y - 0.06, 0);
  group.add(plate);

  const topRail = new THREE.Mesh(
    new THREE.BoxGeometry(width, 0.025, PRISM_DEPTH + 0.12),
    new THREE.MeshBasicMaterial({ color: 0x334155 })
  );
  topRail.position.set(cx, y + 0.005, 0);
  group.add(topRail);

  return group;
}

/**
 * Create a glowing impact dot (bright white core + additive colored halo).
 */
function createImpactDot() {
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), coreMat);

  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.165, 14, 14), haloMat);

  group.add(halo, core);
  group.visible = false;
  group.userData = { coreMat, haloMat, halo };
  return group;
}

/**
 * Create a directional 3D arrowhead cone reusable across ray segments.
 */
function createArrowhead() {
  const geom = new THREE.ConeGeometry(0.088, 0.25, 12);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.visible = false;
  return mesh;
}

/**
 * Create a reusable XY angle arc line.
 */
function createAngleArcXY(segments = 24) {
  const pts = [];
  for (let i = 0; i <= segments; i += 1) pts.push(new THREE.Vector3());
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.9,
  });
  const line = new THREE.Line(geom, mat);
  line.visible = false;
  line.renderOrder = 10;
  line.userData = { segments };
  return line;
}

function updateAngleArcXY(arc, cx, cy, radius, startAng, endAng, hexColor = 0xfde047, z = 0.04) {
  let delta = endAng - startAng;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  if (Math.abs(delta) < 0.03) {
    arc.visible = false;
    return;
  }
  const segs = arc.userData.segments;
  const pos = arc.geometry.attributes.position;
  for (let i = 0; i <= segs; i += 1) {
    const a = startAng + (delta * i) / segs;
    pos.setXYZ(i, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z);
  }
  pos.needsUpdate = true;
  arc.material.color.set(hexColor);
  arc.visible = true;
}

/**
 * Subtle dark optical laboratory coordinate backdrop behind the XY plane.
 */
function createBackdropGrid() {
  const group = new THREE.Group();
  const z = -1.25;
  const pts = [];
  for (let x = -7; x <= 7; x += 1) {
    pts.push(new THREE.Vector3(x, -4.5, z), new THREE.Vector3(x, 4.5, z));
  }
  for (let y = -4; y <= 4; y += 1) {
    pts.push(new THREE.Vector3(-7, y, z), new THREE.Vector3(7, y, z));
  }
  const line = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0x1e3a5f, transparent: true, opacity: 0.22 })
  );
  group.add(line);
  return group;
}

// ─── Dynamic Label Pool Helper ───────────────────────────────────────
function setPooledLabel(poolKey, text, position, options = {}) {
  if (!state) return;
  const cache = state.labelCache;
  let sprite = cache.get(poolKey);
  const sig = `${text}|${options.color || ''}|${options.bg || ''}|${options.borderColor || ''}`;

  if (!sprite || sprite.userData.sig !== sig) {
    if (sprite) {
      state.labelsGroup.remove(sprite);
      disposeObject3D(sprite);
    }
    sprite = createTextSprite(text, {
      fontSize: 28,
      color: '#e2e8f0',
      bg: 'rgba(7, 16, 31, 0.86)',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      paddingX: 12,
      paddingY: 6,
      scale: 0.0094,
      ...options,
    });
    sprite.userData.sig = sig;
    state.labelsGroup.add(sprite);
    cache.set(poolKey, sprite);
  }
  sprite.position.copy(position);
  sprite.visible = true;
}

function hideAllLabels() {
  if (!state) return;
  for (const sprite of state.labelCache.values()) {
    sprite.visible = false;
  }
}

// ─── Mode Geometry Definitions ───────────────────────────────────────
const PERISCOPE_P1_VERTS = [
  { x: -1.3, y: 0.7 },
  { x: 1.3, y: 0.7 },
  { x: -1.3, y: 3.3 },
];
const PERISCOPE_P2_VERTS = [
  { x: 1.3, y: -0.7 },
  { x: -1.3, y: -0.7 },
  { x: 1.3, y: -3.3 },
];

const PORRO_VERTS = [
  { x: 0.1, y: -2.8 },
  { x: 2.9, y: 0.0 },
  { x: 0.1, y: 2.8 },
];

const RETRO_CORNER = { x: 2.0, y: 0.0 };
const RETRO_ARM = 4.6;
const RETRO_DIAG = RETRO_ARM / SQRT2; // 3.2527
const RETRO_M1_END = { x: RETRO_CORNER.x - RETRO_DIAG, y: RETRO_CORNER.y + RETRO_DIAG };
const RETRO_M2_END = { x: RETRO_CORNER.x - RETRO_DIAG, y: RETRO_CORNER.y - RETRO_DIAG };

// Mode 4: Left Thick Silvered Mirror (front face passes through (-2.75, 1.25), length 3.6, thickness 0.72)
const MIRROR_CENTER = { x: -2.75, y: 1.25 };
const MIRROR_THICK = 0.72;
const MIRROR_TX = 1 / SQRT2;
const MIRROR_TY = -1 / SQRT2;
const MIRROR_BACK_NX = 1 / SQRT2;
const MIRROR_BACK_NY = 1 / SQRT2;
const COMPARE_MIRROR_VERTS = [
  // CCW: front-top-left -> front-bot-right -> back-bot-right -> back-top-left
  { x: MIRROR_CENTER.x - 1.6 * MIRROR_TX, y: MIRROR_CENTER.y - 1.6 * MIRROR_TY },
  { x: MIRROR_CENTER.x + 2.0 * MIRROR_TX, y: MIRROR_CENTER.y + 2.0 * MIRROR_TY },
  {
    x: MIRROR_CENTER.x + 2.0 * MIRROR_TX + MIRROR_THICK * MIRROR_BACK_NX,
    y: MIRROR_CENTER.y + 2.0 * MIRROR_TY + MIRROR_THICK * MIRROR_BACK_NY,
  },
  {
    x: MIRROR_CENTER.x - 1.6 * MIRROR_TX + MIRROR_THICK * MIRROR_BACK_NX,
    y: MIRROR_CENTER.y - 1.6 * MIRROR_TY + MIRROR_THICK * MIRROR_BACK_NY,
  },
];

// Mode 4: Right 45°-90°-45° TIR Prism (L = 2.4, left leg midpoint (2.1, 1.25), hypotenuse midpoint (3.3, 1.25))
const COMPARE_PRISM_VERTS = [
  { x: 2.1, y: 0.05 },
  { x: 4.5, y: 0.05 },
  { x: 2.1, y: 2.45 },
];
const COMPARE_SCREEN_Y = -2.65;

// ─── Lab Graph Builder ───────────────────────────────────────────────
function buildLabGraphSpec(nGlass, prismMode, internalThetaDeg, modeTirFailed) {
  // Dense sampling around the exact TIR cliff n = √2 ≈ 1.41421356
  const nGrid = [];
  for (let n = 1.20; n <= 1.396; n += 0.008) nGrid.push(Number(n.toFixed(4)));
  const cliffSamples = [
    1.400, 1.403, 1.406, 1.4085, 1.4105, 1.412, 1.413, 1.4136, 1.414, 1.41418,
    SQRT2,
    1.4145, 1.418, 1.43,
  ];
  for (const n of cliffSamples) nGrid.push(n);
  for (let n = 1.44; n <= 1.801; n += 0.02) nGrid.push(Math.min(1.80, Number(n.toFixed(4))));

  const pts45 = nGrid.map((n) => ({
    x: n,
    y: computeGlassToAirReflectance(n, 45).R * 100,
  }));

  const cur45 = computeGlassToAirReflectance(nGlass, 45);
  const curY = cur45.R * 100;
  const series = [
    {
      points: pts45,
      color: cur45.tir ? '#38bdf8' : '#fb7185',
      width: 2.3,
      fill: cur45.tir ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 113, 133, 0.14)',
    },
  ];

  // If the beam is tilted so internal θ != 45°, also plot a dashed live-angle reflectance curve
  const showTiltedCurve =
    prismMode !== 'retroreflector' &&
    Number.isFinite(internalThetaDeg) &&
    Math.abs(internalThetaDeg - 45) > 0.6 &&
    internalThetaDeg > 10 &&
    internalThetaDeg < 80;

  if (showTiltedCurve) {
    const nThreshTilt = 1 / Math.sin(degToRad(internalThetaDeg));
    const tiltGrid = [];
    for (let n = 1.20; n <= 1.801; n += 0.01) tiltGrid.push(Math.min(1.80, Number(n.toFixed(4))));
    if (nThreshTilt > 1.20 && nThreshTilt < 1.80) {
      tiltGrid.push(nThreshTilt - 0.002, nThreshTilt - 0.0005, nThreshTilt, nThreshTilt + 0.001);
      tiltGrid.sort((a, b) => a - b);
    }
    series.push({
      points: tiltGrid.map((n) => ({
        x: n,
        y: computeGlassToAirReflectance(n, internalThetaDeg).R * 100,
      })),
      color: '#fbbf24',
      width: 1.5,
      dash: [4, 3],
    });
  }

  const guides = [
    {
      x: SQRT2,
      color: '#fbbf24',
      width: 1.4,
      dash: [4, 3],
      label: 'n = √2 ≈ 1.414 (TIR)',
    },
    {
      y: 100,
      color: 'rgba(52, 211, 153, 0.55)',
      width: 1.0,
      dash: [3, 3],
      label: '100% TIR',
    },
    {
      y: 90,
      color: 'rgba(148, 163, 184, 0.45)',
      width: 1.0,
      dash: [2, 4],
      label: 'Silver Mirror (~90%)',
    },
  ];

  const isCurrentTir45 = cur45.tir;
  const rWater = (computeGlassToAirReflectance(1.33, 45).R * 100).toFixed(1);
  const rCurrent = curY.toFixed(1);

  return {
    title: '45° Hypotenuse Reflectance vs Prism Index n_g',
    subtitle: 'Exact Fresnel cliff jumps to 100% TIR at n_g = √2 ≈ 1.414 (θc = 45°)',
    xLabel: 'Prism Refractive Index n_g',
    yLabel: 'Reflectance at 45° (%)',
    xMin: 1.20,
    xMax: 1.80,
    yMin: 0,
    yMax: 120,
    xTicks: 6,
    yTicks: 6,
    formatX: (v) => v.toFixed(2),
    formatY: (v) => (v > 100.5 ? '' : `${Math.round(v)}%`),
    guides,
    series,
    currentPoint: {
      x: nGlass,
      y: curY,
      color: isCurrentTir45 && !modeTirFailed ? '#34d399' : '#fb7185',
    },
    badgeText: isCurrentTir45
      ? `n_g = ${nGlass.toFixed(2)} > √2 · 100% TIR`
      : `n_g = ${nGlass.toFixed(2)} < √2 · R = ${rCurrent}%`,
    table: {
      title: '45° Prism Material Benchmark',
      headers: ['Material', 'n_g', 'θc', 'R(45°)'],
      rows: [
        ['Water', '1.33', '48.8°', { text: `${rWater}% Leak`, tone: 'rose' }],
        ['Threshold (√2)', '1.414', '45.0°', { text: '100% Cliff', tone: 'amber' }],
        ['Crown Glass', '1.52', '41.1°', { text: '100% TIR', tone: 'emerald' }],
        ['Flint Glass', '1.65', '37.3°', { text: '100% TIR', tone: 'emerald' }],
        [
          'Current Prism',
          nGlass.toFixed(2),
          `${cur45.criticalAngleDeg.toFixed(1)}°`,
          {
            text: isCurrentTir45 ? '100% TIR' : `${rCurrent}% Leak`,
            tone: isCurrentTir45 ? 'emerald' : 'rose',
          },
        ],
      ],
    },
  };
}

// ─── Scene Pool Rendering Helpers ────────────────────────────────────
function resetPools() {
  state.rayIdx = 0;
  state.arrowIdx = 0;
  state.normalIdx = 0;
  state.dotIdx = 0;
  state.arcIdx = 0;

  for (const r of state.rayPool) r.visible = false;
  for (const a of state.arrowPool) a.visible = false;
  for (const n of state.normalPool) n.visible = false;
  for (const d of state.dotPool) d.visible = false;
  for (const c of state.arcPool) c.visible = false;
  hideAllLabels();
}

function drawRaySegment(p1, p2, colorHex, opacity = 1.0, showArrow = true, radiusScale = 1.0) {
  if (state.rayIdx >= state.rayPool.length) return;
  const ray = state.rayPool[state.rayIdx++];
  ray.setEndpoints(p1, p2, opacity, colorHex);
  if (ray.visible && radiusScale !== 1.0) {
    const core = ray.userData.core;
    const halo = ray.userData.halo;
    core.scale.x *= radiusScale;
    core.scale.z *= radiusScale;
    halo.scale.x *= radiusScale;
    halo.scale.z *= radiusScale;
  }

  if (showArrow && p1.distanceTo(p2) > 0.65 && state.arrowIdx < state.arrowPool.length) {
    const arrow = state.arrowPool[state.arrowIdx++];
    _tmpDir.subVectors(p2, p1).normalize();
    _tmpMid.lerpVectors(p1, p2, 0.54);
    arrow.position.copy(_tmpMid);
    arrow.quaternion.setFromUnitVectors(_upVec, _tmpDir);
    arrow.material.color.set(colorHex);
    arrow.material.opacity = clamp(opacity * 0.96, 0.18, 0.98);
    arrow.scale.setScalar(0.85 + 0.2 * radiusScale);
    arrow.visible = true;
  }
}

function drawDashedNormal(point, normal, halfLen = 0.85, colorHex = COLORS.normalColor, opacity = 0.85) {
  if (state.normalIdx >= state.normalPool.length) return;
  const line = state.normalPool[state.normalIdx++];
  const a = point.clone().addScaledVector(normal, -halfLen);
  const b = point.clone().addScaledVector(normal, halfLen);
  a.z = 0.02;
  b.z = 0.02;
  line.setEndpoints(a, b, colorHex, opacity);
  line.visible = true;
}

function drawImpactDot(point, colorHex, scale = 1.0, opacity = 1.0) {
  if (state.dotIdx >= state.dotPool.length) return;
  const dot = state.dotPool[state.dotIdx++];
  dot.position.set(point.x, point.y, 0.03);
  dot.userData.haloMat.color.set(colorHex);
  dot.userData.haloMat.opacity = clamp(0.48 * opacity, 0.15, 0.72);
  dot.userData.coreMat.color.set(opacity > 0.4 ? 0xffffff : colorHex);
  dot.userData.baseScale = scale;
  dot.scale.setScalar(scale);
  dot.visible = true;
}

function drawAngleArc(cx, cy, radius, a1, a2, colorHex) {
  if (state.arcIdx >= state.arcPool.length) return;
  const arc = state.arcPool[state.arcIdx++];
  updateAngleArcXY(arc, cx, cy, radius, a1, a2, colorHex);
}

/**
 * Render all segments of a traced ray with automatic intensity-aware styling.
 */
function renderTracedRay(trace, baseRadiusScale = 1.0) {
  for (const seg of trace.segments) {
    let opacity = 1.0;
    let rScale = baseRadiusScale;
    let showArrow = seg.showArrow;

    if (seg.kind === 'ghost') {
      // Front-surface ghost reflection (~4–6% Fresnel) — clearly visible translucent beam!
      opacity = clamp(0.28 + seg.intensity * 3.0, 0.34, 0.56);
      rScale = baseRadiusScale * 0.74;
      showArrow = true;
    } else if (seg.kind === 'ghost2') {
      opacity = 0.22;
      rScale = baseRadiusScale * 0.58;
      showArrow = false;
    } else if (seg.kind === 'weakReflect') {
      // Dim partial Fresnel reflection left behind when TIR fails
      opacity = clamp(0.20 + seg.intensity * 0.75, 0.22, 0.72);
      rScale = baseRadiusScale * 0.72;
      showArrow = seg.intensity > 0.15;
    } else if (seg.kind === 'leak') {
      // Escaping leaked refracted beam when TIR fails!
      opacity = clamp(0.65 + seg.intensity * 0.35, 0.72, 1.0);
      rScale = baseRadiusScale * 1.02;
      showArrow = true;
    } else {
      opacity = clamp(0.45 + seg.intensity * 0.55, 0.5, 1.0);
    }

    drawRaySegment(seg.p1, seg.p2, seg.colorHex, opacity, showArrow, rScale);
  }
}

/**
 * Update a 3D prism's physical glass IOR and TIR face highlight tint (cyan when TIR, coral when leaking).
 */
function updatePrismVisualState(prismGroup, nGlass, tirFailed) {
  if (!prismGroup?.userData) return;
  const { glassMat, tirFaceHighlights } = prismGroup.userData;
  if (glassMat) {
    glassMat.ior = nGlass;
    // Slightly richer sapphire tint at higher index (flint glass look)
    const t = clamp((nGlass - 1.25) / 0.55, 0, 1);
    glassMat.color.setHSL(0.54 + 0.04 * t, 0.78, 0.80 - 0.08 * t);
  }
  const edgeCol = tirFailed ? COLORS.tirFailEdge : COLORS.cyanGlow;
  const stripCol = tirFailed ? COLORS.tirFailEdge : COLORS.cyanEdge;
  const stripOp = tirFailed ? 0.20 : 0.09;
  for (const hl of tirFaceHighlights || []) {
    hl.lineMat.color.set(edgeCol);
    hl.stripMat.color.set(stripCol);
    hl.stripMat.opacity = stripOp;
  }
}

// ─── Main Update Routine ─────────────────────────────────────────────
function updateScene(params) {
  if (!state) return;

  const prismMode = String(params.prismMode || 'periscope90');
  const nGlass = clamp(Number(params.nGlass ?? 1.52), 1.25, 1.80);
  const incidentAngle = clamp(Number(params.incidentAngle ?? 0), -35, 35);
  const wavelength = clamp(Number(params.wavelength ?? 532), 380, 700);

  const lamRgb = wavelengthToRGB(wavelength);
  const lamHex = lamRgb.hex;
  const alphaRad = degToRad(incidentAngle);
  const incDir = new THREE.Vector3(Math.cos(alphaRad), Math.sin(alphaRad), 0);
  const perpDir = new THREE.Vector3(-Math.sin(alphaRad), Math.cos(alphaRad), 0);
  const criticalDeg = radToDeg(Math.asin(clamp(N_AIR / nGlass, 0, 1)));

  // Toggle static mode groups
  state.periscopeGroup.visible = prismMode === 'periscope90';
  state.porroGroup.visible = prismMode === 'porro180';
  state.retroGroup.visible = prismMode === 'retroreflector';
  state.compareGroup.visible = prismMode === 'mirrorCompare';

  resetPools();

  let internalThetaDeg = 45.0;
  let reflectanceText = '100% (TIR)';
  let reflectanceTone = 'emerald';
  let returnDevText = '0.0°';
  let returnDevTone = 'emerald';
  let badge = { text: '100% Total Internal Reflection', tone: 'good' };
  let note = '';
  let anyTirFailed = false;

  // ══════════════════════════════════════════════════════════════════
  // MODE 1: 90° Prism Deflector / Prism Periscope
  // ══════════════════════════════════════════════════════════════════
  if (prismMode === 'periscope90') {
    const p1 = makeOpticalPolygon({
      id: 'P1',
      vertices: PERISCOPE_P1_VERTS,
      n: nGlass,
      faceSpecs: [
        { label: 'bottomLeg' },
        { label: 'hypotenuse1', isTirFace: true },
        { label: 'leftLeg' },
      ],
    });
    const p2 = makeOpticalPolygon({
      id: 'P2',
      vertices: PERISCOPE_P2_VERTS,
      n: nGlass,
      faceSpecs: [
        { label: 'topLeg' },
        { label: 'hypotenuse2', isTirFace: true },
        { label: 'rightLeg' },
      ],
    });

    const entryPivot = new THREE.Vector3(-1.3, 2.0, 0);
    const launchDist = 3.55;
    const emitterCenter = entryPivot.clone().addScaledVector(incDir, -launchDist);

    state.periscopeEmitter.position.copy(emitterCenter);
    state.periscopeEmitter.rotation.z = alphaRad;
    state.periscopeEmitter.userData.centerMat.color.set(lamHex);

    const offsets = [
      { dy: 0.48, color: COLORS.redRay, role: 'top', rScale: 1.02 },
      { dy: 0.0, color: lamHex, role: 'center', rScale: 0.92 },
      { dy: -0.48, color: COLORS.blueRay, role: 'bottom', rScale: 1.02 },
    ];

    let centerTrace = null;
    let p1Failed = false;
    let p2Failed = false;

    for (const item of offsets) {
      const origin = emitterCenter.clone().addScaledVector(perpDir, item.dy);
      const tr = traceOpticalRay({
        origin,
        dir: incDir,
        colorHex: item.color,
        polygons: [p1, p2],
        maxExitLen: 4.3,
      });
      renderTracedRay(tr, item.rScale);
      if (item.role === 'center') centerTrace = tr;

      for (const ev of tr.events) {
        if (ev.isTirFace && !ev.tir && ev.kind === 'main') {
          if (ev.bodyId === 'P1') p1Failed = true;
          if (ev.bodyId === 'P2') p2Failed = true;
        }
      }
    }

    anyTirFailed = p1Failed || p2Failed || Boolean(centerTrace?.tirFailed);
    updatePrismVisualState(state.periscopeP1Mesh, nGlass, p1Failed);
    updatePrismVisualState(state.periscopeP2Mesh, nGlass, p2Failed);

    // Draw crisp normals, impact dots & angle arcs on the central ray's TIR hits
    const tirEvents = (centerTrace?.events || []).filter((e) => e.isTirFace && e.kind === 'main');
    const ev1 = tirEvents[0] || null;
    const ev2 = tirEvents[1] || null;

    if (ev1) {
      internalThetaDeg = ev1.theta1Deg;
      drawDashedNormal(ev1.point, ev1.normal, 0.95, ev1.tir ? COLORS.normalColor : COLORS.normalWarn);
      drawImpactDot(ev1.point, ev1.tir ? lamHex : COLORS.tirFailEdge, ev1.tir ? 1.05 : 1.25);

      const nIn = ev1.normal.clone().negate();
      const incBack = ev1.incDir.clone().negate();
      drawAngleArc(
        ev1.point.x,
        ev1.point.y,
        0.52,
        Math.atan2(nIn.y, nIn.x),
        Math.atan2(incBack.y, incBack.x),
        ev1.tir ? 0xfde047 : COLORS.tirFailEdge
      );
      setPooledLabel(
        'peri_t1',
        ev1.tir ? `θ₁ = ${ev1.theta1Deg.toFixed(1)}° (TIR)` : `θ₁ = ${ev1.theta1Deg.toFixed(1)}° < θc · LEAK!`,
        new THREE.Vector3(ev1.point.x + 1.55, ev1.point.y + 0.58, 0.15),
        {
          color: ev1.tir ? '#7dd3fc' : '#fecdd3',
          borderColor: ev1.tir ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 113, 133, 0.85)',
          bg: ev1.tir ? 'rgba(7, 16, 31, 0.88)' : 'rgba(136, 19, 55, 0.88)',
        }
      );
    }

    if (ev2) {
      drawDashedNormal(ev2.point, ev2.normal, 0.95, ev2.tir ? COLORS.normalColor : COLORS.normalWarn);
      drawImpactDot(ev2.point, ev2.tir ? lamHex : COLORS.tirFailEdge, ev2.tir ? 1.05 : 1.25);
      if (!ev2.tir) {
        internalThetaDeg = ev2.theta1Deg;
        setPooledLabel(
          'peri_t2',
          `θ₂ = ${ev2.theta1Deg.toFixed(1)}° < θc · LEAK!`,
          new THREE.Vector3(ev2.point.x - 1.65, ev2.point.y - 0.65, 0.15),
          {
            color: '#fecdd3',
            borderColor: 'rgba(251, 113, 133, 0.85)',
            bg: 'rgba(136, 19, 55, 0.88)',
          }
        );
      } else {
        setPooledLabel(
          'peri_t2',
          `θ₂ = ${ev2.theta1Deg.toFixed(1)}° (TIR)`,
          new THREE.Vector3(ev2.point.x - 1.55, ev2.point.y - 0.55, 0.15),
          { color: '#7dd3fc' }
        );
      }
    }

    // Labels for prisms & orientation preservation
    setPooledLabel('peri_p1', 'Upper Prism P₁ (45°–90°–45°)', new THREE.Vector3(-0.1, 3.65, 0.15), {
      color: '#bae6fd',
      fontSize: 25,
    });
    setPooledLabel('peri_p2', 'Lower Prism P₂ (45°–90°–45°)', new THREE.Vector3(0.1, -3.65, 0.15), {
      color: '#bae6fd',
      fontSize: 25,
    });
    setPooledLabel('peri_in', 'Red Top · Blue Bottom', new THREE.Vector3(-3.9, 2.95, 0.15), {
      color: '#e2e8f0',
      fontSize: 23,
    });

    if (!anyTirFailed) {
      setPooledLabel('peri_out', 'Upright Output (100% TIR)', new THREE.Vector3(3.65, -1.05, 0.15), {
        color: '#6ee7b7',
        borderColor: 'rgba(52, 211, 153, 0.6)',
        fontSize: 24,
      });
      const devDeg = centerTrace?.finalMainDir
        ? radToDeg(Math.acos(clamp(incDir.dot(centerTrace.finalMainDir), -1, 1)))
        : 0;
      reflectanceText = '100% (TIR)';
      reflectanceTone = 'emerald';
      returnDevText = `${devDeg.toFixed(1)}° (2×90°)`;
      returnDevTone = 'emerald';
      badge = { text: '100% TIR · Upright Periscope', tone: 'good' };
      note = `Both 45° prism hypotenuses exceed θc = ${criticalDeg.toFixed(1)}° — Red stays on top and Blue stays on bottom with zero mirror silvering loss.`;
    } else {
      const failEv = !ev1?.tir ? ev1 : ev2;
      const rPct = ((failEv?.fresnelR ?? computeGlassToAirReflectance(nGlass, 45).R) * 100).toFixed(1);
      const devDeg = centerTrace?.finalMainDir
        ? radToDeg(Math.acos(clamp(incDir.dot(centerTrace.finalMainDir), -1, 1)))
        : 0;
      reflectanceText = `${rPct}% (Leak)`;
      reflectanceTone = 'rose';
      returnDevText = `${devDeg.toFixed(1)}° (Leak)`;
      returnDevTone = 'rose';
      badge =
        nGlass < SQRT2
          ? { text: 'TIR Failed (n < √2)!', tone: 'alert' }
          : { text: 'TIR Failed (θ < θc)!', tone: 'alert' };
      note =
        nGlass < SQRT2
          ? `n_g = ${nGlass.toFixed(2)} < √2 ≈ 1.414 pushes θc = ${criticalDeg.toFixed(1)}° above 45° — light leaks straight out the hypotenuse!`
          : `Beam tilt α = ${incidentAngle}° lowers internal angle to ${internalThetaDeg.toFixed(1)}° < θc (${criticalDeg.toFixed(1)}°), breaking TIR!`;
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 2: 180° Porro Prism (Binoculars)
  // ══════════════════════════════════════════════════════════════════
  else if (prismMode === 'porro180') {
    const porro = makeOpticalPolygon({
      id: 'Porro',
      vertices: PORRO_VERTS,
      n: nGlass,
      faceSpecs: [
        { label: 'lowerCathetus', isTirFace: true },
        { label: 'upperCathetus', isTirFace: true },
        { label: 'hypotenuse' },
      ],
    });

    const entryPivot = new THREE.Vector3(0.1, 1.35, 0);
    const launchDist = 3.8;
    const emitterCenter = entryPivot.clone().addScaledVector(incDir, -launchDist);

    state.porroEmitter.position.copy(emitterCenter);
    state.porroEmitter.rotation.z = alphaRad;
    state.porroEmitter.userData.centerMat.color.set(lamHex);

    const offsets = [
      { dy: 0.48, color: COLORS.redRay, role: 'top', rScale: 1.04 },
      { dy: 0.0, color: lamHex, role: 'center', rScale: 0.92 },
      { dy: -0.48, color: COLORS.blueRay, role: 'bottom', rScale: 1.04 },
    ];

    let centerTrace = null;
    for (const item of offsets) {
      const origin = emitterCenter.clone().addScaledVector(perpDir, item.dy);
      const tr = traceOpticalRay({
        origin,
        dir: incDir,
        colorHex: item.color,
        polygons: [porro],
        maxExitLen: 4.5,
      });
      renderTracedRay(tr, item.rScale);
      if (item.role === 'center') centerTrace = tr;
      if (tr.tirFailed) anyTirFailed = true;
    }

    updatePrismVisualState(state.porroPrismMesh, nGlass, anyTirFailed);

    const tirEvents = (centerTrace?.events || []).filter((e) => e.isTirFace && e.kind === 'main');
    const ev1 = tirEvents[0] || null;
    const ev2 = tirEvents[1] || null;

    if (ev1) {
      internalThetaDeg = ev1.theta1Deg;
      drawDashedNormal(ev1.point, ev1.normal, 0.95, ev1.tir ? COLORS.normalColor : COLORS.normalWarn);
      drawImpactDot(ev1.point, ev1.tir ? lamHex : COLORS.tirFailEdge, ev1.tir ? 1.1 : 1.3);

      const nIn = ev1.normal.clone().negate();
      const incBack = ev1.incDir.clone().negate();
      drawAngleArc(
        ev1.point.x,
        ev1.point.y,
        0.52,
        Math.atan2(nIn.y, nIn.x),
        Math.atan2(incBack.y, incBack.x),
        ev1.tir ? 0xfde047 : COLORS.tirFailEdge
      );
      setPooledLabel(
        'porro_t1',
        ev1.tir ? `TIR #1 · θ₁ = ${ev1.theta1Deg.toFixed(1)}°` : `Face 1 Leak · θ₁ = ${ev1.theta1Deg.toFixed(1)}° < θc`,
        new THREE.Vector3(ev1.point.x + 1.55, ev1.point.y + 0.65, 0.15),
        {
          color: ev1.tir ? '#7dd3fc' : '#fecdd3',
          borderColor: ev1.tir ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 113, 133, 0.85)',
          bg: ev1.tir ? 'rgba(7, 16, 31, 0.88)' : 'rgba(136, 19, 55, 0.88)',
        }
      );
    }

    if (ev2) {
      drawDashedNormal(ev2.point, ev2.normal, 0.95, ev2.tir ? COLORS.normalColor : COLORS.normalWarn);
      drawImpactDot(ev2.point, ev2.tir ? lamHex : COLORS.tirFailEdge, ev2.tir ? 1.1 : 1.3);

      const nIn = ev2.normal.clone().negate();
      const incBack = ev2.incDir.clone().negate();
      drawAngleArc(
        ev2.point.x,
        ev2.point.y,
        0.52,
        Math.atan2(nIn.y, nIn.x),
        Math.atan2(incBack.y, incBack.x),
        ev2.tir ? 0xfde047 : COLORS.tirFailEdge
      );
      if (!ev2.tir) internalThetaDeg = ev2.theta1Deg;
      setPooledLabel(
        'porro_t2',
        ev2.tir ? `TIR #2 · θ₂ = ${ev2.theta1Deg.toFixed(1)}°` : `Face 2 Leak · θ₂ = ${ev2.theta1Deg.toFixed(1)}° < θc`,
        new THREE.Vector3(ev2.point.x + 1.55, ev2.point.y - 0.65, 0.15),
        {
          color: ev2.tir ? '#7dd3fc' : '#fecdd3',
          borderColor: ev2.tir ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 113, 133, 0.85)',
          bg: ev2.tir ? 'rgba(7, 16, 31, 0.88)' : 'rgba(136, 19, 55, 0.88)',
        }
      );
    }

    setPooledLabel('porro_title', '180° Porro Prism (Binoculars)', new THREE.Vector3(1.15, 3.25, 0.15), {
      color: '#bae6fd',
      fontSize: 26,
    });
    setPooledLabel('porro_in', 'Input: Red Top / Blue Bottom', new THREE.Vector3(-2.5, 2.35, 0.15), {
      color: '#e2e8f0',
      fontSize: 23,
    });

    const devDeg = centerTrace?.finalMainDir
      ? radToDeg(Math.acos(clamp(incDir.dot(centerTrace.finalMainDir), -1, 1)))
      : 180;

    if (!anyTirFailed) {
      setPooledLabel('porro_out', '180° Return: Blue Top / Red Bottom (Swapped!)', new THREE.Vector3(-2.45, -2.55, 0.15), {
        color: '#fde68a',
        borderColor: 'rgba(251, 191, 36, 0.6)',
        fontSize: 23,
      });
      reflectanceText = '100% (2×TIR)';
      reflectanceTone = 'emerald';
      returnDevText = `${devDeg.toFixed(1)}°`;
      returnDevTone = 'emerald';
      badge = { text: '100% TIR · 180° Antiparallel', tone: 'good' };
      note =
        'Two 45° internal reflections reverse the beam by exactly 180.0° and swap Red (top) ↔ Blue (bottom) — binocular Porro pairs invert twice to erect the image!';
    } else {
      const failEv = !ev1?.tir ? ev1 : ev2;
      const rPct = ((failEv?.fresnelR ?? computeGlassToAirReflectance(nGlass, 45).R) * 100).toFixed(1);
      reflectanceText = `${rPct}% (Leak)`;
      reflectanceTone = 'rose';
      returnDevText = `${devDeg.toFixed(1)}° (Leak)`;
      returnDevTone = 'rose';
      badge =
        nGlass < SQRT2
          ? { text: 'TIR Failed (n < √2)!', tone: 'alert' }
          : { text: 'TIR Failed (θ < θc)!', tone: 'alert' };
      note =
        nGlass < SQRT2
          ? `n_g = ${nGlass.toFixed(2)} < √2 ≈ 1.414 makes θc = ${criticalDeg.toFixed(1)}° > 45° — TIR fails and the beam leaks out the prism!`
          : `Steep tilt α = ${incidentAngle}° pushes one 45° face below θc = ${criticalDeg.toFixed(1)}° — raise n_g (e.g. flint glass 1.75) to widen acceptance!`;
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 3: Corner-Cube / Bicycle Retroreflector (Two Orthogonal Mirrors)
  // ══════════════════════════════════════════════════════════════════
  else if (prismMode === 'retroreflector') {
    const m1 = makeMirrorSegment({
      id: 'M1',
      a: RETRO_CORNER,
      b: RETRO_M1_END,
      normal: new THREE.Vector3(-1 / SQRT2, -1 / SQRT2, 0),
      reflectivity: 0.99,
      label: 'Mirror 1',
    });
    const m2 = makeMirrorSegment({
      id: 'M2',
      a: RETRO_CORNER,
      b: RETRO_M2_END,
      normal: new THREE.Vector3(-1 / SQRT2, 1 / SQRT2, 0),
      reflectivity: 0.99,
      label: 'Mirror 2',
    });

    const launchDist = 5.0;
    const beamOffset = 0.65;
    const headlightCenter = new THREE.Vector3(RETRO_CORNER.x, RETRO_CORNER.y, 0).addScaledVector(incDir, -launchDist);
    state.retroHeadlight.position.copy(headlightCenter);
    state.retroHeadlight.rotation.z = alphaRad;
    state.retroHeadlight.userData.lensMat.color.set(lamHex);
    state.retroHeadlight.userData.haloMat.color.set(lamHex);

    const beamOrigin = headlightCenter.clone().addScaledVector(perpDir, beamOffset);
    const trace = traceOpticalRay({
      origin: beamOrigin,
      dir: incDir,
      colorHex: lamHex,
      mirrors: [m1, m2],
      maxExitLen: 5.5,
      bounds: { minX: -5.6, maxX: 5.6, minY: -3.7, maxY: 3.7 },
    });

    // Clip final returning ray neatly at the headlight receiver eye plane!
    if (trace.segments.length >= 3) {
      const lastSeg = trace.segments[trace.segments.length - 1];
      const receiverPt = headlightCenter.clone().addScaledVector(perpDir, -beamOffset);
      const tToEye = receiverPt.clone().sub(lastSeg.p1).dot(lastSeg.dir);
      if (tToEye > 0.3) {
        lastSeg.p2.copy(lastSeg.p1).addScaledVector(lastSeg.dir, tToEye);
      }
    }

    renderTracedRay(trace, 1.15);

    const ev1 = trace.events[0] || null;
    const ev2 = trace.events[1] || null;
    const th1 = ev1 ? ev1.theta1Deg : 45 - incidentAngle;
    const th2 = ev2 ? ev2.theta1Deg : 45 + incidentAngle;
    internalThetaDeg = th1;

    if (ev1) {
      drawDashedNormal(ev1.point, ev1.normal, 1.0, COLORS.normalColor);
      drawImpactDot(ev1.point, lamHex, 1.15);
      const incBack = ev1.incDir.clone().negate();
      drawAngleArc(
        ev1.point.x,
        ev1.point.y,
        0.54,
        Math.atan2(ev1.normal.y, ev1.normal.x),
        Math.atan2(incBack.y, incBack.x),
        0xfde047
      );
      setPooledLabel('retro_t1', `θ₁ = ${th1.toFixed(1)}°`, new THREE.Vector3(ev1.point.x + 1.05, ev1.point.y + 0.52, 0.15), {
        color: '#fde68a',
        borderColor: 'rgba(251, 191, 36, 0.55)',
      });
    }

    if (ev2) {
      drawDashedNormal(ev2.point, ev2.normal, 1.0, COLORS.normalColor);
      drawImpactDot(ev2.point, lamHex, 1.15);
      const incBack = ev2.incDir.clone().negate();
      drawAngleArc(
        ev2.point.x,
        ev2.point.y,
        0.54,
        Math.atan2(ev2.normal.y, ev2.normal.x),
        Math.atan2(incBack.y, incBack.x),
        0x34d399
      );
      setPooledLabel('retro_t2', `θ₂ = ${th2.toFixed(1)}°`, new THREE.Vector3(ev2.point.x + 1.05, ev2.point.y - 0.52, 0.15), {
        color: '#6ee7b7',
        borderColor: 'rgba(52, 211, 153, 0.55)',
      });
    }

    // Glowing receiver hit dot at the driver's eye
    const eyePt = headlightCenter.clone().addScaledVector(perpDir, -beamOffset);
    drawImpactDot(eyePt, COLORS.emerald, 1.1);

    setPooledLabel('retro_title', '90° Corner-Cube Retroreflector', new THREE.Vector3(1.1, 3.5, 0.15), {
      color: '#bae6fd',
      fontSize: 26,
    });
    setPooledLabel(
      'retro_proof',
      `θ₁ + θ₂ = ${th1.toFixed(0)}° + ${th2.toFixed(0)}° = 90° ⇒ 180.0° Return`,
      new THREE.Vector3(1.1, -3.5, 0.15),
      {
        color: '#6ee7b7',
        borderColor: 'rgba(52, 211, 153, 0.6)',
        fontSize: 23,
      }
    );
    setPooledLabel(
      'retro_headlight',
      `Headlight α = ${incidentAngle > 0 ? '+' : ''}${incidentAngle}°`,
      new THREE.Vector3(
        clamp(headlightCenter.x - 0.9, -4.6, 0.0),
        headlightCenter.y > 1.1 ? headlightCenter.y - 1.4 : headlightCenter.y + 1.3,
        0.15
      ),
      { color: '#e2e8f0', fontSize: 22 }
    );

    const devDeg = trace.finalMainDir
      ? radToDeg(Math.acos(clamp(incDir.dot(trace.finalMainDir), -1, 1)))
      : 180;

    reflectanceText = '98% (2×Mirror)';
    reflectanceTone = 'emerald';
    returnDevText = `${devDeg.toFixed(1)}°`;
    returnDevTone = 'emerald';
    badge = { text: '180° Retroreflection Locked!', tone: 'good' };
    note =
      `Sweep Beam Tilt from −30° to +30°: because M₁ ⊥ M₂ (90°), θ₁ + θ₂ = ${th1.toFixed(1)}° + ${th2.toFixed(1)}° = 90° ALWAYS returns the beam strictly 180.0° back to the headlight!`;
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 4: Prism vs Thick Plane Mirror (Ghost Image)
  // ══════════════════════════════════════════════════════════════════
  else if (prismMode === 'mirrorCompare') {
    // LEFT: Thick silvered plane mirror
    const mirrorSlab = makeOpticalPolygon({
      id: 'ThickMirror',
      vertices: COMPARE_MIRROR_VERTS,
      n: nGlass,
      emitFrontGhost: true,
      emitInternalGhost: true,
      faceSpecs: [
        { label: 'mirrorFront' },
        { label: 'mirrorSideBot' },
        { label: 'mirrorSilverBack', silvered: true, reflectivity: 0.94 },
        { label: 'mirrorSideTop' },
      ],
    });
    const leftScreen = { id: 'leftScreen', y: COMPARE_SCREEN_Y, xMin: -5.1, xMax: -0.65 };

    // RIGHT: Pure 45°-90°-45° TIR glass prism
    const rightPrism = makeOpticalPolygon({
      id: 'ComparePrism',
      vertices: COMPARE_PRISM_VERTS,
      n: nGlass,
      faceSpecs: [
        { label: 'bottomLeg' },
        { label: 'hypotenuse', isTirFace: true },
        { label: 'leftLeg' },
      ],
    });
    const rightScreen = { id: 'rightScreen', y: COMPARE_SCREEN_Y, xMin: 0.8, xMax: 5.3 };

    // Left laser aimed at front mirror face (-2.75, 1.25)
    const leftTarget = new THREE.Vector3(MIRROR_CENTER.x, MIRROR_CENTER.y, 0);
    const leftOrigin = leftTarget.clone().addScaledVector(incDir, -2.0);
    state.compareLeftLaser.position.copy(leftOrigin);
    state.compareLeftLaser.rotation.z = alphaRad;
    state.compareLeftLaser.userData.lensMat.color.set(lamHex);

    // Right laser aimed at prism left leg midpoint (2.1, 1.25)
    const rightTarget = new THREE.Vector3(2.1, 1.25, 0);
    const rightOrigin = rightTarget.clone().addScaledVector(incDir, -1.65);
    state.compareRightLaser.position.copy(rightOrigin);
    state.compareRightLaser.rotation.z = alphaRad;
    state.compareRightLaser.userData.lensMat.color.set(lamHex);

    const leftTrace = traceOpticalRay({
      origin: leftOrigin,
      dir: incDir,
      colorHex: lamHex,
      polygons: [mirrorSlab],
      screens: [leftScreen],
      maxExitLen: 4.5,
      bounds: { minX: -5.8, maxX: -0.45, minY: -3.4, maxY: 3.5 },
    });

    const rightTrace = traceOpticalRay({
      origin: rightOrigin,
      dir: incDir,
      colorHex: lamHex,
      polygons: [rightPrism],
      screens: [rightScreen],
      maxExitLen: 4.2,
      bounds: { minX: 0.1, maxX: 6.2, minY: -3.4, maxY: 3.7 },
    });

    renderTracedRay(leftTrace, 1.0);
    renderTracedRay(rightTrace, 1.05);

    anyTirFailed = rightTrace.tirFailed;
    state.compareMirrorMesh.userData.glassMat.ior = nGlass;
    updatePrismVisualState(state.comparePrismMesh, nGlass, anyTirFailed);

    // Left mirror entry Fresnel ghost percentage + impact dots
    const frontEv = leftTrace.events.find((e) => e.isEntry);
    const ghostPct = frontEv ? frontEv.fresnelR * 100 : 4.3;
    const silverEv = leftTrace.events.find((e) => e.isSilvered);
    if (frontEv) {
      drawDashedNormal(frontEv.point, frontEv.normal, 0.72, COLORS.normalColor, 0.75);
      drawImpactDot(frontEv.point, lamHex, 0.9);
    }
    if (silverEv) {
      drawImpactDot(silverEv.point, COLORS.mirrorSilver, 0.95);
    }

    // Left detector spots (Ghost #1 + Main + faint Ghost #2!)
    let ghostSpotX = null;
    let mainSpotX = null;
    let mainPct = 85;
    for (const hit of leftTrace.screenHits) {
      if (hit.kind === 'ghost') {
        ghostSpotX = hit.x;
        drawImpactDot(new THREE.Vector3(hit.x, hit.y + 0.04, 0), lamHex, 0.85, 0.45);
      } else if (hit.kind === 'main') {
        mainSpotX = hit.x;
        mainPct = hit.intensity * 100;
        drawImpactDot(new THREE.Vector3(hit.x, hit.y + 0.04, 0), lamHex, 1.35, 1.0);
      } else if (hit.kind === 'ghost2') {
        drawImpactDot(new THREE.Vector3(hit.x, hit.y + 0.04, 0), lamHex, 0.55, 0.25);
      }
    }

    // Right prism TIR event & detector spot
    const prismTirEv = rightTrace.primaryTirEvent;
    if (prismTirEv) {
      internalThetaDeg = prismTirEv.theta1Deg;
      drawDashedNormal(
        prismTirEv.point,
        prismTirEv.normal,
        0.85,
        prismTirEv.tir ? COLORS.normalColor : COLORS.normalWarn
      );
      drawImpactDot(prismTirEv.point, prismTirEv.tir ? lamHex : COLORS.tirFailEdge, prismTirEv.tir ? 1.1 : 1.3);

      const nIn = prismTirEv.normal.clone().negate();
      const incBack = prismTirEv.incDir.clone().negate();
      drawAngleArc(
        prismTirEv.point.x,
        prismTirEv.point.y,
        0.46,
        Math.atan2(nIn.y, nIn.x),
        Math.atan2(incBack.y, incBack.x),
        prismTirEv.tir ? 0xfde047 : COLORS.tirFailEdge
      );
    }

    for (const hit of rightTrace.screenHits) {
      const isStrong = hit.kind === 'main';
      drawImpactDot(
        new THREE.Vector3(hit.x, hit.y + 0.04, 0),
        lamHex,
        isStrong ? 1.45 : 0.78,
        isStrong ? 1.0 : 0.42
      );
    }

    // Side-by-side banner & diagnostic labels
    setPooledLabel('cmp_h_left', 'Thick Plane Mirror (Ghost Image)', new THREE.Vector3(-2.85, 3.35, 0.15), {
      color: '#fde68a',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      fontSize: 25,
    });
    setPooledLabel('cmp_h_right', '45°–90°–45° TIR Prism (Pure 100%)', new THREE.Vector3(3.0, 3.35, 0.15), {
      color: anyTirFailed ? '#fecdd3' : '#6ee7b7',
      borderColor: anyTirFailed ? 'rgba(251, 113, 133, 0.7)' : 'rgba(52, 211, 153, 0.55)',
      fontSize: 25,
    });

    if (ghostSpotX !== null) {
      setPooledLabel('cmp_ghost', `Ghost (${ghostPct.toFixed(1)}%)`, new THREE.Vector3(ghostSpotX - 0.85, -1.65, 0.15), {
        color: '#fda4af',
        borderColor: 'rgba(251, 113, 133, 0.55)',
        fontSize: 21,
      });
    }
    if (mainSpotX !== null) {
      setPooledLabel('cmp_main', `Main (${mainPct.toFixed(0)}%)`, new THREE.Vector3(mainSpotX + 0.92, -1.65, 0.15), {
        color: '#e2e8f0',
        fontSize: 21,
      });
    }
    setPooledLabel('cmp_scr_l', 'Double / Multiple Ghost Spots', new THREE.Vector3(-2.85, -3.15, 0.15), {
      color: '#fde68a',
      fontSize: 22,
    });

    const devDeg = rightTrace.finalMainDir
      ? radToDeg(Math.acos(clamp(incDir.dot(rightTrace.finalMainDir), -1, 1)))
      : 90;

    if (!anyTirFailed) {
      setPooledLabel('cmp_scr_r', 'Single Pure Beam · 100% TIR', new THREE.Vector3(3.15, -3.15, 0.15), {
        color: '#6ee7b7',
        borderColor: 'rgba(52, 211, 153, 0.6)',
        fontSize: 22,
      });
      reflectanceText = `100% vs ${mainPct.toFixed(0)}%`;
      reflectanceTone = 'emerald';
      returnDevText = `${devDeg.toFixed(1)}°`;
      returnDevTone = 'emerald';
      badge = { text: 'Pure 100% TIR vs Mirror Ghost', tone: 'good' };
      note =
        `Thick mirror creates a ${ghostPct.toFixed(1)}% front-surface ghost beside the ${mainPct.toFixed(0)}% back-silvered beam; the TIR prism yields ONE razor-sharp 100% pure beam with zero tarnishing!`;
    } else {
      const rPct = ((prismTirEv?.fresnelR ?? computeGlassToAirReflectance(nGlass, 45).R) * 100).toFixed(1);
      setPooledLabel('cmp_leak_r', `TIR Failed · Leaking! (${rPct}% R)`, new THREE.Vector3(4.35, 2.55, 0.15), {
        color: '#fecdd3',
        bg: 'rgba(136, 19, 55, 0.88)',
        borderColor: 'rgba(251, 113, 133, 0.85)',
        fontSize: 22,
      });
      setPooledLabel('cmp_scr_r', `Dim Partial Reflection (${rPct}%)`, new THREE.Vector3(3.15, -3.15, 0.15), {
        color: '#fda4af',
        borderColor: 'rgba(251, 113, 133, 0.7)',
        fontSize: 22,
      });
      reflectanceText = `${rPct}% (Leak)`;
      reflectanceTone = 'rose';
      returnDevText = `${devDeg.toFixed(1)}° (Leak)`;
      returnDevTone = 'rose';
      badge =
        nGlass < SQRT2
          ? { text: 'TIR Failed (n < √2)!', tone: 'alert' }
          : { text: 'TIR Failed (θ < θc)!', tone: 'alert' };
      note =
        nGlass < SQRT2
          ? `n_g = ${nGlass.toFixed(2)} < √2 ≈ 1.414 breaks TIR in the prism (θc = ${criticalDeg.toFixed(1)}° > 45°) — the ray leaks out the hypotenuse while the silvered mirror still reflects.`
          : `Beam tilt α = ${incidentAngle}° lowers prism internal θ = ${internalThetaDeg.toFixed(1)}° below θc = ${criticalDeg.toFixed(1)}°, causing prism leakage!`;
    }
  }

  // ── HUD Update ────────────────────────────────────────────────────
  state.ui.setHUD({
    formulaLatex: '\\sin\\theta_c = \\frac{1}{n_g} < \\sin 45^\\circ \\implies n_g > \\sqrt{2} \\approx 1.414',
    formulaText: 'sin θc = 1/n_g < sin 45° ⇒ n_g > √2 ≈ 1.414',
    badge,
    metrics: [
      { label: 'Mode', value: MODE_LABELS[prismMode] || prismMode, tone: 'accent' },
      { label: 'n_g', value: nGlass.toFixed(2), tone: nGlass >= SQRT2 ? 'accent' : 'rose' },
      { label: 'Critical θc', value: `${criticalDeg.toFixed(1)}°`, tone: criticalDeg < 45 ? 'emerald' : 'rose' },
      {
        label: 'Internal θ',
        value: `${internalThetaDeg.toFixed(1)}°`,
        tone: anyTirFailed ? 'rose' : 'amber',
      },
      { label: 'Reflectance', value: reflectanceText, tone: reflectanceTone },
      { label: 'Return Dev', value: returnDevText, tone: returnDevTone },
    ],
    note,
  });

  // ── Lab Graph Update ──────────────────────────────────────────────
  if (typeof state.ui.setGraph === 'function') {
    state.ui.setGraph(buildLabGraphSpec(nGlass, prismMode, internalThetaDeg, anyTirFailed));
  }
}

// ─── Module Export (src/main.js contract) ────────────────────────────
export default {
  id: 'tirPrisms',
  hideOpticalBench: true,
  sceneBackground: 0x07101f,
  title: 'TIR Prisms & Retroreflectors',
  shortTitle: 'TIR Prisms',
  formulaPreview: 'n_g > √2 ≈ 1.414',
  description:
    'Explore 45°–90°–45° total internal reflection prisms in periscopes, binocular Porro prisms, 90° corner-cube retroreflectors, and a side-by-side ghost-image comparison against a thick silvered plane mirror.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [1.6, 2.2, 13.8],
    target3D: [0.0, 0.0, 0.0],
    view2D: 'side',
    orthoHeight: 9.2,
    target2D: [0.0, 0.0, 0.0],
  },

  defaultParams: {
    prismMode: 'periscope90',
    nGlass: 1.52,
    incidentAngle: 0,
    wavelength: 532,
  },

  controls: [
    {
      key: 'prismMode',
      type: 'segmented',
      label: 'Optical Configuration',
      options: [
        { value: 'periscope90', label: '90° Periscope' },
        { value: 'porro180', label: '180° Porro' },
        { value: 'retroreflector', label: 'Retroreflector' },
        { value: 'mirrorCompare', label: 'Ghost vs TIR' },
      ],
    },
    {
      key: 'nGlass',
      type: 'range',
      label: 'Prism Index n_g',
      min: 1.25,
      max: 1.80,
      step: 0.01,
      decimals: 2,
      hint: 'Crown glass 1.52 → θc = 41.1° < 45° (TIR!) · Drop below 1.414 to watch TIR fail!',
    },
    {
      key: 'incidentAngle',
      type: 'range',
      label: 'Beam Tilt Angle',
      min: -30,
      max: 30,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Tilt beam to test prism TIR acceptance angle or corner-cube 180° retroreflection',
    },
    {
      key: 'wavelength',
      type: 'range',
      label: 'Wavelength λ',
      min: 380,
      max: 700,
      step: 5,
      unit: 'nm',
      decimals: 0,
      isWavelength: true,
    },
  ],

  init(sceneGroup, ui) {
    const root = new THREE.Group();
    root.name = 'tirPrismsRoot';

    // Subtle dark optical lab backdrop grid
    root.add(createBackdropGrid());

    // ── Mode 1 Group: 90° Prism Periscope ──
    const periscopeGroup = new THREE.Group();
    const periscopeP1Mesh = createGlassPrism3D(PERISCOPE_P1_VERTS, 0, [1]);
    const periscopeP2Mesh = createGlassPrism3D(PERISCOPE_P2_VERTS, 0, [1]);
    const periscopeEmitter = createObjectBarEmitter3D(0.48);
    periscopeGroup.add(periscopeP1Mesh, periscopeP2Mesh, periscopeEmitter);
    root.add(periscopeGroup);

    // ── Mode 2 Group: 180° Porro Prism ──
    const porroGroup = new THREE.Group();
    const porroPrismMesh = createGlassPrism3D(PORRO_VERTS, 1, [0, 1]);
    const porroEmitter = createObjectBarEmitter3D(0.48);
    porroGroup.add(porroPrismMesh, porroEmitter);
    root.add(porroGroup);

    // ── Mode 3 Group: Corner-Cube / Bicycle Retroreflector ──
    const retroGroup = new THREE.Group();
    const retroM1 = createCornerMirrorPanel3D(
      RETRO_CORNER,
      RETRO_M1_END,
      new THREE.Vector3(-1 / SQRT2, -1 / SQRT2, 0)
    );
    const retroM2 = createCornerMirrorPanel3D(
      RETRO_CORNER,
      RETRO_M2_END,
      new THREE.Vector3(-1 / SQRT2, 1 / SQRT2, 0)
    );
    // Crisp 90° right-angle square inside the corner vertex
    const cSz = 0.34;
    const u1 = new THREE.Vector2(-1 / SQRT2, 1 / SQRT2).multiplyScalar(cSz);
    const u2 = new THREE.Vector2(-1 / SQRT2, -1 / SQRT2).multiplyScalar(cSz);
    const retroSq = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(RETRO_CORNER.x + u1.x, RETRO_CORNER.y + u1.y, PRISM_DEPTH / 2 + 0.02),
        new THREE.Vector3(RETRO_CORNER.x + u1.x + u2.x, RETRO_CORNER.y + u1.y + u2.y, PRISM_DEPTH / 2 + 0.02),
        new THREE.Vector3(RETRO_CORNER.x + u2.x, RETRO_CORNER.y + u2.y, PRISM_DEPTH / 2 + 0.02),
      ]),
      new THREE.LineBasicMaterial({ color: COLORS.cyanGlow, transparent: true, opacity: 0.9 })
    );
    // Dashed headlight orbit guide arc (-35° to +35°)
    const arcPts = [];
    for (let deg = -35; deg <= 35; deg += 2.5) {
      const r = degToRad(deg);
      arcPts.push(new THREE.Vector3(RETRO_CORNER.x - 5.0 * Math.cos(r), RETRO_CORNER.y - 5.0 * Math.sin(r), -0.05));
    }
    const orbitArc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(arcPts),
      new THREE.LineDashedMaterial({ color: 0x475569, dashSize: 0.2, gapSize: 0.16, transparent: true, opacity: 0.55 })
    );
    orbitArc.computeLineDistances();

    const retroHeadlight = createLaserEmitter3D(true);
    retroGroup.add(retroM1, retroM2, retroSq, orbitArc, retroHeadlight);
    root.add(retroGroup);

    // ── Mode 4 Group: Ghost Image vs TIR Prism Comparison ──
    const compareGroup = new THREE.Group();
    const compareMirrorMesh = createThickMirror3D(COMPARE_MIRROR_VERTS);
    const comparePrismMesh = createGlassPrism3D(COMPARE_PRISM_VERTS, 0, [1]);
    const compareLeftLaser = createLaserEmitter3D(false);
    const compareRightLaser = createLaserEmitter3D(false);
    const compareLeftScreen = createDetectorPlate3D(-5.05, -0.7, COMPARE_SCREEN_Y);
    const compareRightScreen = createDetectorPlate3D(0.95, 5.15, COMPARE_SCREEN_Y);
    const dividerLine = createDashedLine(
      new THREE.Vector3(-0.35, -3.45, -0.1),
      new THREE.Vector3(-0.35, 3.45, -0.1),
      0x475569,
      0.22,
      0.16,
      0.6
    );
    compareGroup.add(
      compareMirrorMesh,
      comparePrismMesh,
      compareLeftLaser,
      compareRightLaser,
      compareLeftScreen,
      compareRightScreen,
      dividerLine
    );
    root.add(compareGroup);

    // ── Reusable Dynamic Pools (Zero per-drag GPU allocations) ──
    const rayPool = [];
    const arrowPool = [];
    const normalPool = [];
    const dotPool = [];
    const arcPool = [];

    for (let i = 0; i < 36; i += 1) {
      const r = createLaserRay(COLORS.cyanEdge, 0.036, 0.095);
      r.visible = false;
      root.add(r);
      rayPool.push(r);

      const a = createArrowhead();
      root.add(a);
      arrowPool.push(a);
    }

    for (let i = 0; i < 10; i += 1) {
      const n = createDashedLine(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(1, 0, 0),
        COLORS.normalColor,
        0.16,
        0.12,
        0.85
      );
      n.visible = false;
      root.add(n);
      normalPool.push(n);
    }

    for (let i = 0; i < 18; i += 1) {
      const d = createImpactDot();
      root.add(d);
      dotPool.push(d);
    }

    for (let i = 0; i < 6; i += 1) {
      const c = createAngleArcXY(24);
      root.add(c);
      arcPool.push(c);
    }

    const labelsGroup = new THREE.Group();
    root.add(labelsGroup);

    sceneGroup.add(root);

    state = {
      ui,
      root,
      periscopeGroup,
      periscopeP1Mesh,
      periscopeP2Mesh,
      periscopeEmitter,
      porroGroup,
      porroPrismMesh,
      porroEmitter,
      retroGroup,
      retroHeadlight,
      compareGroup,
      compareMirrorMesh,
      comparePrismMesh,
      compareLeftLaser,
      compareRightLaser,
      rayPool,
      arrowPool,
      normalPool,
      dotPool,
      arcPool,
      labelsGroup,
      labelCache: new Map(),
      rayIdx: 0,
      arrowIdx: 0,
      normalIdx: 0,
      dotIdx: 0,
      arcIdx: 0,
    };
  },

  update(params) {
    updateScene(params);
  },

  tick(elapsed) {
    if (!state) return;
    const pulse = 1 + 0.14 * Math.sin(elapsed * 4.4);
    for (let i = 0; i < state.dotIdx; i += 1) {
      const dot = state.dotPool[i];
      if (!dot.visible) continue;
      const base = dot.userData.baseScale || 1;
      dot.userData.halo.scale.setScalar(pulse);
      dot.scale.setScalar(base);
    }

    if (state.retroGroup.visible && state.retroHeadlight?.userData?.halo) {
      state.retroHeadlight.userData.halo.scale.setScalar(1 + 0.12 * Math.sin(elapsed * 3.6));
    }
  },

  dispose(sceneGroup) {
    if (!state) return;
    sceneGroup.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
