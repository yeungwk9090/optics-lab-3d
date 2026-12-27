import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  cauchyIndex,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  prismAngles,
  radToDeg,
  snellRefract,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const PRISM_HEIGHT = 3.8; // Altitude from apex to base in XZ plane
const PRISM_DEPTH = 1.9; // Extruded vertical height along Y
const INCIDENT_LEN = 3.2; // Distance from laser aperture to left-face entry midpoint
const EMERGENT_LEN = 5.6; // Length of emergent beam (mono mode / fallback)
const SPECTRAL_COUNT = 23;
const ARC_SEGMENTS = 32;

// Curved viewing screen geometry for white-light dispersion spectrum
const SCREEN_CENTER_X = 0.25;
const SCREEN_CENTER_Z = 0.1;
const SCREEN_RADIUS = 5.85;
const SCREEN_ANGLE_MIN = degToRad(-38); // Measured from +X toward +Z (toward -Z = higher/red)
const SCREEN_ANGLE_MAX = degToRad(68); // Toward +Z = lower/violet
const SCREEN_HEIGHT = 2.0;
const SCREEN_CANVAS_W = 1024;
const SCREEN_CANVAS_H = 192;

// ─── Module-Scoped Scene State ───────────────────────────────────────
let root = null;
let uiBridge = null;
let laser = null;

// Dynamic prism geometry & pedestal stage
let prismGroup = null;
let prismMesh = null;
let prismGlassMat = null;
let prismEdges = null;
let prismEdgesMat = null;
let stageMesh = null;
let stageMat = null;
let stageEdges = null;
let stageEdgesMat = null;
let currentApexDeg = null;

// Surrounding medium visual cue (shown when n1 > 1.02)
let mediumGroup = null;
let mediumPadMat = null;
let mediumBorderMat = null;
let mediumLabel = null;

// Monochromatic mode beams & guides
let monoGroup = null;
let incidentRay = null;
let entryReflectRay = null;
let internalRay = null;
let emergentRay = null;
let internalBounceRay = null;
let secondExitRay = null;

// Dashed surface normals & deviation extensions
let leftNormalLine = null;
let rightNormalLine = null;
let baseNormalLine = null;
let undeviatedLine = null;
let backExtLine = null;

// Angle arcs & labels
let i1Arc = null;
let r1Arc = null;
let i2Arc = null;
let deltaArc = null;
let apexArc = null;

let i1Label = null;
let i2Label = null;
let deltaLabel = null;
let apexLabel = null;

// Hit markers
let entryDot = null;
let entryGlow = null;
let exitDot = null;
let exitGlow = null;

// White-light dispersion group
let whiteGroup = null;
let whiteIncidentRay = null;
let whiteInternalRays = [];
let whiteEmergentRays = [];
let whiteBounceRays = [];
let whiteInternalFanMesh = null;
let whiteExternalFanMesh = null;
let whiteSpectralSamples = [];

// Curved viewing screen
let screenGroup = null;
let screenCanvas = null;
let screenCtx = null;
let screenTexture = null;

// Reusable temp vectors
const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();

// ─── Geometry & Math Helpers ─────────────────────────────────────────
function getPrismGeometryParams(apexDeg) {
  const A = degToRad(apexDeg);
  const halfA = A / 2;
  const halfBase = PRISM_HEIGHT * Math.tan(halfA);
  const zApex = -PRISM_HEIGHT * 0.52;
  const zBase = PRISM_HEIGHT * 0.48;
  const zMid = (zApex + zBase) / 2;

  return {
    A,
    halfA,
    halfBase,
    zApex,
    zBase,
    entryX: -halfBase / 2,
    entryZ: zMid,
    // Outward unit normals in XZ
    nLeftX: -Math.cos(halfA),
    nLeftZ: -Math.sin(halfA),
    nRightX: Math.cos(halfA),
    nRightZ: -Math.sin(halfA),
    nBaseX: 0,
    nBaseZ: 1,
    pTop: { x: 0, z: zApex },
    pLeft: { x: -halfBase, z: zBase },
    pRight: { x: halfBase, z: zBase },
  };
}

/**
 * Intersect a 2D ray (ox, oz) + t*(dx, dz) inside the prism against the right face and base face.
 */
function intersectInsidePrism(ox, oz, dx, dz, geom, skipFace = '') {
  let best = { t: Infinity, face: 'none', x: ox, z: oz };

  // Right face: passing through (0, zApex) with outward normal (nRightX, nRightZ)
  if (skipFace !== 'right') {
    const denomR = dx * geom.nRightX + dz * geom.nRightZ;
    if (denomR > 1e-6) {
      const tR = ((0 - ox) * geom.nRightX + (geom.zApex - oz) * geom.nRightZ) / denomR;
      if (tR > 1e-4 && tR < best.t) {
        const hx = ox + dx * tR;
        const hz = oz + dz * tR;
        if (hz >= geom.zApex - 1e-3 && hz <= geom.zBase + 1e-3) {
          best = { t: tR, face: 'right', x: hx, z: hz };
        }
      }
    }
  }

  // Base face: z = zBase, outward normal (0, 1)
  if (skipFace !== 'base' && dz > 1e-6) {
    const tB = (geom.zBase - oz) / dz;
    if (tB > 1e-4 && tB < best.t) {
      const hx = ox + dx * tB;
      if (hx >= -geom.halfBase - 1e-3 && hx <= geom.halfBase + 1e-3) {
        best = { t: tB, face: 'base', x: hx, z: geom.zBase };
      }
    }
  }

  // Left face: passing through (0, zApex) with outward normal (nLeftX, nLeftZ)
  if (skipFace !== 'left') {
    const denomL = dx * geom.nLeftX + dz * geom.nLeftZ;
    if (denomL > 1e-6) {
      const tL = ((0 - ox) * geom.nLeftX + (geom.zApex - oz) * geom.nLeftZ) / denomL;
      if (tL > 1e-4 && tL < best.t) {
        const hx = ox + dx * tL;
        const hz = oz + dz * tL;
        if (hz >= geom.zApex - 1e-3 && hz <= geom.zBase + 1e-3) {
          best = { t: tL, face: 'left', x: hx, z: hz };
        }
      }
    }
  }

  return best;
}

/**
 * Intersect a 2D ray (ox, oz) + t*(dx, dz) with the curved viewing screen cylinder arc.
 * Returns `{ hit, t, x, z, angle, u }` where u ∈ [0, 1] maps along the arc texture.
 */
function intersectViewingScreen(ox, oz, dx, dz) {
  const rx = ox - SCREEN_CENTER_X;
  const rz = oz - SCREEN_CENTER_Z;
  const a = dx * dx + dz * dz;
  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - SCREEN_RADIUS * SCREEN_RADIUS;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return { hit: false };

  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const t = t1 > 1e-3 ? t1 : t2 > 1e-3 ? t2 : -1;
  if (t <= 0) return { hit: false };

  const x = ox + dx * t;
  const z = oz + dz * t;
  const angle = Math.atan2(z - SCREEN_CENTER_Z, x - SCREEN_CENTER_X);
  if (angle < SCREEN_ANGLE_MIN || angle > SCREEN_ANGLE_MAX) {
    return { hit: false, t, x, z, angle };
  }
  const u = (angle - SCREEN_ANGLE_MIN) / (SCREEN_ANGLE_MAX - SCREEN_ANGLE_MIN);
  return { hit: true, t, x, z, angle, u };
}

/**
 * Trace a single wavelength ray through the prism in 2D XZ space.
 */
