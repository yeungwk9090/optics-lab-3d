import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  malusLawExtended,
} from '../utils/opticsMath.js';

const POS_LASER_X = -8.4;
const POS_P1_X = -3.8;
const POS_MID_X = 0.0;
const POS_ANALYSER_X = 3.8;
const POS_SCREEN_X = 7.8;

const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
const MAX_WAVE_AMP = 0.78;
const WAVE_K = 2.6;
const WAVE_OMEGA = 4.2;

const COLOR_UNPOL = 0xe0f7ff;
const COLOR_UNPOL_ARROW = 0xbae6fd;
const COLOR_P1 = 0x38bdf8;
const COLOR_MID = 0xfbbf24;
const COLOR_OUT = 0x34d399;

// Runtime module state
let rootGroup = null;
let uiBridge = null;

let laserAsset = null;
let p1Asset = null;
let pMidAsset = null;
let analyserAsset = null;
let screenAsset = null;

let laserApertureX = POS_LASER_X + 1.27;
let screenFaceX = POS_SCREEN_X - 0.005;

let labelSource = null;
let labelMid = null;
let angleLabelP1 = null;
let angleLabelMid = null;
let angleLabelAnalyser = null;

// Beam segments
let beam0 = null;
let beam1 = null;
let beam2 = null;
let beamOut = null;

// E-field arrow pools & wave curve lines
let arrowsSeg0 = [];
let arrowsSeg1a = [];
let arrowsSeg1b = [];
let arrowsSegOut = [];

let unpolWaveY = null;
let unpolWaveZ = null;
let waveLine1a = null;
let waveLine1b = null;
let waveLineOut = null;

// Screen spot visuals & intensity gauge
let spotCoreMesh = null;
let spotHaloMesh = null;
let spotRingMesh = null;
let gaugeSprite = null;
let gaugeCanvas = null;
let gaugeCtx = null;
let gaugeTexture = null;

// Shared geometries inside this experiment (disposed via disposeObject3D)
let sharedShaftGeom = null;
let sharedTipGeom = null;

// Current simulation state used by tick()
let lastElapsed = 0;
let currentState = {
  sourceType: 'unpolarised',
  sourceAngle: 0,
  theta1: 0,
  midAngle: 45,
  analyserAngle: 90,
  hasMiddle: false,
  I0: 1.0,
  I1: 0.5,
  Imid: null,
  Iout: 0.0,
  ratio: 0.0,
  badgeTone: 'alert',
};

/**
 * Create a smooth radial gradient CanvasTexture for the beam spot on the screen.
 */
function createSpotTexture(innerColor, midColor, outerColor) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(0.7, outerColor);
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Create a single lightweight E-field vector arrow anchored at its base.
 * Default direction is +Y; rotate around +X by -theta to align with polarizerFilter's rotor.
 */
function createFieldArrow(x, colorHex, phi = 0, phaseOffset = 0) {
  const group = new THREE.Group();
  group.position.set(x, AXIS_Y, 0);

  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.9,
    toneMapped: false,
  });

  const shaft = new THREE.Mesh(sharedShaftGeom, mat);
  const tip = new THREE.Mesh(sharedTipGeom, mat);
  group.add(shaft, tip);

  group.userData = {
    x,
    phi,
    phaseOffset,
    shaft,
    tip,
    mat,
  };
  return group;
}

/**
 * Build a pool of evenly spaced E-field arrows across [xStart, xEnd].
 */
function buildArrowSegment(parent, xStart, xEnd, count, colorHex, unpolarized = false) {
  const list = [];
  const margin = 0.24;
  const span = Math.max(0.2, xEnd - xStart - margin * 2);
  // Golden-angle stepping yields isotropic distribution around the X axis for unpolarized light
  const goldenAngle = 2.399963229728653;

  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = xStart + margin + t * span;
    const phi = unpolarized ? (i * goldenAngle + 0.35) % (Math.PI * 2) : 0;
    const phaseOffset = unpolarized ? (i * 0.97) % (Math.PI * 2) : 0;
    const arrow = createFieldArrow(x, colorHex, phi, phaseOffset);
    parent.add(arrow);
    list.push(arrow);
  }
  return list;
}

/**
 * Create a dynamic polyline connecting wave tips across a beam segment.
 */
