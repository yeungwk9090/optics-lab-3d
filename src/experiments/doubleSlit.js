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
 * Per-channel normalization guarantees m = 0 (where I = 1 for all λ) renders as pure white.
 */
function sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent = false) {
  let accR = 0;
  let accG = 0;
  let accB = 0;
  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const s = WHITE_SAMPLES[i];
    const lamM = s.nm * 1e-9;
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
function drawViewingScreen(params, rgb, isWhite, isIncoherent) {
  if (!screenCtx || !screenTex) return;
  const { wavelength, d, a, D, showEnvelope } = params;
  const ctx = screenCtx;
  const w = SCREEN_CANVAS_W;
  const h = SCREEN_CANVAS_H;

  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const lambdaMeters = wavelength * 1e-9;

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
      const wl = sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent);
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
        ? incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, lambdaMeters)
        : doubleSlitIntensity(sinTheta, dMeters, aMeters, lambdaMeters, showEnvelope);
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

function updateGraph(params, rgb, screenX, isWhite, isIncoherent) {
  const { wavelength, d, a, D, showEnvelope } = params;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const graphY = axisY + 0.04;
  graphGroup.position.set(screenX + GRAPH_OFFSET_X, graphY, 0);

  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const refLambdaMeters = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;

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
      ? sampleWhiteLightRGB(sinTheta, yPhys, D, dMeters, aMeters, showEnvelope, isIncoherent).lum
      : isIncoherent
        ? incoherentDoubleSlitIntensity(yPhys, D, dMeters, aMeters, refLambdaMeters)
        : doubleSlitIntensity(sinTheta, dMeters, aMeters, refLambdaMeters, showEnvelope);
    const env = singleSlitEnvelope(sinTheta, aMeters, refLambdaMeters);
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
function updateWaveFan(params, rgb, screenX, isWhite, isIncoherent) {
  const { wavelength, d, D } = params;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const slitExitX = SLIT_X + 0.075;
  const screenFaceX = screenX - 0.015;
  const halfSlitVisual = (d / 0.5) * 0.86; // matches decal visual scale nicely on 3.2m plate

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
      const opacity = i === 2 ? 0.30 : (i === 1 || i === 3) ? 0.22 : 0.15;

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
    const lambdaMeters = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;
    const targetOrders = [-2, -1, 0, 1, 2];

    for (let i = 0; i < rayPairs.length; i += 1) {
      const m = targetOrders[i];
      const pair = rayPairs[i];
      const sinT = (m * lambdaMeters) / dMeters;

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
      const opacity = m === 0 ? 0.56 : Math.abs(m) === 1 ? 0.36 : 0.24;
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
    d: 0.20,
    a: 0.04,
    D: 1.5,
    showEnvelope: true,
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
    root.add(graphGroup);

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
    const isWhite = params.sourceMode === 'white';
    const isIncoherent = params.coherence === 'incoherent';
    const refLambdaNm = isWhite ? WHITE_REF_NM : wavelength;
    const refRgb = wavelengthToRGB(refLambdaNm);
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

    // Update slit decal, viewing screen pattern, wave fan, and synchronized I(y) graph
    drawSlitDecal(d, a, rgb, isIncoherent);
    drawViewingScreen(params, rgb, isWhite, isIncoherent);
    updateWaveFan(params, rgb, screenX, isWhite, isIncoherent);
    updateGraph(params, rgb, screenX, isWhite, isIncoherent);

    // Compute physical HUD metrics (use 550 nm green reference for fringe spacing in white-light mode)
    const lambdaM = refLambdaNm * 1e-9;
    const dM = d * 1e-3;
    const aM = a * 1e-3;
    const slopeMmPerM = (lambdaM / dM) * 1000;
    const fringeSpacingMm = slopeMmPerM * D;
    const centralMaxMm = (2 * lambdaM * D) / aM * 1000;
    const ratio = d / a;
    const nearestInt = Math.round(ratio);
    const isMissingOrder = !isWhite && !isIncoherent && showEnvelope && nearestInt >= 1 && Math.abs(ratio - nearestInt) < 0.08;

    let note = 'Missing orders occur when d / a is an integer.';
    if (a > d) {
      note = 'Note: Slit width a exceeds separation d (overlapping apertures in idealised model).';
    } else if (isIncoherent && isWhite) {
      note =
        'White light with incoherent sources: a fixed phase difference Δφ is required for observable Young’s fringes. Because Δφ(t) fluctuates randomly, the interference cross-term averages to 0 and intensities add directly (I₁ + I₂), eliminating rainbow interference fringes and leaving a smooth broad central glow.';
    } else if (isIncoherent) {
      note =
        'A fixed (constant) phase difference Δφ is required for observable Young’s fringes. With incoherent sources, Δφ(t) varies randomly so the interference cross-term ⟨2√(I₁I₂)cosΔφ⟩ averages to 0 — intensities simply add (I₁ + I₂), producing a smooth single-slit-like blob with no bright/dark fringes.';
    } else if (isWhite) {
      note =
        'White light: m = 0 is pure white (all λ in phase). Higher orders disperse into rainbow fringes (violet closer to center, red farther out) before overlapping into pastel white.';
    } else if (isMissingOrder) {
      note = `Missing order active! d / a ≈ ${nearestInt} — interference orders m = ±${nearestInt}, ±${nearestInt * 2}, … vanish under the diffraction minimum.`;
    }

    if (uiRef && typeof uiRef.setHUD === 'function') {
      uiRef.setHUD({
        formulaLatex: isIncoherent
          ? 'I(y) = I_1(y) + I_2(y) \\quad (\\text{cross-term } \\langle 2\\sqrt{I_1 I_2}\\cos\\Delta\\phi\\rangle = 0)'
          : isWhite
            ? 'I(y) = \\sum_{\\lambda=390}^{690} I_\\lambda(y), \\quad \\Delta y_{\\text{ref}} = \\frac{\\lambda_{550} D}{d}'
            : 'I(y) = I_0 \\cos^2\\!\\left(\\frac{\\pi d \\sin\\theta}{\\lambda}\\right)\\operatorname{sinc}^2\\!\\left(\\frac{\\pi a \\sin\\theta}{\\lambda}\\right)',
        formulaText: isIncoherent
          ? 'I(y) = I₁(y) + I₂(y)  (cross-term ⟨2√(I₁I₂)cosΔφ⟩ = 0)'
          : isWhite
            ? 'I(y) = Σ I_λ(y)  (25 samples, 390–690 nm)'
            : 'I(y) = I₀ cos²(πd sinθ / λ) sinc²(πa sinθ / λ)',
        badge: isIncoherent
          ? { text: 'Incoherent — No Fringes', tone: 'warn' }
          : isWhite
            ? { text: 'White Light (25 λ)', tone: 'info' }
            : showEnvelope
              ? { text: 'Envelope On', tone: 'info' }
              : { text: 'Ideal Double Slit', tone: 'good' },
        metrics: [
          {
            label: isIncoherent ? 'Fringe Δy' : isWhite ? 'Δy (550nm ref)' : 'Fringe Δy',
            value: isIncoherent ? 'None' : `${fringeSpacingMm.toFixed(2)} mm`,
            tone: isIncoherent ? 'warn' : 'accent',
          },
          { label: 'Central Max', value: `${centralMaxMm.toFixed(1)} mm` },
          {
            label: 'd / a ratio',
            value: ratio.toFixed(2),
            tone: isMissingOrder ? 'warn' : '',
          },
          {
            label: isWhite ? 'Spectrum' : 'λ',
            value: isWhite ? '390–690 nm' : `${Math.round(wavelength)} nm`,
          },
          { label: 'D', value: `${D.toFixed(2)} m` },
        ],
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
          ? sampleWhiteLightRGB(sinTheta, yPhys, D, dM, aM, showEnvelope, isIncoherent).lum
          : isIncoherent
            ? incoherentDoubleSlitIntensity(yPhys, D, dM, aM, lambdaM)
            : doubleSlitIntensity(sinTheta, dM, aM, lambdaM, showEnvelope);
        intensityPts.push({ x: yMm, y: I });
        if (isIncoherent) {
          const Icoh = isWhite
            ? sampleWhiteLightRGB(sinTheta, yPhys, D, dM, aM, true, false).lum
            : doubleSlitIntensity(sinTheta, dM, aM, lambdaM, true);
          coherentRefPts.push({ x: yMm, y: Icoh });
        }
        if (showEnvelope) {
          envelopePts.push({ x: yMm, y: singleSlitEnvelope(sinTheta, aM, lambdaM) });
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

      const rawMaxDy = slopeMmPerM * 3.0 * 1.08;
      const dyStep = rawMaxDy <= 5 ? 1 : rawMaxDy <= 15 ? 2 : rawMaxDy <= 30 ? 5 : 10;
      const dyAxisMax = Math.max(dyStep * 2, Math.ceil(rawMaxDy / dyStep) * dyStep);
      const linearPts = [
        { x: 0.5, y: slopeMmPerM * 0.5 },
        { x: 3.0, y: slopeMmPerM * 3.0 },
      ];

      uiRef.setGraph({
        modes: [
          {
            tabLabel: 'I(y) vs y',
            title: isIncoherent ? 'Incoherent Intensity I₁(y) + I₂(y)' : 'Intensity Profile I(y)',
            subtitle: isIncoherent
              ? `${isWhite ? 'White light (390–690 nm)' : `λ = ${Math.round(wavelength)} nm`} · smooth sum (dashed = coherent ref)`
              : isWhite
                ? 'White light luminance (390–690 nm) · sinc² ref 550 nm'
                : `λ = ${Math.round(wavelength)} nm · d = ${d.toFixed(2)} mm · D = ${D.toFixed(2)} m`,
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
            guides: [{ x: 0, color: 'rgba(56, 189, 248, 0.45)', dash: [4, 4], label: isIncoherent ? 'y=0' : 'm=0' }],
            series: mode0Series,
            badgeText: isIncoherent
              ? 'No fringes · dashed = coherent'
              : isWhite
                ? '25 λ sum · m=0 white'
                : `Δy = ${fringeSpacingMm.toFixed(2)} mm`,
          },
          {
            tabLabel: 'Δy vs D',
            title: 'Fringe Spacing Δy vs D',
            subtitle: isIncoherent
              ? 'Coherent reference only — incoherent sources produce no fringes'
              : isWhite
                ? 'Linear check (550 nm green ref): Δy = (λ/d)D'
                : `Linear check (λ = ${Math.round(wavelength)} nm): Δy = (λ/d)D`,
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
              ? `No fringes (coh ref λ/d = ${slopeMmPerM.toFixed(2)})`
              : `slope λ/d = ${slopeMmPerM.toFixed(2)} mm/m`,
          },
        ],
      });
    }
  },

  dispose(scene) {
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
    labelLaser = null;
    labelSlit = null;
    labelScreen = null;
    labelGraph = null;
    uiRef = null;
  },
};