function tracePrismRay(apexDeg, i1Deg, n1, n2Eff) {
  const geom = getPrismGeometryParams(apexDeg);
  const halfA = geom.halfA;
  const i1 = degToRad(i1Deg);

  // Incident ray comes from lower-left at angle i1 below left-face outward normal
  const dIncX = Math.cos(halfA - i1);
  const dIncZ = Math.sin(halfA - i1);

  const pAngles = prismAngles(apexDeg, i1Deg, n1, n2Eff);

  if (pAngles.tirAtEntry) {
    // Reflect off left face back into medium 1
    const dot = dIncX * geom.nLeftX + dIncZ * geom.nLeftZ;
    return {
      geom,
      dIncX,
      dIncZ,
      tirAtEntry: true,
      tirAtExit: false,
      hitFace: 'entry',
      dReflX: dIncX - 2 * dot * geom.nLeftX,
      dReflZ: dIncZ - 2 * dot * geom.nLeftZ,
      pAngles,
    };
  }

  // Exact Fresnel reflection at left face for visual realism
  const entrySnell = snellRefract(
    new THREE.Vector3(dIncX, 0, dIncZ),
    new THREE.Vector3(geom.nLeftX, 0, geom.nLeftZ),
    n1,
    n2Eff
  );
  const dIntX = entrySnell.refracted.x;
  const dIntZ = entrySnell.refracted.z;

  const hit = intersectInsidePrism(geom.entryX, geom.entryZ, dIntX, dIntZ, geom, 'left');

  if (hit.face === 'right') {
    const r2 = Math.asin(
      Math.max(-1, Math.min(1, dIntX * geom.nRightX + dIntZ * geom.nRightZ))
    );
    const sinI2 = (n2Eff / n1) * Math.sin(geom.A - pAngles.r1);
    const isTIR = pAngles.tirAtExit || Math.abs(sinI2) >= 1 - 1e-7;

    if (isTIR) {
      // Reflect internally off the right face down toward the base
      const dotR = dIntX * geom.nRightX + dIntZ * geom.nRightZ;
      const dBounceX = dIntX - 2 * dotR * geom.nRightX;
      const dBounceZ = dIntZ - 2 * dotR * geom.nRightZ;
      const hit2 = intersectInsidePrism(hit.x, hit.z, dBounceX, dBounceZ, geom, 'right');

      let dSecondExit = null;
      let secondExitTIR = false;
      if (hit2.face !== 'none') {
        const norm2 =
          hit2.face === 'base'
            ? new THREE.Vector3(0, 0, -1)
            : new THREE.Vector3(-geom.nLeftX, 0, -geom.nLeftZ);
        const s2 = snellRefract(new THREE.Vector3(dBounceX, 0, dBounceZ), norm2, n2Eff, n1);
        if (s2.tir) {
          secondExitTIR = true;
          dSecondExit = s2.reflected;
        } else {
          dSecondExit = s2.refracted;
        }
      }

      return {
        geom,
        dIncX,
        dIncZ,
        dReflX: entrySnell.reflected.x,
        dReflZ: entrySnell.reflected.z,
        fresnelEntryR: entrySnell.fresnelR,
        dIntX,
        dIntZ,
        hitFace: 'right',
        exitX: hit.x,
        exitZ: hit.z,
        tirAtEntry: false,
        tirAtExit: true,
        r1: pAngles.r1,
        r2,
        i2: null,
        deviation: null,
        dBounceX,
        dBounceZ,
        bounceHit: hit2,
        dSecondExit,
        secondExitTIR,
        pAngles,
      };
    }

    // Standard refraction out of right face (exact signed angle handles narrow apex cleanly)
    const rightSnell = snellRefract(
      new THREE.Vector3(dIntX, 0, dIntZ),
      new THREE.Vector3(-geom.nRightX, 0, -geom.nRightZ),
      n2Eff,
      n1
    );
    const dExitX = rightSnell.refracted.x;
    const dExitZ = rightSnell.refracted.z;
    const signedI2 = Math.asin(Math.max(-1, Math.min(1, sinI2)));
    const deviation = i1 + signedI2 - geom.A;

    return {
      geom,
      dIncX,
      dIncZ,
      dReflX: entrySnell.reflected.x,
      dReflZ: entrySnell.reflected.z,
      fresnelEntryR: entrySnell.fresnelR,
      dIntX,
      dIntZ,
      hitFace: 'right',
      exitX: hit.x,
      exitZ: hit.z,
      tirAtEntry: false,
      tirAtExit: false,
      r1: pAngles.r1,
      r2: geom.A - pAngles.r1,
      i2: signedI2,
      deviation,
      dExitX,
      dExitZ,
      pAngles,
    };
  }

  // Hit the base face directly (low i1 with large apex angle A)
  if (hit.face === 'base') {
    const baseSnell = snellRefract(
      new THREE.Vector3(dIntX, 0, dIntZ),
      new THREE.Vector3(0, 0, -1),
      n2Eff,
      n1
    );
    if (baseSnell.tir) {
      const hit2 = intersectInsidePrism(
        hit.x,
        hit.z,
        baseSnell.reflected.x,
        baseSnell.reflected.z,
        geom,
        'base'
      );
      return {
        geom,
        dIncX,
        dIncZ,
        dReflX: entrySnell.reflected.x,
        dReflZ: entrySnell.reflected.z,
        fresnelEntryR: entrySnell.fresnelR,
        dIntX,
        dIntZ,
        hitFace: 'base',
        exitX: hit.x,
        exitZ: hit.z,
        tirAtEntry: false,
        tirAtExit: true,
        r1: pAngles.r1,
        r2: null,
        i2: null,
        deviation: null,
        dBounceX: baseSnell.reflected.x,
        dBounceZ: baseSnell.reflected.z,
        bounceHit: hit2,
        dSecondExit: null,
        secondExitTIR: false,
        pAngles,
      };
    }
    const devRad = Math.atan2(
      dIncX * baseSnell.refracted.z - dIncZ * baseSnell.refracted.x,
      dIncX * baseSnell.refracted.x + dIncZ * baseSnell.refracted.z
    );
    return {
      geom,
      dIncX,
      dIncZ,
      dReflX: entrySnell.reflected.x,
      dReflZ: entrySnell.reflected.z,
      fresnelEntryR: entrySnell.fresnelR,
      dIntX,
      dIntZ,
      hitFace: 'base',
      exitX: hit.x,
      exitZ: hit.z,
      tirAtEntry: false,
      tirAtExit: false,
      r1: pAngles.r1,
      r2: baseSnell.theta1,
      i2: baseSnell.theta2,
      deviation: devRad,
      dExitX: baseSnell.refracted.x,
      dExitZ: baseSnell.refracted.z,
      pAngles,
    };
  }

  return {
    geom,
    dIncX,
    dIncZ,
    tirAtEntry: false,
    tirAtExit: true,
    hitFace: 'none',
    pAngles,
  };
}

// ─── Procedural Visual Builders ──────────────────────────────────────
function createSolidLine(pointCount, color = 0x38bdf8, opacity = 0.85) {
  const positions = new Float32Array(pointCount * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.renderOrder = 15;
  return line;
}

function shortestAngleDelta(aStart, aEnd) {
  let diff = aEnd - aStart;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function updateArcXZ(line, cx, y, cz, radius, angleStart, angleEnd, color = null) {
  const attr = line.geometry.attributes.position;
  const count = attr.count;
  const delta = shortestAngleDelta(angleStart, angleEnd);
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const a = angleStart + delta * t;
    attr.setXYZ(i, cx + Math.cos(a) * radius, y, cz + Math.sin(a) * radius);
  }
  attr.needsUpdate = true;
  if (color !== null) line.material.color.set(color);
}

function updateSpriteLabel(parent, currentSprite, text, options, position) {
  if (
    currentSprite &&
    currentSprite.userData.labelText === text &&
    currentSprite.userData.labelColor === (options.color || '')
  ) {
    currentSprite.position.copy(position);
    return currentSprite;
  }

  if (currentSprite) {
    parent.remove(currentSprite);
    if (currentSprite.material?.map) currentSprite.material.map.dispose();
    if (currentSprite.material) currentSprite.material.dispose();
  }

  const sprite = createTextSprite(text, options);
  sprite.userData.labelText = text;
  sprite.userData.labelColor = options.color || '';
  sprite.position.copy(position);
  parent.add(sprite);
  return sprite;
}

function createHitMarker(coreRadius = 0.08, glowRadius = 0.2) {
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    })
  );
  core.renderOrder = 18;

  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(glowRadius, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  glow.renderOrder = 17;
  return { core, glow };
}

function buildPedestalBase(axisY) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.48,
    metalness: 0.72,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.35,
    metalness: 0.85,
  });
  const rodMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.26,
    metalness: 0.92,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a950,
    roughness: 0.28,
    metalness: 0.92,
  });

  const stageTopY = axisY - PRISM_DEPTH / 2;

  // Heavy circular turntable foot resting on y = 0
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.32, 0.2, 32), baseMat);
  foot.position.y = 0.1;
  foot.receiveShadow = true;
  foot.castShadow = true;
  g.add(foot);

  // Brass leveling screws around foot
  for (let i = 0; i < 3; i += 1) {
    const a = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12), brassMat);
    screw.position.set(Math.cos(a) * 1.05, 0.24, Math.sin(a) * 1.05);
    g.add(screw);
  }

  // Post holder cylinder
  const holderH = Math.min(0.75, (stageTopY - 0.2) * 0.58);
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, holderH, 20), railMat);
  holder.position.y = 0.2 + holderH / 2;
  holder.castShadow = true;
  g.add(holder);

  // Stainless steel central rod reaching the prism stage plate
  const rodLen = Math.max(0.2, stageTopY - 0.12 - 0.2);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, rodLen, 20), rodMat);
  rod.position.y = 0.2 + rodLen / 2;
  g.add(rod);

  return g;
}

