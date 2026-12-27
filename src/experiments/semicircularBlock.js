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

const BLOCK_RADIUS = 3.2;
const BLOCK_HEIGHT = 1.85;
const PROTRACTOR_RADIUS = 4.6;
const LASER_DIST = 4.65;
const OUTGOING_LEN = 4.75;
const ARC_SEGMENTS = 36;
const SPECTRAL_COUNT = 21;

// Module-scoped scene references for clean update & dispose
let root = null;
let uiBridge = null;
let laser = null;
let glassMesh = null;
let glassMat = null;
let glassEdgesMat = null;

// Mono laser rays
let incidentRay = null;
let reflectedRay = null;
let refractedRay = null;

// White-light dispersion ray pools
let spectralRefractRays = [];
let spectralReflectRays = [];
let spectralSamples = [];

// Guides & angle arcs
let normalLine = null;
let flatFaceLine = null;
let theta1Arc = null;
let theta2Arc = null;
let reflArc = null;
let critArc = null;

// Hit-point markers
let centerDot = null;
let centerGlow = null;
let curvedEntryDot = null;
let curvedEntryRing = null;
let curvedExitDot = null;

// Labels
let theta1Label = null;
let theta2Label = null;
let critLabel = null;
let normalLabel = null;
let mediumLabel = null;

// Surrounding medium cue pad
let mediumGroup = null;
let mediumPadMat = null;
let mediumBorderMat = null;

// Reusable scratch vectors (avoid per-frame allocations)
const _origin = new THREE.Vector3();
const _incStart = new THREE.Vector3();
const _incDir = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _curvePt = new THREE.Vector3();
const _exitPt = new THREE.Vector3();
const _reflEnd = new THREE.Vector3();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pC = new THREE.Vector3();

/**
 * Create a solid dynamic line mesh with `pointCount` vertices.
 */
function createSolidLine(pointCount, color = 0x38bdf8, opacity = 0.88) {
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
 * Update an angle arc in the XZ plane around `center`.
 * Angles measured from `axisX` (±1 along X) toward `perpZ` (±1 along Z).
 */
function updateArc(line, center, radius, angleStart, angleEnd, axisX, perpZ, color = null) {
  const attr = line.geometry.attributes.position;
  const count = attr.count;
  const y = center.y + 0.035;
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
 * Update or recreate a floating canvas text sprite only when text or color changes.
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
 * Create a glowing point marker (core + soft additive halo) on the optical plane.
 */
function createHitMarker(coreRadius = 0.08, glowRadius = 0.19) {
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(coreRadius, 14, 14),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    })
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

/**
 * Build a sleek anodized support post extending from the bench rail (y = 0) up to `topY`.
 */
function buildPedestalPost(topY) {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.48, metalness: 0.68 });
  const holderMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.36, metalness: 0.82 });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.92 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });

  const foot = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 1.9), baseMat);
  foot.position.y = 0.11;
  group.add(foot);

  for (const sign of [-1, 1]) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, 0.12), baseMat);
    lip.position.set(0, -0.02, sign * 1.0);
    group.add(lip);
  }

  const holderH = Math.min(0.88, Math.max(0.35, topY * 0.58));
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, holderH, 20), holderMat);
  holder.position.y = 0.22 + holderH / 2;
  group.add(holder);

  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 12), brassMat);
  knob.rotation.x = Math.PI / 2;
  knob.position.set(0, 0.22 + holderH * 0.62, 0.4);
  group.add(knob);

  const rodLen = Math.max(0.2, topY - 0.22);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, rodLen, 18), rodMat);
  rod.position.y = 0.22 + rodLen / 2;
  group.add(rod);

  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return group;
}

/**
 * Create a high-resolution circular optical protractor CanvasTexture
 * matching a real ray-box lab sheet: 0° along the X-axis normal, 90° along the flat face (Z-axis).
 */
function createProtractorTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const outerR = size * 0.488;
  const blockR = (BLOCK_RADIUS / PROTRACTOR_RADIUS) * outerR;
  const tickOuterR = outerR - 10;

  // Radial anodized aluminum dark dial background
  const bgGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, outerR);
  bgGrad.addColorStop(0, '#162033');
  bgGrad.addColorStop(0.68, '#101827');
  bgGrad.addColorStop(1, '#0b1220');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle tinted left semicircle footprint under the glass block (x <= 0)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, blockR, Math.PI * 0.5, Math.PI * 1.5, false);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  // Concentric reference rings
  for (const frac of [0.35, 0.52, 0.84]) {
    ctx.beginPath();
    ctx.arc(cx, cy, tickOuterR * frac, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Outer dial rim ring
  ctx.beginPath();
  ctx.arc(cx, cy, tickOuterR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Inner ring framing the degree numbers
  ctx.beginPath();
  ctx.arc(cx, cy, tickOuterR - 44, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Dashed normal axis (0° - 0°, horizontal in canvas = X axis in world)
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - tickOuterR + 6, cy);
  ctx.lineTo(cx + tickOuterR - 6, cy);
  ctx.stroke();
  ctx.restore();

  // Flat-face axis (90° - 90°, vertical in canvas = Z axis in world)
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.36)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - tickOuterR + 6);
  ctx.lineTo(cx, cy + tickOuterR - 6);
  ctx.stroke();

  // 0°–90° radial degree ticks in all 4 quadrants measured from X-axis normal
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let deg = 0; deg < 360; deg += 2) {
    const rad = (deg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    // Distance from horizontal (X-axis normal): 0° at normal, 90° at flat face
    let fromNormal = deg % 180;
    if (fromNormal > 90) fromNormal = 180 - fromNormal;

    const isMajor = fromNormal % 10 === 0;
    const isMed = !isMajor && fromNormal % 5 === 0;
    const isZero = fromNormal === 0;
    const isRight = fromNormal === 90;

    const innerTick = isMajor ? tickOuterR - 36 : isMed ? tickOuterR - 23 : tickOuterR - 13;
    ctx.strokeStyle = isZero
      ? '#38bdf8'
      : isRight
      ? '#fbbf24'
      : isMajor
      ? '#cbd5e1'
      : isMed
      ? 'rgba(148, 163, 184, 0.72)'
      : 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = isZero || isRight ? 4 : isMajor ? 2.6 : 1.5;

    ctx.beginPath();
    ctx.moveTo(cx + cosA * innerTick, cy + sinA * innerTick);
    ctx.lineTo(cx + cosA * tickOuterR, cy + sinA * tickOuterR);
    ctx.stroke();

    // Fine radial hairline every 30° across the glass/air area
    if (fromNormal > 0 && fromNormal < 90 && fromNormal % 30 === 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + cosA * 48, cy + sinA * 48);
      ctx.lineTo(cx + cosA * (tickOuterR - 72), cy + sinA * (tickOuterR - 72));
      ctx.stroke();
      ctx.restore();
    }

    // Crisp degree labels every 10°
    if (isMajor) {
      const labelR = tickOuterR - 64;
      const lx = cx + cosA * labelR;
      const ly = cy + sinA * labelR;
      ctx.font = `${isZero || isRight ? '700 24px' : '600 21px'} 'JetBrains Mono', monospace`;
      ctx.fillStyle = isZero ? '#7dd3fc' : isRight ? '#fcd34d' : '#cbd5e1';
      ctx.fillText(`${fromNormal}°`, lx, ly);
    }
  }

  // Subtle side markings on the stage plate
  ctx.font = "600 18px 'Inter', sans-serif";
  ctx.fillStyle = 'rgba(125, 211, 252, 0.55)';
  ctx.fillText('GLASS BLOCK (n_g)', cx - blockR * 0.53, cy - 30);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.fillText('MEDIUM (n₀)', cx + blockR * 0.56, cy - 30);

  // Center crosshair dot
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Build the procedural D-shaped semicircular glass block resting on the protractor stage plate.
 * Flat face lies along x = 0 (z ∈ [-R, +R]); curved semicircle extends into x <= 0.
 */
function buildSemicircularBlock(axisY, initialIor) {
  const group = new THREE.Group();
  group.name = 'semicircularBlockAssembly';

  const stageTopY = axisY - BLOCK_HEIGHT / 2;

  // Pedestal post anchored on optical bench rail (y = 0)
  const post = buildPedestalPost(stageTopY - 0.14);
  group.add(post);

  // Circular anodized protractor stage disc
  const discThickness = 0.14;
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x162032, roughness: 0.44, metalness: 0.78 });
  const protractorTex = createProtractorTexture();
  const topMat = new THREE.MeshStandardMaterial({
    map: protractorTex,
    roughness: 0.45,
    metalness: 0.35,
  });
  const stageDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(PROTRACTOR_RADIUS, PROTRACTOR_RADIUS + 0.08, discThickness, 72),
    [sideMat, topMat, sideMat]
  );
  stageDisc.position.set(0, stageTopY - discThickness / 2, 0);
  stageDisc.receiveShadow = true;
  stageDisc.castShadow = true;
  group.add(stageDisc);

  // Subtle top graphic plane ensures crisp UV orientation (0° along ±X, 90° along ±Z)
  const dialPlaneGeom = new THREE.CircleGeometry(PROTRACTOR_RADIUS - 0.03, 72);
  dialPlaneGeom.rotateX(-Math.PI / 2);
  const dialPlaneMat = new THREE.MeshBasicMaterial({
    map: protractorTex,
    transparent: true,
    opacity: 0.96,
  });
  const dialPlane = new THREE.Mesh(dialPlaneGeom, dialPlaneMat);
  dialPlane.position.set(0, stageTopY + 0.004, 0);
  dialPlane.renderOrder = 2;
  group.add(dialPlane);

  // Machined bezel ring around the protractor rim
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(PROTRACTOR_RADIUS + 0.01, 0.045, 10, 72),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.3, metalness: 0.88 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, stageTopY, 0);
  group.add(rim);

  // Build D-shape semicircular glass geometry via Shape arc + ExtrudeGeometry
  const shape = new THREE.Shape();
  shape.absarc(0, 0, BLOCK_RADIUS, Math.PI * 0.5, Math.PI * 1.5, false);
  shape.lineTo(0, BLOCK_RADIUS);

  const glassGeom = new THREE.ExtrudeGeometry(shape, {
    depth: BLOCK_HEIGHT,
    bevelEnabled: false,
    curveSegments: 72,
  });
  // Center extrusion around z = 0, then rotate onto XZ plane so flat face is x = 0, curve in x <= 0
  glassGeom.translate(0, 0, -BLOCK_HEIGHT / 2);
  glassGeom.rotateX(Math.PI / 2);
  glassGeom.computeVertexNormals();

  glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xa5e8ff,
    roughness: 0.04,
    metalness: 0.0,
    transmission: 0.88,
    ior: initialIor,
    thickness: 2.2,
    transparent: true,
    opacity: 0.42,
    attenuationColor: new THREE.Color(0x67e8f9),
    attenuationDistance: 8.5,
    envMapIntensity: 1.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });

  glassMesh = new THREE.Mesh(glassGeom, glassMat);
  glassMesh.position.set(0, axisY, 0);
  glassMesh.name = 'semicircularGlassCore';
  glassMesh.renderOrder = 4;
  group.add(glassMesh);

  // Crisp silhouette wireframe outline (threshold 20° keeps curved surface clean)
  glassEdgesMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.8,
  });
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(glassGeom, 20), glassEdgesMat);
  edges.position.set(0, axisY, 0);
  edges.renderOrder = 6;
  group.add(edges);

  return group;
}

