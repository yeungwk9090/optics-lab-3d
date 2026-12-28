import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  malusLawExtended,
  wavelengthToRGB,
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
const COLOR_QWP = 0xc084fc;
const COLOR_STRESS = 0xf472b6;
const COLOR_OUT = 0x34d399;

// Photoelastic stress specimen parameters (shared between 3D mesh, texture & zoomed preview)
const STRESS_HALF_SIZE = 1.35;
const STRESS_TEX_SIZE = 192;
const STRESS_BEAM_GAMMA_NM = 550; // 1st-order sensitive-tint magenta retardation at beam probe
const STRESS_BEAM_ALPHA_DEG = 42; // Principal stress axis at optical axis
const STRESS_BEAM_DELTA_RAD = 0.64 * Math.PI; // Elliptical phase lag for 3D wave visualisation

// Runtime module state
let rootGroup = null;
let uiBridge = null;

let laserAsset = null;
let p1Asset = null;
let pMidAsset = null;
let analyserAsset = null;
let screenAsset = null;

// Optional middle optical inserts (mutually exclusive with pMidAsset)
let qwpGroup = null;
let qwpRotor = null;
let qwpRingGroup = null;
let qwpOrbitDot = null;
let qwpOrbitRadiusLine = null;

let stressGroup = null;
let stressMat = null;
let stressRimMat = null;
let stressCanvas = null;
let stressCtx = null;
let stressTexture = null;
let stressFieldData = null;
let stressContours = null;
let lastStressShimmerTime = -1;

let laserApertureX = POS_LASER_X + 1.27;
let screenFaceX = POS_SCREEN_X - 0.005;

let labelSource = null;
let labelMid = null;
let labelQwp = null;
let labelStress = null;
let angleLabelP1 = null;
let angleLabelMid = null;
let angleLabelQwp = null;
let angleLabelStress = null;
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

// Precomputed Michel-Levy spectral lookup table (lazy-built once)
let michelLevyLUT = null;

// Current simulation state used by tick()
let lastElapsed = 0;
let currentState = {
  sourceType: 'unpolarised',
  sourceAngle: 0,
  theta1: 0,
  midAngle: 45,
  analyserAngle: 90,
  hasMiddle: false,
  opticalInsert: 'none',
  I0: 1.0,
  I1: 0.5,
  Imid: null,
  Iout: 0.0,
  ratio: 0.0,
  badgeTone: 'alert',
  stressOutRGB: { r: 0.2, g: 0.83, b: 0.6, hex: COLOR_OUT },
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
function updateHelixWaveCurve(
  line,
  xStart,
  xEnd,
  amp,
  elapsed,
  hexColor = null,
  opacity = null,
  phaseOffset = 0
) {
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
    const phase = WAVE_K * x - WAVE_OMEGA * elapsed + phaseOffset;
    posAttr.setXYZ(i, x, AXIS_Y + amp * Math.cos(phase), -amp * Math.sin(phase));
  }
  posAttr.needsUpdate = true;

  if (hexColor !== null) line.material.color.setHex(hexColor);
  if (opacity !== null) line.material.opacity = opacity;
}

/**
 * Evaluate the 3D transverse E-field (Ey, Ez) of a linearly polarised wave (angle rad1)
 * after passing through a birefringent retarder with fast axis alphaRad and phase lag deltaRad.
 */
function evalEllipticalField(x, elapsed, amp, rad1, alphaRad, deltaRad) {
  const rel = alphaRad - rad1;
  const cf = Math.cos(rel);
  const cs = -Math.sin(rel);
  const phi = WAVE_K * x - WAVE_OMEGA * elapsed;
  const af = amp * cf * Math.sin(phi);
  const as = amp * cs * Math.sin(phi - deltaRad);
  const cosA = Math.cos(alphaRad);
  const sinA = Math.sin(alphaRad);
  return {
    ey: af * cosA - as * sinA,
    ez: -af * sinA - as * cosA,
  };
}

/**
 * Update a 3D elliptically polarised wave envelope along [xStart, xEnd] (stress birefringence).
 */
function updateEllipticalWaveCurve(
  line,
  xStart,
  xEnd,
  amp,
  rad1,
  alphaRad,
  deltaRad,
  elapsed,
  hexColor = null,
  opacity = null
) {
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
    const { ey, ez } = evalEllipticalField(x, elapsed, amp, rad1, alphaRad, deltaRad);
    posAttr.setXYZ(i, x, AXIS_Y + ey, ez);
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

// ─── Optical Bench Mount Post Helper (matches assetLoader.js rail) ───
function buildBenchPost(topHeight = 1.1) {
  const postGroup = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.48, metalness: 0.68 });
  const clampMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.36, metalness: 0.82 });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.26, metalness: 0.92 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });

  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.85), baseMat);
  foot.position.y = 0.11;
  postGroup.add(foot);

  const lipGeom = new THREE.BoxGeometry(0.95, 0.24, 0.12);
  for (const sign of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeom, baseMat);
    lip.position.set(0, -0.02, sign * 0.98);
    postGroup.add(lip);
  }

  const holderH = Math.min(0.78, Math.max(0.32, topHeight * 0.6));
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, holderH, 16), clampMat);
  holder.position.y = 0.22 + holderH / 2;
  postGroup.add(holder);

  const screwShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.26, 10), brassMat);
  screwShaft.rotation.x = Math.PI / 2;
  screwShaft.position.set(0, 0.22 + holderH * 0.65, 0.28);
  postGroup.add(screwShaft);

  const screwKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12), brassMat);
  screwKnob.rotation.x = Math.PI / 2;
  screwKnob.position.set(0, 0.22 + holderH * 0.65, 0.42);
  postGroup.add(screwKnob);

  const rodLen = Math.max(0.2, topHeight - 0.2);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, rodLen, 16), rodMat);
  rod.position.y = 0.2 + rodLen / 2;
  postGroup.add(rod);

  return postGroup;
}