function createWaveCurve(sampleCount, colorHex, opacity = 0.55) {
  const positions = new Float32Array(sampleCount * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.frustumCulled = false;
  line.userData = { sampleCount };
  return line;
}

/**
 * Update a single arrow's length, sign, and orientation without allocating objects.
 */
function updateArrowVisual(arrow, angleRad, signedValue, opacity = 0.9, hexColor = null) {
  const mag = Math.abs(signedValue);
  if (mag < 0.045) {
    arrow.visible = false;
    return;
  }
  arrow.visible = true;

  // Match polarizerFilter rotor.rotation.x = -degToRad(angle):
  // rotating (0, 1, 0) around +X by -angleRad gives (0, cos(angleRad), -sin(angleRad)).
  arrow.rotation.set(signedValue >= 0 ? -angleRad : -angleRad + Math.PI, 0, 0);

  const tipHeight = Math.min(0.14, mag * 0.34);
  const shaftLen = Math.max(0.005, mag - tipHeight);
  const { shaft, tip, mat } = arrow.userData;

  shaft.scale.set(1, shaftLen, 1);
  tip.scale.set(1, tipHeight / 0.13, 1);
  tip.position.y = shaftLen;
  mat.opacity = opacity;
  if (hexColor !== null) {
    mat.color.setHex(hexColor);
  }
}

/**
 * Update a sinusoidal envelope wave line along [xStart, xEnd] at polarization angleRad.
 */
function updateWaveCurve(line, xStart, xEnd, amp, angleRad, elapsed, phaseShift = 0, hexColor = null, opacity = null) {
  if (amp < 0.025) {
    line.visible = false;
    return;
  }
  line.visible = true;
  const count = line.userData.sampleCount;
  const posAttr = line.geometry.attributes.position;
  const dirY = Math.cos(angleRad);
  const dirZ = -Math.sin(angleRad);
  const span = xEnd - xStart;

  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const x = xStart + t * span;
    const wave = amp * Math.sin(WAVE_K * x - WAVE_OMEGA * elapsed + phaseShift);
    posAttr.setXYZ(i, x, AXIS_Y + wave * dirY, wave * dirZ);
  }
  posAttr.needsUpdate = true;

  if (hexColor !== null) line.material.color.setHex(hexColor);
  if (opacity !== null) line.material.opacity = opacity;
}

/**
 * Update a 3D circularly polarised helical wave curve along [xStart, xEnd].
 * Matches updateArrowVisual(arrow, phase, amp): (0, amp*cos(phase), -amp*sin(phase)).
 */
function updateHelixWaveCurve(line, xStart, xEnd, amp, elapsed, hexColor = null, opacity = null) {
  if (amp < 0.025) {
    line.visible = false;
    return;
  }
  line.visible = true;
  const count = line.userData.sampleCount;
  const posAttr = line.geometry.attributes.position;
  const span = xEnd - xStart;

  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const x = xStart + t * span;
    const phase = WAVE_K * x - WAVE_OMEGA * elapsed;
    posAttr.setXYZ(i, x, AXIS_Y + amp * Math.cos(phase), -amp * Math.sin(phase));
  }
  posAttr.needsUpdate = true;

  if (hexColor !== null) line.material.color.setHex(hexColor);
  if (opacity !== null) line.material.opacity = opacity;
}

/**
 * Create a dynamic pill label sprite that can update its text without reallocating textures.
 */
function createDynamicPillSprite(options = {}) {
  const {
    fontSize = 36,
    color = '#e0f7ff',
    bg = 'rgba(8, 13, 24, 0.78)',
    borderColor = 'rgba(186, 230, 253, 0.45)',
    paddingX = 16,
    paddingY = 9,
    scale = 0.0095,
    fontWeight = '600',
  } = options;

  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 68;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(canvas.width * scale, canvas.height * scale, 1);
  sprite.renderOrder = 25;

  sprite.userData.setText = (text) => {
    const font = `${fontWeight} ${fontSize}px 'JetBrains Mono', monospace`;
    ctx.font = font;
    const metrics = ctx.measureText(text);
    const w = Math.max(80, Math.ceil(metrics.width + paddingX * 2));
    const h = Math.ceil(fontSize + paddingY * 2);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      sprite.scale.set(w * scale, h * scale, 1);
    }

    ctx.clearRect(0, 0, w, h);
    const r = Math.min(12, h / 2);
    if (bg) {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(1, 1, w - 2, h - 2, r);
      ctx.fill();
    }
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(1, 1, w - 2, h - 2, r);
      ctx.stroke();
    }

    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 1);
    tex.needsUpdate = true;
  };

  return sprite;
}

/**
 * Create a tiny dynamic angle readout sprite below a polarizer mount.
 */
function createAngleReadoutSprite(accentHexStr = '#38bdf8') {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.22, 0.43, 1);
  sprite.renderOrder = 26;

  sprite.userData.setText = (text) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.84)';
    ctx.beginPath();
    ctx.roundRect(6, 4, canvas.width - 12, canvas.height - 8, 12);
    ctx.fill();
    ctx.strokeStyle = accentHexStr;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = "700 28px 'JetBrains Mono', monospace";
    ctx.fillStyle = accentHexStr;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
    tex.needsUpdate = true;
  };

  return sprite;
}

/**
 * Redraw the floating intensity gauge sprite above the viewing screen.
 */
