import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  thinLensEquation,
} from '../utils/opticsMath.js';

// ─── Coordinate Scaling ──────────────────────────────────────────────
const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
const X_SCALE = 0.36; // world units per cm horizontally
const Y_SCALE = 0.60; // world units per cm vertically

const X_MIN_CM = -34.0;
const X_MAX_CM = 34.0;
const Y_MIN_CM = -4.15;
const Y_MAX_CM = 6.2;
const IMAGE_CLIP_Y_CM = 5.4;
const BENCH_VIS_MAX_CM = 31.0;

const COLORS = Object.freeze({
  axis: 0x38bdf8,
  plane: 0x94a3b8,
  object: 0xfb7185,
  objectTop: 0xfde047,
  interReal: 0x22d3ee,
  interVirt: 0xfbbf24,
  finalReal: 0xfb923c,
  finalVirt: 0xa78bfa,
  ray1: 0x38bdf8, // Parallel -> L1 focus -> L2 (-> L3)
  ray2: 0xfbbf24, // Through L1 center -> L2 (-> L3)
  ray3: 0x34d399, // Through L1 near focus (or clean marginal fallback)
  convexFocus: 0x7dd3fc,
  concaveFocus: 0xc4b5fd,
  alphaArc: 0xfde047, // Incident angle α at Objective L₁
  betaArc: 0x34d399, // Emergent angle β at Eyepiece L₂
});

const ARC_SEGMENTS = 28;