/**
 * Create a thin additive spectral ray suitable for white-light dispersion fans.
 */
function createSpectralRay(colorHex, coreRadius = 0.019, haloRadius = 0.052) {
  const ray = createLaserRay(colorHex, coreRadius, haloRadius);
  const coreMat = ray.userData.core.material;
  coreMat.blending = THREE.AdditiveBlending;
  coreMat.depthWrite = false;
  return ray;
}

/**
 * Build surrounding medium tint pad (visible when nAir > 1.02).
 */
function buildMediumCue(axisY) {
  const group = new THREE.Group();
  group.name = 'surroundingMediumCue';
  group.visible = false;

  const padW = 16.5;
  const padZ = 11.2;
  const padY = axisY - BLOCK_HEIGHT / 2 - 0.16;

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
  group.add(new THREE.LineLoop(borderGeom, mediumBorderMat));

  return group;
}

/**
 * Update the Lab Graph drawer with both Snell's Law linear plot and θ₂ vs θ₁ curve.
 */
function updateLabGraph({ direction, theta1Deg, nBlock, nAir, res, beamCss }) {
  const isCurvedToFlat = direction === 'curvedToFlat';
  const n1 = isCurvedToFlat ? nBlock : nAir;
  const n2 = isCurvedToFlat ? nAir : nBlock;
  const slope = nBlock / nAir; // Always sin θ_air / sin θ_glass = n_g / n_0
  const critSinGlass = nBlock > nAir ? nAir / nBlock : null;
  const critDeg = n1 > n2 ? radToDeg(Math.asin(Math.min(1, n2 / n1))) : null;

  // Mode 0: Linear Snell's Law verification: X = sin θ_glass, Y = sin θ_air
  const linePts = [];
  const xEnd = Math.min(1, nAir / nBlock);
  for (let i = 0; i <= 50; i += 1) {
    const x = (i / 50) * xEnd;
    const y = slope * x;
    if (y <= 1.0001) linePts.push({ x, y: Math.min(1, y) });
  }

  let curSinGlass = 0;
  let curSinAir = 0;
  let curColor = beamCss;
  if (isCurvedToFlat) {
    curSinGlass = Math.sin(degToRad(theta1Deg));
    curSinAir = res.tir ? 1.0 : Math.sin(res.theta2 ?? 0);
    if (res.tir) curColor = '#fb7185';
  } else {
    curSinAir = Math.sin(degToRad(theta1Deg));
    curSinGlass = res.tir ? 1.0 : Math.sin(res.theta2 ?? 0);
    if (res.tir) curColor = '#fb7185';
  }

  const guidesMode0 = [];
  if (critSinGlass !== null && critSinGlass <= 1) {
    guidesMode0.push({
      x: critSinGlass,
      color: 'rgba(251, 191, 36, 0.78)',
      dash: [4, 3],
      label: `sin θc=${critSinGlass.toFixed(2)}`,
    });
  }

  // Reference table of key angles for classic lab verification
  const refAngles = [15, 30, 45, 60, 75];
  const tableRows = refAngles.map((aDeg) => {
    const aRad = degToRad(aDeg);
    const sinA = Math.sin(aRad);
    const sinB = (n1 / n2) * sinA;
    if (sinB > 1.0 - 1e-6) {
      return [
        `${aDeg}°`,
        { text: 'TIR', tone: 'alert' },
        sinA.toFixed(3),
        '—',
        '—',
      ];
    }
    const bDeg = radToDeg(Math.asin(sinB));
    const ratio = sinB > 1e-5 ? (sinA / sinB).toFixed(2) : '—';
    return [`${aDeg}°`, `${bDeg.toFixed(1)}°`, sinA.toFixed(3), sinB.toFixed(3), ratio];
  });

  // Mode 1: θ₂ vs θ₁ curve (0–85°)
  const curvePts = [];
  const diagPts = [
    { x: 0, y: 0 },
    { x: 85, y: 85 },
  ];
  for (let a = 0; a <= 85; a += 1) {
    const sin2 = (n1 / n2) * Math.sin(degToRad(a));
    if (sin2 <= 1.0 - 1e-6) {
      curvePts.push({ x: a, y: radToDeg(Math.asin(sin2)) });
    } else {
      curvePts.push({ x: a, y: NaN });
    }
  }
  // Ensure curve terminates crisply at (θ_c, 90°)
  if (critDeg !== null && critDeg <= 85) {
    const insertIdx = curvePts.findIndex((pt) => pt.x > critDeg);
    if (insertIdx > 0) {
      curvePts.splice(insertIdx, 0, { x: critDeg, y: 90 });
    }
  }

  const guidesMode1 = [];
  if (critDeg !== null && critDeg <= 85) {
    guidesMode1.push({
      x: critDeg,
      color: 'rgba(251, 191, 36, 0.8)',
      dash: [4, 3],
      label: `θc=${critDeg.toFixed(1)}°`,
    });
  }

  const curPointMode1 =
    !res.tir && res.theta2 !== null
      ? { x: theta1Deg, y: radToDeg(res.theta2), color: beamCss }
      : { x: theta1Deg, y: 90, color: '#fb7185' };

  uiBridge?.setGraph({
    modes: [
      {
        tabLabel: 'sin θ₁ vs sin θ₂',
        title: "Snell's Law Linear Verification",
        subtitle: 'X = sin θ_glass, Y = sin θ_air · Click + Point to record',
        xMin: 0,
        xMax: 1,
        yMin: 0,
        yMax: 1,
        xTicks: 5,
        yTicks: 5,
        xLabel: 'sin θ_glass',
        yLabel: 'sin θ_air',
        badgeText: `Slope = n_g / n₀ = ${slope.toFixed(2)}`,
        guides: guidesMode0,
        series: [
          {
            points: linePts,
            color: '#38bdf8',
            width: 2.2,
          },
        ],
        currentPoint: {
          x: Math.min(1, curSinGlass),
          y: Math.min(1, curSinAir),
          color: curColor,
        },
        table: {
          title: `Reference Table (${isCurvedToFlat ? 'Curved → Flat' : 'Flat → Curved'})`,
          headers: ['θ₁', 'θ₂', 'sin θ₁', 'sin θ₂', 'sin θ₁/sin θ₂'],
          rows: tableRows,
        },
      },
      {
        tabLabel: 'θ₂ vs θ₁',
        title: 'Refraction Angle vs Incident Angle',
        subtitle: isCurvedToFlat
          ? 'Curved → Flat (glass → medium)'
          : 'Flat → Curved (medium → glass)',
        xMin: 0,
        xMax: 85,
        yMin: 0,
        yMax: 90,
        xTicks: 5,
        yTicks: 6,
        formatX: (v) => `${Math.round(v)}°`,
        formatY: (v) => `${Math.round(v)}°`,
        xLabel: 'Incident angle θ₁ (°)',
        yLabel: 'Refracted angle θ₂ (°)',
        badgeText: critDeg !== null ? `Critical θc = ${critDeg.toFixed(1)}°` : 'No TIR (n₁ ≤ n₂)',
        guides: guidesMode1,
        series: [
          {
            points: diagPts,
            color: 'rgba(148, 163, 184, 0.38)',
            width: 1.2,
            dash: [4, 4],
          },
          {
            points: curvePts,
            color: '#34d399',
            width: 2.2,
            breakOnJump: 15,
          },
        ],
        currentPoint: curPointMode1,
      },
    ],
  });
}

