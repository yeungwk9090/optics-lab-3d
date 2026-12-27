import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  airyIntensity,
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  radToDeg,
  singleSlitEnvelope,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const LASER_X = -8.0;
const SLIT_X = -3.2;
const SCREEN_WIDTH = 7.4;
const SCREEN_HEIGHT = 4.4;
const SCREEN_HALF_W = SCREEN_WIDTH / 2;
const Y_PHYS_MAX = 0.025; // ±25 mm physical half-span (50 mm total screen width)

const GRAPH_OFFSET_X = 0.35;
const GRAPH_DEPTH_X = 2.0;
const GRAPH_SAMPLES = 361;

const SLIT_CANVAS_W = 512;
const SLIT_CANVAS_H = 464;
const SCREEN_CANVAS_W = 512;
const SCREEN_CANVAS_H = 512;
const SCREEN_BAND_H = 442; // bottom 70 px reserved for mm scale strip

const WHITE_SAMPLES = whiteLightSamples(25);
const WHITE_REF_NM = 550;

const ICON_SVG = `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 9h3.5"/>
  <path d="M6.5 2.5v4.9M6.5 10.6v4.9"/>
  <path d="M6.5 8.1L14 4.2M6.5 9.9L14 13.8" opacity="0.55"/>
  <path d="M14.5 2.5v13"/>
  <path d="M16 7v4" stroke-width="2.2"/>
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
let centerAxisRay = null;
let minRayPos = null;
let minRayNeg = null;
let dimLineD = null;
let dimTickSlit = null;
let dimTickScreen = null;
let dimLabelD = null;

// Intensity graph references (in XZ plane just behind screen)
let graphGroup = null;
let graphCurveLine = null;
let graphCurveRibbon = null;
let graphFillMesh = null;
let graphMinLinePos = null;
let graphMinLineNeg = null;
let graphBaseLine = null;
let graphCenterLine = null;

// Floating labels
let labelLaser = null;
let labelSlit = null;
let labelScreen = null;
let labelGraph = null;

// Cached text label keys to avoid unnecessary sprite rebuilds
let lastSourceMode = null;
let lastApertureShape = null;

// Reusable vectors for zero-allocation updates
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

/**
 * Evaluate monochromatic or 25-sample white-light normalized RGB intensity at sinTheta.
 * Normalizes each channel by its on-axis (sinTheta = 0) sum so the central maximum is crisp white.
 */
function computeWhiteNormalization() {
  let normR = 0;
  let normG = 0;
  let normB = 0;
  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const s = WHITE_SAMPLES[i];
    // On-axis intensity is 1.0 for both sinc^2(0) and [2 J1(0)/0]^2
    normR += s.rgb.r;
    normG += s.rgb.g;
    normB += s.rgb.b;
  }
  return {
    r: normR > 1e-6 ? normR : 1,
    g: normG > 1e-6 ? normG : 1,
    b: normB > 1e-6 ? normB : 1,
  };
}

function evalColorIntensity(sinTheta, aM, wavelengthNm, isCircular, isWhite, monoRgb, whiteNorm) {
  const fn = isCircular ? airyIntensity : singleSlitEnvelope;
  if (!isWhite) {
    const I = Math.max(0, Math.min(1, fn(sinTheta, aM, wavelengthNm * 1e-9)));
    return { I, r: monoRgb.r * I, g: monoRgb.g * I, b: monoRgb.b * I };
  }
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (let i = 0; i < WHITE_SAMPLES.length; i += 1) {
    const s = WHITE_SAMPLES[i];
    const v = fn(sinTheta, aM, s.nm * 1e-9);
    sumR += v * s.rgb.r;
    sumG += v * s.rgb.g;
    sumB += v * s.rgb.b;
  }
  const r = Math.max(0, Math.min(1, sumR / whiteNorm.r));
  const g = Math.max(0, Math.min(1, sumG / whiteNorm.g));
  const b = Math.max(0, Math.min(1, sumB / whiteNorm.b));
  const I = Math.max(0, Math.min(1, (r + g + b) / 3));
  return { I, r, g, b };
}

/**
 * Create a ribbon quad strip along a 2D curve in the XZ plane so the I(y)/I(r) curve stays crisp.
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

function updateCurveRibbon(ribbon, xs, zs, y) {
  const n = xs.length;
  const hw = ribbon.userData.halfWidth || 0.028;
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
 * Draw glowing slit plate decal: either a vertical rectangular slit OR a circular pinhole aperture.
 */
function drawApertureDecal(apertureShape, sourceMode, aMm, rgb) {
  if (!slitCtx || !slitTex) return;
  const ctx = slitCtx;
  const w = SLIT_CANVAS_W;
  const h = SLIT_CANVAS_H;
  const isCircular = apertureShape === 'circular';
  const isWhite = sourceMode === 'white';

  // Matte anodized black barrier plate
  ctx.fillStyle = '#0c1220';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed metal horizontal grain
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Recessed mounting window outline
  const winPadX = w * 0.14;
  const winPadY = h * 0.14;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(winPadX, winPadY, w - winPadX * 2, h - winPadY * 2);

  // Ambient beam halo illuminating the plate window
  const rUse = isWhite ? 248 : rgb.r255;
  const spotG = isWhite ? 246 : rgb.g255;
  const spotB = isWhite ? 255 : rgb.b255;
  const spotGrad = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.36);
  spotGrad.addColorStop(0, `rgba(${rUse}, ${spotG}, ${spotB}, 0.24)`);
  spotGrad.addColorStop(0.55, `rgba(${rUse}, ${spotG}, ${spotB}, 0.06)`);
  spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = spotGrad;
  ctx.fillRect(winPadX, winPadY, w - winPadX * 2, h - winPadY * 2);

  // Normalized scale factor from a (0.02..0.30 mm)
  const t = Math.max(0, Math.min(1, (aMm - 0.02) / 0.28));

  if (isCircular) {
    // Glowing circular pinhole aperture whose radius scales smoothly with d_ap
    const cx = w / 2;
    const cy = h / 2 - 14;
    const radPx = 12 + t * 76;

    // Outer optical glow ring
    const halo = ctx.createRadialGradient(cx, cy, radPx * 0.65, cx, cy, radPx * 2.1);
    halo.addColorStop(0, `rgba(${Math.min(255, rUse + 70)}, ${Math.min(255, spotG + 70)}, ${Math.min(255, spotB + 70)}, 0.85)`);
    halo.addColorStop(0.45, `rgba(${rUse}, ${spotG}, ${spotB}, 0.38)`);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radPx * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Subtle concentric machined ring outside pinhole
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radPx + 14, 0, Math.PI * 2);
    ctx.stroke();

    // Bright aperture core
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radPx);
    coreGrad.addColorStop(0, '#ffffff');
    coreGrad.addColorStop(0.68, isWhite ? '#f8fafc' : rgb.css);
    coreGrad.addColorStop(1, `rgba(${rUse}, ${spotG}, ${spotB}, 0.92)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radPx, 0, Math.PI * 2);
    ctx.fill();

    // Crisp rim outline
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Diameter indicator below pinhole
    const indY = cy + radPx + 36;
    const clampedIndY = Math.min(h - 54, indY);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - radPx, clampedIndY);
    ctx.lineTo(cx + radPx, clampedIndY);
    ctx.moveTo(cx - radPx, clampedIndY - 7);
    ctx.lineTo(cx - radPx, clampedIndY + 7);
    ctx.moveTo(cx + radPx, clampedIndY - 7);
    ctx.lineTo(cx + radPx, clampedIndY + 7);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = "600 22px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`d_ap=${aMm.toFixed(3)}mm`, cx, clampedIndY + 11);
  } else {
    // Glowing vertical rectangular slit whose width scales smoothly with a
    const aPx = 8 + t * 92;
    const slitH = h * 0.56;
    const slitTop = (h - slitH) / 2 - 12;
    const cx = w / 2;

    // Soft additive laser glow around slit edges
    const glow = ctx.createLinearGradient(cx - aPx * 1.9, 0, cx + aPx * 1.9, 0);
    glow.addColorStop(0, 'rgba(0,0,0,0)');
    glow.addColorStop(0.32, `rgba(${rUse}, ${spotG}, ${spotB}, 0.48)`);
    glow.addColorStop(
      0.5,
      `rgba(${Math.min(255, rUse + 90)}, ${Math.min(255, spotG + 90)}, ${Math.min(255, spotB + 90)}, 0.94)`
    );
    glow.addColorStop(0.68, `rgba(${rUse}, ${spotG}, ${spotB}, 0.48)`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - aPx * 1.9, slitTop - 10, aPx * 3.8, slitH + 20);

    // Bright slit opening core
    ctx.fillStyle = isWhite ? '#f8fafc' : rgb.css;
    ctx.fillRect(cx - aPx / 2, slitTop, aPx, slitH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    const coreW = Math.max(3, aPx * 0.52);
    ctx.fillRect(cx - coreW / 2, slitTop + 2, coreW, slitH - 4);

    // Thin edge highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - aPx / 2, slitTop, aPx, slitH);

    // Width indicator below slit
    const indY = slitTop + slitH + 26;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - aPx / 2, indY);
    ctx.lineTo(cx + aPx / 2, indY);
    ctx.moveTo(cx - aPx / 2, indY - 7);
    ctx.lineTo(cx - aPx / 2, indY + 7);
    ctx.moveTo(cx + aPx / 2, indY - 7);
    ctx.lineTo(cx + aPx / 2, indY + 7);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = "600 22px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`a=${aMm.toFixed(3)}mm`, cx, indY + 11);
  }

  slitTex.needsUpdate = true;
}