const PRESETS = Object.freeze({
  telescope: { lensCount: 2, f1: 6.0, f2: 3.0, d12: 9.0, u1: 16.0 },
  microscope: { lensCount: 2, f1: 2.5, f2: 4.0, d12: 9.5, u1: 3.6 },
  galilean: { lensCount: 2, f1: 6.0, f2: -2.5, d12: 3.5, u1: 14.0 },
  terrestrial: { lensCount: 3, f1: 6.0, f2: 2.0, f3: 3.0, d12: 10.0, d23: 7.0, u1: 18.0 },
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M6.2 2.4C7.9 4.8 7.9 13.2 6.2 15.6C4.5 13.2 4.5 4.8 6.2 2.4Z" />
  <path d="M12.2 3.2C13.6 5.4 13.6 12.6 12.2 14.8C10.8 12.6 10.8 5.4 12.2 3.2Z" />
  <line x1="1.2" y1="6.4" x2="6.2" y2="6.4" stroke-opacity="0.9" />
  <line x1="6.2" y1="6.4" x2="12.2" y2="10.2" stroke-opacity="0.9" />
  <line x1="12.2" y1="10.2" x2="16.8" y2="8.8" stroke-opacity="0.9" />
  <line x1="1.2" y1="9" x2="16.8" y2="9" stroke-opacity="0.4" stroke-dasharray="1.5 1.5" />
</svg>`;

// ─── Scratch Vectors & Helpers ───────────────────────────────────────
const _up = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();

function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

function safeFocal(raw, fallback) {
  const n = Number(raw);
  const f = Number.isFinite(n) ? n : fallback;
  if (Math.abs(f) < 0.4) return f >= 0 ? 0.5 : -0.5;
  return clamp(f, -8, 10);
}

function toWorld(xCm, yCm, target = new THREE.Vector3()) {
  return target.set(xCm * X_SCALE, AXIS_Y + yCm * Y_SCALE, 0);
}

function clipRayToBox(x0, y0, dx, dy, minX, maxX, minY, maxY) {
  let tMax = Infinity;
  if (dx > 1e-8) tMax = Math.min(tMax, (maxX - x0) / dx);
  else if (dx < -1e-8) tMax = Math.min(tMax, (minX - x0) / dx);
  if (dy > 1e-8) tMax = Math.min(tMax, (maxY - y0) / dy);
  else if (dy < -1e-8) tMax = Math.min(tMax, (minY - y0) / dy);
  if (!Number.isFinite(tMax) || tMax < 0) return null;
  return { x: x0 + dx * tMax, y: y0 + dy * tMax, t: tMax };
}

function clampTargetToBox(x0, y0, tx, ty, minX, maxX, minY, maxY) {
  const dx = tx - x0;
  const dy = ty - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: x0, y: y0 };
  const hit = clipRayToBox(x0, y0, dx / dist, dy / dist, minX, maxX, minY, maxY);
  if (!hit || hit.t >= dist) return { x: tx, y: ty };
  return { x: hit.x, y: hit.y };
}

// ─── Multi-Lens Paraxial Solver ──────────────────────────────────────
function solveLensStep(f, u, ho, prevSlopeAtInf = null) {
  // Handle parallel incoming rays (previous image formed at infinity)
  if (!Number.isFinite(u)) {
    const hiInf = prevSlopeAtInf !== null ? -f * prevSlopeAtInf : 0;
    return {
      f,
      u: Infinity,
      v: f,
      M: NaN,
      hi: hiInf,
      isAtInfinity: false,
      isReal: f > 0,
      isVirtual: f < 0,
      isVirtualObj: false,
      imageType: f > 0 ? 'Real (at F)' : 'Virtual (at F)',
    };
  }

  // Handle degenerate case where object/virtual object sits directly on lens plane
  if (Math.abs(u) < 0.04) {
    return {
      f,
      u: 0,
      v: 0,
      M: 1,
      hi: ho,
      isAtInfinity: false,
      isReal: false,
      isVirtual: false,
      isVirtualObj: false,
      imageType: 'At Lens',
    };
  }

  const res = thinLensEquation(f, u, ho);
  const isVirtualObj = u < 0;
  let imageType = 'At ∞';
  if (!res.isAtInfinity) {
    imageType = res.isReal ? 'Real' : 'Virtual';
  }
  return { ...res, isVirtualObj, imageType };
}

/**
 * Solve full 2- or 3-lens cascade plus exact ABCD effective focal length.
 */
function solveSystem(f1, f2, f3, d12, d23, u1, ho, lensCount) {
  const s1 = solveLensStep(f1, u1, ho);

  // Incoming ray slope if image 1 is at infinity (parallel bundle leaving L1)
  const infSlope1 = s1.isAtInfinity ? -ho / f1 : null;
  const u2 = s1.isAtInfinity ? Infinity : d12 - s1.v;
  const s2 = solveLensStep(f2, u2, s1.isAtInfinity ? ho : s1.hi, infSlope1);

  const steps = [s1, s2];
  let mTotal = s1.isAtInfinity || s2.isAtInfinity ? Infinity : s1.M * s2.M;
  if (!Number.isFinite(s1.M) && Number.isFinite(s2.v)) {
    mTotal = NaN;
  }

  if (lensCount === 3) {
    const infSlope2 = s2.isAtInfinity ? (Number.isFinite(s1.hi) ? -s1.hi / f2 : 0) : null;
    const u3 = s2.isAtInfinity ? Infinity : d23 - s2.v;
    const s3 = solveLensStep(f3, u3, s2.isAtInfinity ? ho : s2.hi, infSlope2);
    steps.push(s3);
    if (s1.isAtInfinity || s2.isAtInfinity || s3.isAtInfinity) {
      mTotal = Infinity;
    } else if (Number.isFinite(s1.M) && Number.isFinite(s2.M) && Number.isFinite(s3.M)) {
      mTotal = s1.M * s2.M * s3.M;
    } else {
      mTotal = NaN;
    }
  }

  // Exact ABCD matrix for effective focal length: 1/f_eff = -C
  // Start with identity, left-multiply L1, T12, L2 (, T23, L3)
  let A = 1;
  let B = 0;
  let C = 0;
  let D = 1;
  const applyLens = (f) => {
    const invF = -1 / f;
    const nC = invF * A + C;
    const nD = invF * B + D;
    C = nC;
    D = nD;
  };
  const applyGap = (d) => {
    const nA = A + d * C;
    const nB = B + d * D;
    A = nA;
    B = nB;
  };

  applyLens(f1);
  applyGap(d12);
  applyLens(f2);
  if (lensCount === 3) {
    applyGap(d23);
    applyLens(f3);
  }
  const invFeff = -C;
  const fEff = Math.abs(invFeff) < 1e-3 ? Infinity : 1 / invFeff;

  return { steps, mTotal, fEff, invFeff, abcdD: D };
}

// ─── 3D Object & Visual Helpers ──────────────────────────────────────
/**
 * Glowing 3D illuminated letter 'F' lying in the YZ plane (perpendicular to the optical axis,
 * normal along +X). Includes subtle thickness along X so its vertical height and top tip
 * remain readable even from the 2D orthographic side camera (+Z).
 */
function createGlowingLetterFYZ(color, { isVirtual = false, topHighlight = COLORS.objectTop } = {}) {
  const outer = new THREE.Group();
  const glyph = new THREE.Group();
  outer.add(glyph);

  const coreMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.36 : 0.96,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.12 : 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const tipMat = new THREE.MeshBasicMaterial({
    color: topHighlight,
    transparent: true,
    opacity: isVirtual ? 0.7 : 1.0,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const outlineMat = isVirtual
    ? new THREE.LineBasicMaterial({ color: 0xddd6fe, transparent: true, opacity: 0.85 })
    : null;

  // Bars defined in normalized (z, y) coordinates inside the YZ plane, extruded along X
  const xThick = isVirtual ? 0.068 : 0.095;
  const bars = [
    // [centerZ, centerY, widthZ, heightY]
    [0.0, 0.5, 0.145, 1.0],     // vertical stem
    [0.24, 0.925, 0.62, 0.15],  // top bar extending along +Z
    [0.17, 0.51, 0.48, 0.132],  // middle bar extending along +Z
  ];

  for (const [cz, cy, wz, hy] of bars) {
    const geom = new THREE.BoxGeometry(xThick, hy, wz);
    const bar = new THREE.Mesh(geom, coreMat);
    bar.position.set(0, cy, cz);
    bar.renderOrder = isVirtual ? 11 : 13;
    glyph.add(bar);

    const hGeom = new THREE.BoxGeometry(xThick + 0.065, hy + 0.065, wz + 0.065);
    const halo = new THREE.Mesh(hGeom, haloMat);
    halo.position.set(0, cy, cz);
    halo.renderOrder = isVirtual ? 10 : 12;
    glyph.add(halo);

    if (outlineMat) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), outlineMat);
      edges.position.set(0, cy, cz);
      edges.renderOrder = 14;
      glyph.add(edges);
    }
  }

  // Bright top accent bar & corner sphere so upright vs inverted & lateral flip are unmistakable
  const topCap = new THREE.Mesh(
    new THREE.BoxGeometry(xThick + 0.03, 0.05, 0.64),
    tipMat
  );
  topCap.position.set(0, 1.0, 0.24);
  topCap.renderOrder = 14;
  glyph.add(topCap);

  const cornerDot = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), tipMat);
  cornerDot.position.set(0, 1.0, 0.0);
  cornerDot.renderOrder = 15;
  glyph.add(cornerDot);

  // Subtle base collar seated on optical axis
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.022, 10, 24),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isVirtual ? 0.62 : 0.92,
      toneMapped: false,
    })
  );
  baseRing.rotation.y = Math.PI / 2;
  baseRing.renderOrder = 13;
  outer.add(baseRing);

  const dashedGuide = isVirtual
    ? createDashedLine(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), color, 0.16, 0.11, 0.72)
    : null;
  if (dashedGuide) {
    dashedGuide.renderOrder = 12;
    outer.add(dashedGuide);
  }

  outer.setF = (xCm, heightCm, { flipLateral = false, clipped = false } = {}) => {
    const absHWorld = Math.abs(heightCm) * Y_SCALE;
    if (absHWorld < 0.045) {
      outer.visible = false;
      return;
    }
    outer.visible = true;
    const xW = xCm * X_SCALE;
    const signY = heightCm >= 0 ? 1 : -1;
    const signZ = flipLateral ? -1 : 1;
    const zScale = clamp(absHWorld, 0.38, 2.8);

    baseRing.position.set(xW, AXIS_Y, 0);
    glyph.position.set(xW, AXIS_Y, 0);
    glyph.scale.set(1, signY * absHWorld, signZ * zScale);

    topCap.visible = !clipped;
    cornerDot.visible = !clipped;

    if (dashedGuide) {
      _tmpA.set(xW, AXIS_Y, 0);
      _tmpB.set(xW, AXIS_Y + heightCm * Y_SCALE, 0);
      dashedGuide.setEndpoints(_tmpA, _tmpB);
    }
  };

  return outer;
}

/**
 * Subtle vertical arrow (solid or dashed) for intermediate images I1 and I2.
 */
function createIntermediateArrow(color) {
  const group = new THREE.Group();
  const stemGeom = new THREE.CylinderGeometry(0.026, 0.026, 1, 10);
  const stemMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.78,
    toneMapped: false,
  });
  const stem = new THREE.Mesh(stemGeom, stemMat);
  stem.renderOrder = 11;

  const headMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.88,
    toneMapped: false,
  });
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.2, 12), headMat);
  head.renderOrder = 12;

  const dashed = createDashedLine(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), color, 0.14, 0.1, 0.8);
  dashed.renderOrder = 11;

  const baseDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.052, 10, 10),
    headMat
  );
  baseDot.renderOrder = 12;

  group.add(stem, dashed, head, baseDot);

  group.setArrow = (xCm, heightCm, { isVirtual = false, newColor = null } = {}) => {
    const absHW = Math.abs(heightCm) * Y_SCALE;
    if (absHW < 0.06 || !Number.isFinite(xCm) || !Number.isFinite(heightCm)) {
      group.visible = false;
      return;
    }
    group.visible = true;
    if (newColor !== null) {
      stemMat.color.set(newColor);
      headMat.color.set(newColor);
      dashed.material.color.set(newColor);
    }

    const xW = xCm * X_SCALE;
    const sign = heightCm >= 0 ? 1 : -1;
    const tipY = AXIS_Y + sign * absHW;
    const headLen = Math.min(0.2, absHW * 0.48);
    const bodyLen = Math.max(0.02, absHW - headLen);

    baseDot.position.set(xW, AXIS_Y, 0);
    head.scale.set(1, headLen / 0.2, 1);
    head.position.set(xW, tipY - sign * headLen * 0.5, 0);
    head.rotation.z = sign >= 0 ? 0 : Math.PI;

    stem.visible = !isVirtual;
    dashed.visible = isVirtual;
    if (isVirtual) {
      _tmpA.set(xW, AXIS_Y, 0);
      _tmpB.set(xW, tipY - sign * headLen * 0.4, 0);
      dashed.setEndpoints(_tmpA, _tmpB);
    } else {
      stem.scale.set(1, bodyLen, 1);
      stem.position.set(xW, AXIS_Y + sign * bodyLen * 0.5, 0);
    }
  };

  return group;
}

function createDirCone(color) {
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.072, 0.19, 10),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, toneMapped: false })
  );
  cone.renderOrder = 14;
  return cone;
}

function placeDirCone(cone, p1, p2, frac = 0.52, minLen = 0.85) {
  _tmpDir.subVectors(p2, p1);
  const len = _tmpDir.length();
  if (len < minLen) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.position.copy(p1).addScaledVector(_tmpDir, frac);
  _tmpDir.normalize();
  cone.quaternion.setFromUnitVectors(_up, _tmpDir);
}

function createFocusDot(color) {
  const group = new THREE.Group();
  const sphereMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.94,
    toneMapped: false,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), sphereMat);
  sphere.renderOrder = 13;

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.25,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), haloMat);
  halo.renderOrder = 12;

  group.add(halo, sphere);
  group.setColor = (hex) => {
    sphereMat.color.set(hex);
    haloMat.color.set(hex);
  };
  return group;
}

/**
 * Subtle glowing XY-plane angle arc (filled additive wedge + crisp arc + twin halo arcs
 * + optional dashed horizontal reference line + crisp floating label) for α and β.
 */
function createAngleArcVisual(color, labelText, labelOptions = {}) {
  const group = new THREE.Group();
  group.visible = false;

  // Translucent glowing sector wedge (triangle fan)
  const wedgeGeom = new THREE.BufferGeometry();
  const wedgePos = new Float32Array(ARC_SEGMENTS * 3 * 3);
  wedgeGeom.setAttribute('position', new THREE.BufferAttribute(wedgePos, 3));
  const wedgeMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const wedgeMesh = new THREE.Mesh(wedgeGeom, wedgeMat);
  wedgeMesh.renderOrder = 14;
  wedgeMesh.frustumCulled = false;

  // Crisp glowing main arc + subtle inner/outer additive halo lines
  const makeArcLine = (opacity, additive) => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 1) * 3), 3)
    );
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const line = new THREE.Line(geom, mat);
    line.renderOrder = additive ? 15 : 16;
    line.frustumCulled = false;
    return line;
  };

  const arcMain = makeArcLine(0.96, false);
  const arcGlowInner = makeArcLine(0.36, true);
  const arcGlowOuter = makeArcLine(0.36, true);

  // Subtle glowing vertex dot
  const vertexDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.048, 10, 10),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    })
  );
  vertexDot.renderOrder = 16;

  // Optional subtle horizontal dashed reference line (used when β is anchored off-axis at L2)
  const refLine = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(1, 0, 0),
    color,
    0.16,
    0.11,
    0.58
  );
  refLine.renderOrder = 13;
  refLine.visible = false;

  const label = createTextSprite(labelText, {
    fontSize: 26,
    paddingX: 9,
    paddingY: 3,
    scale: 0.0078,
    fontWeight: '700',
    ...labelOptions,
  });
  label.renderOrder = 26;

  group.add(wedgeMesh, refLine, arcGlowInner, arcGlowOuter, arcMain, vertexDot, label);

  group.setArc = (
    cx,
    cy,
    radius,
    startAngle,
    endAngle,
    { showRefLine = false, refLen = 2.0, labelRadiusOffset = 0.44 } = {}
  ) => {
    const span = Math.abs(endAngle - startAngle);
    if (
      !Number.isFinite(cx) ||
      !Number.isFinite(cy) ||
      !Number.isFinite(radius) ||
      !Number.isFinite(startAngle) ||
      !Number.isFinite(endAngle) ||
      radius < 0.2 ||
      span < 0.015
    ) {
      group.visible = false;
      return;
    }

    group.visible = true;
    vertexDot.position.set(cx, cy, 0.02);

    const wAttr = wedgeGeom.attributes.position;
    const mAttr = arcMain.geometry.attributes.position;
    const iAttr = arcGlowInner.geometry.attributes.position;
    const oAttr = arcGlowOuter.geometry.attributes.position;
    const rIn = Math.max(0.05, radius - 0.026);
    const rOut = radius + 0.026;

    for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
      const t = i / ARC_SEGMENTS;
      const a = startAngle + (endAngle - startAngle) * t;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      mAttr.setXYZ(i, cx + ca * radius, cy + sa * radius, 0.022);
      iAttr.setXYZ(i, cx + ca * rIn, cy + sa * rIn, 0.016);
      oAttr.setXYZ(i, cx + ca * rOut, cy + sa * rOut, 0.016);

      if (i < ARC_SEGMENTS) {
        const aNext = startAngle + (endAngle - startAngle) * ((i + 1) / ARC_SEGMENTS);
        const base = i * 3;
        wAttr.setXYZ(base, cx, cy, 0.01);
        wAttr.setXYZ(base + 1, cx + ca * radius, cy + sa * radius, 0.01);
        wAttr.setXYZ(base + 2, cx + Math.cos(aNext) * radius, cy + Math.sin(aNext) * radius, 0.01);
      }
    }
    wAttr.needsUpdate = true;
    mAttr.needsUpdate = true;
    iAttr.needsUpdate = true;
    oAttr.needsUpdate = true;

    refLine.visible = showRefLine;
    if (showRefLine) {
      _tmpA.set(cx, cy, 0.012);
      _tmpB.set(cx + refLen, cy, 0.012);
      refLine.setEndpoints(_tmpA, _tmpB);
    }

    // Place floating label along angle bisector with small-angle clearance nudge
    const midAngle = 0.5 * (startAngle + endAngle);
    const labelR = radius + labelRadiusOffset;
    let lx = cx + Math.cos(midAngle) * labelR;
    let ly = cy + Math.sin(midAngle) * labelR;
    if (Math.abs(ly - cy) < 0.2) {
      const sideSign = Math.sin(endAngle) >= 0 ? 1 : -1;
      const edgeR = radius + 0.14;
      lx = cx + Math.cos(endAngle) * edgeR;
      ly = cy + sideSign * (Math.abs(Math.sin(endAngle)) * edgeR + 0.25);
    }
    label.position.set(lx, ly, 0.05);
  };

  return group;
}

function setDynamicSpriteText(sprite, text, options = {}) {
  if (sprite.userData.lastText === text) return;
  sprite.userData.lastText = text;

  const {
    fontSize = 26,
    color = '#e2e8f0',
    bg = 'rgba(10, 16, 28, 0.88)',
    borderColor = 'rgba(148, 163, 184, 0.45)',
    paddingX = 12,
    paddingY = 6,
    scale = 0.0086,
    fontWeight = '600',
  } = options;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${fontWeight} ${fontSize}px 'JetBrains Mono', monospace`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width + paddingX * 2);
  const h = Math.ceil(fontSize + paddingY * 2);
  canvas.width = Math.max(4, w);
  canvas.height = Math.max(4, h);

  const r = Math.min(11, h / 2);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, r);
  ctx.fill();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, r);
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);

  const newTex = new THREE.CanvasTexture(canvas);
  newTex.colorSpace = THREE.SRGBColorSpace;
  newTex.minFilter = THREE.LinearFilter;

  const oldTex = sprite.material.map;
  sprite.material.map = newTex;
  sprite.material.needsUpdate = true;
  if (oldTex) oldTex.dispose();

  sprite.scale.set(w * scale, h * scale, 1);
}

