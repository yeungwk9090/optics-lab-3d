import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  doubleSlitIntensity,
  singleSlitEnvelope,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const LASER_X = -8.0;
const SLIT_X = -3.2;
const SCREEN_WIDTH = 7.4;
const SCREEN_HEIGHT = 3.8;
const SCREEN_HALF_W = SCREEN_WIDTH / 2;
const Y_PHYS_MAX = 0.025; // ±25 mm physical half-span (50 mm total screen width)

const GRAPH_OFFSET_X = 0.35;
const GRAPH_DEPTH_X = 2.0;
const GRAPH_SAMPLES = 361;

const SLIT_CANVAS_W = 512;
const SLIT_CANVAS_H = 464;
const SCREEN_CANVAS_W = 1024;
const SCREEN_CANVAS_H = 512;

const LAB_GRAPH_SAMPLES = 241;
const WHITE_REF_NM = 550;
const WHITE_BEAM_HEX = 0xf8fafc;
const WHITE_BEAM_RGB = {
  r: 248 / 255,
  g: 250 / 255,
  b: 252 / 255,
  r255: 248,
  g255: 250,
  b255: 252,
  hex: WHITE_BEAM_HEX,
  hexString: '#f8fafc',
  css: 'rgb(248, 250, 252)',
};

const WHITE_SAMPLES = whiteLightSamples(25, 390, 690);
const WHITE_SUM_R = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.r, 0) || 1;
const WHITE_SUM_G = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.g, 0) || 1;
const WHITE_SUM_B = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.b, 0) || 1;

const ICON_SVG = `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 9h3.5"/>
  <path d="M6.5 2.5v4.3M6.5 8.1v1.8M6.5 11.2v4.3"/>
  <path d="M6.5 7.45L14 4M6.5 10.55L14 14" opacity="0.55"/>
  <path d="M14.5 2.5v13"/>
  <path d="M16 5.2v.6M16 8.5v1M16 12.2v.6" stroke-width="2"/>
</svg>`;

let root = null;
let uiRef = null;

// Hardware references
let laserObj = null;
let slitObj = null;
let screenObj = null;

// Dynamic textures & canvases
let slitCanvas = null;
let slitCtx = null;
let slitTex = null;

let screenCanvas = null;
let screenCtx = null;
let screenTex = null;

// Optical rays & fan references
let incidentBeam = null;
let incidentGlow = null;
let fanMesh = null;
let fanSpectrumTex = null;
let lastFanIsWhite = null;
let rayPairs = []; // rays from upper/lower slit to screen orders
let centerAxisRay = null;
let dimLineD = null;
let dimTickSlit = null;
let dimTickScreen = null;
let dimLabelD = null;

// Intensity graph references (in XZ plane just behind screen)
let graphGroup = null;
let graphCurveLine = null;
let graphCurveRibbon = null;
let graphFillMesh = null;
let graphEnvelopeLine = null;
let graphBaseLine = null;
let graphCenterLine = null;
let probeGraphDot = null;
let probeGraphConnector = null;

// Surrounding immersion medium tank / glass bath (visible when nMedium > 1.02)
let mediumTankGroup = null;
let mediumVolumeMesh = null;
let mediumEdgesLine = null;
let mediumTopMesh = null;
let mediumLabel = null;

// Interactive Screen Point Probe P + Path-Difference Rays + 3D Drag Handle
let probeGroup = null;
let probeHaloRing = null;
let probeTopRing = null;
let probeDragMesh = null;
let probeLabel = null;
let probeRay1Dash = null;
let probeRay1Glow = null;
let probeRay2Dash = null;
let probeRay2Glow = null;
let labelS1 = null;
let labelS2 = null;

// Live Wave Superposition preview state (for smooth 60fps canvas animation in tick)
let previewCanvasCtx = null;
let previewCanvasW = 220;
let previewCanvasH = 170;
let lastProbeState = null;
let lastShowProbe = true;
let waveAnimPhase = 0;

// Floating labels
let labelLaser = null;
let labelSlit = null;
let labelScreen = null;
let labelGraph = null;

// Geometry & color helpers for zero-allocation updates
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _coolTint = new THREE.Color(0x38bdf8);
const _warmTint = new THREE.Color(0xfb923c);
const _upperRayColor = new THREE.Color();
const _lowerRayColor = new THREE.Color();
const _waterColor = new THREE.Color(0x22d3ee);
const _glassColor = new THREE.Color(0x818cf8);
const _bathColor = new THREE.Color();

/**
 * Create a reusable floating canvas-sprite pill whose text & styling can be updated
 * cleanly without allocating or leaking new textures during live slider/probe drags.
 */
function createDynamicPillSprite(initialText, options = {}) {
  const opts = {
    fontSize: options.fontSize ?? 28,
    color: options.color ?? '#e2e8f0',
    bg: options.bg ?? 'rgba(8, 13, 24, 0.84)',
    borderColor: options.borderColor ?? 'rgba(148, 163, 184, 0.42)',
    paddingX: options.paddingX ?? 14,
    paddingY: options.paddingY ?? 8,
    scale: options.scale ?? 0.0095,
    fontWeight: options.fontWeight ?? '600',
  };

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 26;

  let lastKey = '';
  const setText = (text, overrides = null) => {
    const color = overrides?.color ?? opts.color;
    const bg = overrides?.bg ?? opts.bg;
    const borderColor = overrides?.borderColor ?? opts.borderColor;
    const key = `${text}|${color}|${bg}|${borderColor}`;
    if (key === lastKey) return;
    lastKey = key;

    const font = `${opts.fontWeight} ${opts.fontSize}px 'JetBrains Mono', 'Noto Sans TC', 'Noto Sans SC', monospace`;
    ctx.font = font;
    const metrics = ctx.measureText(text);
    const w = Math.max(8, Math.ceil(metrics.width + opts.paddingX * 2));
    const h = Math.max(8, Math.ceil(opts.fontSize + opts.paddingY * 2));

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    } else {
      ctx.clearRect(0, 0, w, h);
    }

    const r = Math.min(12, h / 2);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.fill();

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

    texture.needsUpdate = true;
    sprite.scale.set(w * opts.scale, h * opts.scale, 1);
  };

  sprite.userData.setText = setText;
  setText(initialText);
  return sprite;
}

/**
 * Draw the live Wave Superposition oscilloscope preview (Wave 1 cyan, Wave 2 amber
 * shifted by Δφ, and Resultant Wave E₁ + E₂ emerald/white).
 */
function drawWaveSuperposition(ctx, w, h, state, phase = 0) {
  if (!ctx || !state) return;
  const {
    deltaPhi,
    absCycles,
    isIncoherent,
    isWhite,
    isConstructive,
    isDestructive,
    intensityP,
    envP,
    showEnvelope,
  } = state;

  // Deep matte lab oscilloscope backdrop
  ctx.fillStyle = '#050912';
  ctx.fillRect(0, 0, w, h);

  const padL = 8;
  const padR = 8;
  const plotW = w - padL - padR;

  // Band 1: E1 (cyan) & E2 (amber); Band 2: Resultant E1 + E2 (emerald/white)
  const yMid1 = 52;
  const amp1 = 21;
  const yDiv = 84;
  const yMid2 = 121;
  const amp2 = 12.2; // ±2A reaches ±24.4 px cleanly inside Band 2

  // Subtle vertical phase grid (2.5 full wave cycles across plotW)
  const cyclesShown = 2.5;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  for (let i = 1; i < 5; i += 1) {
    const gx = padL + (i / 5) * plotW;
    ctx.beginPath();
    ctx.moveTo(gx, 21);
    ctx.lineTo(gx, 151);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Horizontal zero axes
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, yMid1);
  ctx.lineTo(w - padR, yMid1);
  ctx.moveTo(padL, yMid2);
  ctx.lineTo(w - padR, yMid2);
  ctx.stroke();

  // Divider between component waves and resultant wave
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.34)';
  ctx.beginPath();
  ctx.moveTo(padL, yDiv);
  ctx.lineTo(w - padR, yDiv);
  ctx.stroke();

  // Subtle ±2A dashed guide rails in Resultant band
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.18)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, yMid2 - 2 * amp2);
  ctx.lineTo(w - padR, yMid2 - 2 * amp2);
  ctx.moveTo(padL, yMid2 + 2 * amp2);
  ctx.lineTo(w - padR, yMid2 + 2 * amp2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Top legend bar (E1 cyan · E2 amber · Δφ readout)
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(padL, 7, 7, 3);
  ctx.fillText('E₁(S₁)', padL + 10, 9);

  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(padL + 52, 7, 7, 3);
  ctx.fillText('E₂(S₂)', padL + 62, 9);

  ctx.textAlign = 'right';
  if (isIncoherent) {
    ctx.fillStyle = '#fde68a';
    ctx.fillText('Δφ(t) random', w - padR, 9);
  } else {
    const phiPi = Math.abs(deltaPhi / Math.PI);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`Δφ=${phiPi.toFixed(2)}π`, w - padR, 9);
  }

  // Band 2 micro-labels
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.fillStyle = '#6ee7b7';
  ctx.fillText('E₁+E₂', padL + 1, yDiv + 8);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
  ctx.fillText(`I/I₀=${Math.round(Math.max(0, Math.min(1, intensityP)) * 100)}%`, w - padR, yDiv + 8);

  const steps = 110;
  const kSpan = cyclesShown * Math.PI * 2;

  // Draw Wave 1 (cyan) in Band 1
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.75;
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const px = padL + u * plotW;
    const py = yMid1 - amp1 * Math.sin(u * kSpan - phase);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  if (isIncoherent) {
    // Draw drifting uncoupled ghost phases for E2 so random Δφ(t) is unmistakable
    const ghostOffsets = [0.6, 2.2, 4.1];
    for (let g = 0; g < ghostOffsets.length; g += 1) {
      const randShift = ghostOffsets[g] + Math.sin(phase * 1.7 + g * 2.1) * 1.9;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= steps; i += 1) {
        const u = i / steps;
        const px = padL + u * plotW;
        const py = yMid1 - amp1 * Math.sin(u * kSpan - phase - randShift);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    const jitterShift = Math.sin(phase * 2.9) * 2.8 + Math.cos(phase * 1.3) * 1.7;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const px = padL + u * plotW;
      const py = yMid1 - amp1 * Math.sin(u * kSpan - phase - jitterShift);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Resultant band: fluctuating ghost + steady dashed incoherent RMS envelope (I1 + I2)
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const px = padL + u * plotW;
      const e1 = Math.sin(u * kSpan - phase);
      const e2 = Math.sin(u * kSpan - phase - jitterShift);
      const py = yMid2 - amp2 * (e1 + e2);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const rmsBand = amp2 * Math.SQRT2 * Math.sqrt(Math.max(0.05, intensityP));
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, yMid2 - rmsBand);
    ctx.lineTo(w - padR, yMid2 - rmsBand);
    ctx.moveTo(padL, yMid2 + rmsBand);
    ctx.lineTo(w - padR, yMid2 + rmsBand);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Draw Wave 2 (amber, shifted by Δφ) in Band 1
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const px = padL + u * plotW;
      const py = yMid1 - amp1 * Math.sin(u * kSpan - phase - deltaPhi);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Draw Resultant Wave E1 + E2 (emerald fill + emerald glow + bright white core)
    ctx.beginPath();
    ctx.moveTo(padL, yMid2);
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const px = padL + u * plotW;
      const eRes = Math.sin(u * kSpan - phase) + Math.sin(u * kSpan - phase - deltaPhi);
      ctx.lineTo(px, yMid2 - amp2 * eRes);
    }
    ctx.lineTo(w - padR, yMid2);
    ctx.closePath();
    ctx.fillStyle = isDestructive
      ? 'rgba(251, 146, 60, 0.16)'
      : 'rgba(52, 211, 153, 0.22)';
    ctx.fill();

    // Emerald glow halo
    ctx.strokeStyle = isDestructive ? '#fb923c' : '#34d399';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const u = i / steps;
      const px = padL + u * plotW;
      const eRes = Math.sin(u * kSpan - phase) + Math.sin(u * kSpan - phase - deltaPhi);
      const py = yMid2 - amp2 * eRes;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Crisp white-emerald core
    ctx.strokeStyle = isDestructive ? '#ffedd5' : '#ecfdf5';
    ctx.lineWidth = 1.45;
    ctx.stroke();

    if (isDestructive) {
      ctx.font = "700 9px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fdba74';
      ctx.fillText('CANCELLED (E₁ + E₂ ≈ 0)', w / 2, yMid2 - 11);
    } else if (showEnvelope && envP < 0.04) {
      ctx.font = "700 8.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde68a';
      ctx.fillText('Diffraction Envelope Min!', w / 2, yMid2 - 14);
    }
  }

  // Bottom status bar showing Δs / λ_n verdict
  ctx.fillStyle = 'rgba(10, 16, 28, 0.94)';
  ctx.fillRect(0, h - 18, w, 18);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h - 18);
  ctx.lineTo(w, h - 18);
  ctx.stroke();

  ctx.font = "700 9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (isIncoherent) {
    ctx.fillStyle = '#fde68a';
    ctx.fillText('Incoherent → Avg I₁ + I₂', w / 2, h - 9);
  } else {
    const lamTag = isWhite ? 'λ₅₅₀/n' : 'λ_n';
    const verdict = isConstructive
      ? 'Constructive!'
      : isDestructive
        ? 'Destructive!'
        : 'Partial';
    ctx.fillStyle = isConstructive ? '#6ee7b7' : isDestructive ? '#fb923c' : '#7dd3fc';
    ctx.fillText(`${absCycles.toFixed(2)} ${lamTag} → ${verdict}`, w / 2, h - 9);
  }
}