const semicircularBlockExperiment = {
  id: 'semicircularBlock',
  title: 'Semicircular Glass Block',
  shortTitle: 'Semicircular Block',
  formulaPreview: 'sinθ₁ / sinθ₂ = n₂/n₁',
  description:
    'Isolate refraction at a single flat interface using normal incidence along a curved glass boundary. Study Snell’s Law, critical angle, TIR, and white-light dispersion.',
  iconSvg: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M9 2.5A6.5 6.5 0 0 0 9 15.5Z"/>
    <path d="M2 5.5L9 9L16 12.5"/>
    <path d="M9 9L16 9" stroke-dasharray="1.4 1.6" opacity="0.55"/>
  </svg>`,
  cameraPreset: {
    pos3D: [0.6, 11.4, 14.0],
    target3D: [0, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'top',
    orthoHeight: 12.6,
    target2D: [0, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.5],
  },
  defaultParams: {
    direction: 'curvedToFlat',
    theta1: 35,
    nBlock: 1.52,
    nAir: 1.0,
    sourceMode: 'mono',
    wavelength: 532,
  },
  controls: [
    {
      type: 'segmented',
      key: 'direction',
      label: 'Beam Direction',
      options: [
        { label: 'Curved → Flat (TIR)', value: 'curvedToFlat' },
        { label: 'Flat → Curved (Refract)', value: 'flatToCurved' },
      ],
    },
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
      key: 'theta1',
      label: 'Incident angle θ₁',
      min: 0,
      max: 85,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      type: 'range',
      key: 'nBlock',
      label: 'Block index n_g',
      min: 1.2,
      max: 2.42,
      step: 0.01,
      decimals: 2,
      hint: 'Crown ≈ 1.52 · Flint ≈ 1.65 · Diamond ≈ 2.42',
    },
    {
      type: 'range',
      key: 'nAir',
      label: 'Surrounding index n₀',
      min: 1.0,
      max: 1.6,
      step: 0.01,
      decimals: 2,
      hint: 'Air = 1.00 · Water ≈ 1.33 · Glycerol ≈ 1.47',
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
    root.name = 'semicircularBlockExperimentRoot';
    scene.add(root);

    // Load laser source hardware
    const initColor = wavelengthToRGB(this.defaultParams.wavelength).hex;
    laser = await loadAsset('laserSource', { color: initColor });
    root.add(laser);

    // Procedural D-shaped glass block + anodized circular protractor stage
    const blockAssembly = buildSemicircularBlock(axisY, this.defaultParams.nBlock);
    root.add(blockAssembly);

    // Surrounding medium visual cue pad (shown when nAir > 1.02)
    mediumGroup = buildMediumCue(axisY);
    root.add(mediumGroup);

    // Monochromatic laser rays
    incidentRay = createLaserRay(initColor, 0.036, 0.095);
    reflectedRay = createLaserRay(initColor, 0.03, 0.08);
    refractedRay = createLaserRay(initColor, 0.036, 0.095);
    root.add(incidentRay, reflectedRay, refractedRay);

    // White-light dispersion ray pools
    spectralSamples = whiteLightSamples(SPECTRAL_COUNT);
    spectralRefractRays = [];
    spectralReflectRays = [];
    for (const s of spectralSamples) {
      const rRay = createSpectralRay(s.rgb.hex, 0.019, 0.052);
      rRay.visible = false;
      spectralRefractRays.push(rRay);
      root.add(rRay);

      const reflRay = createSpectralRay(s.rgb.hex, 0.016, 0.044);
      reflRay.visible = false;
      spectralReflectRays.push(reflRay);
      root.add(reflRay);
    }

    // Dashed surface normal along X-axis and subtle flat-face reference along Z-axis
    const a = new THREE.Vector3(-4.2, axisY + 0.015, 0);
    const b = new THREE.Vector3(4.2, axisY + 0.015, 0);
    normalLine = createDashedLine(a, b, 0x94a3b8, 0.24, 0.16, 0.85);
    root.add(normalLine);

    const fa = new THREE.Vector3(0, axisY + 0.015, -BLOCK_RADIUS - 1.15);
    const fb = new THREE.Vector3(0, axisY + 0.015, BLOCK_RADIUS + 1.15);
    flatFaceLine = createDashedLine(fa, fb, 0xfbbf24, 0.2, 0.18, 0.42);
    root.add(flatFaceLine);

    // Hit-point markers
    const cMark = createHitMarker(0.082, 0.21);
    centerDot = cMark.core;
    centerGlow = cMark.glow;
    root.add(centerDot, centerGlow);

    curvedEntryDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.9, toneMapped: false })
    );
    curvedEntryDot.renderOrder = 16;
    root.add(curvedEntryDot);

    curvedEntryRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.018, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, toneMapped: false })
    );
    curvedEntryRing.rotation.x = Math.PI / 2;
    curvedEntryRing.renderOrder = 15;
    root.add(curvedEntryRing);

    curvedExitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.9, toneMapped: false })
    );
    curvedExitDot.renderOrder = 16;
    root.add(curvedExitDot);

    // Angle arcs
    theta1Arc = createSolidLine(ARC_SEGMENTS, 0x38bdf8, 0.92);
    theta2Arc = createSolidLine(ARC_SEGMENTS, 0x34d399, 0.92);
    reflArc = createSolidLine(ARC_SEGMENTS, 0xfb7185, 0.92);
    critArc = createSolidLine(ARC_SEGMENTS, 0xfbbf24, 0.72);
    root.add(theta1Arc, theta2Arc, reflArc, critArc);

    // Small static "Normal" label
    normalLabel = createTextSprite('Normal (0°)', {
      fontSize: 22,
      color: '#cbd5e1',
      bg: 'rgba(8, 13, 24, 0.72)',
      borderColor: 'rgba(148, 163, 184, 0.3)',
      paddingX: 10,
      paddingY: 4,
      scale: 0.0095,
    });
    normalLabel.position.set(3.55, axisY + 0.14, -0.45);
    root.add(normalLabel);
  },

  update(params) {
    if (!root || !laser) return;

    const direction = params.direction === 'flatToCurved' ? 'flatToCurved' : 'curvedToFlat';
    const isCurvedToFlat = direction === 'curvedToFlat';
    const sourceMode = params.sourceMode === 'white' ? 'white' : 'mono';
    const isWhite = sourceMode === 'white';
    const theta1Deg = Math.max(0, Math.min(85, Number(params.theta1 ?? 35)));
    const theta1Rad = degToRad(theta1Deg);
    const nBlock = Math.max(1.0, Number(params.nBlock ?? 1.52));
    const nAir = Math.max(1.0, Number(params.nAir ?? 1.0));
    const wavelength = Math.max(380, Math.min(700, Number(params.wavelength ?? 532)));

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
    const rgb = wavelengthToRGB(wavelength);
    const beamHex = isWhite ? 0xffffff : rgb.hex;
    const beamCss = isWhite ? '#f8fafc' : rgb.css;

    const n1 = isCurvedToFlat ? nBlock : nAir;
    const n2 = isCurvedToFlat ? nAir : nBlock;
    const indexMatched = Math.abs(n1 - n2) < 0.005;

    // ─── Glass Material Optical Density Shift ────────────────────────
    if (glassMat) {
      glassMat.ior = nBlock;
      const densityT = Math.max(0, Math.min(1, (nBlock - 1.0) / 1.42));
      glassMat.color.setRGB(0.75 - 0.18 * densityT, 0.92 - 0.14 * densityT, 1.0);
      glassMat.opacity = 0.16 + 0.42 * densityT;
      if (glassMat.attenuationColor) {
        glassMat.attenuationColor.setRGB(0.45 - 0.15 * densityT, 0.88 - 0.18 * densityT, 1.0);
      }
    }
    if (glassEdgesMat) {
      glassEdgesMat.color.set(nBlock >= nAir ? 0x7dd3fc : 0xfcd34d);
      glassEdgesMat.opacity = indexMatched ? 0.35 : 0.78;
    }

    // ─── Surrounding Medium Visual Cue ───────────────────────────────
    const showMedium = nAir > 1.02;
    mediumGroup.visible = showMedium;
    if (showMedium) {
      const medT = Math.max(0, Math.min(1, (nAir - 1.0) / 0.6));
      mediumPadMat.opacity = 0.06 + 0.15 * medT;
      mediumPadMat.color.setHSL(0.54 - 0.04 * medT, 0.82, 0.48);
      mediumBorderMat.opacity = 0.22 + 0.3 * medT;
      mediumLabel = updateSpriteLabel(
        root,
        mediumLabel,
        `Medium n₀ = ${nAir.toFixed(2)}`,
        {
          fontSize: 26,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.82)',
          borderColor: 'rgba(56, 189, 248, 0.42)',
          paddingX: 14,
          paddingY: 6,
          scale: 0.01,
        },
        new THREE.Vector3(6.2, axisY + 0.08, -4.5)
      );
      mediumLabel.visible = true;
    } else if (mediumLabel) {
      mediumLabel.visible = false;
    }

    // ─── Laser Source Aimed Radially at Flat Face Midpoint (0, y, 0) ─
    _origin.set(0, axisY, 0);
    // Incoming side is always upper half (-Z) so reflected & refracted rays sweep into lower half (+Z)
    const incSideX = isCurvedToFlat ? -1 : 1;
    const txSideX = -incSideX;

    _incStart.set(
      incSideX * Math.cos(theta1Rad) * LASER_DIST,
      axisY,
      -Math.sin(theta1Rad) * LASER_DIST
    );
    _incDir.subVectors(_origin, _incStart).normalize();
    _normal.set(incSideX, 0, 0); // outward normal pointing into incident medium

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

    // Update incident ray and hit marker at (0, axisY, 0)
    incidentRay.setEndpoints(_incStart, _origin, isWhite ? 1.0 : 1.0, beamHex);
    centerDot.position.copy(_origin);
    centerDot.material.color.set(beamHex);
    centerGlow.position.copy(_origin);
    centerGlow.material.color.set(isWhite ? 0xbae6fd : beamHex);

    // Normal incidence marker on curved glass wall (x <= 0)
    if (isCurvedToFlat) {
      _curvePt.set(
        -Math.cos(theta1Rad) * BLOCK_RADIUS,
        axisY,
        -Math.sin(theta1Rad) * BLOCK_RADIUS
      );
      curvedEntryDot.visible = true;
      curvedEntryRing.visible = true;
      curvedEntryDot.position.copy(_curvePt);
      curvedEntryDot.material.color.set(beamHex);
      curvedEntryRing.position.set(_curvePt.x, axisY + 0.015, _curvePt.z);
    } else {
      curvedEntryDot.visible = false;
      curvedEntryRing.visible = false;
    }

    // Position "Normal (0°)" label on opposite side from laser if helpful
    normalLabel.position.set(txSideX * 3.65, axisY + 0.14, -0.42);

    // ─── Solve Central Snell's Law (for mono beam & HUD reference) ───
    const res = snellRefract(_incDir, _normal, n1, n2);
    const critDeg = res.criticalAngle !== null ? radToDeg(res.criticalAngle) : null;
    const nearCrit = critDeg !== null && !res.tir && Math.abs(theta1Deg - critDeg) <= 1.5;

    // ─── Ray Tracing: Monochromatic vs White Light Dispersion ─────────
    let whiteTirCount = 0;
    let whiteRefractCount = 0;
    let whiteTheta2Min = Infinity;
    let whiteTheta2Max = -Infinity;

    if (!isWhite) {
      // Hide white-light pools
      for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
        spectralRefractRays[i].visible = false;
        spectralReflectRays[i].visible = false;
      }

      // Reflected ray (Fresnel partial or full TIR)
      _reflEnd.copy(_origin).addScaledVector(res.reflected, OUTGOING_LEN);
      if (res.tir) {
        reflectedRay.setEndpoints(_origin, _reflEnd, 1.0, beamHex);
      } else if (res.fresnelR > 0.008) {
        const reflOp = Math.max(0.18, Math.pow(res.fresnelR, 0.45));
        reflectedRay.setEndpoints(_origin, _reflEnd, reflOp, beamHex);
      } else {
        reflectedRay.visible = false;
      }

      // Refracted ray
      if (!res.tir && res.refracted) {
        _exitPt.copy(_origin).addScaledVector(res.refracted, OUTGOING_LEN);
        const transOp = Math.max(0.32, Math.pow(Math.max(0.05, res.fresnelT), 0.35));
        refractedRay.setEndpoints(_origin, _exitPt, transOp, beamHex);

        // Highlight zero-deviation exit through curved glass boundary in flatToCurved mode
        if (!isCurvedToFlat) {
          curvedExitDot.visible = true;
          curvedExitDot.position.copy(_origin).addScaledVector(res.refracted, BLOCK_RADIUS);
          curvedExitDot.material.color.set(beamHex);
        } else {
          curvedExitDot.visible = false;
        }
      } else {
        refractedRay.visible = false;
        curvedExitDot.visible = false;
      }
    } else {
      // White Light Mode: hide single mono refracted/reflected rays
      refractedRay.visible = false;
      reflectedRay.visible = false;
      curvedExitDot.visible = false;

      for (let i = 0; i < SPECTRAL_COUNT; i += 1) {
        const sample = spectralSamples[i];
        const nGlassLam = cauchyIndex(nBlock, sample.nm);
        const sN1 = isCurvedToFlat ? nGlassLam : nAir;
        const sN2 = isCurvedToFlat ? nAir : nGlassLam;
        const sRes = snellRefract(_incDir, _normal, sN1, sN2);
        const sHex = sample.rgb.hex;

        if (sRes.tir) {
          whiteTirCount += 1;
          spectralRefractRays[i].visible = false;
          _reflEnd.copy(_origin).addScaledVector(sRes.reflected, OUTGOING_LEN);
          spectralReflectRays[i].setEndpoints(_origin, _reflEnd, 0.72, sHex);
        } else {
          whiteRefractCount += 1;
          const t2Deg = radToDeg(sRes.theta2 ?? 0);
          if (t2Deg < whiteTheta2Min) whiteTheta2Min = t2Deg;
          if (t2Deg > whiteTheta2Max) whiteTheta2Max = t2Deg;

          _exitPt.copy(_origin).addScaledVector(sRes.refracted, OUTGOING_LEN);
          const transOp = Math.max(0.32, 0.78 * Math.pow(Math.max(0.1, sRes.fresnelT), 0.35));
          spectralRefractRays[i].setEndpoints(_origin, _exitPt, transOp, sHex);

          if (sRes.fresnelR > 0.015) {
            _reflEnd.copy(_origin).addScaledVector(sRes.reflected, OUTGOING_LEN * 0.92);
            const reflOp = Math.max(0.12, 0.45 * Math.pow(sRes.fresnelR, 0.5));
            spectralReflectRays[i].setEndpoints(_origin, _reflEnd, reflOp, sHex);
          } else {
            spectralReflectRays[i].visible = false;
          }
        }
      }
    }

    // ─── Angle Arcs & Floating Labels ────────────────────────────────
    const showTheta1 = theta1Deg >= 2;
    theta1Arc.visible = showTheta1;
    if (showTheta1) {
      updateArc(theta1Arc, _origin, 1.55, 0, theta1Rad, incSideX, -1, 0x38bdf8);
      const midA = theta1Rad * 0.5;
      _pA.set(incSideX * Math.cos(midA) * 2.15, axisY + 0.16, -Math.sin(midA) * 2.15);
      theta1Label = updateSpriteLabel(
        root,
        theta1Label,
        `θ₁ = ${theta1Deg.toFixed(0)}°`,
        {
          fontSize: 28,
          color: '#7dd3fc',
          bg: 'rgba(8, 13, 24, 0.86)',
          borderColor: 'rgba(56, 189, 248, 0.5)',
          paddingX: 11,
          paddingY: 5,
          scale: 0.0102,
        },
        _pA
      );
      theta1Label.visible = true;
    } else if (theta1Label) {
      theta1Label.visible = false;
    }

    // Critical angle guide arc on the incident side when n1 > n2
    const showCritArc = critDeg !== null && critDeg >= 3 && critDeg <= 88;
    critArc.visible = showCritArc;
    if (showCritArc) {
      const cRad = degToRad(critDeg);
      updateArc(critArc, _origin, 2.55, 0, cRad, incSideX, -1, 0xfbbf24);
      _pB.set(
        incSideX * Math.cos(cRad) * 2.86,
        axisY + 0.16,
        -Math.sin(cRad) * 2.86
      );
      critLabel = updateSpriteLabel(
        root,
        critLabel,
        `θc`,
        {
          fontSize: 26,
          color: '#fcd34d',
          bg: 'rgba(69, 26, 3, 0.85)',
          borderColor: 'rgba(251, 191, 36, 0.55)',
          paddingX: 9,
          paddingY: 4,
          scale: 0.0098,
        },
        _pB
      );
      critLabel.visible = true;
    } else if (critLabel) {
      critLabel.visible = false;
    }

    // θ₂ or TIR reflected angle arc on lower half (+Z)
    const allWhiteTir = isWhite && whiteRefractCount === 0;
    const isEffectiveTir = isWhite ? allWhiteTir : res.tir;

    if (isEffectiveTir) {
      theta2Arc.visible = false;
      reflArc.visible = showTheta1;
      if (showTheta1) {
        updateArc(reflArc, _origin, 1.55, 0, theta1Rad, incSideX, 1, 0xfb7185);
        const midA = theta1Rad * 0.5;
        _pC.set(incSideX * Math.cos(midA) * 2.15, axisY + 0.16, Math.sin(midA) * 2.15);
        theta2Label = updateSpriteLabel(
          root,
          theta2Label,
          'TIR',
          {
            fontSize: 30,
            color: '#fda4af',
            bg: 'rgba(69, 10, 26, 0.88)',
            borderColor: 'rgba(251, 113, 133, 0.65)',
            paddingX: 12,
            paddingY: 5,
            scale: 0.0104,
          },
          _pC
        );
        theta2Label.visible = true;
      } else if (theta2Label) {
        theta2Label.visible = false;
      }
    } else {
      reflArc.visible = false;
      const t2Rad = res.theta2 ?? (isWhite && whiteRefractCount > 0 ? degToRad((whiteTheta2Min + whiteTheta2Max) * 0.5) : 0);
      const t2Deg = radToDeg(t2Rad);
      const showTheta2 = t2Deg >= 2;
      theta2Arc.visible = showTheta2;
      if (showTheta2) {
        updateArc(theta2Arc, _origin, 1.55, 0, t2Rad, txSideX, 1, 0x34d399);
        const midA = t2Rad * 0.5;
        _pC.set(txSideX * Math.cos(midA) * 2.22, axisY + 0.16, Math.sin(midA) * 2.22);
        const t2LabelText =
          isWhite && whiteRefractCount > 0 && Math.abs(whiteTheta2Max - whiteTheta2Min) > 0.25
            ? `θ₂ = ${whiteTheta2Min.toFixed(0)}–${whiteTheta2Max.toFixed(0)}°`
            : `θ₂ = ${t2Deg.toFixed(1)}°`;
        theta2Label = updateSpriteLabel(
          root,
          theta2Label,
          t2LabelText,
          {
            fontSize: 27,
            color: '#6ee7b7',
            bg: 'rgba(8, 13, 24, 0.86)',
            borderColor: 'rgba(52, 211, 153, 0.52)',
            paddingX: 11,
            paddingY: 5,
            scale: 0.01,
          },
          _pC
        );
        theta2Label.visible = true;
      } else if (theta2Label) {
        theta2Label.visible = false;
      }
    }

    // ─── HUD Update ──────────────────────────────────────────────────
    let badge;
    if (isWhite && whiteTirCount > 0 && whiteRefractCount > 0) {
      badge = { text: 'Critical Angle', tone: 'warn' };
    } else if (isEffectiveTir) {
      badge = { text: 'TIR ACTIVE', tone: 'alert' };
    } else if (nearCrit) {
      badge = { text: 'Critical Angle', tone: 'warn' };
    } else {
      badge = { text: 'Refracting', tone: 'info' };
    }

    const critText = critDeg !== null ? `${critDeg.toFixed(1)}°` : '—';
    const theta2Text = isEffectiveTir
      ? 'TIR'
      : isWhite && whiteRefractCount > 0
      ? `${whiteTheta2Min.toFixed(1)}–${whiteTheta2Max.toFixed(1)}°`
      : res.theta2 !== null
      ? `${radToDeg(res.theta2).toFixed(1)}°`
      : '—';
    const rPct = isEffectiveTir ? 100 : res.fresnelR * 100;
    const ratioText = (n1 / n2).toFixed(2);
    const sourceText = isWhite ? 'White Light' : `${Math.round(wavelength)} nm`;

    let note = '';
    if (isWhite && whiteTirCount > 0 && whiteRefractCount > 0) {
      note = `Spectral separation at θc! Shorter wavelengths (${whiteTirCount}/${SPECTRAL_COUNT} samples) undergo TIR while longer red/orange rays still refract.`;
    } else if (isEffectiveTir) {
      note = `θ₁ (${theta1Deg}°) > θc (${critText}): 100% total internal reflection at the flat face; reflected ray exits the curved boundary normally.`;
    } else if (nearCrit) {
      note = `Right near the critical angle θc = ${critText}! The refracted ray skims the flat boundary and Fresnel reflectance rises sharply.`;
    } else if (isCurvedToFlat) {
      note = 'Incoming ray hits the curved surface at normal incidence (0° deviation), isolating refraction at the flat face.';
    } else {
      note = 'Refracted ray travels radially inside the block and exits the curved wall at normal incidence (0° deviation).';
    }

    uiBridge?.setHUD({
      formulaLatex: 'n_1 \\sin\\theta_1 = n_2 \\sin\\theta_2 \\implies \\sin\\theta_c = \\frac{n_0}{n_g}',
      formulaText: 'n₁ sinθ₁ = n₂ sinθ₂  ⇒  sinθc = n₀ / n_g',
      badge,
      metrics: [
        { label: 'θ₁', value: `${theta1Deg.toFixed(0)}°` },
        { label: 'θ₂', value: theta2Text, tone: isEffectiveTir ? 'alert' : 'accent' },
        { label: 'Critical θc', value: critText, tone: isEffectiveTir ? 'alert' : nearCrit ? 'warn' : critDeg !== null ? 'accent' : '' },
        { label: 'Reflectance R', value: `${rPct.toFixed(1)}%`, tone: isEffectiveTir ? 'alert' : '' },
        { label: 'n₁ / n₂', value: ratioText },
        { label: 'Source', value: sourceText },
      ],
      note,
    });

    // ─── Lab Graph Update ────────────────────────────────────────────
    updateLabGraph({ direction, theta1Deg, nBlock, nAir, res, beamCss });
  },

  dispose(scene) {
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
    }

    root = null;
    uiBridge = null;
    laser = null;
    glassMesh = null;
    glassMat = null;
    glassEdgesMat = null;

    incidentRay = null;
    reflectedRay = null;
    refractedRay = null;

    spectralRefractRays = [];
    spectralReflectRays = [];
    spectralSamples = [];

    normalLine = null;
    flatFaceLine = null;
    theta1Arc = null;
    theta2Arc = null;
    reflArc = null;
    critArc = null;

    centerDot = null;
    centerGlow = null;
    curvedEntryDot = null;
    curvedEntryRing = null;
    curvedExitDot = null;

    theta1Label = null;
    theta2Label = null;
    critLabel = null;
    normalLabel = null;
    mediumLabel = null;

    mediumGroup = null;
    mediumPadMat = null;
    mediumBorderMat = null;
  },
};

export default semicircularBlockExperiment;