function drawIntensityGauge(ratio, tone, refFraction = 0.5) {
  if (!gaugeCtx || !gaugeCanvas || !gaugeTexture) return;
  const w = gaugeCanvas.width;
  const h = gaugeCanvas.height;
  const ctx = gaugeCtx;
  const pct = Math.max(0, Math.min(100, ratio * 100));

  ctx.clearRect(0, 0, w, h);

  // Dark rounded pill card
  const borderColor =
    tone === 'alert'
      ? 'rgba(248, 113, 113, 0.65)'
      : tone === 'warn'
        ? 'rgba(251, 191, 36, 0.72)'
        : 'rgba(52, 211, 153, 0.7)';
  const accentColor =
    tone === 'alert' ? '#f87171' : tone === 'warn' ? '#fbbf24' : '#34d399';

  ctx.fillStyle = 'rgba(8, 13, 24, 0.88)';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 18);
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Header readout
  ctx.font = "700 28px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Iout / I₀ = ${pct.toFixed(1)}%`, w / 2, 38);

  // Bar track
  const barX = 28;
  const barY = 66;
  const barW = w - barX * 2;
  const barH = 22;
  ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 10);
  ctx.fill();

  // Bar fill (0 to 100%, with 50% tick reference since unpolarized -> P1 halves intensity)
  const fillW = Math.max(0, (pct / 100) * barW);
  if (fillW > 2) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, accentColor);
    grad.addColorStop(1, '#a7f3d0');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(barX, barY, Math.max(8, fillW), barH, 10);
    ctx.fill();
  }

  // Subtle I₁ ceiling tick mark (50% for unpolarised/circular, cos²(θ₁−θ₀) for linear)
  const clampedRef = Math.max(0, Math.min(1, refFraction));
  const halfX = barX + barW * clampedRef;
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(halfX, barY - 4);
  ctx.lineTo(halfX, barY + barH + 4);
  ctx.stroke();

  gaugeTexture.needsUpdate = true;
}

/**
 * Normalize an angle difference into [0°, 180°).
 */
function mod180(deg) {
  return ((deg % 180) + 180) % 180;
}

/**
 * Shortest angular separation between two polarizer axes in [0°, 90°].
 */
function acuteAxisDiff(aDeg, bDeg) {
  const m = mod180(aDeg - bDeg);
  return m <= 90 ? m : 180 - m;
}

