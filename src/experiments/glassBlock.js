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
const MAX_MULTI_HALF_W = 5.15;
const INCIDENT_LEN = 5.2;
const EMERGENT_LEN = 5.2;
const REFLECT_LEN = 4.6;
const GHOST_EMERGENT_LEN_2 = 4.3;
const GHOST_EMERGENT_LEN_3 = 3.5;
const GHOST_REFLECT_LEN_2 = 3.9;
const GHOST_REFLECT_LEN_3 = 3.2;
const ARC_SEGMENTS = 32;
const WHITE_RAY_COUNT = 21;
const WHITE_DISPERSION_STRENGTH = 1.35;
const MAX_WAVEFRONT_BARS = 140;
const WAVE_MARCH_FREQ = 0.9;
const WAVE_BAR_HALF_SPAN = 0.45;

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

// Multiple internal reflection ghosts (B1→B2→T2, B3→B4→T3, R2, R3)
let multiReflGroup = null;
let multiB2Ray = null;
let multiT2Ray = null;
let multiR2Ray = null;
let multiB3Ray = null;
let multiB4Ray = null;
let multiT3Ray = null;
let multiR3Ray = null;
let multiDotE1 = null;
let multiDotX2 = null;
let multiDotE2 = null;
let multiDotX3 = null;
let t1Label = null;
let t2Label = null;
let t3Label = null;
let r2Label = null;
let r3Label = null;

// Animated wavefront crest bars (InstancedMesh)
let wavefrontMesh = null;
let wavefrontMat = null;
let lastElapsed = 0;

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
const _mEnd = new THREE.Vector3();
const _mLabelPos = new THREE.Vector3();
const _wfMatrix = new THREE.Matrix4();
const _wfPos = new THREE.Vector3();
const _wfQuat = new THREE.Quaternion();
const _wfScale = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _wfColor = new THREE.Color();
const _whiteColor = new THREE.Color(0xffffff);
const _clipRes = { lo: 0, hi: 0 };
const _wfCountRef = { count: 0 };

// Cached ray geometry for lightweight per-frame wavefront marching in tick(elapsed)
const waveState = {
  active: false,
  axisY: BENCH_CONSTANTS.OPTICAL_AXIS_Y,
  halfD: 1.4,
  halfW: BLOCK_WIDTH / 2,
  lambda1: 0.72,
  lambda2: 0.47,
  halfSpanIn: WAVE_BAR_HALF_SPAN,
  halfSpanInt: WAVE_BAR_HALF_SPAN,
  incStart: new THREE.Vector3(),
  incDir: new THREE.Vector3(1, 0, 0),
  incLen: INCIDENT_LEN,
  entry: new THREE.Vector3(),
  hasInternal: false,
  refrDir: new THREE.Vector3(1, 0, 0),
  intLen: 0,
  exitPt: new THREE.Vector3(),
  exitNormal: new THREE.Vector3(-1, 0, 0),
  hitRear: true,
  hasEmergent: false,
  emergDir: new THREE.Vector3(1, 0, 0),
  emergLen: EMERGENT_LEN,
  hasEntryTir: false,
  entryReflDir: new THREE.Vector3(-1, 0, 0),
  entryReflLen: REFLECT_LEN,
  hasExitTir: false,
  exitReflDir: new THREE.Vector3(-1, 0, 0),
  exitReflLen: 0,
};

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

/**
 * Perceptual Fresnel-scaled opacity for multiple internal reflection ghosts.
 * Preserves progressive falloff across reflection orders while clamping to >= 0.24
 * so students can clearly follow B₁→B₂→T₂, B₃→B₄→T₃, and reflected ghosts R₂, R₃.
 */
function ghostOpacity(fresnelIntensity, order) {
  const scaled = Math.pow(Math.max(0, fresnelIntensity), 0.22);
  const orderCeiling = Math.max(0.32, 0.72 - (order - 1) * 0.11);
  const orderFloor = Math.max(0.24, 0.36 - (order - 1) * 0.04);
  return Math.max(0.24, Math.min(orderCeiling, orderFloor + (orderCeiling - orderFloor) * scaled));
}

