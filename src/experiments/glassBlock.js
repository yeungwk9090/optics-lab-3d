import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  cauchyIndex,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  radToDeg,
  snellRefract,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const BLOCK_HEIGHT = 1.85;
const BLOCK_WIDTH = 6.2;
const INCIDENT_LEN = 5.2;
const EMERGENT_LEN = 5.2;
const REFLECT_LEN = 4.6;
const ARC_SEGMENTS = 32;
const WHITE_RAY_COUNT = 21;
const WHITE_DISPERSION_STRENGTH = 1.35;

// Module-scoped scene references for clean update & dispose
let root = null;
let uiBridge = null;
let laser = null;
let block = null;
let glassMat = null;
let glassEdgesMat = null;

// Beams (mono)
let incidentRay = null;
let entryReflectRay = null;
let internalRay = null;
let exitReflectRay = null;
let emergentRay = null;

// White-light dispersion ray pool (21 additive spectral samples)
let whiteGroup = null;
let whiteSamples = [];
let whiteInternalRays = [];
let whiteEmergentRays = [];
let whiteEntryReflectRays = [];
let whiteExitReflectRays = [];

// Guide lines
let entryNormalLine = null;
let exitNormalLine = null;
let undeviatedLine = null;
let dispLine = null;
let dispTickA = null;
let dispTickB = null;

// Hit-point markers
let entryDot = null;
let entryGlow = null;
let exitDot = null;
let exitGlow = null;
let internalHitDot = null;

// Angle arcs & labels
let theta1Arc = null;
let theta2Arc = null;
let tirReflectArc = null;
let theta1Label = null;
let theta2Label = null;
let dispLabel = null;
let mediumLabel = null;

// Surrounding medium visual cue (shown when n1 > 1.02)
let mediumGroup = null;
let mediumPadMat = null;
let mediumBorderMat = null;

// Reusable temp vectors to avoid per-frame allocations
const _entry = new THREE.Vector3();
const _incStart = new THREE.Vector3();
const _incDir = new THREE.Vector3();
const _entryNormal = new THREE.Vector3(-1, 0, 0);
const _exitNormal = new THREE.Vector3(-1, 0, 0);
const _exitPt = new THREE.Vector3();
const _endPt = new THREE.Vector3();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();
const _pD = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _wStart = new THREE.Vector3();
const _wEnd = new THREE.Vector3();
const _wReflPerp = new THREE.Vector3();

/**
 * Create an additive spectral ray (core + soft halo, depthWrite off) so overlapping
 * rainbow rays blend smoothly into white and separate cleanly into vivid hues.
 */
function createAdditiveSpectralRay(color = 0xffffff, radius = 0.022, glowRadius = 0.056) {
  const group = new THREE.Group();
  const coreGeom = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  const coreMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const core = new THREE.Mesh(coreGeom, coreMat);
  core.userData.unitCylinder = true;
  core.userData.radius = radius;
  core.renderOrder = 11;

  const haloGeom = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(haloGeom, haloMat);
  halo.userData.unitCylinder = true;
  halo.userData.radius = glowRadius;
  halo.renderOrder = 10;

  group.add(halo, core);
  group.visible = false;

  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  group.setEndpoints = (p1, p2, opacity = 1.0, hexColor = null) => {
    dir.subVectors(p2, p1);
    const dist = dir.length();
    if (dist < 1e-4 || opacity <= 0.01) {
      group.visible = false;
      return;
    }
    group.visible = true;
    dir.divideScalar(dist);

    core.position.copy(p1).addScaledVector(dir, dist * 0.5);
    core.quaternion.setFromUnitVectors(up, dir);
    core.scale.set(radius, dist, radius);

    halo.position.copy(core.position);
    halo.quaternion.copy(core.quaternion);
    halo.scale.set(glowRadius, dist, glowRadius);

    coreMat.opacity = Math.min(0.88, 0.58 * opacity);
    haloMat.opacity = Math.min(0.32, 0.17 * opacity);
    if (hexColor !== null) {
      coreMat.color.set(hexColor);
      haloMat.color.set(hexColor);
    }
  };

  return group;
}

/**
 * Scalar unpolarized + p-polarized Fresnel reflectance at angle `thetaRad`.
 * Returns `{ R, Rs, Rp, tir }`.
 */
function fresnelScalar(thetaRad, n1, n2) {
  const cosI = Math.max(0, Math.min(1, Math.cos(thetaRad)));
  const sinISq = Math.max(0, 1 - cosI * cosI);
  const eta = n1 / n2;
  const sinTSq = eta * eta * sinISq;
  if (sinTSq >= 1.0 - 1e-9) {
    return { R: 1, Rs: 1, Rp: 1, tir: true };
  }
  const cosT = Math.sqrt(Math.max(0, 1 - sinTSq));
  const denomS = n1 * cosI + n2 * cosT;
  const denomP = n1 * cosT + n2 * cosI;
  const rs = denomS === 0 ? 0 : (n1 * cosI - n2 * cosT) / denomS;
  const rp = denomP === 0 ? 0 : (n1 * cosT - n2 * cosI) / denomP;
  const Rs = rs * rs;
  const Rp = rp * rp;
  return { R: 0.5 * (Rs + Rp), Rs, Rp, tir: false };
}

/**
 * Helper to draw the lateral displacement / separation bracket perpendicular to `rayDir`.
 */
function drawBracket(originOnRef, rayDir, targetPt, axisY, labelText, labelColor, borderColor, bg) {
  _pC.copy(targetPt);
  const proj = _pD.subVectors(_pC, originOnRef).dot(rayDir);
  _pD.copy(originOnRef).addScaledVector(rayDir, proj);

  const dAttr = dispLine.geometry.attributes.position;
  dAttr.setXYZ(0, _pD.x, axisY + 0.035, _pD.z);
  dAttr.setXYZ(1, _pC.x, axisY + 0.035, _pC.z);
  dAttr.needsUpdate = true;
  dispLine.visible = true;

  const tickHalf = 0.14;
  const tAAttr = dispTickA.geometry.attributes.position;
  tAAttr.setXYZ(0, _pD.x - rayDir.x * tickHalf, axisY + 0.035, _pD.z - rayDir.z * tickHalf);
  tAAttr.setXYZ(1, _pD.x + rayDir.x * tickHalf, axisY + 0.035, _pD.z + rayDir.z * tickHalf);
  tAAttr.needsUpdate = true;
  dispTickA.visible = true;

  const tBAttr = dispTickB.geometry.attributes.position;
  tBAttr.setXYZ(0, _pC.x - rayDir.x * tickHalf, axisY + 0.035, _pC.z - rayDir.z * tickHalf);
  tBAttr.setXYZ(1, _pC.x + rayDir.x * tickHalf, axisY + 0.035, _pC.z + rayDir.z * tickHalf);
  tBAttr.needsUpdate = true;
  dispTickB.visible = true;

  _perp.lerpVectors(_pD, _pC, 0.5).addScaledVector(rayDir, 0.58);
  _perp.y = axisY + 0.18;
  dispLabel = updateSpriteLabel(
    root,
    dispLabel,
    labelText,
    {
      fontSize: 28,
      color: labelColor,
      bg,
      borderColor,
      paddingX: 12,
      paddingY: 6,
      scale: 0.0102,
    },
    _perp
  );
  dispLabel.visible = true;
}

