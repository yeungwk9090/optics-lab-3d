import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  wavelengthToRGB,
  gratingOrderAngles,
  radToDeg,
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
} from '../utils/opticsMath.js';

const LASER_X = -7.8;
const GRATING_X = -2.2;
const SCREEN_WIDTH = 9.8;
const SCREEN_HEIGHT = 3.8;
const SCREEN_HALF_W = SCREEN_WIDTH / 2;
const MAX_OFFSCREEN_LEN = 6.2;
const CANVAS_W = 1024;
const CANVAS_H = 512;
const WHITE_MIN_NM = 380;
const WHITE_MAX_NM = 700;
const MAX_VISUAL_WHITE_ORDER = 5;
const MAX_SCREEN_WHITE_ORDER = 8;
const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

function computeScreenOffset(D) {
  return 3.2 + ((D - 0.4) / 1.6) * 6.0;
}

const WHITE_REF_WAVELENGTHS = [
  { key: 'violet', nm: WHITE_MIN_NM, tone: 'accent' },
  { key: 'green', nm: 550, tone: 'emerald' },
  { key: 'red', nm: WHITE_MAX_NM, tone: 'rose' },
];

/**
 * Authentic NIST Atomic Emission Lamp Spectra (visible wavelengths in nm
 * and perceptual relative intensities).
 */
const ATOMIC_ELEMENTS = {
  hydrogen: {
    id: 'hydrogen',
    name: 'Hydrogen (Balmer Series)',
    shortName: 'Hydrogen',
    symbol: 'H',
    seriesShort: 'BALMER SERIES',
    caption: 'Balmer series (n → 2)',
    dischargeDesc: 'pink-magenta',
    badgeTone: 'virtual',
    angleDecimals: 1,
    lampRgb: {
      r: 1.0,
      g: 0.41,
      b: 0.72,
      r255: 255,
      g255: 104,
      b255: 184,
      hex: 0xff68b8,
      css: 'rgb(255, 104, 184)',
    },
    lines: [
      { nm: 656.3, label: 'Hα', tableLabel: 'Hα 656.3', badgeLabel: 'Hα 656.3 nm', intensity: 1.0, tone: 'rose' },
      { nm: 486.1, label: 'Hβ', tableLabel: 'Hβ 486.1', badgeLabel: 'Hβ 486.1 nm', intensity: 0.88, tone: 'accent' },
      { nm: 434.0, label: 'Hγ', tableLabel: 'Hγ 434.0', badgeLabel: 'Hγ 434.0 nm', intensity: 0.72, tone: 'accent' },
      { nm: 410.2, label: 'Hδ', tableLabel: 'Hδ 410.2', badgeLabel: 'Hδ 410.2 nm', intensity: 0.55, tone: 'accent' },
    ],
  },
  sodium: {
    id: 'sodium',
    name: 'Sodium (D-Doublet)',
    shortName: 'Sodium',
    symbol: 'Na',
    seriesShort: 'D-DOUBLET',
    caption: 'Iconic D₁/D₂ golden doublet',
    dischargeDesc: 'golden-orange',
    badgeTone: 'real',
    angleDecimals: 2,
    lampRgb: {
      r: 1.0,
      g: 0.68,
      b: 0.1,
      r255: 255,
      g255: 174,
      b255: 26,
      hex: 0xffae1a,
      css: 'rgb(255, 174, 26)',
    },
    lines: [
      { nm: 589.0, label: 'D₂', tableLabel: 'D₂ 589.0', badgeLabel: 'D₂ 589.0 nm', intensity: 1.0, tone: 'amber' },
      { nm: 589.6, label: 'D₁', tableLabel: 'D₁ 589.6', badgeLabel: 'D₁ 589.6 nm', intensity: 0.85, tone: 'amber' },
      { nm: 568.8, label: '568.8', tableLabel: 'Na 568.8', badgeLabel: '568.8 nm', intensity: 0.35, tone: 'emerald' },
      { nm: 615.4, label: '615.4', tableLabel: 'Na 615.4', badgeLabel: '615.4 nm', intensity: 0.25, tone: 'amber' },
    ],
  },
  mercury: {
    id: 'mercury',
    name: 'Mercury Discharge Lamp',
    shortName: 'Mercury',
    symbol: 'Hg',
    seriesShort: 'VAPOUR LAMP',
    caption: 'Bright green, yellow & violet lines',
    dischargeDesc: 'icy blue-green',
    badgeTone: '',
    angleDecimals: 2,
    lampRgb: {
      r: 0.49,
      g: 0.96,
      b: 0.9,
      r255: 126,
      g255: 244,
      b255: 230,
      hex: 0x7ef4e6,
      css: 'rgb(126, 244, 230)',
    },
    lines: [
      { nm: 579.1, label: '579.1', tableLabel: 'Hg 579.1', badgeLabel: '579.1 nm', intensity: 0.9, tone: 'amber' },
      { nm: 577.0, label: '577.0', tableLabel: 'Hg 577.0', badgeLabel: '577.0 nm', intensity: 0.88, tone: 'amber' },
      { nm: 546.1, label: '546.1', tableLabel: 'Hg 546.1', badgeLabel: '546.1 nm', intensity: 1.0, tone: 'emerald' },
      { nm: 435.8, label: '435.8', tableLabel: 'Hg 435.8', badgeLabel: '435.8 nm', intensity: 0.92, tone: 'accent' },
      { nm: 404.7, label: '404.7', tableLabel: 'Hg 404.7', badgeLabel: '404.7 nm', intensity: 0.65, tone: 'accent' },
    ],
  },
  neon: {
    id: 'neon',
    name: 'Neon Discharge Lamp',
    shortName: 'Neon',
    symbol: 'Ne',
    seriesShort: 'GLOW DISCHARGE',
    caption: 'Dense red-orange & yellow lines',
    dischargeDesc: 'vivid neon red-orange',
    badgeTone: 'real',
    angleDecimals: 1,
    lampRgb: {
      r: 1.0,
      g: 0.28,
      b: 0.09,
      r255: 255,
      g255: 72,
      b255: 24,
      hex: 0xff4818,
      css: 'rgb(255, 72, 24)',
    },
    lines: [
      { nm: 640.2, label: '640.2', tableLabel: 'Ne 640.2', badgeLabel: '640.2 nm', intensity: 1.0, tone: 'rose' },
      { nm: 614.3, label: '614.3', tableLabel: 'Ne 614.3', badgeLabel: '614.3 nm', intensity: 0.85, tone: 'amber' },
      { nm: 585.2, label: '585.2', tableLabel: 'Ne 585.2', badgeLabel: '585.2 nm', intensity: 0.92, tone: 'amber' },
      { nm: 609.6, label: '609.6', tableLabel: 'Ne 609.6', badgeLabel: '609.6 nm', intensity: 0.75, tone: 'amber' },
      { nm: 650.7, label: '650.7', tableLabel: 'Ne 650.7', badgeLabel: '650.7 nm', intensity: 0.78, tone: 'rose' },
      { nm: 540.1, label: '540.1', tableLabel: 'Ne 540.1', badgeLabel: '540.1 nm', intensity: 0.35, tone: 'emerald' },
    ],
  },
};

function formatPmAngle(thetaDeg, decimals = 1) {
  return `±${Math.abs(thetaDeg).toFixed(decimals)}°`;
}

function computeOrderAxis(maxOrder) {
  const xBound = Math.max(2, maxOrder + 1);
  let xStep = 1;
  while (Math.ceil((2 * xBound) / xStep) > 12) {
    xStep = xStep === 1 ? 2 : xStep === 2 ? 5 : xStep * 2;
  }
  const niceBound = Math.ceil(xBound / xStep) * xStep;
  return {
    xMin: -niceBound,
    xMax: niceBound,
    xTicks: (2 * niceBound) / xStep,
  };
}

function formatSignedAngle(m, thetaDeg) {
  if (m === 0) return '0.0°';
  return `${thetaDeg > 0 ? '+' : ''}${thetaDeg.toFixed(1)}°`;
}

function formatMaximaSummary(orders, prefix = 'Maxima θ') {
  const pos = orders.filter((o) => o.m >= 0);
  if (pos.length === 0) return '';
  const fmt = (o) => (o.m === 0 ? 'm=0: 0.0°' : `m=±${o.m}: ${Math.abs(o.thetaDeg).toFixed(1)}°`);
  if (pos.length <= 7) {
    return `${prefix}: ${pos.map(fmt).join(' · ')}`;
  }
  const head = pos.slice(0, 5).map(fmt).join(' · ');
  const tail = fmt(pos[pos.length - 1]);
  return `${prefix}: ${head} · … · ${tail} (all in Graph table)`;
}

function buildLineSeries(slope, xBound, color, width = 1.8) {
  if (slope <= 0) return null;
  const mLimit = Math.min(xBound, 1 / slope);
  return {
    color,
    width,
    points: [
      { x: -mLimit, y: -mLimit * slope },
      { x: mLimit, y: mLimit * slope },
    ],
  };
}

function buildSinThetaGuides() {
  return [
    {
      y: 1.0,
      color: 'rgba(251, 191, 36, 0.78)',
      width: 1.2,
      dash: [5, 4],
      label: '+90° limit (sin θ = +1)',
    },
    {
      y: -1.0,
      color: 'rgba(251, 191, 36, 0.78)',
      width: 1.2,
      dash: [5, 4],
      label: '−90° limit (sin θ = −1)',
    },
  ];
}

/**
 * Create a shimmering iridescent diffraction-grating vertical grooves texture
 * for the front and rear faces of the grating plate.
 */
function createGratingDecalTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Dark anodized optical aperture base
  ctx.fillStyle = '#0c1322';
  ctx.fillRect(0, 0, size, size);

  // Inner clear glass aperture region
  const pad = 42;
  const innerW = size - pad * 2;
  const innerH = size - pad * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, innerW, innerH, 16);
  ctx.clip();

  // Subtle metallic glass backing
  const baseGrad = ctx.createLinearGradient(pad, pad, pad + innerW, pad + innerH);
  baseGrad.addColorStop(0, '#0f172a');
  baseGrad.addColorStop(0.5, '#1e293b');
  baseGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(pad, pad, innerW, innerH);

  // Subtle iridescent rainbow diffraction sheen across the ruled glass
  const sheen = ctx.createLinearGradient(pad, pad + 30, pad + innerW, pad + innerH - 30);
  sheen.addColorStop(0.0, 'rgba(139, 92, 246, 0.22)');
  sheen.addColorStop(0.18, 'rgba(59, 130, 246, 0.26)');
  sheen.addColorStop(0.36, 'rgba(34, 211, 238, 0.28)');
  sheen.addColorStop(0.52, 'rgba(74, 222, 128, 0.24)');
  sheen.addColorStop(0.68, 'rgba(250, 204, 21, 0.22)');
  sheen.addColorStop(0.84, 'rgba(249, 115, 22, 0.20)');
  sheen.addColorStop(1.0, 'rgba(236, 72, 153, 0.24)');
  ctx.fillStyle = sheen;
  ctx.fillRect(pad, pad, innerW, innerH);

  // Secondary faint specular rainbow shimmer band
  const sheen2 = ctx.createLinearGradient(pad + innerW, pad, pad, pad + innerH);
  sheen2.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  sheen2.addColorStop(0.38, 'rgba(125, 211, 252, 0.14)');
  sheen2.addColorStop(0.5, 'rgba(255, 255, 255, 0.22)');
  sheen2.addColorStop(0.62, 'rgba(244, 114, 182, 0.14)');
  sheen2.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = sheen2;
  ctx.fillRect(pad, pad, innerW, innerH);

  // Fine crisp vertical ruled grooves
  for (let x = pad; x <= pad + innerW; x += 6) {
    const phase = (x - pad) / innerW;
    const isMajor = (x - pad) % 30 === 0;
    const hue = Math.round(190 + phase * 140);
    ctx.strokeStyle = isMajor
      ? `hsla(${hue}, 90%, 78%, 0.42)`
      : `hsla(${hue}, 75%, 70%, 0.20)`;
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, pad);
    ctx.lineTo(x, pad + innerH);
    ctx.stroke();
  }

  // Subtle horizontal centerline mark
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.18)';
  ctx.setLineDash([8, 8]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(pad, size / 2);
  ctx.lineTo(pad + innerW, size / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();

  // Crisp inner metallic bezel border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(pad, pad, innerW, innerH, 16);
  ctx.stroke();

  // Subtle etched label at bottom margin
  ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
  ctx.font = "600 22px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DIFFRACTION GRATING', size / 2, size - 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Create a glowing soft radial impact dot texture for beam intersections.
 */
function createGlowDotTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.25)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a custom BufferGeometry rainbow fan ribbon lying in the horizontal XZ optical plane
 * radiating from (GRATING_X, AXIS_Y, 0) for a single spectral order m (m != 0).
 */
function buildRainbowFanMesh(m, dMeters, screenOffset, intensityScale = 1.0) {
  const absM = Math.abs(m);
  const samples = 68;
  const validPts = [];

  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const lambdaNm = WHITE_MIN_NM + t * (WHITE_MAX_NM - WHITE_MIN_NM);
    const sinTheta = (m * lambdaNm * 1e-9) / dMeters;
    if (Math.abs(sinTheta) >= 0.996) continue;

    const theta = Math.asin(sinTheta);
    const cosT = Math.cos(theta);
    const zHit = screenOffset * Math.tan(theta);
    const hitsScreen = Math.abs(zHit) <= SCREEN_HALF_W;
    const r = hitsScreen
      ? screenOffset / cosT
      : Math.min(MAX_OFFSCREEN_LEN, screenOffset / cosT);

    const endX = GRATING_X + r * cosT;
    const endZ = r * sinTheta;
    const rgb = wavelengthToRGB(lambdaNm);
    const outerFade = hitsScreen ? 0.84 : 0.40;

    validPts.push({ endX, endZ, rgb, outerFade, hitsScreen });
  }

  if (validPts.length < 2) return null;

  const vertCount = validPts.length * 2;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];

  // Slightly lift higher orders by sub-millimeter increments to avoid degenerate sorting
  const yPlane = AXIS_Y + (absM - 1) * 0.002;

  for (let i = 0; i < validPts.length; i += 1) {
    const p = validPts[i];
    const v0 = i * 2;
    const v1 = v0 + 1;

    // Origin vertex at grating slit center
    positions[v0 * 3] = GRATING_X;
    positions[v0 * 3 + 1] = yPlane;
    positions[v0 * 3 + 2] = 0;

    const innerGain = intensityScale * 0.68;
    colors[v0 * 3] = p.rgb.r * innerGain;
    colors[v0 * 3 + 1] = p.rgb.g * innerGain;
    colors[v0 * 3 + 2] = p.rgb.b * innerGain;

    // Far vertex at viewing screen plane or offscreen arc
    positions[v1 * 3] = p.endX;
    positions[v1 * 3 + 1] = yPlane;
    positions[v1 * 3 + 2] = p.endZ;

    const outerGain = intensityScale * p.outerFade;
    colors[v1 * 3] = p.rgb.r * outerGain;
    colors[v1 * 3 + 1] = p.rgb.g * outerGain;
    colors[v1 * 3 + 2] = p.rgb.b * outerGain;

    if (i < validPts.length - 1) {
      const n0 = (i + 1) * 2;
      const n1 = n0 + 1;
      indices.push(v0, v1, n0);
      indices.push(v1, n1, n0);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 6 + absM;
  return mesh;
}

/**
 * Draw subtle angle grid & bottom tick scale (-60° to +60°) on the screen canvas.
 */
function drawScreenBackdropAndTicks(ctx, screenOffset, dMeters, D) {
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle vertical background lines every 1 unit on screen
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let z = -4; z <= 4; z += 1) {
    const px = ((z / SCREEN_WIDTH) + 0.5) * CANVAS_W;
    ctx.beginPath();
    ctx.moveTo(px, 44);
    ctx.lineTo(px, CANVAS_H - 64);
    ctx.stroke();
  }

  // Subtle horizontal optical axis line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.setLineDash([10, 10]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, CANVAS_H / 2);
  ctx.lineTo(CANVAS_W, CANVAS_H / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center vertical reticle at θ = 0°
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CANVAS_W / 2, 42);
  ctx.lineTo(CANVAS_W / 2, CANVAS_H - 64);
  ctx.stroke();

  // Top subtle metadata bar
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.font = "600 18px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`D = ${D.toFixed(2)} m`, 20, 24);
  ctx.textAlign = 'right';
  ctx.fillText(`d = ${(dMeters * 1e6).toFixed(2)} µm`, CANVAS_W - 20, 24);

  // Bottom ruler baseline
  const rulerY = CANVAS_H - 60;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(0, rulerY, CANVAS_W, CANVAS_H - rulerY);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, rulerY);
  ctx.lineTo(CANVAS_W, rulerY);
  ctx.stroke();

  // Angle tick marks from -60° to +60°
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let deg = -60; deg <= 60; deg += 5) {
    const zTick = screenOffset * Math.tan((deg * Math.PI) / 180);
    if (Math.abs(zTick) > SCREEN_HALF_W + 0.02) continue;
    const px = ((zTick / SCREEN_WIDTH) + 0.5) * CANVAS_W;
    const isZero = deg === 0;
    const isMajor = deg % 15 === 0;
    const tickH = isZero ? 22 : isMajor ? 18 : 9;

    ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isZero ? 3 : isMajor ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(px, rulerY);
    ctx.lineTo(px, rulerY + tickH);
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
      ctx.font = `${isZero ? '700' : '600'} 19px 'JetBrains Mono', monospace`;
      ctx.fillText(deg === 0 ? '0°' : `${deg > 0 ? '+' : ''}${deg}°`, px, rulerY + 26);
    }
  }
}

/**
 * Draw a vertical glowing monochromatic laser line with soft halo onto the screen canvas.
 */