function hideMultipleReflections() {
  if (multiReflGroup) multiReflGroup.visible = false;
  if (multiB2Ray) multiB2Ray.visible = false;
  if (multiT2Ray) multiT2Ray.visible = false;
  if (multiR2Ray) multiR2Ray.visible = false;
  if (multiB3Ray) multiB3Ray.visible = false;
  if (multiB4Ray) multiB4Ray.visible = false;
  if (multiT3Ray) multiT3Ray.visible = false;
  if (multiR3Ray) multiR3Ray.visible = false;
  if (multiDotE1) multiDotE1.visible = false;
  if (multiDotX2) multiDotX2.visible = false;
  if (multiDotE2) multiDotE2.visible = false;
  if (multiDotX3) multiDotX3.visible = false;
  if (t1Label) t1Label.visible = false;
  if (t2Label) t2Label.visible = false;
  if (t3Label) t3Label.visible = false;
  if (r2Label) r2Label.visible = false;
  if (r3Label) r3Label.visible = false;
}

/**
 * Clip `_clipRes` ([lo, hi]) against `originVal + q * dirVal ∈ [minBound, maxBound]`.
 */
function clipWavefrontInterval(originVal, dirVal, minBound, maxBound) {
  if (Math.abs(dirVal) < 1e-6) {
    if (originVal < minBound - 1e-5 || originVal > maxBound + 1e-5) return false;
    return _clipRes.hi - _clipRes.lo >= 0.045;
  }
  if (dirVal > 0) {
    if (Number.isFinite(minBound)) {
      _clipRes.lo = Math.max(_clipRes.lo, (minBound - originVal) / dirVal);
    }
    if (Number.isFinite(maxBound)) {
      _clipRes.hi = Math.min(_clipRes.hi, (maxBound - originVal) / dirVal);
    }
  } else {
    if (Number.isFinite(maxBound)) {
      _clipRes.lo = Math.max(_clipRes.lo, (maxBound - originVal) / dirVal);
    }
    if (Number.isFinite(minBound)) {
      _clipRes.hi = Math.min(_clipRes.hi, (minBound - originVal) / dirVal);
    }
  }
  return _clipRes.hi - _clipRes.lo >= 0.045;
}

/**
 * Populate InstancedMesh matrices for perpendicular wavefront crest bars along one ray segment.
 */
function emitSegmentWavefronts(
  startPt,
  dir,
  segLen,
  spacing,
  phaseRefDist,
  phaseFrac,
  halfSpan,
  sMin,
  sMax,
  xMin,
  xMax,
  zMin,
  zMax,
  axisY
) {
  if (segLen < 1e-3 || spacing < 0.08) return;
  const px = -dir.z;
  const pz = dir.x;
  const yaw = Math.atan2(-dir.z, dir.x);
  _wfQuat.setFromAxisAngle(_yAxis, yaw);

  const kMin = Math.ceil((sMin - phaseRefDist) / spacing - phaseFrac);
  const kMax = Math.floor((sMax - phaseRefDist) / spacing - phaseFrac);

  for (let k = kMin; k <= kMax; k += 1) {
    if (_wfCountRef.count >= MAX_WAVEFRONT_BARS) break;
    const s = phaseRefDist + (k + phaseFrac) * spacing;
    if (s < sMin - 1e-4 || s > sMax + 1e-4) continue;

    const ox = startPt.x + dir.x * s;
    const oz = startPt.z + dir.z * s;

    _clipRes.lo = -halfSpan;
    _clipRes.hi = halfSpan;
    if (!clipWavefrontInterval(ox, px, xMin, xMax)) continue;
    if (!clipWavefrontInterval(oz, pz, zMin, zMax)) continue;

    const barLen = _clipRes.hi - _clipRes.lo;
    const qMid = 0.5 * (_clipRes.lo + _clipRes.hi);
    _wfPos.set(ox + px * qMid, axisY + 0.024, oz + pz * qMid);
    _wfScale.set(1, 1, barLen);
    _wfMatrix.compose(_wfPos, _wfQuat, _wfScale);
    wavefrontMesh.setMatrixAt(_wfCountRef.count, _wfMatrix);
    _wfCountRef.count += 1;
  }
}