/**
 * Create a ribbon (triangle-strip style quad mesh) along a 2D curve in the XZ plane
 * so the live I(y) curve stays crisp and readable even when WebGL linewidth is capped at 1px.
 */
function createCurveRibbon(sampleCount, halfWidth, color, opacity = 0.95) {
  const vertCount = sampleCount * 2;
  const positions = new Float32Array(vertCount * 3);
  const indices = new Uint16Array((sampleCount - 1) * 6);
  for (let i = 0; i < sampleCount - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const o = i * 6;
    indices[o] = a;
    indices[o + 1] = b;
    indices[o + 2] = c;
    indices[o + 3] = b;
    indices[o + 4] = d;
    indices[o + 5] = c;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.userData.halfWidth = halfWidth;
  mesh.renderOrder = 14;
  return mesh;
}

/**
 * Update a ribbon mesh from parallel arrays of (x, z) coordinates in the XZ plane at height y.
 */
function updateCurveRibbon(ribbon, xs, zs, y) {
  const n = xs.length;
  const hw = ribbon.userData.halfWidth || 0.025;
  const pos = ribbon.geometry.attributes.position.array;
  for (let i = 0; i < n; i += 1) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(n - 1, i + 1);
    const tx = xs[iNext] - xs[iPrev];
    const tz = zs[iNext] - zs[iPrev];
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const base = i * 6;
    pos[base] = xs[i] + nx * hw;
    pos[base + 1] = y;
    pos[base + 2] = zs[i] + nz * hw;
    pos[base + 3] = xs[i] - nx * hw;
    pos[base + 4] = y;
    pos[base + 5] = zs[i] - nz * hw;
  }
  ribbon.geometry.attributes.position.needsUpdate = true;
}

/**
 * Exact incoherent double-slit intensity for two independent slits at ±d/2.
 * Each slit contributes its own single-slit diffraction pattern; the interference
 * cross-term <2 sqrt(I1 I2) cos(Δφ)> averages to 0.
 */
function incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, lambdaMeters) {
  const halfD = dMeters * 0.5;
  const dy1 = yPhys - halfD;
  const dy2 = yPhys + halfD;
  const sinTheta1 = dy1 / Math.hypot(dy1, D);
  const sinTheta2 = dy2 / Math.hypot(dy2, D);
  return 0.5 * (
    singleSlitEnvelope(sinTheta1, aMeters, lambdaMeters) +
    singleSlitEnvelope(sinTheta2, aMeters, lambdaMeters)
  );
}

/**
 * Integrate normalized RGB + perceptual luminance across 25 visible spectral samples (390-690 nm).
 * In a medium of refractive index n, each sample wavelength shrinks to λ_n = λ₀ / n while its
 * perceptual frequency/color stays unchanged (s.rgb). Per-channel normalization guarantees m = 0
 * (where I = 1 for all λ) renders as pure white.
 */
function sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent = false, nMedium = 1.0) {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  const invN = 1 / Math.max(1.0, nMedium);
  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const s = WHITE_SAMPLES[i];
    const lamM = s.nm * 1e-9 * invN;
    const I = isIncoherent
      ? incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, lamM)
      : doubleSlitIntensity(sinTheta, dMeters, aMeters, lamM, showEnvelope);
    accR += s.rgb.r * I;
    accG += s.rgb.g * I;
    accB += s.rgb.b * I;
  }
  const r = Math.max(0, Math.min(1, accR / WHITE_SUM_R));
  const g = Math.max(0, Math.min(1, accG / WHITE_SUM_G));
  const b = Math.max(0, Math.min(1, accB / WHITE_SUM_B));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { r, g, b, lum };
}

/**
 * Create a warm white-to-spectrum wash CanvasTexture for the diverging wave fan in white-light mode.
 */
function createWhiteFanTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(128, 128);
  const data = img.data;

  for (let py = 0; py < 128; py += 1) {
    // Symmetric |v| from 0 (center axis, warm white) to 1 (outer fan edges, red)
    const vAbs = Math.abs((py / 127) * 2 - 1);
    const edgeNm = 390 + Math.min(1, Math.max(0, (vAbs - 0.14) / 0.86)) * 300;
    const specRgb = wavelengthToRGB(edgeNm);

    for (let px = 0; px < 128; px += 1) {
      const u = px / 127; // 0 = near slit, 1 = near screen
      // Blend from pure warm white near slit/center to soft spectrum tint further along fan
      const specMix = Math.min(1, u * 1.15) * Math.min(1, Math.max(0, (vAbs - 0.12) / 0.65));
      const r = 0.98 * (1 - specMix) + specRgb.r * specMix;
      const g = 0.97 * (1 - specMix) + specRgb.g * specMix;
      const b = 0.95 * (1 - specMix) + specRgb.b * specMix;
      const falloff = (1 - u * 0.22) * (1 - Math.pow(vAbs, 3.2) * 0.45);
      const idx = (py * 128 + px) * 4;
      data[idx] = Math.round(Math.min(1, r) * 255);
      data[idx + 1] = Math.round(Math.min(1, g) * 255);
      data[idx + 2] = Math.round(Math.min(1, b) * 255);
      data[idx + 3] = Math.round(Math.min(1, Math.max(0, falloff)) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Draw the glowing translucent double-slit plate backing + live slit openings.
 */
function drawSlitDecal(dMm, aMm, rgb, isIncoherent = false) {
  if (!slitCtx || !slitTex) return;
  const ctx = slitCtx;
  const w = SLIT_CANVAS_W;
  const h = SLIT_CANVAS_H;

  // Matte anodized black barrier plate
  ctx.fillStyle = '#0c1220';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed texture lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle recessed mounting window outline
  const winPadX = w * 0.14;
  const winPadY = h * 0.16;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(winPadX, winPadY, w - winPadX * 2, h - winPadY * 2);

  // Faint illuminated laser spot halo across the slit window (coherent only;
  // incoherent sources illuminate each slit independently without shared wavefront glow)
  if (!isIncoherent) {
    const spotGrad = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.36);
    spotGrad.addColorStop(0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.22)`);
    spotGrad.addColorStop(0.55, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.06)`);
    spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spotGrad;
    ctx.fillRect(winPadX, winPadY, w - winPadX * 2, h - winPadY * 2);
  }

  // Map d (0.05–0.50 mm) and a (0.01–0.10 mm) onto crisp visible slit openings
  const dPx = (dMm / 0.5) * (w * 0.54);
  const aPx = Math.max(4, (aMm / 0.1) * (w * 0.085));
  const slitH = h * 0.56;
  const slitTop = (h - slitH) / 2;

  for (const sign of [-1, 1]) {
    const cx = w / 2 + sign * (dPx / 2);
    // Subtle independent cool/warm halo cue when incoherent so the two emitters read as uncoupled
    const haloR = isIncoherent ? Math.round(rgb.r255 * 0.6 + (sign < 0 ? 56 : 251) * 0.4) : rgb.r255;
    const haloG = isIncoherent ? Math.round(rgb.g255 * 0.6 + (sign < 0 ? 189 : 146) * 0.4) : rgb.g255;
    const haloB = isIncoherent ? Math.round(rgb.b255 * 0.6 + (sign < 0 ? 248 : 60) * 0.4) : rgb.b255;

    // Soft additive laser glow around slit edges
    const glow = ctx.createLinearGradient(cx - aPx * 1.9, 0, cx + aPx * 1.9, 0);
    glow.addColorStop(0, 'rgba(0,0,0,0)');
    glow.addColorStop(0.32, `rgba(${haloR}, ${haloG}, ${haloB}, ${isIncoherent ? 0.36 : 0.45})`);
    glow.addColorStop(0.5, `rgba(${Math.min(255, haloR + 90)}, ${Math.min(255, haloG + 90)}, ${Math.min(255, haloB + 90)}, 0.92)`);
    glow.addColorStop(0.68, `rgba(${haloR}, ${haloG}, ${haloB}, ${isIncoherent ? 0.36 : 0.45})`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - aPx * 1.9, slitTop - 10, aPx * 3.8, slitH + 20);

    // Crisp bright laser slit aperture core
    ctx.fillStyle = isIncoherent ? `rgb(${haloR}, ${haloG}, ${haloB})` : rgb.css;
    ctx.fillRect(cx - aPx / 2, slitTop, aPx, slitH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    const coreW = Math.max(2, aPx * 0.48);
    ctx.fillRect(cx - coreW / 2, slitTop + 2, coreW, slitH - 4);

    // Thin edge outline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - aPx / 2, slitTop, aPx, slitH);
  }

  // Subtle d-separation tick indicator below slits
  const indY = slitTop + slitH + 34;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - dPx / 2, indY);
  ctx.lineTo(w / 2 + dPx / 2, indY);
  ctx.moveTo(w / 2 - dPx / 2, indY - 8);
  ctx.lineTo(w / 2 - dPx / 2, indY + 8);
  ctx.moveTo(w / 2 + dPx / 2, indY - 8);
  ctx.lineTo(w / 2 + dPx / 2, indY + 8);
  ctx.stroke();

  ctx.fillStyle = isIncoherent ? '#fde68a' : '#cbd5e1';
  ctx.font = "600 22px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(isIncoherent ? `d=${dMm.toFixed(2)}mm · Δφ rand` : `d=${dMm.toFixed(2)}mm`, w / 2, indY + 12);

  slitTex.needsUpdate = true;
}

/**
 * Render the 1024x512 crisp interference fringe pattern (or smooth incoherent sum)
 * and bottom mm scale on the 3D viewing screen.
 */
function drawViewingScreen(params, rgb, isWhite, isIncoherent, nMedium) {
  if (!screenCtx || !screenTex) return;
  const { wavelength, d, a, D, showEnvelope } = params;
  const ctx = screenCtx;
  const w = SCREEN_CANVAS_W;
  const h = SCREEN_CANVAS_H;

  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const lambdaEffMeters = (wavelength * 1e-9) / nMedium;

  // Fill background deep matte black-blue
  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, w, h);

  // Subtle dark border framing the active band
  const bandTop = Math.round(h * 0.08);
  const bandH = Math.round(h * 0.74);

  // Draw vertical fringe columns via ImageData for ultra-sharp smooth fringes
  const imgData = ctx.createImageData(w, bandH);
  const data = imgData.data;

  // Precompute horizontal intensities across all 1024 pixels
  const colR = new Uint8ClampedArray(w);
  const colG = new Uint8ClampedArray(w);
  const colB = new Uint8ClampedArray(w);

  for (let px = 0; px < w; px += 1) {
    const u = px / (w - 1); // 0..1
    const yPhys = (u * 2 - 1) * Y_PHYS_MAX; // -25mm .. +25mm
    const sinTheta = yPhys / Math.hypot(yPhys, D);

    if (isWhite) {
      const wl = sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent, nMedium);
      // Gentle perceptual gamma while preserving vivid rainbow saturation & pure white m = 0
      const pr = Math.pow(wl.r, 0.78);
      const pg = Math.pow(wl.g, 0.78);
      const pb = Math.pow(wl.b, 0.78);
      // Boost subtle chroma contrast slightly off-center so m = ±1, ±2 rainbow edges pop cleanly
      const mean = (pr + pg + pb) / 3;
      const sat = isIncoherent ? 1.08 : 1.28;
      const sr = Math.max(0, Math.min(1, mean + (pr - mean) * sat));
      const sg = Math.max(0, Math.min(1, mean + (pg - mean) * sat));
      const sb = Math.max(0, Math.min(1, mean + (pb - mean) * sat));

      colR[px] = Math.min(255, Math.max(4, Math.round(4 + sr * 251)));
      colG[px] = Math.min(255, Math.max(7, Math.round(7 + sg * 248)));
      colB[px] = Math.min(255, Math.max(14, Math.round(14 + sb * 241)));
    } else {
      const I = isIncoherent
        ? incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, lambdaEffMeters)
        : doubleSlitIntensity(sinTheta, dMeters, aMeters, lambdaEffMeters, showEnvelope);
      const b = Math.pow(Math.max(0, Math.min(1, I)), 0.72); // realistic bloom response

      // Slight bright white-hot core near intensity peaks
      const whiteCore = b > 0.78 ? (b - 0.78) * 1.45 : 0;
      const r = (rgb.r * b + whiteCore * 0.72) * 255;
      const g = (rgb.g * b + whiteCore * 0.72) * 255;
      const bl = (rgb.b * b + whiteCore * 0.72) * 255;

      colR[px] = Math.min(255, Math.max(4, Math.round(4 + r)));
      colG[px] = Math.min(255, Math.max(7, Math.round(7 + g)));
      colB[px] = Math.min(255, Math.max(14, Math.round(14 + bl)));
    }
  }

  // Apply gentle vertical beam falloff so fringes feel like a real laser spot on the screen
  for (let py = 0; py < bandH; py += 1) {
    const vNorm = (py / (bandH - 1)) * 2 - 1; // -1..+1
    const vEnv = Math.max(0, 1 - Math.pow(Math.abs(vNorm), 3.6)) * (0.78 + 0.22 * Math.exp(-vNorm * vNorm * 2.4));
    const rowOff = py * w * 4;
    for (let px = 0; px < w; px += 1) {
      const idx = rowOff + px * 4;
      data[idx] = Math.round(4 + (colR[px] - 4) * vEnv);
      data[idx + 1] = Math.round(7 + (colG[px] - 7) * vEnv);
      data[idx + 2] = Math.round(14 + (colB[px] - 14) * vEnv);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, bandTop);

  // Subtle horizontal centerline ticks at m=0
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.26)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2, bandTop);
  ctx.lineTo(w / 2, bandTop + bandH);
  ctx.stroke();
  ctx.setLineDash([]);

  // Bottom millimeter scale strip (-25 mm .. +25 mm)
  const scaleTop = bandTop + bandH + 6;
  ctx.fillStyle = 'rgba(10, 16, 28, 0.96)';
  ctx.fillRect(0, scaleTop, w, h - scaleTop);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, scaleTop);
  ctx.lineTo(w, scaleTop);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let mm = -25; mm <= 25; mm += 1) {
    const u = (mm + 25) / 50;
    const px = u * (w - 1);
    const isZero = mm === 0;
    const isMajor = mm % 5 === 0;
    const isLabel = mm % 5 === 0 && Math.abs(mm) <= 20;
    const tickH = isZero ? 26 : isMajor ? 19 : 10;

    ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isZero ? 3 : isMajor ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(px, scaleTop);
    ctx.lineTo(px, scaleTop + tickH);
    ctx.stroke();

    if (isLabel) {
      ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
      ctx.font = `${isZero ? '700' : '600'} 21px 'JetBrains Mono', monospace`;
      const txt = isZero ? '0 mm' : `${mm > 0 ? '+' : ''}${mm}`;
      ctx.fillText(txt, px, scaleTop + tickH + 6);
    }
  }

  screenTex.needsUpdate = true;
}

/**
 * Create the crisp XZ-plane graph backing card with translucent grid lines.
 */
