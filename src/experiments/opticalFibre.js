import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  cauchyIndex,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  opticalFibreSolve,
  radToDeg,
  snellRefract,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const ENTRY_X = -3.8;
const FIBRE_LEN = 11.4;
const EXIT_X = ENTRY_X + FIBRE_LEN; // +7.6
const CLAD_THICKNESS = 0.55;
const BUFFER_THICKNESS = 0.22;
const INCIDENT_LEN = 4.2;
const EMERGENT_LEN = 2.6;
const CONE_LEN = 3.5;
const MAX_RAYS_PER_TRACE = 32;
const WHITE_SAMPLE_COUNT = 7;
const ARC_SEGMENTS = 28;
const FIBRE_CRADLE_HALF_SPAN = 3.2;

// Module-scoped state for clean update & disposal
let root = null;
let uiBridge = null;
let laser = null;

// Dynamic cutaway fibre group (rebuilt when coreDia or bendAngle changes)
let fibreGroup = null;
let builtCoreDia = null;
let builtBendAngle = null;
let coreGlassMat = null;
let coreSlabMat = null;
let coreEdgeMat = null;
let cladMat = null;
let cladEdgeMat = null;

// Surrounding medium visual cue (shown when n0 > 1.02)
let mediumGroup = null;
let mediumPadMat = null;
let mediumBorderMat = null;
let mediumLabel = null;

// Acceptance cone (±θ_max)
let coneGroup = null;
let coneWedgeMesh = null;
let coneWedgeMat = null;
let coneShellMesh = null;
let coneShellMat = null;
let coneEdgePos = null;
let coneEdgeNeg = null;
let coneRimArc = null;

// Incident ray & guides
let incidentRay = null;
let entryNormalLine = null;
let bounceNormalLine = null;
let theta0Arc = null;
let thetaCArc = null;

// Ray & bounce-dot pools
let rayPool = [];
let hitDotPool = [];
let exitRayPool = [];

// Floating labels
let coreLabel = null;
let cladLabel = null;
let coneLabel = null;
let theta0Label = null;
let thetaCLabel = null;
let statusLabel = null;

// Reusable scratch vectors
const _entry = new THREE.Vector3();
const _incDir = new THREE.Vector3();
const _incStart = new THREE.Vector3();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();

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

function updateArc(line, center, radius, angleStart, angleEnd, axisX, perpZ, color = null, yOffset = 0.04) {
  const attr = line.geometry.attributes.position;
  const count = attr.count;
  const y = center.y + yOffset;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const a = angleStart + (angleEnd - angleStart) * t;
    attr.setXYZ(
      i,
      center.x + Math.cos(a) * radius * axisX,
      y,
      center.z + Math.sin(a) * radius * perpZ
    );
  }
  attr.needsUpdate = true;
  if (color !== null) line.material.color.set(color);
}

function updateSpriteLabel(parent, currentSprite, text, options, position) {
  if (
    currentSprite &&
    currentSprite.userData.labelText === text &&
    currentSprite.userData.labelColor === (options.color || '') &&
    currentSprite.userData.labelBorder === (options.borderColor || '')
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
  sprite.userData.labelBorder = options.borderColor || '';
  sprite.position.copy(position);
  parent.add(sprite);
  return sprite;
}

function createHitMarker(coreRadius = 0.072, glowRadius = 0.175) {
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(coreRadius, 12, 12), coreMat);
  core.renderOrder = 18;

  const glowMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(glowRadius, 12, 12), glowMat);
  glow.renderOrder = 17;

  group.add(glow, core);
  group.userData.setState = (x, y, z, hex, scale = 1.0, opacity = 1.0) => {
    group.visible = true;
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    coreMat.color.set(hex);
    glowMat.color.set(hex);
    coreMat.opacity = 0.96 * opacity;
    glowMat.opacity = 0.38 * opacity;
  };
  group.visible = false;
  return group;
}

function makeSupportCradle(xPos, outerR, axisY) {
  const g = new THREE.Group();
  g.position.set(xPos, 0, 0);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45, metalness: 0.72 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.9 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });

  const cradleBottomY = Math.max(0.28, axisY - outerR - 0.14);

  // Saddle foot on optical rail
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.2, 1.78), darkMat);
  foot.position.y = 0.1;
  foot.castShadow = true;
  foot.receiveShadow = true;
  g.add(foot);

  // Post holder
  const holderH = Math.min(0.65, cradleBottomY * 0.65);
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, holderH, 14), darkMat);
  holder.position.y = 0.2 + holderH / 2;
  g.add(holder);

  const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.22, 10), brassMat);
  screw.rotation.x = Math.PI / 2;
  screw.position.set(0, 0.2 + holderH * 0.62, 0.24);
  g.add(screw);

  // Stainless rod
  const rodLen = Math.max(0.15, cradleBottomY - 0.18);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, rodLen, 14), steelMat);
  rod.position.y = 0.18 + rodLen / 2;
  g.add(rod);

  // Wide yoke cradling the cutaway fibre from below
  const yokeW = (outerR + 0.18) * 2;
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, yokeW), darkMat);
  yoke.position.y = cradleBottomY;
  yoke.castShadow = true;
  g.add(yoke);

  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.16), darkMat);
    cheek.position.set(0, cradleBottomY + 0.12, s * (outerR + 0.08));
    g.add(cheek);
  }

  return g;
}

function arcPointXZ(alpha, radius, Rc) {
  return [ENTRY_X + radius * Math.sin(alpha), Rc - radius * Math.cos(alpha)];
}

/**
 * Parametric lower half-tube surface swept along a circular arc in XZ.
 * prof ∈ [0, π]: 0 = outer wall (-Z at entry), π/2 = bottom, π = inner wall (+Z at entry).
 */