/**
 * Helper to create a solid line mesh with a dynamic setPoints method.
 */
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

/**
 * Populate an arc line in the XZ plane around `center` from angle `aStart` to `aEnd`
 * measured from the `axisDir` (+X or -X) toward `perpDir` (+Z or -Z).
 */
function updateArc(line, center, radius, angleStart, angleEnd, axisX, perpZ, color = null) {
  const attr = line.geometry.attributes.position;
  const count = attr.count;
  const y = center.y + 0.03;
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const a = angleStart + (angleEnd - angleStart) * t;
    const x = center.x + Math.cos(a) * radius * axisX;
    const z = center.z + Math.sin(a) * radius * perpZ;
    attr.setXYZ(i, x, y, z);
  }
  attr.needsUpdate = true;
  if (color !== null) line.material.color.set(color);
}

/**
 * Replace a sprite's texture & scale only when the displayed text or color changes.
 */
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

/**
 * Intersect a ray starting at `origin` with unit direction `dir` against the interior
 * rectangular walls x ∈ [-halfD, +halfD], z ∈ [-halfW, +halfW].
 * Returns `{ t, hitRear, normal, point }`.
 */
function intersectBlockBounds(origin, dir, halfD, halfW) {
  let tBest = Infinity;
  let hitRear = false;
  let nx = 0;
  let nz = 0;

  // Rear face x = +halfD
  if (dir.x > 1e-6) {
    const t = (halfD - origin.x) / dir.x;
    if (t > 1e-4 && t < tBest) {
      tBest = t;
      hitRear = true;
      nx = -1;
      nz = 0;
    }
  }
  // Front face x = -halfD
  if (dir.x < -1e-6) {
    const t = (-halfD - origin.x) / dir.x;
    if (t > 1e-4 && t < tBest) {
      tBest = t;
      hitRear = false;
      nx = 1;
      nz = 0;
    }
  }
  // Side wall z = +halfW
  if (dir.z > 1e-6) {
    const t = (halfW - origin.z) / dir.z;
    if (t > 1e-4 && t < tBest) {
      tBest = t;
      hitRear = false;
      nx = 0;
      nz = -1;
    }
  }
  // Side wall z = -halfW
  if (dir.z < -1e-6) {
    const t = (-halfW - origin.z) / dir.z;
    if (t > 1e-4 && t < tBest) {
      tBest = t;
      hitRear = false;
      nx = 0;
      nz = 1;
    }
  }

  return {
    t: Number.isFinite(tBest) ? tBest : 0,
    hitRear,
    normal: new THREE.Vector3(nx, 0, nz),
    point: origin.clone().addScaledVector(dir, Number.isFinite(tBest) ? tBest : 0),
  };
}

/**
 * Create a glowing point marker (core + soft halo) on the optical plane.
 */
function createHitMarker(coreRadius = 0.085, glowRadius = 0.19) {
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius, 14, 14),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false })
  );
  core.renderOrder = 16;

  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(glowRadius, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  glow.renderOrder = 15;

  return { core, glow };
}

function buildMediumCue(axisY) {
  const group = new THREE.Group();
  group.name = 'surroundingMediumPad';
  group.visible = false;

  const padW = 18.2;
  const padZ = 10.6;
  const padY = axisY - BLOCK_HEIGHT / 2 - 0.14;

  const padGeom = new THREE.PlaneGeometry(padW, padZ);
  padGeom.rotateX(-Math.PI / 2);
  mediumPadMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const pad = new THREE.Mesh(padGeom, mediumPadMat);
  pad.position.set(0, padY, 0);
  pad.renderOrder = 1;
  group.add(pad);

  // Thin crisp frame at the optical plane perimeter
  const hw = padW / 2;
  const hz = padZ / 2;
  const borderGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-hw, axisY - 0.02, -hz),
    new THREE.Vector3(hw, axisY - 0.02, -hz),
    new THREE.Vector3(hw, axisY - 0.02, hz),
    new THREE.Vector3(-hw, axisY - 0.02, hz),
  ]);
  mediumBorderMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const border = new THREE.LineLoop(borderGeom, mediumBorderMat);
  group.add(border);

  return group;
}