function buildGraphBackdrop() {
  const g = new THREE.Group();
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(7, 12, 23, 0.84)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle horizontal intensity grid lines (I = 0, 0.25, 0.5, 0.75, 1.0 mapped along X/canvas width)
  for (let i = 0; i <= 4; i += 1) {
    const x = (i / 4) * (canvas.width - 1);
    ctx.strokeStyle = i === 0 ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.35)';
    ctx.lineWidth = i === 0 ? 3 : 1.5;
    if (i > 0 && i < 4) ctx.setLineDash([8, 8]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Vertical position grid lines mapped across y = -25..+25 mm (canvas height)
  for (let mm = -25; mm <= 25; mm += 5) {
    const y = ((mm + 25) / 50) * (canvas.height - 1);
    ctx.strokeStyle = mm === 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(71, 85, 105, 0.25)';
    ctx.lineWidth = mm === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

  // Border
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const cardMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const card = new THREE.Mesh(new THREE.PlaneGeometry(GRAPH_DEPTH_X, SCREEN_WIDTH), cardMat);
  card.rotation.x = -Math.PI / 2;
  card.position.set(GRAPH_DEPTH_X / 2, 0, 0);
  card.renderOrder = 8;
  g.add(card);

  return g;
}

/**
 * Create a translucent filled area mesh between baseline x=0 and curve (x, z) in XZ plane.
 */
function createGraphFillMesh(sampleCount, color) {
  const vertCount = sampleCount * 2;
  const positions = new Float32Array(vertCount * 3);
  const indices = new Uint16Array((sampleCount - 1) * 6);
  for (let i = 0; i < sampleCount - 1; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const o = i * 6;
    indices[o] = a;
    indices[o + 1] = b;
    indices[o + 2] = c;
    indices[o + 3] = b;
    indices[o + 4] = d;
    indices[o + 5] = c;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 10;
  return mesh;
}

function updateGraph(params, rgb, screenX, isWhite, isIncoherent, nMedium) {
  const { wavelength, d, a, D, showEnvelope } = params;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const graphY = axisY + 0.04;
  graphGroup.position.set(screenX + GRAPH_OFFSET_X, graphY, 0);

  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const refLambdaEffMeters = ((isWhite ? WHITE_REF_NM : wavelength) * 1e-9) / nMedium;

  const xs = new Float32Array(GRAPH_SAMPLES);
  const zs = new Float32Array(GRAPH_SAMPLES);
  const fillPos = graphFillMesh.geometry.attributes.position.array;
  const linePos = graphCurveLine.geometry.attributes.position.array;
  const envPos = graphEnvelopeLine.geometry.attributes.position.array;

  for (let i = 0; i < GRAPH_SAMPLES; i += 1) {
    const u = i / (GRAPH_SAMPLES - 1); // 0..1
    const z = (u * 2 - 1) * SCREEN_HALF_W;
    const yPhys = (u * 2 - 1) * Y_PHYS_MAX;
    const sinTheta = yPhys / Math.hypot(yPhys, D);

    const I = isWhite
      ? sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent, nMedium).lum
      : isIncoherent
        ? incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, refLambdaEffMeters)
        : doubleSlitIntensity(sinTheta, dMeters, aMeters, refLambdaEffMeters, showEnvelope);
    const env = singleSlitEnvelope(sinTheta, aMeters, refLambdaEffMeters);
    const xI = I * (GRAPH_DEPTH_X - 0.06);
    const xEnv = env * (GRAPH_DEPTH_X - 0.06);

    xs[i] = xI;
    zs[i] = z;

    // Curve line
    linePos[i * 3] = xI;
    linePos[i * 3 + 1] = 0.02;
    linePos[i * 3 + 2] = z;

    // Fill area (baseline x=0 to x=xI)
    fillPos[i * 6] = 0;
    fillPos[i * 6 + 1] = 0.006;
    fillPos[i * 6 + 2] = z;
    fillPos[i * 6 + 3] = xI;
    fillPos[i * 6 + 4] = 0.006;
    fillPos[i * 6 + 5] = z;

    // Diffraction envelope line
    envPos[i * 3] = xEnv;
    envPos[i * 3 + 1] = 0.032;
    envPos[i * 3 + 2] = z;
  }

  const curveHex = isWhite ? 0xf1f5f9 : rgb.hex;
  const fillHex = isWhite ? 0xe2e8f0 : rgb.hex;

  graphCurveLine.geometry.attributes.position.needsUpdate = true;
  graphCurveLine.material.color.setHex(curveHex);

  graphFillMesh.geometry.attributes.position.needsUpdate = true;
  graphFillMesh.material.color.setHex(fillHex);
  graphFillMesh.material.opacity = isWhite ? 0.19 : 0.24;

  updateCurveRibbon(graphCurveRibbon, xs, zs, 0.02);
  graphCurveRibbon.material.color.setHex(curveHex);

  graphEnvelopeLine.visible = Boolean(showEnvelope);
  if (showEnvelope) {
    graphEnvelopeLine.geometry.attributes.position.needsUpdate = true;
    graphEnvelopeLine.computeLineDistances();
  }

  if (labelGraph) {
    labelGraph.position.set(screenX + GRAPH_OFFSET_X + GRAPH_DEPTH_X * 0.52, graphY + 0.15, -SCREEN_HALF_W - 0.42);
  }
}

/**
 * Update the diverging translucent laser fan & representative order rays from the two slits to the screen.
 */
function updateWaveFan(params, rgb, screenX, isWhite, isIncoherent, nMedium, showProbe) {
  const { wavelength, d, D } = params;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const slitExitX = SLIT_X + 0.075;
  const screenFaceX = screenX - 0.015;
  const halfSlitVisual = (d / 0.5) * 0.86; // matches decal visual scale nicely on 3.2m plate
  const rayDimScale = showProbe ? 0.58 : 1.0;

  // Update translucent diffraction cone in XZ plane
  const fanPos = fanMesh.geometry.attributes.position.array;
  const zEdge = SCREEN_HALF_W * 0.98;
  // Quad from slit opening (±halfSlitVisual) to screen edge (±zEdge)
  fanPos[0] = slitExitX; fanPos[1] = axisY; fanPos[2] = -Math.max(0.18, halfSlitVisual + 0.18);
  fanPos[3] = slitExitX; fanPos[4] = axisY; fanPos[5] = Math.max(0.18, halfSlitVisual + 0.18);
  fanPos[6] = screenFaceX; fanPos[7] = axisY; fanPos[8] = -zEdge;
  fanPos[9] = screenFaceX; fanPos[10] = axisY; fanPos[11] = zEdge;
  fanMesh.geometry.attributes.position.needsUpdate = true;

  if (lastFanIsWhite !== isWhite) {
    fanMesh.material.map = isWhite ? fanSpectrumTex : null;
    fanMesh.material.needsUpdate = true;
    lastFanIsWhite = isWhite;
  }
  fanMesh.material.color.setHex(isWhite ? 0xffffff : rgb.hex);
  fanMesh.material.opacity = isIncoherent
    ? (isWhite ? 0.12 : 0.062)
    : (isWhite ? 0.16 : 0.085);

  if (isIncoherent) {
    // Independent diffuse rays diverging from each slit (no phase-locked constructive m orders)
    const spreadFracs = [-0.82, -0.41, 0, 0.41, 0.82];
    _upperRayColor.setHex(isWhite ? 0x7dd3fc : rgb.hex).lerp(_coolTint, isWhite ? 0.35 : 0.45);
    _lowerRayColor.setHex(isWhite ? 0xfdba74 : rgb.hex).lerp(_warmTint, isWhite ? 0.35 : 0.45);
    const upperHex = _upperRayColor.getHex();
    const lowerHex = _lowerRayColor.getHex();

    for (let i = 0; i < rayPairs.length; i += 1) {
      const frac = spreadFracs[i];
      const pair = rayPairs[i];
      const targetZ = frac * SCREEN_HALF_W;
      const opacity = (i === 2 ? 0.30 : (i === 1 || i === 3) ? 0.22 : 0.15) * rayDimScale;

      pair.upper.material.dashSize = 0.12;
      pair.upper.material.gapSize = 0.18;
      pair.lower.material.dashSize = 0.12;
      pair.lower.material.gapSize = 0.18;

      pair.upper.visible = true;
      pair.lower.visible = true;
      _pA.set(slitExitX, axisY, -halfSlitVisual);
      _pB.set(screenFaceX, axisY, Math.max(-zEdge, Math.min(zEdge, targetZ - halfSlitVisual * 0.28)));
      pair.upper.setEndpoints(_pA, _pB, upperHex, opacity);

      _pA.set(slitExitX, axisY, halfSlitVisual);
      _pB.set(screenFaceX, axisY, Math.max(-zEdge, Math.min(zEdge, targetZ + halfSlitVisual * 0.28)));
      pair.lower.setEndpoints(_pA, _pB, lowerHex, opacity);
    }
  } else {
    // Representative constructive order rays from upper & lower slits (m = 0, ±1, ±2)
    const dMeters = d * 1e-3;
    const lambdaEffMeters = ((isWhite ? WHITE_REF_NM : wavelength) * 1e-9) / nMedium;
    const targetOrders = [-2, -1, 0, 1, 2];

    for (let i = 0; i < rayPairs.length; i += 1) {
      const m = targetOrders[i];
      const pair = rayPairs[i];
      const sinT = (m * lambdaEffMeters) / dMeters;

      if (Math.abs(sinT) >= 0.95) {
        pair.upper.visible = false;
        pair.lower.visible = false;
        continue;
      }

      const tanT = sinT / Math.sqrt(1 - sinT * sinT);
      const yPhys = tanT * D;
      if (Math.abs(yPhys) > Y_PHYS_MAX * 1.02) {
        pair.upper.visible = false;
        pair.lower.visible = false;
        continue;
      }

      const targetZ = (yPhys / Y_PHYS_MAX) * SCREEN_HALF_W;
      const opacity = (m === 0 ? 0.56 : Math.abs(m) === 1 ? 0.36 : 0.24) * rayDimScale;
      const rayHex = isWhite
        ? (m === 0 ? WHITE_BEAM_HEX : Math.abs(m) === 1 ? 0xc7d2fe : 0xfed7aa)
        : rgb.hex;

      pair.upper.material.dashSize = 0.25;
      pair.upper.material.gapSize = 0.12;
      pair.lower.material.dashSize = 0.25;
      pair.lower.material.gapSize = 0.12;

      pair.upper.visible = true;
      pair.lower.visible = true;
      _pA.set(slitExitX, axisY, -halfSlitVisual);
      _pB.set(screenFaceX, axisY, targetZ);
      pair.upper.setEndpoints(_pA, _pB, rayHex, opacity);

      _pA.set(slitExitX, axisY, halfSlitVisual);
      pair.lower.setEndpoints(_pA, _pB, rayHex, opacity);
    }
  }

  // Update D dimension reference line along +Z outside screen footprint
  const dimZ = SCREEN_HALF_W + 0.55;
  const dimY = axisY;
  _pA.set(SLIT_X, dimY, dimZ);
  _pB.set(screenX, dimY, dimZ);
  dimLineD.setEndpoints(_pA, _pB, 0x38bdf8, 0.72);

  _pA.set(SLIT_X, dimY, dimZ - 0.18);
  _pB.set(SLIT_X, dimY, dimZ + 0.18);
  dimTickSlit.setEndpoints(_pA, _pB, 0x38bdf8, 0.78);

  _pA.set(screenX, dimY, dimZ - 0.18);
  _pB.set(screenX, dimY, dimZ + 0.18);
  dimTickScreen.setEndpoints(_pA, _pB, 0x38bdf8, 0.78);

  if (dimLabelD) {
    dimLabelD.position.set((SLIT_X + screenX) / 2, dimY + 0.18, dimZ + 0.38);
  }
}

/**
 * Update the translucent tinted liquid immersion tank / glass bath enclosing the region
 * between slit plate and viewing screen whenever nMedium > 1.02.
 */
function updateMediumTank(nMedium, screenX, refLambdaEffNm, isWhite) {
  if (!mediumTankGroup || !mediumLabel) return;
  const immersed = nMedium > 1.02;
  mediumTankGroup.visible = immersed;
  mediumLabel.visible = immersed;
  if (!immersed) return;

  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const tankStartX = SLIT_X + 0.10;
  const tankEndX = screenX - 0.04;
  const tankLen = Math.max(0.4, tankEndX - tankStartX);
  const tankW = SCREEN_WIDTH + 0.36;
  const tankH = SCREEN_HEIGHT + 0.36;
  const centerX = (tankStartX + tankEndX) * 0.5;

  mediumTankGroup.position.set(centerX, axisY, 0);
  mediumTankGroup.scale.set(tankLen, tankH, tankW);

  // Cool aqua tint for water (~1.33) transitioning smoothly to pale cyan-indigo for denser glass (1.50+)
  const t = Math.max(0, Math.min(1, (nMedium - 1.02) / (1.60 - 1.02)));
  const glassMix = Math.max(0, Math.min(1, (nMedium - 1.33) / (1.60 - 1.33)));
  _bathColor.copy(_waterColor).lerp(_glassColor, glassMix * 0.85);

  if (mediumVolumeMesh) {
    mediumVolumeMesh.material.color.copy(_bathColor);
    mediumVolumeMesh.material.opacity = 0.06 + 0.095 * t;
  }
  if (mediumTopMesh) {
    mediumTopMesh.material.color.copy(_bathColor);
    mediumTopMesh.material.opacity = 0.11 + 0.10 * t;
  }
  if (mediumEdgesLine) {
    mediumEdgesLine.material.color.copy(_bathColor);
    mediumEdgesLine.material.opacity = 0.36 + 0.30 * t;
  }

  const pillText = isWhite
    ? `Medium n = ${nMedium.toFixed(2)} (λ_n = ${Math.round(refLambdaEffNm)} nm ref)`
    : `Medium n = ${nMedium.toFixed(2)} (λ_n = ${Math.round(refLambdaEffNm)} nm)`;
  const isGlass = nMedium >= 1.43;
  mediumLabel.userData.setText(pillText, {
    color: isGlass ? '#c7d2fe' : '#a5f3fc',
    bg: isGlass ? 'rgba(17, 20, 48, 0.86)' : 'rgba(6, 28, 42, 0.86)',
    borderColor: isGlass ? 'rgba(129, 140, 248, 0.58)' : 'rgba(34, 211, 238, 0.55)',
  });
  mediumLabel.position.set(centerX, axisY + tankH * 0.5 + 0.42, 0);
}

/**
 * Update the glowing amber 3D Probe Pin P, luminous S₁ → P (cyan) and S₂ → P (amber)
 * path-difference rays, drag target, graph marker, and live Wave Superposition preview.
 */
function updateProbe(params, screenX, probeState) {
  const showProbe = params.showProbe !== undefined ? Boolean(params.showProbe) : true;
  lastShowProbe = showProbe;

  if (probeGroup) probeGroup.visible = showProbe;
  if (probeDragMesh) probeDragMesh.visible = showProbe;
  if (probeLabel) probeLabel.visible = showProbe;
  if (probeRay1Dash) probeRay1Dash.visible = showProbe;
  if (probeRay1Glow) probeRay1Glow.visible = showProbe;
  if (probeRay2Dash) probeRay2Dash.visible = showProbe;
  if (probeRay2Glow) probeRay2Glow.visible = showProbe;
  if (labelS1) labelS1.visible = showProbe;
  if (labelS2) labelS2.visible = showProbe;
  if (probeGraphDot) probeGraphDot.visible = showProbe;
  if (probeGraphConnector) probeGraphConnector.visible = showProbe;

  if (!showProbe) {
    lastProbeState = null;
    previewCanvasCtx = null;
    if (uiRef && typeof uiRef.setImagePreview === 'function') {
      uiRef.setImagePreview(null);
    }
    return;
  }

  lastProbeState = probeState;

  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const slitExitX = SLIT_X + 0.08;
  const halfSlitVisual = (params.d / 0.5) * 0.86;
  const probeX = screenX - 0.04;
  const probeZ = (probeState.yP / Y_PHYS_MAX) * SCREEN_HALF_W;

  if (probeGroup) {
    probeGroup.position.set(probeX, axisY, probeZ);
  }
  if (probeDragMesh) {
    probeDragMesh.position.set(probeX - 0.05, axisY, probeZ);
  }

  // Luminous dashed path-difference rays: S₁ → P (cyan) and S₂ → P (amber)
  _pA.set(slitExitX, axisY, -halfSlitVisual);
  _pB.set(probeX, axisY, probeZ);
  if (probeRay1Dash) probeRay1Dash.setEndpoints(_pA, _pB, 0x38bdf8, 0.96);
  if (probeRay1Glow) probeRay1Glow.setEndpoints(_pA, _pB, 0.42, 0x38bdf8);

  _pA.set(slitExitX, axisY, halfSlitVisual);
  _pB.set(probeX, axisY, probeZ);
  if (probeRay2Dash) probeRay2Dash.setEndpoints(_pA, _pB, 0xfbbf24, 0.96);
  if (probeRay2Glow) probeRay2Glow.setEndpoints(_pA, _pB, 0.42, 0xfbbf24);

  if (labelS1) {
    labelS1.position.set(slitExitX + 0.28, axisY + 0.34, -halfSlitVisual - 0.34);
  }
  if (labelS2) {
    labelS2.position.set(slitExitX + 0.28, axisY + 0.34, halfSlitVisual + 0.34);
  }

  // Floating pill above Probe Pin P
  if (probeLabel) {
    const signStr = probeState.probeY >= 0 ? '+' : '';
    const pText = probeState.isIncoherent
      ? `P (${signStr}${probeState.probeY.toFixed(1)} mm)`
      : `P (${signStr}${probeState.probeY.toFixed(1)} mm · ${probeState.absCycles.toFixed(2)} λ_n)`;
    probeLabel.userData.setText(pText, {
      color: probeState.isConstructive ? '#a7f3d0' : probeState.isDestructive ? '#fed7aa' : '#fde68a',
      bg: 'rgba(24, 16, 6, 0.88)',
      borderColor: probeState.isConstructive
        ? 'rgba(52, 211, 153, 0.65)'
        : probeState.isDestructive
          ? 'rgba(251, 146, 60, 0.65)'
          : 'rgba(251, 191, 36, 0.65)',
    });
    probeLabel.position.set(probeX - 0.55, axisY + 0.58, probeZ);
  }

  // Sync glowing amber probe dot on the 3D XZ-plane Intensity Graph behind the screen
  const xI = Math.max(0, Math.min(1, probeState.intensityP)) * (GRAPH_DEPTH_X - 0.06);
  if (probeGraphDot) {
    probeGraphDot.position.set(xI, 0.045, probeZ);
  }
  if (probeGraphConnector) {
    _pA.set(screenX + 0.14, axisY + 0.04, probeZ);
    _pB.set(screenX + GRAPH_OFFSET_X + xI, axisY + 0.04, probeZ);
    probeGraphConnector.setEndpoints(_pA, _pB, 0xfbbf24, 0.72);
  }

  // Update live Wave Superposition Preview Window (ui.setImagePreview)
  if (uiRef && typeof uiRef.setImagePreview === 'function') {
    const iPct = Math.round(Math.max(0, Math.min(1, probeState.intensityP)) * 100);
    const deltaSNm = Math.abs(probeState.deltaS) * 1e9;
    const lamTag = probeState.isWhite ? 'λ₅₅₀/n' : 'λ_n';

    let badge;
    let badgeTone;
    let caption;

    if (probeState.isIncoherent) {
      badge = 'Δφ(t) Random';
      badgeTone = 'real';
      caption = `y_P = ${probeState.probeY.toFixed(1)} mm · Δφ varies randomly → I = I₁ + I₂ (${iPct}%)`;
    } else if (probeState.isConstructive) {
      badge = `${probeState.absCycles.toFixed(2)} ${lamTag} · Constructive`;
      badgeTone = '';
      caption = `Δs = ${deltaSNm.toFixed(0)} nm (${probeState.absCycles.toFixed(2)} ${lamTag}) → Constructive! I/I₀ = ${iPct}%`;
    } else if (probeState.isDestructive) {
      badge = `${probeState.absCycles.toFixed(2)} ${lamTag} · Destructive`;
      badgeTone = 'real';
      caption = `Δs = ${deltaSNm.toFixed(0)} nm (${probeState.absCycles.toFixed(2)} ${lamTag}) → Destructive! I/I₀ = ${iPct}%`;
    } else {
      badge = `${probeState.absCycles.toFixed(2)} ${lamTag} · Partial`;
      badgeTone = 'virtual';
      caption = `Δs = ${deltaSNm.toFixed(0)} nm · Δφ = ${(Math.abs(probeState.deltaPhi) / Math.PI).toFixed(2)}π · I/I₀ = ${iPct}%`;
    }

    uiRef.setImagePreview({
      title: `Wave Superposition at P`,
      badge,
      badgeTone,
      caption,
      draw: (ctx, w, h) => {
        previewCanvasCtx = ctx;
        previewCanvasW = w;
        previewCanvasH = h;
        drawWaveSuperposition(ctx, w, h, probeState, waveAnimPhase);
      },
    });
  }
}

export default {
  id: 'doubleSlit',
  title: "Young's Double Slit",
  shortTitle: 'Double Slit',
  formulaPreview: 'Δy = λD / d',
  description:
    'Coherent monochromatic light passes through two narrow slits, producing equally spaced interference fringes modulated by a single-slit diffraction envelope.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [2.0, 8.6, 18.0],
    target3D: [1.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
    view2D: 'top',
    orthoHeight: 12.8,
    target2D: [1.3, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.8],
  },
  defaultParams: {
    sourceMode: 'mono',
    coherence: 'coherent',
    wavelength: 560,
    nMedium: 1.00,
    d: 0.20,
    a: 0.04,
    D: 1.5,
    showEnvelope: true,
    showProbe: true,
    probeY: 2.1,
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
      key: 'coherence',
      type: 'segmented',
      label: 'Source Coherence',
      options: [
        { label: 'Coherent', value: 'coherent' },
        { label: 'Incoherent', value: 'incoherent' },
      ],
      hint: 'Incoherent sources add intensities (no interference cross-term)',
    },
    {
      key: 'wavelength',
      type: 'range',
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
      key: 'nMedium',
      type: 'range',
      label: 'Surrounding Index n',
      min: 1.00,
      max: 1.60,
      step: 0.01,
      decimals: 2,
      hint: 'Air = 1.00 · Water = 1.33 · Glass = 1.52 (λ_n = λ₀ / n shrinks fringe spacing!)',
    },
    {
      key: 'd',
      type: 'range',
      label: 'Slit Separation d',
      min: 0.05,
      max: 0.50,
      step: 0.01,
      unit: 'mm',
      decimals: 2,
    },
    {
      key: 'a',
      type: 'range',
      label: 'Slit Width a',
      min: 0.01,
      max: 0.10,
      step: 0.005,
      unit: 'mm',
      decimals: 3,
    },
    {
      key: 'D',
      type: 'range',
      label: 'Screen Distance D',
      min: 0.5,
      max: 3.0,
      step: 0.05,
      unit: 'm',
      decimals: 2,
    },
    {
      key: 'showEnvelope',
      type: 'toggle',
      label: 'Show Diffraction Envelope',
      hint: 'Overlay single-slit sinc²(α) envelope curve',
    },
    {
      key: 'showProbe',
      type: 'toggle',
      label: 'Show Screen Point Probe P',
      hint: 'Inspect path difference Δs and live wave superposition at point P',
    },
    {
      key: 'probeY',
      type: 'range',
      label: 'Probe Position y_P',
      min: -20.0,
      max: 20.0,
      step: 0.1,
      unit: 'mm',
      decimals: 1,
      enabledWhen: (p) => Boolean(p.showProbe),
    },
  ],

  async init(scene, ui) {
    uiRef = ui;
    root = new THREE.Group();
    root.name = 'doubleSlitExperiment';
    scene.add(root);

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    // Load optical hardware assets in parallel
    const [laser, slit, screen] = await Promise.all([
      loadAsset('laserSource', { color: wavelengthToRGB(560).hex }),
      loadAsset('slitPlate'),
      loadAsset('viewingScreen', { width: SCREEN_WIDTH, height: SCREEN_HEIGHT }),
    ]);

    laserObj = laser;
    laserObj.position.set(LASER_X, 0, 0);
    root.add(laserObj);

    slitObj = slit;
    slitObj.position.set(SLIT_X, 0, 0);
    root.add(slitObj);

    screenObj = screen;
    screenObj.position.set(2.72, 0, 0);
    root.add(screenObj);

    // Dynamic double-slit CanvasTexture mounted on BOTH front (-X) and back (+X) faces
    slitCanvas = document.createElement('canvas');
    slitCanvas.width = SLIT_CANVAS_W;
    slitCanvas.height = SLIT_CANVAS_H;
    slitCtx = slitCanvas.getContext('2d');
    slitTex = new THREE.CanvasTexture(slitCanvas);
    slitTex.colorSpace = THREE.SRGBColorSpace;
    slitTex.anisotropy = 4;

    const plateW = slitObj.userData?.plateWidth ?? 3.2;
    const plateH = slitObj.userData?.plateHeight ?? 2.9;
    const decalMat = new THREE.MeshBasicMaterial({
      map: slitTex,
      toneMapped: false,
    });
    const decalGeom = new THREE.PlaneGeometry(plateW - 0.14, plateH - 0.14);

    const frontDecal = new THREE.Mesh(decalGeom, decalMat);
    frontDecal.rotation.y = -Math.PI / 2;
    frontDecal.position.set(-0.076, axisY, 0);
    slitObj.add(frontDecal);

    const backDecal = new THREE.Mesh(decalGeom, decalMat);
    backDecal.rotation.y = Math.PI / 2;
    backDecal.position.set(0.076, axisY, 0);
    slitObj.add(backDecal);

    // Dynamic fringe CanvasTexture applied to the 3D viewing screen face
    screenCanvas = document.createElement('canvas');
    screenCanvas.width = SCREEN_CANVAS_W;
    screenCanvas.height = SCREEN_CANVAS_H;
    screenCtx = screenCanvas.getContext('2d');
    screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = 8;

    const screenFace = screenObj.userData?.screenFace || screenObj.getObjectByName('screenFace');
    if (screenFace && screenFace.isMesh) {
      if (screenFace.material && screenFace.material.dispose) {
        screenFace.material.dispose();
      }
      screenFace.material = new THREE.MeshBasicMaterial({
        map: screenTex,
        toneMapped: false,
      });
    } else {
      const fallbackFace = new THREE.Mesh(
        new THREE.PlaneGeometry(SCREEN_WIDTH, SCREEN_HEIGHT),
        new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false })
      );
      fallbackFace.rotation.y = -Math.PI / 2;
      fallbackFace.position.set(-0.01, axisY, 0);
      screenObj.add(fallbackFace);
    }

    // Incident collimated laser beam from aperture to slit plate
    const apertureOffset = laserObj.userData?.apertureOffset?.x ?? 1.27;
    incidentBeam = createLaserRay(0x84cc16, 0.042, 0.14);
    incidentBeam.setEndpoints(
      new THREE.Vector3(LASER_X + apertureOffset, axisY, 0),
      new THREE.Vector3(SLIT_X - 0.075, axisY, 0),
      1.0
    );
    root.add(incidentBeam);

    // Soft widened horizontal wash near slit plate to imply illumination across both slits
    const washGeom = new THREE.PlaneGeometry(SLIT_X - (LASER_X + apertureOffset), 1.0);
    const washMat = new THREE.MeshBasicMaterial({
      color: 0x84cc16,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    incidentGlow = new THREE.Mesh(washGeom, washMat);
    incidentGlow.rotation.x = -Math.PI / 2;
    incidentGlow.position.set((LASER_X + apertureOffset + SLIT_X) / 2, axisY, 0);
    root.add(incidentGlow);

    // Translucent diverging wave fan from slits to screen
    fanSpectrumTex = createWhiteFanTexture();
    lastFanIsWhite = false;
    const fanPositions = new Float32Array(4 * 3);
    const fanUvs = new Float32Array([
      0, 0,
      0, 1,
      1, 0,
      1, 1,
    ]);
    const fanGeom = new THREE.BufferGeometry();
    fanGeom.setAttribute('position', new THREE.BufferAttribute(fanPositions, 3));
    fanGeom.setAttribute('uv', new THREE.BufferAttribute(fanUvs, 2));
    fanGeom.setIndex([0, 1, 2, 1, 3, 2]);
    const fanMat = new THREE.MeshBasicMaterial({
      color: 0x84cc16,
      transparent: true,
      opacity: 0.085,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    fanMesh = new THREE.Mesh(fanGeom, fanMat);
    fanMesh.renderOrder = 3;
    root.add(fanMesh);

    // Faint central optical axis guide between slit and screen
    centerAxisRay = createDashedLine(
      new THREE.Vector3(SLIT_X + 0.08, axisY, 0),
      new THREE.Vector3(2.72, axisY, 0),
      0x94a3b8,
      0.24,
      0.18,
      0.38
    );
    root.add(centerAxisRay);

    // 5 pairs of converging rays from upper/lower slit to principal maxima (m = -2, -1, 0, 1, 2)
    rayPairs = [];
    for (let i = 0; i < 5; i += 1) {
      const upper = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x84cc16, 0.25, 0.12, 0.35);
      const lower = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x84cc16, 0.25, 0.12, 0.35);
      root.add(upper, lower);
      rayPairs.push({ upper, lower });
    }

    // Distance D indicator along +Z outside screen width
    dimLineD = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 0.24, 0.14, 0.72);
    dimTickSlit = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 1, 0, 0.78);
    dimTickScreen = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 1, 0, 0.78);
    root.add(dimLineD, dimTickSlit, dimTickScreen);

    // Synchronized XZ-plane Intensity Profile Graph I(y) directly behind the screen
    graphGroup = new THREE.Group();
    graphGroup.name = 'intensityProfileGraph';
    graphGroup.add(buildGraphBackdrop());

    graphFillMesh = createGraphFillMesh(GRAPH_SAMPLES, 0x84cc16);
    graphGroup.add(graphFillMesh);

    const curvePositions = new Float32Array(GRAPH_SAMPLES * 3);
    const curveGeom = new THREE.BufferGeometry();
    curveGeom.setAttribute('position', new THREE.BufferAttribute(curvePositions, 3));
    graphCurveLine = new THREE.Line(
      curveGeom,
      new THREE.LineBasicMaterial({ color: 0x84cc16, transparent: true, opacity: 0.95, toneMapped: false })
    );
    graphCurveLine.renderOrder = 15;
    graphGroup.add(graphCurveLine);

    graphCurveRibbon = createCurveRibbon(GRAPH_SAMPLES, 0.032, 0x84cc16, 0.94);
    graphGroup.add(graphCurveRibbon);

    const envPositions = new Float32Array(GRAPH_SAMPLES * 3);
    const envGeom = new THREE.BufferGeometry();
    envGeom.setAttribute('position', new THREE.BufferAttribute(envPositions, 3));
    graphEnvelopeLine = new THREE.Line(
      envGeom,
      new THREE.LineDashedMaterial({
        color: 0xfbbf24,
        dashSize: 0.18,
        gapSize: 0.11,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    graphEnvelopeLine.renderOrder = 16;
    graphGroup.add(graphEnvelopeLine);

    graphBaseLine = createDashedLine(
      new THREE.Vector3(0, 0.015, -SCREEN_HALF_W),
      new THREE.Vector3(0, 0.015, SCREEN_HALF_W),
      0xcbd5e1,
      1,
      0,
      0.6
    );
    graphCenterLine = createDashedLine(
      new THREE.Vector3(0, 0.015, 0),
      new THREE.Vector3(GRAPH_DEPTH_X, 0.015, 0),
      0x38bdf8,
      0.16,
      0.12,
      0.5
    );
    graphGroup.add(graphBaseLine, graphCenterLine);

    // Synchronized glowing amber probe dot on the 3D XZ-plane I(y) curve
    probeGraphDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false })
    );
    probeGraphDot.renderOrder = 19;
    graphGroup.add(probeGraphDot);

    root.add(graphGroup);

    probeGraphConnector = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      0xfbbf24,
      0.14,
      0.10,
      0.72
    );
    probeGraphConnector.renderOrder = 18;
    root.add(probeGraphConnector);

    // Translucent liquid immersion tank / glass bath (shown when nMedium > 1.02)
    mediumTankGroup = new THREE.Group();
    mediumTankGroup.name = 'immersionMediumTank';
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    mediumVolumeMesh = new THREE.Mesh(
      unitBox,
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mediumVolumeMesh.renderOrder = 1;
    mediumTankGroup.add(mediumVolumeMesh);

    const topMeniscus = new THREE.PlaneGeometry(1, 1);
    mediumTopMesh = new THREE.Mesh(
      topMeniscus,
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mediumTopMesh.rotation.x = -Math.PI / 2;
    mediumTopMesh.position.y = 0.5;
    mediumTopMesh.renderOrder = 2;
    mediumTankGroup.add(mediumTopMesh);

    mediumEdgesLine = new THREE.LineSegments(
      new THREE.EdgesGeometry(unitBox),
      new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        toneMapped: false,
      })
    );
    mediumEdgesLine.renderOrder = 4;
    mediumTankGroup.add(mediumEdgesLine);
    mediumTankGroup.visible = false;
    root.add(mediumTankGroup);

    mediumLabel = createDynamicPillSprite('Medium n = 1.33 (λ_n = 421 nm)', {
      fontSize: 28,
      color: '#a5f3fc',
      bg: 'rgba(6, 28, 42, 0.86)',
      borderColor: 'rgba(34, 211, 238, 0.55)',
      scale: 0.0098,
    });
    mediumLabel.visible = false;
    root.add(mediumLabel);

    // Glowing amber 3D Probe Pin P on the viewing screen face
    probeGroup = new THREE.Group();
    probeGroup.name = 'screenProbePinP';

    const probeCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 20, 16),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false })
    );
    probeCore.renderOrder = 20;
    probeGroup.add(probeCore);

    const probeCenter = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false })
    );
    probeCenter.renderOrder = 21;
    probeGroup.add(probeCenter);

    // Vertical ring facing -X (3D view) and horizontal ring in XZ plane (2D top-down view)
    probeHaloRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.024, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        toneMapped: false,
      })
    );
    probeHaloRing.rotation.y = Math.PI / 2;
    probeHaloRing.renderOrder = 19;
    probeGroup.add(probeHaloRing);

    probeTopRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.022, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        toneMapped: false,
      })
    );
    probeTopRing.rotation.x = Math.PI / 2;
    probeTopRing.renderOrder = 19;
    probeGroup.add(probeTopRing);

    // Tactile amber grab-pin stem protruding slightly toward -X
    const pinStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.34, 10),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false })
    );
    pinStem.rotation.z = Math.PI / 2;
    pinStem.position.set(-0.20, 0, 0);
    pinStem.renderOrder = 20;
    probeGroup.add(pinStem);

    const pinKnob = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde68a, toneMapped: false })
    );
    pinKnob.position.set(-0.37, 0, 0);
    pinKnob.renderOrder = 21;
    probeGroup.add(pinKnob);

    // Crisp vertical amber hairline reticle aligned with the active fringe band at y_P
    const hairline = new THREE.Mesh(
      new THREE.PlaneGeometry(0.024, SCREEN_HEIGHT * 0.74),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.74,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    hairline.rotation.y = -Math.PI / 2;
    hairline.position.set(0.012, 0.19, 0);
    hairline.renderOrder = 18;
    probeGroup.add(hairline);

    root.add(probeGroup);

    // Generous invisible raycast drag target for getDragHandles() / onDrag()
    probeDragMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, SCREEN_HEIGHT * 0.9, 1.1),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    probeDragMesh.name = 'dragHandle_probeP';
    probeDragMesh.userData.dragId = 'probeP';
    root.add(probeDragMesh);

    // Luminous dashed path-difference rays S₁ → P (cyan) and S₂ → P (amber)
    probeRay1Dash = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 0.28, 0.12, 0.96);
    probeRay1Dash.renderOrder = 17;
    probeRay1Glow = createLaserRay(0x38bdf8, 0.015, 0.044);

    probeRay2Dash = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xfbbf24, 0.28, 0.12, 0.96);
    probeRay2Dash.renderOrder = 17;
    probeRay2Glow = createLaserRay(0xfbbf24, 0.015, 0.044);

    root.add(probeRay1Glow, probeRay1Dash, probeRay2Glow, probeRay2Dash);

    labelS1 = createTextSprite('S₁', {
      fontSize: 26,
      color: '#7dd3fc',
      bg: 'rgba(8, 24, 38, 0.86)',
      borderColor: 'rgba(56, 189, 248, 0.55)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0086,
    });
    labelS2 = createTextSprite('S₂', {
      fontSize: 26,
      color: '#fde68a',
      bg: 'rgba(38, 24, 6, 0.86)',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0086,
    });
    root.add(labelS1, labelS2);

    probeLabel = createDynamicPillSprite('P (+2.1 mm · 0.50 λ_n)', {
      fontSize: 26,
      color: '#fde68a',
      bg: 'rgba(24, 16, 6, 0.88)',
      borderColor: 'rgba(251, 191, 36, 0.65)',
      paddingX: 12,
      paddingY: 6,
      scale: 0.0088,
    });
    root.add(probeLabel);

    // Floating labels
    labelLaser = createTextSprite('Laser', { fontSize: 32, scale: 0.0105 });
    labelLaser.position.set(LASER_X, axisY + 1.05, 0);
    root.add(labelLaser);

    labelSlit = createTextSprite('Double Slit (d, a)', { fontSize: 32, scale: 0.0105 });
    labelSlit.position.set(SLIT_X, axisY + 1.98, 0);
    root.add(labelSlit);

    labelScreen = createTextSprite('Screen (D)', { fontSize: 32, scale: 0.0105 });
    labelScreen.position.set(2.72, axisY + 2.38, 0);
    root.add(labelScreen);

    labelGraph = createTextSprite('I(y)', {
      fontSize: 32,
      color: '#fde68a',
      borderColor: 'rgba(251, 191, 36, 0.45)',
      scale: 0.0102,
    });
    root.add(labelGraph);

    dimLabelD = createTextSprite('D', {
      fontSize: 30,
      color: '#7dd3fc',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      scale: 0.0098,
    });
    root.add(dimLabelD);
  },

  update(params) {
    if (!root || !screenObj || !slitObj || !laserObj) return;
    const { wavelength, d, a, D, showEnvelope } = params;
    const nMedium = Math.max(1.0, Number(params.nMedium) || 1.0);
    const showProbe = params.showProbe !== undefined ? Boolean(params.showProbe) : true;
    const probeY = Math.max(-20.0, Math.min(20.0, Number(params.probeY ?? 2.1)));
    const isWhite = params.sourceMode === 'white';
    const isIncoherent = params.coherence === 'incoherent';
    const isImmersed = nMedium > 1.005;

    // Color & frequency stay invariant in a medium; effective wavelength shrinks to λ_n = λ₀ / n
    const refLambda0Nm = isWhite ? WHITE_REF_NM : wavelength;
    const refLambdaEffNm = refLambda0Nm / nMedium;
    const refRgb = wavelengthToRGB(refLambda0Nm);
    const rgb = isWhite ? WHITE_BEAM_RGB : refRgb;
    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    // Map screen distance D (0.5–3.0 m) cleanly along the optical bench (screenX ∈ [0.0, 6.8])
    const screenOffset = 3.2 + ((D - 0.5) / 2.5) * 6.8;
    const screenX = SLIT_X + screenOffset;
    screenObj.position.set(screenX, 0, 0);

    // Update laser emitter aperture & beams
    if (typeof laserObj.userData?.setColor === 'function') {
      laserObj.userData.setColor(rgb.hex);
    }
    const apertureOffset = laserObj.userData?.apertureOffset?.x ?? 1.27;
    if (incidentBeam) {
      incidentBeam.setEndpoints(
        new THREE.Vector3(LASER_X + apertureOffset, axisY, 0),
        new THREE.Vector3(SLIT_X - 0.075, axisY, 0),
        isIncoherent ? 0.65 : 1.0,
        rgb.hex
      );
    }
    if (incidentGlow) {
      incidentGlow.material.color.setHex(rgb.hex);
      incidentGlow.material.opacity = isIncoherent ? 0.07 : 0.12;
    }
    if (centerAxisRay) {
      centerAxisRay.setEndpoints(
        new THREE.Vector3(SLIT_X + 0.08, axisY, 0),
        new THREE.Vector3(screenX - 0.02, axisY, 0)
      );
    }
    if (labelScreen) {
      labelScreen.position.set(screenX, axisY + 2.38, 0);
    }

    // Update slit decal, viewing screen pattern, wave fan, medium tank, and synchronized I(y) graph
    drawSlitDecal(d, a, rgb, isIncoherent);
    drawViewingScreen(params, rgb, isWhite, isIncoherent, nMedium);
    updateWaveFan(params, rgb, screenX, isWhite, isIncoherent, nMedium, showProbe);
    updateMediumTank(nMedium, screenX, refLambdaEffNm, isWhite);
    updateGraph(params, rgb, screenX, isWhite, isIncoherent, nMedium);

    // Compute physical HUD metrics using effective wavelength λ_n = λ₀ / n
    const lambdaEffM = refLambdaEffNm * 1e-9;
    const dM = d * 1e-3;
    const aM = a * 1e-3;
    const slopeMmPerM = (lambdaEffM / dM) * 1000; // λ₀ / (n d) in mm/m
    const fringeSpacingMm = slopeMmPerM * D;      // Δy = λ₀ D / (n d)
    const centralMaxMm = (2 * lambdaEffM * D) / aM * 1000;
    const ratio = d / a;
    const nearestInt = Math.round(ratio);
    const isMissingOrder = !isWhite && !isIncoherent && showEnvelope && nearestInt >= 1 && Math.abs(ratio - nearestInt) < 0.08;

    // Exact path difference & wave superposition metrics at Probe P
    const yP = probeY * 1e-3;
    const sinThetaP = yP / Math.hypot(yP, D);
    const deltaS = dM * sinThetaP;
    const pathCycles = deltaS / lambdaEffM;
    const absCycles = Math.abs(pathCycles);
    const deltaPhi = 2 * Math.PI * pathCycles;
    const fracToInt = Math.abs(absCycles - Math.round(absCycles));
    const isConstructive = !isIncoherent && fracToInt <= 0.08;
    const isDestructive = !isIncoherent && Math.abs(fracToInt - 0.5) <= 0.08;
    const envP = singleSlitEnvelope(sinThetaP, aM, lambdaEffM);
    const intensityP = isWhite
      ? sampleWhiteLightRGB(sinThetaP, yP, D, dM, aM, showEnvelope, isIncoherent, nMedium).lum
      : isIncoherent
        ? incoherentDoubleSlitIntensity(yP, D, dM, aM, lambdaEffM)
        : doubleSlitIntensity(sinThetaP, dM, aM, lambdaEffM, showEnvelope);

    const probeState = {
      probeY,
      yP,
      sinThetaP,
      deltaS,
      pathCycles,
      absCycles,
      deltaPhi,
      isConstructive,
      isDestructive,
      intensityP,
      envP,
      showEnvelope: Boolean(showEnvelope),
      isIncoherent,
      isWhite,
      nMedium,
      refLambdaEffNm,
    };

    updateProbe(params, screenX, probeState);

    let note = 'Missing orders occur when d / a is an integer. Drag Probe P along the screen to inspect path difference Δs.';
    if (a > d) {
      note = 'Note: Slit width a exceeds separation d (overlapping apertures in idealised model).';
    } else if (isIncoherent && isWhite) {
      note =
        'White light with incoherent sources: a fixed phase difference Δφ is required for observable Young’s fringes. Because Δφ(t) fluctuates randomly, the interference cross-term averages to 0 and intensities add directly (I₁ + I₂), eliminating rainbow interference fringes and leaving a smooth broad central glow.';
    } else if (isIncoherent) {
      note =
        'A fixed (constant) phase difference Δφ is required for observable Young’s fringes. With incoherent sources, Δφ(t) varies randomly so the interference cross-term ⟨2√(I₁I₂)cosΔφ⟩ averages to 0 — intensities simply add (I₁ + I₂), producing a smooth single-slit-like blob with no bright/dark fringes.';
    } else if (isImmersed && isWhite) {
      note = `Immersed in medium n = ${nMedium.toFixed(2)}: every spectral wavelength shrinks to λ_n = λ₀ / n (color/frequency unchanged), compressing rainbow fringe spacing Δy = λ₀D/(nd) by factor 1/n.`;
    } else if (isImmersed) {
      note = `Immersed in medium n = ${nMedium.toFixed(2)}: frequency & color stay fixed (${Math.round(wavelength)} nm), while wavelength shrinks to λ_n = λ₀ / n = ${Math.round(refLambdaEffNm)} nm — shrinking fringe spacing Δy = λ₀D/(nd) to ${fringeSpacingMm.toFixed(2)} mm!`;
    } else if (isWhite) {
      note =
        'White light: m = 0 is pure white (all λ in phase). Higher orders disperse into rainbow fringes (violet closer to center, red farther out) before overlapping into pastel white.';
    } else if (isMissingOrder) {
      note = `Missing order active! d / a ≈ ${nearestInt} — interference orders m = ±${nearestInt}, ±${nearestInt * 2}, … vanish under the diffraction minimum.`;
    } else if (showProbe && isDestructive) {
      note = `Probe P at y = ${probeY.toFixed(1)} mm has path difference Δs = ${absCycles.toFixed(2)} λ_n — waves S₁ & S₂ arrive out of phase (Δφ ≈ π) and cancel destructively!`;
    } else if (showProbe && isConstructive) {
      note = `Probe P at y = ${probeY.toFixed(1)} mm has path difference Δs = ${absCycles.toFixed(2)} λ_n — waves S₁ & S₂ arrive in phase and reinforce constructively!`;
    }

    if (uiRef && typeof uiRef.setHUD === 'function') {
      const hudMetrics = [
        {
          label: isIncoherent ? 'Fringe Δy' : isWhite ? 'Δy (550nm ref)' : 'Fringe Δy',
          value: isIncoherent ? 'None' : `${fringeSpacingMm.toFixed(2)} mm`,
          tone: isIncoherent ? 'warn' : 'accent',
        },
        {
          label: 'λ_n = λ₀ / n',
          value: isWhite
            ? `${Math.round(refLambdaEffNm)} nm (ref)`
            : `${Math.round(refLambdaEffNm)} nm`,
          tone: isImmersed ? 'accent' : '',
        },
        { label: 'Central Max', value: `${centralMaxMm.toFixed(1)} mm` },
        {
          label: 'd / a ratio',
          value: ratio.toFixed(2),
          tone: isMissingOrder ? 'warn' : '',
        },
        {
          label: isImmersed ? 'Medium n' : 'D',
          value: isImmersed ? `${nMedium.toFixed(2)}` : `${D.toFixed(2)} m`,
          tone: isImmersed ? 'info' : '',
        },
      ];

      if (showProbe) {
        hudMetrics.push({
          label: 'Probe Δs',
          value: isIncoherent
            ? 'Δφ rand'
            : `${absCycles.toFixed(2)} λ_n`,
          tone: isConstructive ? 'good' : isDestructive ? 'warn' : 'accent',
        });
      }

      uiRef.setHUD({
        formulaLatex: isIncoherent
          ? 'I(y) = I_1(y) + I_2(y) \\quad (\\text{cross-term } \\langle 2\\sqrt{I_1 I_2}\\cos\\Delta\\phi\\rangle = 0)'
          : isWhite
            ? (isImmersed
                ? 'I(y) = \\sum_{\\lambda_0=390}^{690} I_{\\lambda_0/n}(y), \\quad \\Delta y_{\\text{ref}} = \\frac{\\lambda_{550} D}{n d}'
                : 'I(y) = \\sum_{\\lambda=390}^{690} I_\\lambda(y), \\quad \\Delta y_{\\text{ref}} = \\frac{\\lambda_{550} D}{d}')
            : (isImmersed
                ? '\\Delta y = \\frac{\\lambda_0 D}{n d}, \\quad \\lambda_n = \\frac{\\lambda_0}{n}, \\quad I = I_0\\cos^2\\!\\left(\\frac{\\pi d\\sin\\theta}{\\lambda_n}\\right)\\operatorname{sinc}^2\\!\\left(\\frac{\\pi a\\sin\\theta}{\\lambda_n}\\right)'
                : '\\Delta y = \\frac{\\lambda_0 D}{n d}, \\quad I(y) = I_0 \\cos^2\\!\\left(\\frac{\\pi d \\sin\\theta}{\\lambda_n}\\right)\\operatorname{sinc}^2\\!\\left(\\frac{\\pi a \\sin\\theta}{\\lambda_n}\\right)'),
        formulaText: isIncoherent
          ? 'I(y) = I₁(y) + I₂(y)  (cross-term ⟨2√(I₁I₂)cosΔφ⟩ = 0)'
          : isWhite
            ? `I(y) = Σ I_(λ₀/n)(y),  Δy = λ₀D/(nd)  (n = ${nMedium.toFixed(2)})`
            : `Δy = λ₀D/(nd),  λ_n = λ₀/n  (n = ${nMedium.toFixed(2)})`,
        badge: isIncoherent
          ? { text: 'Incoherent — No Fringes', tone: 'warn' }
          : isImmersed
            ? { text: `Medium n = ${nMedium.toFixed(2)}`, tone: 'info' }
            : isWhite
              ? { text: 'White Light (25 λ)', tone: 'info' }
              : showEnvelope
                ? { text: 'Envelope On', tone: 'info' }
                : { text: 'Ideal Double Slit', tone: 'good' },
        metrics: hudMetrics,
        note,
      });
    }

    // Update high-school Lab Graph drawer (Mode 0: I(y) vs y, Mode 1: Δy vs D)
    if (uiRef && typeof uiRef.setGraph === 'function') {
      const intensityPts = [];
      const coherentRefPts = [];
      const envelopePts = [];
      for (let i = 0; i < LAB_GRAPH_SAMPLES; i += 1) {
        const u = i / (LAB_GRAPH_SAMPLES - 1);
        const yMm = (u * 2 - 1) * 25;
        const yPhys = yMm * 1e-3;
        const sinTheta = yPhys / Math.hypot(yPhys, D);
        const I = isWhite
          ? sampleWhiteLightRGB(sinTheta, yPhys, D, dM, aM, showEnvelope, isIncoherent, nMedium).lum
          : isIncoherent
            ? incoherentDoubleSlitIntensity(yPhys, D, dM, aM, lambdaEffM)
            : doubleSlitIntensity(sinTheta, dM, aM, lambdaEffM, showEnvelope);
        intensityPts.push({ x: yMm, y: I });
        if (isIncoherent) {
          const Icoh = isWhite
            ? sampleWhiteLightRGB(sinTheta, yPhys, D, dM, aM, true, false, nMedium).lum
            : doubleSlitIntensity(sinTheta, dM, aM, lambdaEffM, true);
          coherentRefPts.push({ x: yMm, y: Icoh });
        }
        if (showEnvelope) {
          envelopePts.push({ x: yMm, y: singleSlitEnvelope(sinTheta, aM, lambdaEffM) });
        }
      }

      const mode0Series = [];
      if (isIncoherent) {
        // Subtle dashed coherent reference curve behind the smooth incoherent intensity sum
        mode0Series.push({
          points: coherentRefPts,
          color: isWhite ? 'rgba(203, 213, 225, 0.42)' : `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.40)`,
          width: 1.2,
          dash: [4, 3],
        });
      }
      mode0Series.push({
        points: intensityPts,
        color: isWhite ? '#f1f5f9' : rgb.hexString,
        width: 1.9,
        fill: isWhite
          ? 'rgba(241, 245, 249, 0.14)'
          : `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.16)`,
      });
      if (showEnvelope) {
        mode0Series.push({
          points: envelopePts,
          color: '#fbbf24',
          width: 1.4,
          dash: [5, 4],
        });
      }

      const mode0Guides = [
        { x: 0, color: 'rgba(56, 189, 248, 0.45)', dash: [4, 4], label: isIncoherent ? 'y=0' : 'm=0' },
      ];
      if (showProbe) {
        mode0Guides.push({
          x: probeY,
          color: 'rgba(251, 191, 36, 0.78)',
          dash: [3, 3],
          label: 'P',
        });
      }

      const rawMaxDy = slopeMmPerM * 3.0 * 1.08;
      const dyStep = rawMaxDy <= 5 ? 1 : rawMaxDy <= 15 ? 2 : rawMaxDy <= 30 ? 5 : 10;
      const dyAxisMax = Math.max(dyStep * 2, Math.ceil(rawMaxDy / dyStep) * dyStep);
      const linearPts = [
        { x: 0.5, y: slopeMmPerM * 0.5 },
        { x: 3.0, y: slopeMmPerM * 3.0 },
      ];

      const nTag = isImmersed ? ` · n = ${nMedium.toFixed(2)} (λ_n = ${Math.round(refLambdaEffNm)} nm)` : '';

      uiRef.setGraph({
        modes: [
          {
            tabLabel: 'I(y) vs y',
            title: isIncoherent ? 'Incoherent Intensity I₁(y) + I₂(y)' : 'Intensity Profile I(y)',
            subtitle: isIncoherent
              ? `${isWhite ? 'White light (390–690 nm)' : `λ₀ = ${Math.round(wavelength)} nm`}${nTag} · smooth sum (dashed = coherent ref)`
              : isWhite
                ? `White light luminance (390–690 nm)${nTag}`
                : `λ₀ = ${Math.round(wavelength)} nm${nTag} · d = ${d.toFixed(2)} mm · D = ${D.toFixed(2)} m`,
            xMin: -25,
            xMax: 25,
            yMin: 0,
            yMax: 1.05,
            xTicks: 5,
            yTicks: 4,
            xLabel: 'Screen Position y (mm)',
            yLabel: 'Normalized Intensity I / I₀',
            formatX: (v) => (Math.abs(v) < 1e-6 ? '0' : v > 0 ? `+${v.toFixed(0)}` : v.toFixed(0)),
            formatY: (v) => v.toFixed(2),
            guides: mode0Guides,
            series: mode0Series,
            currentPoint: showProbe
              ? { x: probeY, y: intensityP, color: '#fbbf24' }
              : undefined,
            badgeText: isIncoherent
              ? 'No fringes · dashed = coherent'
              : isWhite
                ? `25 λ sum · Δy_ref = ${fringeSpacingMm.toFixed(2)} mm`
                : `Δy = ${fringeSpacingMm.toFixed(2)} mm`,
          },
          {
            tabLabel: 'Δy vs D',
            title: 'Fringe Spacing Δy vs D',
            subtitle: isIncoherent
              ? 'Coherent reference only — incoherent sources produce no fringes'
              : isWhite
                ? `Linear check (550 nm ref, n = ${nMedium.toFixed(2)}): Δy = (λ₀/nd)D`
                : `Linear check (λ₀ = ${Math.round(wavelength)} nm, n = ${nMedium.toFixed(2)}): Δy = (λ₀/nd)D`,
            xMin: 0.5,
            xMax: 3.0,
            yMin: 0,
            yMax: dyAxisMax,
            xTicks: 5,
            yTicks: 4,
            xLabel: 'Screen Distance D (m)',
            yLabel: 'Fringe Spacing Δy (mm)',
            formatX: (v) => v.toFixed(1),
            formatY: (v) => (dyAxisMax >= 10 ? v.toFixed(0) : v.toFixed(1)),
            series: [
              {
                points: linearPts,
                color: isIncoherent ? 'rgba(148, 163, 184, 0.65)' : refRgb.hexString,
                width: isIncoherent ? 1.6 : 2.0,
                dash: isIncoherent ? [5, 4] : undefined,
              },
            ],
            currentPoint: isIncoherent
              ? undefined
              : {
                  x: D,
                  y: fringeSpacingMm,
                  color: refRgb.hexString,
                },
            badgeText: isIncoherent
              ? `No fringes (coh ref λ₀/nd = ${slopeMmPerM.toFixed(2)})`
              : `slope λ₀/(nd) = ${slopeMmPerM.toFixed(2)} mm/m`,
          },
        ],
      });
    }
  },

  tick(elapsed, dt) {
    if (!root || !lastShowProbe) return;
    waveAnimPhase = (waveAnimPhase + dt * 4.2) % (Math.PI * 200);

    // Subtle pulsing halo on the 3D Probe Pin P to invite direct clicking/dragging
    const pulse = 1 + 0.12 * Math.sin(elapsed * 4.4);
    if (probeHaloRing) probeHaloRing.scale.setScalar(pulse);
    if (probeTopRing) probeTopRing.scale.setScalar(pulse);

    // Smooth real-time traveling wave animation in the Superposition Preview window
    if (previewCanvasCtx && lastProbeState) {
      drawWaveSuperposition(previewCanvasCtx, previewCanvasW, previewCanvasH, lastProbeState, waveAnimPhase);
    }
  },

  getDragHandles() {
    if (!root || !probeDragMesh || !lastShowProbe) return [];
    return [
      {
        id: 'probeP',
        object: probeDragMesh,
        mesh: probeDragMesh,
        axis: 'z',
        plane: 'xz',
        cursor: 'grab',
        label: 'Drag Screen Probe P',
      },
    ];
  },

  onDrag(id, worldPos) {
    if (!root || id !== 'probeP' || !lastShowProbe || worldPos == null) return null;
    const zVal = typeof worldPos === 'number' ? worldPos : worldPos.z;
    if (!Number.isFinite(zVal)) return null;
    const rawProbeMm = (zVal / SCREEN_HALF_W) * (Y_PHYS_MAX * 1000);
    const nextProbeY = Math.max(-20.0, Math.min(20.0, Math.round(rawProbeMm * 10) / 10));
    if (uiRef && typeof uiRef.setParams === 'function') {
      uiRef.setParams({ probeY: nextProbeY });
    }
    return { probeY: nextProbeY };
  },

  dispose(scene) {
    if (uiRef && typeof uiRef.setImagePreview === 'function') {
      uiRef.setImagePreview(null);
    }
    if (root) {
      scene.remove(root);
      disposeObject3D(root);
      root = null;
    }
    if (slitTex) {
      slitTex.dispose();
      slitTex = null;
    }
    if (screenTex) {
      screenTex.dispose();
      screenTex = null;
    }
    if (fanSpectrumTex) {
      fanSpectrumTex.dispose();
      fanSpectrumTex = null;
    }
    lastFanIsWhite = null;
    slitCanvas = null;
    slitCtx = null;
    screenCanvas = null;
    screenCtx = null;
    laserObj = null;
    slitObj = null;
    screenObj = null;
    incidentBeam = null;
    incidentGlow = null;
    fanMesh = null;
    rayPairs = [];
    centerAxisRay = null;
    dimLineD = null;
    dimTickSlit = null;
    dimTickScreen = null;
    dimLabelD = null;
    graphGroup = null;
    graphCurveLine = null;
    graphCurveRibbon = null;
    graphFillMesh = null;
    graphEnvelopeLine = null;
    graphBaseLine = null;
    graphCenterLine = null;
    probeGraphDot = null;
    probeGraphConnector = null;
    mediumTankGroup = null;
    mediumVolumeMesh = null;
    mediumEdgesLine = null;
    mediumTopMesh = null;
    mediumLabel = null;
    probeGroup = null;
    probeHaloRing = null;
    probeTopRing = null;
    probeDragMesh = null;
    probeLabel = null;
    probeRay1Dash = null;
    probeRay1Glow = null;
    probeRay2Dash = null;
    probeRay2Glow = null;
    labelS1 = null;
    labelS2 = null;
    previewCanvasCtx = null;
    lastProbeState = null;
    lastShowProbe = true;
    waveAnimPhase = 0;
    labelLaser = null;
    labelSlit = null;
    labelScreen = null;
    labelGraph = null;
    uiRef = null;
  },
};