function buildSweptArcSurface(rho, phiMax, Rc, yBase, segArc = 56, segProf = 18, flipWinding = false) {
  const cols = segProf + 1;
  const positions = new Float32Array((segArc + 1) * cols * 3);
  const indices = [];

  let p = 0;
  for (let i = 0; i <= segArc; i += 1) {
    const alpha = (i / segArc) * phiMax;
    const sinA = Math.sin(alpha);
    const cosA = Math.cos(alpha);
    for (let j = 0; j <= segProf; j += 1) {
      const prof = (j / segProf) * Math.PI;
      const r = Rc + rho * Math.cos(prof);
      positions[p] = ENTRY_X + r * sinA;
      positions[p + 1] = yBase - rho * Math.sin(prof);
      positions[p + 2] = Rc - r * cosA;
      p += 3;
    }
  }

  for (let i = 0; i < segArc; i += 1) {
    for (let j = 0; j < segProf; j += 1) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = i * cols + (j + 1);
      const d = (i + 1) * cols + (j + 1);
      if (!flipWinding) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Flat horizontal annular ribbon lying on y = const, swept along the arc.
 */
function buildSweptArcRibbon(rInner, rOuter, phiMax, Rc, y, segArc = 56) {
  const positions = new Float32Array((segArc + 1) * 2 * 3);
  const indices = [];

  let p = 0;
  for (let i = 0; i <= segArc; i += 1) {
    const alpha = (i / segArc) * phiMax;
    const sinA = Math.sin(alpha);
    const cosA = Math.cos(alpha);

    positions[p] = ENTRY_X + rInner * sinA;
    positions[p + 1] = y;
    positions[p + 2] = Rc - rInner * cosA;
    p += 3;

    positions[p] = ENTRY_X + rOuter * sinA;
    positions[p + 1] = y;
    positions[p + 2] = Rc - rOuter * cosA;
    p += 3;
  }

  for (let i = 0; i < segArc; i += 1) {
    const a = i * 2;
    const c = a + 1;
    const b = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Curved rectangular rail swept along the arc between [rInner, rOuter] and [yBot, yTop].
 */
function buildSweptArcBand(rInner, rOuter, yBot, yTop, phiMax, Rc, segArc = 56) {
  const positions = [];
  const indices = [];

  const pushQuad = (p0, p1, p2, p3) => {
    const base = positions.length / 3;
    positions.push(...p0, ...p1, ...p2, ...p3);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };

  const pt = (alpha, r, y) => [ENTRY_X + r * Math.sin(alpha), y, Rc - r * Math.cos(alpha)];

  for (let i = 0; i < segArc; i += 1) {
    const a0 = (i / segArc) * phiMax;
    const a1 = ((i + 1) / segArc) * phiMax;

    const iB0 = pt(a0, rInner, yBot);
    const iB1 = pt(a1, rInner, yBot);
    const iT0 = pt(a0, rInner, yTop);
    const iT1 = pt(a1, rInner, yTop);
    const oB0 = pt(a0, rOuter, yBot);
    const oB1 = pt(a1, rOuter, yBot);
    const oT0 = pt(a0, rOuter, yTop);
    const oT1 = pt(a1, rOuter, yTop);

    // Top (+Y)
    pushQuad(iT0, iT1, oT0, oT1);
    // Bottom (-Y)
    pushQuad(oB0, oB1, iB0, iB1);
    // Outer wall (+er)
    pushQuad(oT0, oT1, oB0, oB1);
    // Inner wall (-er)
    pushQuad(iB0, iB1, iT0, iT1);
  }

  // Entry & exit end caps
  pushQuad(
    pt(0, rInner, yBot),
    pt(0, rInner, yTop),
    pt(0, rOuter, yBot),
    pt(0, rOuter, yTop)
  );
  pushQuad(
    pt(phiMax, rOuter, yBot),
    pt(phiMax, rOuter, yTop),
    pt(phiMax, rInner, yBot),
    pt(phiMax, rInner, yTop)
  );

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Flat semicircular annular end-cap sealing a lower half-tube at angle alpha.
 */
function buildHalfRingCap(rInner, rOuter, alpha, Rc, yBase, segProf = 28, reverseFace = false) {
  const positions = [];
  const indices = [];
  const sinA = Math.sin(alpha);
  const cosA = Math.cos(alpha);

  for (let j = 0; j <= segProf; j += 1) {
    const prof = (j / segProf) * Math.PI;
    const cp = Math.cos(prof);
    const sp = Math.sin(prof);

    const ri = Rc + rInner * cp;
    positions.push(ENTRY_X + ri * sinA, yBase - rInner * sp, Rc - ri * cosA);

    const ro = Rc + rOuter * cp;
    positions.push(ENTRY_X + ro * sinA, yBase - rOuter * sp, Rc - ro * cosA);
  }

  for (let j = 0; j < segProf; j += 1) {
    const a = j * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    if (!reverseFace) {
      indices.push(a, b, c, b, d, c);
    } else {
      indices.push(a, c, b, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a museum-grade cutaway step-index optical fibre.
 * When bendAngle < 0.5°, renders the sleek straight cutaway along X ∈ [ENTRY_X, EXIT_X].
 * When bendAngle >= 0.5°, sweeps the entire cutaway along a circular arc of constant
 * centerline length FIBRE_LEN bending toward +Z in the XZ plane.
 */
function buildCutawayFibre(coreDia, nCore, bendAngle = 0) {
  if (fibreGroup) {
    root.remove(fibreGroup);
    disposeObject3D(fibreGroup);
    fibreGroup = null;
  }

  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const rCore = coreDia / 2;
  const rClad = rCore + CLAD_THICKNESS;
  const rBuf = rClad + BUFFER_THICKNESS;
  const midX = (ENTRY_X + EXIT_X) / 2;
  const isBent = bendAngle >= 0.5;

  fibreGroup = new THREE.Group();
  fibreGroup.name = 'cutawayOpticalFibre';

  // ── Shared materials ──
  coreGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    roughness: 0.06,
    metalness: 0.0,
    transmission: 0.72,
    ior: nCore,
    thickness: coreDia * 0.85,
    transparent: true,
    opacity: 0.42,
    attenuationColor: new THREE.Color(0x0ea5e9),
    attenuationDistance: 9.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
  });

  coreSlabMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  coreEdgeMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  cladMat = new THREE.MeshStandardMaterial({
    color: 0x4c1d95,
    emissive: 0x1e1b4b,
    emissiveIntensity: 0.35,
    roughness: 0.32,
    metalness: 0.15,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  cladEdgeMat = new THREE.LineBasicMaterial({
    color: 0xa78bfa,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });

  const cladBandMat = new THREE.MeshBasicMaterial({
    color: 0x6d28d9,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const bufferMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.52,
  });

  const bufferBevelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.36,
    metalness: 0.78,
  });

  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.28,
    metalness: 0.88,
  });

  const glowRibbonMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const faceBarMat = new THREE.LineBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  const makeCollarGeom = () => {
    const collarShape = new THREE.Shape();
    collarShape.absarc(0, 0, rBuf + 0.06, Math.PI, Math.PI * 2, false);
    collarShape.lineTo(rClad - 0.01, 0);
    collarShape.absarc(0, 0, rClad - 0.01, Math.PI * 2, Math.PI, true);
    collarShape.closePath();
    const geom = new THREE.ExtrudeGeometry(collarShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 32,
    });
    geom.rotateY(Math.PI / 2);
    geom.translate(-0.05, 0, 0);
    return geom;
  };

  if (!isBent) {
    // ── Lower Half-Cylinder Core (3D cutaway depth below optical plane) ──
    const coreCylGeom = new THREE.CylinderGeometry(rCore, rCore, FIBRE_LEN, 36, 1, false, Math.PI, Math.PI);
    coreCylGeom.rotateZ(Math.PI / 2);
    const coreLower = new THREE.Mesh(coreCylGeom, coreGlassMat);
    coreLower.position.set(midX, axisY - 0.015, 0);
    coreLower.renderOrder = 3;
    fibreGroup.add(coreLower);

    // Horizontal Core Cutaway Slab on the optical plane (y = axisY)
    const corePlaneGeom = new THREE.PlaneGeometry(FIBRE_LEN, coreDia);
    corePlaneGeom.rotateX(-Math.PI / 2);
    const corePlane = new THREE.Mesh(corePlaneGeom, coreSlabMat);
    corePlane.position.set(midX, axisY - 0.012, 0);
    corePlane.renderOrder = 4;
    fibreGroup.add(corePlane);

    // ── Lower Half-Tube Cladding Jacket ──
    const cladShape = new THREE.Shape();
    cladShape.absarc(0, 0, rClad, Math.PI, Math.PI * 2, false);
    cladShape.lineTo(rCore, 0);
    cladShape.absarc(0, 0, rCore, Math.PI * 2, Math.PI, true);
    cladShape.closePath();
    const cladExtrude = new THREE.ExtrudeGeometry(cladShape, {
      depth: FIBRE_LEN,
      bevelEnabled: false,
      curveSegments: 32,
    });
    cladExtrude.rotateY(Math.PI / 2);
    const cladShell = new THREE.Mesh(cladExtrude, cladMat);
    cladShell.position.set(ENTRY_X, axisY - 0.015, 0);
    cladShell.renderOrder = 2;
    fibreGroup.add(cladShell);

    // Flat Cladding Cutaway Strips on each side of the core (z ∈ ±[rCore, rClad])
    const cladStripGeom = new THREE.PlaneGeometry(FIBRE_LEN, CLAD_THICKNESS);
    cladStripGeom.rotateX(-Math.PI / 2);
    for (const s of [-1, 1]) {
      const strip = new THREE.Mesh(cladStripGeom, cladBandMat);
      strip.position.set(midX, axisY - 0.014, s * (rCore + CLAD_THICKNESS / 2));
      strip.renderOrder = 3;
      fibreGroup.add(strip);
    }

    // ── Protective Outer Buffer Jacket (dark shell + bevel strips) ──
    const bufShape = new THREE.Shape();
    bufShape.absarc(0, 0, rBuf, Math.PI, Math.PI * 2, false);
    bufShape.lineTo(rClad, 0);
    bufShape.absarc(0, 0, rClad, Math.PI * 2, Math.PI, true);
    bufShape.closePath();
    const bufExtrude = new THREE.ExtrudeGeometry(bufShape, {
      depth: FIBRE_LEN,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.025,
      bevelSegments: 2,
      curveSegments: 32,
    });
    bufExtrude.rotateY(Math.PI / 2);
    const bufShell = new THREE.Mesh(bufExtrude, bufferMat);
    bufShell.position.set(ENTRY_X, axisY - 0.015, 0);
    bufShell.castShadow = true;
    bufShell.receiveShadow = true;
    fibreGroup.add(bufShell);

    // Top-edge buffer jacket trim rails (crisp in 2D top-down & 3D)
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(FIBRE_LEN + 0.06, 0.09, BUFFER_THICKNESS), bufferMat);
      rail.position.set(midX, axisY - 0.01, s * (rClad + BUFFER_THICKNESS / 2));
      fibreGroup.add(rail);

      const bevel = new THREE.Mesh(new THREE.BoxGeometry(FIBRE_LEN + 0.06, 0.03, 0.045), bufferBevelMat);
      bevel.position.set(midX, axisY + 0.038, s * (rClad + 0.025));
      fibreGroup.add(bevel);
    }

    // ── Machined End-Face Collar Rings at Entry & Exit ──
    const collarGeom = makeCollarGeom();
    for (const xFace of [ENTRY_X, EXIT_X]) {
      const faceOffset = xFace === ENTRY_X ? -0.05 : 0.05;
      const collar = new THREE.Mesh(collarGeom, collarMat);
      collar.position.set(xFace + faceOffset, axisY - 0.015, 0);
      fibreGroup.add(collar);
    }

    // ── Crisp glowing boundary lines on optical plane ──
    for (const s of [-1, 1]) {
      const z = s * rCore;
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ENTRY_X, axisY + 0.012, z),
        new THREE.Vector3(EXIT_X, axisY + 0.012, z),
      ]);
      const coreBoundary = new THREE.Line(lineGeom, coreEdgeMat);
      coreBoundary.renderOrder = 10;
      fibreGroup.add(coreBoundary);

      const glowRibbon = new THREE.Mesh(new THREE.PlaneGeometry(FIBRE_LEN, 0.055), glowRibbonMat);
      glowRibbon.rotation.x = -Math.PI / 2;
      glowRibbon.position.set(midX, axisY + 0.01, z);
      glowRibbon.renderOrder = 9;
      fibreGroup.add(glowRibbon);
    }

    for (const s of [-1, 1]) {
      const z = s * rClad;
      const lineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ENTRY_X, axisY + 0.012, z),
        new THREE.Vector3(EXIT_X, axisY + 0.012, z),
      ]);
      const cladBoundary = new THREE.Line(lineGeom, cladEdgeMat);
      cladBoundary.renderOrder = 9;
      fibreGroup.add(cladBoundary);
    }

    for (const xFace of [ENTRY_X, EXIT_X]) {
      const fGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(xFace, axisY + 0.018, -rCore),
        new THREE.Vector3(xFace, axisY + 0.018, rCore),
      ]);
      const fLine = new THREE.Line(fGeom, faceBarMat);
      fLine.renderOrder = 11;
      fibreGroup.add(fLine);
    }

    // Faint optical centerline axis inside the core
    const centerDash = createDashedLine(
      new THREE.Vector3(ENTRY_X, axisY + 0.008, 0),
      new THREE.Vector3(EXIT_X, axisY + 0.008, 0),
      0x38bdf8,
      0.28,
      0.22,
      0.26
    );
    fibreGroup.add(centerDash);

    // ── Two anodized pedestal V-cradles resting on bench rail (y = 0) ──
    fibreGroup.add(makeSupportCradle(midX - FIBRE_CRADLE_HALF_SPAN, rBuf, axisY));
    fibreGroup.add(makeSupportCradle(midX + FIBRE_CRADLE_HALF_SPAN, rBuf, axisY));
  } else {
    // ── Bent Cutaway Optical Fibre along Circular Arc (constant length FIBRE_LEN → +Z) ──
    const phiMax = degToRad(bendAngle);
    const Rc = FIBRE_LEN / phiMax;
    const segArc = Math.max(40, Math.round(bendAngle * 0.95));
    const yBase = axisY - 0.015;

    // 1. Core lower half-cylinder + flat cutaway slab + end caps
    const coreLower = new THREE.Mesh(
      buildSweptArcSurface(rCore, phiMax, Rc, yBase, segArc, 18, false),
      coreGlassMat
    );
    coreLower.renderOrder = 3;
    fibreGroup.add(coreLower);

    const coreCap0 = new THREE.Mesh(buildHalfRingCap(0, rCore, 0, Rc, yBase, 24, true), coreGlassMat);
    const coreCap1 = new THREE.Mesh(buildHalfRingCap(0, rCore, phiMax, Rc, yBase, 24, false), coreGlassMat);
    coreCap0.renderOrder = 3;
    coreCap1.renderOrder = 3;
    fibreGroup.add(coreCap0, coreCap1);

    const corePlane = new THREE.Mesh(
      buildSweptArcRibbon(Rc - rCore, Rc + rCore, phiMax, Rc, axisY - 0.012, segArc),
      coreSlabMat
    );
    corePlane.renderOrder = 4;
    fibreGroup.add(corePlane);

    // 2. Cladding lower half-tube shell + end caps + flat cutaway strips
    const cladOuter = new THREE.Mesh(
      buildSweptArcSurface(rClad, phiMax, Rc, yBase, segArc, 18, false),
      cladMat
    );
    const cladInner = new THREE.Mesh(
      buildSweptArcSurface(rCore, phiMax, Rc, yBase, segArc, 16, true),
      cladMat
    );
    cladOuter.renderOrder = 2;
    cladInner.renderOrder = 2;
    fibreGroup.add(cladOuter, cladInner);

    const cladCap0 = new THREE.Mesh(buildHalfRingCap(rCore, rClad, 0, Rc, yBase, 24, true), cladMat);
    const cladCap1 = new THREE.Mesh(buildHalfRingCap(rCore, rClad, phiMax, Rc, yBase, 24, false), cladMat);
    cladCap0.renderOrder = 2;
    cladCap1.renderOrder = 2;
    fibreGroup.add(cladCap0, cladCap1);

    const cladStripIn = new THREE.Mesh(
      buildSweptArcRibbon(Rc - rClad, Rc - rCore, phiMax, Rc, axisY - 0.014, segArc),
      cladBandMat
    );
    const cladStripOut = new THREE.Mesh(
      buildSweptArcRibbon(Rc + rCore, Rc + rClad, phiMax, Rc, axisY - 0.014, segArc),
      cladBandMat
    );
    cladStripIn.renderOrder = 3;
    cladStripOut.renderOrder = 3;
    fibreGroup.add(cladStripIn, cladStripOut);

    // 3. Protective Outer Buffer Jacket + top trim rails & bevels
    const bufOuter = new THREE.Mesh(
      buildSweptArcSurface(rBuf, phiMax, Rc, yBase, segArc, 18, false),
      bufferMat
    );
    bufOuter.castShadow = true;
    bufOuter.receiveShadow = true;
    fibreGroup.add(bufOuter);

    const bufInner = new THREE.Mesh(
      buildSweptArcSurface(rClad, phiMax, Rc, yBase, segArc, 14, true),
      bufferMat
    );
    fibreGroup.add(bufInner);

    fibreGroup.add(new THREE.Mesh(buildHalfRingCap(rClad, rBuf, 0, Rc, yBase, 24, true), bufferMat));
    fibreGroup.add(new THREE.Mesh(buildHalfRingCap(rClad, rBuf, phiMax, Rc, yBase, 24, false), bufferMat));

    // Curved top-edge buffer rails & machined bevel strips
    const railPairs = [
      [Rc - rBuf, Rc - rClad],
      [Rc + rClad, Rc + rBuf],
    ];
    for (const [r0, r1] of railPairs) {
      const rail = new THREE.Mesh(
        buildSweptArcBand(r0, r1, axisY - 0.055, axisY + 0.035, phiMax, Rc, segArc),
        bufferMat
      );
      fibreGroup.add(rail);
    }
    const bevelPairs = [
      [Rc - rClad - 0.0475, Rc - rClad - 0.0025],
      [Rc + rClad + 0.0025, Rc + rClad + 0.0475],
    ];
    for (const [r0, r1] of bevelPairs) {
      const bevel = new THREE.Mesh(
        buildSweptArcBand(r0, r1, axisY + 0.023, axisY + 0.053, phiMax, Rc, segArc),
        bufferBevelMat
      );
      fibreGroup.add(bevel);
    }

    // 4. Machined End-Face Collar Rings at entry (α = 0) & exit (α = Φ)
    const collarGeom = makeCollarGeom();
    for (const alpha of [0, phiMax]) {
      const dirSign = alpha === 0 ? -1 : 1;
      const [cx, cz] = arcPointXZ(alpha, Rc, Rc);
      const collar = new THREE.Mesh(collarGeom, collarMat);
      collar.position.set(
        cx + dirSign * 0.05 * Math.cos(alpha),
        yBase,
        cz + dirSign * 0.05 * Math.sin(alpha)
      );
      collar.rotation.y = -alpha;
      fibreGroup.add(collar);
    }

    // 5. Crisp glowing core–cladding boundary curves & additive glow ribbons
    for (const rWall of [Rc - rCore, Rc + rCore]) {
      const pts = [];
      for (let i = 0; i <= segArc; i += 1) {
        const a = (i / segArc) * phiMax;
        const [x, z] = arcPointXZ(a, rWall, Rc);
        pts.push(new THREE.Vector3(x, axisY + 0.012, z));
      }
      const coreBoundary = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), coreEdgeMat);
      coreBoundary.renderOrder = 10;
      fibreGroup.add(coreBoundary);

      const glowRibbon = new THREE.Mesh(
        buildSweptArcRibbon(rWall - 0.028, rWall + 0.028, phiMax, Rc, axisY + 0.01, segArc),
        glowRibbonMat
      );
      glowRibbon.renderOrder = 9;
      fibreGroup.add(glowRibbon);
    }

    // Cladding–buffer outer boundary curves
    for (const rWall of [Rc - rClad, Rc + rClad]) {
      const pts = [];
      for (let i = 0; i <= segArc; i += 1) {
        const a = (i / segArc) * phiMax;
        const [x, z] = arcPointXZ(a, rWall, Rc);
        pts.push(new THREE.Vector3(x, axisY + 0.012, z));
      }
      const cladBoundary = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cladEdgeMat);
      cladBoundary.renderOrder = 9;
      fibreGroup.add(cladBoundary);
    }

    // Entry & exit flat end-face highlight bars
    for (const alpha of [0, phiMax]) {
      const [x0, z0] = arcPointXZ(alpha, Rc - rCore, Rc);
      const [x1, z1] = arcPointXZ(alpha, Rc + rCore, Rc);
      const fLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x0, axisY + 0.018, z0),
          new THREE.Vector3(x1, axisY + 0.018, z1),
        ]),
        faceBarMat
      );
      fLine.renderOrder = 11;
      fibreGroup.add(fLine);
    }

    // Faint optical centerline dashed arc
    const centerPts = [];
    for (let i = 0; i <= segArc; i += 1) {
      const a = (i / segArc) * phiMax;
      const [x, z] = arcPointXZ(a, Rc, Rc);
      centerPts.push(new THREE.Vector3(x, axisY + 0.008, z));
    }
    const centerDashGeom = new THREE.BufferGeometry().setFromPoints(centerPts);
    const centerDashMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      dashSize: 0.22,
      gapSize: 0.26,
      depthWrite: false,
    });
    const centerDash = new THREE.Line(centerDashGeom, centerDashMat);
    centerDash.computeLineDistances();
    centerDash.renderOrder = 8;
    fibreGroup.add(centerDash);

    // 6. Two anodized pedestal V-cradles positioned tangentially along the arc
    for (const frac of [0.22, 0.78]) {
      const alpha = frac * phiMax;
      const [cx, cz] = arcPointXZ(alpha, Rc, Rc);
      const cradle = makeSupportCradle(0, rBuf, axisY);
      cradle.position.set(cx, 0, cz);
      cradle.rotation.y = -alpha;
      fibreGroup.add(cradle);
    }
  }

  root.add(fibreGroup);
  builtCoreDia = coreDia;
  builtBendAngle = bendAngle;
}