function paintMonoFringe(ctx, px, rgb, intensity = 1.0, isCenter = false) {
  const topY = 58;
  const bottomY = CANVAS_H - 72;
  const midY = CANVAS_H / 2;
  const bandH = bottomY - topY;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Soft wide Gaussian-like horizontal halo
  const haloR = isCenter ? 46 : 34;
  const haloGrad = ctx.createLinearGradient(px - haloR, 0, px + haloR, 0);
  haloGrad.addColorStop(0.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
  haloGrad.addColorStop(0.32, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.18 * intensity).toFixed(3)})`);
  haloGrad.addColorStop(0.5, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.58 * intensity).toFixed(3)})`);
  haloGrad.addColorStop(0.68, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.18 * intensity).toFixed(3)})`);
  haloGrad.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);

  ctx.fillStyle = haloGrad;
  ctx.fillRect(px - haloR, topY, haloR * 2, bandH);

  // Crisp glowing vertical line core
  const coreW = isCenter ? 6 : 4.5;
  const coreGrad = ctx.createLinearGradient(0, topY, 0, bottomY);
  coreGrad.addColorStop(0.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.0)`);
  coreGrad.addColorStop(0.14, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.88 * intensity).toFixed(3)})`);
  coreGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.95 * intensity).toFixed(3)})`);
  coreGrad.addColorStop(0.86, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.88 * intensity).toFixed(3)})`);
  coreGrad.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.0)`);
  ctx.fillStyle = coreGrad;
  ctx.fillRect(px - coreW / 2, topY, coreW, bandH);

  // Central laser beam hotspot dot
  const spotR = isCenter ? 32 : 24;
  const spot = ctx.createRadialGradient(px, midY, 0, px, midY, spotR);
  spot.addColorStop(0.0, `rgba(255, 255, 255, ${(0.95 * intensity).toFixed(3)})`);
  spot.addColorStop(0.35, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.55 * intensity).toFixed(3)})`);
  spot.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
  ctx.fillStyle = spot;
  ctx.beginPath();
  ctx.arc(px, midY, spotR, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Paint physically exact additive continuous rainbow spectra onto the viewing screen
 * using inverse pixel sampling so m = 2 / m = 3 higher-order overlaps blend naturally.
 */
function paintWhiteLightSpectra(ctx, screenOffset, dMeters, maxOrder) {
  const topY = 58;
  const bottomY = CANVAS_H - 72;
  const bandH = bottomY - topY;
  const midY = CANVAS_H / 2;
  const orderCap = Math.min(maxOrder, MAX_SCREEN_WHITE_ORDER);

  // Accumulate RGB per horizontal pixel column linearly
  const accum = new Float32Array(CANVAS_W * 3);
  for (let px = 0; px < CANVAS_W; px += 1) {
    const z = (px / (CANVAS_W - 1) - 0.5) * SCREEN_WIDTH;
    const absSinTheta = Math.abs(z) / Math.hypot(screenOffset, z);
    if (absSinTheta < 1e-4) continue;

    let ar = 0;
    let ag = 0;
    let ab = 0;

    for (let m = 1; m <= orderCap; m += 1) {
      const lambdaNm = ((dMeters * absSinTheta) / m) * 1e9;
      if (lambdaNm >= WHITE_MIN_NM && lambdaNm <= WHITE_MAX_NM) {
        const rgb = wavelengthToRGB(lambdaNm);
        const weight = Math.max(0.24, 1.05 / Math.pow(m, 0.58));
        ar += rgb.r * weight;
        ag += rgb.g * weight;
        ab += rgb.b * weight;
      }
    }

    accum[px * 3] = ar;
    accum[px * 3 + 1] = ag;
    accum[px * 3 + 2] = ab;
  }

  // Reuse offscreen canvas/ImageData for the vertical spectral band region
  if (!specOffCanvas || specOffCanvas.width !== CANVAS_W || specOffCanvas.height !== bandH) {
    specOffCanvas = document.createElement('canvas');
    specOffCanvas.width = CANVAS_W;
    specOffCanvas.height = bandH;
    specOffCtx = specOffCanvas.getContext('2d');
    specOffImg = specOffCtx.createImageData(CANVAS_W, bandH);
  }
  const data = specOffImg.data;
  data.fill(0);

  // Precompute soft vertical beam envelope profile (brightest near optical axis)
  const vProfile = new Float32Array(bandH);
  for (let y = 0; y < bandH; y += 1) {
    const dy = (y + topY - midY) / (bandH * 0.5); // -1 to +1
    const edgeFade = Math.max(0, 1 - Math.pow(Math.abs(dy), 3.2));
    const axisBoost = 1.0 + 0.35 * Math.exp(-dy * dy * 14);
    vProfile[y] = edgeFade * axisBoost;
  }

  // Smooth exponential tone-mapping avoids harsh flat clipping when orders overlap
  const tone = (v) => Math.min(255, Math.round(255 * (1 - Math.exp(-1.55 * v))));

  for (let px = 0; px < CANVAS_W; px += 1) {
    const ar = accum[px * 3];
    const ag = accum[px * 3 + 1];
    const ab = accum[px * 3 + 2];
    if (ar + ag + ab < 0.002) continue;

    for (let y = 0; y < bandH; y += 1) {
      const p = vProfile[y];
      const idx = (y * CANVAS_W + px) * 4;
      data[idx] = tone(ar * p);
      data[idx + 1] = tone(ag * p);
      data[idx + 2] = tone(ab * p);
      data[idx + 3] = 255;
    }
  }

  specOffCtx.putImageData(specOffImg, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(specOffCanvas, 0, topY);
  ctx.restore();

  // Central m = 0 bright white line
  paintMonoFringe(ctx, CANVAS_W / 2, { r255: 255, g255: 255, b255: 255 }, 1.0, true);
}

/**
 * Paint a razor-sharp discrete atomic emission line onto the viewing screen canvas.
 * Narrower slit profile than paintMonoFringe so closely spaced NIST lines stay crisp.
 */
function paintAtomicLine(ctx, px, rgb, intensity = 1.0, isCenter = false) {
  const topY = 58;
  const bottomY = CANVAS_H - 72;
  const midY = CANVAS_H / 2;
  const bandH = bottomY - topY;
  const clampI = Math.max(0.18, Math.min(1.0, intensity));

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  // Tight luminous spectral halo so neighboring emission lines remain clearly resolved
  const haloR = isCenter ? 32 : 11 + 8 * clampI;
  const haloGrad = ctx.createLinearGradient(px - haloR, 0, px + haloR, 0);
  haloGrad.addColorStop(0.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
  haloGrad.addColorStop(0.35, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.12 * clampI).toFixed(3)})`);
  haloGrad.addColorStop(0.5, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.44 * clampI).toFixed(3)})`);
  haloGrad.addColorStop(0.65, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.12 * clampI).toFixed(3)})`);
  haloGrad.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
  ctx.fillStyle = haloGrad;
  ctx.fillRect(px - haloR, topY + 6, haloR * 2, bandH - 12);

  // Saturated crisp slit-image emission line
  const lineW = isCenter ? 5.5 : 2.5 + 1.3 * clampI;
  const lineGrad = ctx.createLinearGradient(0, topY, 0, bottomY);
  lineGrad.addColorStop(0.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.0)`);
  lineGrad.addColorStop(0.09, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.92 * clampI).toFixed(3)})`);
  lineGrad.addColorStop(0.5, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.98 * clampI).toFixed(3)})`);
  lineGrad.addColorStop(0.91, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.92 * clampI).toFixed(3)})`);
  lineGrad.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.0)`);
  ctx.fillStyle = lineGrad;
  ctx.fillRect(px - lineW / 2, topY, lineW, bandH);

  // Razor-thin hot luminous core right down the slit centerline
  const coreW = isCenter ? 2.6 : 1.1 + 0.6 * clampI;
  const coreGrad = ctx.createLinearGradient(0, topY, 0, bottomY);
  coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  coreGrad.addColorStop(0.16, `rgba(255, 255, 255, ${(0.58 * clampI).toFixed(3)})`);
  coreGrad.addColorStop(0.5, `rgba(255, 255, 255, ${(0.96 * clampI).toFixed(3)})`);
  coreGrad.addColorStop(0.84, `rgba(255, 255, 255, ${(0.58 * clampI).toFixed(3)})`);
  coreGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = coreGrad;
  ctx.fillRect(px - coreW / 2, topY, coreW, bandH);

  // Compact optical-axis impact gleam
  const spotR = isCenter ? 24 : 11 + 7 * clampI;
  const spot = ctx.createRadialGradient(px, midY, 0, px, midY, spotR);
  spot.addColorStop(0.0, `rgba(255, 255, 255, ${(0.88 * clampI).toFixed(3)})`);
  spot.addColorStop(0.38, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.48 * clampI).toFixed(3)})`);
  spot.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
  ctx.fillStyle = spot;
  ctx.beginPath();
  ctx.arc(px, midY, spotR, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Render the classic black-background Atomic Spectrometer emission barcode preview
 * labeled with exact NIST wavelengths (nm) and first-order diffraction angles.
 */
function drawAtomicSpectrometerPreview(ctx, w, h, element, dMeters) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#04070d';
  ctx.fillRect(0, 0, w, h);

  const lamp = element.lampRgb;

  // Header row with glowing discharge-lamp indicator dot
  const dotX = 13;
  const dotY = 10;
  const dotGlow = ctx.createRadialGradient(dotX, dotY, 0, dotX, dotY, 7);
  dotGlow.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
  dotGlow.addColorStop(0.45, lamp.css);
  dotGlow.addColorStop(1.0, `rgba(${lamp.r255}, ${lamp.g255}, ${lamp.b255}, 0)`);
  ctx.fillStyle = dotGlow;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = "700 8.5px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${element.symbol} · ${element.seriesShort}`, 23, 10);

  ctx.font = "500 8px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.fillText('380–700 nm', w - 9, 10);

  // Classic pitch-black spectrometer emission barcode window
  const stripX = 9;
  const stripY = 18;
  const stripW = w - 18;
  const stripH = 54;

  ctx.fillStyle = '#010307';
  ctx.fillRect(stripX, stripY, stripW, stripH);

  // Faint 50 nm vertical wavelength graticule inside barcode
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
  ctx.lineWidth = 1;
  for (let nm = 400; nm <= 700; nm += 50) {
    const gx = stripX + ((nm - WHITE_MIN_NM) / (WHITE_MAX_NM - WHITE_MIN_NM)) * stripW;
    ctx.beginPath();
    ctx.moveTo(gx, stripY);
    ctx.lineTo(gx, stripY + stripH);
    ctx.stroke();
  }

  // Paint crisp glowing NIST spectral emission lines
  ctx.save();
  ctx.beginPath();
  ctx.rect(stripX, stripY, stripW, stripH);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';

  for (const line of element.lines) {
    const t = (line.nm - WHITE_MIN_NM) / (WHITE_MAX_NM - WHITE_MIN_NM);
    const lx = stripX + t * stripW;
    const rgb = wavelengthToRGB(line.nm);
    const inten = line.intensity;

    // Soft additive spectral bloom
    const glowR = 4.5 + 4.5 * inten;
    const gGrad = ctx.createLinearGradient(lx - glowR, 0, lx + glowR, 0);
    gGrad.addColorStop(0.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
    gGrad.addColorStop(0.5, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.42 * inten).toFixed(3)})`);
    gGrad.addColorStop(1.0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
    ctx.fillStyle = gGrad;
    ctx.fillRect(lx - glowR, stripY, glowR * 2, stripH);

    // Razor-sharp emission line body
    const lineW = 1.4 + 1.1 * inten;
    ctx.fillStyle = `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, ${(0.45 + 0.55 * inten).toFixed(3)})`;
    ctx.fillRect(lx - lineW / 2, stripY, lineW, stripH);

    // Bright hot center slit core
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.82 * inten).toFixed(3)})`;
    ctx.fillRect(lx - 0.45, stripY, 0.9, stripH);
  }
  ctx.restore();

  // Crisp frame around barcode
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
  ctx.lineWidth = 1;
  ctx.strokeRect(stripX, stripY, stripW, stripH);

  // Subtle hairline visible-spectrum reference guide bar right beneath barcode
  const refBarY = stripY + stripH + 2;
  const refGrad = ctx.createLinearGradient(stripX, 0, stripX + stripW, 0);
  for (let i = 0; i <= 16; i += 1) {
    const f = i / 16;
    const rgb = wavelengthToRGB(WHITE_MIN_NM + f * (WHITE_MAX_NM - WHITE_MIN_NM));
    refGrad.addColorStop(f, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.55)`);
  }
  ctx.fillStyle = refGrad;
  ctx.fillRect(stripX, refBarY, stripW, 2.5);

  // Wavelength scale ticks (400, 500, 600, 700 nm)
  ctx.font = "500 8px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#94a3b8';
  ctx.textBaseline = 'top';
  for (const tk of [400, 500, 600, 700]) {
    const tx = stripX + ((tk - WHITE_MIN_NM) / (WHITE_MAX_NM - WHITE_MIN_NM)) * stripW;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.48)';
    ctx.beginPath();
    ctx.moveTo(tx, refBarY + 2.5);
    ctx.lineTo(tx, refBarY + 5.5);
    ctx.stroke();
    ctx.textAlign = tk === 700 ? 'right' : 'center';
    ctx.fillText(tk === 700 ? '700 nm' : String(tk), tx, refBarY + 6.5);
  }

  // Exact nm NIST wavelength chips arranged in a crisp 2-column grid
  const cols = 2;
  const rows = Math.ceil(element.lines.length / cols);
  const padX = 9;
  const gapX = 5;
  const gapY = rows <= 2 ? 6 : 4;
  const cellW = (w - padX * 2 - gapX) / cols;
  const cellH = rows <= 2 ? 30 : 21;
  const yStart = rows <= 2 ? 97 : 93;
  const angleDec = element.angleDecimals ?? 1;

  for (let i = 0; i < element.lines.length; i += 1) {
    const line = element.lines[i];
    const rgb = wavelengthToRGB(line.nm);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = padX + col * (cellW + gapX);
    const cy = yStart + row * (cellH + gapY);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(cx, cy, cellW, cellH, 4);
    ctx.fill();

    ctx.strokeStyle = `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.34)`;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Glowing vertical spectral color swatch bar
    ctx.fillStyle = rgb.css;
    ctx.fillRect(cx + 4, cy + 3.5, 3, cellH - 7);

    const sin1 = (line.nm * 1e-9) / dMeters;
    const theta1Str = Math.abs(sin1) < 1 ? `${radToDeg(Math.asin(sin1)).toFixed(angleDec)}°` : '—';

    if (rows <= 2) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = "700 8.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(line.badgeLabel, cx + 11, cy + 4.5);

      ctx.font = "500 7.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(`θ₁ ${theta1Str}`, cx + 11, cy + 16.5);

      // Compact relative-intensity bar on lower right
      const barMaxW = 24;
      const barX = cx + cellW - barMaxW - 5;
      const barY = cy + 19.5;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fillRect(barX, barY, barMaxW, 3);
      ctx.fillStyle = rgb.css;
      ctx.fillRect(barX, barY, Math.max(2, barMaxW * line.intensity), 3);
    } else {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = "600 8.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(line.badgeLabel, cx + 10.5, cy + cellH / 2 - 0.5);

      ctx.textAlign = 'right';
      ctx.font = "500 7.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = '#7dd3fc';
      ctx.fillText(theta1Str, cx + cellW - 4.5, cy + cellH / 2 - 0.5);

      // Subtle relative-intensity underline along chip bottom
      const barMaxW = cellW - 14;
      ctx.fillStyle = `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.65)`;
      ctx.fillRect(cx + 10, cy + cellH - 2.5, Math.max(3, barMaxW * line.intensity), 1.5);
    }
  }
}

// ─── Module State ────────────────────────────────────────────────────
let uiRef = null;
let rootGroup = null;
let dynamicGroup = null;
let laserModel = null;
let gratingModel = null;
let screenModel = null;
let screenCanvas = null;
let screenCtx = null;
let screenTexture = null;
let screenFaceMat = null;
let gratingDecalTex = null;
let glowDotTex = null;
let specOffCanvas = null;
let specOffCtx = null;
let specOffImg = null;
let incidentBeam = null;
let impactSpotFront = null;
let impactSpotBack = null;
let apertureOffsetX = 1.27;

/**
 * Dispose all children of dynamicGroup without disposing shared glowDotTex.
 */
function clearDynamicGroup() {
  if (!dynamicGroup) return;
  while (dynamicGroup.children.length > 0) {
    const child = dynamicGroup.children[0];
    dynamicGroup.remove(child);
    child.traverse((obj) => {
      if (obj.material && obj.material.map === glowDotTex) {
        obj.material.map = null;
      }
    });
    disposeObject3D(child);
  }
}

export default {
  id: 'diffractionGrating',
  title: 'Diffraction Grating',
  shortTitle: 'Grating',
  formulaPreview: 'd sinθₘ = mλ',
  description:
    'Observe crisp monochromatic principal maxima, continuous dispersed white-light spectra, or authentic NIST atomic emission lamps obeying d sinθₘ = mλ, including higher-order spectral overlap.',
  iconSvg: `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="1.5" y1="9" x2="6.5" y2="9"/><line x1="6.5" y1="2.5" x2="6.5" y2="15.5" stroke-dasharray="1.8 1.5"/><line x1="6.5" y1="9" x2="16.5" y2="9"/><line x1="6.5" y1="9" x2="16" y2="4.2"/><line x1="6.5" y1="9" x2="16" y2="13.8"/><line x1="6.5" y1="9" x2="13.2" y2="1.8" opacity="0.65"/><line x1="6.5" y1="9" x2="13.2" y2="16.2" opacity="0.65"/></svg>`,
  cameraPreset: {
    pos3D: [1.8, 10.2, 18.2],
    target3D: [1.4, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.3, -0.4],
    view2D: 'top',
    orthoHeight: 14.2,
    target2D: [1.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -1.0],
  },
  defaultParams: {
    linesPerMm: 450,
    sourceMode: 'white',
    atomicElement: 'hydrogen',
    wavelength: 550,
    D: 1.0,
  },
  controls: [
    {
      key: 'sourceMode',
      type: 'segmented',
      label: 'Light Source',
      options: [
        { label: 'Monochromatic', value: 'mono' },
        { label: 'White Light', value: 'white' },
        { label: 'Atomic Lamp', value: 'atomic' },
      ],
    },
    {
      key: 'atomicElement',
      type: 'segmented',
      label: 'Atomic Element',
      options: [
        { label: 'Hydrogen', value: 'hydrogen' },
        { label: 'Sodium', value: 'sodium' },
        { label: 'Mercury', value: 'mercury' },
        { label: 'Neon', value: 'neon' },
      ],
      enabledWhen: (p) => p.sourceMode === 'atomic',
      hint: 'Discrete atomic emission lines obeying d sinθₘ = mλ',
    },
    {
      key: 'linesPerMm',
      type: 'range',
      label: 'Grating Density',
      min: 100,
      max: 800,
      step: 10,
      unit: 'lines/mm',
      decimals: 0,
      hint: 'Higher density increases angular dispersion (smaller d).',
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
      key: 'D',
      type: 'range',
      label: 'Screen Distance D',
      min: 0.4,
      max: 2.0,
      step: 0.05,
      unit: 'm',
      decimals: 2,
    },
  ],

  async init(scene, ui) {
    uiRef = ui;
    rootGroup = new THREE.Group();
    rootGroup.name = 'diffractionGratingRoot';
    scene.add(rootGroup);

    dynamicGroup = new THREE.Group();
    dynamicGroup.name = 'diffractionGratingDynamic';
    rootGroup.add(dynamicGroup);

    const [laser, grating, screen] = await Promise.all([
      loadAsset('laserSource', { color: 0xffffff }),
      loadAsset('slitPlate'),
      loadAsset('viewingScreen', { width: SCREEN_WIDTH, height: SCREEN_HEIGHT }),
    ]);

    laserModel = laser;
    gratingModel = grating;
    screenModel = screen;

    laserModel.position.set(LASER_X, 0, 0);
    gratingModel.position.set(GRATING_X, 0, 0);
    screenModel.position.set(GRATING_X + computeScreenOffset(1.0), 0, 0);

    apertureOffsetX = laserModel.userData?.apertureOffset?.x ?? 1.27;

    // Add shimmering iridescent vertical-grooves decal on both faces of the grating plate
    gratingDecalTex = createGratingDecalTexture();
    const plateW = gratingModel.userData?.plateWidth ?? 3.2;
    const plateH = gratingModel.userData?.plateHeight ?? 2.9;
    const decalGeom = new THREE.PlaneGeometry(plateW - 0.16, plateH - 0.16);
    const decalMat = new THREE.MeshStandardMaterial({
      map: gratingDecalTex,
      emissiveMap: gratingDecalTex,
      emissive: new THREE.Color(0x94a3b8),
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.65,
      transparent: true,
      opacity: 0.94,
    });

    const frontDecal = new THREE.Mesh(decalGeom, decalMat);
    frontDecal.rotation.y = -Math.PI / 2;
    frontDecal.position.set(-0.078, AXIS_Y, 0);
    frontDecal.renderOrder = 3;
    gratingModel.add(frontDecal);

    const backDecal = new THREE.Mesh(decalGeom, decalMat);
    backDecal.rotation.y = Math.PI / 2;
    backDecal.position.set(0.078, AXIS_Y, 0);
    backDecal.renderOrder = 3;
    gratingModel.add(backDecal);

    // Prepare high-res viewing screen CanvasTexture (1024 x 512)
    screenCanvas = document.createElement('canvas');
    screenCanvas.width = CANVAS_W;
    screenCanvas.height = CANVAS_H;
    screenCtx = screenCanvas.getContext('2d');
    screenTexture = new THREE.CanvasTexture(screenCanvas);
    screenTexture.colorSpace = THREE.SRGBColorSpace;
    screenTexture.anisotropy = 8;

    screenFaceMat = new THREE.MeshStandardMaterial({
      map: screenTexture,
      emissiveMap: screenTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.92,
      roughness: 0.85,
      metalness: 0.05,
    });

    let screenFace = screenModel.userData?.screenFace;
    if (!screenFace) {
      screenModel.traverse((obj) => {
        if (obj.isMesh && obj.name === 'screenFace') screenFace = obj;
      });
    }
    if (screenFace) {
      if (screenFace.material && screenFace.material.dispose) screenFace.material.dispose();
      screenFace.material = screenFaceMat;
    }

    // Shared glow dot sprites where incident beam strikes the grating
    glowDotTex = createGlowDotTexture();
    const spotMatFront = new THREE.SpriteMaterial({
      map: glowDotTex,
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
    });
    impactSpotFront = new THREE.Sprite(spotMatFront);
    impactSpotFront.position.set(GRATING_X - 0.095, AXIS_Y, 0);
    impactSpotFront.scale.set(0.55, 0.55, 1);
    impactSpotFront.renderOrder = 10;

    const spotMatBack = spotMatFront.clone();
    impactSpotBack = new THREE.Sprite(spotMatBack);
    impactSpotBack.position.set(GRATING_X + 0.095, AXIS_Y, 0);
    impactSpotBack.scale.set(0.65, 0.65, 1);
    impactSpotBack.renderOrder = 10;

    // Persistent incident collimated beam from laser emitter to grating
    incidentBeam = createLaserRay(0xffffff, 0.044, 0.125);

    rootGroup.add(laserModel, gratingModel, screenModel, incidentBeam, impactSpotFront, impactSpotBack);
  },

  update(params) {
    if (!rootGroup || !dynamicGroup || !screenCtx) return;

    const linesPerMm = Number(params.linesPerMm) || 450;
    const sourceMode =
      params.sourceMode === 'mono'
        ? 'mono'
        : params.sourceMode === 'atomic'
          ? 'atomic'
          : 'white';
    const element = ATOMIC_ELEMENTS[params.atomicElement] || ATOMIC_ELEMENTS.hydrogen;
    const wavelength = Number(params.wavelength) || 550;
    const D = Number(params.D) || 1.0;

    const dMeters = 1e-3 / Math.max(1, linesPerMm);
    const dUm = dMeters * 1e6;
    const screenOffset = computeScreenOffset(D);
    const screenX = GRATING_X + screenOffset;

    screenModel.position.set(screenX, 0, 0);

    // Clear previous dynamic beams, rainbow ribbons, dots, and sprites cleanly
    clearDynamicGroup();

    // Update source emitter color and incident beam
    const isMono = sourceMode === 'mono';
    const isAtomic = sourceMode === 'atomic';
    const monoRgb = wavelengthToRGB(wavelength);
    const beamHex = isMono ? monoRgb.hex : isAtomic ? element.lampRgb.hex : 0xffffff;

    if (typeof laserModel.userData?.setColor === 'function') {
      laserModel.userData.setColor(beamHex);
    }
    impactSpotFront.material.color.setHex(beamHex);
    impactSpotBack.material.color.setHex(beamHex);
    incidentBeam.setEndpoints(
      new THREE.Vector3(LASER_X + apertureOffsetX, AXIS_Y, 0),
      new THREE.Vector3(GRATING_X - 0.08, AXIS_Y, 0),
      1.0,
      beamHex
    );

    // Draw dark screen background, reticle, and exact angle ticks
    drawScreenBackdropAndTicks(screenCtx, screenOffset, dMeters, D);

    const origin = new THREE.Vector3(GRATING_X, AXIS_Y, 0);

    if (isMono) {
      if (typeof uiRef?.setImagePreview === 'function') {
        uiRef.setImagePreview(null);
      }
      // ─── Monochromatic Laser Mode ─────────────────────────────────
      const { maxOrder, orders } = gratingOrderAngles(linesPerMm, wavelength);
      const onScreenLabels = [];
      const placedOffLabels = [];
      const tableRows = [];
      let offScreenCount = 0;

      for (const order of orders) {
        const { m, sinTheta, thetaRad, thetaDeg } = order;
        const absM = Math.abs(m);
        const cosT = Math.cos(thetaRad);
        const zHit = screenOffset * Math.tan(thetaRad);
        const hitsScreen = Math.abs(zHit) <= SCREEN_HALF_W;
        const orderOpacity = m === 0 ? 1.0 : Math.max(0.42, 0.96 - absM * 0.12);

        tableRows.push([
          m === 0 ? '0' : m > 0 ? `+${m}` : `${m}`,
          m === 0 ? '0.000' : `${sinTheta > 0 ? '+' : ''}${sinTheta.toFixed(3)}`,
          { text: formatSignedAngle(m, thetaDeg), tone: 'accent' },
          hitsScreen
            ? { text: 'On Screen', tone: 'emerald' }
            : { text: 'Off Screen', tone: 'amber' },
        ]);

        const rayLen = hitsScreen
          ? screenOffset / cosT
          : Math.min(MAX_OFFSCREEN_LEN, screenOffset / cosT);

        const endPt = new THREE.Vector3(
          GRATING_X + rayLen * cosT,
          AXIS_Y,
          rayLen * sinTheta
        );

        const rayRadius = m === 0 ? 0.044 : 0.032;
        const glowRadius = m === 0 ? 0.125 : 0.088;
        const ray = createLaserRay(monoRgb.hex, rayRadius, glowRadius);
        ray.setEndpoints(origin, endPt, hitsScreen ? orderOpacity : orderOpacity * 0.56, monoRgb.hex);
        dynamicGroup.add(ray);

        if (hitsScreen) {
          const px = ((zHit / SCREEN_WIDTH) + 0.5) * CANVAS_W;
          paintMonoFringe(screenCtx, px, monoRgb, orderOpacity, m === 0);

          // Glowing impact sprite directly on screen surface
          const hitDot = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowDotTex,
              color: monoRgb.hex,
              blending: THREE.AdditiveBlending,
              transparent: true,
              opacity: 0.92 * orderOpacity,
              depthWrite: false,
              toneMapped: false,
            })
          );
          hitDot.position.set(screenX - 0.04, AXIS_Y, zHit);
          const s = m === 0 ? 0.58 : 0.44;
          hitDot.scale.set(s, s, 1);
          hitDot.renderOrder = 12;
          dynamicGroup.add(hitDot);

          onScreenLabels.push({ m, zHit, thetaDeg });
        } else {
          offScreenCount += 1;
          // Dashed continuation cue + tip indicator for wide orders past the screen
          const cueLen = Math.min(rayLen + 0.55, MAX_OFFSCREEN_LEN + 0.55);
          const cueEnd = new THREE.Vector3(
            GRATING_X + cueLen * cosT,
            AXIS_Y,
            cueLen * sinTheta
          );
          const dashedCue = createDashedLine(endPt, cueEnd, monoRgb.hex, 0.16, 0.12, 0.52);
          dynamicGroup.add(dashedCue);

          const tipDot = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: glowDotTex,
              color: monoRgb.hex,
              blending: THREE.AdditiveBlending,
              transparent: true,
              opacity: 0.65,
              depthWrite: false,
              toneMapped: false,
            })
          );
          tipDot.position.copy(endPt);
          tipDot.scale.set(0.32, 0.32, 1);
          tipDot.renderOrder = 11;
          dynamicGroup.add(tipDot);

          const lx = cueEnd.x + 0.22 * cosT;
          const lz = cueEnd.z + 0.22 * sinTheta;
          let offTier = 0;
          for (const prev of placedOffLabels) {
            if (Math.abs(prev.x - lx) < 1.3 && Math.abs(prev.z - lz) < 1.1 && prev.tier === offTier) {
              offTier += 1;
            }
          }
          placedOffLabels.push({ x: lx, z: lz, tier: offTier });

          const sign = m > 0 ? '+' : '';
          const offLabel = createTextSprite(`m=${sign}${m} · ${Math.abs(thetaDeg).toFixed(1)}°`, {
            fontSize: 25,
            color: '#f8fafc',
            bg: 'rgba(15, 23, 42, 0.88)',
            borderColor: monoRgb.css,
            paddingX: 11,
            paddingY: 6,
            scale: 0.0098,
          });
          offLabel.position.set(lx, AXIS_Y + 0.48 + offTier * 0.54, lz);
          dynamicGroup.add(offLabel);
        }
      }

      // Place crisp floating order labels near the screen with gentle staggering to prevent overlap
      onScreenLabels.sort((a, b) => a.zHit - b.zHit);
      const labelStride = onScreenLabels.length > 21 ? 4 : onScreenLabels.length > 13 ? 2 : 1;
      const placedPos = [];
      for (const item of onScreenLabels) {
        const { m, zHit } = item;
        const absM = Math.abs(m);
        if (labelStride > 1 && absM > 1 && absM % labelStride !== 0) continue;

        let tier = 0;
        for (const prev of placedPos) {
          if (Math.abs(prev.z - zHit) < 1.05 && prev.tier === tier) {
            tier += 1;
          }
        }
        if (tier > 3) continue;
        placedPos.push({ z: zHit, tier });

        const sign = m > 0 ? '+' : '';
        const text = m === 0 ? 'm = 0' : `m = ${sign}${m}`;
        const label = createTextSprite(text, {
          fontSize: 28,
          color: m === 0 ? '#ffffff' : '#f1f5f9',
          bg: 'rgba(8, 13, 24, 0.86)',
          borderColor: m === 0 ? 'rgba(226, 232, 240, 0.72)' : monoRgb.css,
          paddingX: 12,
          paddingY: 7,
          scale: 0.0102,
        });
        label.position.set(screenX - 0.15, AXIS_Y + 2.18 + tier * 0.58, zHit);
        dynamicGroup.add(label);
      }

      const firstOrder = orders.find((o) => o.m === 1);
      const theta1Text = firstOrder ? `${firstOrder.thetaDeg.toFixed(1)}°` : 'N/A';
      const totalMaxima = maxOrder * 2 + 1;
      const anglesSummary = formatMaximaSummary(orders);
      const screenNote =
        offScreenCount > 0
          ? `${totalMaxima} principal maxima exist; ${offScreenCount} wide order${offScreenCount > 1 ? 's' : ''} pass past the screen edges.`
          : `All ${totalMaxima} principal maxima fall on the viewing screen at λ = ${wavelength} nm.`;
      const noteText = anglesSummary ? `${anglesSummary} — ${screenNote}` : screenNote;

      uiRef.setHUD({
        formulaLatex: 'd \\sin\\theta_m = m\\lambda',
        formulaText: 'd sinθₘ = mλ',
        badge: { text: `m = ±${maxOrder}`, tone: 'info' },
        metrics: [
          { label: 'Grating d', value: `${dUm.toFixed(2)} µm` },
          { label: 'Density', value: `${linesPerMm} lines/mm` },
          { label: 'Max Order', value: `±${maxOrder}` },
          { label: 'θ₁', value: theta1Text, tone: 'accent' },
          { label: 'Source', value: `${wavelength} nm` },
        ],
        note: noteText,
      });

      if (typeof uiRef.setGraph === 'function') {
        const slope = (wavelength * 1e-9) / dMeters;
        const axis = computeOrderAxis(maxOrder);
        const monoLine = buildLineSeries(slope, axis.xMax, monoRgb.css, 2.0);
        uiRef.setGraph({
          title: 'sin θₘ vs Order m',
          subtitle: `d sinθₘ = mλ · slope λ/d = ${slope.toFixed(3)}`,
          xMin: axis.xMin,
          xMax: axis.xMax,
          yMin: -1.5,
          yMax: 1.5,
          xTicks: axis.xTicks,
          yTicks: 6,
          xLabel: 'Diffraction Order m',
          yLabel: 'sin θₘ',
          formatX: (v) => (Math.abs(v) < 1e-6 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`),
          formatY: (v) => (Math.abs(v) < 1e-6 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`),
          guides: buildSinThetaGuides(),
          series: monoLine ? [monoLine] : [],
          scatter: orders.map((o) => ({
            x: o.m,
            y: o.sinTheta,
            color: monoRgb.css,
            r: 4.2,
          })),
          table: {
            title: `All Principal Maxima Angles (λ = ${wavelength} nm, ${totalMaxima} total)`,
            headers: ['Order m', 'sin θₘ', 'Angle θₘ', 'Screen?'],
            rows: tableRows,
          },
        });
      }
    } else if (isAtomic) {
      // ─── Atomic Emission Lamp Mode (NIST Discrete Spectra) ───────
      const lampRgb = element.lampRgb;
      const lineCount = element.lines.length;
      const angleDec = element.angleDecimals ?? 1;

      // Central m = 0 beam glowing in the blended discharge-lamp hue
      const centralRay = createLaserRay(lampRgb.hex, 0.046, 0.135);
      centralRay.setEndpoints(origin, new THREE.Vector3(screenX, AXIS_Y, 0), 1.0, lampRgb.hex);
      dynamicGroup.add(centralRay);

      const centerDot = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowDotTex,
          color: lampRgb.hex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          toneMapped: false,
        })
      );
      centerDot.position.set(screenX - 0.04, AXIS_Y, 0);
      centerDot.scale.set(0.6, 0.6, 1);
      centerDot.renderOrder = 14;
      dynamicGroup.add(centerDot);

      const centerLabel = createTextSprite('m = 0', {
        fontSize: 28,
        color: '#ffffff',
        bg: 'rgba(8, 13, 24, 0.86)',
        borderColor: lampRgb.css,
        paddingX: 12,
        paddingY: 7,
        scale: 0.0102,
      });
      centerLabel.position.set(screenX - 0.15, AXIS_Y + 2.15, 0);
      dynamicGroup.add(centerLabel);

      // Paint central m = 0 discharge slit fringe on viewing screen
      paintAtomicLine(screenCtx, CANVAS_W / 2, lampRgb, 1.0, true);

      // Track per-order anchors for clean floating labels, graph data, and screen callouts
      const lineOrderData = [];
      let maxOrderAtomic = 0;
      let totalSpectralRays = 0;
      const onScreenOrderAnchors = new Map();
      const offScreenOrderAnchors = new Map();
      const firstOrderScreenTags = [];

      for (let lineIdx = 0; lineIdx < lineCount; lineIdx += 1) {
        const line = element.lines[lineIdx];
        const rgb = wavelengthToRGB(line.nm);
        const { maxOrder, orders } = gratingOrderAngles(linesPerMm, line.nm);
        if (maxOrder > maxOrderAtomic) maxOrderAtomic = maxOrder;
        lineOrderData.push({ line, rgb, maxOrder, orders });

        // Sub-millimeter vertical separation prevents z-fighting on tight doublets (e.g. Na D1/D2)
        const yOffset = (lineIdx - (lineCount - 1) / 2) * 0.0025;
        const lineOrigin = new THREE.Vector3(GRATING_X, AXIS_Y + yOffset, 0);

        for (const order of orders) {
          const { m, sinTheta, thetaRad, thetaDeg } = order;
          if (m === 0) continue;

          totalSpectralRays += 1;
          const absM = Math.abs(m);
          const cosT = Math.cos(thetaRad);
          const zHit = screenOffset * Math.tan(thetaRad);
          const hitsScreen = Math.abs(zHit) <= SCREEN_HALF_W;

          const orderFalloff = Math.max(0.32, 1.0 - (absM - 1) * 0.13);
          const strength = Math.max(0.22, line.intensity * orderFalloff);
          const rayLen = hitsScreen
            ? screenOffset / cosT
            : Math.min(MAX_OFFSCREEN_LEN, screenOffset / cosT);

          const endPt = new THREE.Vector3(
            GRATING_X + rayLen * cosT,
            AXIS_Y + yOffset,
            rayLen * sinTheta
          );

          const rayRadius = 0.017 + 0.012 * line.intensity;
          const glowRadius = 0.048 + 0.032 * line.intensity;
          const ray = createLaserRay(rgb.hex, rayRadius, glowRadius);
          ray.setEndpoints(
            lineOrigin,
            endPt,
            hitsScreen ? strength : strength * 0.52,
            rgb.hex
          );
          dynamicGroup.add(ray);

          if (hitsScreen) {
            const px = ((zHit / SCREEN_WIDTH) + 0.5) * CANVAS_W;
            paintAtomicLine(screenCtx, px, rgb, strength, false);

            const hitDot = new THREE.Sprite(
              new THREE.SpriteMaterial({
                map: glowDotTex,
                color: rgb.hex,
                blending: THREE.AdditiveBlending,
                transparent: true,
                opacity: Math.min(0.95, 0.88 * strength),
                depthWrite: false,
                toneMapped: false,
              })
            );
            hitDot.position.set(screenX - 0.04, AXIS_Y + yOffset, zHit);
            const dotScale = 0.24 + 0.16 * line.intensity;
            hitDot.scale.set(dotScale, dotScale, 1);
            hitDot.renderOrder = 12;
            dynamicGroup.add(hitDot);

            if (absM === 1) {
              firstOrderScreenTags.push({
                px,
                label: line.label === line.nm.toFixed(1) ? `${line.nm.toFixed(1)}` : `${line.label}`,
                rgb,
                intensity: line.intensity,
              });
            }

            const prevAnchor = onScreenOrderAnchors.get(m);
            if (!prevAnchor || line.intensity > prevAnchor.intensity) {
              onScreenOrderAnchors.set(m, { m, zHit, thetaDeg, intensity: line.intensity, css: rgb.css });
            }
          } else {
            const cueLen = Math.min(rayLen + 0.48, MAX_OFFSCREEN_LEN + 0.48);
            const cueEnd = new THREE.Vector3(
              GRATING_X + cueLen * cosT,
              AXIS_Y + yOffset,
              cueLen * sinTheta
            );
            const dashedCue = createDashedLine(
              endPt,
              cueEnd,
              rgb.hex,
              0.15,
              0.12,
              Math.max(0.24, 0.46 * strength)
            );
            dynamicGroup.add(dashedCue);

            const tipDot = new THREE.Sprite(
              new THREE.SpriteMaterial({
                map: glowDotTex,
                color: rgb.hex,
                blending: THREE.AdditiveBlending,
                transparent: true,
                opacity: Math.max(0.32, 0.62 * strength),
                depthWrite: false,
                toneMapped: false,
              })
            );
            tipDot.position.copy(endPt);
            tipDot.scale.set(0.24, 0.24, 1);
            tipDot.renderOrder = 11;
            dynamicGroup.add(tipDot);

            const prevOff = offScreenOrderAnchors.get(m);
            if (!prevOff || line.intensity > prevOff.intensity) {
              offScreenOrderAnchors.set(m, {
                m,
                lx: cueEnd.x + 0.2 * cosT,
                lz: cueEnd.z + 0.2 * sinTheta,
                thetaDeg,
                intensity: line.intensity,
                css: rgb.css,
              });
            }
          }
        }
      }

      // Paint crisp non-overlapping m = 0 and m = ±1 wavelength tags along top edge of screen canvas
      screenCtx.save();
      screenCtx.globalCompositeOperation = 'source-over';
      screenCtx.font = "600 13px 'JetBrains Mono', monospace";
      screenCtx.textAlign = 'center';
      screenCtx.textBaseline = 'middle';

      screenCtx.fillStyle = lampRgb.css;
      screenCtx.fillText('m=0', CANVAS_W / 2, 46);

      firstOrderScreenTags.sort((a, b) => b.intensity - a.intensity);
      const placedTagX = [CANVAS_W / 2];
      for (const tag of firstOrderScreenTags) {
        if (tag.px < 46 || tag.px > CANVAS_W - 46) continue;
        if (placedTagX.some((prevPx) => Math.abs(prevPx - tag.px) < 48)) continue;
        placedTagX.push(tag.px);
        screenCtx.fillStyle = tag.rgb.css;
        screenCtx.fillText(tag.label, tag.px, 46);
      }
      screenCtx.restore();

      // Place clean floating order labels above on-screen orders (with stride when many orders exist)
      const onOrderList = Array.from(onScreenOrderAnchors.values()).sort((a, b) => a.zHit - b.zHit);
      const orderStride = maxOrderAtomic > 10 ? 3 : maxOrderAtomic > 6 ? 2 : 1;
      const placedOnScreen = [];
      for (const item of onOrderList) {
        const absM = Math.abs(item.m);
        if (orderStride > 1 && absM > 1 && absM % orderStride !== 0) continue;

        let tier = 0;
        for (const prev of placedOnScreen) {
          if (Math.abs(prev.z - item.zHit) < 1.05 && prev.tier === tier) tier += 1;
        }
        if (tier > 3) continue;
        placedOnScreen.push({ z: item.zHit, tier });

        const signStr = item.m > 0 ? `+${item.m}` : `${item.m}`;
        const label = createTextSprite(`m = ${signStr}`, {
          fontSize: 26,
          color: '#f8fafc',
          bg: 'rgba(8, 13, 24, 0.86)',
          borderColor: item.css,
          paddingX: 11,
          paddingY: 6,
          scale: 0.0098,
        });
        label.position.set(screenX - 0.15, AXIS_Y + 2.18 + tier * 0.58, item.zHit);
        dynamicGroup.add(label);
      }

      // Place clean floating labels for off-screen orders (when no lines of that order hit the screen)
      const placedOffAtomic = [];
      const offOrderList = Array.from(offScreenOrderAnchors.values()).sort(
        (a, b) => Math.abs(a.m) - Math.abs(b.m)
      );
      for (const item of offOrderList) {
        if (onScreenOrderAnchors.has(item.m)) continue;
        const absM = Math.abs(item.m);
        if (orderStride > 1 && absM > 2 && absM % orderStride !== 0) continue;

        let tier = 0;
        for (const prev of placedOffAtomic) {
          if (Math.abs(prev.x - item.lx) < 1.3 && Math.abs(prev.z - item.lz) < 1.1 && prev.tier === tier) {
            tier += 1;
          }
        }
        if (tier > 2) continue;
        placedOffAtomic.push({ x: item.lx, z: item.lz, tier });

        const signStr = item.m > 0 ? `+${item.m}` : `${item.m}`;
        const offLabel = createTextSprite(`m=${signStr} · ${Math.abs(item.thetaDeg).toFixed(1)}°`, {
          fontSize: 24,
          color: '#f8fafc',
          bg: 'rgba(15, 23, 42, 0.88)',
          borderColor: item.css,
          paddingX: 10,
          paddingY: 5,
          scale: 0.0094,
        });
        offLabel.position.set(item.lx, AXIS_Y + 0.48 + tier * 0.52, item.lz);
        dynamicGroup.add(offLabel);
      }

      // HUD metrics & physical summary note
      const dominantData = lineOrderData.reduce(
        (best, cur) => (cur.line.intensity > best.line.intensity ? cur : best),
        lineOrderData[0]
      );
      const domFirst = dominantData.orders.find((o) => o.m === 1);
      const theta1DomText = domFirst ? `${domFirst.thetaDeg.toFixed(angleDec)}°` : 'N/A';

      const m1SummaryParts = lineOrderData.map(({ line, orders }) => {
        const o1 = orders.find((o) => o.m === 1);
        const tag = line.label === line.nm.toFixed(1) ? `${line.nm.toFixed(1)} nm` : line.label;
        return o1 ? `${tag} ${o1.thetaDeg.toFixed(angleDec)}°` : `${tag} —`;
      });

      const minNmLine = element.lines.reduce((a, b) => (a.nm < b.nm ? a : b));
      const maxNmLine = element.lines.reduce((a, b) => (a.nm > b.nm ? a : b));
      let atomicInsight = `Central m=0 glows ${element.dischargeDesc}; ${totalSpectralRays} discrete spectral rays fan out across orders m = ±1 to ±${maxOrderAtomic}.`;
      const sin2Max = (2 * maxNmLine.nm * 1e-9) / dMeters;
      const sin3Min = (3 * minNmLine.nm * 1e-9) / dMeters;
      if (sin2Max < 1 && sin3Min < 1 && sin2Max > sin3Min) {
        const t2 = radToDeg(Math.asin(sin2Max)).toFixed(1);
        const t3 = radToDeg(Math.asin(sin3Min)).toFixed(1);
        atomicInsight = `Central m=0 glows ${element.dischargeDesc}. Overlap: m=2 ${maxNmLine.nm.toFixed(1)} nm (${t2}°) passes m=3 ${minNmLine.nm.toFixed(1)} nm (${t3}°).`;
      }

      uiRef.setHUD({
        formulaLatex: 'd \\sin\\theta_m = m\\lambda_k',
        formulaText: 'd sinθₘ = mλₖ',
        badge: { text: `${element.shortName} Emission`, tone: 'info' },
        metrics: [
          { label: 'Grating d', value: `${dUm.toFixed(2)} µm` },
          { label: 'Density', value: `${linesPerMm} lines/mm` },
          { label: 'NIST Lines', value: `${lineCount}` },
          { label: 'Max Order', value: `±${maxOrderAtomic}` },
          { label: `θ₁ (${dominantData.line.label})`, value: theta1DomText, tone: 'accent' },
        ],
        note: `m=±1: ${m1SummaryParts.join(' · ')} — ${atomicInsight}`,
      });

      // Spectrometer Strip Preview (classic black-background barcode labeled with exact nm)
      if (typeof uiRef?.setImagePreview === 'function') {
        uiRef.setImagePreview({
          title: `${element.shortName} Spectrometer`,
          badge: `${lineCount} NIST lines`,
          badgeTone: element.badgeTone,
          caption: `${element.caption} · d = ${dUm.toFixed(2)} µm`,
          draw: (ctx, w, h) => drawAtomicSpectrometerPreview(ctx, w, h, element, dMeters),
        });
      }

      // Lab Graph (sin θₘ vs m): one colored line + scatter dots per emission wavelength
      // plus complete maxima angles table listing every emission line's exact m = ±1, ±2, ±3 angles
      if (typeof uiRef.setGraph === 'function') {
        const axis = computeOrderAxis(maxOrderAtomic);
        const series = [];
        const scatter = [];
        const atomicTableRows = [];

        for (const { line, rgb, maxOrder, orders } of lineOrderData) {
          const slope = (line.nm * 1e-9) / dMeters;
          const lineSeries = buildLineSeries(
            slope,
            axis.xMax,
            rgb.css,
            line.intensity >= 0.7 ? 1.9 : 1.4
          );
          if (lineSeries) series.push(lineSeries);

          for (const o of orders) {
            if (o.m === 0) continue;
            scatter.push({
              x: o.m,
              y: o.sinTheta,
              color: rgb.css,
              r: 2.8 + line.intensity * 1.4,
            });
          }

          const orderMap = new Map(orders.map((o) => [o.m, o]));
          const cellFor = (mTarget) => {
            const found = orderMap.get(mTarget);
            if (!found) return '—';
            return { text: formatPmAngle(found.thetaDeg, angleDec), tone: line.tone };
          };

          atomicTableRows.push([
            { text: line.tableLabel, tone: line.tone },
            cellFor(1),
            cellFor(2),
            cellFor(3),
            `±${maxOrder}`,
          ]);
        }

        // Single blended discharge-lamp dot at origin (m = 0, sin θ = 0)
        scatter.push({
          x: 0,
          y: 0,
          color: lampRgb.css,
          r: 4.5,
        });

        uiRef.setGraph({
          title: `sin θₘ vs Order m (${element.shortName})`,
          subtitle: `${element.name} · ${lineCount} NIST lines · d = ${dUm.toFixed(2)} µm`,
          xMin: axis.xMin,
          xMax: axis.xMax,
          yMin: -1.5,
          yMax: 1.5,
          xTicks: axis.xTicks,
          yTicks: 6,
          xLabel: 'Diffraction Order m',
          yLabel: 'sin θₘ',
          formatX: (v) => (Math.abs(v) < 1e-6 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`),
          formatY: (v) => (Math.abs(v) < 1e-6 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`),
          guides: buildSinThetaGuides(),
          series,
          scatter,
          table: {
            title: `${element.shortName} Emission Maxima (m = 0 at 0.0° · ±1, ±2, ±3)`,
            headers: ['Line (nm)', 'm = ±1', 'm = ±2', 'm = ±3', 'Max m'],
            rows: atomicTableRows,
          },
        });
      }
    } else {
      if (typeof uiRef?.setImagePreview === 'function') {
        uiRef.setImagePreview(null);
      }
      // ─── White Light Dispersion Mode ─────────────────────────────
      const maxOrderWhite = Math.floor(dMeters / (WHITE_MIN_NM * 1e-9) - 1e-9);
      const visualMax = Math.min(maxOrderWhite, MAX_VISUAL_WHITE_ORDER);

      // Central m = 0 pure white beam straight to screen
      const centralRay = createLaserRay(0xffffff, 0.048, 0.14);
      centralRay.setEndpoints(origin, new THREE.Vector3(screenX, AXIS_Y, 0), 1.0, 0xffffff);
      dynamicGroup.add(centralRay);

      const centerDot = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowDotTex,
          color: 0xffffff,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          toneMapped: false,
        })
      );
      centerDot.position.set(screenX - 0.04, AXIS_Y, 0);
      centerDot.scale.set(0.62, 0.62, 1);
      centerDot.renderOrder = 14;
      dynamicGroup.add(centerDot);

      const centerLabel = createTextSprite('m = 0', {
        fontSize: 28,
        color: '#ffffff',
        bg: 'rgba(8, 13, 24, 0.86)',
        borderColor: 'rgba(248, 250, 252, 0.72)',
        paddingX: 12,
        paddingY: 7,
        scale: 0.0102,
      });
      centerLabel.position.set(screenX - 0.15, AXIS_Y + 2.15, 0);
      dynamicGroup.add(centerLabel);

      // Continuous additive rainbow spectra on viewing screen
      paintWhiteLightSpectra(screenCtx, screenOffset, dMeters, maxOrderWhite);

      // Continuous dispersed rainbow fan meshes for m = ±1, ±2, ...
      const greenMidRgb = wavelengthToRGB(550);
      const labelPositions = [];

      for (let absM = 1; absM <= visualMax; absM += 1) {
        const intensityScale = Math.max(0.30, 0.96 - (absM - 1) * 0.16);
        for (const sign of [-1, 1]) {
          const m = sign * absM;
          const fanMesh = buildRainbowFanMesh(m, dMeters, screenOffset, intensityScale);
          if (fanMesh) dynamicGroup.add(fanMesh);

          // Order label anchored at green 550 nm midpoint
          const sinGreen = (m * 550e-9) / dMeters;
          if (Math.abs(sinGreen) < 0.99) {
            const thetaGreen = Math.asin(sinGreen);
            const zGreen = screenOffset * Math.tan(thetaGreen);
            const hitsScreen = Math.abs(zGreen) <= SCREEN_HALF_W;
            const rLabel = hitsScreen
              ? screenOffset / Math.cos(thetaGreen)
              : Math.min(MAX_OFFSCREEN_LEN, screenOffset / Math.cos(thetaGreen));

            const lx = GRATING_X + rLabel * Math.cos(thetaGreen);
            const lz = rLabel * Math.sin(thetaGreen);
            let tier = 0;
            for (const prev of labelPositions) {
              if (Math.abs(prev.z - lz) < 1.15 && Math.abs(prev.x - lx) < 1.15 && prev.tier === tier) {
                tier += 1;
              }
            }
            labelPositions.push({ x: lx, z: lz, tier });

            const signStr = m > 0 ? `+${m}` : `${m}`;
            const text = hitsScreen
              ? `m = ${signStr}`
              : `m = ${signStr} · ${Math.abs(radToDeg(thetaGreen)).toFixed(1)}°`;
            const label = createTextSprite(text, {
              fontSize: 26,
              color: '#f8fafc',
              bg: 'rgba(8, 13, 24, 0.86)',
              borderColor: greenMidRgb.css,
              paddingX: 11,
              paddingY: 6,
              scale: 0.0098,
            });
            label.position.set(
              hitsScreen ? screenX - 0.15 : lx,
              hitsScreen ? AXIS_Y + 2.18 + tier * 0.58 : AXIS_Y + 0.54 + tier * 0.52,
              lz
            );
            dynamicGroup.add(label);
          }
        }
      }

      // Compute first-order white light angular range (380–700 nm)
      const sinV1 = (WHITE_MIN_NM * 1e-9) / dMeters;
      const sinR1 = (WHITE_MAX_NM * 1e-9) / dMeters;
      let theta1Range = 'N/A';
      if (sinV1 < 1 && sinR1 < 1) {
        theta1Range = `${radToDeg(Math.asin(sinV1)).toFixed(1)}°–${radToDeg(Math.asin(sinR1)).toFixed(1)}°`;
      } else if (sinV1 < 1) {
        theta1Range = `${radToDeg(Math.asin(sinV1)).toFixed(1)}°–>90°`;
      }

      const greenOrders = gratingOrderAngles(linesPerMm, 550).orders;
      const greenSummary = formatMaximaSummary(greenOrders, 'Maxima θ (550 nm)');

      // Explain overlapping m = 2 and m = 3 spectra accurately
      let overlapNote =
        'Central m = 0 stays white while higher orders spread violet (380 nm) nearest center to red (700 nm) farthest.';
      if (maxOrderWhite >= 3) {
        const sin3V = (3 * WHITE_MIN_NM * 1e-9) / dMeters;
        const sin2R = (2 * WHITE_MAX_NM * 1e-9) / dMeters;
        const theta3V = radToDeg(Math.asin(Math.min(1, sin3V))).toFixed(1);
        if (sin2R < 1) {
          const theta2R = radToDeg(Math.asin(sin2R)).toFixed(1);
          overlapNote = `Overlap: m=2 red (${theta2R}°) passes m=3 violet (${theta3V}°).`;
        } else {
          overlapNote = `Overlap: m=2 and m=3 spectra overlap beyond ${theta3V}°.`;
        }
      }
      const noteText = greenSummary ? `${greenSummary} — ${overlapNote}` : overlapNote;

      uiRef.setHUD({
        formulaLatex: 'd \\sin\\theta_m = m\\lambda',
        formulaText: 'd sinθₘ = mλ',
        badge: { text: 'Continuous Spectrum', tone: 'warn' },
        metrics: [
          { label: 'Grating d', value: `${dUm.toFixed(2)} µm` },
          { label: 'Density', value: `${linesPerMm} lines/mm` },
          { label: 'Max Order', value: `±${maxOrderWhite} (380 nm)` },
          { label: 'θ₁ (380–700 nm)', value: theta1Range, tone: 'accent' },
          { label: 'Source', value: 'White Light' },
        ],
        note: noteText,
      });

      if (typeof uiRef.setGraph === 'function') {
        const axis = computeOrderAxis(maxOrderWhite);
        const series = [];
        const scatter = [];
        const slopeParts = [];

        for (const spec of WHITE_REF_WAVELENGTHS) {
          const rgb = wavelengthToRGB(spec.nm);
          const slope = (spec.nm * 1e-9) / dMeters;
          slopeParts.push(`${spec.nm === 380 ? 'V' : spec.nm === 550 ? 'G' : 'R'} ${slope.toFixed(2)}`);
          const line = buildLineSeries(slope, axis.xMax, rgb.css, 1.85);
          if (line) series.push(line);

          const { orders: refOrders } = gratingOrderAngles(linesPerMm, spec.nm);
          for (const o of refOrders) {
            scatter.push({
              x: o.m,
              y: o.sinTheta,
              color: rgb.css,
              r: spec.nm === 550 ? 3.8 : 3.4,
            });
          }
        }

        const whiteRows = [];
        for (let m = -maxOrderWhite; m <= maxOrderWhite; m += 1) {
          const row = [m === 0 ? '0' : m > 0 ? `+${m}` : `${m}`];
          for (const spec of WHITE_REF_WAVELENGTHS) {
            const sinTheta = (m * spec.nm * 1e-9) / dMeters;
            if (Math.abs(sinTheta) < 1) {
              const thetaDeg = radToDeg(Math.asin(sinTheta));
              row.push({ text: formatSignedAngle(m, thetaDeg), tone: spec.tone });
            } else {
              row.push('—');
            }
          }
          whiteRows.push(row);
        }

        uiRef.setGraph({
          title: 'sin θₘ vs Order m (Dispersion)',
          subtitle: `slope λ/d: ${slopeParts.join(' · ')}`,
          xMin: axis.xMin,
          xMax: axis.xMax,
          yMin: -1.5,
          yMax: 1.5,
          xTicks: axis.xTicks,
          yTicks: 6,
          xLabel: 'Diffraction Order m',
          yLabel: 'sin θₘ',
          formatX: (v) => (Math.abs(v) < 1e-6 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`),
          formatY: (v) => (Math.abs(v) < 1e-6 ? '0.0' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`),
          guides: buildSinThetaGuides(),
          series,
          scatter,
          table: {
            title: `All Visible Order Angles (m = −${maxOrderWhite} to +${maxOrderWhite})`,
            headers: ['Order m', 'Violet 380 nm', 'Green 550 nm', 'Red 700 nm'],
            rows: whiteRows,
          },
        });
      }
    }

    screenTexture.needsUpdate = true;
  },

  dispose(scene) {
    if (typeof uiRef?.setImagePreview === 'function') {
      uiRef.setImagePreview(null);
    }
    clearDynamicGroup();
    if (rootGroup) {
      scene.remove(rootGroup);
      disposeObject3D(rootGroup);
    }
    if (screenTexture) {
      screenTexture.dispose();
    }
    if (gratingDecalTex) {
      gratingDecalTex.dispose();
    }
    if (glowDotTex) {
      glowDotTex.dispose();
    }
    uiRef = null;
    rootGroup = null;
    dynamicGroup = null;
    laserModel = null;
    gratingModel = null;
    screenModel = null;
    screenCanvas = null;
    screenCtx = null;
    screenTexture = null;
    screenFaceMat = null;
    gratingDecalTex = null;
    glowDotTex = null;
    specOffCanvas = null;
    specOffCtx = null;
    specOffImg = null;
    incidentBeam = null;
    impactSpotFront = null;
    impactSpotBack = null;
  },
};