function buildPrismShape(apexDeg, expand = 0) {
  const { halfBase, zApex, zBase } = getPrismGeometryParams(apexDeg);
  const shape = new THREE.Shape();
  if (expand === 0) {
    // Counter-clockwise in (sx, sy); rotateX(+PI/2) maps (sx, sy) -> (sx, z = sy)
    shape.moveTo(0, zApex);
    shape.lineTo(halfBase, zBase);
    shape.lineTo(-halfBase, zBase);
    shape.closePath();
  } else {
    const halfA = degToRad(apexDeg) / 2;
    const apexShift = expand / Math.sin(halfA);
    const sideShift = expand * (1 / Math.tan((Math.PI / 2 - halfA) / 2));
    shape.moveTo(0, zApex - apexShift);
    shape.lineTo(halfBase + sideShift, zBase + expand);
    shape.lineTo(-halfBase - sideShift, zBase + expand);
    shape.closePath();
  }
  return shape;
}

function rebuildPrismGeometry(apexDeg) {
  if (currentApexDeg === apexDeg && prismMesh) return;
  currentApexDeg = apexDeg;

  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

  // Dispose old geometries before swapping
  if (prismMesh) {
    prismGroup.remove(prismMesh);
    prismMesh.geometry.dispose();
  }
  if (prismEdges) {
    prismGroup.remove(prismEdges);
    prismEdges.geometry.dispose();
  }
  if (stageMesh) {
    prismGroup.remove(stageMesh);
    stageMesh.geometry.dispose();
  }
  if (stageEdges) {
    prismGroup.remove(stageEdges);
    stageEdges.geometry.dispose();
  }

  // Extruded glass prism centered vertically at y = axisY
  const shape = buildPrismShape(apexDeg, 0);
  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: PRISM_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  extrudeGeom.translate(0, 0, -PRISM_DEPTH / 2);
  extrudeGeom.rotateX(Math.PI / 2);
  extrudeGeom.computeVertexNormals();

  prismMesh = new THREE.Mesh(extrudeGeom, prismGlassMat);
  prismMesh.position.y = axisY;
  prismMesh.renderOrder = 4;
  prismMesh.castShadow = false;
  prismGroup.add(prismMesh);

  // Crisp cyan edges outline for schematic clarity in both 3D and 2D top-down views
  const edgeBaseGeom = new THREE.ExtrudeGeometry(shape, {
    depth: PRISM_DEPTH,
    bevelEnabled: false,
  });
  edgeBaseGeom.translate(0, 0, -PRISM_DEPTH / 2);
  edgeBaseGeom.rotateX(Math.PI / 2);
  const edgesGeom = new THREE.EdgesGeometry(edgeBaseGeom, 25);
  edgeBaseGeom.dispose();

  prismEdges = new THREE.LineSegments(edgesGeom, prismEdgesMat);
  prismEdges.position.y = axisY;
  prismEdges.renderOrder = 6;
  prismGroup.add(prismEdges);

  // Dark anodized triangular stage plate immediately underneath the prism
  const stageShape = buildPrismShape(apexDeg, 0.24);
  const stageThickness = 0.14;
  const stageGeom = new THREE.ExtrudeGeometry(stageShape, {
    depth: stageThickness,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  stageGeom.translate(0, 0, -stageThickness / 2);
  stageGeom.rotateX(Math.PI / 2);

  stageMesh = new THREE.Mesh(stageGeom, stageMat);
  stageMesh.position.y = axisY - PRISM_DEPTH / 2 - stageThickness / 2 - 0.01;
  stageMesh.receiveShadow = true;
  stageMesh.castShadow = true;
  prismGroup.add(stageMesh);

  const stageEdgeGeom = new THREE.EdgesGeometry(stageGeom, 35);
  stageEdges = new THREE.LineSegments(stageEdgeGeom, stageEdgesMat);
  stageEdges.position.copy(stageMesh.position);
  prismGroup.add(stageEdges);
}

function buildMediumCue(axisY) {
  const group = new THREE.Group();
  group.name = 'surroundingMediumPad';
  group.visible = false;

  const padW = 16.5;
  const padZ = 10.6;
  const padY = axisY - PRISM_DEPTH / 2 - 0.18;

  const padGeom = new THREE.PlaneGeometry(padW, padZ);
  padGeom.rotateX(-Math.PI / 2);
  mediumPadMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pad = new THREE.Mesh(padGeom, mediumPadMat);
  pad.position.set(0.5, padY, 0);
  pad.renderOrder = 1;
  group.add(pad);

  const hw = padW / 2;
  const hz = padZ / 2;
  const borderGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0.5 - hw, axisY - 0.03, -hz),
    new THREE.Vector3(0.5 + hw, axisY - 0.03, -hz),
    new THREE.Vector3(0.5 + hw, axisY - 0.03, hz),
    new THREE.Vector3(0.5 - hw, axisY - 0.03, hz),
  ]);
  mediumBorderMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.35,
  });
  const border = new THREE.LineLoop(borderGeom, mediumBorderMat);
  group.add(border);

  return group;
}

function buildCurvedViewingScreen(axisY) {
  const group = new THREE.Group();
  group.name = 'dispersionViewingScreen';

  const arcSpan = SCREEN_ANGLE_MAX - SCREEN_ANGLE_MIN;
  const segs = 48;

  // High-resolution live spectrum CanvasTexture
  screenCanvas = document.createElement('canvas');
  screenCanvas.width = SCREEN_CANVAS_W;
  screenCanvas.height = SCREEN_CANVAS_H;
  screenCtx = screenCanvas.getContext('2d');
  screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.minFilter = THREE.LinearFilter;
  screenTexture.magFilter = THREE.LinearFilter;

  // Inner concave display face (facing inward toward the prism!)
  const faceGeom = new THREE.BufferGeometry();
  const facePos = [];
  const faceUV = [];
  const faceIdx = [];
  const halfH = SCREEN_HEIGHT / 2;

  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs;
    const angle = SCREEN_ANGLE_MIN + u * arcSpan;
    const x = SCREEN_CENTER_X + Math.cos(angle) * SCREEN_RADIUS;
    const z = SCREEN_CENTER_Z + Math.sin(angle) * SCREEN_RADIUS;

    facePos.push(x, axisY - halfH, z);
    facePos.push(x, axisY + halfH, z);
    faceUV.push(u, 0);
    faceUV.push(u, 1);

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Winding facing inward toward (SCREEN_CENTER_X, SCREEN_CENTER_Z)
      faceIdx.push(a, c, b);
      faceIdx.push(b, c, d);
    }
  }
  faceGeom.setAttribute('position', new THREE.Float32BufferAttribute(facePos, 3));
  faceGeom.setAttribute('uv', new THREE.Float32BufferAttribute(faceUV, 2));
  faceGeom.setIndex(faceIdx);
  faceGeom.computeVertexNormals();

  const faceMat = new THREE.MeshBasicMaterial({
    map: screenTexture,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const faceMesh = new THREE.Mesh(faceGeom, faceMat);
  faceMesh.renderOrder = 3;
  group.add(faceMesh);

  // Outer dark anodized backing shell slightly outside the display face
  const backRadius = SCREEN_RADIUS + 0.12;
  const backGeom = new THREE.BufferGeometry();
  const backPos = [];
  const backIdx = [];
  const rimTopPts = [];
  const rimBotPts = [];

  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs;
    const angle = SCREEN_ANGLE_MIN + u * arcSpan;
    const x = SCREEN_CENTER_X + Math.cos(angle) * backRadius;
    const z = SCREEN_CENTER_Z + Math.sin(angle) * backRadius;

    backPos.push(x, axisY - halfH - 0.06, z);
    backPos.push(x, axisY + halfH + 0.06, z);

    const rx = SCREEN_CENTER_X + Math.cos(angle) * (SCREEN_RADIUS + 0.04);
    const rz = SCREEN_CENTER_Z + Math.sin(angle) * (SCREEN_RADIUS + 0.04);
    rimTopPts.push(new THREE.Vector3(rx, axisY + halfH + 0.03, rz));
    rimBotPts.push(new THREE.Vector3(rx, axisY - halfH - 0.03, rz));

    if (i < segs) {
      const a = i * 2;
      backIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  backGeom.setAttribute('position', new THREE.Float32BufferAttribute(backPos, 3));
  backGeom.setIndex(backIdx);
  backGeom.computeVertexNormals();

  const backMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.65,
    side: THREE.DoubleSide,
  });
  const backMesh = new THREE.Mesh(backGeom, backMat);
  backMesh.castShadow = true;
  group.add(backMesh);

  // Slim metallic top/bottom trim rails along the screen arc
  const trimMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.85 });
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimTopPts), trimMat));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimBotPts), trimMat));

  // Two dark anodized support posts holding the curved screen at y = 0
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.82 });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.9 });
  const postH = axisY - halfH - 0.06;
  for (const frac of [0.22, 0.78]) {
    const a = SCREEN_ANGLE_MIN + frac * arcSpan;
    const px = SCREEN_CENTER_X + Math.cos(a) * (SCREEN_RADIUS + 0.14);
    const pz = SCREEN_CENTER_Z + Math.sin(a) * (SCREEN_RADIUS + 0.14);

    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.16, 16), postMat);
    foot.position.set(px, 0.08, pz);
    group.add(foot);

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, postH, 12), rodMat);
    rod.position.set(px, 0.16 + postH / 2 - 0.08, pz);
    group.add(rod);
  }

  return group;
}