function buildMediumCue(axisY) {
  const group = new THREE.Group();
  group.name = 'externalMediumPad';
  group.visible = false;

  const padW = 5.4;
  const padZ = 8.4;
  const padX = ENTRY_X - padW / 2 - 0.04;
  const padY = axisY - 1.55;

  const padGeom = new THREE.PlaneGeometry(padW, padZ);
  padGeom.rotateX(-Math.PI / 2);
  mediumPadMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pad = new THREE.Mesh(padGeom, mediumPadMat);
  pad.position.set(padX, padY, 0);
  pad.renderOrder = 1;
  group.add(pad);

  const hw = padW / 2;
  const hz = padZ / 2;
  const borderGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(padX - hw, axisY - 0.02, -hz),
    new THREE.Vector3(ENTRY_X - 0.04, axisY - 0.02, -hz),
    new THREE.Vector3(ENTRY_X - 0.04, axisY - 0.02, hz),
    new THREE.Vector3(padX - hw, axisY - 0.02, hz),
  ]);
  mediumBorderMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  group.add(new THREE.LineLoop(borderGeom, mediumBorderMat));
  return group;
}

function buildAcceptanceCone(axisY) {
  const group = new THREE.Group();
  group.name = 'acceptanceCone';

  // Flat 2D wedge sector on the optical plane (vivid in both 2D top-down & 3D)
  const wedgeGeom = new THREE.BufferGeometry();
  const wedgePos = new Float32Array((ARC_SEGMENTS + 2) * 3);
  wedgeGeom.setAttribute('position', new THREE.BufferAttribute(wedgePos, 3));
  const wedgeIdx = [];
  for (let i = 1; i <= ARC_SEGMENTS; i += 1) {
    wedgeIdx.push(0, i, i + 1);
  }
  wedgeGeom.setIndex(wedgeIdx);

  coneWedgeMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  coneWedgeMesh = new THREE.Mesh(wedgeGeom, coneWedgeMat);
  coneWedgeMesh.renderOrder = 5;
  group.add(coneWedgeMesh);

  // Subtle 3D open half-cone shell opening toward -X
  const shellGeom = new THREE.ConeGeometry(1, CONE_LEN, 36, 1, true);
  // Default cone tip is +Y, base is -Y. Rotate so tip is at +X (entry face) and opens toward -X.
  shellGeom.translate(0, -CONE_LEN / 2, 0);
  shellGeom.rotateZ(-Math.PI / 2);
  coneShellMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.09,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  coneShellMesh = new THREE.Mesh(shellGeom, coneShellMat);
  coneShellMesh.position.set(ENTRY_X, axisY, 0);
  coneShellMesh.renderOrder = 6;
  group.add(coneShellMesh);

  // Dashed edge rays along +θ_max and -θ_max
  const zeroPt = new THREE.Vector3(ENTRY_X, axisY + 0.02, 0);
  coneEdgePos = createDashedLine(zeroPt, zeroPt.clone().setX(ENTRY_X - CONE_LEN), 0x22d3ee, 0.22, 0.14, 0.85);
  coneEdgeNeg = createDashedLine(zeroPt, zeroPt.clone().setX(ENTRY_X - CONE_LEN), 0x22d3ee, 0.22, 0.14, 0.85);
  coneEdgePos.renderOrder = 12;
  coneEdgeNeg.renderOrder = 12;
  group.add(coneEdgePos, coneEdgeNeg);

  // Rim arc connecting the two edges
  coneRimArc = createSolidLine(ARC_SEGMENTS + 1, 0x22d3ee, 0.65);
  group.add(coneRimArc);

  return group;
}