function fmtCm(val, digits = 2, showSign = false) {
  if (!Number.isFinite(val)) return '∞';
  const sign = showSign && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(digits)} cm`;
}

// ─── Module State ────────────────────────────────────────────────────
let state = null;

export default {
  id: 'multiLens',
  title: 'Multi-Lens System',
  shortTitle: 'Multi-Lens',
  formulaPreview: 'M = M₁·M₂(·M₃)',
  description:
    'Interactive 2- or 3-lens optical bench modeling Keplerian, Galilean & 3-lens terrestrial erecting telescopes, compound microscopes, virtual objects (u₂ < 0), angular magnification, and total magnification via paraxial ray transfer.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [1.0, 5.4, 18.8],
    target3D: [0.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'side',
    orthoHeight: 11.4,
    target2D: [0.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
  },
  defaultParams: {
    preset: 'telescope',
    lensCount: 2,
    f1: 6.0,
    f2: 3.0,
    f3: 3.5,
    d12: 9.0,
    d23: 6.5,
    u1: 14.0,
    ho: 1.5,
  },
  controls: [
    {
      key: 'preset',
      type: 'segmented',
      label: 'System Preset',
      options: [
        { label: 'Custom', value: 'custom' },
        { label: 'Telescope', value: 'telescope' },
        { label: 'Microscope', value: 'microscope' },
        { label: 'Galilean', value: 'galilean' },
        { label: 'Terrestrial (3L)', value: 'terrestrial' },
      ],
    },
    {
      key: 'lensCount',
      type: 'segmented',
      label: 'Number of Lenses',
      options: [
        { label: '2 Lenses', value: 2 },
        { label: '3 Lenses', value: 3 },
      ],
    },
    {
      key: 'f1',
      type: 'range',
      label: 'Lens 1 focal length f₁',
      min: -8,
      max: 10,
      step: 0.5,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'f2',
      type: 'range',
      label: 'Lens 2 focal length f₂',
      min: -8,
      max: 10,
      step: 0.5,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'd12',
      type: 'range',
      label: 'Separation d₁₂',
      min: 2.0,
      max: 16.0,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'f3',
      type: 'range',
      label: 'Lens 3 focal length f₃',
      min: -8,
      max: 10,
      step: 0.5,
      unit: 'cm',
      decimals: 1,
      enabledWhen: (p) => p.lensCount === 3,
    },
    {
      key: 'd23',
      type: 'range',
      label: 'Separation d₂₃',
      min: 2.0,
      max: 12.0,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
      enabledWhen: (p) => p.lensCount === 3,
    },
    {
      key: 'u1',
      type: 'range',
      label: 'Object distance u₁',
      min: 2.0,
      max: 20.0,
      step: 0.2,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'ho',
      type: 'range',
      label: 'Object height h_o',
      min: 0.6,
      max: 2.6,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'multiLensRoot';
    scene.add(root);

    // Load 3 pairs of convex & concave lens hardware meshes upfront
    const loaded = await Promise.all([
      loadAsset('convexLens'),
      loadAsset('concaveLens'),
      loadAsset('convexLens'),
      loadAsset('concaveLens'),
      loadAsset('convexLens'),
      loadAsset('concaveLens'),
    ]);

    const lensSlots = [];
    for (let i = 0; i < 3; i += 1) {
      const convex = loaded[i * 2];
      const concave = loaded[i * 2 + 1];
      root.add(convex, concave);

      const planeLine = createDashedLine(
        new THREE.Vector3(0, 0.2, 0),
        new THREE.Vector3(0, 5.2, 0),
        COLORS.plane,
        0.2,
        0.15,
        0.55
      );
      planeLine.renderOrder = 8;
      root.add(planeLine);

      const label = createTextSprite(`L${i + 1}`, {
        fontSize: 26,
        color: '#e2e8f0',
        bg: 'rgba(15, 23, 42, 0.86)',
        borderColor: 'rgba(125, 211, 252, 0.45)',
        paddingX: 10,
        paddingY: 5,
        scale: 0.0086,
      });
      root.add(label);

      const focusL = createFocusDot(COLORS.convexFocus);
      const focusR = createFocusDot(COLORS.convexFocus);
      root.add(focusL, focusR);

      lensSlots.push({ convex, concave, planeLine, label, focusL, focusR });
    }

    // Glowing optical axis
    const axisCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 24.4, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.axis,
        transparent: true,
        opacity: 0.72,
        toneMapped: false,
      })
    );
    axisCore.rotation.z = Math.PI / 2;
    axisCore.position.set(0, AXIS_Y, 0);
    axisCore.renderOrder = 7;
    root.add(axisCore);

    const axisHalo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 24.4, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.axis,
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    axisHalo.rotation.z = Math.PI / 2;
    axisHalo.position.set(0, AXIS_Y, 0);
    axisHalo.renderOrder = 6;
    root.add(axisHalo);

    // Separation bracket lines between lenses (drawn below optical axis)
    const sep12Line = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      0x64748b,
      0.16,
      0.12,
      0.7
    );
    const sep23Line = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      0x64748b,
      0.16,
      0.12,
      0.7
    );
    root.add(sep12Line, sep23Line);

    const sep12Label = createTextSprite('d₁₂', {
      fontSize: 24,
      color: '#cbd5e1',
      bg: 'rgba(10, 16, 28, 0.85)',
      borderColor: 'rgba(100, 116, 139, 0.45)',
      paddingX: 9,
      paddingY: 4,
      scale: 0.008,
    });
    const sep23Label = createTextSprite('d₂₃', {
      fontSize: 24,
      color: '#cbd5e1',
      bg: 'rgba(10, 16, 28, 0.85)',
      borderColor: 'rgba(100, 116, 139, 0.45)',
      paddingX: 9,
      paddingY: 4,
      scale: 0.008,
    });
    root.add(sep12Label, sep23Label);

    // Glowing YZ-plane 'F' object & final real/virtual images
    const objectF = createGlowingLetterFYZ(COLORS.object, {
      isVirtual: false,
      topHighlight: COLORS.objectTop,
    });
    const finalRealF = createGlowingLetterFYZ(COLORS.finalReal, {
      isVirtual: false,
      topHighlight: COLORS.objectTop,
    });
    const finalVirtualF = createGlowingLetterFYZ(COLORS.finalVirt, {
      isVirtual: true,
      topHighlight: 0xe9d5ff,
    });
    root.add(objectF, finalRealF, finalVirtualF);

    // Intermediate image arrows (I1 always used; I2 used in 3-lens mode)
    const inter1Arrow = createIntermediateArrow(COLORS.interReal);
    const inter2Arrow = createIntermediateArrow(COLORS.interReal);
    root.add(inter1Arrow, inter2Arrow);

    const labelObj = createTextSprite('Obj F', {
      fontSize: 24,
      color: '#fecdd3',
      bg: 'rgba(40, 10, 22, 0.84)',
      borderColor: 'rgba(251, 113, 133, 0.55)',
      paddingX: 10,
      paddingY: 4,
      scale: 0.0082,
    });
    const labelI1 = createTextSprite('I₁', {
      fontSize: 24,
      color: '#a5f3fc',
      bg: 'rgba(10, 28, 36, 0.84)',
      borderColor: 'rgba(34, 211, 238, 0.5)',
      paddingX: 9,
      paddingY: 4,
      scale: 0.008,
    });
    const labelI2 = createTextSprite('I₂', {
      fontSize: 24,
      color: '#a5f3fc',
      bg: 'rgba(10, 28, 36, 0.84)',
      borderColor: 'rgba(34, 211, 238, 0.5)',
      paddingX: 9,
      paddingY: 4,
      scale: 0.008,
    });
    const labelFinal = createTextSprite('Final Image', {
      fontSize: 24,
      color: '#fed7aa',
      bg: 'rgba(42, 18, 6, 0.86)',
      borderColor: 'rgba(251, 146, 60, 0.55)',
      paddingX: 10,
      paddingY: 4,
      scale: 0.0082,
    });
    const statusSprite = createTextSprite(' ', {
      fontSize: 24,
      color: '#fde68a',
      bg: 'rgba(30, 22, 8, 0.88)',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      paddingX: 12,
      paddingY: 5,
      scale: 0.0084,
    });
    statusSprite.visible = false;
    root.add(labelObj, labelI1, labelI2, labelFinal, statusSprite);

    // Final convergence dot & halo
    const convergeDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false })
    );
    convergeDot.renderOrder = 16;
    const convergeHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    convergeHalo.renderOrder = 15;
    const convergeGroup = new THREE.Group();
    convergeGroup.add(convergeHalo, convergeDot);
    root.add(convergeGroup);

    // 3 color-coded rays × up to 4 segments (Obj->L1, L1->L2, L2->L3/out, L3->out)
    // Plus 1 dashed virtual backward extension per ray & 1 direction cone per active ray
    const rayColors = [COLORS.ray1, COLORS.ray2, COLORS.ray3];
    const rays = rayColors.map((col) => {
      const segs = [];
      for (let s = 0; s < 4; s += 1) {
        const beam = createLaserRay(col, 0.025, 0.064);
        beam.userData.core.renderOrder = 12;
        beam.userData.halo.renderOrder = 11;
        beam.visible = false;
        root.add(beam);
        segs.push(beam);
      }
      const virt = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), col, 0.2, 0.14, 0.85);
      virt.renderOrder = 10;
      virt.visible = false;
      root.add(virt);

      const coneIn = createDirCone(col);
      const coneOut = createDirCone(col);
      root.add(coneIn, coneOut);

      return { segs, virt, coneIn, coneOut };
    });

    // Subtle glowing telescope angle arcs α (incident at L1) and β (emergent at L2)
    const alphaArc = createAngleArcVisual(COLORS.alphaArc, 'α', {
      color: '#fef08a',
      bg: 'rgba(40, 28, 6, 0.88)',
      borderColor: 'rgba(253, 224, 71, 0.65)',
    });
    const betaArc = createAngleArcVisual(COLORS.betaArc, 'β', {
      color: '#a7f3d0',
      bg: 'rgba(6, 36, 26, 0.88)',
      borderColor: 'rgba(52, 211, 153, 0.65)',
    });
    root.add(alphaArc, betaArc);

    state = {
      root,
      ui,
      lensSlots,
      sep12Line,
      sep23Line,
      sep12Label,
      sep23Label,
      objectF,
      finalRealF,
      finalVirtualF,
      inter1Arrow,
      inter2Arrow,
      labelObj,
      labelI1,
      labelI2,
      labelFinal,
      statusSprite,
      convergeGroup,
      convergeDot,
      convergeHalo,
      rays,
      alphaArc,
      betaArc,
      lastPreset: null,
      lastPresetFields: null,
      isApplyingPreset: false,
    };
  },

  update(params) {
    if (!state) return;

    // Detect preset button selection vs manual slider tweak without recursion
    const incomingPreset = params.preset || 'custom';
    if (state.lastPreset === null) {
      state.lastPreset = incomingPreset;
      state.lastPresetFields = {
        lensCount: Number(params.lensCount) === 3 ? 3 : 2,
        f1: Number(params.f1),
        f2: Number(params.f2),
        f3: Number(params.f3),
        d12: Number(params.d12),
        d23: Number(params.d23),
        u1: Number(params.u1),
      };
    } else if (!state.isApplyingPreset && incomingPreset !== state.lastPreset) {
      state.lastPreset = incomingPreset;
      const presetSpec = PRESETS[incomingPreset];
      if (presetSpec && typeof state.ui.setParams === 'function') {
        state.lastPresetFields = {
          lensCount: presetSpec.lensCount,
          f1: presetSpec.f1,
          f2: presetSpec.f2,
          f3: presetSpec.f3 !== undefined ? presetSpec.f3 : Number(params.f3),
          d12: presetSpec.d12,
          d23: presetSpec.d23 !== undefined ? presetSpec.d23 : Number(params.d23),
          u1: presetSpec.u1,
        };
        state.isApplyingPreset = true;
        state.ui.setParams({ ...presetSpec, preset: incomingPreset });
        state.isApplyingPreset = false;
        return;
      }
    } else if (
      !state.isApplyingPreset &&
      incomingPreset !== 'custom' &&
      state.lastPresetFields
    ) {
      const is3 = Number(params.lensCount) === 3;
      const changed =
        Number(params.lensCount) !== state.lastPresetFields.lensCount ||
        Math.abs(Number(params.f1) - state.lastPresetFields.f1) > 1e-3 ||
        Math.abs(Number(params.f2) - state.lastPresetFields.f2) > 1e-3 ||
        Math.abs(Number(params.d12) - state.lastPresetFields.d12) > 1e-3 ||
        Math.abs(Number(params.u1) - state.lastPresetFields.u1) > 1e-3 ||
        (is3 &&
          state.lastPresetFields.f3 !== undefined &&
          Math.abs(Number(params.f3) - state.lastPresetFields.f3) > 1e-3) ||
        (is3 &&
          state.lastPresetFields.d23 !== undefined &&
          Math.abs(Number(params.d23) - state.lastPresetFields.d23) > 1e-3);
      if (changed && typeof state.ui.setParams === 'function') {
        state.lastPreset = 'custom';
        state.isApplyingPreset = true;
        state.ui.setParams({ preset: 'custom' });
        state.isApplyingPreset = false;
        return;
      }
    }

    // Read & safely clamp parameters (guard |f| < 0.4 -> ±0.5)
    const lensCount = Number(params.lensCount) === 3 ? 3 : 2;
    const f1 = safeFocal(params.f1, 6.0);
    const f2 = safeFocal(params.f2, 3.0);
    const f3 = safeFocal(params.f3, 3.5);
    const d12 = clamp(Number(params.d12) || 9.0, 2.0, 16.0);
    const d23 = clamp(Number(params.d23) || 6.5, 2.0, 12.0);
    const u1 = clamp(Number(params.u1) || 14.0, 2.0, 20.0);
    const ho = clamp(Number(params.ho) || 1.5, 0.6, 2.6);

    state.lastPresetFields = {
      lensCount,
      f1: Number(params.f1),
      f2: Number(params.f2),
      f3: Number(params.f3),
      d12: Number(params.d12),
      d23: Number(params.d23),
      u1: Number(params.u1),
    };

    // Lens world positions matching requested bench framing
    const x1W = lensCount === 2 ? -4.0 : -5.2;
    const x2W = x1W + d12 * X_SCALE;
    const x3W = x2W + d23 * X_SCALE;
    const xObjW = x1W - u1 * X_SCALE;

    const lensXsCm = lensCount === 2 ? [x1W / X_SCALE, x2W / X_SCALE] : [x1W / X_SCALE, x2W / X_SCALE, x3W / X_SCALE];
    const focals = lensCount === 2 ? [f1, f2] : [f1, f2, f3];
    const xObjCm = xObjW / X_SCALE;

    // 1. Position lenses, focal dots & labels
    for (let i = 0; i < 3; i += 1) {
      const slot = state.lensSlots[i];
      const active = i < lensCount;
      slot.convex.visible = false;
      slot.concave.visible = false;
      slot.planeLine.visible = active;
      slot.label.visible = active;
      slot.focusL.visible = active;
      slot.focusR.visible = active;
      if (!active) continue;

      const f = focals[i];
      const xW = lensXsCm[i] * X_SCALE;
      const isConvex = f > 0;
      const mesh = isConvex ? slot.convex : slot.concave;
      mesh.visible = true;
      mesh.position.set(xW, 0, 0);

      const fColor = isConvex ? COLORS.convexFocus : COLORS.concaveFocus;
      slot.focusL.setColor(fColor);
      slot.focusR.setColor(fColor);
      slot.focusL.position.set(xW - Math.abs(f) * X_SCALE, AXIS_Y, 0);
      slot.focusR.position.set(xW + Math.abs(f) * X_SCALE, AXIS_Y, 0);

      setDynamicSpriteText(
        slot.label,
        `L${i + 1} (f=${f > 0 ? '+' : ''}${f.toFixed(1)})`,
        {
          color: isConvex ? '#bae6fd' : '#ddd6fe',
          bg: 'rgba(15, 23, 42, 0.86)',
          borderColor: isConvex ? 'rgba(125, 211, 252, 0.45)' : 'rgba(196, 181, 253, 0.45)',
          paddingX: 9,
          paddingY: 4,
          scale: 0.0076,
        }
      );
      slot.label.position.set(xW, AXIS_Y + 2.22, 0);
    }

    // Separation brackets under the rail
    const bracketY = AXIS_Y - 1.98;
    state.sep12Line.setEndpoints(
      _tmpA.set(x1W, bracketY, 0),
      _tmpB.set(x2W, bracketY, 0)
    );
    state.sep12Label.position.set((x1W + x2W) * 0.5, bracketY - 0.25, 0);
    setDynamicSpriteText(state.sep12Label, `d₁₂=${d12.toFixed(1)}`, {
      color: '#cbd5e1',
      bg: 'rgba(10, 16, 28, 0.88)',
      borderColor: 'rgba(100, 116, 139, 0.45)',
      paddingX: 8,
      paddingY: 3,
      scale: 0.0074,
    });

    state.sep23Line.visible = lensCount === 3;
    state.sep23Label.visible = lensCount === 3;
    if (lensCount === 3) {
      state.sep23Line.setEndpoints(
        _tmpA.set(x2W, bracketY, 0),
        _tmpB.set(x3W, bracketY, 0)
      );
      state.sep23Label.position.set((x2W + x3W) * 0.5, bracketY - 0.25, 0);
      setDynamicSpriteText(state.sep23Label, `d₂₃=${d23.toFixed(1)}`, {
        color: '#cbd5e1',
        bg: 'rgba(10, 16, 28, 0.88)',
        borderColor: 'rgba(100, 116, 139, 0.45)',
        paddingX: 8,
        paddingY: 3,
        scale: 0.0074,
      });
    }

    // 2. Solve multi-lens imaging cascade
    const sys = solveSystem(f1, f2, f3, d12, d23, u1, ho, lensCount);
    const { steps, mTotal, fEff } = sys;
    const s1 = steps[0];
    const s2 = steps[1];
    const finalStep = steps[lensCount - 1];
    const isAfocal2 = lensCount === 2 && Math.abs(d12 - (f1 + f2)) < 0.35;
    const isTelescope2 =
      lensCount === 2 &&
      (Math.abs(d12 - (f1 + f2)) < 0.8 ||
        incomingPreset === 'telescope' ||
        incomingPreset === 'galilean');
    const mAng = -f1 / f2;

    // 3. Object glowing 'F' in YZ plane
    state.objectF.setF(xObjCm, ho, { flipLateral: false, clipped: false });
    state.labelObj.position.set(clamp(xObjW, -11.8, 10.5), AXIS_Y + ho * Y_SCALE + 0.36, 0);

    // 4. Trace 3 color-coded paraxial rays seamlessly across ALL 2 or 3 lens planes
    const raySlopes0 = [
      0, // Ray 1: parallel to optical axis
      -ho / u1, // Ray 2: straight through optical center of L1
    ];

    // Ray 3: through near focus of L1 when clean, otherwise well-spaced marginal ray
    const nearFocalL1 = Math.abs(u1 - f1) < 0.35;
    const yHit3L1 = nearFocalL1 ? NaN : (-f1 * ho) / (u1 - f1);
    if (!nearFocalL1 && Number.isFinite(yHit3L1) && Math.abs(yHit3L1) <= 3.6) {
      raySlopes0.push((yHit3L1 - ho) / u1);
    } else {
      // Marginal ray aimed cleanly at lower side of L1 aperture (still meets exact image!)
      const yAlt = clamp(-0.55 * ho, -2.2, 2.2);
      raySlopes0.push((yAlt - ho) / u1);
    }

    const lensMinYs = lensXsCm.map(() => AXIS_Y - 1.75);
    const lensMaxYs = lensXsCm.map(() => AXIS_Y + 1.75);

    const lastLensIdx = lensCount - 1;
    const xLastLensCm = lensXsCm[lastLensIdx];
    const xFinalCm = finalStep.isAtInfinity ? NaN : xLastLensCm + finalStep.v;
    const hFinal = finalStep.hi;

    let ray2HitL2Y = 0;
    let ray2SlopeOut = 0;
    let ray2EndWorld = null;

    for (let rIdx = 0; rIdx < 3; rIdx += 1) {
      const rayObj = state.rays[rIdx];
      for (const seg of rayObj.segs) seg.visible = false;
      rayObj.virt.visible = false;
      rayObj.coneIn.visible = false;
      rayObj.coneOut.visible = false;

      let xCur = xObjCm;
      let yCur = ho;
      let slope = raySlopes0[rIdx];
      let lastHitY = yCur;
      let lastSlopeOut = slope;

      // Step through each lens plane with exact paraxial transfer: slope' = slope - y_hit / f_k
      for (let k = 0; k < lensCount; k += 1) {
        const xLens = lensXsCm[k];
        const yNext = yCur + slope * (xLens - xCur);
        const pA = toWorld(xCur, yCur, new THREE.Vector3());
        const pB = toWorld(xLens, yNext, new THREE.Vector3());

        // Clamp drawn segment vertically if extreme slope shoots far beyond diagram
        const segEnd = clampTargetToBox(xCur, yCur, xLens, yNext, X_MIN_CM, X_MAX_CM, Y_MIN_CM - 0.8, Y_MAX_CM + 0.8);
        const pBDraw = toWorld(segEnd.x, segEnd.y, new THREE.Vector3());

        if (Math.abs(yNext) <= 18) {
          rayObj.segs[k].setEndpoints(pA, pBDraw);
          if (k === 0) placeDirCone(rayObj.coneIn, pA, pBDraw, 0.5, 0.8);
        }

        lensMinYs[k] = Math.min(lensMinYs[k], clamp(pB.y, 0.2, 6.2));
        lensMaxYs[k] = Math.max(lensMaxYs[k], clamp(pB.y, 0.2, 6.2));

        // Deflect at lens k
        slope = slope - yNext / focals[k];
        xCur = xLens;
        yCur = yNext;
        lastHitY = yNext;
        lastSlopeOut = slope;
      }

      // Final outgoing segment from last lens to diagram boundary
      const norm = Math.hypot(1, lastSlopeOut);
      const outHit = clipRayToBox(
        xLastLensCm,
        lastHitY,
        1 / norm,
        lastSlopeOut / norm,
        X_MIN_CM,
        X_MAX_CM,
        Y_MIN_CM,
        Y_MAX_CM
      );
      if (outHit && Math.abs(lastHitY) <= 18) {
        const pStart = toWorld(xLastLensCm, lastHitY, new THREE.Vector3());
        const pEnd = toWorld(outHit.x, outHit.y, new THREE.Vector3());
        rayObj.segs[lensCount].setEndpoints(pStart, pEnd);
        placeDirCone(rayObj.coneOut, pStart, pEnd, 0.5, 0.85);
        if (rIdx === 1) {
          ray2HitL2Y = lastHitY;
          ray2SlopeOut = lastSlopeOut;
          ray2EndWorld = pEnd;
        }
      } else if (rIdx === 1) {
        ray2HitL2Y = lastHitY;
        ray2SlopeOut = lastSlopeOut;
      }

      // Dashed backward virtual extensions when final image is virtual (v_final < 0)
      if (!finalStep.isAtInfinity && finalStep.v < -0.05 && Number.isFinite(xFinalCm) && Math.abs(lastHitY) <= 14) {
        const targetH = Number.isFinite(hFinal) ? hFinal : lastHitY - lastSlopeOut * (xLastLensCm - xFinalCm);
        const backEnd = clampTargetToBox(
          xLastLensCm,
          lastHitY,
          xFinalCm,
          targetH,
          X_MIN_CM,
          X_MAX_CM,
          Y_MIN_CM,
          Y_MAX_CM
        );
        rayObj.virt.visible = true;
        rayObj.virt.setEndpoints(
          toWorld(xLastLensCm, lastHitY, _tmpA),
          toWorld(backEnd.x, backEnd.y, _tmpB)
        );
      }
    }

    // 4b. Telescope Angular Magnification angle arcs α (at Objective L₁) & β (at Eyepiece L₂)
    if (isTelescope2) {
      // α: incident angle of central chief ray (Ray 2) at Objective L₁ optical center
      const thetaAlphaEnd = Math.atan2(ho * Y_SCALE, -u1 * X_SCALE);
      const rAlpha = clamp(u1 * X_SCALE * 0.42, 0.55, 2.2);
      state.alphaArc.setArc(x1W, AXIS_Y, rAlpha, Math.PI, thetaAlphaEnd, {
        showRefLine: false,
        labelRadiusOffset: 0.46,
      });

      // β: emergent angle of Ray 2 leaving Eyepiece L₂ (at real exit pupil on axis when clear, else at L₂ with horizontal reference)
      const thetaBeta = Math.atan2(ray2SlopeOut * Y_SCALE, X_SCALE);
      const dxExitCm = Math.abs(ray2SlopeOut) > 1e-4 ? -ray2HitL2Y / ray2SlopeOut : NaN;
      const xExitCm = lensXsCm[1] + dxExitCm;
      const useOnAxisExitPupil =
        Number.isFinite(dxExitCm) && dxExitCm > 0.5 && xExitCm < X_MAX_CM - 6.0;

      if (useOnAxisExitPupil) {
        const bx = xExitCm * X_SCALE;
        const by = AXIS_Y;
        const availLen = ray2EndWorld ? Math.hypot(ray2EndWorld.x - bx, ray2EndWorld.y - by) : 4.0;
        const rBeta = clamp(availLen * 0.44, 0.65, 1.9);
        state.betaArc.setArc(bx, by, rBeta, 0, thetaBeta, {
          showRefLine: false,
          labelRadiusOffset: 0.44,
        });
      } else if (
        ray2EndWorld &&
        ray2HitL2Y >= Y_MIN_CM + 0.4 &&
        ray2HitL2Y <= Y_MAX_CM - 0.4
      ) {
        const bx = x2W;
        const by = AXIS_Y + ray2HitL2Y * Y_SCALE;
        const availLen = Math.hypot(ray2EndWorld.x - bx, ray2EndWorld.y - by);
        const rBeta = clamp(availLen * 0.44, 0.65, 1.85);
        state.betaArc.setArc(bx, by, rBeta, 0, thetaBeta, {
          showRefLine: true,
          refLen: rBeta + 0.55,
          labelRadiusOffset: 0.44,
        });
      } else {
        state.betaArc.visible = false;
      }
    } else {
      state.alphaArc.visible = false;
      state.betaArc.visible = false;
    }

    // Adjust principal plane dashed heights to span active ray hits cleanly
    for (let k = 0; k < lensCount; k += 1) {
      const xW = lensXsCm[k] * X_SCALE;
      state.lensSlots[k].planeLine.setEndpoints(
        _tmpA.set(xW, Math.max(0.12, lensMinYs[k] - 0.35), 0),
        _tmpB.set(xW, Math.min(6.3, lensMaxYs[k] + 0.35), 0)
      );
    }

    // 5. Intermediate images (I1, and I2 when lensCount === 3)
    const showI1 = !s1.isAtInfinity && Number.isFinite(s1.v) && Number.isFinite(s1.hi);
    const xI1Cm = lensXsCm[0] + s1.v;
    if (showI1 && Math.abs(xI1Cm) <= BENCH_VIS_MAX_CM) {
      const clipH1 = clamp(s1.hi, -IMAGE_CLIP_Y_CM, IMAGE_CLIP_Y_CM);
      const isVirtI1 = s1.v < 0 || (lensCount >= 2 && s1.v > d12);
      const colI1 = s1.v > d12 ? COLORS.interVirt : s1.isReal ? COLORS.interReal : COLORS.interVirt;
      state.inter1Arrow.setArrow(xI1Cm, clipH1, { isVirtual: isVirtI1, newColor: colI1 });
      state.labelI1.visible = true;
      state.labelI1.position.set(
        xI1Cm * X_SCALE,
        AXIS_Y + clipH1 * Y_SCALE + (clipH1 >= 0 ? 0.28 : -0.28),
        0
      );
      setDynamicSpriteText(state.labelI1, s1.v > d12 ? 'I₁ (virt obj)' : 'I₁', {
        color: s1.v > d12 ? '#fde68a' : '#a5f3fc',
        bg: s1.v > d12 ? 'rgba(32, 22, 6, 0.86)' : 'rgba(10, 28, 36, 0.84)',
        borderColor: s1.v > d12 ? 'rgba(251, 191, 36, 0.5)' : 'rgba(34, 211, 238, 0.5)',
        paddingX: 8,
        paddingY: 3,
        scale: 0.0074,
      });
    } else {
      state.inter1Arrow.visible = false;
      state.labelI1.visible = false;
    }

    const showI2 =
      lensCount === 3 && !s2.isAtInfinity && Number.isFinite(s2.v) && Number.isFinite(s2.hi);
    const xI2Cm = lensXsCm[1] + s2.v;
    if (showI2 && Math.abs(xI2Cm) <= BENCH_VIS_MAX_CM) {
      const clipH2 = clamp(s2.hi, -IMAGE_CLIP_Y_CM, IMAGE_CLIP_Y_CM);
      const isVirtI2 = s2.v < 0 || s2.v > d23;
      const colI2 = s2.v > d23 ? COLORS.interVirt : s2.isReal ? COLORS.interReal : COLORS.interVirt;
      state.inter2Arrow.setArrow(xI2Cm, clipH2, { isVirtual: isVirtI2, newColor: colI2 });
      state.labelI2.visible = true;
      state.labelI2.position.set(
        xI2Cm * X_SCALE,
        AXIS_Y + clipH2 * Y_SCALE + (clipH2 >= 0 ? 0.28 : -0.28),
        0
      );
    } else {
      state.inter2Arrow.visible = false;
      state.labelI2.visible = false;
    }

    // 6. Final glowing 'F' image in YZ plane & convergence marker
    state.finalRealF.visible = false;
    state.finalVirtualF.visible = false;
    state.labelFinal.visible = false;
    state.convergeGroup.visible = false;
    state.statusSprite.visible = false;

    const isFinalReal = !finalStep.isAtInfinity && finalStep.isReal;
    const isFinalVirt = !finalStep.isAtInfinity && finalStep.isVirtual;
    const finalMIsNeg = Number.isFinite(mTotal) ? mTotal < 0 : hFinal < 0;

    if (finalStep.isAtInfinity || !Number.isFinite(xFinalCm)) {
      setDynamicSpriteText(state.statusSprite, 'Final Image at ∞ (parallel rays)', {
        color: '#fde68a',
        bg: 'rgba(30, 22, 8, 0.9)',
        borderColor: 'rgba(251, 191, 36, 0.55)',
      });
      state.statusSprite.visible = true;
      state.statusSprite.position.set(6.0, AXIS_Y + 0.95, 0);
    } else if (Math.abs(xFinalCm) > BENCH_VIS_MAX_CM) {
      const side = xFinalCm > 0 ? 1 : -1;
      setDynamicSpriteText(
        state.statusSprite,
        `${side > 0 ? 'I →' : '← I'} v_f = ${finalStep.v > 0 ? '+' : ''}${finalStep.v.toFixed(1)} cm (off-scale)`,
        {
          color: isFinalReal ? '#fed7aa' : '#ddd6fe',
          bg: isFinalReal ? 'rgba(42, 18, 6, 0.9)' : 'rgba(24, 14, 48, 0.9)',
          borderColor: isFinalReal ? 'rgba(251, 146, 60, 0.55)' : 'rgba(167, 139, 250, 0.55)',
        }
      );
      state.statusSprite.visible = true;
      state.statusSprite.position.set(side * 6.8, AXIS_Y + (hFinal >= 0 ? 1.0 : -1.0), 0);
    } else {
      const clippedY = Math.abs(hFinal) > IMAGE_CLIP_Y_CM;
      const drawH = clippedY ? Math.sign(hFinal) * IMAGE_CLIP_Y_CM : hFinal;
      const targetF = isFinalReal ? state.finalRealF : state.finalVirtualF;
      // Lateral flip when inverted (physical image rotation (y, z) = M_tot*(y_o, z_o))
      const flipLateral = finalMIsNeg;
      targetF.setF(xFinalCm, drawH, { flipLateral, clipped: clippedY });

      const tipYW = AXIS_Y + drawH * Y_SCALE;
      const xFinalW = xFinalCm * X_SCALE;
      state.labelFinal.visible = true;
      state.labelFinal.position.set(xFinalW, tipYW + (drawH >= 0 ? 0.36 : -0.36), 0);
      setDynamicSpriteText(
        state.labelFinal,
        `${isFinalReal ? 'Real' : 'Virtual'} Final`,
        {
          color: isFinalReal ? '#fed7aa' : '#ddd6fe',
          bg: isFinalReal ? 'rgba(42, 18, 6, 0.86)' : 'rgba(24, 14, 48, 0.86)',
          borderColor: isFinalReal ? 'rgba(251, 146, 60, 0.55)' : 'rgba(167, 139, 250, 0.55)',
          paddingX: 10,
          paddingY: 4,
          scale: 0.008,
        }
      );

      if (!clippedY) {
        state.convergeGroup.visible = true;
        state.convergeGroup.position.set(xFinalW, tipYW, 0);
        const dotCol = isFinalReal ? COLORS.finalReal : COLORS.finalVirt;
        state.convergeDot.material.color.set(dotCol);
        state.convergeHalo.material.color.set(dotCol);
      } else {
        setDynamicSpriteText(
          state.statusSprite,
          `h_f = ${hFinal > 0 ? '+' : ''}${hFinal.toFixed(1)} cm (tall)`,
          {
            color: isFinalReal ? '#fed7aa' : '#ddd6fe',
            bg: isFinalReal ? 'rgba(42, 18, 6, 0.9)' : 'rgba(24, 14, 48, 0.9)',
            borderColor: isFinalReal ? 'rgba(251, 146, 60, 0.55)' : 'rgba(167, 139, 250, 0.55)',
          }
        );
        state.statusSprite.visible = true;
        state.statusSprite.position.set(xFinalW, tipYW + (drawH >= 0 ? 0.72 : -0.72), 0);
      }
    }

    // 7. HUD Readout
    const hasVirtualObj2 = Number.isFinite(s2.u) && s2.u < 0;
    let badge;
    if (isAfocal2) {
      badge = { text: 'Afocal (Telescope)', tone: 'good' };
    } else if (hasVirtualObj2) {
      badge = { text: 'Virtual Object u₂<0', tone: 'warn' };
    } else if (isFinalReal) {
      badge = { text: 'Real Final', tone: 'good' };
    } else {
      badge = { text: 'Virtual Final', tone: 'info' };
    }

    const formulaLatex = isTelescope2
      ? '\\frac{1}{f_i} = \\frac{1}{u_i} + \\frac{1}{v_i}, \\quad M_{\\text{ang}} = \\frac{\\beta}{\\alpha} = -\\frac{f_1}{f_2}'
      : '\\frac{1}{f_i} = \\frac{1}{u_i} + \\frac{1}{v_i}, \\quad M_{\\text{tot}} = M_1 M_2' +
        (lensCount === 3 ? ' M_3' : '');

    const mAngDecimals = Math.abs(mAng * 10 - Math.round(mAng * 10)) < 0.005 ? 1 : 2;
    const mAngStr = `${mAng > 0 ? '+' : ''}${mAng.toFixed(mAngDecimals)}×`;

    let note =
      'Paraxial ray transfer: slope′ = slope − y/fᵢ at each lens plane. All 3 rays converge at the final image even when intermediate images are virtual.';
    if (isAfocal2) {
      note = `Afocal ${f2 < 0 ? 'Galilean' : 'Keplerian'} telescope (d₁₂ ≈ f₁ + f₂ = ${(f1 + f2).toFixed(1)} cm): parallel light in → parallel light out; angular magnification M_ang = β/α = −f₁/f₂ = ${mAngStr} (${mAng < 0 ? 'inverted' : 'upright'}).`;
    } else if (isTelescope2) {
      note = `Near-afocal ${f2 < 0 ? 'Galilean' : 'Keplerian'} telescope (d₁₂ = ${d12.toFixed(1)} cm vs f₁ + f₂ = ${(f1 + f2).toFixed(1)} cm): angular magnification M_ang = β/α = −f₁/f₂ = ${mAngStr} (${mAng < 0 ? 'inverted' : 'upright'}).`;
    } else if (lensCount === 3 && (incomingPreset === 'terrestrial' || !Number.isFinite(fEff))) {
      const mAng3 = Number.isFinite(sys.abcdD) ? sys.abcdD : f1 / f3;
      const mAng3Str = `${mAng3 > 0 ? '+' : ''}${mAng3.toFixed(1)}×`;
      note = `Terrestrial erecting telescope (3 lenses): L₁ forms inverted real I₁, erecting lens L₂ flips it upright (I₂), and eyepiece L₃ magnifies the upright image (afocal M_ang = ${mAng3Str}).`;
    } else if (hasVirtualObj2) {
      note = `I₁ forms behind Lens 2, creating a virtual object (u₂ = ${s2.u.toFixed(2)} cm < 0) for L₂ before forming the final image.`;
    } else if (finalStep.isAtInfinity) {
      note = 'Final image lies at infinity (outgoing rays are parallel).';
    }

    const finalImgText = finalStep.isAtInfinity
      ? 'At ∞'
      : `${isFinalReal ? 'Real' : 'Virtual'} · ${finalMIsNeg ? 'Inv' : 'Upr'}`;

    const hudMetrics = [
      {
        label: 'v₁',
        value: fmtCm(s1.v, 2, true),
        tone: s1.isAtInfinity ? 'amber' : s1.isReal ? 'emerald' : 'accent',
      },
      {
        label: 'u₂',
        value: fmtCm(s2.u, 2, true),
        tone: hasVirtualObj2 ? 'amber' : '',
      },
      {
        label: 'v_final',
        value: fmtCm(finalStep.v, 2, true),
        tone: finalStep.isAtInfinity ? 'amber' : isFinalReal ? 'amber' : 'accent',
      },
      {
        label: 'M_total',
        value: Number.isFinite(mTotal) ? `${mTotal > 0 ? '+' : ''}${mTotal.toFixed(2)}×` : '∞',
        tone: !Number.isFinite(mTotal) ? 'amber' : Math.abs(mTotal) > 1 ? 'emerald' : '',
      },
      {
        label: 'f_eff',
        value: Number.isFinite(fEff) ? fmtCm(fEff, 2, true) : '∞ (afocal)',
        tone: !Number.isFinite(fEff) ? 'emerald' : 'accent',
      },
    ];

    if (isTelescope2) {
      hudMetrics.push({
        label: 'M_ang = −f₁/f₂',
        value: `${mAngStr} (${mAng < 0 ? 'Inv' : 'Upr'})`,
        tone: 'emerald',
      });
    }

    hudMetrics.push({
      label: 'Final Image',
      value: finalImgText,
      tone: finalStep.isAtInfinity ? 'amber' : isFinalReal ? 'emerald' : 'accent',
    });

    state.ui.setHUD({
      formulaLatex,
      formulaText: isTelescope2
        ? '1/fᵢ = 1/uᵢ + 1/vᵢ,   M_ang = β/α = −f₁/f₂'
        : `1/fᵢ = 1/uᵢ + 1/vᵢ,   M_tot = M₁·M₂${lensCount === 3 ? '·M₃' : ''}`,
      badge,
      metrics: hudMetrics,
      note,
    });

    // 8. Lab Graph: |M_total| vs Lens Separation d₁₂ + step-by-step table
    if (typeof state.ui.setGraph === 'function') {
      const mClip = 10.0;
      const curvePts = [];
      const samples = 140;
      for (let i = 0; i <= samples; i += 1) {
        const dTest = 2.0 + (14.0 * i) / samples;
        const r = solveSystem(f1, f2, f3, dTest, d23, u1, ho, lensCount);
        const absM = Math.abs(r.mTotal);
        if (!Number.isFinite(absM) || absM > mClip * 1.15) {
          curvePts.push({ x: dTest, y: NaN });
        } else {
          curvePts.push({ x: dTest, y: Math.min(absM, mClip) });
        }
      }

      const dSum = f1 + f2;
      const guides = [];
      if (dSum >= 2.0 && dSum <= 16.0) {
        guides.push({
          x: dSum,
          color: 'rgba(52, 211, 153, 0.72)',
          dash: [4, 3],
          label: `f₁+f₂ (${dSum.toFixed(1)})`,
        });
      }

      const tableRows = steps.map((st, idx) => {
        const isVirtObj = Number.isFinite(st.u) && st.u < 0;
        const imgTone = st.isAtInfinity ? 'amber' : st.isReal ? 'emerald' : 'accent';
        return [
          `L${idx + 1}`,
          `${st.f > 0 ? '+' : ''}${st.f.toFixed(1)}`,
          Number.isFinite(st.u) ? { text: `${st.u > 0 ? '+' : ''}${st.u.toFixed(2)}`, tone: isVirtObj ? 'amber' : '' } : '∞',
          Number.isFinite(st.v) ? `${st.v > 0 ? '+' : ''}${st.v.toFixed(2)}` : '∞',
          Number.isFinite(st.M) ? `${st.M > 0 ? '+' : ''}${st.M.toFixed(2)}×` : '—',
          { text: st.imageType, tone: imgTone },
        ];
      });

      const curAbsM = Math.abs(mTotal);
      state.ui.setGraph({
        title: '|M_total| vs Lens Separation d₁₂',
        subtitle: `Vertical guide at d₁₂ = f₁ + f₂ = ${dSum.toFixed(1)} cm${lensCount === 3 ? ` · d₂₃ = ${d23.toFixed(1)} cm` : ''}`,
        xLabel: 'Lens separation d₁₂ (cm)',
        yLabel: '|M_total| (×)',
        xMin: 2.0,
        xMax: 16.0,
        yMin: 0,
        yMax: mClip,
        xTicks: 7,
        yTicks: 5,
        formatX: (val) => val.toFixed(0),
        formatY: (val) => val.toFixed(0),
        guides,
        series: [
          {
            points: curvePts,
            color: '#38bdf8',
            width: 2.0,
            breakOnJump: 4.5,
          },
        ],
        currentPoint:
          Number.isFinite(curAbsM) && curAbsM <= mClip
            ? { x: d12, y: curAbsM, color: isAfocal2 ? '#34d399' : '#fb923c' }
            : null,
        badgeText: Number.isFinite(mTotal)
          ? `|M| = ${curAbsM.toFixed(2)}× @ d₁₂ = ${d12.toFixed(1)} cm`
          : 'M → ∞',
        table: {
          title: 'Step-by-Step Lens Imaging',
          headers: ['Lens', 'f (cm)', 'u (cm)', 'v (cm)', 'M', 'Image'],
          rows: tableRows,
        },
      });
    }
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