// ─── Quarter-Wave Plate (λ/4) 3D Assembly ────────────────────────────
function createQwpReticleTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.47;

  // Translucent quartz/mica sheen with subtle radial birefringence glow
  const grad = ctx.createRadialGradient(cx - 40, cy - 45, 16, cx, cy, r);
  grad.addColorStop(0.0, 'rgba(233, 213, 255, 0.34)');
  grad.addColorStop(0.45, 'rgba(192, 132, 252, 0.22)');
  grad.addColorStop(0.82, 'rgba(125, 211, 252, 0.20)');
  grad.addColorStop(1.0, 'rgba(167, 139, 250, 0.42)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crystalline diagonal mica striations
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = 'rgba(245, 208, 254, 0.12)';
  ctx.lineWidth = 2;
  for (let d = -size; d <= size; d += 22) {
    ctx.beginPath();
    ctx.moveTo(cx + d, cy - r);
    ctx.lineTo(cx + d + 90, cy + r);
    ctx.stroke();
  }
  ctx.restore();

  // Outer graduation ticks
  for (let deg = 0; deg < 360; deg += 15) {
    const a = degToRad(deg);
    const major = deg % 45 === 0;
    const r0 = r - (major ? 22 : 12);
    ctx.strokeStyle = major ? 'rgba(240, 171, 252, 0.85)' : 'rgba(203, 213, 225, 0.45)';
    ctx.lineWidth = major ? 3 : 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
    ctx.stroke();
  }

  // Dashed Slow Axis (horizontal in local texture = perpendicular to vertical Fast Axis)
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.78, cy);
  ctx.lineTo(cx + r * 0.78, cy);
  ctx.stroke();
  ctx.restore();

  // Crisp glowing Fast Axis vertical arrow
  ctx.strokeStyle = 'rgba(240, 171, 252, 0.95)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.82);
  ctx.lineTo(cx, cy + r * 0.82);
  ctx.stroke();

  // Arrowheads on Fast Axis
  ctx.fillStyle = '#f0abfc';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * r * 0.86);
    ctx.lineTo(cx - 11, cy + s * (r * 0.77));
    ctx.lineTo(cx + 11, cy + s * (r * 0.77));
    ctx.closePath();
    ctx.fill();
  }

  // Engraved optical markings
  ctx.font = "700 34px 'JetBrains Mono', monospace";
  ctx.fillStyle = 'rgba(250, 245, 255, 0.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('λ/4', cx + 76, cy - 72);

  ctx.font = "600 20px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#f0abfc';
  ctx.fillText('FAST', cx + 52, cy - r * 0.64);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('SLOW', cx - r * 0.56, cy - 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildQuarterWavePlate() {
  const group = new THREE.Group();
  group.name = 'quarterWavePlate';
  const r = 1.38;

  const post = buildBenchPost(AXIS_Y - r - 0.14);
  group.add(post);

  // Outer precision anodized mount housing
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(r + 0.1, 0.105, 14, 48),
    new THREE.MeshStandardMaterial({ color: 0x161b2e, roughness: 0.36, metalness: 0.82 })
  );
  outerRing.rotation.y = Math.PI / 2;
  outerRing.position.set(0, AXIS_Y, 0);
  group.add(outerRing);

  // Dual violet-gold anodized bezel rings so QWP stands out from polarisers
  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    emissive: 0x6b21a8,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.85,
  });
  for (const sx of [-0.085, 0.085]) {
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(r + 0.01, 0.028, 10, 48), bezelMat);
    bezel.rotation.y = Math.PI / 2;
    bezel.position.set(sx, AXIS_Y, 0);
    group.add(bezel);
  }

  // Rotatable quartz/mica crystal rotor (aligns fast axis to theta1 + 45°)
  const rotor = new THREE.Group();
  rotor.name = 'qwpRotor';
  rotor.position.set(0, AXIS_Y, 0);

  // Sleek translucent quartz/mica crystal slab with visible glowing edge from side view
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8b4fe,
    emissive: 0x7e22ce,
    emissiveIntensity: 0.28,
    roughness: 0.07,
    metalness: 0.0,
    transmission: 0.72,
    ior: 1.55,
    thickness: 0.5,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const crystalDisc = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.05, r - 0.05, 0.16, 48), crystalMat);
  crystalDisc.rotation.z = Math.PI / 2;
  crystalDisc.renderOrder = 6;
  rotor.add(crystalDisc);

  // Etched fast/slow axis reticle disc
  const reticleTex = createQwpReticleTexture();
  const reticleMesh = new THREE.Mesh(
    new THREE.CircleGeometry(r - 0.04, 48),
    new THREE.MeshBasicMaterial({
      map: reticleTex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  reticleMesh.rotation.y = Math.PI / 2;
  reticleMesh.renderOrder = 7;
  rotor.add(reticleMesh);

  // Glowing 3D Fast Axis rod + twin arrowheads (+Y / -Y inside rotor)
  const fastAxisMat = new THREE.MeshBasicMaterial({
    color: 0xf0abfc,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const fastBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, r * 1.82, 10), fastAxisMat);
  rotor.add(fastBar);

  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.19, 10), fastAxisMat);
    tip.position.set(0, s * (r * 0.92), 0);
    if (s < 0) tip.rotation.z = Math.PI;
    rotor.add(tip);
  }

  // Subtle orthogonal Slow Axis indicator rod
  const slowBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, r * 1.65, 8),
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.48,
      toneMapped: false,
    })
  );
  slowBar.rotation.x = Math.PI / 2;
  rotor.add(slowBar);

  // Brass alignment knob at fast-axis 0°
  const knob = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.22, 0.15),
    new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 })
  );
  knob.position.set(0, r + 0.11, 0);
  rotor.add(knob);

  group.add(rotor);
  return { group, rotor };
}

/**
 * Build a sleek translucent circular-polarisation trace ring at x = 1.9
 * showing the E-field tip orbiting a constant-radius circle in the YZ plane.
 */
function buildQwpTraceRing() {
  const group = new THREE.Group();
  group.position.set((POS_MID_X + POS_ANALYSER_X) * 0.5, AXIS_Y, 0);

  const ringPts = [];
  const segs = 64;
  for (let i = 0; i <= segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(0, Math.cos(a), -Math.sin(a)));
  }
  const ringGeom = new THREE.BufferGeometry().setFromPoints(ringPts);
  const ringLine = new THREE.Line(
    ringGeom,
    new THREE.LineBasicMaterial({
      color: COLOR_QWP,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  ringLine.name = 'qwpOrbitRing';
  group.add(ringLine);

  const radiusGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 1, 0),
  ]);
  const radiusLine = new THREE.Line(
    radiusGeom,
    new THREE.LineBasicMaterial({
      color: 0xf0abfc,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  group.add(radiusLine);

  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 16, 16),
    new THREE.MeshBasicMaterial({
      color: 0xf5d0fe,
      toneMapped: false,
    })
  );
  group.add(dot);

  group.userData.ringLine = ringLine;
  return { group, dot, radiusLine };
}

// ─── Photoelastic Stress Birefringence Engine (Michel-Lévy & Jones) ──
const LUT_SIZE = 512;
const LUT_MAX_GAMMA_NM = 2100;

/**
 * Precompute physically integrated Michel-Lévy dark-field spectral RGB lookup table
 * for optical retardation Γ ∈ [0, 2100 nm] across 24 visible wavelengths.
 */
function getMichelLevyLUT() {
  if (michelLevyLUT) return michelLevyLUT;

  const lut = new Float32Array(LUT_SIZE * 3);
  const sampleCount = 24;
  const minNm = 400;
  const maxNm = 685;
  const lambdas = [];
  const weightsR = [];
  const weightsG = [];
  const weightsB = [];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let s = 0; s < sampleCount; s += 1) {
    const nm = minNm + (s / (sampleCount - 1)) * (maxNm - minNm);
    const rgb = wavelengthToRGB(nm);
    lambdas.push(nm);
    weightsR.push(rgb.r);
    weightsG.push(rgb.g);
    weightsB.push(rgb.b);
    sumR += rgb.r;
    sumG += rgb.g;
    sumB += rgb.b;
  }

  for (let i = 0; i < LUT_SIZE; i += 1) {
    const gamma = (i / (LUT_SIZE - 1)) * LUT_MAX_GAMMA_NM;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let s = 0; s < sampleCount; s += 1) {
      const sinVal = Math.sin((Math.PI * gamma) / lambdas[s]);
      const t = sinVal * sinVal;
      r += weightsR[s] * t;
      g += weightsG[s] * t;
      b += weightsB[s] * t;
    }
    // Perceptual display gamma converts linear optical sin² intensity to vivid sRGB fringes
    r = Math.pow(Math.min(1, r / sumR), 0.62);
    g = Math.pow(Math.min(1, g / sumG), 0.62);
    b = Math.pow(Math.min(1, b / sumB), 0.62);

    // Perceptual vibrance boost while preserving [0, 1] exact dark/bright complementarity
    const mean = (r + g + b) / 3;
    const boost = 1.45;
    lut[i * 3] = Math.max(0, Math.min(1, mean + (r - mean) * boost));
    lut[i * 3 + 1] = Math.max(0, Math.min(1, mean + (g - mean) * boost));
    lut[i * 3 + 2] = Math.max(0, Math.min(1, mean + (b - mean) * boost));
  }

  michelLevyLUT = lut;
  return lut;
}

/**
 * Evaluate photoelastic RGB transmittance using exact Jones-calculus polariscope optics:
 *   C(Δθ) = cos²(Δθ) · (1 - S(Γ)) + [0.65 cos²(2α_rel - Δθ) + 0.35 sin²(Δθ)] · S(Γ)
 * Guarantees vivid dark-field fringes at crossed (Δθ = 90°) and exact complementary
 * colors on a bright clear field at parallel (Δθ = 0°).
 */