function paintViewingScreen(hits, isWhiteMode) {
  if (!screenCtx || !screenTexture) return;
  const ctx = screenCtx;
  const w = SCREEN_CANVAS_W;
  const h = SCREEN_CANVAS_H;

  // Deep matte dark spectrometer screen backdrop
  ctx.globalCompositeOperation = 'source-over';
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.5, '#0c1322');
  bg.addColorStop(1, '#070b14');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal optical axis reference line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  // Subtle angular scale ticks along bottom edge
  const minDeg = radToDeg(SCREEN_ANGLE_MIN);
  const maxDeg = radToDeg(SCREEN_ANGLE_MAX);
  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let deg = Math.ceil(minDeg / 5) * 5; deg <= maxDeg; deg += 5) {
    const u = (deg - minDeg) / (maxDeg - minDeg);
    const px = u * w;
    const isMajor = deg % 15 === 0;
    ctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.5)' : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px, h - (isMajor ? 22 : 12));
    ctx.lineTo(px, h);
    ctx.stroke();
    if (isMajor && deg > minDeg + 3 && deg < maxDeg - 3) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx.fillText(`${deg > 0 ? '+' : ''}${deg}°`, px, h - 24);
    }
  }

  // Paint live glowing spectral bands (additive blending for true optical luminance!)
  ctx.globalCompositeOperation = 'lighter';
  const bandHeight = h * 0.62;
  const bandTop = (h - bandHeight) / 2;

  for (const hit of hits) {
    if (!hit || !hit.screenHit?.hit) continue;
    const cx = hit.screenHit.u * w;
    const halfSpread = isWhiteMode ? Math.max(18, hit.bandWidthPx || 28) : 14;
    const { r255, g255, b255 } = hit.rgb;
    const alpha = isWhiteMode ? 0.52 : 0.92;

    // Horizontal soft glow strip
    const hGrad = ctx.createLinearGradient(cx - halfSpread, 0, cx + halfSpread, 0);
    hGrad.addColorStop(0, `rgba(${r255}, ${g255}, ${b255}, 0)`);
    hGrad.addColorStop(0.28, `rgba(${r255}, ${g255}, ${b255}, ${alpha * 0.55})`);
    hGrad.addColorStop(0.5, `rgba(${r255}, ${g255}, ${b255}, ${alpha})`);
    hGrad.addColorStop(0.72, `rgba(${r255}, ${g255}, ${b255}, ${alpha * 0.55})`);
    hGrad.addColorStop(1, `rgba(${r255}, ${g255}, ${b255}, 0)`);

    ctx.fillStyle = hGrad;
    ctx.fillRect(cx - halfSpread, bandTop, halfSpread * 2, bandHeight);

    // Bright narrow core at beam plane
    const coreH = isWhiteMode ? 22 : 18;
    const coreGrad = ctx.createLinearGradient(cx - halfSpread * 0.45, 0, cx + halfSpread * 0.45, 0);
    const coreAlpha = isWhiteMode ? 0.4 : 0.85;
    coreGrad.addColorStop(0, `rgba(255, 255, 255, 0)`);
    coreGrad.addColorStop(0.5, `rgba(255, 255, 255, ${coreAlpha})`);
    coreGrad.addColorStop(1, `rgba(255, 255, 255, 0)`);
    ctx.fillStyle = coreGrad;
    ctx.fillRect(cx - halfSpread * 0.45, h / 2 - coreH / 2, halfSpread * 0.9, coreH);
  }

  ctx.globalCompositeOperation = 'source-over';
  screenTexture.needsUpdate = true;
}

/**
 * Create an additive vertex-colored ribbon mesh used for the smooth continuous rainbow fan.
 */