export default {
  id: 'polarisers',
  title: "Polarisers & Malus's Law",
  shortTitle: 'Polarisers',
  formulaPreview: 'I = I₀ cos²θ',
  description:
    "Explore plane polarisation and Malus's Law with animated 3D E-field oscillations. Cross P₁ and the Analyser for extinction, then insert the middle polariser to observe the 3-polariser paradox.",
  iconSvg:
    '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="6.5"/><line x1="9" y1="2.5" x2="9" y2="15.5"/><line x1="4.4" y1="13.6" x2="13.6" y2="4.4" stroke-dasharray="2 2"/></svg>',
  cameraPreset: {
    pos3D: [-0.2, 6.2, 23.8],
    target3D: [-0.1, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'side',
    orthoHeight: 11.4,
    target2D: [-0.1, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
  },
  defaultParams: {
    sourceType: 'unpolarised',
    sourceAngle: 0,
    theta1: 0,
    analyserAngle: 90,
    hasMiddle: true,
    midAngle: 45,
  },
  controls: [
    {
      type: 'segmented',
      key: 'sourceType',
      label: 'Light Source',
      options: [
        { label: 'Unpolarised', value: 'unpolarised' },
        { label: 'Linear', value: 'linear' },
        { label: 'Circular', value: 'circular' },
      ],
    },
    {
      type: 'range',
      key: 'sourceAngle',
      label: 'Source Angle θ₀',
      min: 0,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
      enabledWhen: (p) => p.sourceType === 'linear',
    },
    {
      type: 'segmented',
      key: 'hasMiddle',
      label: 'Number of Polarisers',
      options: [
        { label: '2 Polarisers', value: false },
        { label: '3 Polarisers (Add Middle)', value: true },
      ],
      hint: 'Switch to 3 Polarisers to demonstrate the 3-polariser paradox (0° → 45° → 90° = 12.5%)',
    },
    {
      type: 'range',
      key: 'theta1',
      label: 'Polariser 1 (θ₁)',
      min: 0,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      type: 'range',
      key: 'midAngle',
      label: 'Middle Polariser 2 (θ_mid)',
      min: 0,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
      enabledWhen: (p) => Boolean(p.hasMiddle),
    },
    {
      type: 'range',
      key: 'analyserAngle',
      label: 'Analyser / Polariser 3 (θ₂)',
      min: 0,
      max: 180,
      step: 1,
      unit: '°',
      decimals: 0,
    },
  ],

  async init(scene, ui) {
    uiBridge = ui;
    rootGroup = new THREE.Group();
    rootGroup.name = 'polarisersExperiment';
    scene.add(rootGroup);

    // Load optical bench hardware in parallel
    const [laser, p1, pMid, analyser, screen] = await Promise.all([
      loadAsset('laserSource', { color: COLOR_UNPOL }),
      loadAsset('polarizerFilter'),
      loadAsset('polarizerFilter'),
      loadAsset('polarizerFilter'),
      loadAsset('viewingScreen', { width: 4.4, height: 3.4 }),
    ]);

    laserAsset = laser;
    p1Asset = p1;
    pMidAsset = pMid;
    analyserAsset = analyser;
    screenAsset = screen;

    laserAsset.position.set(POS_LASER_X, 0, 0);
    p1Asset.position.set(POS_P1_X, 0, 0);
    pMidAsset.position.set(POS_MID_X, 0, 0);
    analyserAsset.position.set(POS_ANALYSER_X, 0, 0);
    screenAsset.position.set(POS_SCREEN_X, 0, 0);

    p1Asset.userData.setAccentColor?.(COLOR_P1);
    pMidAsset.userData.setAccentColor?.(COLOR_MID);
    analyserAsset.userData.setAccentColor?.(COLOR_OUT);

    laserApertureX = POS_LASER_X + (laserAsset.userData.apertureOffset?.x ?? 1.27);
    screenFaceX =
      POS_SCREEN_X +
      (screenAsset.userData.screenFace ? screenAsset.userData.screenFace.position.x : -0.005);

    rootGroup.add(laserAsset, p1Asset, pMidAsset, analyserAsset, screenAsset);

    // Floating labels above each mount
    labelSource = createDynamicPillSprite({
      color: '#e0f7ff',
      borderColor: 'rgba(186, 230, 253, 0.45)',
      scale: 0.0095,
    });
    labelSource.userData.setText('Unpolarised (I₀)');
    labelSource.position.set(POS_LASER_X, AXIS_Y + 1.15, 0);

    const labelP1 = createTextSprite('P₁', {
      color: '#7dd3fc',
      borderColor: 'rgba(56, 189, 248, 0.55)',
      scale: 0.01,
    });
    labelP1.position.set(POS_P1_X, AXIS_Y + 2.08, 0);

    labelMid = createTextSprite('P_mid', {
      color: '#fcd34d',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      scale: 0.01,
    });
    labelMid.position.set(POS_MID_X, AXIS_Y + 2.08, 0);

    const labelAnalyser = createTextSprite('Analyser', {
      color: '#6ee7b7',
      borderColor: 'rgba(52, 211, 153, 0.55)',
      scale: 0.01,
    });
    labelAnalyser.position.set(POS_ANALYSER_X, AXIS_Y + 2.08, 0);

    const labelScreen = createTextSprite('Screen', {
      color: '#e2e8f0',
      borderColor: 'rgba(148, 163, 184, 0.45)',
      scale: 0.01,
    });
    labelScreen.position.set(POS_SCREEN_X, AXIS_Y + 3.16, 0);

    // Dynamic angle pills below polarizer mounts
    angleLabelP1 = createAngleReadoutSprite('#38bdf8');
    angleLabelP1.position.set(POS_P1_X, AXIS_Y - 1.98, 0);

    angleLabelMid = createAngleReadoutSprite('#fbbf24');
    angleLabelMid.position.set(POS_MID_X, AXIS_Y - 1.98, 0);

    angleLabelAnalyser = createAngleReadoutSprite('#34d399');
    angleLabelAnalyser.position.set(POS_ANALYSER_X, AXIS_Y - 1.98, 0);

    rootGroup.add(
      labelSource,
      labelP1,
      labelMid,
      labelAnalyser,
      labelScreen,
      angleLabelP1,
      angleLabelMid,
      angleLabelAnalyser
    );

    // Beam core + halo segments
    beam0 = createLaserRay(COLOR_UNPOL, 0.036, 0.11);
    beam1 = createLaserRay(COLOR_P1, 0.034, 0.10);
    beam2 = createLaserRay(COLOR_MID, 0.034, 0.10);
    beamOut = createLaserRay(COLOR_OUT, 0.036, 0.115);
    rootGroup.add(beam0, beam1, beam2, beamOut);

    // Shared geometries for lightweight E-field arrows
    sharedShaftGeom = new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, false);
    sharedShaftGeom.translate(0, 0.5, 0);
    sharedTipGeom = new THREE.ConeGeometry(0.046, 0.13, 8);
    sharedTipGeom.translate(0, 0.065, 0);

    // Arrow pools across each optical section
    arrowsSeg0 = buildArrowSegment(rootGroup, laserApertureX, POS_P1_X, 11, COLOR_UNPOL_ARROW, true);
    arrowsSeg1a = buildArrowSegment(rootGroup, POS_P1_X, POS_MID_X, 13, COLOR_P1, false);
    arrowsSeg1b = buildArrowSegment(rootGroup, POS_MID_X, POS_ANALYSER_X, 13, COLOR_MID, false);
    arrowsSegOut = buildArrowSegment(rootGroup, POS_ANALYSER_X, screenFaceX - 0.12, 13, COLOR_OUT, false);

    // Sinusoidal travelling wave envelope lines
    unpolWaveY = createWaveCurve(60, COLOR_UNPOL_ARROW, 0.28);
    unpolWaveZ = createWaveCurve(60, COLOR_UNPOL, 0.24);
    waveLine1a = createWaveCurve(72, COLOR_P1, 0.55);
    waveLine1b = createWaveCurve(72, COLOR_MID, 0.55);
    waveLineOut = createWaveCurve(72, COLOR_OUT, 0.62);
    rootGroup.add(unpolWaveY, unpolWaveZ, waveLine1a, waveLine1b, waveLineOut);

    // Viewing screen beam spot + halo + alignment target ring
    const spotX = screenFaceX - 0.025;
    spotRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.63, 48),
      new THREE.MeshBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    spotRingMesh.rotation.y = -Math.PI / 2;
    spotRingMesh.position.set(spotX, AXIS_Y, 0);
    spotRingMesh.renderOrder = 10;

    const coreSpotTex = createSpotTexture(
      'rgba(236, 253, 245, 1.0)',
      'rgba(52, 211, 153, 0.92)',
      'rgba(16, 185, 129, 0.0)'
    );
    spotCoreMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.54, 48),
      new THREE.MeshBasicMaterial({
        map: coreSpotTex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    spotCoreMesh.rotation.y = -Math.PI / 2;
    spotCoreMesh.position.set(spotX - 0.008, AXIS_Y, 0);
    spotCoreMesh.renderOrder = 11;

    const haloSpotTex = createSpotTexture(
      'rgba(110, 231, 183, 0.85)',
      'rgba(52, 211, 153, 0.35)',
      'rgba(16, 185, 129, 0.0)'
    );
    spotHaloMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.18, 48),
      new THREE.MeshBasicMaterial({
        map: haloSpotTex,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    spotHaloMesh.rotation.y = -Math.PI / 2;
    spotHaloMesh.position.set(spotX - 0.015, AXIS_Y, 0);
    spotHaloMesh.renderOrder = 12;

    rootGroup.add(spotRingMesh, spotCoreMesh, spotHaloMesh);

    // Floating intensity gauge sprite above the screen
    gaugeCanvas = document.createElement('canvas');
    gaugeCanvas.width = 360;
    gaugeCanvas.height = 108;
    gaugeCtx = gaugeCanvas.getContext('2d');
    gaugeTexture = new THREE.CanvasTexture(gaugeCanvas);
    gaugeTexture.colorSpace = THREE.SRGBColorSpace;
    gaugeTexture.minFilter = THREE.LinearFilter;
    gaugeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: gaugeTexture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      })
    );
    gaugeSprite.scale.set(3.15, 0.945, 1);
    gaugeSprite.position.set(POS_SCREEN_X, AXIS_Y + 2.38, 0);
    gaugeSprite.renderOrder = 25;
    rootGroup.add(gaugeSprite);

    // Prime initial wave positions immediately
    this.tick(0, 0);
  },

  update(params) {
    if (!rootGroup) return;

    const sourceType =
      params.sourceType === 'linear' || params.sourceType === 'circular'
        ? params.sourceType
        : 'unpolarised';
    const sourceAngle = Number(params.sourceAngle ?? 0);
    const theta1 = Number(params.theta1 ?? 0);
    const analyserAngle = Number(params.analyserAngle ?? 90);
    const hasMiddle = Boolean(params.hasMiddle);
    const midAngle = Number(params.midAngle ?? 45);

    const { I0, I1, Imid, Iout, ratio } = malusLawExtended(
      theta1,
      analyserAngle,
      hasMiddle,
      midAngle,
      sourceType,
      sourceAngle
    );

    // Badge logic matching physical states
    const outerCrossed = Math.abs(mod180(analyserAngle - theta1) - 90) < 2;
    let badge = { text: 'Transmitting', tone: 'good' };
    if (I1 < 0.005) {
      badge = { text: 'Blocked at P₁', tone: 'alert' };
    } else if (Iout < 0.005) {
      badge = { text: 'Extinction (Blocked)', tone: 'alert' };
    } else if (hasMiddle && outerCrossed && Iout > 0.02) {
      badge = { text: '3-Filter Paradox', tone: 'warn' };
    }

    currentState = {
      sourceType,
      sourceAngle,
      theta1,
      midAngle,
      analyserAngle,
      hasMiddle,
      I0,
      I1,
      Imid,
      Iout,
      ratio,
      badgeTone: badge.tone,
    };

    // Update dynamic source label
    if (labelSource) {
      const sourceText =
        sourceType === 'linear'
          ? `Linear θ₀=${sourceAngle}°`
          : sourceType === 'circular'
            ? 'Circular (I₀)'
            : 'Unpolarised (I₀)';
      labelSource.userData.setText(sourceText);
    }

    // Rotate physical polarizer mounts
    p1Asset.userData.setAxisAngle?.(theta1);
    pMidAsset.userData.setAxisAngle?.(midAngle);
    analyserAsset.userData.setAxisAngle?.(analyserAngle);

    // Show / hide optional middle polariser
    pMidAsset.visible = hasMiddle;
    labelMid.visible = hasMiddle;
    angleLabelMid.visible = hasMiddle;

    // Update angle readout pills
    angleLabelP1.userData.setText(`${theta1}°`);
    angleLabelMid.userData.setText(`${midAngle}°`);
    angleLabelAnalyser.userData.setText(`${analyserAngle}°`);

    // Beam endpoints & intensity-scaled opacity
    const pLaser = new THREE.Vector3(laserApertureX, AXIS_Y, 0);
    const p1Pos = new THREE.Vector3(POS_P1_X, AXIS_Y, 0);
    const pMidPos = new THREE.Vector3(POS_MID_X, AXIS_Y, 0);
    const pAnalyser = new THREE.Vector3(POS_ANALYSER_X, AXIS_Y, 0);
    const pScreen = new THREE.Vector3(screenFaceX, AXIS_Y, 0);

    beam0.setEndpoints(pLaser, p1Pos, 1.0, COLOR_UNPOL);

    const p1Opacity = I1 < 0.002 ? 0 : Math.max(0.14, Math.min(0.95, Math.pow(I1 / I0, 0.45) * 0.98));
    if (hasMiddle) {
      const midOpacity = Imid < 0.002 ? 0 : Math.max(0.14, Math.pow(Imid / I0, 0.55));
      beam1.setEndpoints(p1Pos, pMidPos, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pAnalyser, midOpacity, COLOR_MID);
    } else {
      beam1.setEndpoints(p1Pos, pAnalyser, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pMidPos, 0, COLOR_MID);
    }

    const outOpacity = ratio < 0.002 ? 0 : Math.max(0.14, Math.pow(ratio, 0.55));
    beamOut.setEndpoints(pAnalyser, pScreen, outOpacity, COLOR_OUT);

    // Update screen beam spot & target ring
    const perceptualGlow = ratio < 0.002 ? 0 : Math.min(1, Math.pow(ratio * 1.45, 0.6));
    spotCoreMesh.material.opacity = perceptualGlow;
    spotHaloMesh.material.opacity = perceptualGlow * 0.82;
    const spotScale = 0.75 + 0.35 * Math.sqrt(Math.max(0, ratio));
    spotCoreMesh.scale.setScalar(spotScale);
    spotHaloMesh.scale.setScalar(0.8 + 0.45 * Math.sqrt(Math.max(0, ratio)));

    spotRingMesh.material.color.setHex(
      badge.tone === 'alert' ? 0xf87171 : badge.tone === 'warn' ? 0xfbbf24 : 0x34d399
    );
    spotRingMesh.material.opacity = ratio < 0.005 ? 0.58 : 0.28;

    drawIntensityGauge(ratio, badge.tone, I1 / I0);

    // Update HUD readouts
    if (uiBridge) {
      let formulaLatex;
      let formulaText;
      if (sourceType === 'linear') {
        formulaLatex = hasMiddle
          ? 'I_1 = I_0 \\cos^2(\\theta_1 - \\theta_0),\\; I_{\\text{out}} = I_1 \\cos^2(\\theta_{\\text{mid}}-\\theta_1)\\cos^2(\\theta_2-\\theta_{\\text{mid}})'
          : 'I_1 = I_0 \\cos^2(\\theta_1 - \\theta_0),\\; I_{\\text{out}} = I_1 \\cos^2(\\theta_2 - \\theta_1)';
        formulaText = hasMiddle
          ? 'I₁ = I₀ cos²(θ₁ − θ₀),  I_out = I₁ cos²(θ_mid − θ₁) cos²(θ₂ − θ_mid)'
          : 'I₁ = I₀ cos²(θ₁ − θ₀),  I_out = I₁ cos²(θ₂ − θ₁)';
      } else {
        formulaLatex = hasMiddle
          ? 'I_{\\text{out}} = \\tfrac{1}{2} I_0 \\cos^2(\\theta_{\\text{mid}}-\\theta_1)\\cos^2(\\theta_2-\\theta_{\\text{mid}})'
          : 'I_{\\text{out}} = \\tfrac{1}{2} I_0 \\cos^2(\\theta_2 - \\theta_1)';
        formulaText = hasMiddle
          ? 'I_out = ½ I₀ cos²(θ_mid − θ₁) cos²(θ₂ − θ_mid)'
          : 'I_out = ½ I₀ cos²(θ₂ − θ₁)';
      }

      const metrics = [
        { label: 'I₀ (Source)', value: '100.0%' },
        {
          label: 'I₁ (after P₁)',
          value: `${(I1 * 100).toFixed(1)}%`,
          ...(I1 < 0.005 ? { tone: 'rose' } : {}),
        },
      ];

      if (hasMiddle) {
        metrics.push({
          label: 'I_mid',
          value: `${(Imid * 100).toFixed(1)}%`,
          tone: Imid < 0.005 ? 'rose' : 'amber',
        });
      }

      metrics.push({
        label: 'I_out (Screen)',
        value: `${(ratio * 100).toFixed(1)}%`,
        tone: badge.tone === 'alert' ? 'rose' : badge.tone === 'warn' ? 'amber' : 'emerald',
      });

      if (sourceType === 'linear') {
        const dSrc = acuteAxisDiff(theta1, sourceAngle);
        metrics.push({ label: '|θ₁ − θ₀|', value: `${dSrc.toFixed(0)}°` });
      }

      const dTheta = acuteAxisDiff(analyserAngle, theta1);
      metrics.push({
        label: hasMiddle ? 'θ₂ − θ₁ (outer)' : 'Δθ (|θ₂ − θ₁|)',
        value: `${dTheta.toFixed(0)}°`,
      });

      let note;
      if (I1 < 0.005) {
        note = `Linearly polarised light (θ₀ = ${sourceAngle}°) is perpendicular to P₁ (θ₁ = ${theta1}°), so the beam is blocked before reaching later filters.`;
      } else if (badge.tone === 'warn') {
        note = `Outer polarisers are crossed (${dTheta.toFixed(0)}°), yet inserting P_mid at ${midAngle}° rotates the polarisation state in two steps so ${(ratio * 100).toFixed(1)}% transmits.`;
      } else if (badge.tone === 'alert') {
        note = 'Transmission axis is perpendicular to the incoming electric field vector, blocking the wave.';
      } else if (sourceType === 'linear') {
        note = `Linearly polarised input follows Malus's Law right at P₁: I₁ = I₀ cos²(${acuteAxisDiff(theta1, sourceAngle).toFixed(0)}°) = ${(I1 * 100).toFixed(1)}%.`;
      } else if (sourceType === 'circular') {
        note = 'Circularly polarised light has a rotating E-vector of constant magnitude, so its average projection onto any P₁ axis transmits exactly 50%.';
      } else {
        note = 'Unpolarised light loses 50% passing through P₁; each subsequent filter transmits a cos²Δθ fraction of intensity.';
      }

      uiBridge.setHUD({
        formulaLatex,
        formulaText,
        metrics,
        badge,
        note,
      });

      // Update High School Lab Graph: I_out / I₀ (%) vs Analyser Angle θ₂ (0°–180°)
      if (typeof uiBridge.setGraph === 'function') {
        const curvePoints = [];
        const baselinePoints = [];
        for (let deg = 0; deg <= 180; deg += 1) {
          const res = malusLawExtended(theta1, deg, hasMiddle, midAngle, sourceType, sourceAngle);
          curvePoints.push({ x: deg, y: res.ratio * 100 });
          if (hasMiddle) {
            const base = malusLawExtended(theta1, deg, false, midAngle, sourceType, sourceAngle);
            baselinePoints.push({ x: deg, y: base.ratio * 100 });
          }
        }

        const series = [];
        if (hasMiddle) {
          series.push({
            points: baselinePoints,
            color: 'rgba(148, 163, 184, 0.45)',
            width: 1.4,
            dash: [4, 4],
          });
        }
        series.push({
          points: curvePoints,
          color: '#34d399',
          width: 2.2,
          fill: 'rgba(52, 211, 153, 0.14)',
        });

        const markerColor =
          badge.tone === 'alert' ? '#f87171' : badge.tone === 'warn' ? '#fbbf24' : '#34d399';
        const srcSubtitle =
          sourceType === 'linear'
            ? `Linear θ₀=${sourceAngle}° · P₁=${theta1}°`
            : sourceType === 'circular'
              ? `Circular · P₁=${theta1}°`
              : `Unpolarised · P₁=${theta1}°`;

        uiBridge.setGraph({
          title: "Malus's Law Curve",
          subtitle: hasMiddle ? `${srcSubtitle} · P_mid=${midAngle}°` : srcSubtitle,
          xLabel: 'Analyser Angle θ₂ (°)',
          yLabel: 'I_out / I₀ (%)',
          xMin: 0,
          xMax: 180,
          yMin: 0,
          yMax: 100,
          xTicks: 6,
          yTicks: 5,
          formatX: (v) => `${v.toFixed(0)}°`,
          formatY: (v) => `${v.toFixed(0)}%`,
          guides: [
            {
              y: (I1 / I0) * 100,
              color: 'rgba(56, 189, 248, 0.72)',
              dash: [5, 4],
              label: `I₁ = ${((I1 / I0) * 100).toFixed(1)}%`,
            },
          ],
          series,
          currentPoint: {
            x: analyserAngle,
            y: ratio * 100,
            color: markerColor,
          },
          badgeText: `θ₂=${analyserAngle}° → ${(ratio * 100).toFixed(1)}%`,
        });
      }
    }

    // Keep arrows and wave lines immediately synced on slider drag without phase jump
    this.tick(lastElapsed, 0);
  },

  tick(elapsed) {
    if (!rootGroup) return;
    lastElapsed = elapsed;

    const {
      sourceType,
      sourceAngle,
      theta1,
      midAngle,
      analyserAngle,
      hasMiddle,
      I0,
      I1,
      Imid,
      Iout,
    } = currentState;

    const rad0 = degToRad(sourceAngle);
    const rad1 = degToRad(theta1);
    const radMid = degToRad(midAngle);
    const radOut = degToRad(analyserAngle);

    // ── Segment 0: Source -> P₁ (Unpolarised, Linear, or Circular helix) ──
    if (sourceType === 'linear') {
      for (let i = 0; i < arrowsSeg0.length; i += 1) {
        const arrow = arrowsSeg0[i];
        const val = MAX_WAVE_AMP * Math.sin(WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed);
        updateArrowVisual(arrow, rad0, val, 0.94, COLOR_UNPOL_ARROW);
      }
      updateWaveCurve(unpolWaveY, laserApertureX, POS_P1_X, MAX_WAVE_AMP, rad0, elapsed, 0, COLOR_UNPOL, 0.68);
      unpolWaveZ.visible = false;
    } else if (sourceType === 'circular') {
      for (let i = 0; i < arrowsSeg0.length; i += 1) {
        const arrow = arrowsSeg0[i];
        const phase = WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed;
        updateArrowVisual(arrow, phase, MAX_WAVE_AMP, 0.94, COLOR_UNPOL_ARROW);
      }
      updateHelixWaveCurve(unpolWaveY, laserApertureX, POS_P1_X, MAX_WAVE_AMP, elapsed, COLOR_UNPOL, 0.78);
      unpolWaveZ.visible = false;
    } else {
      for (let i = 0; i < arrowsSeg0.length; i += 1) {
        const arrow = arrowsSeg0[i];
        const { x, phi, phaseOffset } = arrow.userData;
        const val = MAX_WAVE_AMP * Math.sin(WAVE_K * x - WAVE_OMEGA * elapsed + phaseOffset);
        updateArrowVisual(arrow, phi, val, 0.88, COLOR_UNPOL_ARROW);
      }
      updateWaveCurve(unpolWaveY, laserApertureX, POS_P1_X, MAX_WAVE_AMP * 0.72, 0, elapsed, 0, COLOR_UNPOL_ARROW, 0.28);
      updateWaveCurve(
        unpolWaveZ,
        laserApertureX,
        POS_P1_X,
        MAX_WAVE_AMP * 0.72,
        Math.PI / 2,
        elapsed,
        Math.PI / 2,
        COLOR_UNPOL,
        0.24
      );
    }

    // ── Segment 1a: P₁ -> P_mid (polarized at theta1 with intensity I₁) ──
    const amp1 = MAX_WAVE_AMP * Math.sqrt(Math.max(0, I1) / I0);
    if (I1 < 0.002) {
      for (let i = 0; i < arrowsSeg1a.length; i += 1) arrowsSeg1a[i].visible = false;
      waveLine1a.visible = false;
    } else {
      const seg1Opacity = Math.max(0.45, Math.min(0.95, 0.35 + Math.sqrt(I1 / I0)));
      for (let i = 0; i < arrowsSeg1a.length; i += 1) {
        const arrow = arrowsSeg1a[i];
        const val = amp1 * Math.sin(WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed);
        updateArrowVisual(arrow, rad1, val, seg1Opacity, COLOR_P1);
      }
      updateWaveCurve(waveLine1a, POS_P1_X, POS_MID_X, amp1, rad1, elapsed, 0, COLOR_P1, 0.58);
    }

    // ── Segment 1b / 2: P_mid -> Analyser (either continuation of I1 or I_mid) ──
    const seg2Active = hasMiddle ? Imid >= 0.002 : I1 >= 0.002;
    const seg2Angle = hasMiddle ? radMid : rad1;
    const seg2Amp = hasMiddle ? MAX_WAVE_AMP * Math.sqrt(Math.max(0, Imid) / I0) : amp1;
    const seg2Color = hasMiddle ? COLOR_MID : COLOR_P1;

    if (!seg2Active) {
      for (let i = 0; i < arrowsSeg1b.length; i += 1) arrowsSeg1b[i].visible = false;
      waveLine1b.visible = false;
    } else {
      const seg2Opacity = hasMiddle ? Math.max(0.45, Math.min(0.95, 0.35 + Math.sqrt(Imid / I0))) : 0.92;
      for (let i = 0; i < arrowsSeg1b.length; i += 1) {
        const arrow = arrowsSeg1b[i];
        const val = seg2Amp * Math.sin(WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed);
        updateArrowVisual(arrow, seg2Angle, val, seg2Opacity, seg2Color);
      }
      updateWaveCurve(waveLine1b, POS_MID_X, POS_ANALYSER_X, seg2Amp, seg2Angle, elapsed, 0, seg2Color, 0.58);
    }

    // ── Final Segment: Analyser -> Screen (I_out) ──
    if (Iout < 0.002) {
      for (let i = 0; i < arrowsSegOut.length; i += 1) arrowsSegOut[i].visible = false;
      waveLineOut.visible = false;
    } else {
      const ampOut = MAX_WAVE_AMP * Math.sqrt(Iout / I0);
      const outOpacity = Math.max(0.45, Math.min(0.96, 0.35 + Math.sqrt(Iout / I0)));
      for (let i = 0; i < arrowsSegOut.length; i += 1) {
        const arrow = arrowsSegOut[i];
        const val = ampOut * Math.sin(WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed);
        updateArrowVisual(arrow, radOut, val, outOpacity, COLOR_OUT);
      }
      updateWaveCurve(waveLineOut, POS_ANALYSER_X, screenFaceX - 0.05, ampOut, radOut, elapsed, 0, COLOR_OUT, 0.64);
    }
  },

  dispose(scene) {
    if (rootGroup) {
      scene.remove(rootGroup);
      disposeObject3D(rootGroup);
      rootGroup = null;
    }
    uiBridge = null;
    laserAsset = null;
    p1Asset = null;
    pMidAsset = null;
    analyserAsset = null;
    screenAsset = null;
    labelSource = null;
    labelMid = null;
    angleLabelP1 = null;
    angleLabelMid = null;
    angleLabelAnalyser = null;
    beam0 = null;
    beam1 = null;
    beam2 = null;
    beamOut = null;
    arrowsSeg0 = [];
    arrowsSeg1a = [];
    arrowsSeg1b = [];
    arrowsSegOut = [];
    unpolWaveY = null;
    unpolWaveZ = null;
    waveLine1a = null;
    waveLine1b = null;
    waveLineOut = null;
    spotCoreMesh = null;
    spotHaloMesh = null;
    spotRingMesh = null;
    gaugeSprite = null;
    gaugeCanvas = null;
    gaugeCtx = null;
    gaugeTexture = null;
    sharedShaftGeom = null;
    sharedTipGeom = null;
    lastElapsed = 0;
  },
};