function evalPhotoelasticRGB(gammaNm, alphaRad, theta1Rad, analyserRad, I1 = 0.5) {
  const lut = getMichelLevyLUT();
  const clamped = Math.max(0, Math.min(LUT_MAX_GAMMA_NM, gammaNm));
  const fIdx = (clamped / LUT_MAX_GAMMA_NM) * (LUT_SIZE - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(LUT_SIZE - 1, i0 + 1);
  const frac = fIdx - i0;

  const sR = lut[i0 * 3] + (lut[i1 * 3] - lut[i0 * 3]) * frac;
  const sG = lut[i0 * 3 + 1] + (lut[i1 * 3 + 1] - lut[i0 * 3 + 1]) * frac;
  const sB = lut[i0 * 3 + 2] + (lut[i1 * 3 + 2] - lut[i0 * 3 + 2]) * frac;

  const dTheta = analyserRad - theta1Rad;
  const cosD = Math.cos(dTheta);
  const sinD = Math.sin(dTheta);
  const cosDSq = cosD * cosD;
  const sinDSq = sinD * sinD;

  const alphaRel = alphaRad - theta1Rad;
  const cosIso = Math.cos(2 * alphaRel - dTheta);
  const wBiref = 0.65 * cosIso * cosIso + 0.35 * sinDSq;

  const r = Math.max(0, Math.min(1, cosDSq * (1 - sR) + wBiref * sR));
  const g = Math.max(0, Math.min(1, cosDSq * (1 - sG) + wBiref * sG));
  const b = Math.max(0, Math.min(1, cosDSq * (1 - sB) + wBiref * sB));

  // Perceptual luminance fraction in [0, 1] relative to I1
  const fracLum = Math.max(0, Math.min(1, 0.299 * r + 0.587 * g + 0.114 * b));
  const ri = Math.round(r * 255);
  const gi = Math.round(g * 255);
  const bi = Math.round(b * 255);

  return {
    r,
    g,
    b,
    fracLum,
    Iout: I1 * fracLum,
    hex: (ri << 16) | (gi << 8) | bi,
  };
}

/**
 * Single-source-of-truth 2D contour for the sculpted acrylic U-Wrench stress sample
 * in normalized coordinates (nx, ny) ∈ [-1, 1] × [-1, 1].
 * Solid stressed throat spans (0, 0) so the optical axis beam passes straight through acrylic.
 */
function buildStressContourPoints() {
  const outer = [];

  // Deduplicate consecutive vertices to guarantee clean NaN-free bevel normals in ExtrudeGeometry
  const pushPt = (x, y) => {
    if (outer.length > 0) {
      const prev = outer[outer.length - 1];
      if (Math.hypot(x - prev[0], y - prev[1]) < 1e-4) return;
    }
    outer.push([x, y]);
  };
  const pushArc = (cx, cy, r, startDeg, endDeg, steps) => {
    for (let i = 0; i <= steps; i += 1) {
      const a = degToRad(startDeg + (i / steps) * (endDeg - startDeg));
      pushPt(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  };
  const pushQuad = (x0, y0, cx, cy, x1, y1, steps) => {
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const mt = 1 - t;
      pushPt(
        mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
        mt * mt * y0 + 2 * mt * t * cy + t * t * y1
      );
    }
  };

  // Bottom mounting stem (sits cleanly in bench post clamp)
  const archR = 0.86;
  const archCy = -0.04;
  const stemX = archR * Math.cos(degToRad(-78));
  const stemArchY = archCy + archR * Math.sin(degToRad(-78));
  pushPt(-stemX, -0.98);
  pushPt(stemX, -0.98);

  // Right outer C-arch shoulder
  pushArc(0, archCy, archR, -78, 10, 22);

  // Right outer jaw flank up to rounded jaw tip
  const rightArchTopX = archR * Math.cos(degToRad(10));
  const rightArchTopY = archCy + archR * Math.sin(degToRad(10));
  pushQuad(rightArchTopX, rightArchTopY, 0.85, 0.44, 0.78, 0.72, 10);

  // Right rounded jaw tip (CCW 0° -> 180°)
  pushArc(0.58, 0.72, 0.20, 0, 180, 14);

  // Right inner jaw straight wall down to stress fillet
  pushPt(0.38, 0.36);

  // Right inner curved stress-concentration fillet corner (CW 0° -> -90°)
  pushArc(0.22, 0.36, 0.16, 0, -90, 12);

  // U-slot floor across throat (above optical axis y = 0)
  pushPt(-0.22, 0.20);

  // Left inner curved stress-concentration fillet corner (CW -90° -> -180°)
  pushArc(-0.22, 0.36, 0.16, -90, -180, 12);

  // Left inner jaw straight wall up to rounded jaw tip
  pushPt(-0.38, 0.72);

  // Left rounded jaw tip (CCW 0° -> 180°)
  pushArc(-0.58, 0.72, 0.20, 0, 180, 14);

  // Left outer jaw flank down to left C-arch shoulder
  pushQuad(-0.78, 0.72, -0.85, 0.44, -rightArchTopX, rightArchTopY, 10);

  // Left outer C-arch shoulder down to stem
  pushArc(0, archCy, archR, 170, 258, 22);
  pushPt(-stemX, stemArchY);

  // Guard against wrap-around duplicate with first vertex
  if (outer.length > 1) {
    const first = outer[0];
    const last = outer[outer.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
      outer.pop();
    }
  }

  // Lower circular stress-concentrator bolt hole at (0, -0.48)
  const hole = [];
  const holeSteps = 32;
  for (let i = 0; i < holeSteps; i += 1) {
    const a = (i / holeSteps) * Math.PI * 2;
    hole.push([0.165 * Math.cos(a), -0.48 + 0.165 * Math.sin(a)]);
  }

  return { outer, hole };
}

/**
 * Trace the U-wrench silhouette path onto any 2D CanvasRenderingContext2D.
 */
function traceStressSpecimenPath(ctx, contours, cx, cy, scale) {
  const { outer, hole } = contours;
  ctx.beginPath();
  for (let i = 0; i < outer.length; i += 1) {
    const px = cx + outer[i][0] * scale;
    const py = cy - outer[i][1] * scale;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  // Reverse winding for crisp even-odd cutout hole
  for (let i = hole.length - 1; i >= 0; i -= 1) {
    const px = cx + hole[i][0] * scale;
    const py = cy - hole[i][1] * scale;
    if (i === hole.length - 1) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Precompute the 2D photoelastic stress field (mask alpha, retardation Γ in nm,
 * and principal stress orientation α) across the U-wrench acrylic specimen.
 */
function buildStressFieldData(size, contours) {
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = size;
  maskCanvas.height = size;
  const mctx = maskCanvas.getContext('2d');
  mctx.clearRect(0, 0, size, size);
  traceStressSpecimenPath(mctx, contours, size * 0.5, size * 0.5, size * 0.5);
  mctx.fillStyle = '#ffffff';
  mctx.fill('evenodd');

  const maskPixels = mctx.getImageData(0, 0, size, size).data;
  const activeIndices = [];
  const alphas = [];
  const gammas = [];
  const principalAngles = [];

  for (let py = 0; py < size; py += 1) {
    const ny = 1 - ((py + 0.5) / size) * 2; // +1 at top, -1 at bottom
    for (let px = 0; px < size; px += 1) {
      const idx = py * size + px;
      const a = maskPixels[idx * 4 + 3];
      if (a < 8) continue;

      const nx = ((px + 0.5) / size) * 2 - 1;

      // 1. Intense curved inner U-jaw fillet stress concentrations (left & right corners)
      const dL = Math.hypot(nx + 0.31, ny - 0.27);
      const dR = Math.hypot(nx - 0.31, ny - 0.27);
      const cornerStressL = 240 / (dL + 0.125);
      const cornerStressR = 240 / (dR + 0.125);

      // 2. U-arch bending stress curving through center throat and side shoulders
      const rArch = Math.hypot(nx, ny + 0.04);
      const throatBand = Math.exp(-Math.pow((ny - 0.04) / 0.38, 2));
      const archBend = 260 * throatBand * (0.45 + 0.55 * Math.min(1, rArch / 0.82));

      // 3. Kirsch 4-lobe photoelastic rosette around lower circular bolt hole (0, -0.48)
      const hx = nx;
      const hy = ny + 0.48;
      const rHole = Math.hypot(hx, hy);
      const phiHole = Math.atan2(hy, hx);
      const holeRatio = 0.17 / Math.max(0.165, rHole);
      const cos2Phi = Math.cos(2 * phiHole);
      const holeRosette = 560 * holeRatio * holeRatio * (0.35 + 0.65 * cos2Phi * cos2Phi);

      // 4. Jaw tip stress taper (tips carry lower free-edge stress)
      const jawTipFade = ny > 0.45 ? Math.max(0.28, 1 - (ny - 0.45) * 1.15) : 1.0;

      // Combine into realistic multi-order Michel-Lévy retardation (0..~1850 nm)
      const rawGamma = (cornerStressL + cornerStressR + archBend) * jawTipFade + holeRosette - 190;
      const gammaNm = Math.max(40, Math.min(1950, rawGamma));

      // Principal stress direction α(nx, ny): tangential flow around corners, arch, and bolt hole
      const wL = 1 / (dL * dL + 0.035);
      const wR = 1 / (dR * dR + 0.035);
      const wH = 0.85 / (rHole * rHole + 0.03);
      const aL = Math.atan2(ny - 0.27, nx + 0.31) + Math.PI * 0.5;
      const aR = Math.atan2(ny - 0.27, nx - 0.31) + Math.PI * 0.5;
      const aH = phiHole + Math.PI * 0.5;
      const aArch = Math.atan2(ny + 0.04, nx) + Math.PI * 0.5;

      // Smooth tensor-angle blend using double-angle vector sum (avoids π branch jumps!)
      const sx =
        wL * Math.cos(2 * aL) +
        wR * Math.cos(2 * aR) +
        wH * Math.cos(2 * aH) +
        1.4 * Math.cos(2 * aArch);
      const sy =
        wL * Math.sin(2 * aL) +
        wR * Math.sin(2 * aR) +
        wH * Math.sin(2 * aH) +
        1.4 * Math.sin(2 * aArch);
      const principalAngle = 0.5 * Math.atan2(sy, sx);

      activeIndices.push(idx);
      alphas.push(a);
      gammas.push(gammaNm);
      principalAngles.push(principalAngle);
    }
  }

  return {
    size,
    count: activeIndices.length,
    indices: new Uint32Array(activeIndices),
    alphas: new Uint8Array(alphas),
    gammas: new Float32Array(gammas),
    angles: new Float32Array(principalAngles),
    imgData: new ImageData(size, size),
  };
}

/**
 * Render live isochromatic birefringence colors onto the procedural stress CanvasTexture.
 * Updates ~18k active pixels in < 0.4ms using the precomputed Michel-Lévy LUT.
 */
function renderStressTexture(fieldData, ctx, texture, theta1Deg, analyserDeg, I1, shimmerNm = 0) {
  if (!fieldData || !ctx) return;

  const lut = getMichelLevyLUT();
  const { count, indices, alphas, gammas, angles, imgData } = fieldData;
  const data = imgData.data;
  data.fill(0);

  const theta1Rad = degToRad(theta1Deg);
  const analyserRad = degToRad(analyserDeg);
  const dTheta = analyserRad - theta1Rad;
  const cosD = Math.cos(dTheta);
  const sinD = Math.sin(dTheta);
  const cosDSq = cosD * cosD;
  const sinDSq = sinD * sinD;

  // Illumination brightness factor scaled cleanly from I1 (dark if blocked at P1)
  const illum = I1 < 0.005 ? 0.04 : Math.max(0.32, Math.min(1.08, Math.pow(I1 * 2.0, 0.35)));
  const invMaxGamma = (LUT_SIZE - 1) / LUT_MAX_GAMMA_NM;
  const maxIdx = LUT_SIZE - 1;

  for (let k = 0; k < count; k += 1) {
    const idx = indices[k];
    const p4 = idx * 4;

    const gVal = gammas[k] + shimmerNm;
    const clampedG = gVal < 0 ? 0 : gVal > LUT_MAX_GAMMA_NM ? LUT_MAX_GAMMA_NM : gVal;
    const lutIdx = Math.min(maxIdx, Math.round(clampedG * invMaxGamma)) * 3;
    const sR = lut[lutIdx];
    const sG = lut[lutIdx + 1];
    const sB = lut[lutIdx + 2];

    const cosIso = Math.cos(2 * (angles[k] - theta1Rad) - dTheta);
    const wBiref = 0.65 * cosIso * cosIso + 0.35 * sinDSq;

    // Subtle dark clear-acrylic floor so crossed dark-field edges remain subtly perceptible
    const r = Math.min(1, (0.04 + (cosDSq * (1 - sR) + wBiref * sR) * 0.96) * illum);
    const g = Math.min(1, (0.06 + (cosDSq * (1 - sG) + wBiref * sG) * 0.96) * illum);
    const b = Math.min(1, (0.11 + (cosDSq * (1 - sB) + wBiref * sB) * 0.96) * illum);

    data[p4] = Math.round(r * 255);
    data[p4 + 1] = Math.round(g * 255);
    data[p4 + 2] = Math.round(b * 255);
    data[p4 + 3] = alphas[k];
  }

  ctx.putImageData(imgData, 0, 0);
  if (texture) texture.needsUpdate = true;
}

/**
 * Build the sculpted 3D clear acrylic U-Wrench photoelastic stress specimen on an optical bench post.
 */
function buildStressPlasticSample() {
  const group = new THREE.Group();
  group.name = 'photoelasticStressPlastic';

  // Optical bench post + brass-jaw acrylic stem holder
  const clampY = AXIS_Y - STRESS_HALF_SIZE * 0.96;
  const post = buildBenchPost(clampY);
  group.add(post);

  const clampMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.82 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });

  const holderGroup = new THREE.Group();
  holderGroup.position.set(0, AXIS_Y, 0);
  // Gently angled toward +Z camera (~37° off beam axis) so broad rainbow stress fringes
  // shine unmistakably in the default 3D view while the beam passes through the solid throat
  holderGroup.rotation.y = Math.PI / 2 - 0.64;

  // Compact specimen clamp gripping bottom mounting stem
  const stemClamp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.26, 0.44), clampMat);
  stemClamp.position.set(0, -STRESS_HALF_SIZE * 0.95, 0);
  holderGroup.add(stemClamp);

  const clampKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 12), brassMat);
  clampKnob.rotation.x = Math.PI / 2;
  clampKnob.position.set(0, -STRESS_HALF_SIZE * 0.95, 0.26);
  holderGroup.add(clampKnob);

  // Build exact 3D beveled U-wrench from shared contour points
  stressContours = buildStressContourPoints();
  const shape = new THREE.Shape();
  for (let i = 0; i < stressContours.outer.length; i += 1) {
    const [nx, ny] = stressContours.outer[i];
    const x = nx * STRESS_HALF_SIZE;
    const y = ny * STRESS_HALF_SIZE;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const holePath = new THREE.Path();
  for (let i = stressContours.hole.length - 1; i >= 0; i -= 1) {
    const [nx, ny] = stressContours.hole[i];
    const x = nx * STRESS_HALF_SIZE;
    const y = ny * STRESS_HALF_SIZE;
    if (i === stressContours.hole.length - 1) holePath.moveTo(x, y);
    else holePath.lineTo(x, y);
  }
  holePath.closePath();
  shape.holes.push(holePath);

  const extrudeGeom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.042,
    bevelSize: 0.036,
    bevelSegments: 3,
    curveSegments: 24,
  });
  extrudeGeom.translate(0, 0, -0.13);

  // Normalize UVs cleanly into [0, 1] × [0, 1] matching stressCanvas (flipY = true)
  const posAttr = extrudeGeom.attributes.position;
  const uvAttr = extrudeGeom.attributes.uv;
  for (let i = 0; i < posAttr.count; i += 1) {
    const u = Math.max(0, Math.min(1, posAttr.getX(i) / (STRESS_HALF_SIZE * 2) + 0.5));
    const v = Math.max(0, Math.min(1, posAttr.getY(i) / (STRESS_HALF_SIZE * 2) + 0.5));
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;

  // Procedural CanvasTexture for live photoelastic birefringence fringes
  stressCanvas = document.createElement('canvas');
  stressCanvas.width = STRESS_TEX_SIZE;
  stressCanvas.height = STRESS_TEX_SIZE;
  stressCtx = stressCanvas.getContext('2d');
  stressFieldData = buildStressFieldData(STRESS_TEX_SIZE, stressContours);

  stressTexture = new THREE.CanvasTexture(stressCanvas);
  stressTexture.colorSpace = THREE.SRGBColorSpace;
  stressTexture.minFilter = THREE.LinearFilter;
  stressTexture.magFilter = THREE.LinearFilter;

  stressMat = new THREE.MeshPhysicalMaterial({
    map: stressTexture,
    emissiveMap: stressTexture,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.92,
    roughness: 0.1,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(extrudeGeom, stressMat);
  mesh.renderOrder = 8;
  holderGroup.add(mesh);

  // Crisp clear-acrylic bevel rim outline so silhouette shines even in dark-field mode
  stressRimMat = new THREE.LineBasicMaterial({
    color: 0xe2f5ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const rimEdges = new THREE.LineSegments(new THREE.EdgesGeometry(extrudeGeom, 24), stressRimMat);
  rimEdges.renderOrder = 9;
  holderGroup.add(rimEdges);

  group.add(holderGroup);
  return group;
}

/**
 * Draw the zoomed Photoelastic Stress View into ui.setImagePreview (220×170 canvas).
 */
function drawPhotoelasticPreview(ctx, w, h, state) {
  const { theta1, analyserAngle, I1 } = state;
  const dTheta = acuteAxisDiff(analyserAngle, theta1);
  const cosD = Math.cos(degToRad(analyserAngle - theta1));
  const cosDSq = cosD * cosD;

  // Dark optical laboratory frame background
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.51;
  const apertureR = Math.min(w, h) * 0.445;

  // Polariscope illuminated background field (dark when crossed, bright cool white when parallel)
  const illum = I1 < 0.005 ? 0 : Math.min(1, Math.pow(I1 * 2.0, 0.45));
  const bgL = cosDSq * illum;
  const bgR = Math.round(7 + bgL * 208);
  const bgG = Math.round(12 + bgL * 224);
  const bgB = Math.round(24 + bgL * 230);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, apertureR, 0, Math.PI * 2);
  ctx.clip();

  const fieldGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, apertureR);
  fieldGrad.addColorStop(0, `rgb(${Math.min(255, bgR + 12)}, ${Math.min(255, bgG + 14)}, ${Math.min(255, bgB + 14)})`);
  fieldGrad.addColorStop(1, `rgb(${Math.max(4, bgR - 14)}, ${Math.max(6, bgG - 14)}, ${Math.max(12, bgB - 10)})`);
  ctx.fillStyle = fieldGrad;
  ctx.fillRect(cx - apertureR, cy - apertureR, apertureR * 2, apertureR * 2);

  // Draw live zoomed U-wrench photoelastic stress texture
  if (stressCanvas && stressContours) {
    const drawScale = apertureR * 0.94;
    ctx.drawImage(
      stressCanvas,
      cx - drawScale,
      cy - drawScale,
      drawScale * 2,
      drawScale * 2
    );

    // Crisp translucent clear-acrylic contour bevel highlight
    ctx.save();
    traceStressSpecimenPath(ctx, stressContours, cx, cy, drawScale);
    ctx.strokeStyle =
      bgL > 0.5 ? 'rgba(15, 23, 42, 0.48)' : 'rgba(226, 245, 255, 0.58)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // Subtle stress-hotspot ring cue on inner U-jaw corners when crossed
    if (I1 >= 0.005 && dTheta >= 65) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      for (const sx of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(cx + sx * 0.30 * drawScale, cy - 0.25 * drawScale, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Center beam axis probe crosshair
    ctx.save();
    ctx.strokeStyle = bgL > 0.5 ? 'rgba(15, 23, 42, 0.5)' : 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy);
    ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 5);
    ctx.stroke();
    ctx.restore();
  }

  if (I1 < 0.005) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
    ctx.fillRect(0, 0, w, h);
    ctx.font = "600 10.5px 'JetBrains Mono', monospace";
    ctx.fillStyle = '#f87171';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Blocked at P₁', cx, cy);
  }
  ctx.restore();

  // Polariscope brass/anodized outer ring bezel
  ctx.strokeStyle = dTheta >= 80 ? 'rgba(244, 114, 182, 0.75)' : dTheta <= 10 ? 'rgba(56, 189, 248, 0.75)' : 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, apertureR, 0, Math.PI * 2);
  ctx.stroke();

  // Top-left mini polariser/analyser axis compass (P₁ sky-blue, Analyser emerald)
  const mcX = 22;
  const mcY = 22;
  const mcR = 13;
  ctx.fillStyle = 'rgba(8, 13, 24, 0.85)';
  ctx.beginPath();
  ctx.arc(mcX, mcY, mcR + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const drawAxisLine = (deg, color) => {
    const a = degToRad(deg);
    const dx = Math.sin(a) * mcR;
    const dy = -Math.cos(a) * mcR;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(mcX - dx, mcY - dy);
    ctx.lineTo(mcX + dx, mcY + dy);
    ctx.stroke();
  };
  drawAxisLine(theta1, '#38bdf8');
  drawAxisLine(analyserAngle, '#34d399');

  // Corner labels
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = dTheta >= 80 ? '#f472b6' : dTheta <= 10 ? '#7dd3fc' : '#fcd34d';
  ctx.fillText(
    dTheta >= 80 ? '⊥ Dark-Field' : dTheta <= 10 ? '∥ Bright-Field' : `Δθ = ${dTheta.toFixed(0)}°`,
    w - 7,
    7
  );

  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('P₁/A', 8, h - 5);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('U-Wrench Acrylic', w - 7, h - 5);
}

/**
 * Unified optical transmission solver covering:
 *  - Standard 2-polariser & 3-polariser Malus's Law
 *  - Quarter-Wave Plate (λ/4) circular polarisation -> constant 50% of I₁
 *  - Photoelastic Stress Plastic Jones-calculus birefringence at optical axis
 */
function computeExperimentOptics(
  theta1Deg,
  analyserDeg,
  hasMiddle,
  midDeg,
  opticalInsert,
  sourceType,
  sourceAngleDeg
) {
  const activeInsert = hasMiddle ? 'none' : opticalInsert;

  if (activeInsert === 'none') {
    const base = malusLawExtended(theta1Deg, analyserDeg, hasMiddle, midDeg, sourceType, sourceAngleDeg);
    return {
      ...base,
      activeInsert: 'none',
      stressOutRGB: { r: 0.2, g: 0.83, b: 0.6, hex: COLOR_OUT },
    };
  }

  // First stage: source -> P₁ is identical to standard Malus's Law
  const stage1 = malusLawExtended(theta1Deg, theta1Deg, false, midDeg, sourceType, sourceAngleDeg);
  const { I0, I1 } = stage1;

  if (activeInsert === 'qwp') {
    // Linear -> λ/4 (fast axis at θ₁ + 45°) -> Circular -> Analyser transmits constant 50% of I₁
    const Iout = 0.5 * I1;
    return {
      I0,
      I1,
      Imid: I1,
      Iout,
      ratio: Iout / I0,
      activeInsert: 'qwp',
      stressOutRGB: { r: 0.2, g: 0.83, b: 0.6, hex: COLOR_OUT },
    };
  }

  // activeInsert === 'stress': Jones-calculus birefringence at center throat of acrylic U-wrench
  const pe = evalPhotoelasticRGB(
    STRESS_BEAM_GAMMA_NM,
    degToRad(STRESS_BEAM_ALPHA_DEG),
    degToRad(theta1Deg),
    degToRad(analyserDeg),
    I1
  );
  return {
    I0,
    I1,
    Imid: I1,
    Iout: pe.Iout,
    ratio: pe.Iout / I0,
    activeInsert: 'stress',
    stressOutRGB: pe,
  };
}

export default {
  id: 'polarisers',
  title: "Polarisers & Malus's Law",
  shortTitle: 'Polarisers',
  formulaPreview: 'I = I₀ cos²θ',
  description:
    "Explore plane polarisation and Malus's Law with animated 3D E-field oscillations. Cross P₁ and the Analyser for extinction, insert a 3rd polariser, or add a λ/4 wave plate or photoelastic stress plastic.",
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
    hasMiddle: false,
    opticalInsert: 'none',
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
      type: 'segmented',
      key: 'opticalInsert',
      label: 'Middle Optical Element',
      options: [
        { label: 'None', value: 'none' },
        { label: 'λ/4 Wave Plate', value: 'qwp' },
        { label: 'Stress Plastic', value: 'stress' },
      ],
      enabledWhen: (p) => !p.hasMiddle,
      hint: 'λ/4 plate converts linear → circular polarisation · Plastic reveals colorful stress birefringence!',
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

    // Optional middle wave-optics elements at x = POS_MID_X (initially hidden)
    const qwpBuilt = buildQuarterWavePlate();
    qwpGroup = qwpBuilt.group;
    qwpRotor = qwpBuilt.rotor;
    qwpGroup.position.set(POS_MID_X, 0, 0);
    qwpGroup.visible = false;

    const ringBuilt = buildQwpTraceRing();
    qwpRingGroup = ringBuilt.group;
    qwpOrbitDot = ringBuilt.dot;
    qwpOrbitRadiusLine = ringBuilt.radiusLine;
    qwpRingGroup.visible = false;

    labelQwp = createTextSprite('λ/4 Plate', {
      color: '#e9d5ff',
      borderColor: 'rgba(192, 132, 252, 0.65)',
      scale: 0.01,
    });
    labelQwp.position.set(POS_MID_X, AXIS_Y + 2.08, 0);
    labelQwp.visible = false;

    angleLabelQwp = createDynamicPillSprite({
      fontSize: 24,
      color: '#e9d5ff',
      bg: 'rgba(8, 13, 24, 0.86)',
      borderColor: 'rgba(192, 132, 252, 0.78)',
      paddingX: 12,
      paddingY: 7,
      scale: 0.0086,
      fontWeight: '700',
    });
    angleLabelQwp.userData.setText('Fast 45°');
    angleLabelQwp.position.set(POS_MID_X, AXIS_Y - 1.98, 0);
    angleLabelQwp.visible = false;

    stressGroup = buildStressPlasticSample();
    stressGroup.position.set(POS_MID_X, 0, 0);
    stressGroup.visible = false;

    labelStress = createTextSprite('Stress Plastic', {
      color: '#fbcfe8',
      borderColor: 'rgba(244, 114, 182, 0.65)',
      scale: 0.01,
    });
    labelStress.position.set(POS_MID_X, AXIS_Y + 2.08, 0);
    labelStress.visible = false;

    angleLabelStress = createDynamicPillSprite({
      fontSize: 24,
      color: '#fbcfe8',
      bg: 'rgba(8, 13, 24, 0.86)',
      borderColor: 'rgba(244, 114, 182, 0.78)',
      paddingX: 12,
      paddingY: 7,
      scale: 0.0086,
      fontWeight: '700',
    });
    angleLabelStress.userData.setText('Crossed 90°');
    angleLabelStress.position.set(POS_MID_X, AXIS_Y - 1.98, 0);
    angleLabelStress.visible = false;

    rootGroup.add(
      qwpGroup,
      qwpRingGroup,
      labelQwp,
      angleLabelQwp,
      stressGroup,
      labelStress,
      angleLabelStress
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
    arrowsSeg1b = buildArrowSegment(rootGroup, POS_MID_X, POS_ANALYSER_X, 15, COLOR_MID, false);
    arrowsSegOut = buildArrowSegment(rootGroup, POS_ANALYSER_X, screenFaceX - 0.12, 13, COLOR_OUT, false);

    // Sinusoidal travelling wave envelope lines
    unpolWaveY = createWaveCurve(60, COLOR_UNPOL_ARROW, 0.28);
    unpolWaveZ = createWaveCurve(60, COLOR_UNPOL, 0.24);
    waveLine1a = createWaveCurve(72, COLOR_P1, 0.55);
    waveLine1b = createWaveCurve(84, COLOR_MID, 0.55);
    waveLineOut = createWaveCurve(72, COLOR_OUT, 0.62);
    rootGroup.add(unpolWaveY, unpolWaveZ, waveLine1a, waveLine1b, waveLineOut);

    // Viewing screen beam spot + halo + alignment target ring (neutral white gradient tinted per mode)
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
      'rgba(255, 255, 255, 1.0)',
      'rgba(255, 255, 255, 0.92)',
      'rgba(255, 255, 255, 0.0)'
    );
    spotCoreMesh = new THREE.Mesh(
      new THREE.CircleGeometry(0.54, 48),
      new THREE.MeshBasicMaterial({
        color: 0x6ee7b7,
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
      'rgba(255, 255, 255, 0.85)',
      'rgba(255, 255, 255, 0.35)',
      'rgba(255, 255, 255, 0.0)'
    );
    spotHaloMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.18, 48),
      new THREE.MeshBasicMaterial({
        color: COLOR_OUT,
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
    const rawInsert =
      params.opticalInsert === 'qwp' || params.opticalInsert === 'stress'
        ? params.opticalInsert
        : 'none';
    const activeInsert = hasMiddle ? 'none' : rawInsert;

    const { I0, I1, Imid, Iout, ratio, stressOutRGB } = computeExperimentOptics(
      theta1,
      analyserAngle,
      hasMiddle,
      midAngle,
      activeInsert,
      sourceType,
      sourceAngle
    );

    const dTheta = acuteAxisDiff(analyserAngle, theta1);
    const fastDeg = mod180(theta1 + 45);

    // Badge logic matching physical states
    const outerCrossed = Math.abs(mod180(analyserAngle - theta1) - 90) < 2;
    let badge = { text: 'Transmitting', tone: 'good' };
    if (I1 < 0.005) {
      badge = { text: 'Blocked at P₁', tone: 'alert' };
    } else if (activeInsert === 'qwp') {
      badge = { text: 'Circular (λ/4) · 50% Const', tone: 'info' };
    } else if (activeInsert === 'stress') {
      if (dTheta >= 80) {
        badge = { text: 'Crossed · Stress Fringes', tone: 'warn' };
      } else if (dTheta <= 10) {
        badge = { text: 'Parallel · Complementary', tone: 'info' };
      } else {
        badge = { text: 'Birefringent Shift', tone: 'good' };
      }
    } else if (Iout < 0.005) {
      badge = { text: 'Extinction (Blocked)', tone: 'alert' };
    } else if (hasMiddle && outerCrossed && Iout > 0.02) {
      badge = { text: '3-Filter Paradox', tone: 'warn' };
    }

    // Compute normalized luminous output beam/spot color for stress birefringence mode
    let outBeamHex = COLOR_OUT;
    let spotCoreHex = 0x6ee7b7;
    let spotHaloHex = COLOR_OUT;
    if (activeInsert === 'stress' && I1 >= 0.005) {
      const maxC = Math.max(0.01, stressOutRGB.r, stressOutRGB.g, stressOutRGB.b);
      const nr = Math.min(1, 0.16 + (stressOutRGB.r / maxC) * 0.84);
      const ng = Math.min(1, 0.16 + (stressOutRGB.g / maxC) * 0.84);
      const nb = Math.min(1, 0.16 + (stressOutRGB.b / maxC) * 0.84);
      outBeamHex =
        (Math.round(nr * 255) << 16) |
        (Math.round(ng * 255) << 8) |
        Math.round(nb * 255);
      spotHaloHex = outBeamHex;
      const cr = Math.min(1, 0.42 + nr * 0.58);
      const cg = Math.min(1, 0.42 + ng * 0.58);
      const cb = Math.min(1, 0.42 + nb * 0.58);
      spotCoreHex =
        (Math.round(cr * 255) << 16) |
        (Math.round(cg * 255) << 8) |
        Math.round(cb * 255);
    }

    currentState = {
      sourceType,
      sourceAngle,
      theta1,
      midAngle,
      analyserAngle,
      hasMiddle,
      opticalInsert: activeInsert,
      I0,
      I1,
      Imid,
      Iout,
      ratio,
      badgeTone: badge.tone,
      stressOutRGB: { ...stressOutRGB, hex: outBeamHex },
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

    // Mutually exclusive middle optical element visibility at x = 0.0
    const showMidPol = hasMiddle;
    const showQwp = activeInsert === 'qwp';
    const showStress = activeInsert === 'stress';

    pMidAsset.visible = showMidPol;
    labelMid.visible = showMidPol;
    angleLabelMid.visible = showMidPol;

    if (qwpGroup) qwpGroup.visible = showQwp;
    if (labelQwp) labelQwp.visible = showQwp;
    if (angleLabelQwp) angleLabelQwp.visible = showQwp;
    if (qwpRingGroup) qwpRingGroup.visible = showQwp && I1 >= 0.002;
    if (qwpRotor) {
      // Align QWP fast axis to θ₁ + 45° matching polarizerFilter rotor convention
      qwpRotor.rotation.x = -degToRad(fastDeg);
    }

    if (stressGroup) stressGroup.visible = showStress;
    if (labelStress) labelStress.visible = showStress;
    if (angleLabelStress) angleLabelStress.visible = showStress;

    // Update angle readout pills
    angleLabelP1.userData.setText(`${theta1}°`);
    angleLabelMid.userData.setText(`${midAngle}°`);
    angleLabelAnalyser.userData.setText(`${analyserAngle}°`);
    if (angleLabelQwp && showQwp) {
      angleLabelQwp.userData.setText(`Fast ${fastDeg.toFixed(0)}°`);
    }
    if (angleLabelStress && showStress) {
      const stressLabel =
        dTheta >= 80
          ? `Crossed ${dTheta.toFixed(0)}°`
          : dTheta <= 10
            ? `Parallel ${dTheta.toFixed(0)}°`
            : `Δθ = ${dTheta.toFixed(0)}°`;
      angleLabelStress.userData.setText(stressLabel);
    }

    // Update procedural photoelastic stress texture immediately before preview draw
    if (showStress && stressFieldData && stressCtx) {
      const shimmerNm = I1 >= 0.005 ? Math.sin(lastElapsed * 1.9) * 26 : 0;
      renderStressTexture(
        stressFieldData,
        stressCtx,
        stressTexture,
        theta1,
        analyserAngle,
        I1,
        shimmerNm
      );
      lastStressShimmerTime = lastElapsed;
      if (stressMat) {
        stressMat.emissiveIntensity = I1 < 0.005 ? 0.06 : 0.94;
        stressMat.opacity = I1 < 0.005 ? 0.45 : 0.92;
      }
    }

    // Beam endpoints & intensity-scaled opacity
    const pLaser = new THREE.Vector3(laserApertureX, AXIS_Y, 0);
    const p1Pos = new THREE.Vector3(POS_P1_X, AXIS_Y, 0);
    const pMidPos = new THREE.Vector3(POS_MID_X, AXIS_Y, 0);
    const pAnalyser = new THREE.Vector3(POS_ANALYSER_X, AXIS_Y, 0);
    const pScreen = new THREE.Vector3(screenFaceX, AXIS_Y, 0);

    beam0.setEndpoints(pLaser, p1Pos, 1.0, COLOR_UNPOL);

    const p1Opacity = I1 < 0.002 ? 0 : Math.max(0.14, Math.min(0.95, Math.pow(I1 / I0, 0.45) * 0.98));
    if (showMidPol) {
      const midOpacity = Imid < 0.002 ? 0 : Math.max(0.14, Math.pow(Imid / I0, 0.55));
      beam1.setEndpoints(p1Pos, pMidPos, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pAnalyser, midOpacity, COLOR_MID);
    } else if (showQwp) {
      beam1.setEndpoints(p1Pos, pMidPos, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pAnalyser, p1Opacity, COLOR_QWP);
    } else if (showStress) {
      beam1.setEndpoints(p1Pos, pMidPos, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pAnalyser, p1Opacity * 0.94, COLOR_STRESS);
    } else {
      beam1.setEndpoints(p1Pos, pAnalyser, p1Opacity, COLOR_P1);
      beam2.setEndpoints(pMidPos, pMidPos, 0, COLOR_MID);
    }

    const outOpacity = ratio < 0.002 ? 0 : Math.max(0.14, Math.pow(ratio, 0.55));
    beamOut.setEndpoints(pAnalyser, pScreen, outOpacity, outBeamHex);

    // Update screen beam spot & target ring
    const perceptualGlow = ratio < 0.002 ? 0 : Math.min(1, Math.pow(ratio * 1.45, 0.6));
    spotCoreMesh.material.color.setHex(spotCoreHex);
    spotHaloMesh.material.color.setHex(spotHaloHex);
    spotCoreMesh.material.opacity = perceptualGlow;
    spotHaloMesh.material.opacity = perceptualGlow * 0.82;
    const spotScale = 0.75 + 0.35 * Math.sqrt(Math.max(0, ratio));
    spotCoreMesh.scale.setScalar(spotScale);
    spotHaloMesh.scale.setScalar(0.8 + 0.45 * Math.sqrt(Math.max(0, ratio)));

    spotRingMesh.material.color.setHex(
      activeInsert === 'stress' && I1 >= 0.005
        ? outBeamHex
        : activeInsert === 'qwp' && I1 >= 0.005
          ? COLOR_QWP
          : badge.tone === 'alert'
            ? 0xf87171
            : badge.tone === 'warn'
              ? 0xfbbf24
              : 0x34d399
    );
    spotRingMesh.material.opacity = ratio < 0.005 ? 0.58 : 0.28;

    drawIntensityGauge(ratio, badge.tone, I1 / I0);

    // Update HUD readouts, zoomed photoelastic preview, and High School Lab Graph
    if (uiBridge) {
      // Zoomed Photoelastic Stress View (shown ONLY when Stress Plastic is active)
      if (typeof uiBridge.setImagePreview === 'function') {
        if (showStress) {
          let prevBadge;
          let prevTone = '';
          let prevCaption;
          if (I1 < 0.005) {
            prevBadge = 'Blocked at P₁';
            prevTone = 'real';
            prevCaption =
              'No polarised light enters the plastic (θ₁ ⊥ θ₀) — rotate P₁ or change source.';
          } else if (dTheta >= 80) {
            prevBadge = 'Crossed · Vivid Fringes';
            prevTone = 'virtual';
            prevCaption =
              'Crossed polarisers (Δθ ≈ 90°) isolate rainbow birefringence fringes — brightest at the curved U-jaw corners!';
          } else if (dTheta <= 10) {
            prevBadge = 'Parallel · Complementary';
            prevTone = '';
            prevCaption =
              'Parallel polarisers (Δθ ≈ 0°) invert every stress fringe into its exact complementary color on a bright field!';
          } else {
            prevBadge = `Shifting · Δθ=${dTheta.toFixed(0)}°`;
            prevTone = 'infinity';
            prevCaption =
              'Rotating Analyser θ₂ morphs interference colors smoothly between dark-field and complementary bright-field!';
          }

          uiBridge.setImagePreview({
            title: 'Photoelastic Stress View',
            badge: prevBadge,
            badgeTone: prevTone,
            caption: prevCaption,
            draw: (ctx, w, h) => drawPhotoelasticPreview(ctx, w, h, currentState),
          });
        } else {
          uiBridge.setImagePreview(null);
        }
      }

      let formulaLatex;
      let formulaText;
      if (showQwp) {
        if (sourceType === 'linear') {
          formulaLatex =
            'I_1 = I_0 \\cos^2(\\theta_1 - \\theta_0),\\; \\text{Linear} \\xrightarrow{\\lambda/4} \\text{Circular},\\; I_{\\text{out}} = \\tfrac{1}{2} I_1';
          formulaText = 'I₁ = I₀ cos²(θ₁ − θ₀),  Linear —(λ/4)→ Circular,  I_out = ½ I₁ (constant)';
        } else {
          formulaLatex =
            'I_1 = \\tfrac{1}{2} I_0,\\; \\text{Linear} \\xrightarrow{\\lambda/4} \\text{Circular},\\; I_{\\text{out}} = \\tfrac{1}{2} I_1 = \\tfrac{1}{4} I_0';
          formulaText = 'I₁ = ½ I₀,  Linear —(λ/4)→ Circular,  I_out = ½ I₁ = ¼ I₀ (constant)';
        }
      } else if (showStress) {
        formulaLatex =
          '\\delta(\\lambda) = \\frac{2\\pi\\, C\\, t\\, (\\sigma_1 - \\sigma_2)}{\\lambda},\\; I_{\\perp}(\\lambda) = I_1 \\sin^2(2\\alpha)\\sin^2\\!\\left(\\frac{\\delta}{2}\\right)';
        formulaText =
          'δ(λ) = 2π C t (σ₁ − σ₂) / λ,  I_⊥(λ) = I₁ sin²(2α) sin²(δ/2)  [I_∥ = I₁ − I_⊥]';
      } else if (sourceType === 'linear') {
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

      if (showMidPol) {
        metrics.push({
          label: 'I_mid',
          value: `${(Imid * 100).toFixed(1)}%`,
          tone: Imid < 0.005 ? 'rose' : 'amber',
        });
      } else if (showQwp) {
        metrics.push({
          label: 'λ/4 Fast Axis',
          value: `${fastDeg.toFixed(0)}° (θ₁+45°)`,
          tone: 'accent',
        });
      } else if (showStress) {
        metrics.push({
          label: 'Polariscope',
          value: dTheta >= 80 ? 'Crossed (⊥)' : dTheta <= 10 ? 'Parallel (∥)' : `Oblique (${dTheta.toFixed(0)}°)`,
          tone: dTheta >= 80 ? 'amber' : 'accent',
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

      metrics.push({
        label: hasMiddle ? 'θ₂ − θ₁ (outer)' : 'Δθ (|θ₂ − θ₁|)',
        value: `${dTheta.toFixed(0)}°`,
      });

      let note;
      if (I1 < 0.005) {
        note = `Linearly polarised light (θ₀ = ${sourceAngle}°) is perpendicular to P₁ (θ₁ = ${theta1}°), so the beam is blocked before reaching later elements.`;
      } else if (showQwp) {
        note = `The λ/4 wave plate (fast axis ${fastDeg.toFixed(0)}° = θ₁ + 45°) retards one component by 90°, turning linear light into a rotating circular helix. Every Analyser angle θ₂ transmits a constant 50% of I₁ (${(ratio * 100).toFixed(1)}% of I₀)!`;
      } else if (showStress) {
        note =
          dTheta >= 80
            ? 'Internal mechanical stress makes acrylic birefringent: different wavelengths acquire different phase lags δ(λ), lighting up the curved U-jaw stress corners in vivid magenta, cyan, and gold between crossed polarisers!'
            : dTheta <= 10
              ? 'With parallel polarisers (Δθ ≈ 0°), constructive and destructive wavelengths swap (I_∥ = I₁ − I_⊥), shifting every stress fringe to its exact complementary color on a bright field!'
              : `Rotating Analyser θ₂ smoothly morphs the photoelastic interference colors between dark-field crossed (90°) and complementary parallel (0°) fringes.`;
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
        const showBaseline = hasMiddle || showQwp || showStress;
        const curvePoints = [];
        const baselinePoints = [];
        for (let deg = 0; deg <= 180; deg += 1) {
          const res = computeExperimentOptics(
            theta1,
            deg,
            hasMiddle,
            midAngle,
            activeInsert,
            sourceType,
            sourceAngle
          );
          curvePoints.push({ x: deg, y: res.ratio * 100 });
          if (showBaseline) {
            const base = malusLawExtended(theta1, deg, false, midAngle, sourceType, sourceAngle);
            baselinePoints.push({ x: deg, y: base.ratio * 100 });
          }
        }

        const series = [];
        if (showBaseline) {
          series.push({
            points: baselinePoints,
            color: 'rgba(148, 163, 184, 0.45)',
            width: 1.4,
            dash: [4, 4],
          });
        }

        const primaryColor = showQwp ? '#c084fc' : showStress ? '#f472b6' : '#34d399';
        const primaryFill = showQwp
          ? 'rgba(192, 132, 252, 0.16)'
          : showStress
            ? 'rgba(244, 114, 182, 0.15)'
            : 'rgba(52, 211, 153, 0.14)';

        series.push({
          points: curvePoints,
          color: primaryColor,
          width: 2.3,
          fill: primaryFill,
        });

        const markerColor =
          showQwp && I1 >= 0.005
            ? '#e879f9'
            : showStress && I1 >= 0.005
              ? '#f472b6'
              : badge.tone === 'alert'
                ? '#f87171'
                : badge.tone === 'warn'
                  ? '#fbbf24'
                  : '#34d399';

        const srcSubtitle =
          sourceType === 'linear'
            ? `Linear θ₀=${sourceAngle}° · P₁=${theta1}°`
            : sourceType === 'circular'
              ? `Circular · P₁=${theta1}°`
              : `Unpolarised · P₁=${theta1}°`;

        const graphTitle = showQwp
          ? "Malus's Law · λ/4 Circular"
          : showStress
            ? 'Photoelastic Transmission'
            : "Malus's Law Curve";

        const graphSubtitle = showMidPol
          ? `${srcSubtitle} · P_mid=${midAngle}°`
          : showQwp
            ? `${srcSubtitle} · λ/4 Fast=${fastDeg.toFixed(0)}° (Flat 0.5 I₁)`
            : showStress
              ? `${srcSubtitle} · Stress Birefringence (Γ=${STRESS_BEAM_GAMMA_NM}nm)`
              : srcSubtitle;

        uiBridge.setGraph({
          title: graphTitle,
          subtitle: graphSubtitle,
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
          badgeText: showQwp
            ? `θ₂=${analyserAngle}° → ${(ratio * 100).toFixed(1)}% (Const)`
            : `θ₂=${analyserAngle}° → ${(ratio * 100).toFixed(1)}%`,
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
      opticalInsert,
      I0,
      I1,
      Imid,
      Iout,
      stressOutRGB,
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

    // ── Segment 1a: P₁ -> Middle (x = 0.0), linearly polarised at theta1 ──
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

    // ── Segment 1b / 2: Middle (x = 0.0) -> Analyser ──
    if (!hasMiddle && opticalInsert === 'qwp') {
      // Live 3D rotating circular-polarisation helix generated by λ/4 wave plate!
      if (I1 < 0.002) {
        for (let i = 0; i < arrowsSeg1b.length; i += 1) arrowsSeg1b[i].visible = false;
        waveLine1b.visible = false;
        if (qwpRingGroup) qwpRingGroup.visible = false;
      } else {
        const ampCirc = amp1 * 0.86;
        const phaseOffset = rad1 - Math.PI * 0.5;
        const qwpOpacity = Math.max(0.55, Math.min(0.96, 0.4 + Math.sqrt(I1 / I0)));
        for (let i = 0; i < arrowsSeg1b.length; i += 1) {
          const arrow = arrowsSeg1b[i];
          const phase = WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed + phaseOffset;
          updateArrowVisual(arrow, phase, ampCirc, qwpOpacity, COLOR_QWP);
        }
        updateHelixWaveCurve(
          waveLine1b,
          POS_MID_X,
          POS_ANALYSER_X,
          ampCirc,
          elapsed,
          COLOR_QWP,
          0.86,
          phaseOffset
        );

        // Sync circular orbit trace ring + tip dot at midpoint x = 1.9
        if (qwpRingGroup && qwpOrbitDot && qwpOrbitRadiusLine) {
          qwpRingGroup.visible = true;
          const phaseRing = WAVE_K * qwpRingGroup.position.x - WAVE_OMEGA * elapsed + phaseOffset;
          const ry = ampCirc * Math.cos(phaseRing);
          const rz = -ampCirc * Math.sin(phaseRing);
          if (qwpRingGroup.userData.ringLine) {
            qwpRingGroup.userData.ringLine.scale.set(1, ampCirc, ampCirc);
          }
          qwpOrbitDot.position.set(0, ry, rz);
          const rPos = qwpOrbitRadiusLine.geometry.attributes.position;
          rPos.setXYZ(1, 0, ry, rz);
          rPos.needsUpdate = true;
        }
      }
    } else if (!hasMiddle && opticalInsert === 'stress') {
      if (qwpRingGroup) qwpRingGroup.visible = false;
      // Birefringent elliptically polarised wave leaving the stressed acrylic specimen
      if (I1 < 0.002) {
        for (let i = 0; i < arrowsSeg1b.length; i += 1) arrowsSeg1b[i].visible = false;
        waveLine1b.visible = false;
      } else {
        const alphaRad = degToRad(STRESS_BEAM_ALPHA_DEG);
        const stressOpacity = Math.max(0.52, Math.min(0.95, 0.38 + Math.sqrt(I1 / I0)));
        for (let i = 0; i < arrowsSeg1b.length; i += 1) {
          const arrow = arrowsSeg1b[i];
          const { ey, ez } = evalEllipticalField(
            arrow.userData.x,
            elapsed,
            amp1,
            rad1,
            alphaRad,
            STRESS_BEAM_DELTA_RAD
          );
          const mag = Math.hypot(ey, ez);
          const angle = Math.atan2(-ez, ey);
          updateArrowVisual(arrow, angle, mag, stressOpacity, COLOR_STRESS);
        }
        updateEllipticalWaveCurve(
          waveLine1b,
          POS_MID_X,
          POS_ANALYSER_X,
          amp1,
          rad1,
          alphaRad,
          STRESS_BEAM_DELTA_RAD,
          elapsed,
          COLOR_STRESS,
          0.74
        );

        // Subtle live photoelastic shimmer on the 3D acrylic U-wrench (~18 Hz)
        if (stressFieldData && stressCtx && Math.abs(elapsed - lastStressShimmerTime) >= 0.055) {
          lastStressShimmerTime = elapsed;
          const shimmerNm = Math.sin(elapsed * 1.9) * 26;
          renderStressTexture(
            stressFieldData,
            stressCtx,
            stressTexture,
            theta1,
            analyserAngle,
            I1,
            shimmerNm
          );
        }
        if (stressRimMat) {
          stressRimMat.opacity = 0.36 + 0.1 * Math.sin(elapsed * 2.4);
        }
      }
    } else {
      if (qwpRingGroup) qwpRingGroup.visible = false;
      // Standard 2-polariser continuation or 3-polariser middle section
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
    }

    // ── Final Segment: Analyser -> Screen (I_out) ──
    const finalHex = !hasMiddle && opticalInsert === 'stress' ? stressOutRGB.hex : COLOR_OUT;
    if (Iout < 0.002) {
      for (let i = 0; i < arrowsSegOut.length; i += 1) arrowsSegOut[i].visible = false;
      waveLineOut.visible = false;
    } else {
      const ampOut = MAX_WAVE_AMP * Math.sqrt(Iout / I0);
      const outOpacity = Math.max(0.45, Math.min(0.96, 0.35 + Math.sqrt(Iout / I0)));
      for (let i = 0; i < arrowsSegOut.length; i += 1) {
        const arrow = arrowsSegOut[i];
        const val = ampOut * Math.sin(WAVE_K * arrow.userData.x - WAVE_OMEGA * elapsed);
        updateArrowVisual(arrow, radOut, val, outOpacity, finalHex);
      }
      updateWaveCurve(waveLineOut, POS_ANALYSER_X, screenFaceX - 0.05, ampOut, radOut, elapsed, 0, finalHex, 0.64);
    }
  },

  dispose(scene) {
    if (uiBridge && typeof uiBridge.setImagePreview === 'function') {
      uiBridge.setImagePreview(null);
    }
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
    qwpGroup = null;
    qwpRotor = null;
    qwpRingGroup = null;
    qwpOrbitDot = null;
    qwpOrbitRadiusLine = null;
    stressGroup = null;
    stressMat = null;
    stressRimMat = null;
    stressCanvas = null;
    stressCtx = null;
    stressTexture = null;
    stressFieldData = null;
    stressContours = null;
    lastStressShimmerTime = -1;
    labelSource = null;
    labelMid = null;
    labelQwp = null;
    labelStress = null;
    angleLabelP1 = null;
    angleLabelMid = null;
    angleLabelQwp = null;
    angleLabelStress = null;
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