function updateAcceptanceCone(acceptRad, axisY, toneColor) {
  const show = acceptRad > degToRad(0.6);
  coneGroup.visible = show;
  if (!show) return;

  const clamped = Math.min(degToRad(86), acceptRad);
  const sinA = Math.sin(clamped);
  const cosA = Math.cos(clamped);

  // Wedge sector vertices on XZ plane
  const attr = coneWedgeMesh.geometry.attributes.position;
  attr.setXYZ(0, ENTRY_X, axisY + 0.006, 0);
  const rimAttr = coneRimArc.geometry.attributes.position;
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const t = i / ARC_SEGMENTS;
    const a = -clamped + 2 * clamped * t;
    const x = ENTRY_X - Math.cos(a) * CONE_LEN;
    const z = Math.sin(a) * CONE_LEN;
    attr.setXYZ(i + 1, x, axisY + 0.006, z);
    rimAttr.setXYZ(i, x, axisY + 0.02, z);
  }
  attr.needsUpdate = true;
  rimAttr.needsUpdate = true;

  // Cone shell radius matches sin/cos opening cleanly
  const rOpen = CONE_LEN * Math.tan(Math.min(degToRad(78), clamped));
  const axialLen = Math.min(CONE_LEN, CONE_LEN * cosA);
  coneShellMesh.scale.set(axialLen / CONE_LEN, Math.max(0.05, rOpen), Math.max(0.05, rOpen));

  coneWedgeMat.color.set(toneColor);
  coneShellMat.color.set(toneColor);
  coneRimArc.material.color.set(toneColor);

  _pA.set(ENTRY_X, axisY + 0.02, 0);
  _pB.set(ENTRY_X - cosA * CONE_LEN, axisY + 0.02, sinA * CONE_LEN);
  coneEdgePos.setEndpoints(_pA, _pB, toneColor, 0.85);
  _pB.set(ENTRY_X - cosA * CONE_LEN, axisY + 0.02, -sinA * CONE_LEN);
  coneEdgeNeg.setEndpoints(_pA, _pB, toneColor, 0.85);
}

/**
 * Exact ray-circle intersection tracing inside a macrobent step-index optical fibre.
 * Uses fibre-local XZ coordinates where entry center is (0, 0) and center of curvature is (0, Rc).
 */
function traceBentOpticalFibre(theta0Deg, n0, nCore, nClad, coreRadius, fibreLen, bendAngleDeg) {
  const canGuide = nCore > nClad;
  const criticalAngle = canGuide ? Math.asin(nClad / nCore) : null;
  const na = canGuide ? Math.sqrt(nCore * nCore - nClad * nClad) : 0;
  const sinMax = n0 > 0 ? na / n0 : 0;
  const acceptanceAngle = sinMax >= 1 ? Math.PI / 2 : canGuide ? Math.asin(sinMax) : 0;

  const theta0 = degToRad(theta0Deg);
  const sinCore = (n0 / nCore) * Math.sin(theta0);
  const entersCore = Math.abs(sinCore) < 1;
  const thetaCore = entersCore ? Math.asin(sinCore) : Math.PI / 2;

  const phiMax = degToRad(bendAngleDeg);
  const Rc = fibreLen / phiMax;
  const rIn = Math.max(0.05, Rc - coreRadius);
  const rOut = Rc + coreRadius;
  const cx = 0;
  const cz = Rc;

  // Exit plane at angle alpha = phiMax
  const tx = Math.cos(phiMax);
  const tz = Math.sin(phiMax);
  const erX = Math.sin(phiMax);
  const erZ = -Math.cos(phiMax);

  let px = 0;
  let pz = 0;
  let dx = Math.cos(thetaCore);
  let dz = Math.sin(thetaCore);

  const segments = [];
  let bounces = 0;
  let leaked = false;
  let reachedExit = false;
  let minWallIncidence = Math.PI / 2;
  let exitPos = null;
  let exitDir = null;
  const eps = 1e-4;

  const solveCircleHit = (radius) => {
    const ox = px - cx;
    const oz = pz - cz;
    const b = ox * dx + oz * dz;
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return Infinity;
    const sd = Math.sqrt(disc);
    const t1 = -b - sd;
    const t2 = -b + sd;
    let best = Infinity;
    for (const t of [t1, t2]) {
      if (t > eps && t < best) {
        const qx = px + dx * t;
        const qz = pz + dz * t;
        const alpha = Math.atan2(qx - cx, cz - qz);
        if (alpha >= -1e-3 && alpha <= phiMax + 1e-3) {
          best = t;
        }
      }
    }
    return best;
  };

  if (!entersCore) {
    return {
      canGuide,
      na,
      criticalAngle,
      acceptanceAngle,
      theta0,
      thetaCore,
      wallIncidence: 0,
      minWallIncidence: 0,
      isGuided: false,
      bounces: 0,
      segments,
      Rc,
      exitPos: null,
      exitDir: null,
      exitNormalOut: { x: tx, z: tz },
      transmittance: 0,
    };
  }

  for (let step = 0; step < MAX_RAYS_PER_TRACE - 2; step += 1) {
    const tOut = solveCircleHit(rOut);
    const tIn = solveCircleHit(rIn);

    // Intersection with exit plane (Q - C) · T(phiMax) = 0
    let tExit = Infinity;
    const denom = dx * tx + dz * tz;
    if (Math.abs(denom) > 1e-7) {
      const tCand = -((px - cx) * tx + (pz - cz) * tz) / denom;
      if (tCand > eps) {
        const qx = px + dx * tCand;
        const qz = pz + dz * tCand;
        const rExit = (qx - cx) * erX + (qz - cz) * erZ;
        if (rExit >= rIn - 1e-4 && rExit <= rOut + 1e-4) {
          tExit = tCand;
        }
      }
    }

    const tHit = Math.min(tOut, tIn, tExit);
    if (!Number.isFinite(tHit)) {
      break;
    }

    const qx = px + dx * tHit;
    const qz = pz + dz * tHit;

    if (tExit <= tOut && tExit <= tIn) {
      segments.push({
        x1: px,
        y1: pz,
        x2: qx,
        y2: qz,
        tir: false,
        leaked: false,
      });
      reachedExit = true;
      exitPos = { x: qx, z: qz };
      exitDir = { x: dx, z: dz };
      break;
    }

    const isOuter = tOut <= tIn;
    const rx = qx - cx;
    const rz = qz - cz;
    const rLen = Math.hypot(rx, rz) || 1;
    // Inward normal pointing from hit wall back into the core medium
    const nx = isOuter ? -rx / rLen : rx / rLen;
    const nz = isOuter ? -rz / rLen : rz / rLen;

    const snell = snellRefract(
      new THREE.Vector3(dx, 0, dz),
      new THREE.Vector3(nx, 0, nz),
      nCore,
      nClad
    );

    const wallAngle = snell.theta1;
    minWallIncidence = Math.min(minWallIncidence, wallAngle);
    bounces += 1;

    if (canGuide && snell.tir) {
      segments.push({
        x1: px,
        y1: pz,
        x2: qx,
        y2: qz,
        tir: true,
        leaked: false,
        wall: isOuter ? 'out' : 'in',
        wallIncidence: wallAngle,
        normalX: nx,
        normalZ: nz,
        inDirX: -dx,
        inDirZ: -dz,
      });
      px = qx;
      pz = qz;
      dx = snell.reflected.x;
      dz = snell.reflected.z;
    } else {
      leaked = true;
      segments.push({
        x1: px,
        y1: pz,
        x2: qx,
        y2: qz,
        tir: false,
        leaked: true,
        wall: isOuter ? 'out' : 'in',
        wallIncidence: wallAngle,
        normalX: nx,
        normalZ: nz,
        inDirX: -dx,
        inDirZ: -dz,
      });
      const leakDir = snell.refracted || new THREE.Vector3(-nx, 0, -nz);
      const ldx = leakDir.x;
      const ldz = leakDir.z;
      const cosOut = Math.max(0.28, Math.abs(ldx * -nx + ldz * -nz));
      const leakLen = Math.min(3.5, Math.max(1.5, (CLAD_THICKNESS + BUFFER_THICKNESS) / cosOut + 1.15));
      segments.push({
        x1: qx,
        y1: qz,
        x2: qx + ldx * leakLen,
        y2: qz + ldz * leakLen,
        tir: false,
        leaked: true,
        isExitLeak: true,
      });
      break;
    }
  }

  const isGuided = canGuide && !leaked && reachedExit;
  return {
    canGuide,
    na,
    criticalAngle,
    acceptanceAngle,
    theta0,
    thetaCore,
    wallIncidence: minWallIncidence,
    minWallIncidence,
    isGuided,
    bounces,
    segments,
    Rc,
    exitPos,
    exitDir,
    exitNormalOut: { x: tx, z: tz },
    transmittance: isGuided ? 0.96 : canGuide ? 0.08 : 0.0,
  };
}

/**
 * Unified solver switching cleanly between straight fibre and exact bent ray-circle trace.
 */
function solveFibreRay(theta0Deg, n0, nCore, nClad, coreRadius, fibreLen, bendAngleDeg) {
  if (bendAngleDeg >= 0.5) {
    return traceBentOpticalFibre(theta0Deg, n0, nCore, nClad, coreRadius, fibreLen, bendAngleDeg);
  }
  const sol = opticalFibreSolve(theta0Deg, n0, nCore, nClad, coreRadius, fibreLen);
  return {
    ...sol,
    minWallIncidence: sol.wallIncidence,
    Rc: Infinity,
    exitPos:
      sol.isGuided && sol.segments.length > 0
        ? { x: fibreLen, z: sol.segments[sol.segments.length - 1].y2 }
        : null,
    exitDir:
      sol.isGuided && sol.segments.length > 0
        ? (() => {
            const last = sol.segments[sol.segments.length - 1];
            const ddx = last.x2 - last.x1;
            const ddz = last.y2 - last.y1;
            const l = Math.hypot(ddx, ddz) || 1;
            return { x: ddx / l, z: ddz / l };
          })()
        : null,
    exitNormalOut: { x: 1, z: 0 },
  };
}