const glassBlockExperiment = {
  id: 'glassBlock',
  title: 'Rectangular Glass Block',
  shortTitle: 'Glass Block',
  formulaPreview: 'n₁ sinθ₁ = n₂ sinθ₂',
  description:
    'Explore Snell’s Law, lateral displacement, partial Fresnel reflection, and total internal reflection as light passes through a parallel-sided optical block.',
  iconSvg: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="6" y="2.5" width="6" height="13" rx="0.8"/>
    <path d="M1.5 5.5L6 8L12 10L16.5 12.5"/>
    <path d="M6 8L16.5 14" stroke-dasharray="1.6 1.6" opacity="0.55"/>
  </svg>`,
  cameraPreset: {
    pos3D: [0.6, 12.2, 14.8],
    target3D: [0.0, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.3, 0],
    view2D: 'top',
    orthoHeight: 12.6,
    target2D: [0, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.7],
  },
  defaultParams: {
    sourceMode: 'mono',
    theta1: 42,
    n2: 1.52,
    n1: 1.0,
    thickness: 2.8,
    wavelength: 532,
  },
  controls: [
    {
      key: 'sourceMode',
      type: 'segmented',
      label: 'Light Source',
      options: [
        { label: 'Monochromatic', value: 'mono' },
        { label: 'White Light', value: 'white' },
      ],
    },
    {
      type: 'range',
      key: 'theta1',
      label: 'Incident angle θ₁',
      min: 0,
      max: 80,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      type: 'range',
      key: 'n2',
      label: 'Block refractive index n₂',
      min: 1.0,
      max: 2.42,
      step: 0.01,
      decimals: 2,
      hint: 'Crown glass ≈ 1.52 · Flint ≈ 1.65 · Diamond ≈ 2.42',
    },
    {
      type: 'range',
      key: 'n1',
      label: 'Surrounding index n₁',
      min: 1.0,
      max: 1.6,
      step: 0.01,
      decimals: 2,
      hint: 'Air = 1.00 · Water ≈ 1.33 · Set n₁ > n₂ for TIR',
    },
    {
      type: 'range',
      key: 'thickness',
      label: 'Block thickness d',
      min: 1.0,
      max: 5.0,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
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
    root.name = 'glassBlockExperimentRoot';
    scene.add(root);

    // Load optical hardware assets concurrently
    const [loadedLaser, loadedBlock] = await Promise.all([
      loadAsset('laserSource', { color: wavelengthToRGB(this.defaultParams.wavelength).hex }),
      loadAsset('glassBlock', {
        thickness: this.defaultParams.thickness,
        height: BLOCK_HEIGHT,
        width: BLOCK_WIDTH,
        ior: this.defaultParams.n2,
      }),
    ]);

    laser = loadedLaser;
    block = loadedBlock;
    root.add(laser);
    root.add(block);

    // Grab glass core material & edge wireframe for dynamic n2 tinting
    const glassMesh = block.userData?.glassMesh;
    if (glassMesh?.material) {
      glassMat = glassMesh.material;
    }
    const glassEdges = block.userData?.glassEdges;
    if (glassEdges?.material) {
      glassEdgesMat = glassEdges.material;
    }

    // Surrounding medium visual cue pad
    mediumGroup = buildMediumCue(axisY);
    root.add(mediumGroup);

    // Laser rays (core + additive glow halo)
    const initColor = wavelengthToRGB(this.defaultParams.wavelength).hex;
    incidentRay = createLaserRay(initColor, 0.036, 0.095);
    entryReflectRay = createLaserRay(initColor, 0.028, 0.075);
    internalRay = createLaserRay(initColor, 0.035, 0.092);
    exitReflectRay = createLaserRay(initColor, 0.025, 0.068);
    emergentRay = createLaserRay(initColor, 0.036, 0.095);
    root.add(incidentRay, entryReflectRay, internalRay, exitReflectRay, emergentRay);

    // Pre-allocated additive spectral ray pool for White Light dispersion mode
    whiteGroup = new THREE.Group();
    whiteGroup.name = 'whiteLightDispersionPool';
    whiteGroup.visible = false;
    whiteSamples = whiteLightSamples(WHITE_RAY_COUNT);
    whiteInternalRays = [];
    whiteEmergentRays = [];
    whiteEntryReflectRays = [];
    whiteExitReflectRays = [];
    for (const s of whiteSamples) {
      const rInt = createAdditiveSpectralRay(s.rgb.hex, 0.022, 0.056);
      const rOut = createAdditiveSpectralRay(s.rgb.hex, 0.022, 0.058);
      const rRef = createAdditiveSpectralRay(s.rgb.hex, 0.014, 0.038);
      const rExitRef = createAdditiveSpectralRay(s.rgb.hex, 0.014, 0.038);
      whiteInternalRays.push(rInt);
      whiteEmergentRays.push(rOut);
      whiteEntryReflectRays.push(rRef);
      whiteExitReflectRays.push(rExitRef);
      whiteGroup.add(rInt, rOut, rRef, rExitRef);
    }
    root.add(whiteGroup);

    // Dashed surface normals & undeviated incident extension
    const zeroPt = new THREE.Vector3(0, axisY, 0);
    const onePt = new THREE.Vector3(1, axisY, 0);
    entryNormalLine = createDashedLine(zeroPt, onePt, 0x94a3b8, 0.22, 0.16, 0.78);
    exitNormalLine = createDashedLine(zeroPt, onePt, 0x94a3b8, 0.22, 0.16, 0.72);
    undeviatedLine = createDashedLine(zeroPt, onePt, 0xfbbf24, 0.22, 0.16, 0.68);
    root.add(entryNormalLine, exitNormalLine, undeviatedLine);

    // Lateral displacement marker line + ticks
    dispLine = createSolidLine(2, 0xfbbf24, 0.92);
    dispTickA = createSolidLine(2, 0xfbbf24, 0.92);
    dispTickB = createSolidLine(2, 0xfbbf24, 0.92);
    root.add(dispLine, dispTickA, dispTickB);

    // Glowing interface hit markers
    const entryMarker = createHitMarker(0.08, 0.2);
    entryDot = entryMarker.core;
    entryGlow = entryMarker.glow;
    root.add(entryDot, entryGlow);

    const exitMarker = createHitMarker(0.08, 0.2);
    exitDot = exitMarker.core;
    exitGlow = exitMarker.glow;
    root.add(exitDot, exitGlow);

    const internalMarker = createHitMarker(0.055, 0.13);
    internalHitDot = internalMarker.core;
    internalHitDot.visible = false;
    root.add(internalHitDot);

    // Angle arcs
    theta1Arc = createSolidLine(ARC_SEGMENTS, 0x38bdf8, 0.9);
    theta2Arc = createSolidLine(ARC_SEGMENTS, 0x34d399, 0.9);
    tirReflectArc = createSolidLine(ARC_SEGMENTS, 0xfb7185, 0.9);
    root.add(theta1Arc, theta2Arc, tirReflectArc);
  },

  update(params) {
    if (!root || !laser || !block) return;

    const isWhite = params.sourceMode === 'white';
    const theta1Deg = Number(params.theta1 ?? 42);
    const n1 = Math.max(1.0, Number(params.n1 ?? 1.0));
    const n2 = Math.max(1.0, Number(params.n2 ?? 1.52));
    const d = Math.max(0.5, Number(params.thickness ?? 2.8));
    const wavelength = Number(params.wavelength ?? 532);

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
    const halfD = d / 2;
    const halfW = BLOCK_WIDTH / 2;
    const rgb = wavelengthToRGB(wavelength);
    const beamHex = isWhite ? 0xf8fafc : rgb.hex;
    const theta1Rad = degToRad(theta1Deg);

    // ─── Update Block Geometry & Optical Material ────────────────────
    if (typeof block.userData?.setDimensions === 'function') {
      block.userData.setDimensions(d, BLOCK_HEIGHT, BLOCK_WIDTH);
    }

    if (glassMat) {
      glassMat.ior = n2;
      const densityT = Math.max(0, Math.min(1, (n2 - 1.0) / 1.42));
      glassMat.color.setRGB(
        0.74 - 0.18 * densityT,
        0.92 - 0.14 * densityT,
        1.0
      );
      glassMat.opacity = 0.12 + 0.42 * densityT;
      glassMat.thickness = 0.8 + 0.55 * d;
      if (glassMat.attenuationColor) {
        glassMat.attenuationColor.setRGB(
          0.45 - 0.15 * densityT,
          0.88 - 0.18 * densityT,
          1.0
        );
      }
    }

    if (glassEdgesMat) {
      const diff = Math.abs(n2 - n1);
      glassEdgesMat.opacity = diff < 0.01 ? 0.35 : 0.62 + Math.min(0.28, diff * 0.25);
      glassEdgesMat.color.set(n2 >= n1 ? 0x7dd3fc : 0xfcd34d);
    }

    // ─── Surrounding Medium Visual Cue ───────────────────────────────
    const showMedium = n1 > 1.02;
    mediumGroup.visible = showMedium;
    if (showMedium) {
      const medT = Math.max(0, Math.min(1, (n1 - 1.0) / 0.6));
      mediumPadMat.opacity = 0.06 + 0.15 * medT;
      mediumPadMat.color.setHSL(0.54 - 0.04 * medT, 0.82, 0.48);
      mediumBorderMat.opacity = 0.22 + 0.3 * medT;
      mediumLabel = updateSpriteLabel(
        root,
        mediumLabel,
        `Medium n₁ = ${n1.toFixed(2)}`,
        {
          fontSize: 28,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.82)',
          borderColor: 'rgba(56, 189, 248, 0.42)',
          paddingX: 14,
          paddingY: 7,
          scale: 0.0105,
        },
        new THREE.Vector3(6.8, axisY + 0.04, -4.45)
      );
      mediumLabel.visible = true;
    } else if (mediumLabel) {
      mediumLabel.visible = false;
    }

    // ─── Incident Ray & Laser Source Placement ───────────────────────
    _entry.set(-halfD, axisY, 0);
    _incDir.set(Math.cos(theta1Rad), 0, Math.sin(theta1Rad)).normalize();
    _incStart.copy(_entry).addScaledVector(_incDir, -INCIDENT_LEN);

    const apertureX = laser.userData?.apertureOffset?.x ?? 1.27;
    laser.rotation.set(0, -Math.atan2(_incDir.z, _incDir.x), 0);
    laser.position.set(
      _incStart.x - _incDir.x * apertureX,
      0,
      _incStart.z - _incDir.z * apertureX
    );
    if (typeof laser.userData?.setColor === 'function') {
      laser.userData.setColor(beamHex);
    }

    incidentRay.setEndpoints(_incStart, _entry, 1.0, beamHex);
    entryDot.position.copy(_entry);
    entryDot.material.color.set(beamHex);
    entryGlow.position.copy(_entry);
    entryGlow.material.color.set(isWhite ? 0xe2e8f0 : beamHex);

    // Entry face dashed surface normal at x = -halfD, z = 0
    _pA.set(-halfD - 2.6, axisY, 0);
    _pB.set(-halfD + Math.max(1.9, Math.min(d + 0.9, d * 0.65 + 0.6)), axisY, 0);
    entryNormalLine.setEndpoints(_pA, _pB, 0x94a3b8, 0.78);

    // ─── Snell's Law & Fresnel at Entry Face (reference n2 / 589 nm) ─
    _entryNormal.set(-1, 0, 0);
    const res1 = snellRefract(_incDir, _entryNormal, n1, n2);
    const indexMatched = Math.abs(n1 - n2) < 0.005;

    // Entry incident angle arc (θ₁)
    const showTheta1 = theta1Deg >= 2;
    theta1Arc.visible = showTheta1;
    if (showTheta1) {
      updateArc(theta1Arc, _entry, 1.45, 0, theta1Rad, -1, -1, 0x38bdf8);
      const midA = theta1Rad * 0.5;
      _pC.set(_entry.x - Math.cos(midA) * 2.02, axisY + 0.14, _entry.z - Math.sin(midA) * 2.02);
      theta1Label = updateSpriteLabel(
        root,
        theta1Label,
        'θ₁',
        {
          fontSize: 34,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.84)',
          borderColor: 'rgba(56, 189, 248, 0.5)',
          paddingX: 12,
          paddingY: 5,
          scale: 0.0108,
        },
        _pC
      );
      theta1Label.visible = true;
    } else if (theta1Label) {
      theta1Label.visible = false;
    }

    // Track state for HUD & graph
    let hitRear = false;
    let res2 = null;
    let deltaZ = null;
    let vrSpread = null;
    let anyWhiteTIR = false;
    let allWhiteTIR = true;
    const criticalDeg = res1.criticalAngle !== null ? radToDeg(res1.criticalAngle) : null;
    const nViolet = cauchyIndex(n2, 390, WHITE_DISPERSION_STRENGTH);
    const nRed = cauchyIndex(n2, 690, WHITE_DISPERSION_STRENGTH);

    if (isWhite) {
      // ─── White Light Dispersion Mode (21 Cauchy-traced wavelengths) ─
      entryReflectRay.visible = false;
      internalRay.visible = false;
      exitReflectRay.visible = false;
      emergentRay.visible = false;
      internalHitDot.visible = false;
      undeviatedLine.visible = false;
      if (whiteGroup) whiteGroup.visible = true;

      let violetExitPt = null;
      let redExitPt = null;
      let violetDeltaZ = null;
      let redDeltaZ = null;
      const midIdx = (WHITE_RAY_COUNT - 1) / 2;

      for (let i = 0; i < whiteSamples.length; i += 1) {
        const s = whiteSamples[i];
        const nLam = cauchyIndex(n2, s.nm, WHITE_DISPERSION_STRENGTH);
        const r1 = snellRefract(_incDir, _entryNormal, n1, nLam);

        // Subtle faint rainbow Fresnel reflection at entry face (brighter if λ hits TIR)
        _wReflPerp.set(-r1.reflected.z, 0, r1.reflected.x);
        const offset = (i - midIdx) * 0.007;
        _wStart.copy(_entry).addScaledVector(_wReflPerp, offset);
        _wEnd.copy(_wStart).addScaledVector(r1.reflected, REFLECT_LEN);
        if (r1.tir) {
          anyWhiteTIR = true;
          whiteEntryReflectRays[i].setEndpoints(_wStart, _wEnd, 0.72, s.rgb.hex);
          whiteInternalRays[i].visible = false;
          whiteEmergentRays[i].visible = false;
          whiteExitReflectRays[i].visible = false;
          continue;
        }
        allWhiteTIR = false;
        const refOp = r1.fresnelR > 0.004
          ? Math.max(0.06, Math.min(0.32, Math.pow(r1.fresnelR, 0.5) * 0.32))
          : 0;
        if (refOp > 0.01) {
          whiteEntryReflectRays[i].setEndpoints(_wStart, _wEnd, refOp, s.rgb.hex);
        } else {
          whiteEntryReflectRays[i].visible = false;
        }

        // Refracted spectral ray inside block
        const hitLam = intersectBlockBounds(_entry, r1.refracted, halfD, halfW);
        const transOp = Math.max(0.38, Math.min(0.92, Math.pow(Math.max(0.1, r1.fresnelT), 0.3) * 0.92));
        whiteInternalRays[i].setEndpoints(_entry, hitLam.point, transOp, s.rgb.hex);

        // Snell & Fresnel at exit face
        const r2 = snellRefract(r1.refracted, hitLam.normal, nLam, n1);
        const hitReflLam = intersectBlockBounds(hitLam.point, r2.reflected, halfD, halfW);
        if (r2.tir) {
          whiteExitReflectRays[i].setEndpoints(hitLam.point, hitReflLam.point, 0.65, s.rgb.hex);
          whiteEmergentRays[i].visible = false;
        } else {
          if (r2.fresnelR > 0.03) {
            whiteExitReflectRays[i].setEndpoints(
              hitLam.point,
              hitReflLam.point,
              Math.max(0.08, Math.min(0.34, Math.pow(r2.fresnelR, 0.5) * 0.34)),
              s.rgb.hex
            );
          } else {
            whiteExitReflectRays[i].visible = false;
          }

          if (r2.refracted) {
            _wEnd.copy(hitLam.point).addScaledVector(r2.refracted, EMERGENT_LEN);
            const emOp = Math.max(
              0.4,
              Math.min(0.96, Math.pow(Math.max(0.12, r1.fresnelT * r2.fresnelT), 0.3) * 0.96)
            );
            whiteEmergentRays[i].setEndpoints(hitLam.point, _wEnd, emOp, s.rgb.hex);

            if (hitLam.hitRear && r1.theta2 !== null) {
              const dzLam = (d * Math.sin(theta1Rad - r1.theta2)) / Math.max(1e-5, Math.cos(r1.theta2));
              if (i === 0) {
                violetExitPt = hitLam.point.clone();
                violetDeltaZ = dzLam;
              } else if (i === whiteSamples.length - 1) {
                redExitPt = hitLam.point.clone();
                redDeltaZ = dzLam;
              }
            }
          } else {
            whiteEmergentRays[i].visible = false;
          }
        }
      }

      if (violetDeltaZ !== null && redDeltaZ !== null) {
        vrSpread = Math.abs(violetDeltaZ - redDeltaZ);
      }

      // Reference 589 nm sodium line guides (θ₂ arc, exit normal, exit dot)
      if (res1.tir) {
        exitNormalLine.visible = false;
        exitDot.visible = false;
        exitGlow.visible = false;
        theta2Arc.visible = false;
        dispLine.visible = false;
        dispTickA.visible = false;
        dispTickB.visible = false;
        if (dispLabel) dispLabel.visible = false;

        tirReflectArc.visible = showTheta1;
        if (showTheta1) {
          updateArc(tirReflectArc, _entry, 1.45, 0, theta1Rad, -1, 1, 0xfb7185);
          const midA = theta1Rad * 0.5;
          _pC.set(_entry.x - Math.cos(midA) * 2.08, axisY + 0.14, _entry.z + Math.sin(midA) * 2.08);
          theta2Label = updateSpriteLabel(
            root,
            theta2Label,
            allWhiteTIR ? 'TIR' : 'Partial TIR',
            {
              fontSize: 30,
              color: '#fda4af',
              bg: 'rgba(69, 10, 26, 0.88)',
              borderColor: 'rgba(251, 113, 133, 0.65)',
              paddingX: 12,
              paddingY: 5,
              scale: 0.0102,
            },
            _pC
          );
          theta2Label.visible = true;
        } else if (theta2Label) {
          theta2Label.visible = false;
        }
      } else {
        tirReflectArc.visible = false;
        const refrDir = res1.refracted;
        const theta2Rad = res1.theta2 ?? 0;
        const theta2Deg = radToDeg(theta2Rad);
        const hitRef = intersectBlockBounds(_entry, refrDir, halfD, halfW);
        hitRear = hitRef.hitRear;
        _exitPt.copy(hitRef.point);
        _exitNormal.copy(hitRef.normal);
        res2 = snellRefract(refrDir, _exitNormal, n2, n1);

        if (hitRear && !res2.tir) {
          deltaZ = (d * Math.sin(theta1Rad - theta2Rad)) / Math.max(1e-5, Math.cos(theta2Rad));
        }

        const showTheta2 = theta2Deg >= 2 && hitRef.t > 0.4;
        theta2Arc.visible = showTheta2;
        if (showTheta2) {
          const r2 = Math.min(1.4, Math.max(0.75, hitRef.t * 0.58));
          updateArc(theta2Arc, _entry, r2, 0, theta2Rad, 1, 1, 0xfbbf24);
          const midA = theta2Rad * 0.5;
          _pC.set(
            _entry.x + Math.cos(midA) * (r2 + 0.58),
            axisY + 0.14,
            _entry.z + Math.sin(midA) * (r2 + 0.58)
          );
          theta2Label = updateSpriteLabel(
            root,
            theta2Label,
            'θ₂ (589 nm)',
            {
              fontSize: 27,
              color: '#fde68a',
              bg: 'rgba(15, 23, 42, 0.86)',
              borderColor: 'rgba(251, 191, 36, 0.52)',
              paddingX: 11,
              paddingY: 5,
              scale: 0.0098,
            },
            _pC
          );
          theta2Label.visible = true;
        } else if (theta2Label) {
          theta2Label.visible = false;
        }

        exitDot.visible = true;
        exitGlow.visible = true;
        exitDot.position.copy(_exitPt);
        exitDot.material.color.set(0xfef08a);
        exitGlow.position.copy(_exitPt);
        exitGlow.material.color.set(0xfbbf24);

        exitNormalLine.visible = true;
        if (hitRear) {
          _pA.set(_exitPt.x - Math.max(1.5, Math.min(d * 0.55 + 0.5, d + 0.8)), axisY, _exitPt.z);
          _pB.set(_exitPt.x + 2.6, axisY, _exitPt.z);
        } else {
          const nz = _exitNormal.z;
          _pA.set(_exitPt.x, axisY, _exitPt.z - nz * 2.1);
          _pB.set(_exitPt.x, axisY, _exitPt.z + nz * 1.9);
        }
        exitNormalLine.setEndpoints(_pA, _pB, 0x94a3b8, 0.68);

        // Draw violet-to-red lateral separation bracket on exit side when clearly measurable
        if (violetExitPt && redExitPt && vrSpread !== null && vrSpread > 0.025) {
          const markerOffset = Math.min(2.7, EMERGENT_LEN * 0.52);
          _pA.copy(violetExitPt).addScaledVector(_incDir, markerOffset);
          _pB.copy(redExitPt).addScaledVector(_incDir, markerOffset);
          drawBracket(
            _pA,
            _incDir,
            _pB,
            axisY,
            `V−R = ${vrSpread.toFixed(2)} cm`,
            '#f8fafc',
            'rgba(192, 132, 252, 0.65)',
            'rgba(15, 23, 42, 0.88)'
          );
        } else {
          dispLine.visible = false;
          dispTickA.visible = false;
          dispTickB.visible = false;
          if (dispLabel) dispLabel.visible = false;
        }
      }
    } else {
      // ─── Monochromatic Mode ────────────────────────────────────────
      if (whiteGroup) whiteGroup.visible = false;

      // Entry Fresnel reflected ray
      const entryReflEnd = _entry.clone().addScaledVector(res1.reflected, REFLECT_LEN);
      if (res1.tir) {
        entryReflectRay.setEndpoints(_entry, entryReflEnd, 1.0, beamHex);
      } else if (res1.fresnelR > 0.01) {
        const reflOpacity = Math.max(0.18, Math.pow(res1.fresnelR, 0.45));
        entryReflectRay.setEndpoints(_entry, entryReflEnd, reflOpacity, beamHex);
      } else {
        entryReflectRay.visible = false;
      }

      if (res1.tir) {
        // Total Internal Reflection at Entry Face
        internalRay.visible = false;
        exitReflectRay.visible = false;
        emergentRay.visible = false;
        exitNormalLine.visible = false;
        undeviatedLine.visible = false;
        dispLine.visible = false;
        dispTickA.visible = false;
        dispTickB.visible = false;
        exitDot.visible = false;
        exitGlow.visible = false;
        internalHitDot.visible = false;
        theta2Arc.visible = false;
        if (dispLabel) dispLabel.visible = false;

        tirReflectArc.visible = showTheta1;
        if (showTheta1) {
          updateArc(tirReflectArc, _entry, 1.45, 0, theta1Rad, -1, 1, 0xfb7185);
          const midA = theta1Rad * 0.5;
          _pC.set(_entry.x - Math.cos(midA) * 2.08, axisY + 0.14, _entry.z + Math.sin(midA) * 2.08);
          theta2Label = updateSpriteLabel(
            root,
            theta2Label,
            'TIR',
            {
              fontSize: 32,
              color: '#fda4af',
              bg: 'rgba(69, 10, 26, 0.88)',
              borderColor: 'rgba(251, 113, 133, 0.65)',
              paddingX: 12,
              paddingY: 5,
              scale: 0.0108,
            },
            _pC
          );
          theta2Label.visible = true;
        } else if (theta2Label) {
          theta2Label.visible = false;
        }
      } else {
        // Refracted Ray Inside Block
        tirReflectArc.visible = false;
        const refrDir = res1.refracted;
        const theta2Rad = res1.theta2 ?? 0;
        const theta2Deg = radToDeg(theta2Rad);

        const hit1 = intersectBlockBounds(_entry, refrDir, halfD, halfW);
        hitRear = hit1.hitRear;
        _exitPt.copy(hit1.point);
        _exitNormal.copy(hit1.normal);

        const transmittedOpacity = Math.max(0.28, Math.pow(Math.max(0.05, res1.fresnelT), 0.35));
        internalRay.setEndpoints(_entry, _exitPt, transmittedOpacity, beamHex);

        const showTheta2 = theta2Deg >= 2 && hit1.t > 0.4;
        theta2Arc.visible = showTheta2;
        if (showTheta2) {
          const r2 = Math.min(1.4, Math.max(0.75, hit1.t * 0.58));
          updateArc(theta2Arc, _entry, r2, 0, theta2Rad, 1, 1, 0x34d399);
          const midA = theta2Rad * 0.5;
          _pC.set(
            _entry.x + Math.cos(midA) * (r2 + 0.5),
            axisY + 0.14,
            _entry.z + Math.sin(midA) * (r2 + 0.5)
          );
          theta2Label = updateSpriteLabel(
            root,
            theta2Label,
            'θ₂',
            {
              fontSize: 34,
              color: '#6ee7b7',
              bg: 'rgba(8, 13, 24, 0.84)',
              borderColor: 'rgba(52, 211, 153, 0.5)',
              paddingX: 12,
              paddingY: 5,
              scale: 0.0108,
            },
            _pC
          );
          theta2Label.visible = true;
        } else if (theta2Label) {
          theta2Label.visible = false;
        }

        exitDot.visible = true;
        exitGlow.visible = true;
        exitDot.position.copy(_exitPt);
        exitDot.material.color.set(beamHex);
        exitGlow.position.copy(_exitPt);
        exitGlow.material.color.set(beamHex);

        exitNormalLine.visible = true;
        if (hitRear) {
          _pA.set(_exitPt.x - Math.max(1.5, Math.min(d * 0.55 + 0.5, d + 0.8)), axisY, _exitPt.z);
          _pB.set(_exitPt.x + 2.6, axisY, _exitPt.z);
        } else {
          const nz = _exitNormal.z;
          _pA.set(_exitPt.x, axisY, _exitPt.z - nz * 2.1);
          _pB.set(_exitPt.x, axisY, _exitPt.z + nz * 1.9);
        }
        exitNormalLine.setEndpoints(_pA, _pB, 0x94a3b8, 0.72);

        res2 = snellRefract(refrDir, _exitNormal, n2, n1);

        const hitIntRefl = intersectBlockBounds(_exitPt, res2.reflected, halfD, halfW);
        if (res2.tir) {
          exitReflectRay.setEndpoints(_exitPt, hitIntRefl.point, 0.95, beamHex);
          internalHitDot.visible = hitIntRefl.t > 0.05;
          internalHitDot.position.copy(hitIntRefl.point);
          internalHitDot.material.color.set(beamHex);
        } else if (res2.fresnelR > 0.01) {
          const intOp = Math.max(0.16, Math.pow(res2.fresnelR, 0.45));
          exitReflectRay.setEndpoints(_exitPt, hitIntRefl.point, intOp, beamHex);
          internalHitDot.visible = false;
        } else {
          exitReflectRay.visible = false;
          internalHitDot.visible = false;
        }

        if (!res2.tir && res2.refracted) {
          _endPt.copy(_exitPt).addScaledVector(res2.refracted, EMERGENT_LEN);
          const emOpacity = Math.max(
            0.3,
            Math.pow(Math.max(0.08, res1.fresnelT * res2.fresnelT), 0.35)
          );
          emergentRay.setEndpoints(_exitPt, _endPt, emOpacity, beamHex);
        } else {
          emergentRay.visible = false;
        }

        if (hitRear && !res2.tir) {
          deltaZ = (d * Math.sin(theta1Rad - theta2Rad)) / Math.max(1e-5, Math.cos(theta2Rad));
        }

        const showShift = hitRear && !res2.tir && !indexMatched && Math.abs(deltaZ ?? 0) > 0.05;
        if (showShift) {
          const extLen = Math.min(11.5, d / Math.max(0.18, Math.cos(theta1Rad)) + EMERGENT_LEN - 0.3);
          _pA.copy(_entry);
          _pB.copy(_entry).addScaledVector(_incDir, extLen);
          undeviatedLine.visible = true;
          undeviatedLine.setEndpoints(_pA, _pB, 0xfbbf24, 0.68);

          const markerOffset = Math.min(2.6, EMERGENT_LEN * 0.48);
          _pB.copy(_exitPt).addScaledVector(_incDir, markerOffset);
          drawBracket(
            _entry,
            _incDir,
            _pB,
            axisY,
            `Δz = ${Math.abs(deltaZ).toFixed(2)} cm`,
            '#fde68a',
            'rgba(251, 191, 36, 0.58)',
            'rgba(15, 23, 42, 0.88)'
          );
        } else {
          undeviatedLine.visible = false;
          dispLine.visible = false;
          dispTickA.visible = false;
          dispTickB.visible = false;
          if (dispLabel) dispLabel.visible = false;
        }
      }
    }

    // ─── HUD Update ──────────────────────────────────────────────────
    const sideWallTIR = !res1.tir && !hitRear && Boolean(res2?.tir);
    const partialSpectralTIR = isWhite && anyWhiteTIR && !allWhiteTIR;
    let badge;
    if (res1.tir && (!isWhite || allWhiteTIR)) {
      badge = { text: 'TIR ACTIVE', tone: 'alert' };
    } else if (partialSpectralTIR) {
      badge = { text: 'Spectral TIR', tone: 'alert' };
    } else if (sideWallTIR) {
      badge = { text: 'Side-Wall TIR', tone: 'alert' };
    } else if (indexMatched) {
      badge = { text: 'Straight (n₁ = n₂)', tone: 'good' };
    } else if (isWhite) {
      badge = { text: 'Dispersing', tone: 'info' };
    } else {
      badge = { text: 'Refracting', tone: 'info' };
    }

    const theta2Text = res1.tir ? 'TIR' : `${radToDeg(res1.theta2 ?? 0).toFixed(1)}°`;
    const critText = criticalDeg !== null ? `${criticalDeg.toFixed(1)}°` : '—';
    const rPct = res1.fresnelR * 100;
    const dzText = deltaZ !== null ? `${Math.abs(deltaZ).toFixed(2)} cm` : '—';
    const spreadText = vrSpread !== null ? `${vrSpread.toFixed(2)} cm` : '—';

    let note = '';
    if (partialSpectralTIR) {
      note = 'Red wavelengths reach TIR before violet because Cauchy dispersion gives violet a higher n(λ).';
    } else if (res1.tir) {
      note = `θ₁ (${theta1Deg}°) > θc (${critText}) — 100% of light reflects back into medium 1 (n₁ > n₂).`;
    } else if (sideWallTIR) {
      note = 'Steep refracted ray hits the block side wall above its critical angle, producing internal TIR.';
    } else if (indexMatched) {
      note = 'Refractive indices match (n₁ = n₂): zero refraction, zero reflection, and Δz = 0.';
    } else if (isWhite) {
      note = `Cauchy dispersion splits white light inside the block (n₃₉₀=${nViolet.toFixed(3)}, n₆₉₀=${nRed.toFixed(3)}). Emergent rainbow rays stay parallel.`;
    } else if (criticalDeg !== null && criticalDeg - theta1Deg < 8) {
      note = `Approaching critical angle θc = ${critText} — partial Fresnel reflection R rises sharply.`;
    } else if (hitRear && Math.abs(deltaZ ?? 0) > 0.05) {
      note = 'Emergent ray is parallel to the incident ray, shifted laterally by Δz = d·sin(θ₁−θ₂)/cosθ₂.';
    }

    const metrics = isWhite
      ? [
          { label: 'θ₁', value: `${theta1Deg.toFixed(0)}°` },
          { label: 'θ₂ (589 nm)', value: theta2Text, tone: res1.tir ? 'alert' : 'accent' },
          {
            label: 'V–R Spread',
            value: spreadText,
            tone: vrSpread !== null && vrSpread > 0.025 ? 'accent' : '',
          },
          {
            label: 'Critical θc',
            value: critText,
            tone: res1.tir || partialSpectralTIR ? 'alert' : criticalDeg !== null ? 'accent' : '',
          },
          {
            label: 'Reflectance R',
            value: `${rPct.toFixed(1)}%`,
            tone: res1.tir ? 'alert' : '',
          },
          { label: 'Lateral Δz', value: dzText },
        ]
      : [
          { label: 'θ₁', value: `${theta1Deg.toFixed(0)}°` },
          { label: 'θ₂', value: theta2Text, tone: res1.tir ? 'alert' : 'accent' },
          {
            label: 'Critical θc',
            value: critText,
            tone: res1.tir ? 'alert' : criticalDeg !== null ? 'accent' : '',
          },
          {
            label: 'Reflectance R',
            value: `${rPct.toFixed(1)}%`,
            tone: res1.tir ? 'alert' : '',
          },
          { label: 'Lateral Δz', value: dzText },
          { label: 'λ', value: `${Math.round(wavelength)} nm` },
        ];

    uiBridge?.setHUD({
      formulaLatex: isWhite
        ? 'n(\\lambda) = n_D + B\\!\\left(\\tfrac{1}{\\lambda^2}-\\tfrac{1}{\\lambda_D^2}\\right)'
        : 'n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2',
      formulaText: isWhite ? 'n₁ sinθ₁ = n(λ) sinθ₂' : 'n₁ sinθ₁ = n₂ sinθ₂',
      badge,
      metrics,
      note,
    });

    // ─── High School Lab Graph Update ────────────────────────────────
    if (uiBridge && typeof uiBridge.setGraph === 'function') {
      const slope = n1 / n2;
      const sinCrit = n1 > n2 ? n2 / n1 : null;
      const brewsterDeg = radToDeg(Math.atan(n2 / n1));

      // Mode 0: sin θ₂ vs sin θ₁ (Snell's Law verification)
      const snellPts = [];
      const snellVioletPts = [];
      const snellRedPts = [];
      const snellSteps = 80;
      for (let i = 0; i <= snellSteps; i += 1) {
        const sx = i / snellSteps;
        const sy = slope * sx;
        if (sy <= 1.0 + 1e-6) {
          snellPts.push({ x: sx, y: Math.min(1, sy) });
        }
        if (isWhite) {
          const syV = (n1 / nViolet) * sx;
          if (syV <= 1.0 + 1e-6) snellVioletPts.push({ x: sx, y: Math.min(1, syV) });
          const syR = (n1 / nRed) * sx;
          if (syR <= 1.0 + 1e-6) snellRedPts.push({ x: sx, y: Math.min(1, syR) });
        }
      }
      if (sinCrit !== null && sinCrit <= 1) {
        snellPts.push({ x: sinCrit, y: 1.0 });
      }
      if (isWhite) {
        if (n1 > nViolet && nViolet / n1 <= 1) {
          snellVioletPts.push({ x: nViolet / n1, y: 1.0 });
        }
        if (n1 > nRed && nRed / n1 <= 1) {
          snellRedPts.push({ x: nRed / n1, y: 1.0 });
        }
      }

      const snellSeries = isWhite
        ? [
            { points: snellVioletPts, color: 'rgba(167, 139, 250, 0.72)', width: 1.3 },
            { points: snellRedPts, color: 'rgba(248, 113, 113, 0.72)', width: 1.3 },
            { points: snellPts, color: '#fbbf24', width: 2.0 },
          ]
        : [{ points: snellPts, color: '#38bdf8', width: 2.0 }];

      const snellGuides = [];
      if (sinCrit !== null && sinCrit <= 1) {
        snellGuides.push({
          x: sinCrit,
          color: 'rgba(251, 113, 133, 0.85)',
          dash: [4, 3],
          label: `sin θc = ${sinCrit.toFixed(2)}`,
        });
      }

      // Mode 1: Fresnel Reflectance R (%) vs θ₁ (°)
      const angleSamples = [];
      for (let a = 0; a <= 80; a += 0.5) angleSamples.push(a);
      if (criticalDeg !== null && criticalDeg > 0 && criticalDeg < 80) {
        angleSamples.push(Math.max(0, criticalDeg - 0.05));
        angleSamples.push(criticalDeg);
        angleSamples.sort((a, b) => a - b);
      }

      const rPts = [];
      const rpPts = [];
      for (const a of angleSamples) {
        const fr = fresnelScalar(degToRad(a), n1, n2);
        rPts.push({ x: a, y: fr.R * 100 });
        rpPts.push({ x: a, y: fr.Rp * 100 });
      }

      const reflGuides = [];
      if (criticalDeg !== null && criticalDeg <= 80) {
        reflGuides.push({
          x: criticalDeg,
          color: 'rgba(251, 113, 133, 0.88)',
          dash: [4, 3],
          label: `θc = ${criticalDeg.toFixed(1)}°`,
        });
      }
      if (Math.abs(n2 - n1) > 0.02 && brewsterDeg > 0 && brewsterDeg <= 80) {
        reflGuides.push({
          x: brewsterDeg,
          color: 'rgba(52, 211, 153, 0.72)',
          dash: [3, 3],
          label: `θB = ${brewsterDeg.toFixed(1)}°`,
        });
      }

      uiBridge.setGraph({
        modes: [
          {
            tabLabel: 'sin θ₁ vs sin θ₂',
            title: 'Snell’s Law: sin θ₂ vs sin θ₁',
            subtitle: `n₁ = ${n1.toFixed(2)}, n₂ = ${n2.toFixed(2)}${isWhite ? ` (589 nm ref.)` : ''}${criticalDeg !== null ? ` · TIR above θc = ${criticalDeg.toFixed(1)}°` : ''}`,
            badgeText: `slope = ${slope.toFixed(2)} (n₁/n₂)`,
            xMin: 0,
            xMax: 1,
            yMin: 0,
            yMax: 1,
            xTicks: 5,
            yTicks: 5,
            xLabel: 'sin θ₁',
            yLabel: 'sin θ₂',
            formatX: (v) => v.toFixed(1),
            formatY: (v) => v.toFixed(1),
            guides: snellGuides,
            series: snellSeries,
            currentPoint:
              !res1.tir && res1.theta2 !== null
                ? {
                    x: Math.sin(theta1Rad),
                    y: Math.sin(res1.theta2),
                    color: isWhite ? '#f8fafc' : rgb.hexString,
                  }
                : null,
          },
          {
            tabLabel: 'Reflectance R vs θ₁',
            title: 'Fresnel Reflectance R vs θ₁',
            subtitle: `Unpolarized R = ½(Rₛ + Rₚ)${n1 > n2 ? ` · Jumps to 100% at θc = ${criticalDeg.toFixed(1)}°` : ''}${Math.abs(n2 - n1) > 0.02 ? ` · θB = ${brewsterDeg.toFixed(1)}°` : ''}`,
            badgeText: `R = ${rPct.toFixed(1)}% · T = ${(100 - rPct).toFixed(1)}%`,
            xMin: 0,
            xMax: 80,
            yMin: 0,
            yMax: 100,
            xTicks: 4,
            yTicks: 5,
            xLabel: 'Incident angle θ₁ (°)',
            yLabel: 'Reflectance R (%)',
            formatX: (v) => `${v.toFixed(0)}°`,
            formatY: (v) => `${v.toFixed(0)}%`,
            guides: reflGuides,
            series: [
              {
                points: rpPts,
                color: 'rgba(52, 211, 153, 0.45)',
                width: 1.2,
                dash: [3, 3],
              },
              {
                points: rPts,
                color: '#38bdf8',
                width: 2.0,
                fill: 'rgba(56, 189, 248, 0.14)',
              },
            ],
            currentPoint: {
              x: theta1Deg,
              y: rPct,
              color: res1.tir ? '#fb7185' : isWhite ? '#f8fafc' : rgb.hexString,
            },
          },
        ],
      });
    }
  },

  dispose(scene) {
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
    }

    root = null;
    uiBridge = null;
    laser = null;
    block = null;
    glassMat = null;
    glassEdgesMat = null;

    incidentRay = null;
    entryReflectRay = null;
    internalRay = null;
    exitReflectRay = null;
    emergentRay = null;

    whiteGroup = null;
    whiteSamples = [];
    whiteInternalRays = [];
    whiteEmergentRays = [];
    whiteEntryReflectRays = [];
    whiteExitReflectRays = [];

    entryNormalLine = null;
    exitNormalLine = null;
    undeviatedLine = null;
    dispLine = null;
    dispTickA = null;
    dispTickB = null;

    entryDot = null;
    entryGlow = null;
    exitDot = null;
    exitGlow = null;
    internalHitDot = null;

    theta1Arc = null;
    theta2Arc = null;
    tirReflectArc = null;
    theta1Label = null;
    theta2Label = null;
    dispLabel = null;
    mediumLabel = null;

    mediumGroup = null;
    mediumPadMat = null;
    mediumBorderMat = null;
  },
};

export default glassBlockExperiment;