/**
 * Draw the 512×512 viewing screen pattern:
 * - Rectangular: vertical central bright band + decaying side lobes (pow(I, 0.55))
 * - Circular: isotropic 2D concentric Airy disk & diffraction rings (pow(I, 0.52))
 * Plus bottom millimeter scale (-25 to +25 mm).
 */
function drawViewingScreen(params, monoRgb, whiteNorm) {
  if (!screenCtx || !screenTex) return;
  const { apertureShape, sourceMode, a, wavelength, D } = params;
  const isCircular = apertureShape === 'circular';
  const isWhite = sourceMode === 'white';
  const aM = a * 1e-3;
  const ctx = screenCtx;
  const w = SCREEN_CANVAS_W;
  const h = SCREEN_CANVAS_H;
  const bandH = SCREEN_BAND_H;

  // Base matte background
  ctx.fillStyle = '#04070e';
  ctx.fillRect(0, 0, w, h);

  const imgData = ctx.createImageData(w, bandH);
  const data = imgData.data;

  if (isCircular) {
    // Compute isotropic world-space physical coordinates so Airy rings are true circles on the 3D mesh
    const metersPerWorldUnit = Y_PHYS_MAX / (SCREEN_WIDTH / 2);
    const worldPerPxX = SCREEN_WIDTH / w;
    const worldPerPxY = SCREEN_HEIGHT / h;
    const cx = (w - 1) / 2;
    const cy = (bandH - 1) / 2;

    const maxPhysX = cx * worldPerPxX * metersPerWorldUnit;
    const maxPhysY = cy * worldPerPxY * metersPerWorldUnit;
    const maxRPhys = Math.hypot(maxPhysX, maxPhysY);

    // Precompute radial lookup table for silky-smooth 60fps concentric Airy rings
    const LUT_SIZE = 384;
    const lutR = new Float32Array(LUT_SIZE);
    const lutG = new Float32Array(LUT_SIZE);
    const lutB = new Float32Array(LUT_SIZE);
    const gammaExp = 0.52;

    for (let i = 0; i < LUT_SIZE; i += 1) {
      const rPhys = (i / (LUT_SIZE - 1)) * maxRPhys;
      const sinT = rPhys / Math.hypot(rPhys, D);
      const col = evalColorIntensity(sinT, aM, wavelength, true, isWhite, monoRgb, whiteNorm);

      if (isWhite) {
        lutR[i] = Math.pow(col.r, gammaExp);
        lutG[i] = Math.pow(col.g, gammaExp);
        lutB[i] = Math.pow(col.b, gammaExp);
      } else {
        const b = Math.pow(col.I, gammaExp);
        const whiteCore = b > 0.8 ? (b - 0.8) * 1.45 : 0;
        lutR[i] = Math.min(1, monoRgb.r * b + whiteCore * 0.72);
        lutG[i] = Math.min(1, monoRgb.g * b + whiteCore * 0.72);
        lutB[i] = Math.min(1, monoRgb.b * b + whiteCore * 0.72);
      }
    }

    const scaleR = (LUT_SIZE - 1) / maxRPhys;
    const mx = worldPerPxX * metersPerWorldUnit;
    const my = worldPerPxY * metersPerWorldUnit;

    for (let py = 0; py < bandH; py += 1) {
      const yPhys = (py - cy) * my;
      const rowOff = py * w * 4;
      for (let px = 0; px < w; px += 1) {
        const xPhys = (px - cx) * mx;
        const rIdx = Math.hypot(xPhys, yPhys) * scaleR;
        const i0 = Math.min(LUT_SIZE - 2, Math.floor(rIdx));
        const frac = rIdx - i0;

        const r = lutR[i0] + (lutR[i0 + 1] - lutR[i0]) * frac;
        const g = lutG[i0] + (lutG[i0 + 1] - lutG[i0]) * frac;
        const b = lutB[i0] + (lutB[i0 + 1] - lutB[i0]) * frac;

        const idx = rowOff + px * 4;
        data[idx] = Math.min(255, Math.max(4, Math.round(4 + r * 251)));
        data[idx + 1] = Math.min(255, Math.max(7, Math.round(7 + g * 248)));
        data[idx + 2] = Math.min(255, Math.max(14, Math.round(14 + b * 241)));
        data[idx + 3] = 255;
      }
    }
  } else {
    // Rectangular single slit: bright vertical central band + decaying side lobes (pow(I, 0.55))
    const colR = new Uint8ClampedArray(w);
    const colG = new Uint8ClampedArray(w);
    const colB = new Uint8ClampedArray(w);
    const gammaExp = 0.55;

    for (let px = 0; px < w; px += 1) {
      const u = px / (w - 1);
      const yPhys = (u * 2 - 1) * Y_PHYS_MAX;
      const sinT = yPhys / Math.hypot(yPhys, D);
      const col = evalColorIntensity(sinT, aM, wavelength, false, isWhite, monoRgb, whiteNorm);

      if (isWhite) {
        const r = Math.pow(col.r, gammaExp);
        const g = Math.pow(col.g, gammaExp);
        const b = Math.pow(col.b, gammaExp);
        colR[px] = Math.min(255, Math.max(4, Math.round(4 + r * 251)));
        colG[px] = Math.min(255, Math.max(7, Math.round(7 + g * 248)));
        colB[px] = Math.min(255, Math.max(14, Math.round(14 + b * 241)));
      } else {
        const b = Math.pow(col.I, gammaExp);
        const whiteCore = b > 0.78 ? (b - 0.78) * 1.45 : 0;
        colR[px] = Math.min(255, Math.max(4, Math.round(4 + (monoRgb.r * b + whiteCore * 0.72) * 251)));
        colG[px] = Math.min(255, Math.max(7, Math.round(7 + (monoRgb.g * b + whiteCore * 0.72) * 248)));
        colB[px] = Math.min(255, Math.max(14, Math.round(14 + (monoRgb.b * b + whiteCore * 0.72) * 241)));
      }
    }

    for (let py = 0; py < bandH; py += 1) {
      const vNorm = (py / (bandH - 1)) * 2 - 1;
      const vEnv = Math.max(0, 1 - Math.pow(Math.abs(vNorm), 3.6)) * (0.8 + 0.2 * Math.exp(-vNorm * vNorm * 2.2));
      const rowOff = py * w * 4;
      for (let px = 0; px < w; px += 1) {
        const idx = rowOff + px * 4;
        data[idx] = Math.round(4 + (colR[px] - 4) * vEnv);
        data[idx + 1] = Math.round(7 + (colG[px] - 7) * vEnv);
        data[idx + 2] = Math.round(14 + (colB[px] - 14) * vEnv);
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Subtle center crosshair guide
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, bandH);
  if (isCircular) {
    ctx.moveTo(0, bandH / 2);
    ctx.lineTo(w, bandH / 2);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Bottom millimeter scale strip (-25 mm to +25 mm)
  const scaleTop = bandH;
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
    const tickH = isZero ? 26 : isMajor ? 18 : 9;

    ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isZero ? 2.5 : isMajor ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(px, scaleTop);
    ctx.lineTo(px, scaleTop + tickH);
    ctx.stroke();

    if (isLabel) {
      ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
      ctx.font = `${isZero ? '700' : '600'} 19px 'JetBrains Mono', monospace`;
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

  for (let mm = -25; mm <= 25; mm += 5) {
    const y = ((mm + 25) / 50) * (canvas.height - 1);
    ctx.strokeStyle = mm === 0 ? 'rgba(56, 189, 248, 0.45)' : 'rgba(71, 85, 105, 0.25)';
    ctx.lineWidth = mm === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }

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

function replaceTextSprite(oldSprite, text, opts) {
  if (oldSprite && root) {
    const pos = oldSprite.position.clone();
    root.remove(oldSprite);
    disposeObject3D(oldSprite);
    const next = createTextSprite(text, opts);
    next.position.copy(pos);
    root.add(next);
    return next;
  }
  return oldSprite;
}

function updateGraph3D(params, monoRgb, whiteNorm, screenX, minPosMm) {
  const { apertureShape, sourceMode, a, wavelength, D } = params;
  const isCircular = apertureShape === 'circular';
  const isWhite = sourceMode === 'white';
  const aM = a * 1e-3;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const graphY = axisY + 0.04;
  graphGroup.position.set(screenX + GRAPH_OFFSET_X, graphY, 0);

  const curveColorHex = isWhite ? 0xe2e8f0 : monoRgb.hex;
  const xs = new Float32Array(GRAPH_SAMPLES);
  const zs = new Float32Array(GRAPH_SAMPLES);
  const fillPos = graphFillMesh.geometry.attributes.position.array;
  const linePos = graphCurveLine.geometry.attributes.position.array;

  for (let i = 0; i < GRAPH_SAMPLES; i += 1) {
    const u = i / (GRAPH_SAMPLES - 1);
    const z = (u * 2 - 1) * SCREEN_HALF_W;
    const yPhys = (u * 2 - 1) * Y_PHYS_MAX;
    const sinT = Math.abs(yPhys) / Math.hypot(yPhys, D);

    const col = evalColorIntensity(sinT, aM, wavelength, isCircular, isWhite, monoRgb, whiteNorm);
    const xI = col.I * (GRAPH_DEPTH_X - 0.06);

    xs[i] = xI;
    zs[i] = z;

    linePos[i * 3] = xI;
    linePos[i * 3 + 1] = 0.02;
    linePos[i * 3 + 2] = z;

    fillPos[i * 6] = 0;
    fillPos[i * 6 + 1] = 0.006;
    fillPos[i * 6 + 2] = z;
    fillPos[i * 6 + 3] = xI;
    fillPos[i * 6 + 4] = 0.006;
    fillPos[i * 6 + 5] = z;
  }

  graphCurveLine.geometry.attributes.position.needsUpdate = true;
  graphCurveLine.material.color.setHex(curveColorHex);

  graphFillMesh.geometry.attributes.position.needsUpdate = true;
  graphFillMesh.material.color.setHex(curveColorHex);

  updateCurveRibbon(graphCurveRibbon, xs, zs, 0.02);
  graphCurveRibbon.material.color.setHex(curveColorHex);

  // Dashed guide lines at ±y₁ / ±r₁ first minimum
  const showMin = Number.isFinite(minPosMm) && minPosMm <= 25;
  graphMinLinePos.visible = showMin;
  graphMinLineNeg.visible = showMin;
  if (showMin) {
    const zMin = (minPosMm / 25) * SCREEN_HALF_W;
    graphMinLinePos.setEndpoints(
      new THREE.Vector3(0, 0.03, zMin),
      new THREE.Vector3(GRAPH_DEPTH_X - 0.04, 0.03, zMin),
      0xfbbf24,
      0.85
    );
    graphMinLineNeg.setEndpoints(
      new THREE.Vector3(0, 0.03, -zMin),
      new THREE.Vector3(GRAPH_DEPTH_X - 0.04, 0.03, -zMin),
      0xfbbf24,
      0.85
    );
  }

  if (labelGraph) {
    labelGraph.position.set(screenX + GRAPH_OFFSET_X + GRAPH_DEPTH_X * 0.52, graphY + 0.15, -SCREEN_HALF_W - 0.42);
  }
}

function updateDiffractionFan(params, beamColorHex, screenX, minPosMm) {
  const { a } = params;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const slitExitX = SLIT_X + 0.075;
  const screenFaceX = screenX - 0.015;
  const halfApertureVisual = 0.08 + ((a - 0.02) / 0.28) * 0.36;

  // Translucent diffraction cone in XZ plane
  const fanPos = fanMesh.geometry.attributes.position.array;
  const zEdge = SCREEN_HALF_W * 0.98;
  fanPos[0] = slitExitX; fanPos[1] = axisY; fanPos[2] = -halfApertureVisual;
  fanPos[3] = slitExitX; fanPos[4] = axisY; fanPos[5] = halfApertureVisual;
  fanPos[6] = screenFaceX; fanPos[7] = axisY; fanPos[8] = -zEdge;
  fanPos[9] = screenFaceX; fanPos[10] = axisY; fanPos[11] = zEdge;
  fanMesh.geometry.attributes.position.needsUpdate = true;
  fanMesh.material.color.setHex(beamColorHex);

  // Dashed guide rays to the first minimum (±y₁ or ±r₁)
  const clampedMinMm = Number.isFinite(minPosMm) ? Math.min(25, minPosMm) : 25;
  const zMin = (clampedMinMm / 25) * SCREEN_HALF_W;
  const showMinRays = Number.isFinite(minPosMm) && minPosMm <= 26;
  minRayPos.visible = showMinRays;
  minRayNeg.visible = showMinRays;
  if (showMinRays) {
    _pA.set(slitExitX, axisY, 0);
    _pB.set(screenFaceX, axisY, zMin);
    minRayPos.setEndpoints(_pA, _pB, 0xfbbf24, 0.72);
    _pB.set(screenFaceX, axisY, -zMin);
    minRayNeg.setEndpoints(_pA, _pB, 0xfbbf24, 0.72);
  }

  // Distance D dimension line along +Z outside screen footprint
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

function updateLabGraphDrawer(params, monoRgb, whiteNorm, minPosMm) {
  if (!uiRef || typeof uiRef.setGraph !== 'function') return;
  const { apertureShape, sourceMode, a, wavelength, D } = params;
  const isCircular = apertureShape === 'circular';
  const isWhite = sourceMode === 'white';
  const aM = a * 1e-3;
  const sampleCount = 241;
  const mainPoints = [];

  for (let i = 0; i < sampleCount; i += 1) {
    const posMm = -25 + (i / (sampleCount - 1)) * 50;
    const yPhys = posMm * 1e-3;
    const sinT = Math.abs(yPhys) / Math.hypot(yPhys, D);
    const col = evalColorIntensity(sinT, aM, wavelength, isCircular, isWhite, monoRgb, whiteNorm);
    mainPoints.push({ x: posMm, y: col.I });
  }

  const series = [];
  if (isWhite) {
    const fn = isCircular ? airyIntensity : singleSlitEnvelope;
    const specs = [
      { nm: 650, color: 'rgba(248, 113, 113, 0.45)' },
      { nm: 550, color: 'rgba(74, 222, 128, 0.45)' },
      { nm: 450, color: 'rgba(96, 165, 250, 0.50)' },
    ];
    for (const sp of specs) {
      const pts = [];
      for (let i = 0; i < sampleCount; i += 1) {
        const posMm = -25 + (i / (sampleCount - 1)) * 50;
        const yPhys = posMm * 1e-3;
        const sinT = Math.abs(yPhys) / Math.hypot(yPhys, D);
        pts.push({ x: posMm, y: fn(sinT, aM, sp.nm * 1e-9) });
      }
      series.push({ points: pts, color: sp.color, width: 1.1 });
    }
    series.push({
      points: mainPoints,
      color: '#f1f5f9',
      width: 2.0,
      fill: 'rgba(226, 232, 240, 0.14)',
    });
  } else {
    series.push({
      points: mainPoints,
      color: monoRgb.css,
      width: 2.0,
      fill: `rgba(${monoRgb.r255}, ${monoRgb.g255}, ${monoRgb.b255}, 0.18)`,
    });
  }

  const guides = [];
  if (Number.isFinite(minPosMm) && minPosMm <= 25) {
    const minLbl = isCircular
      ? isWhite
        ? `r₁(${WHITE_REF_NM})`
        : '1.22λ/d'
      : isWhite
        ? `y₁(${WHITE_REF_NM})`
        : 'm=+1';
    guides.push({
      x: minPosMm,
      color: 'rgba(251, 191, 36, 0.85)',
      dash: [4, 3],
      label: minLbl,
    });
    guides.push({
      x: -minPosMm,
      color: 'rgba(251, 191, 36, 0.85)',
      dash: [4, 3],
      label: isCircular ? '' : 'm=-1',
    });
  }

  const posSym = isCircular ? 'r' : 'y';
  uiRef.setGraph({
    title: isCircular ? 'Airy Disk Profile I(r) / I₀' : 'Single-Slit Profile I(y) / I₀',
    subtitle: isCircular
      ? `Circular aperture (d_ap = ${a.toFixed(3)} mm, D = ${D.toFixed(2)} m)`
      : `Rectangular slit (a = ${a.toFixed(3)} mm, D = ${D.toFixed(2)} m)`,
    xMin: -25,
    xMax: 25,
    yMin: 0,
    yMax: 1.05,
    xTicks: 5,
    yTicks: 4,
    xLabel: `Position ${posSym} on screen (mm)`,
    yLabel: 'I / I₀',
    formatX: (v) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${Math.round(v)}`),
    formatY: (v) => v.toFixed(2),
    badgeText: Number.isFinite(minPosMm)
      ? `${posSym}₁ = ${minPosMm.toFixed(2)} mm`
      : `${posSym}₁ > screen`,
    series,
    guides,
  });
}

export default {
  id: 'singleSlit',
  title: 'Single Slit Diffraction',
  shortTitle: 'Single Slit',
  formulaPreview: 'a sinθ = mλ / 1.22λ',
  description:
    'Plane waves diffract through a single rectangular slit (sinc² profile) or circular pinhole aperture (Airy disk & Rayleigh criterion rings), with monochromatic or white-light spectrum integration.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [2.2, 8.2, 17.6],
    target3D: [1.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.3, 0],
    view2D: 'top',
    orthoHeight: 12.6,
    target2D: [1.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.5],
  },
  defaultParams: {
    apertureShape: 'rectangular',
    sourceMode: 'mono',
    a: 0.08,
    wavelength: 560,
    D: 1.5,
  },
  controls: [
    {
      key: 'apertureShape',
      type: 'segmented',
      label: 'Aperture Shape',
      options: [
        { label: 'Rectangular Slit', value: 'rectangular' },
        { label: 'Circular (Airy)', value: 'circular' },
      ],
    },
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
      key: 'a',
      type: 'range',
      label: 'Slit Width a / Dia d_ap',
      min: 0.02,
      max: 0.30,
      step: 0.005,
      unit: 'mm',
      decimals: 3,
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
      min: 0.5,
      max: 3.0,
      step: 0.05,
      unit: 'm',
      decimals: 2,
    },
  ],

  async init(scene, ui) {
    uiRef = ui;
    lastSourceMode = null;
    lastApertureShape = null;

    root = new THREE.Group();
    root.name = 'singleSlitExperiment';
    scene.add(root);

    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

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

    // Dynamic aperture CanvasTexture on both front (-X) and back (+X) faces of slitPlate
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

    // Dynamic 512×512 diffraction pattern CanvasTexture on the viewing screen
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

    // Incident collimated beam from laser emitter to slit plate
    const apertureOffset = laserObj.userData?.apertureOffset?.x ?? 1.27;
    incidentBeam = createLaserRay(0x84cc16, 0.042, 0.14);
    incidentBeam.setEndpoints(
      new THREE.Vector3(LASER_X + apertureOffset, axisY, 0),
      new THREE.Vector3(SLIT_X - 0.075, axisY, 0),
      1.0
    );
    root.add(incidentBeam);

    // Soft widened horizontal wash near slit plate
    const washGeom = new THREE.PlaneGeometry(SLIT_X - (LASER_X + apertureOffset), 0.72);
    const washMat = new THREE.MeshBasicMaterial({
      color: 0x84cc16,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    incidentGlow = new THREE.Mesh(washGeom, washMat);
    incidentGlow.rotation.x = -Math.PI / 2;
    incidentGlow.position.set((LASER_X + apertureOffset + SLIT_X) / 2, axisY, 0);
    root.add(incidentGlow);

    // Translucent diverging diffraction fan cone from aperture to screen
    const fanPositions = new Float32Array(4 * 3);
    const fanGeom = new THREE.BufferGeometry();
    fanGeom.setAttribute('position', new THREE.BufferAttribute(fanPositions, 3));
    fanGeom.setIndex([0, 1, 2, 1, 3, 2]);
    const fanMat = new THREE.MeshBasicMaterial({
      color: 0x84cc16,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    fanMesh = new THREE.Mesh(fanGeom, fanMat);
    fanMesh.renderOrder = 3;
    root.add(fanMesh);

    // Central optical axis guide
    centerAxisRay = createDashedLine(
      new THREE.Vector3(SLIT_X + 0.08, axisY, 0),
      new THREE.Vector3(2.72, axisY, 0),
      0x94a3b8,
      0.24,
      0.18,
      0.38
    );
    root.add(centerAxisRay);

    // Dashed amber boundary rays marking first minimum (±y₁ / ±r₁)
    minRayPos = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xfbbf24, 0.22, 0.14, 0.72);
    minRayNeg = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xfbbf24, 0.22, 0.14, 0.72);
    root.add(minRayPos, minRayNeg);

    // Distance D dimension indicator along +Z outside screen width
    dimLineD = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 0.24, 0.14, 0.72);
    dimTickSlit = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 1, 0, 0.78);
    dimTickScreen = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0x38bdf8, 1, 0, 0.78);
    root.add(dimLineD, dimTickSlit, dimTickScreen);

    // Synchronized XZ-plane Intensity Profile Graph directly behind the screen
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

    graphMinLinePos = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xfbbf24, 0.16, 0.1, 0.85);
    graphMinLineNeg = createDashedLine(new THREE.Vector3(), new THREE.Vector3(), 0xfbbf24, 0.16, 0.1, 0.85);
    graphMinLinePos.renderOrder = 16;
    graphMinLineNeg.renderOrder = 16;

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
    graphGroup.add(graphMinLinePos, graphMinLineNeg, graphBaseLine, graphCenterLine);
    root.add(graphGroup);

    // Floating labels
    labelLaser = createTextSprite('Laser', { fontSize: 32, scale: 0.0105 });
    labelLaser.position.set(LASER_X, axisY + 1.05, 0);
    root.add(labelLaser);

    labelSlit = createTextSprite('Single Slit (a)', { fontSize: 32, scale: 0.0105 });
    labelSlit.position.set(SLIT_X, axisY + 1.98, 0);
    root.add(labelSlit);

    labelScreen = createTextSprite('Screen (D)', { fontSize: 32, scale: 0.0105 });
    labelScreen.position.set(2.72, axisY + 2.68, 0);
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
    const { apertureShape, sourceMode, a, wavelength, D } = params;
    const isCircular = apertureShape === 'circular';
    const isWhite = sourceMode === 'white';
    const monoRgb = wavelengthToRGB(wavelength);
    const beamColorHex = isWhite ? 0xf8fafc : monoRgb.hex;
    const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

    // Update dynamic sprite labels only when mode/shape changes
    if (lastSourceMode !== sourceMode) {
      labelLaser = replaceTextSprite(labelLaser, isWhite ? 'White Light' : 'Laser', {
        fontSize: 32,
        scale: 0.0105,
      });
      lastSourceMode = sourceMode;
    }
    if (lastApertureShape !== apertureShape) {
      labelSlit = replaceTextSprite(
        labelSlit,
        isCircular ? 'Circular Aperture (d_ap)' : 'Single Slit (a)',
        { fontSize: 32, scale: 0.0105 }
      );
      labelGraph = replaceTextSprite(labelGraph, isCircular ? 'I(r)' : 'I(y)', {
        fontSize: 32,
        color: '#fde68a',
        borderColor: 'rgba(251, 191, 36, 0.45)',
        scale: 0.0102,
      });
      lastApertureShape = apertureShape;
    }

    // Map screen distance D (0.5–3.0 m) cleanly along the optical bench
    const screenOffset = 3.2 + ((D - 0.5) / 2.5) * 6.8;
    const screenX = SLIT_X + screenOffset;
    screenObj.position.set(screenX, 0, 0);

    // Update laser emitter & incident beam
    if (typeof laserObj.userData?.setColor === 'function') {
      laserObj.userData.setColor(beamColorHex);
    }
    const apertureOffset = laserObj.userData?.apertureOffset?.x ?? 1.27;
    if (incidentBeam) {
      incidentBeam.setEndpoints(
        new THREE.Vector3(LASER_X + apertureOffset, axisY, 0),
        new THREE.Vector3(SLIT_X - 0.075, axisY, 0),
        1.0,
        beamColorHex
      );
    }
    if (incidentGlow) {
      incidentGlow.material.color.setHex(beamColorHex);
    }
    if (centerAxisRay) {
      centerAxisRay.setEndpoints(
        new THREE.Vector3(SLIT_X + 0.08, axisY, 0),
        new THREE.Vector3(screenX - 0.02, axisY, 0)
      );
    }
    if (labelScreen) {
      labelScreen.position.set(screenX, axisY + 2.68, 0);
    }

    // Exact physical diffraction calculations
    const lambdaEffNm = isWhite ? WHITE_REF_NM : wavelength;
    const lambdaM = lambdaEffNm * 1e-9;
    const aM = a * 1e-3;
    const factor = isCircular ? 1.22 : 1.0;
    const sinTheta1 = (factor * lambdaM) / aM;
    const hasFirstMin = sinTheta1 < 0.999;
    const theta1Deg = hasFirstMin ? radToDeg(Math.asin(sinTheta1)) : NaN;
    const minPosMm = hasFirstMin ? (D * sinTheta1 / Math.sqrt(1 - sinTheta1 * sinTheta1)) * 1000 : NaN;
    const centralWidthMm = Number.isFinite(minPosMm) ? 2 * minPosMm : NaN;

    const whiteNorm = isWhite ? computeWhiteNormalization() : null;

    // Render aperture decal, 512×512 viewing screen, fan cone, 3D XZ graph, and Lab Graph drawer
    drawApertureDecal(apertureShape, sourceMode, a, monoRgb);
    drawViewingScreen(params, monoRgb, whiteNorm);
    updateDiffractionFan(params, beamColorHex, screenX, minPosMm);
    updateGraph3D(params, monoRgb, whiteNorm, screenX, minPosMm);
    updateLabGraphDrawer(params, monoRgb, whiteNorm, minPosMm);

    // Update HUD readouts
    if (uiRef && typeof uiRef.setHUD === 'function') {
      const formulaLatex = isCircular
        ? 'I(r) = I_0 \\left(\\frac{2 J_1(x)}{x}\\right)^2, \\quad \\sin\\theta_1 \\approx \\frac{1.22\\lambda}{d_{\\text{ap}}}'
        : 'I(y) = I_0 \\operatorname{sinc}^2\\!\\left(\\frac{\\pi a \\sin\\theta}{\\lambda}\\right), \\quad a\\sin\\theta_m = m\\lambda';
      const formulaText = isCircular
        ? 'I(r) = I₀ [2 J₁(x) / x]²,  sinθ₁ ≈ 1.22λ / d_ap'
        : 'I(y) = I₀ sinc²(πa sinθ / λ),  a sinθₘ = mλ';

      let note = '';
      if (isCircular) {
        note = isWhite
          ? `Rayleigh criterion: 1st dark ring at sinθ₁ = 1.22λ/d_ap (ref λ = ${WHITE_REF_NM} nm). Longer wavelengths diffract farther, creating rainbow rings.`
          : 'Airy disk contains ~84% of total diffracted energy inside the first dark ring (r₁ = 1.22λD / d_ap).';
      } else {
        note = isWhite
          ? `White light central max stays bright white; shorter blue wavelengths bend less than red (ref λ = ${WHITE_REF_NM} nm for y₁).`
          : 'Central maximum is twice as wide as each secondary maximum (W = 2λD / a).';
      }

      uiRef.setHUD({
        formulaLatex,
        formulaText,
        badge: isCircular
          ? { text: 'Airy Disk (1.22λ/D)', tone: 'warn' }
          : { text: 'Rectangular Slit', tone: 'info' },
        metrics: [
          {
            label: isCircular ? '1st Min r₁' : '1st Min y₁',
            value: Number.isFinite(minPosMm) ? `${minPosMm.toFixed(2)} mm` : '> 90°',
            tone: 'accent',
          },
          {
            label: 'Central Width',
            value: Number.isFinite(centralWidthMm) ? `${centralWidthMm.toFixed(2)} mm` : '> 90°',
          },
          {
            label: 'θ₁',
            value: Number.isFinite(theta1Deg) ? `${theta1Deg.toFixed(2)}°` : '—',
          },
          {
            label: isCircular ? 'Dia d_ap' : 'Width a',
            value: `${a.toFixed(3)} mm`,
          },
          {
            label: isWhite ? 'Source' : 'λ',
            value: isWhite ? 'White (25λ)' : `${Math.round(wavelength)} nm`,
          },
          {
            label: 'D',
            value: `${D.toFixed(2)} m`,
          },
        ],
        note,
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
    centerAxisRay = null;
    minRayPos = null;
    minRayNeg = null;
    dimLineD = null;
    dimTickSlit = null;
    dimTickScreen = null;
    dimLabelD = null;
    graphGroup = null;
    graphCurveLine = null;
    graphCurveRibbon = null;
    graphFillMesh = null;
    graphMinLinePos = null;
    graphMinLineNeg = null;
    graphBaseLine = null;
    graphCenterLine = null;
    labelLaser = null;
    labelSlit = null;
    labelScreen = null;
    labelGraph = null;
    lastSourceMode = null;
    lastApertureShape = null;
    uiRef = null;
  },
};