/**
 * Unpolarized Fresnel reflectance at flat entry face (n0 -> nCore) at angle theta0Deg.
 */
function entryFresnelReflectance(theta0Deg, n0, nCore) {
  const th0 = degToRad(theta0Deg);
  const sinC = (n0 / nCore) * Math.sin(th0);
  if (Math.abs(sinC) >= 1) return 1.0;
  const cosI = Math.cos(th0);
  const cosT = Math.sqrt(Math.max(0, 1 - sinC * sinC));
  const rs = (n0 * cosI - nCore * cosT) / (n0 * cosI + nCore * cosT);
  const rp = (n0 * cosT - nCore * cosI) / (n0 * cosT + nCore * cosI);
  return Math.max(0, Math.min(1, 0.5 * (rs * rs + rp * rp)));
}

const opticalFibreExperiment = {
  id: 'opticalFibre',
  title: 'Optical Fibre & TIR',
  shortTitle: 'Optical Fibre',
  formulaPreview: 'NA = √(n₁² − n₂²)',
  description:
    'Trace zig-zagging total internal reflection inside a step-index optical fibre. Adjust launch angle, refractive indices, and light source to explore the acceptance cone, cladding leakage, and chromatic dispersion.',
  iconSvg: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M1.5 5h15M1.5 13h15" opacity="0.55"/>
    <path d="M1.5 9.5L4.8 5.2L9.2 12.8L13.5 5.2L16.5 9.5"/>
  </svg>`,
  cameraPreset: {
    pos3D: [0.4, 7.2, 16.2],
    target3D: [0.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'top',
    orthoHeight: 10.6,
    target2D: [0.6, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
  },
  defaultParams: {
    theta0: 22,
    nCore: 1.54,
    nClad: 1.44,
    n0: 1.0,
    coreDia: 1.6,
    bendAngle: 0,
    wavelength: 520,
    sourceMode: 'mono',
  },
  controls: [
    {
      type: 'segmented',
      key: 'sourceMode',
      label: 'Light Source',
      options: [
        { label: 'Monochromatic', value: 'mono' },
        { label: 'White Light', value: 'white' },
      ],
    },
    {
      type: 'range',
      key: 'theta0',
      label: 'Launch angle θ₀',
      min: 0,
      max: 75,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      type: 'range',
      key: 'nCore',
      label: 'Core index n_core',
      min: 1.35,
      max: 2.0,
      step: 0.01,
      decimals: 2,
      hint: 'Silica core ≈ 1.46–1.54 · High-index glass ≈ 1.65+',
    },
    {
      type: 'range',
      key: 'nClad',
      label: 'Cladding index n_clad',
      min: 1.0,
      max: 1.8,
      step: 0.01,
      decimals: 2,
      hint: 'Must satisfy n_core > n_clad for TIR guidance',
    },
    {
      type: 'range',
      key: 'n0',
      label: 'External medium n₀',
      min: 1.0,
      max: 1.5,
      step: 0.01,
      decimals: 2,
      hint: 'Air = 1.00 · Water = 1.33',
    },
    {
      type: 'range',
      key: 'coreDia',
      label: 'Visual core diameter',
      min: 0.8,
      max: 2.4,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      type: 'range',
      key: 'bendAngle',
      label: 'Fibre Bend Angle',
      min: 0,
      max: 85,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: 'Curve the fibre to demonstrate macrobending TIR loss',
    },
    {
      type: 'range',
      key: 'wavelength',
      label: 'Wavelength λ',
      min: 380,
      max: 700,
      step: 2,
      unit: 'nm',
      decimals: 0,
      isWavelength: true,
      enabledWhen: (p) => p.sourceMode === 'mono',
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    root = new THREE.Group();
    root.name = 'opticalFibreExperiment';
    scene.add(root);

    // Subtle external medium cue when n0 > 1.02
    mediumGroup = buildMediumCue(axisY);
    root.add(mediumGroup);

    // Cutaway step-index optical fibre
    builtCoreDia = null;
    builtBendAngle = null;
    buildCutawayFibre(this.defaultParams.coreDia, this.defaultParams.nCore, this.defaultParams.bendAngle);

    // Acceptance cone
    coneGroup = buildAcceptanceCone(axisY);
    root.add(coneGroup);

    // Load laser emitter asset
    laser = await loadAsset('laserSource', { color: wavelengthToRGB(this.defaultParams.wavelength).hex });
    root.add(laser);

    // Incident beam
    incidentRay = createLaserRay(0x22c55e, 0.04, 0.11);
    root.add(incidentRay);

    // Pooled internal / leaked ray segments (enough for white-light 7-ray dispersion)
    rayPool = [];
    for (let i = 0; i < WHITE_SAMPLE_COUNT * MAX_RAYS_PER_TRACE; i += 1) {
      const r = createLaserRay(0x38bdf8, 0.032, 0.088);
      r.visible = false;
      root.add(r);
      rayPool.push(r);
    }

    // Pooled emergent exit rays (up to 7 for white light)
    exitRayPool = [];
    for (let i = 0; i < WHITE_SAMPLE_COUNT; i += 1) {
      const r = createLaserRay(0x38bdf8, 0.034, 0.095);
      r.visible = false;
      root.add(r);
      exitRayPool.push(r);
    }

    // Pooled bounce hit dots
    hitDotPool = [];
    for (let i = 0; i < MAX_RAYS_PER_TRACE * 3; i += 1) {
      const dot = createHitMarker(0.068, 0.165);
      root.add(dot);
      hitDotPool.push(dot);
    }

    // Dashed surface normals
    entryNormalLine = createDashedLine(
      new THREE.Vector3(ENTRY_X - 2.6, axisY + 0.02, 0),
      new THREE.Vector3(ENTRY_X + 2.2, axisY + 0.02, 0),
      0x94a3b8,
      0.2,
      0.14,
      0.72
    );
    bounceNormalLine = createDashedLine(
      new THREE.Vector3(0, axisY + 0.02, -1),
      new THREE.Vector3(0, axisY + 0.02, 1),
      0x94a3b8,
      0.18,
      0.12,
      0.78
    );
    bounceNormalLine.visible = false;
    root.add(entryNormalLine, bounceNormalLine);

    // Angle indicator arcs
    theta0Arc = createSolidLine(ARC_SEGMENTS + 1, 0x38bdf8, 0.9);
    thetaCArc = createSolidLine(ARC_SEGMENTS + 1, 0x34d399, 0.9);
    theta0Arc.visible = false;
    thetaCArc.visible = false;
    root.add(theta0Arc, thetaCArc);
  },

  update(params) {
    if (!root || !laser) return;

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
    const theta0 = Number(params.theta0 ?? 22);
    const nCore = Number(params.nCore ?? 1.54);
    const nClad = Number(params.nClad ?? 1.44);
    const n0 = Number(params.n0 ?? 1.0);
    const coreDia = Number(params.coreDia ?? 1.6);
    const bendAngle = Number(params.bendAngle ?? 0);
    const isBent = bendAngle >= 0.5;
    const wavelength = Number(params.wavelength ?? 520);
    const isWhite = params.sourceMode === 'white';
    const rCore = coreDia / 2;
    const rClad = rCore + CLAD_THICKNESS;
    const rBuf = rClad + BUFFER_THICKNESS;

    // Rebuild fibre geometry cleanly only when coreDia or bend state changes
    const prevWasBent = builtBendAngle !== null && builtBendAngle >= 0.5;
    const bendChanged =
      builtBendAngle === null ||
      prevWasBent !== isBent ||
      (isBent && Math.abs(builtBendAngle - bendAngle) > 1e-3);
    if (builtCoreDia === null || Math.abs(builtCoreDia - coreDia) > 1e-4 || bendChanged) {
      buildCutawayFibre(coreDia, nCore, bendAngle);
    }

    // Update glass visual density with refractive indices
    if (coreGlassMat) {
      coreGlassMat.ior = nCore;
      const t = Math.max(0, Math.min(1, (nCore - 1.35) / 0.65));
      coreGlassMat.color.setRGB(0.32 - 0.1 * t, 0.78 - 0.12 * t, 1.0);
      coreGlassMat.opacity = 0.28 + 0.3 * t;
    }
    if (coreSlabMat) {
      const t = Math.max(0, Math.min(1, (nCore - 1.35) / 0.65));
      coreSlabMat.opacity = 0.11 + 0.13 * t;
    }
    if (cladMat) {
      const t = Math.max(0, Math.min(1, (nClad - 1.0) / 0.8));
      cladMat.opacity = 0.32 + 0.28 * t;
    }
    const canGuideBase = nCore > nClad;
    if (coreEdgeMat) {
      coreEdgeMat.color.set(canGuideBase ? 0x7dd3fc : 0xfb7185);
    }

    // External medium cue
    const showMedium = n0 > 1.02;
    mediumGroup.visible = showMedium;
    if (showMedium) {
      const mt = Math.max(0, Math.min(1, (n0 - 1.0) / 0.5));
      mediumPadMat.opacity = 0.08 + 0.14 * mt;
      mediumBorderMat.opacity = 0.24 + 0.3 * mt;
      mediumLabel = updateSpriteLabel(
        root,
        mediumLabel,
        `n₀ = ${n0.toFixed(2)}`,
        {
          fontSize: 24,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.82)',
          borderColor: 'rgba(56, 189, 248, 0.4)',
          paddingX: 11,
          paddingY: 5,
          scale: 0.0098,
        },
        new THREE.Vector3(ENTRY_X - 4.35, axisY + 0.06, -3.5)
      );
      mediumLabel.visible = true;
    } else if (mediumLabel) {
      mediumLabel.visible = false;
    }

    // Base monochromatic / nominal solution
    const baseSol = solveFibreRay(theta0, n0, nCore, nClad, rCore, FIBRE_LEN, bendAngle);
    const acceptDeg = baseSol.canGuide ? radToDeg(baseSol.acceptanceAngle) : 0;
    const critDeg = baseSol.criticalAngle !== null ? radToDeg(baseSol.criticalAngle) : null;
    const minWallDeg = radToDeg(baseSol.minWallIncidence);
    const wallDeg = minWallDeg;

    // Beam color
    const monoRgb = wavelengthToRGB(wavelength);
    const incidentHex = isWhite ? 0xf8fafc : monoRgb.hex;

    // Position laser source aiming cleanly at (ENTRY_X, axisY, 0) from angle θ₀
    const theta0Rad = degToRad(theta0);
    _entry.set(ENTRY_X, axisY, 0);
    _incDir.set(Math.cos(theta0Rad), 0, Math.sin(theta0Rad)).normalize();
    _incStart.copy(_entry).addScaledVector(_incDir, -INCIDENT_LEN);

    const apertureX = laser.userData?.apertureOffset?.x ?? 1.27;
    laser.rotation.set(0, -Math.atan2(_incDir.z, _incDir.x), 0);
    laser.position.set(
      _incStart.x - _incDir.x * apertureX,
      0,
      _incStart.z - _incDir.z * apertureX
    );
    if (typeof laser.userData?.setColor === 'function') {
      laser.userData.setColor(incidentHex);
    }

    // Incident beam
    incidentRay.setEndpoints(_incStart, _entry, isWhite ? 0.92 : 1.0, incidentHex);

    // Acceptance cone visual (±θ_max)
    const coneColor = !baseSol.canGuide ? 0xf43f5e : baseSol.isGuided ? 0x22d3ee : 0xf59e0b;
    updateAcceptanceCone(baseSol.acceptanceAngle, axisY, coneColor);

    // Hide pooled meshes before repopulating
    for (const r of rayPool) r.visible = false;
    for (const d of hitDotPool) d.visible = false;
    for (const e of exitRayPool) e.visible = false;

    let rayIdx = 0;
    let dotIdx = 0;
    let exitIdx = 0;
    let anyGuided = false;
    let anyLeaked = false;
    let firstLeakPt = null;
    let guidedExitPt = null;

    const pushRay = (x1, z1, x2, z2, hex, opacity = 0.95) => {
      if (rayIdx >= rayPool.length) return;
      _pA.set(x1, axisY, z1);
      _pB.set(x2, axisY, z2);
      rayPool[rayIdx].setEndpoints(_pA, _pB, opacity, hex);
      rayIdx += 1;
    };

    const pushDot = (x, z, hex, scale = 1.0, opacity = 1.0) => {
      if (dotIdx >= hitDotPool.length) return;
      hitDotPool[dotIdx].userData.setState(x, axisY + 0.01, z, hex, scale, opacity);
      dotIdx += 1;
    };

    const pushExitRay = (sol, nCoreEff, hex, opacity = 0.92) => {
      if (exitIdx >= exitRayPool.length || !sol.isGuided || !sol.exitPos || !sol.exitDir) return;
      const outN = sol.exitNormalOut || { x: 1, z: 0 };
      const snellOut = snellRefract(
        new THREE.Vector3(sol.exitDir.x, 0, sol.exitDir.z),
        new THREE.Vector3(-outN.x, 0, -outN.z),
        nCoreEff,
        Math.max(1e-4, n0)
      );
      if (snellOut.tir || !snellOut.refracted) return;
      _pA.set(ENTRY_X + sol.exitPos.x, axisY, sol.exitPos.z);
      _pB.copy(_pA).addScaledVector(snellOut.refracted, EMERGENT_LEN);
      exitRayPool[exitIdx].setEndpoints(_pA, _pB, opacity, hex);
      exitIdx += 1;
      guidedExitPt = _pA.clone();
    };

    if (!isWhite) {
      // ── Monochromatic Trace ──
      const leakHex = 0xfb7185;
      const tirDotHex = 0x34d399;
      if (baseSol.isGuided) anyGuided = true;
      else anyLeaked = true;

      for (let i = 0; i < baseSol.segments.length; i += 1) {
        const seg = baseSol.segments[i];
        const x1 = ENTRY_X + seg.x1;
        const x2 = ENTRY_X + seg.x2;
        const isExitLeak = Boolean(seg.isExitLeak);

        if (isExitLeak) {
          if (isBent) {
            // Exact Snell-refracted macrobend leak ray already extends past curved cladding & buffer
            pushRay(x1, seg.y1, x2, seg.y2, leakHex, 0.9);
            if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x1 + (x2 - x1) * 0.65, axisY, seg.y1 + (seg.y2 - seg.y1) * 0.65);
          } else {
            const dx = seg.x2 - seg.x1;
            const dz = seg.y2 - seg.y1;
            const len = Math.hypot(dx, dz) || 1;
            const ux = dx / len;
            const uz = dz / len;
            const extendLen = Math.max(len, (rBuf - rCore + 1.05) / Math.max(0.18, Math.abs(uz)));
            pushRay(x1, seg.y1, x1 + ux * extendLen, seg.y1 + uz * extendLen, leakHex, 0.88);
            if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x1 + ux * extendLen * 0.62, axisY, seg.y1 + uz * extendLen * 0.62);
          }
        } else {
          pushRay(x1, seg.y1, x2, seg.y2, monoRgb.hex, seg.leaked ? 0.88 : 0.96);
          if (seg.tir) {
            pushDot(x2, seg.y2, tirDotHex, 1.0, 1.0);
          } else if (seg.leaked) {
            pushDot(x2, seg.y2, leakHex, 1.25, 1.0);
            if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x2, axisY, seg.y2);
          }
        }
      }
      pushExitRay(baseSol, nCore, monoRgb.hex, 0.95);
    } else {
      // ── White Light: 7 dispersed spectral rays via Cauchy index ──
      const samples = whiteLightSamples(WHITE_SAMPLE_COUNT, 400, 680);
      for (let sIdx = 0; sIdx < samples.length; sIdx += 1) {
        const { nm, rgb } = samples[sIdx];
        const nCoreLam = cauchyIndex(nCore, nm, 1.5);
        const nCladLam = cauchyIndex(nClad, nm, 0.85);
        const sol = solveFibreRay(theta0, n0, nCoreLam, nCladLam, rCore, FIBRE_LEN, bendAngle);
        if (sol.isGuided) anyGuided = true;
        else anyLeaked = true;

        const opacity = sol.isGuided ? 0.68 : 0.56;
        for (let i = 0; i < sol.segments.length; i += 1) {
          const seg = sol.segments[i];
          const x1 = ENTRY_X + seg.x1;
          const x2 = ENTRY_X + seg.x2;
          if (seg.isExitLeak) {
            if (isBent) {
              pushRay(x1, seg.y1, x2, seg.y2, rgb.hex, 0.58);
              if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x1 + (x2 - x1) * 0.65, axisY, seg.y1 + (seg.y2 - seg.y1) * 0.65);
            } else {
              const dx = seg.x2 - seg.x1;
              const dz = seg.y2 - seg.y1;
              const len = Math.hypot(dx, dz) || 1;
              const ux = dx / len;
              const uz = dz / len;
              const extendLen = Math.max(len, (rBuf - rCore + 0.9) / Math.max(0.18, Math.abs(uz)));
              pushRay(x1, seg.y1, x1 + ux * extendLen, seg.y1 + uz * extendLen, rgb.hex, 0.55);
              if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x1 + ux * extendLen * 0.62, axisY, seg.y1 + uz * extendLen * 0.62);
            }
          } else {
            pushRay(x1, seg.y1, x2, seg.y2, rgb.hex, opacity);
            if (seg.tir && (sIdx === 0 || sIdx === samples.length - 1 || sIdx === 3)) {
              pushDot(x2, seg.y2, rgb.hex, 0.68, 0.85);
            } else if (seg.leaked && (sIdx === 0 || sIdx === samples.length - 1 || sIdx === 3)) {
              pushDot(x2, seg.y2, 0xfb7185, 0.95, 0.9);
              if (!firstLeakPt) firstLeakPt = new THREE.Vector3(x2, axisY, seg.y2);
            }
          }
        }
        pushExitRay(sol, nCoreLam, rgb.hex, 0.72);
      }
    }

    // ── Entry normal & θ₀ arc ──
    entryNormalLine.visible = true;
    _pA.set(ENTRY_X - 2.6, axisY + 0.02, 0);
    _pB.set(ENTRY_X + 2.1, axisY + 0.02, 0);
    entryNormalLine.setEndpoints(_pA, _pB, 0x94a3b8, 0.72);

    const showTheta0 = theta0 >= 3;
    theta0Arc.visible = showTheta0;
    if (showTheta0) {
      const r0 = 1.45;
      updateArc(theta0Arc, _entry, r0, 0, theta0Rad, -1, -1, 0x38bdf8, 0.04);
      const midA = theta0Rad * 0.5;
      theta0Label = updateSpriteLabel(
        root,
        theta0Label,
        `θ₀ = ${theta0.toFixed(0)}°`,
        {
          fontSize: 26,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.86)',
          borderColor: 'rgba(56, 189, 248, 0.52)',
          paddingX: 11,
          paddingY: 5,
          scale: 0.0098,
        },
        new THREE.Vector3(
          ENTRY_X - Math.cos(midA) * (r0 + 0.78),
          axisY + 0.22,
          -Math.sin(midA) * (r0 + 0.78)
        )
      );
      theta0Label.visible = true;
    } else if (theta0Label) {
      theta0Label.visible = false;
    }

    // ── Highlighted Bounce Normal & Wall-Angle Arc ──
    const bounceCandidates = baseSol.segments.filter((s) => !s.isExitLeak && (s.tir || s.leaked));
    let featuredBounce = null;
    if (isBent && bounceCandidates.length > 0) {
      featuredBounce =
        bounceCandidates.find((s) => s.leaked) ||
        bounceCandidates.reduce((best, s) =>
          (s.wallIncidence ?? Math.PI) < (best.wallIncidence ?? Math.PI) ? s : best
        );
    } else if (bounceCandidates.length > 0) {
      featuredBounce = bounceCandidates[0];
    }

    if (featuredBounce) {
      const bx = ENTRY_X + featuredBounce.x2;
      const bz = featuredBounce.y2;
      const inLen = Math.min(1.45, coreDia * 0.82);
      const outLen = 1.1;

      let nx;
      let nz;
      let wallRad;
      let inDx;
      let inDz;

      if (isBent && featuredBounce.normalX !== undefined) {
        nx = featuredBounce.normalX;
        nz = featuredBounce.normalZ;
        wallRad = featuredBounce.wallIncidence ?? baseSol.minWallIncidence;
        inDx = featuredBounce.inDirX;
        inDz = featuredBounce.inDirZ;
      } else {
        const sign = bz >= 0 ? 1 : -1;
        nx = 0;
        nz = -sign;
        wallRad = baseSol.wallIncidence;
        const sdx = featuredBounce.x1 - featuredBounce.x2;
        const sdz = featuredBounce.y1 - featuredBounce.y2;
        const sl = Math.hypot(sdx, sdz) || 1;
        inDx = sdx / sl;
        inDz = sdz / sl;
      }

      bounceNormalLine.visible = true;
      _pA.set(bx + nx * inLen, axisY + 0.025, bz + nz * inLen);
      _pB.set(bx - nx * outLen, axisY + 0.025, bz - nz * outLen);
      bounceNormalLine.setEndpoints(_pA, _pB, featuredBounce.tir ? 0x94a3b8 : 0xfb7185, 0.82);

      const rArc = Math.min(0.82, Math.max(0.42, coreDia * 0.36));
      thetaCArc.visible = wallRad > degToRad(3);
      if (thetaCArc.visible) {
        const arcColor = featuredBounce.tir ? 0x34d399 : 0xfb7185;
        const aNorm = Math.atan2(nz, nx);
        const aIn = Math.atan2(inDz, inDx);
        let dA = aIn - aNorm;
        while (dA > Math.PI) dA -= Math.PI * 2;
        while (dA < -Math.PI) dA += Math.PI * 2;

        const attr = thetaCArc.geometry.attributes.position;
        for (let i = 0; i < attr.count; i += 1) {
          const t = i / (attr.count - 1);
          const a = aNorm + dA * t;
          attr.setXYZ(i, bx + Math.cos(a) * rArc, axisY + 0.045, bz + Math.sin(a) * rArc);
        }
        attr.needsUpdate = true;
        thetaCArc.material.color.set(arcColor);

        const wallAngleDeg = radToDeg(wallRad);
        const labelText = isBent
          ? `θw = ${wallAngleDeg.toFixed(1)}°`
          : critDeg !== null && Math.abs(wallAngleDeg - critDeg) <= 3
            ? `θc ≈ ${critDeg.toFixed(1)}°`
            : `θc = ${critDeg !== null ? critDeg.toFixed(1) + '°' : '—'}`;
        thetaCLabel = updateSpriteLabel(
          root,
          thetaCLabel,
          labelText,
          {
            fontSize: 24,
            color: featuredBounce.tir ? '#6ee7b7' : '#fda4af',
            bg: 'rgba(8, 13, 24, 0.88)',
            borderColor: featuredBounce.tir
              ? 'rgba(52, 211, 153, 0.52)'
              : 'rgba(251, 113, 133, 0.58)',
            paddingX: 10,
            paddingY: 4,
            scale: 0.0094,
          },
          new THREE.Vector3(
            bx - nx * (CLAD_THICKNESS + BUFFER_THICKNESS + 0.72),
            axisY + 0.28,
            bz - nz * (CLAD_THICKNESS + BUFFER_THICKNESS + 0.72)
          )
        );
        thetaCLabel.visible = true;
      } else if (thetaCLabel) {
        thetaCLabel.visible = false;
      }
    } else {
      bounceNormalLine.visible = false;
      thetaCArc.visible = false;
      if (thetaCLabel) thetaCLabel.visible = false;
    }

    // ── Floating Structural Labels ──
    const phiMax = isBent ? degToRad(bendAngle) : 0;
    const RcLabel = isBent ? FIBRE_LEN / phiMax : Infinity;
    const coreLabelPos = isBent
      ? (() => {
          const [lx, lz] = arcPointXZ(phiMax * 0.58, RcLabel, RcLabel);
          return new THREE.Vector3(lx, axisY + 0.42, lz);
        })()
      : new THREE.Vector3(ENTRY_X + FIBRE_LEN * 0.62, axisY + 0.42, 0);

    coreLabel = updateSpriteLabel(
      root,
      coreLabel,
      `Core (n_core = ${nCore.toFixed(2)})`,
      {
        fontSize: 24,
        color: '#bae6fd',
        bg: 'rgba(8, 13, 24, 0.82)',
        borderColor: 'rgba(56, 189, 248, 0.45)',
        paddingX: 12,
        paddingY: 5,
        scale: 0.0096,
      },
      coreLabelPos
    );

    const cladLabelPos = isBent
      ? (() => {
          const [lx, lz] = arcPointXZ(phiMax * 0.48, RcLabel + rBuf + 0.88, RcLabel);
          return new THREE.Vector3(lx, axisY + 0.25, lz);
        })()
      : new THREE.Vector3(ENTRY_X + FIBRE_LEN * 0.54, axisY + 0.25, -(rBuf + 0.78));

    cladLabel = updateSpriteLabel(
      root,
      cladLabel,
      `Cladding (n_clad = ${nClad.toFixed(2)})`,
      {
        fontSize: 23,
        color: '#ddd6fe',
        bg: 'rgba(15, 13, 32, 0.86)',
        borderColor: 'rgba(167, 139, 250, 0.45)',
        paddingX: 12,
        paddingY: 5,
        scale: 0.0094,
      },
      cladLabelPos
    );

    if (baseSol.canGuide) {
      const coneText = `Acceptance Cone (±${acceptDeg.toFixed(1)}°)`;
      coneLabel = updateSpriteLabel(
        root,
        coneLabel,
        coneText,
        {
          fontSize: 22,
          color: baseSol.isGuided ? '#67e8f9' : '#fcd34d',
          bg: 'rgba(8, 13, 24, 0.84)',
          borderColor: baseSol.isGuided
            ? 'rgba(34, 211, 238, 0.48)'
            : 'rgba(245, 158, 11, 0.52)',
          paddingX: 11,
          paddingY: 5,
          scale: 0.0092,
        },
        new THREE.Vector3(
          ENTRY_X - CONE_LEN * 0.68,
          axisY + 0.26,
          Math.max(1.35, CONE_LEN * Math.sin(Math.min(degToRad(72), baseSol.acceptanceAngle)) + 0.55)
        )
      );
      coneLabel.visible = true;
    } else if (coneLabel) {
      coneLabel.visible = false;
    }

    // Guided Exit or Leakage! label
    if (!baseSol.canGuide) {
      const lx = firstLeakPt ? firstLeakPt.x + 0.2 : ENTRY_X + 2.2;
      const lz = firstLeakPt ? firstLeakPt.z + (firstLeakPt.z >= 0 ? 0.65 : -0.65) : rBuf + 0.7;
      statusLabel = updateSpriteLabel(
        root,
        statusLabel,
        'Leakage! (n_core ≤ n_clad)',
        {
          fontSize: 24,
          color: '#fecdd3',
          bg: 'rgba(48, 12, 24, 0.9)',
          borderColor: 'rgba(244, 63, 94, 0.65)',
          paddingX: 12,
          paddingY: 5,
          scale: 0.0098,
        },
        new THREE.Vector3(lx, axisY + 0.32, lz)
      );
    } else if (baseSol.isGuided) {
      const exitPosLabel = isBent && baseSol.exitPos
        ? new THREE.Vector3(
            ENTRY_X + baseSol.exitPos.x + Math.cos(phiMax) * 1.15 + Math.sin(phiMax) * 0.85,
            axisY + 0.34,
            baseSol.exitPos.z + Math.sin(phiMax) * 1.15 - Math.cos(phiMax) * 0.85
          )
        : new THREE.Vector3(
            EXIT_X + 1.15,
            axisY + 0.34,
            (guidedExitPt ? guidedExitPt.z : 0) - 0.85
          );
      statusLabel = updateSpriteLabel(
        root,
        statusLabel,
        isWhite && anyLeaked ? 'Partial Dispersion Leak' : 'Guided Exit',
        {
          fontSize: 24,
          color: isWhite && anyLeaked ? '#fde68a' : '#a7f3d0',
          bg: isWhite && anyLeaked ? 'rgba(48, 32, 10, 0.9)' : 'rgba(6, 40, 32, 0.9)',
          borderColor: isWhite && anyLeaked
            ? 'rgba(245, 158, 11, 0.6)'
            : 'rgba(52, 211, 153, 0.6)',
          paddingX: 12,
          paddingY: 5,
          scale: 0.0098,
        },
        exitPosLabel
      );
    } else {
      const lx = firstLeakPt ? firstLeakPt.x + 0.25 : ENTRY_X + 2.5;
      const lz = firstLeakPt ? firstLeakPt.z + (firstLeakPt.z >= 0 ? 0.65 : -0.65) : rBuf + 0.7;
      statusLabel = updateSpriteLabel(
        root,
        statusLabel,
        isBent ? 'Macrobend Leak!' : 'Leakage!',
        {
          fontSize: 25,
          color: '#fecdd3',
          bg: 'rgba(48, 12, 24, 0.9)',
          borderColor: 'rgba(251, 113, 133, 0.68)',
          paddingX: 13,
          paddingY: 5,
          scale: 0.01,
        },
        new THREE.Vector3(lx, axisY + 0.34, lz)
      );
    }

    // ── HUD Update ──
    let badge;
    if (!baseSol.canGuide) {
      badge = { text: 'INVALID (n_core ≤ n_clad)', tone: 'alert' };
    } else if (baseSol.isGuided) {
      badge = { text: 'TIR GUIDED', tone: 'good' };
    } else if (isBent) {
      badge = { text: 'MACROBEND LEAK', tone: 'alert' };
    } else {
      badge = { text: 'CLADDING LEAK', tone: 'alert' };
    }

    let note = '';
    if (!baseSol.canGuide) {
      note = 'Total internal reflection requires n_core > n_clad. Increase n_core or lower n_clad to form an acceptance cone.';
    } else if (isBent && !baseSol.isGuided) {
      note = `Macrobending loss! Bending the fibre by ${bendAngle.toFixed(0)}° (R = ${baseSol.Rc.toFixed(1)} cm) drops the wall incidence to ${minWallDeg.toFixed(1)}°, below θc (${critDeg.toFixed(1)}°), causing light to escape the outer wall.`;
    } else if (!baseSol.isGuided) {
      note = `θ₀ (${theta0.toFixed(0)}°) exceeds θ_max (${acceptDeg.toFixed(1)}°): the wall incidence (${wallDeg.toFixed(1)}°) falls below θc (${critDeg.toFixed(1)}°), so light refracts out into the cladding.`;
    } else if (isWhite && anyLeaked) {
      note = 'Near the acceptance or bend-loss edge, chromatic dispersion splits the white beam: wavelengths with different critical angles separate and some leak!';
    } else if (isWhite) {
      note = 'White light disperses via Cauchy indices inside the core, visually separating violet and red rays down the fibre.';
    } else if (isBent) {
      note = `Fibre bent by ${bendAngle.toFixed(0)}° (R = ${baseSol.Rc.toFixed(1)} cm). All ${baseSol.bounces} bounce${baseSol.bounces === 1 ? '' : 's'} remain ≥ θc (${critDeg.toFixed(1)}°), with minimum wall angle ${minWallDeg.toFixed(1)}°.`;
    } else if (baseSol.na >= n0) {
      note = `NA (${baseSol.na.toFixed(2)}) ≥ n₀ (${n0.toFixed(2)}): every launch angle up to 90° is accepted into TIR guidance!`;
    } else {
      note = `Ray enters inside the ±${acceptDeg.toFixed(1)}° acceptance cone and undergoes ${baseSol.bounces} lossless TIR bounce${baseSol.bounces === 1 ? '' : 's'}.`;
    }

    const metrics = [
      { label: 'θ₀', value: `${theta0.toFixed(0)}°` },
      {
        label: 'Acceptance θ_max',
        value: baseSol.canGuide ? `${acceptDeg.toFixed(1)}°` : '—',
        tone: baseSol.isGuided ? 'accent' : 'alert',
      },
      {
        label: 'Critical θc',
        value: critDeg !== null ? `${critDeg.toFixed(1)}°` : '—',
        tone: critDeg !== null ? 'accent' : 'alert',
      },
      {
        label: 'NA',
        value: baseSol.na.toFixed(3),
        tone: baseSol.canGuide ? 'accent' : 'alert',
      },
      {
        label: isBent ? 'Min Wall θ' : 'Wall Angle',
        value: `${minWallDeg.toFixed(1)}°`,
        tone: baseSol.isGuided ? '' : 'alert',
      },
      { label: 'Bounces', value: String(baseSol.bounces) },
    ];
    if (isBent) {
      metrics.push({ label: 'Bend R', value: `${baseSol.Rc.toFixed(1)} cm` });
    }

    uiBridge?.setHUD({
      formulaLatex: '\\text{NA} = n_0 \\sin\\theta_{\\max} = \\sqrt{n_{\\text{core}}^2 - n_{\\text{clad}}^2}',
      formulaText: 'NA = n₀ sinθ_max = √(n_core² − n_clad²)',
      badge,
      metrics,
      note,
    });

    // ── Lab Graph Update (3 Interactive Modes) ──
    const liveR = entryFresnelReflectance(theta0, n0, nCore);
    const liveTransPct = baseSol.isGuided ? (1 - liveR) * 100 : 0;

    // Mode 0: Guided Transmission vs θ₀ (0–75°)
    const transPoints = [];
    for (let a = 0; a <= 75; a += 1) {
      const rEntry = entryFresnelReflectance(a, n0, nCore);
      const solA = solveFibreRay(a, n0, nCore, nClad, rCore, FIBRE_LEN, bendAngle);
      transPoints.push({ x: a, y: solA.isGuided ? (1 - rEntry) * 100 : 0 });
    }
    const mode0Guides = baseSol.canGuide
      ? [
          {
            x: Math.min(75, acceptDeg),
            color: 'rgba(251, 191, 36, 0.85)',
            dash: [4, 3],
            label: `θ_max = ${acceptDeg.toFixed(1)}°`,
          },
        ]
      : [];

    // Mode 1: Acceptance angle θ_max vs core index n_core (with n_clad & n0 fixed)
    const naPoints = [];
    for (let nc = 1.35; nc <= 2.0001; nc += 0.01) {
      if (nc <= nClad) {
        naPoints.push({ x: nc, y: 0 });
      } else {
        const naVal = Math.sqrt(nc * nc - nClad * nClad);
        const s = n0 > 0 ? naVal / n0 : 0;
        const aMax = s >= 1 ? 90 : radToDeg(Math.asin(s));
        naPoints.push({ x: nc, y: aMax });
      }
    }
    const mode1Guides = [];
    if (nClad >= 1.35 && nClad <= 2.0) {
      mode1Guides.push({
        x: nClad,
        color: 'rgba(244, 63, 94, 0.78)',
        dash: [4, 3],
        label: `n_clad = ${nClad.toFixed(2)}`,
      });
    }

    // Mode 2: Bend Loss — Minimum wall incidence angle θ_wall_min vs bendAngle (0–85°)
    const bendPoints = [];
    let firstLossBend = null;
    for (let deg = 0; deg <= 85; deg += 1) {
      const bSol = solveFibreRay(theta0, n0, nCore, nClad, rCore, FIBRE_LEN, deg);
      const minW = radToDeg(bSol.minWallIncidence);
      bendPoints.push({ x: deg, y: minW });
      if (firstLossBend === null && critDeg !== null && minW < critDeg) {
        firstLossBend = deg;
      }
    }
    const mode2Guides = [];
    if (critDeg !== null) {
      mode2Guides.push({
        y: critDeg,
        color: 'rgba(251, 113, 133, 0.9)',
        dash: [5, 3],
        label: `θc = ${critDeg.toFixed(1)}°`,
      });
    }
    if (firstLossBend !== null) {
      mode2Guides.push({
        x: firstLossBend,
        color: 'rgba(251, 191, 36, 0.78)',
        dash: [4, 3],
        label: `Loss ≈ ${firstLossBend}°`,
      });
    }

    uiBridge?.setGraph({
      modes: [
        {
          tabLabel: 'T vs θ₀',
          title: 'Guided Transmission vs Launch Angle θ₀',
          subtitle: isBent
            ? `Macrobent fibre (bend = ${bendAngle.toFixed(0)}°, R = ${baseSol.Rc.toFixed(1)} cm)`
            : 'Fresnel-adjusted power inside the step-index acceptance cone',
          xMin: 0,
          xMax: 75,
          yMin: 0,
          yMax: 105,
          xTicks: 5,
          yTicks: 5,
          formatX: (v) => `${v.toFixed(0)}°`,
          formatY: (v) => `${v.toFixed(0)}%`,
          xLabel: 'Launch angle θ₀ (°)',
          yLabel: 'Transmission (%)',
          badgeText: baseSol.canGuide
            ? `NA = ${baseSol.na.toFixed(3)} · T = ${liveTransPct.toFixed(1)}%`
            : 'Invalid: n_core ≤ n_clad',
          guides: mode0Guides,
          series: [
            {
              points: transPoints,
              color: baseSol.isGuided ? '#22d3ee' : '#fb7185',
              width: 2.0,
              fill: baseSol.isGuided
                ? 'rgba(34, 211, 238, 0.14)'
                : 'rgba(251, 113, 133, 0.12)',
              breakOnJump: 30,
            },
          ],
          currentPoint: {
            x: theta0,
            y: liveTransPct,
            color: baseSol.isGuided ? '#34d399' : '#fb7185',
          },
        },
        {
          tabLabel: 'θ_max vs n_core',
          title: 'Acceptance Angle θ_max vs Core Index n_core',
          subtitle: `Fixed cladding n_clad = ${nClad.toFixed(2)}, external n₀ = ${n0.toFixed(2)}`,
          xMin: 1.35,
          xMax: 2.0,
          yMin: 0,
          yMax: 95,
          xTicks: 5,
          yTicks: 5,
          formatX: (v) => v.toFixed(2),
          formatY: (v) => `${v.toFixed(0)}°`,
          xLabel: 'Core refractive index n_core',
          yLabel: 'Acceptance angle θ_max (°)',
          badgeText: `θ_max = ${acceptDeg.toFixed(1)}° · NA = ${baseSol.na.toFixed(3)}`,
          guides: mode1Guides,
          series: [
            {
              points: naPoints,
              color: '#a78bfa',
              width: 2.1,
              fill: 'rgba(167, 139, 250, 0.14)',
            },
          ],
          currentPoint: {
            x: nCore,
            y: acceptDeg,
            color: baseSol.canGuide ? '#34d399' : '#fb7185',
          },
        },
        {
          tabLabel: 'Bend Loss',
          title: 'Min Wall Incidence θ_min vs Bend Angle',
          subtitle: `Read minimum safe bend angle where θ_min stays above θc (θ₀ = ${theta0.toFixed(0)}°)`,
          xMin: 0,
          xMax: 85,
          yMin: 0,
          yMax: 95,
          xTicks: 5,
          yTicks: 5,
          formatX: (v) => `${v.toFixed(0)}°`,
          formatY: (v) => `${v.toFixed(0)}°`,
          xLabel: 'Fibre bend angle (°)',
          yLabel: 'Min wall angle θ_min (°)',
          badgeText:
            firstLossBend !== null
              ? `Safe bend < ${firstLossBend}° · θ_min = ${minWallDeg.toFixed(1)}°`
              : `No loss ≤ 85° · θ_min = ${minWallDeg.toFixed(1)}°`,
          guides: mode2Guides,
          series: [
            {
              points: bendPoints,
              color: baseSol.isGuided ? '#38bdf8' : '#fb7185',
              width: 2.0,
              fill: baseSol.isGuided
                ? 'rgba(56, 189, 248, 0.12)'
                : 'rgba(251, 113, 133, 0.12)',
            },
          ],
          currentPoint: {
            x: bendAngle,
            y: minWallDeg,
            color: baseSol.isGuided ? '#34d399' : '#fb7185',
          },
        },
      ],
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

    fibreGroup = null;
    builtCoreDia = null;
    builtBendAngle = null;
    coreGlassMat = null;
    coreSlabMat = null;
    coreEdgeMat = null;
    cladMat = null;
    cladEdgeMat = null;

    mediumGroup = null;
    mediumPadMat = null;
    mediumBorderMat = null;
    mediumLabel = null;

    coneGroup = null;
    coneWedgeMesh = null;
    coneWedgeMat = null;
    coneShellMesh = null;
    coneShellMat = null;
    coneEdgePos = null;
    coneEdgeNeg = null;
    coneRimArc = null;

    incidentRay = null;
    entryNormalLine = null;
    bounceNormalLine = null;
    theta0Arc = null;
    thetaCArc = null;

    rayPool = [];
    hitDotPool = [];
    exitRayPool = [];

    coreLabel = null;
    cladLabel = null;
    coneLabel = null;
    theta0Label = null;
    thetaCLabel = null;
    statusLabel = null;
  },
};

export default opticalFibreExperiment;