function createSpectralFanMesh(maxSegments) {
  const vertCount = maxSegments * 2;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];
  for (let i = 0; i < maxSegments - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.setDrawRange(0, 0);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

function updateSpectralFanMesh(mesh, pairs, axisY, opacity = 0.46) {
  if (!mesh) return;
  if (pairs.length < 2) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.material.opacity = opacity;

  const posAttr = mesh.geometry.attributes.position;
  const colAttr = mesh.geometry.attributes.color;
  for (let i = 0; i < pairs.length; i += 1) {
    const p = pairs[i];
    const v0 = i * 2;
    const v1 = v0 + 1;
    posAttr.setXYZ(v0, p.x1, axisY, p.z1);
    posAttr.setXYZ(v1, p.x2, axisY, p.z2);
    colAttr.setXYZ(v0, p.rgb.r, p.rgb.g, p.rgb.b);
    colAttr.setXYZ(v1, p.rgb.r, p.rgb.g, p.rgb.b);
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  mesh.geometry.setDrawRange(0, (pairs.length - 1) * 6);
}

// ─── Experiment Module Contract ──────────────────────────────────────
const triangularPrismExperiment = {
  id: 'triangularPrism',
  title: 'Triangular Glass Prism',
  shortTitle: 'Glass Prism',
  formulaPreview: 'δ = i₁ + i₂ − A',
  description:
    'Explore refraction, minimum deviation, internal reflection, and Cauchy chromatic dispersion of white light into a continuous spectrum.',
  iconSvg:
    '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" xmlns="http://www.w3.org/2000/svg">' +
    '<path d="M1 10.5L6.3 8.8" stroke="#e2e8f0" stroke-width="1.4" stroke-linecap="round"/>' +
    '<polygon points="9,2.5 14.5,14.5 3.5,14.5" stroke="#7dd3fc" stroke-width="1.4" fill="rgba(56,189,248,0.18)" stroke-linejoin="round"/>' +
    '<path d="M11.6 8.3L17 6.8" stroke="#ef4444" stroke-width="1.15" stroke-linecap="round"/>' +
    '<path d="M11.8 9.2L17 9.6" stroke="#22c55e" stroke-width="1.15" stroke-linecap="round"/>' +
    '<path d="M12.1 10.1L17 12.6" stroke="#8b5cf6" stroke-width="1.15" stroke-linecap="round"/>' +
    '</svg>',
  cameraPreset: {
    pos3D: [1.0, 10.6, 15.2],
    target3D: [0.6, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'top',
    orthoHeight: 12.8,
    target2D: [0.6, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.3],
  },
  defaultParams: {
    sourceMode: 'white',
    apexAngle: 60,
    i1: 48,
    n2: 1.56,
    n1: 1.0,
    wavelength: 550,
  },
  controls: [
    {
      key: 'sourceMode',
      type: 'segmented',
      label: 'Light Source',
      options: [
        { label: 'White Light', value: 'white' },
        { label: 'Monochromatic', value: 'mono' },
      ],
    },
    {
      key: 'apexAngle',
      type: 'range',
      label: 'Apex angle A',
      min: 30,
      max: 80,
      step: 1,
      decimals: 0,
      unit: '°',
    },
    {
      key: 'i1',
      type: 'range',
      label: 'Incident angle i₁',
      min: 15,
      max: 80,
      step: 1,
      decimals: 0,
      unit: '°',
    },
    {
      key: 'n2',
      type: 'range',
      label: 'Prism index n_g',
      min: 1.3,
      max: 2.42,
      step: 0.01,
      decimals: 2,
    },
    {
      key: 'n1',
      type: 'range',
      label: 'Surrounding index n_0',
      min: 1.0,
      max: 1.5,
      step: 0.01,
      decimals: 2,
    },
    {
      key: 'wavelength',
      type: 'range',
      label: 'Wavelength λ',
      min: 380,
      max: 700,
      step: 2,
      decimals: 0,
      unit: 'nm',
      isWavelength: true,
      enabledWhen: (p) => p.sourceMode === 'mono',
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    root = new THREE.Group();
    root.name = 'triangularPrismExperimentRoot';
    scene.add(root);

    // Load laser source asset
    laser = await loadAsset('laserSource', { color: 0xf8fafc });
    root.add(laser);

    // Surrounding medium cue pad
    mediumGroup = buildMediumCue(axisY);
    root.add(mediumGroup);

    // Prism assembly & pedestal
    prismGroup = new THREE.Group();
    prismGroup.name = 'prismAssembly';
    root.add(prismGroup);
    prismGroup.add(buildPedestalBase(axisY));

    prismGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xa5e8ff,
      roughness: 0.04,
      metalness: 0.0,
      transmission: 0.88,
      ior: this.defaultParams.n2,
      thickness: 1.8,
      transparent: true,
      opacity: 0.36,
      attenuationColor: new THREE.Color(0x67e8f9),
      attenuationDistance: 8.5,
      envMapIntensity: 1.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      depthWrite: false,
    });
    prismEdgesMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.82,
    });
    stageMat = new THREE.MeshStandardMaterial({
      color: 0x161f30,
      roughness: 0.42,
      metalness: 0.78,
    });
    stageEdgesMat = new THREE.LineBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.65,
    });
    currentApexDeg = null;
    rebuildPrismGeometry(this.defaultParams.apexAngle);

    // Dashed surface normals & deviation extension lines
    const p0 = new THREE.Vector3(0, axisY, 0);
    const p1 = new THREE.Vector3(1, axisY, 0);
    leftNormalLine = createDashedLine(p0, p1, 0x94a3b8, 0.2, 0.14, 0.78);
    rightNormalLine = createDashedLine(p0, p1, 0x94a3b8, 0.2, 0.14, 0.78);
    baseNormalLine = createDashedLine(p0, p1, 0x94a3b8, 0.18, 0.14, 0.6);
    undeviatedLine = createDashedLine(p0, p1, 0xfbbf24, 0.22, 0.15, 0.72);
    backExtLine = createDashedLine(p0, p1, 0x38bdf8, 0.18, 0.14, 0.65);
    root.add(leftNormalLine, rightNormalLine, baseNormalLine, undeviatedLine, backExtLine);

    // Angle arcs
    i1Arc = createSolidLine(ARC_SEGMENTS, 0x7dd3fc, 0.9);
    r1Arc = createSolidLine(ARC_SEGMENTS, 0x38bdf8, 0.65);
    i2Arc = createSolidLine(ARC_SEGMENTS, 0x34d399, 0.9);
    deltaArc = createSolidLine(ARC_SEGMENTS, 0xfbbf24, 0.96);
    apexArc = createSolidLine(ARC_SEGMENTS, 0xcbd5e1, 0.68);
    root.add(i1Arc, r1Arc, i2Arc, deltaArc, apexArc);

    // Hit markers
    const eMarker = createHitMarker(0.075, 0.19);
    entryDot = eMarker.core;
    entryGlow = eMarker.glow;
    root.add(entryDot, entryGlow);

    const xMarker = createHitMarker(0.075, 0.19);
    exitDot = xMarker.core;
    exitGlow = xMarker.glow;
    root.add(exitDot, exitGlow);

    // ─── Monochromatic Ray Group ─────────────────────────────────────
    monoGroup = new THREE.Group();
    monoGroup.name = 'monochromaticRays';
    const monoHex = wavelengthToRGB(this.defaultParams.wavelength).hex;
    incidentRay = createLaserRay(monoHex, 0.036, 0.098);
    entryReflectRay = createLaserRay(monoHex, 0.022, 0.062);
    internalRay = createLaserRay(monoHex, 0.034, 0.092);
    emergentRay = createLaserRay(monoHex, 0.036, 0.098);
    internalBounceRay = createLaserRay(monoHex, 0.032, 0.088);
    secondExitRay = createLaserRay(monoHex, 0.03, 0.08);
    monoGroup.add(
      incidentRay,
      entryReflectRay,
      internalRay,
      emergentRay,
      internalBounceRay,
      secondExitRay
    );
    root.add(monoGroup);

    // ─── White-Light Dispersion Group ────────────────────────────────
    whiteGroup = new THREE.Group();
    whiteGroup.name = 'whiteLightDispersion';
    whiteIncidentRay = createLaserRay(0xf8fafc, 0.044, 0.115);
    whiteGroup.add(whiteIncidentRay);

    whiteSpectralSamples = whiteLightSamples(SPECTRAL_COUNT, 390, 690);
    whiteInternalRays = [];
    whiteEmergentRays = [];
    whiteBounceRays = [];
    for (const s of whiteSpectralSamples) {
      const rInt = createLaserRay(s.rgb.hex, 0.017, 0.045);
      const rExt = createLaserRay(s.rgb.hex, 0.021, 0.058);
      const rBnc = createLaserRay(s.rgb.hex, 0.016, 0.042);
      whiteInternalRays.push(rInt);
      whiteEmergentRays.push(rExt);
      whiteBounceRays.push(rBnc);
      whiteGroup.add(rInt, rExt, rBnc);
    }

    whiteInternalFanMesh = createSpectralFanMesh(SPECTRAL_COUNT);
    whiteExternalFanMesh = createSpectralFanMesh(SPECTRAL_COUNT);
    whiteGroup.add(whiteInternalFanMesh, whiteExternalFanMesh);
    root.add(whiteGroup);

    // ─── Curved Viewing Screen ───────────────────────────────────────
    screenGroup = buildCurvedViewingScreen(axisY);
    root.add(screenGroup);
  },

  update(params) {
    if (!root || !laser) return;
    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
    const {
      sourceMode = 'white',
      apexAngle = 60,
      i1: i1Deg = 48,
      n2 = 1.56,
      n1 = 1.0,
      wavelength = 550,
    } = params;

    const isWhite = sourceMode === 'white';

    // Update prism geometry when apex angle changes
    rebuildPrismGeometry(apexAngle);

    // Subtle glass tint & IOR response to n2
    if (prismGlassMat) {
      const nFrac = Math.max(0, Math.min(1, (n2 - 1.3) / (2.42 - 1.3)));
      prismGlassMat.ior = n2;
      prismGlassMat.opacity = 0.24 + nFrac * 0.24;
      prismGlassMat.transmission = 0.9 - nFrac * 0.14;
      prismGlassMat.color.setHSL(0.54 + nFrac * 0.04, 0.72, 0.82 - nFrac * 0.12);
    }
    if (prismEdgesMat) {
      const matched = Math.abs(n2 - n1) < 0.015;
      prismEdgesMat.opacity = matched ? 0.3 : 0.84;
    }

    // Surrounding medium pad when n1 > 1.02
    const showMedium = n1 > 1.02;
    mediumGroup.visible = showMedium;
    if (showMedium) {
      const mFrac = Math.max(0, Math.min(1, (n1 - 1.0) / 0.5));
      mediumPadMat.opacity = 0.06 + mFrac * 0.14;
      mediumBorderMat.opacity = 0.22 + mFrac * 0.32;
      mediumLabel = updateSpriteLabel(
        mediumGroup,
        mediumLabel,
        `Surrounding medium n₀ = ${n1.toFixed(2)}`,
        {
          fontSize: 28,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.8)',
          borderColor: 'rgba(56, 189, 248, 0.45)',
          paddingX: 12,
          paddingY: 6,
          scale: 0.01,
        },
        new THREE.Vector3(-4.6, axisY + 0.05, 4.4)
      );
    }

    // Compute base geometry & position laser aiming cleanly at left-face midpoint
    const geom = getPrismGeometryParams(apexAngle);
    const i1Rad = degToRad(i1Deg);
    const dIncX = Math.cos(geom.halfA - i1Rad);
    const dIncZ = Math.sin(geom.halfA - i1Rad);

    const apOffset = laser.userData?.apertureOffset?.x ?? 1.27;
    const tipX = geom.entryX - dIncX * INCIDENT_LEN;
    const tipZ = geom.entryZ - dIncZ * INCIDENT_LEN;
    laser.position.set(tipX - dIncX * apOffset, 0, tipZ - dIncZ * apOffset);
    laser.rotation.set(0, -Math.atan2(dIncZ, dIncX), 0);

    const monoRgb = wavelengthToRGB(wavelength);
    if (typeof laser.userData?.setColor === 'function') {
      laser.userData.setColor(isWhite ? 0xf8fafc : monoRgb.hex);
    }

    // Entry point marker
    entryDot.position.set(geom.entryX, axisY, geom.entryZ);
    entryGlow.position.set(geom.entryX, axisY, geom.entryZ);
    entryGlow.material.color.set(isWhite ? 0xffffff : monoRgb.hex);

    // Apex angle arc & label (pointing downward from apex toward the two faces)
    const apexStart = Math.PI / 2 - geom.halfA;
    const apexEnd = Math.PI / 2 + geom.halfA;
    updateArcXZ(apexArc, 0, axisY + 0.03, geom.zApex, 0.72, apexStart, apexEnd, 0xcbd5e1);
    apexLabel = updateSpriteLabel(
      root,
      apexLabel,
      `A = ${Math.round(apexAngle)}°`,
      {
        fontSize: 28,
        color: '#e2e8f0',
        bg: 'rgba(15, 23, 42, 0.86)',
        borderColor: 'rgba(148, 163, 184, 0.45)',
        paddingX: 10,
        paddingY: 5,
        scale: 0.0095,
      },
      new THREE.Vector3(0, axisY + 0.06, geom.zApex - 0.42)
    );

    // Left surface normal dashed line
    const nLen = 1.55;
    leftNormalLine.setEndpoints(
      _tmpV1.set(geom.entryX - geom.nLeftX * nLen * 0.7, axisY + 0.01, geom.entryZ - geom.nLeftZ * nLen * 0.7),
      _tmpV2.set(geom.entryX + geom.nLeftX * nLen, axisY + 0.01, geom.entryZ + geom.nLeftZ * nLen)
    );

    // i1 arc between outward left normal and incoming beam direction (-dInc)
    const leftOutAngle = Math.atan2(geom.nLeftZ, geom.nLeftX);
    const incBackAngle = Math.atan2(-dIncZ, -dIncX);
    updateArcXZ(i1Arc, geom.entryX, axisY + 0.03, geom.entryZ, 0.88, leftOutAngle, incBackAngle, 0x7dd3fc);
    const i1Mid = leftOutAngle + shortestAngleDelta(leftOutAngle, incBackAngle) / 2;
    i1Label = updateSpriteLabel(
      root,
      i1Label,
      `i₁ = ${Math.round(i1Deg)}°`,
      {
        fontSize: 28,
        color: '#bae6fd',
        bg: 'rgba(15, 23, 42, 0.88)',
        borderColor: 'rgba(56, 189, 248, 0.5)',
        paddingX: 10,
        paddingY: 5,
        scale: 0.0094,
      },
      new THREE.Vector3(
        geom.entryX + Math.cos(i1Mid) * 1.38,
        axisY + 0.06,
        geom.entryZ + Math.sin(i1Mid) * 1.38
      )
    );

    // Solve central reference ray (n2 at 589 nm or chosen mono wavelength)
    const refRay = tracePrismRay(apexAngle, i1Deg, n1, n2);
    const pMinRatio = (n2 / n1) * Math.sin(geom.halfA);
    const hasMinDev = n2 > n1 && pMinRatio <= 1.0;
    const iMinDeg = hasMinDev ? radToDeg(Math.asin(pMinRatio)) : null;
    const dMinDeg = hasMinDev ? 2 * iMinDeg - apexAngle : null;

    // ─── Update Mode-Specific Visuals ────────────────────────────────
    monoGroup.visible = !isWhite;
    whiteGroup.visible = isWhite;
    screenGroup.visible = true;

    let hudI2Text = '—';
    let hudDevText = '—';
    let hudSpreadText = '—';
    let hudBadge = { text: 'Refracting', tone: 'info' };
    let hudNote = '';
    let isAnyTIR = false;
    let activeDevDeg = null;

    const screenHits = [];

    if (!isWhite) {
      // ── Monochromatic Mode ──
      const hex = monoRgb.hex;
      incidentRay.setEndpoints(
        _tmpV1.set(tipX, axisY, tipZ),
        _tmpV2.set(geom.entryX, axisY, geom.entryZ),
        1.0,
        hex
      );

      // Hide unused rays by default
      entryReflectRay.visible = false;
      internalRay.visible = false;
      emergentRay.visible = false;
      internalBounceRay.visible = false;
      secondExitRay.visible = false;
      rightNormalLine.visible = false;
      baseNormalLine.visible = false;
      undeviatedLine.visible = false;
      backExtLine.visible = false;
      r1Arc.visible = false;
      i2Arc.visible = false;
      deltaArc.visible = false;
      if (i2Label) i2Label.visible = false;
      if (deltaLabel) deltaLabel.visible = false;
      exitDot.visible = false;
      exitGlow.visible = false;

      if (refRay.tirAtEntry) {
        isAnyTIR = true;
        hudI2Text = 'TIR (Entry)';
        entryReflectRay.setEndpoints(
          _tmpV1.set(geom.entryX, axisY, geom.entryZ),
          _tmpV2.set(geom.entryX + refRay.dReflX * 4.2, axisY, geom.entryZ + refRay.dReflZ * 4.2),
          0.95,
          hex
        );
      } else {
        // Subtle Fresnel partial reflection at left face
        const reflOp = Math.min(0.65, Math.max(0.1, refRay.fresnelEntryR * 2.2));
        entryReflectRay.setEndpoints(
          _tmpV1.set(geom.entryX, axisY, geom.entryZ),
          _tmpV2.set(geom.entryX + refRay.dReflX * 2.1, axisY, geom.entryZ + refRay.dReflZ * 2.1),
          reflOp,
          hex
        );

        // Internal refracted ray
        internalRay.setEndpoints(
          _tmpV1.set(geom.entryX, axisY, geom.entryZ),
          _tmpV2.set(refRay.exitX, axisY, refRay.exitZ),
          0.92,
          hex
        );

        // r1 arc inside left face
        const leftInAngle = Math.atan2(-geom.nLeftZ, -geom.nLeftX);
        const intAngle = Math.atan2(refRay.dIntZ, refRay.dIntX);
        r1Arc.visible = true;
        updateArcXZ(r1Arc, geom.entryX, axisY + 0.03, geom.entryZ, 0.56, leftInAngle, intAngle, 0x38bdf8);

        exitDot.visible = true;
        exitGlow.visible = true;
        exitDot.position.set(refRay.exitX, axisY, refRay.exitZ);
        exitGlow.position.set(refRay.exitX, axisY, refRay.exitZ);
        exitGlow.material.color.set(hex);

        if (refRay.hitFace === 'right') {
          rightNormalLine.visible = true;
          rightNormalLine.setEndpoints(
            _tmpV1.set(
              refRay.exitX - geom.nRightX * 1.1,
              axisY + 0.01,
              refRay.exitZ - geom.nRightZ * 1.1
            ),
            _tmpV2.set(
              refRay.exitX + geom.nRightX * 1.45,
              axisY + 0.01,
              refRay.exitZ + geom.nRightZ * 1.45
            )
          );
        } else if (refRay.hitFace === 'base') {
          baseNormalLine.visible = true;
          baseNormalLine.setEndpoints(
            _tmpV1.set(refRay.exitX, axisY + 0.01, refRay.exitZ - 0.9),
            _tmpV2.set(refRay.exitX, axisY + 0.01, refRay.exitZ + 1.2)
          );
        }

        if (refRay.tirAtExit) {
          isAnyTIR = true;
          hudI2Text = 'TIR';
          if (refRay.bounceHit && refRay.bounceHit.face !== 'none') {
            internalBounceRay.setEndpoints(
              _tmpV1.set(refRay.exitX, axisY, refRay.exitZ),
              _tmpV2.set(refRay.bounceHit.x, axisY, refRay.bounceHit.z),
              0.92,
              hex
            );
            if (refRay.dSecondExit) {
              secondExitRay.setEndpoints(
                _tmpV1.set(refRay.bounceHit.x, axisY, refRay.bounceHit.z),
                _tmpV2.set(
                  refRay.bounceHit.x + refRay.dSecondExit.x * 2.8,
                  axisY,
                  refRay.bounceHit.z + refRay.dSecondExit.z * 2.8
                ),
                refRay.secondExitTIR ? 0.55 : 0.78,
                hex
              );
            }
          } else {
            internalBounceRay.setEndpoints(
              _tmpV1.set(refRay.exitX, axisY, refRay.exitZ),
              _tmpV2.set(refRay.exitX + refRay.dBounceX * 2.8, axisY, refRay.exitZ + refRay.dBounceZ * 2.8),
              0.9,
              hex
            );
          }

          i2Label = updateSpriteLabel(
            root,
            i2Label,
            'TIR',
            {
              fontSize: 28,
              color: '#fca5a5',
              bg: 'rgba(127, 29, 29, 0.85)',
              borderColor: 'rgba(248, 113, 113, 0.7)',
              paddingX: 10,
              paddingY: 5,
              scale: 0.0095,
            },
            new THREE.Vector3(refRay.exitX + 0.65, axisY + 0.07, refRay.exitZ - 0.38)
          );
          i2Label.visible = true;
        } else {
          // Standard emergent beam intersecting curved screen arc
          const sHit = intersectViewingScreen(refRay.exitX, refRay.exitZ, refRay.dExitX, refRay.dExitZ);
          const rayLen = sHit.hit ? sHit.t : EMERGENT_LEN;
          const endX = refRay.exitX + refRay.dExitX * rayLen;
          const endZ = refRay.exitZ + refRay.dExitZ * rayLen;

          emergentRay.setEndpoints(
            _tmpV1.set(refRay.exitX, axisY, refRay.exitZ),
            _tmpV2.set(endX, axisY, endZ),
            1.0,
            hex
          );
          if (sHit.hit) {
            screenHits.push({ screenHit: sHit, rgb: monoRgb, bandWidthPx: 14 });
          }

          const i2DegVal = radToDeg(refRay.i2 ?? 0);
          activeDevDeg = radToDeg(refRay.deviation ?? 0);
          hudI2Text = `${i2DegVal.toFixed(1)}°`;
          hudDevText = `${activeDevDeg.toFixed(1)}°`;

          // i2 arc at exit face
          if (refRay.hitFace === 'right') {
            const rightOutAngle = Math.atan2(geom.nRightZ, geom.nRightX);
            const exitAngle = Math.atan2(refRay.dExitZ, refRay.dExitX);
            i2Arc.visible = true;
            updateArcXZ(i2Arc, refRay.exitX, axisY + 0.03, refRay.exitZ, 0.85, rightOutAngle, exitAngle, 0x34d399);
            const i2Mid = rightOutAngle + shortestAngleDelta(rightOutAngle, exitAngle) / 2;
            i2Label = updateSpriteLabel(
              root,
              i2Label,
              `i₂ = ${i2DegVal.toFixed(1)}°`,
              {
                fontSize: 28,
                color: '#a7f3d0',
                bg: 'rgba(15, 23, 42, 0.88)',
                borderColor: 'rgba(52, 211, 153, 0.5)',
                paddingX: 10,
                paddingY: 5,
                scale: 0.0094,
              },
              new THREE.Vector3(
                refRay.exitX + Math.cos(i2Mid) * 1.4,
                axisY + 0.06,
                refRay.exitZ + Math.sin(i2Mid) * 1.4
              )
            );
            i2Label.visible = true;
          }

          // Undeviated incident dashed extension & backward emergent dashed extension -> exact δ vertex!
          const det = -dIncX * refRay.dExitZ + dIncZ * refRay.dExitX;
          if (Math.abs(det) > 0.04) {
            const rhsX = refRay.exitX - geom.entryX;
            const rhsZ = refRay.exitZ - geom.entryZ;
            const tInc = (-rhsX * refRay.dExitZ + rhsZ * refRay.dExitX) / det;
            const vx = geom.entryX + dIncX * tInc;
            const vz = geom.entryZ + dIncZ * tInc;

            // Keep vertex within sensible schematic bounds
            if (Math.hypot(vx, vz) < 8.5) {
              undeviatedLine.visible = true;
              undeviatedLine.setEndpoints(
                _tmpV1.set(geom.entryX, axisY + 0.02, geom.entryZ),
                _tmpV2.set(vx + dIncX * 2.4, axisY + 0.02, vz + dIncZ * 2.4),
                0xfbbf24,
                0.76
              );

              backExtLine.visible = true;
              backExtLine.setEndpoints(
                _tmpV1.set(refRay.exitX, axisY + 0.02, refRay.exitZ),
                _tmpV2.set(vx - refRay.dExitX * 0.65, axisY + 0.02, vz - refRay.dExitZ * 0.65),
                0x38bdf8,
                0.68
              );

              const aInc = Math.atan2(dIncZ, dIncX);
              let aExt = Math.atan2(refRay.dExitZ, refRay.dExitX);
              while (aExt - aInc > Math.PI) aExt -= Math.PI * 2;
              while (aExt - aInc < -Math.PI) aExt += Math.PI * 2;

              deltaArc.visible = true;
              updateArcXZ(deltaArc, vx, axisY + 0.04, vz, 1.05, aInc, aExt, 0xfbbf24);

              const dMid = (aInc + aExt) / 2;
              deltaLabel = updateSpriteLabel(
                root,
                deltaLabel,
                `δ = ${activeDevDeg.toFixed(1)}°`,
                {
                  fontSize: 30,
                  color: '#fde68a',
                  bg: 'rgba(15, 23, 42, 0.9)',
                  borderColor: 'rgba(251, 191, 36, 0.62)',
                  paddingX: 11,
                  paddingY: 6,
                  scale: 0.0098,
                },
                new THREE.Vector3(vx + Math.cos(dMid) * 1.65, axisY + 0.08, vz + Math.sin(dMid) * 1.65)
              );
              deltaLabel.visible = true;
            }
          }
        }
      }
    } else {
      // ── White-Light Dispersion Mode ──
      whiteIncidentRay.setEndpoints(
        _tmpV1.set(tipX, axisY, tipZ),
        _tmpV2.set(geom.entryX, axisY, geom.entryZ),
        1.0,
        0xf8fafc
      );

      // Hide mono-only annotations that would clutter the rainbow spectrum
      r1Arc.visible = false;
      i2Arc.visible = false;
      deltaArc.visible = false;
      backExtLine.visible = false;
      baseNormalLine.visible = false;
      if (i2Label) i2Label.visible = false;
      if (deltaLabel) deltaLabel.visible = false;
      exitDot.visible = false;
      exitGlow.visible = false;

      // Show subtle dashed undeviated white beam direction for visual dispersion reference
      undeviatedLine.visible = true;
      undeviatedLine.setEndpoints(
        _tmpV1.set(geom.entryX, axisY + 0.01, geom.entryZ),
        _tmpV2.set(geom.entryX + dIncX * 8.0, axisY + 0.01, geom.entryZ + dIncZ * 8.0),
        0x94a3b8,
        0.38
      );

      const internalPairs = [];
      const externalPairs = [];
      let minValidDev = Infinity;
      let maxValidDev = -Infinity;
      let exitedCount = 0;
      let tirCount = 0;
      let midRightExitX = 0;
      let midRightExitZ = 0;
      let midRightCount = 0;

      for (let idx = 0; idx < whiteSpectralSamples.length; idx += 1) {
        const s = whiteSpectralSamples[idx];
        const nEff = cauchyIndex(n2, s.nm, 1.35);
        const r = tracePrismRay(apexAngle, i1Deg, n1, nEff);
        const intRay = whiteInternalRays[idx];
        const extRay = whiteEmergentRays[idx];
        const bncRay = whiteBounceRays[idx];

        intRay.visible = false;
        extRay.visible = false;
        bncRay.visible = false;

        if (r.tirAtEntry) {
          tirCount += 1;
          continue;
        }

        intRay.setEndpoints(
          _tmpV1.set(geom.entryX, axisY, geom.entryZ),
          _tmpV2.set(r.exitX, axisY, r.exitZ),
          0.72,
          s.rgb.hex
        );
        internalPairs.push({
          x1: geom.entryX,
          z1: geom.entryZ,
          x2: r.exitX,
          z2: r.exitZ,
          rgb: s.rgb,
        });

        if (r.tirAtExit) {
          tirCount += 1;
          if (r.bounceHit && r.bounceHit.face !== 'none') {
            bncRay.setEndpoints(
              _tmpV1.set(r.exitX, axisY, r.exitZ),
              _tmpV2.set(r.bounceHit.x, axisY, r.bounceHit.z),
              0.65,
              s.rgb.hex
            );
          } else {
            bncRay.setEndpoints(
              _tmpV1.set(r.exitX, axisY, r.exitZ),
              _tmpV2.set(r.exitX + r.dBounceX * 2.4, axisY, r.exitZ + r.dBounceZ * 2.4),
              0.6,
              s.rgb.hex
            );
          }
          continue;
        }

        exitedCount += 1;
        if (r.hitFace === 'right') {
          midRightExitX += r.exitX;
          midRightExitZ += r.exitZ;
          midRightCount += 1;
        }

        const devD = radToDeg(r.deviation ?? 0);
        if (devD < minValidDev) minValidDev = devD;
        if (devD > maxValidDev) maxValidDev = devD;

        const sHit = intersectViewingScreen(r.exitX, r.exitZ, r.dExitX, r.dExitZ);
        const rayLen = sHit.hit ? sHit.t : EMERGENT_LEN;
        const endX = r.exitX + r.dExitX * rayLen;
        const endZ = r.exitZ + r.dExitZ * rayLen;

        extRay.setEndpoints(
          _tmpV1.set(r.exitX, axisY, r.exitZ),
          _tmpV2.set(endX, axisY, endZ),
          0.88,
          s.rgb.hex
        );
        externalPairs.push({
          x1: r.exitX,
          z1: r.exitZ,
          x2: endX,
          z2: endZ,
          rgb: s.rgb,
        });

        if (sHit.hit) {
          screenHits.push({ screenHit: sHit, rgb: s.rgb, bandWidthPx: 28 });
        }
      }

      updateSpectralFanMesh(whiteInternalFanMesh, internalPairs, axisY, 0.34);
      updateSpectralFanMesh(whiteExternalFanMesh, externalPairs, axisY, 0.44);

      if (midRightCount > 0) {
        const mx = midRightExitX / midRightCount;
        const mz = midRightExitZ / midRightCount;
        rightNormalLine.visible = true;
        rightNormalLine.setEndpoints(
          _tmpV1.set(mx - geom.nRightX * 0.9, axisY + 0.01, mz - geom.nRightZ * 0.9),
          _tmpV2.set(mx + geom.nRightX * 1.4, axisY + 0.01, mz + geom.nRightZ * 1.4)
        );
      } else {
        rightNormalLine.visible = false;
      }

      if (exitedCount === 0 && tirCount > 0) {
        isAnyTIR = true;
        hudI2Text = 'TIR';
      } else {
        const centralOk = !refRay.tirAtEntry && !refRay.tirAtExit;
        if (centralOk) {
          activeDevDeg = radToDeg(refRay.deviation ?? 0);
          hudI2Text = `${radToDeg(refRay.i2 ?? 0).toFixed(1)}°`;
          hudDevText = `${activeDevDeg.toFixed(1)}°`;
        } else {
          isAnyTIR = true;
          hudI2Text = 'Partial TIR';
        }
        if (exitedCount >= 2) {
          const spread = maxValidDev - minValidDev;
          hudSpreadText = `${spread.toFixed(2)}°`;
        }
      }
    }

    // Paint live rainbow / laser strip onto curved screen arc
    paintViewingScreen(screenHits, isWhite);

    // ─── HUD Badge & Note ────────────────────────────────────────────
    const nearMinDev =
      !isAnyTIR && dMinDeg !== null && activeDevDeg !== null && Math.abs(activeDevDeg - dMinDeg) < 0.8;

    if (isAnyTIR) {
      hudBadge = { text: 'TIR at Exit Face', tone: 'alert' };
      hudNote =
        'Total Internal Reflection inside the prism: angle r₂ exceeds the critical angle θc = arcsin(n₀/n_g).';
    } else if (nearMinDev) {
      hudBadge = { text: 'Near Min Deviation!', tone: 'good' };
      hudNote = `Symmetrical path inside prism (i₁ ≈ i₂ ≈ ${iMinDeg.toFixed(1)}°, r₁ ≈ r₂ ≈ ${(apexAngle / 2).toFixed(1)}°) — ray travels parallel to the base.`;
    } else if (isWhite) {
      hudBadge = { text: 'Dispersion Spectrum', tone: 'warn' };
      hudNote =
        'Cauchy dispersion bends violet (390 nm, higher n) more than red (690 nm, lower n), fanning white light into a rainbow across the screen.';
    } else {
      hudBadge = { text: 'Refracting', tone: 'info' };
      if (dMinDeg !== null) {
        hudNote = `Try setting i₁ ≈ ${iMinDeg.toFixed(1)}° to hit minimum deviation δ_min = ${dMinDeg.toFixed(1)}°.`;
      }
    }

    uiBridge?.setHUD({
      formulaLatex:
        '\\delta = i_1 + i_2 - A, \\quad n = \\frac{\\sin\\!\\left(\\frac{A + \\delta_{\\min}}{2}\\right)}{\\sin(A/2)}',
      formulaText: 'δ = i₁ + i₂ − A,  n = sin((A + δ_min)/2) / sin(A/2)',
      badge: hudBadge,
      metrics: [
        { label: 'Apex A', value: `${Math.round(apexAngle)}°` },
        { label: 'i₁', value: `${Math.round(i1Deg)}°` },
        { label: 'i₂', value: hudI2Text, tone: isAnyTIR ? 'alert' : 'accent' },
        { label: 'Deviation δ', value: hudDevText, tone: nearMinDev ? 'good' : '' },
        {
          label: 'Min δ_min',
          value: dMinDeg !== null ? `${dMinDeg.toFixed(1)}°` : '—',
          tone: nearMinDev ? 'good' : 'accent',
        },
        {
          label: 'Angular Spread',
          value: isWhite ? hudSpreadText : '— (mono)',
          tone: isWhite && hudSpreadText !== '—' ? 'accent' : '',
        },
      ],
      note: hudNote,
    });

    // ─── Lab Graph: Deviation δ vs Incident Angle i₁ ─────────────────
    const sampleDeviationCurve = (nEff) => {
      const pts = [];
      let yLo = Infinity;
      let yHi = -Infinity;
      for (let i = 10; i <= 85; i += 0.5) {
        const res = prismAngles(apexAngle, i, n1, nEff);
        if (!res.tirAtEntry && !res.tirAtExit && res.deviation !== null) {
          const deg = radToDeg(res.deviation);
          if (deg >= -5 && deg <= 120) {
            pts.push({ x: i, y: deg });
            if (deg < yLo) yLo = deg;
            if (deg > yHi) yHi = deg;
            continue;
          }
        }
        pts.push({ x: i, y: NaN });
      }
      return { pts, yLo, yHi };
    };

    const series = [];
    let yLo = Infinity;
    let yHi = -Infinity;

    if (isWhite) {
      const cRed = sampleDeviationCurve(cauchyIndex(n2, 690, 1.35));
      const cRef = sampleDeviationCurve(n2);
      const cViolet = sampleDeviationCurve(cauchyIndex(n2, 390, 1.35));
      series.push(
        { points: cRed.pts, color: '#f87171', width: 1.5, dash: [4, 2] },
        { points: cRef.pts, color: '#f8fafc', width: 2.1 },
        { points: cViolet.pts, color: '#a78bfa', width: 1.5, dash: [4, 2] }
      );
      yLo = Math.min(cRed.yLo, cRef.yLo, cViolet.yLo);
      yHi = Math.max(cRed.yHi, cRef.yHi, cViolet.yHi);
    } else {
      const cMono = sampleDeviationCurve(n2);
      series.push({ points: cMono.pts, color: monoRgb.hexString, width: 2.2 });
      yLo = cMono.yLo;
      yHi = cMono.yHi;
    }

    if (!Number.isFinite(yLo) || !Number.isFinite(yHi)) {
      yLo = 0;
      yHi = 60;
    }
    const yMinPlot = Math.max(0, Math.floor((yLo - 5) / 5) * 5);
    const yMaxPlot = Math.min(105, Math.ceil((yHi + 5) / 5) * 5);

    const guides = [];
    const scatter = [];
    if (dMinDeg !== null && iMinDeg !== null) {
      guides.push({
        y: dMinDeg,
        color: 'rgba(52, 211, 153, 0.78)',
        dash: [5, 3],
        label: `δ_min = ${dMinDeg.toFixed(1)}°`,
      });
      guides.push({
        x: iMinDeg,
        color: 'rgba(52, 211, 153, 0.45)',
        dash: [3, 3],
        label: `i_min = ${iMinDeg.toFixed(1)}°`,
      });
      scatter.push({ x: iMinDeg, y: dMinDeg, color: '#34d399', r: 4.8 });
    }

    const curPoint =
      !refRay.tirAtEntry && !refRay.tirAtExit && activeDevDeg !== null
        ? { x: i1Deg, y: activeDevDeg, color: isWhite ? '#fbbf24' : monoRgb.hexString }
        : null;

    uiBridge?.setGraph({
      title: 'Deviation Angle δ vs Incident Angle i₁',
      subtitle: isWhite
        ? 'Solid: n_g (589 nm) · Dashed: Red (690 nm) & Violet (390 nm)'
        : `Monochromatic λ = ${Math.round(wavelength)} nm · A = ${Math.round(apexAngle)}°`,
      xMin: 10,
      xMax: 85,
      xTicks: 5,
      yMin: yMinPlot,
      yMax: Math.max(yMinPlot + 10, yMaxPlot),
      yTicks: 5,
      xLabel: 'Incident angle i₁ (°)',
      yLabel: 'Deviation δ (°)',
      formatX: (v) => `${Math.round(v)}°`,
      formatY: (v) => `${Math.round(v)}°`,
      series,
      guides,
      scatter,
      currentPoint: curPoint,
      badgeText:
        dMinDeg !== null && iMinDeg !== null
          ? `δ_min = ${dMinDeg.toFixed(1)}° @ i₁ = ${iMinDeg.toFixed(1)}°`
          : 'No exit minimum (TIR / n₀ ≥ n_g)',
    });
  },

  dispose(scene) {
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
    }

    root = null;
    uiBridge = null;
    laser = null;

    prismGroup = null;
    prismMesh = null;
    prismGlassMat = null;
    prismEdges = null;
    prismEdgesMat = null;
    stageMesh = null;
    stageMat = null;
    stageEdges = null;
    stageEdgesMat = null;
    currentApexDeg = null;

    mediumGroup = null;
    mediumPadMat = null;
    mediumBorderMat = null;
    mediumLabel = null;

    monoGroup = null;
    incidentRay = null;
    entryReflectRay = null;
    internalRay = null;
    emergentRay = null;
    internalBounceRay = null;
    secondExitRay = null;

    leftNormalLine = null;
    rightNormalLine = null;
    baseNormalLine = null;
    undeviatedLine = null;
    backExtLine = null;

    i1Arc = null;
    r1Arc = null;
    i2Arc = null;
    deltaArc = null;
    apexArc = null;
    i1Label = null;
    i2Label = null;
    deltaLabel = null;
    apexLabel = null;

    entryDot = null;
    entryGlow = null;
    exitDot = null;
    exitGlow = null;

    whiteGroup = null;
    whiteIncidentRay = null;
    whiteInternalRays = [];
    whiteEmergentRays = [];
    whiteBounceRays = [];
    whiteInternalFanMesh = null;
    whiteExternalFanMesh = null;
    whiteSpectralSamples = [];

    screenGroup = null;
    screenCanvas = null;
    screenCtx = null;
    screenTexture = null;
  },
};

export default triangularPrismExperiment;