/**
 * Recompute all animated wavefront crest bar transforms at time `elapsed` with exact
 * phase continuity across both the entry face (λ₁ → λ₂) and exit face (λ₂ → λ₁).
 */
function updateWavefrontBars(elapsed) {
  if (!wavefrontMesh || !waveState.active) return;

  _wfCountRef.count = 0;
  const { axisY, halfD, halfW, lambda1, lambda2, halfSpanIn, halfSpanInt } = waveState;
  const phi0 = elapsed * WAVE_MARCH_FREQ;
  const frac1 = ((phi0 % 1) + 1) % 1;

  // 1. Incoming ray crests (spacing λ_vis, clipped outside x <= -halfD)
  emitSegmentWavefronts(
    waveState.incStart,
    waveState.incDir,
    waveState.incLen,
    lambda1,
    waveState.incLen,
    frac1,
    halfSpanIn,
    0.08,
    waveState.incLen + halfSpanIn,
    -Infinity,
    -halfD - 0.002,
    -Infinity,
    Infinity,
    axisY
  );

  // 2. Entry TIR reflected crests (spacing λ_vis)
  if (waveState.hasEntryTir) {
    emitSegmentWavefronts(
      waveState.entry,
      waveState.entryReflDir,
      waveState.entryReflLen,
      lambda1,
      0,
      frac1,
      halfSpanIn * 0.88,
      0.06,
      waveState.entryReflLen - 0.06,
      -Infinity,
      -halfD - 0.002,
      -Infinity,
      Infinity,
      axisY
    );
  }

  // 3. Internal refracted ray crests (compressed to λ₂ = λ_vis * n₁ / n₂ inside block)
  if (waveState.hasInternal) {
    emitSegmentWavefronts(
      waveState.entry,
      waveState.refrDir,
      waveState.intLen,
      lambda2,
      0,
      frac1,
      halfSpanInt,
      -halfSpanInt,
      waveState.intLen + halfSpanInt,
      -halfD + 0.002,
      halfD - 0.002,
      -halfW + 0.002,
      halfW - 0.002,
      axisY
    );

    const frac2 = (((phi0 - waveState.intLen / Math.max(0.08, lambda2)) % 1) + 1) % 1;

    // 4. Emergent ray crests (expanding back to λ_vis outside exit face)
    if (waveState.hasEmergent) {
      let emXMin = -Infinity;
      let emXMax = Infinity;
      let emZMin = -Infinity;
      let emZMax = Infinity;
      if (waveState.hitRear) {
        emXMin = halfD + 0.002;
      } else if (waveState.exitNormal.z < -0.5) {
        emZMin = halfW + 0.002;
      } else if (waveState.exitNormal.z > 0.5) {
        emZMax = -halfW - 0.002;
      }

      emitSegmentWavefronts(
        waveState.exitPt,
        waveState.emergDir,
        waveState.emergLen,
        lambda1,
        0,
        frac2,
        halfSpanIn,
        -halfSpanIn,
        waveState.emergLen - 0.08,
        emXMin,
        emXMax,
        emZMin,
        emZMax,
        axisY
      );
    } else if (waveState.hasExitTir) {
      // Side-wall TIR internal reflection crests (spacing λ₂)
      emitSegmentWavefronts(
        waveState.exitPt,
        waveState.exitReflDir,
        waveState.exitReflLen,
        lambda2,
        0,
        frac2,
        halfSpanInt * 0.85,
        0.06,
        waveState.exitReflLen - 0.05,
        -halfD + 0.002,
        halfD - 0.002,
        -halfW + 0.002,
        halfW - 0.002,
        axisY
      );
    }
  }

  wavefrontMesh.count = _wfCountRef.count;
  wavefrontMesh.instanceMatrix.needsUpdate = true;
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
    showMultipleReflections: false,
    showWavefronts: false,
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
    {
      type: 'toggle',
      key: 'showMultipleReflections',
      label: 'Show Multiple Internal Reflections',
      hint: 'Trace internal zig-zag ghosts (B₁→B₂→T₂, B₃→B₄→T₃) & reflected ghosts (R₂, R₃)',
      enabledWhen: (p) => p.sourceMode === 'mono',
    },
    {
      type: 'toggle',
      key: 'showWavefronts',
      label: 'Show Wavefront Crests (λ/n)',
      hint: 'Animated wavefront crests compressing to λ₂ = λ₁·(n₁/n₂) inside the glass',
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

    // Multiple internal reflections pool (B₂, T₂, R₂, B₃, B₄, T₃, R₃ + bounce markers)
    multiReflGroup = new THREE.Group();
    multiReflGroup.name = 'multipleInternalReflections';
    multiReflGroup.visible = false;
    multiB2Ray = createLaserRay(initColor, 0.024, 0.064);
    multiT2Ray = createLaserRay(initColor, 0.026, 0.07);
    multiR2Ray = createLaserRay(initColor, 0.024, 0.064);
    multiB3Ray = createLaserRay(initColor, 0.021, 0.056);
    multiB4Ray = createLaserRay(initColor, 0.02, 0.052);
    multiT3Ray = createLaserRay(initColor, 0.022, 0.06);
    multiR3Ray = createLaserRay(initColor, 0.021, 0.056);

    const makeBounceDot = () => {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 12, 12),
        new THREE.MeshBasicMaterial({
          color: initColor,
          transparent: true,
          opacity: 0.72,
          toneMapped: false,
        })
      );
      dot.renderOrder = 15;
      dot.visible = false;
      return dot;
    };
    multiDotE1 = makeBounceDot();
    multiDotX2 = makeBounceDot();
    multiDotE2 = makeBounceDot();
    multiDotX3 = makeBounceDot();

    multiReflGroup.add(
      multiB2Ray,
      multiT2Ray,
      multiR2Ray,
      multiB3Ray,
      multiB4Ray,
      multiT3Ray,
      multiR3Ray,
      multiDotE1,
      multiDotX2,
      multiDotE2,
      multiDotX3
    );
    root.add(multiReflGroup);

    // Animated wavefront crest bars (single InstancedMesh draw call, zero per-frame allocs)
    const wfGeom = new THREE.BoxGeometry(0.034, 0.044, 1.0);
    wavefrontMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
    });
    wavefrontMesh = new THREE.InstancedMesh(wfGeom, wavefrontMat, MAX_WAVEFRONT_BARS);
    wavefrontMesh.name = 'wavefrontCrestBars';
    wavefrontMesh.count = 0;
    wavefrontMesh.visible = false;
    wavefrontMesh.frustumCulled = false;
    wavefrontMesh.renderOrder = 14;
    root.add(wavefrontMesh);
  },

  update(params) {
    if (!root || !laser || !block) return;

    const isWhite = params.sourceMode === 'white';
    const theta1Deg = Number(params.theta1 ?? 42);
    const n1 = Math.max(1.0, Number(params.n1 ?? 1.0));
    const n2 = Math.max(1.0, Number(params.n2 ?? 1.52));
    const d = Math.max(0.5, Number(params.thickness ?? 2.8));
    const wavelength = Number(params.wavelength ?? 532);
    const showMultiRefl = Boolean(params.showMultipleReflections);
    const showWavefronts = Boolean(params.showWavefronts);

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
    const halfD = d / 2;
    const rgb = wavelengthToRGB(wavelength);
    const beamHex = isWhite ? 0xf8fafc : rgb.hex;
    const theta1Rad = degToRad(theta1Deg);

    // ─── Snell's Law & Fresnel at Entry Face (reference n2 / 589 nm) ─
    _incDir.set(Math.cos(theta1Rad), 0, Math.sin(theta1Rad)).normalize();
    _entryNormal.set(-1, 0, 0);
    const res1 = snellRefract(_incDir, _entryNormal, n1, n2);
    const indexMatched = Math.abs(n1 - n2) < 0.005;

    // When showing multiple internal reflections in mono refracting mode, gently shift
    // entry toward -Z and expand slab width (within viewport) so T₁, T₂, T₃ & R₂, R₃
    // bounce cleanly between the parallel front and rear faces.
    const multiActiveMode = showMultiRefl && !isWhite && !res1.tir && !indexMatched;
    let entryZ = 0;
    let halfW = BLOCK_WIDTH / 2;
    let activeIncLen = INCIDENT_LEN;
    if (multiActiveMode) {
      const zStepPreview = d * Math.tan(res1.theta2 ?? 0);
      if (zStepPreview > 0.05) {
        entryZ = -Math.min(2.35, 2.2 * zStepPreview);
        const neededHalfW = Math.max(
          BLOCK_WIDTH / 2,
          Math.abs(entryZ) + 0.55,
          entryZ + 5 * zStepPreview + 0.52
        );
        halfW = Math.min(MAX_MULTI_HALF_W, neededHalfW);
        activeIncLen = Math.max(3.9, INCIDENT_LEN - Math.abs(entryZ) * 0.42);
      }
    }
    const activeBlockWidth = halfW * 2;

    // Reset multiple-reflection overlay before tracing this frame
    hideMultipleReflections();

    // ─── Update Block Geometry & Optical Material ────────────────────
    if (typeof block.userData?.setDimensions === 'function') {
      block.userData.setDimensions(d, BLOCK_HEIGHT, activeBlockWidth);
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
    _entry.set(-halfD, axisY, entryZ);
    _incStart.copy(_entry).addScaledVector(_incDir, -activeIncLen);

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

    // Entry face dashed surface normal at x = -halfD, z = entryZ
    _pA.set(-halfD - 2.6, axisY, entryZ);
    _pB.set(-halfD + Math.max(1.9, Math.min(d + 0.9, d * 0.65 + 0.6)), axisY, entryZ);
    entryNormalLine.setEndpoints(_pA, _pB, 0x94a3b8, 0.78);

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

      // Entry Fresnel reflected ray (R₁)
      const entryReflEnd = _entry.clone().addScaledVector(res1.reflected, REFLECT_LEN);
      if (res1.tir) {
        entryReflectRay.setEndpoints(_entry, entryReflEnd, 1.0, beamHex);
      } else if (multiActiveMode) {
        const reflOpacity = Math.max(0.24, Math.pow(res1.fresnelR, 0.45));
        entryReflectRay.setEndpoints(_entry, entryReflEnd, reflOpacity, beamHex);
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
        } else if (multiActiveMode && hitRear) {
          // B₁ is the first internal bounce leg leading into B₂ → T₂ and R₂
          const opB1 = ghostOpacity(res1.fresnelT * res2.fresnelR, 1);
          exitReflectRay.setEndpoints(_exitPt, hitIntRefl.point, opB1, beamHex);
          internalHitDot.visible = false;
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

        // ─── Multiple Internal Reflections: B₁→B₂→T₂, B₃→B₄→T₃ & R₂, R₃ ─
        if (multiActiveMode && hitRear && !res2.tir && res2.refracted && multiReflGroup) {
          multiReflGroup.visible = true;

          const emDir = res2.refracted;
          const emPerpX = -emDir.z;
          const emPerpZ = emDir.x;
          const canLabelGhosts = Math.abs(_exitPt.z - _entry.z) >= 0.24;

          const tPrimaryOpts = {
            fontSize: 26,
            color: '#f8fafc',
            bg: 'rgba(8, 13, 24, 0.88)',
            borderColor: 'rgba(56, 189, 248, 0.72)',
            paddingX: 9,
            paddingY: 4,
            scale: 0.0092,
          };
          const tGhostOpts = {
            fontSize: 24,
            color: '#e2e8f0',
            bg: 'rgba(8, 13, 24, 0.84)',
            borderColor: 'rgba(148, 163, 184, 0.56)',
            paddingX: 8,
            paddingY: 3,
            scale: 0.0088,
          };
          const rGhostOpts = {
            fontSize: 22,
            color: '#cbd5e1',
            bg: 'rgba(8, 13, 24, 0.80)',
            borderColor: 'rgba(148, 163, 184, 0.42)',
            paddingX: 7,
            paddingY: 3,
            scale: 0.0082,
          };

          // Compact T₁ label alongside main emergent beam (kept cleanly outside exit face)
          _mLabelPos.set(
            Math.max(halfD + 0.48, _exitPt.x + emDir.x * 1.25 + emPerpX * 0.26),
            axisY + 0.16,
            _exitPt.z + emDir.z * 1.25 + emPerpZ * 0.26
          );
          t1Label = updateSpriteLabel(root, t1Label, 'T₁', tPrimaryOpts, _mLabelPos);
          t1Label.visible = true;

          const intB1 = res1.fresnelT * res2.fresnelR;

          // First entry-face internal bounce point E₁ (end of B₁)
          if (hitIntRefl.t > 0.05 && hitIntRefl.normal.x > 0.5) {
            const ptE1 = hitIntRefl.point;
            multiDotE1.visible = true;
            multiDotE1.position.copy(ptE1);
            multiDotE1.material.color.set(beamHex);

            const resE1 = snellRefract(res2.reflected, hitIntRefl.normal, n2, n1);

            // Secondary reflected ghost R₂ emerging on entry face (parallel to R₁)
            if (!resE1.tir && resE1.refracted) {
              const opR2 = ghostOpacity(intB1 * resE1.fresnelT, 1);
              _mEnd.copy(ptE1).addScaledVector(resE1.refracted, GHOST_REFLECT_LEN_2);
              multiR2Ray.setEndpoints(ptE1, _mEnd, opR2, beamHex);

              if (canLabelGhosts) {
                const rPerpX = resE1.refracted.z;
                const rPerpZ = -resE1.refracted.x;
                _mLabelPos.set(
                  Math.min(-halfD - 0.48, ptE1.x + resE1.refracted.x * 1.2 + rPerpX * 0.26),
                  axisY + 0.15,
                  ptE1.z + resE1.refracted.z * 1.2 + rPerpZ * 0.26
                );
                r2Label = updateSpriteLabel(root, r2Label, 'R₂', rGhostOpts, _mLabelPos);
                r2Label.visible = true;
              }
            }

            // Internal leg B₂: E₁ → X₂
            const intB2 = intB1 * resE1.fresnelR;
            const hitB2 = intersectBlockBounds(ptE1, resE1.reflected, halfD, halfW);
            if (hitB2.t > 0.05) {
              const opB2 = ghostOpacity(intB2, 2);
              multiB2Ray.setEndpoints(ptE1, hitB2.point, opB2, beamHex);

              // Rear-face exit point X₂ → emergent beam T₂ & bounce leg B₃
              if (hitB2.hitRear) {
                const ptX2 = hitB2.point;
                multiDotX2.visible = true;
                multiDotX2.position.copy(ptX2);
                multiDotX2.material.color.set(beamHex);

                const resX2 = snellRefract(resE1.reflected, hitB2.normal, n2, n1);
                if (!resX2.tir && resX2.refracted) {
                  const opT2 = ghostOpacity(intB2 * resX2.fresnelT, 2);
                  _mEnd.copy(ptX2).addScaledVector(resX2.refracted, GHOST_EMERGENT_LEN_2);
                  multiT2Ray.setEndpoints(ptX2, _mEnd, opT2, beamHex);

                  if (canLabelGhosts) {
                    _mLabelPos.set(
                      Math.max(halfD + 0.48, ptX2.x + emDir.x * 1.25 + emPerpX * 0.26),
                      axisY + 0.16,
                      ptX2.z + emDir.z * 1.25 + emPerpZ * 0.26
                    );
                    t2Label = updateSpriteLabel(root, t2Label, 'T₂', tGhostOpts, _mLabelPos);
                    t2Label.visible = true;
                  }
                }

                // Internal leg B₃: X₂ → E₂
                const intB3 = intB2 * resX2.fresnelR;
                const hitB3 = intersectBlockBounds(ptX2, resX2.reflected, halfD, halfW);
                if (hitB3.t > 0.05) {
                  const opB3 = ghostOpacity(intB3, 3);
                  multiB3Ray.setEndpoints(ptX2, hitB3.point, opB3, beamHex);

                  // Second entry-face bounce point E₂ → ghost R₃ & leg B₄
                  if (hitB3.normal.x > 0.5) {
                    const ptE2 = hitB3.point;
                    multiDotE2.visible = true;
                    multiDotE2.position.copy(ptE2);
                    multiDotE2.material.color.set(beamHex);

                    const resE2 = snellRefract(resX2.reflected, hitB3.normal, n2, n1);
                    if (!resE2.tir && resE2.refracted) {
                      const opR3 = ghostOpacity(intB3 * resE2.fresnelT, 3);
                      _mEnd.copy(ptE2).addScaledVector(resE2.refracted, GHOST_REFLECT_LEN_3);
                      multiR3Ray.setEndpoints(ptE2, _mEnd, opR3, beamHex);

                      if (canLabelGhosts) {
                        const rPerpX = resE2.refracted.z;
                        const rPerpZ = -resE2.refracted.x;
                        _mLabelPos.set(
                          Math.min(-halfD - 0.48, ptE2.x + resE2.refracted.x * 1.2 + rPerpX * 0.26),
                          axisY + 0.15,
                          ptE2.z + resE2.refracted.z * 1.2 + rPerpZ * 0.26
                        );
                        r3Label = updateSpriteLabel(root, r3Label, 'R₃', rGhostOpts, _mLabelPos);
                        r3Label.visible = true;
                      }
                    }

                    // Internal leg B₄: E₂ → X₃
                    const intB4 = intB3 * resE2.fresnelR;
                    const hitB4 = intersectBlockBounds(ptE2, resE2.reflected, halfD, halfW);
                    if (hitB4.t > 0.05) {
                      const opB4 = ghostOpacity(intB4, 4);
                      multiB4Ray.setEndpoints(ptE2, hitB4.point, opB4, beamHex);

                      // Rear-face exit point X₃ → emergent beam T₃
                      if (hitB4.hitRear) {
                        const ptX3 = hitB4.point;
                        multiDotX3.visible = true;
                        multiDotX3.position.copy(ptX3);
                        multiDotX3.material.color.set(beamHex);

                        const resX3 = snellRefract(resE2.reflected, hitB4.normal, n2, n1);
                        if (!resX3.tir && resX3.refracted) {
                          const opT3 = ghostOpacity(intB4 * resX3.fresnelT, 4);
                          _mEnd.copy(ptX3).addScaledVector(resX3.refracted, GHOST_EMERGENT_LEN_3);
                          multiT3Ray.setEndpoints(ptX3, _mEnd, opT3, beamHex);

                          if (canLabelGhosts) {
                            _mLabelPos.set(
                              Math.max(halfD + 0.48, ptX3.x + emDir.x * 1.25 + emPerpX * 0.26),
                              axisY + 0.16,
                              ptX3.z + emDir.z * 1.25 + emPerpZ * 0.26
                            );
                            t3Label = updateSpriteLabel(root, t3Label, 'T₃', tGhostOpts, _mLabelPos);
                            t3Label.visible = true;
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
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

    // ─── Wavefront Crest Bars (λ_vis → λ_vis·n₁/n₂ → λ_vis) ─────────
    if (showWavefronts && wavefrontMesh) {
      const effectiveNm = isWhite ? 589 : wavelength;
      const lambdaVis = 0.72 * (effectiveNm / 550);
      const lambdaInt = lambdaVis * (n1 / n2);
      const cosT1 = Math.max(0.25, Math.cos(theta1Rad));
      const cosT2 = res1.tir ? cosT1 : Math.cos(res1.theta2 ?? 0);

      waveState.active = true;
      waveState.axisY = axisY;
      waveState.halfD = halfD;
      waveState.halfW = halfW;
      waveState.lambda1 = lambdaVis;
      waveState.lambda2 = lambdaInt;
      waveState.halfSpanIn = WAVE_BAR_HALF_SPAN;
      waveState.halfSpanInt = Math.min(
        0.62,
        Math.max(0.32, WAVE_BAR_HALF_SPAN * (cosT2 / cosT1))
      );
      waveState.incStart.copy(_incStart);
      waveState.incDir.copy(_incDir);
      waveState.incLen = activeIncLen;
      waveState.entry.copy(_entry);

      waveState.hasEntryTir = Boolean(res1.tir);
      waveState.entryReflDir.copy(res1.reflected);
      waveState.entryReflLen = REFLECT_LEN;

      if (!res1.tir && res1.refracted) {
        waveState.hasInternal = true;
        waveState.refrDir.copy(res1.refracted);
        waveState.intLen = _entry.distanceTo(_exitPt);
        waveState.exitPt.copy(_exitPt);
        waveState.exitNormal.copy(_exitNormal);
        waveState.hitRear = hitRear;

        if (res2 && !res2.tir && res2.refracted) {
          waveState.hasEmergent = true;
          waveState.emergDir.copy(res2.refracted);
          waveState.emergLen = EMERGENT_LEN;
          waveState.hasExitTir = false;
          waveState.exitReflLen = 0;
        } else if (res2 && res2.tir) {
          waveState.hasEmergent = false;
          waveState.hasExitTir = true;
          waveState.exitReflDir.copy(res2.reflected);
          const hitTirRefl = intersectBlockBounds(_exitPt, res2.reflected, halfD, halfW);
          waveState.exitReflLen = hitTirRefl.t;
        } else {
          waveState.hasEmergent = false;
          waveState.hasExitTir = false;
        }
      } else {
        waveState.hasInternal = false;
        waveState.hasEmergent = false;
        waveState.hasExitTir = false;
      }

      if (wavefrontMat) {
        if (isWhite) {
          wavefrontMat.color.setHex(0xf8fafc);
          wavefrontMat.opacity = 0.78;
        } else {
          _wfColor.setHex(beamHex).lerp(_whiteColor, 0.52);
          wavefrontMat.color.copy(_wfColor);
          wavefrontMat.opacity = 0.9;
        }
      }

      wavefrontMesh.visible = true;
      updateWavefrontBars(lastElapsed);
    } else {
      waveState.active = false;
      if (wavefrontMesh) {
        wavefrontMesh.visible = false;
        wavefrontMesh.count = 0;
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
    } else if (showWavefronts && !res1.tir) {
      const lamIn = Math.round(isWhite ? 589 : wavelength);
      const lamGlass = Math.round(lamIn * (n1 / n2));
      note = `Wavefronts slow inside the block (v = c/n), compressing crest spacing to λ₂ = λ₁·(n₁/n₂) ≈ ${lamGlass} nm before expanding back to ${lamIn} nm.`;
    } else if (multiActiveMode && hitRear && !res2?.tir) {
      note = 'Multiple internal reflections (B₁→B₂→T₂, B₃→B₄→T₃) produce weaker parallel emergent ghosts T₂, T₃ and reflected ghosts R₂, R₃.';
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

  tick(elapsed) {
    lastElapsed = elapsed;
    if (!root || !wavefrontMesh || !waveState.active) return;
    updateWavefrontBars(elapsed);
  },

  dispose(scene) {
    if (wavefrontMesh && typeof wavefrontMesh.dispose === 'function') {
      wavefrontMesh.dispose();
    }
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

    multiReflGroup = null;
    multiB2Ray = null;
    multiT2Ray = null;
    multiR2Ray = null;
    multiB3Ray = null;
    multiB4Ray = null;
    multiT3Ray = null;
    multiR3Ray = null;
    multiDotE1 = null;
    multiDotX2 = null;
    multiDotE2 = null;
    multiDotX3 = null;
    t1Label = null;
    t2Label = null;
    t3Label = null;
    r2Label = null;
    r3Label = null;

    wavefrontMesh = null;
    wavefrontMat = null;
    lastElapsed = 0;
    waveState.active = false;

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
