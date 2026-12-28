import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  multipleSlitIntensity,
  singleSlitEnvelope,
  wavelengthToRGB,
  whiteLightSamples,
} from '../utils/opticsMath.js';

const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
const LASER_X = -8.0;
const SLIT_X = -3.2;

const SCREEN_WIDTH = 7.4;
const SCREEN_HEIGHT = 3.8;
const Y_MAX_METERS = 0.025; // ±25 mm physical viewing screen half-width
const PROBE_Y_MAX_MM = 20.0; // ±20.0 mm interactive probe travel range

const SCREEN_TEX_W = 1024;
const SCREEN_TEX_H = 512;
const SLIT_TEX_W = 512;
const SLIT_TEX_H = 512;
const GRAPH_TEX_W = 512;
const GRAPH_TEX_H = 1024;

const GRAPH_OFFSET_X = 0.35;
const GRAPH_DEPTH = 2.05; // x ∈ [screenX + 0.35, screenX + 2.40]

const UNIFORM_SAMPLES = 1400;
const MAX_CURVE_PTS = 4096;
const MAX_ORDER_RAYS = 29; // m up to ±14

const WHITE_HEX = 0xf8fafc;
const WHITE_RGB = {
  r: 248 / 255,
  g: 250 / 255,
  b: 252 / 255,
  r255: 248,
  g255: 250,
  b255: 252,
};
const WHITE_REF_NM = 550;
const WHITE_REF_M = WHITE_REF_NM * 1e-9;
const WHITE_SPECTRAL_COUNT = 23;
const WHITE_SAMPLES = whiteLightSamples(WHITE_SPECTRAL_COUNT, 390, 690).map((s) => ({
  nm: s.nm,
  lambdaM: s.nm * 1e-9,
  rgb: s.rgb,
}));
const WHITE_SUM_R = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.r, 0) || 1;
const WHITE_SUM_G = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.g, 0) || 1;
const WHITE_SUM_B = WHITE_SAMPLES.reduce((acc, s) => acc + s.rgb.b, 0) || 1;
const WHITE_RAY_WAVELENGTHS = [410, 475, 535, 585, 655];

function yMetersToZ(yMeters) {
  return (yMeters / Y_MAX_METERS) * (SCREEN_WIDTH / 2);
}

function zToYMeters(z) {
  return (z / (SCREEN_WIDTH / 2)) * Y_MAX_METERS;
}

function screenOffsetFromD(D) {
  return 3.2 + ((D - 0.5) / 2.5) * 6.8;
}

/**
 * Compute exact N-slit electric-field phasor chain and intensities at probe position y_P.
 * Uses 550 nm green reference wavelength in White Light mode for the phasor polygon,
 * while also returning the exact plotted curve intensity (23-sample spectral mean in white mode)
 * so the 3D XZ curve dot and Lab Graph point sit precisely on the rendered curve.
 */
function computeProbePhasor(params) {
  const { N, d, a, wavelength, D, showEnvelope, sourceMode, probeY } = params;
  const isWhite = sourceMode === 'white';
  const yPMeters = probeY * 1e-3;
  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const refLambdaNm = isWhite ? WHITE_REF_NM : wavelength;
  const refLambdaMeters = refLambdaNm * 1e-9;

  const sinThetaP = yPMeters / Math.hypot(yPMeters, D);
  const deltaPhi = (2 * Math.PI * dMeters * sinThetaP) / refLambdaMeters; // Δφ = 2β
  const beta = deltaPhi * 0.5;

  // Build head-to-tail phasor chain vertices in mathematical (x, y) coords (unit length E_0 = 1)
  const vertices = [{ x: 0, y: 0 }];
  let cx = 0;
  let cy = 0;
  for (let k = 0; k < N; k += 1) {
    const ang = k * deltaPhi;
    cx += Math.cos(ang);
    cy += Math.sin(ang);
    vertices.push({ x: cx, y: cy });
  }

  const rawAmpRatio = Math.hypot(cx, cy) / N;
  const ampRatio = rawAmpRatio < 1e-6 ? 0 : Math.min(1, rawAmpRatio);
  const interferenceI = ampRatio * ampRatio;
  const envVal = singleSlitEnvelope(sinThetaP, aMeters, refLambdaMeters);
  const phasorI = showEnvelope ? interferenceI * envVal : interferenceI;

  let curveI = phasorI;
  if (isWhite) {
    let sumI = 0;
    for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
      sumI += multipleSlitIntensity(
        sinThetaP,
        N,
        dMeters,
        aMeters,
        WHITE_SAMPLES[k].lambdaM,
        showEnvelope
      );
    }
    curveI = sumI / WHITE_SPECTRAL_COUNT;
  }

  // Classify interference state cleanly for pedagogical feedback
  const fracOrder = Math.abs(beta / Math.PI - Math.round(beta / Math.PI));
  let statusText = 'PARTIAL';
  let statusColor = '#7dd3fc';
  let badgeTone = '';
  if (ampRatio >= 0.94) {
    statusText = 'PRINCIPAL MAX';
    statusColor = '#4ade80';
    badgeTone = 'infinity';
  } else if (ampRatio <= 0.055) {
    statusText = 'MIN (CLOSED)';
    statusColor = '#f87171';
    badgeTone = 'virtual';
  } else if (fracOrder > 1 / N) {
    statusText = 'SUBSIDIARY';
    statusColor = '#fbbf24';
    badgeTone = '';
  } else {
    statusText = 'PRINCIPAL LOBE';
    statusColor = '#7dd3fc';
    badgeTone = 'real';
  }

  return {
    yPMeters,
    sinThetaP,
    refLambdaNm,
    deltaPhi,
    deltaPhiDeg: (deltaPhi * 180) / Math.PI,
    deltaPhiPi: deltaPhi / Math.PI,
    vertices,
    resX: cx,
    resY: cy,
    ampRatio,
    interferenceI,
    envVal,
    phasorI,
    curveI,
    statusText,
    statusColor,
    badgeTone,
  };
}

function drawVectorArrowhead(ctx, x1, y1, x2, y2, headLen, headHalfW, fillStyle) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const bx = x2 - ux * headLen;
  const by = y2 - uy * headLen;

  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(bx + px * headHalfW, by + py * headHalfW);
  ctx.lineTo(bx - px * headHalfW, by - py * headHalfW);
  ctx.closePath();
  ctx.fill();
}

/**
 * Draw crisp live Phasor Vector Addition Polygon inside the 220x170 preview canvas.
 * Shows all N individual electric-field phasor arrows (E_1 ... E_N) added head-to-tail
 * plus the bold glowing amber resultant vector E_res from start to tip.
 */
function drawPhasorPolygonCanvas(ctx, w, h, probeData, params, rgb) {
  const { N, probeY, sourceMode } = params;
  const isWhite = sourceMode === 'white';
  const { vertices, resX, resY, deltaPhi, ampRatio, statusText, statusColor } = probeData;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Deep instrument panel background
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.52, 8, w * 0.5, h * 0.52, w * 0.72);
  bg.addColorStop(0, '#0a1326');
  bg.addColorStop(1, '#040812');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle top bar & bottom gauge margins
  const topPad = 24;
  const botPad = 22;
  const sidePad = 16;
  const drawW = w - sidePad * 2;
  const drawH = h - topPad - botPad;
  const viewCx = w * 0.5;
  const viewCy = topPad + drawH * 0.5;

  // Faint instrument grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sidePad - 6, viewCy);
  ctx.lineTo(w - sidePad + 6, viewCy);
  ctx.moveTo(viewCx, topPad - 2);
  ctx.lineTo(viewCx, h - botPad + 2);
  ctx.stroke();

  // Compute polygon bounding box in phasor units (y flipped for canvas)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i <= N; i += 1) {
    const vx = vertices[i].x;
    const vy = -vertices[i].y;
    if (vx < minX) minX = vx;
    if (vx > maxX) maxX = vx;
    if (vy < minY) minY = vy;
    if (vy > maxY) maxY = vy;
  }
  const bw = Math.max(0, maxX - minX);
  const bh = Math.max(0, maxY - minY);

  // Smooth bounded scaling: keeps straight-line N*E_0 = full width, regular N-gons crisp,
  // and gently boosts tiny high-N star polygons without jumpy discontinuities
  const baseScale = (drawW - 10) / N;
  const rawExtent = Math.max(bw, bh) * baseScale;
  const targetExtent = 74;
  let scale = baseScale;
  if (rawExtent < targetExtent) {
    const needed = targetExtent / Math.max(Math.max(bw, bh), 0.75);
    const maxBoost = Math.min(baseScale * 4.5, 58);
    const t = Math.min(1, (targetExtent - rawExtent) / 30);
    const smoothT = t * t * (3 - 2 * t);
    scale = baseScale + smoothT * Math.max(0, Math.min(needed, maxBoost) - baseScale);
  }
  const fitW = bw > 1e-4 ? (drawW - 10) / bw : scale;
  const fitH = bh > 1e-4 ? (drawH - 22) / bh : scale;
  scale = Math.min(scale, fitW, fitH);
  const zoomFactor = scale / baseScale;

  // Detect antiparallel zig-zag (Δφ ≈ ±π) so overlapping reversed arrows remain individually visible
  const cosDPhi = Math.cos(deltaPhi);
  const sinDPhi = Math.sin(deltaPhi);
  const antiBlend = cosDPhi < -0.97 ? Math.min(1, (-0.97 - cosDPhi) / 0.028) : 0;
  const staggerStep = antiBlend * Math.min(4.6, 30 / Math.max(2, N));
  const totalStaggerH = staggerStep * (N - 1);

  // Detect near-collinear aligned state (principal max) so E_res offsets cleanly below chain
  const maxArcDevPx = bh * scale;
  const resPx = Math.hypot(resX, resY) * scale;
  const alignedBlend =
    cosDPhi > 0.9 && ampRatio > 0.85 && resPx > 14 && maxArcDevPx < 10
      ? Math.max(0, 1 - maxArcDevPx / 10)
      : 0;
  const parallelOffsetDir = sinDPhi < -1e-4 ? -1 : 1; // push away from curve bow
  const resParallelOffsetY =
    antiBlend > 0.25
      ? totalStaggerH * 0.5 + 14
      : alignedBlend * 14 * parallelOffsetDir;

  // Center polygon visually inside viewport (accounting for any collinear resultant strip)
  const polyMidX = (minX + maxX) * 0.5;
  const polyMidY = (minY + maxY) * 0.5;
  const originX = viewCx - polyMidX * scale;
  const originY =
    viewCy -
    polyMidY * scale -
    (antiBlend > 0.25 ? 6 : alignedBlend * 6 * parallelOffsetDir);

  // Screen-space vertex coordinates (with optional vertical ladder stagger at Δφ ≈ ±π)
  const pts = new Array(N + 1);
  for (let i = 0; i <= N; i += 1) {
    const sx = originX + vertices[i].x * scale;
    const sy = originY - vertices[i].y * scale;
    pts[i] = { x: sx, y: sy };
  }

  // Brightened phasor color (vivid emerald green for 550 nm ref in White Light mode)
  const arrowR = isWhite ? 74 : Math.round(Math.min(255, rgb.r255 * 0.72 + 78));
  const arrowG = isWhite ? 222 : Math.round(Math.min(255, rgb.g255 * 0.72 + 78));
  const arrowB = isWhite ? 128 : Math.round(Math.min(255, rgb.b255 * 0.72 + 78));
  const arrowColor = `rgb(${arrowR}, ${arrowG}, ${arrowB})`;
  const arrowGlowColor = `rgba(${arrowR}, ${arrowG}, ${arrowB}, 0.28)`;

  // Subtle turning-angle Δφ arc at P_1 when geometry is clear
  const wrappedPhi = Math.atan2(sinDPhi, cosDPhi);
  const absWrappedDeg = Math.abs((wrappedPhi * 180) / Math.PI);
  if (N >= 2 && antiBlend < 0.1 && scale >= 14 && absWrappedDeg >= 12 && absWrappedDeg <= 165) {
    const p1 = pts[1];
    const extLen = Math.min(22, scale * 0.55);
    const arcR = Math.min(13, scale * 0.38);

    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p1.x + extLen, p1.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    // Canvas angles: 0 is +x, -wrappedPhi is rotated direction
    ctx.arc(p1.x, p1.y, arcR, 0, -wrappedPhi, wrappedPhi > 0);
    ctx.stroke();

    if (N <= 9 && arcR >= 9) {
      const midAng = -wrappedPhi * 0.5;
      ctx.fillStyle = 'rgba(125, 211, 252, 0.9)';
      ctx.font = "600 8px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Δφ', p1.x + Math.cos(midAng) * (arcR + 8), p1.y + Math.sin(midAng) * (arcR + 8));
    }
    ctx.restore();
  }

  // Draw all N individual head-to-tail electric-field phasor arrows (E_1 ... E_N)
  const headLen = Math.max(4.0, Math.min(7.5, scale * 0.28));
  const headHalfW = headLen * 0.45;
  const lineW = N > 12 ? 1.45 : 1.85;

  for (let k = 0; k < N; k += 1) {
    const yOff = antiBlend > 0 ? (k - (N - 1) * 0.5) * staggerStep : 0;
    const x1 = pts[k].x;
    const y1 = pts[k].y + yOff;
    const x2 = pts[k + 1].x;
    const y2 = pts[k + 1].y + yOff;
    const segLen = Math.hypot(x2 - x1, y2 - y1);

    // Soft glow stroke
    ctx.strokeStyle = arrowGlowColor;
    ctx.lineWidth = lineW + 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Crisp arrow shaft (shortened slightly before tip so arrowhead stays sharp)
    const trim = segLen > headLen + 1.5 ? headLen * 0.72 : 0;
    const sx2 = segLen > 1e-3 ? x2 - ((x2 - x1) / segLen) * trim : x2;
    const sy2 = segLen > 1e-3 ? y2 - ((y2 - y1) / segLen) * trim : y2;

    ctx.strokeStyle = arrowColor;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(sx2, sy2);
    ctx.stroke();

    drawVectorArrowhead(ctx, x1, y1, x2, y2, headLen, headHalfW, arrowColor);

    // Subtle joint dots & concise E_k labels when uncrowded
    if (k > 0 && antiBlend < 0.25) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
      ctx.beginPath();
      ctx.arc(x1, y1, N > 12 ? 1.3 : 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    const showLabel =
      antiBlend < 0.25 &&
      ((N <= 5 && scale >= 20) || (N > 5 && scale >= 12 && (k === 0 || k === N - 1)));
    if (showLabel) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      // Offset label slightly outward from polygon center
      let nx = -(y2 - y1) / Math.max(1e-3, segLen);
      let ny = (x2 - x1) / Math.max(1e-3, segLen);
      if (alignedBlend > 0.5) {
        nx = 0;
        ny = -parallelOffsetDir;
      } else {
        const toCenterX = viewCx - mx;
        const toCenterY = viewCy - my;
        if (nx * toCenterX + ny * toCenterY > 0) {
          nx = -nx;
          ny = -ny;
        }
      }
      const lblOff = N <= 5 ? 9.5 : 8.5;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = "600 8.5px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`E${k + 1}`, mx + nx * lblOff, my + ny * lblOff);
    }
  }

  // Start point marker (P_0)
  const startY = pts[0].y + (antiBlend > 0 ? -(N - 1) * 0.5 * staggerStep : 0);
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(pts[0].x, startY, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bold glowing amber Resultant Vector E_res (from start to tip)
  const rStartX = pts[0].x;
  const rStartY = antiBlend > 0.25 ? originY + resParallelOffsetY : pts[0].y + resParallelOffsetY;
  const rEndX = antiBlend > 0.25 ? pts[0].x + resX * scale : pts[N].x;
  const rEndY =
    antiBlend > 0.25 ? originY + resParallelOffsetY - resY * scale : pts[N].y + resParallelOffsetY;
  const drawnResLen = Math.hypot(rEndX - rStartX, rEndY - rStartY);

  if (drawnResLen >= 3.5) {
    // Dashed bracket drops when resultant is offset parallel to a flat/antiparallel chain
    if (Math.abs(resParallelOffsetY) > 2.5) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, startY);
      ctx.lineTo(rStartX, rStartY);
      const tipY = pts[N].y + (antiBlend > 0 ? (N - 1) * 0.5 * staggerStep : 0);
      ctx.moveTo(pts[N].x, tipY);
      ctx.lineTo(rEndX, rEndY);
      ctx.stroke();
      ctx.restore();
    }

    // Multi-pass glowing amber resultant shaft
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(rStartX, rStartY);
    ctx.lineTo(rEndX, rEndY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(rStartX, rStartY);
    ctx.lineTo(rEndX, rEndY);
    ctx.stroke();

    const rHeadLen = Math.min(9.5, Math.max(5.5, drawnResLen * 0.34));
    const rHeadHalfW = rHeadLen * 0.48;
    const rTrim = drawnResLen > rHeadLen + 1.5 ? rHeadLen * 0.72 : 0;
    const rx2 = rEndX - ((rEndX - rStartX) / drawnResLen) * rTrim;
    const ry2 = rEndY - ((rEndY - rStartY) / drawnResLen) * rTrim;

    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(rStartX, rStartY);
    ctx.lineTo(rx2, ry2);
    ctx.stroke();

    drawVectorArrowhead(ctx, rStartX, rStartY, rEndX, rEndY, rHeadLen, rHeadHalfW, '#fde047');

    // Crisp E_res label
    const rmx = (rStartX + rEndX) * 0.5;
    const rmy = (rStartY + rEndY) * 0.5;
    const rLabel = ampRatio >= 0.96 ? `E_res = ${N}E₀` : 'E_res';
    let lx = rmx;
    let ly = rmy;
    if (Math.abs(resParallelOffsetY) > 2.5) {
      ly += resParallelOffsetY >= 0 ? 11 : -11;
    } else {
      let nx = -(rEndY - rStartY) / drawnResLen;
      let ny = (rEndX - rStartX) / drawnResLen;
      // Place E_res label gently away from polygon midpoint
      if (nx * (viewCx - rmx) + ny * (viewCy - rmy) > 0) {
        nx = -nx;
        ny = -ny;
      }
      lx += nx * 10;
      ly += ny * 10;
    }
    lx = Math.max(30, Math.min(w - 30, lx));
    ly = Math.max(topPad + 7, Math.min(h - botPad - 7, ly));
    ctx.fillStyle = '#fde68a';
    ctx.font = "700 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rLabel, lx, ly);
  } else {
    // Closed polygon destructive minimum: glowing closure ring at P_0 = P_N
    const cxZero = rStartX;
    const cyZero = antiBlend > 0.25 ? originY + resParallelOffsetY : pts[0].y;
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cxZero, cyZero, 6.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cxZero, cyZero, 4.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fca5a5';
    ctx.font = "700 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lblY = cyZero + 14 < h - botPad - 5 ? cyZero + 14 : cyZero - 13;
    ctx.fillText('E_res ≈ 0', Math.max(32, Math.min(w - 32, cxZero)), lblY);
  }

  // Top telemetry strip inside canvas
  ctx.fillStyle = 'rgba(10, 17, 32, 0.72)';
  ctx.fillRect(0, 0, w, 19);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 19.5);
  ctx.lineTo(w, 19.5);
  ctx.stroke();

  const ySign = probeY > 0.04 ? '+' : probeY < -0.04 ? '−' : '';
  ctx.fillStyle = '#fcd34d';
  ctx.font = "700 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`y_P = ${ySign}${Math.abs(probeY).toFixed(1)} mm`, 7, 10);

  ctx.fillStyle = statusColor;
  ctx.font = "700 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.fillText(statusText, w - 7, 10);

  // Bottom amplitude gauge strip (|E_res| / N E_0)
  const barX = 8;
  const barY = h - 11;
  const barW = zoomFactor > 1.12 ? w - 62 : w - 16;
  const barH = 4.5;

  ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 2.5);
  ctx.fill();

  const fillW = Math.max(ampRatio > 0.005 ? 3 : 0, barW * ampRatio);
  if (fillW > 0) {
    const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    barGrad.addColorStop(0, '#f59e0b');
    barGrad.addColorStop(1, '#fde047');
    ctx.fillStyle = barGrad;
    ctx.beginPath();
    ctx.roundRect(barX, barY, fillW, barH, 2.5);
    ctx.fill();
  }

  if (zoomFactor > 1.12) {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = "600 8px 'JetBrains Mono', monospace";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`zoom ×${zoomFactor.toFixed(1)}`, w - 7, barY + 2);
  }

  ctx.restore();
}

/**
 * Draw glowing N-slit aperture plate texture.
 */
function drawSlitPlateCanvas(canvas, N, dMm, aMm, rgb) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Dark anodized etched mask surface
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(0.5, '#090e1a');
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed metal horizontal grain
  ctx.fillStyle = 'rgba(148, 163, 184, 0.03)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }

  // Etched recessed aperture window border
  const winPadX = w * 0.08;
  const winPadY = h * 0.14;
  const winW = w - winPadX * 2;
  const winH = h - winPadY * 2;

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(winPadX, winPadY, winW, winH);

  // Compute readable slit spacing so all N slits remain distinct and respond to d & a
  const usableW = winW * 0.88;
  const idealSpacing = 18 + (dMm / 0.45) * 62;
  const maxSpacing = N > 1 ? usableW / (N - 1) : usableW;
  const minReadableSpacing = N > 1 ? Math.min(maxSpacing, 16) : usableW;
  const dPx = N > 1 ? Math.max(minReadableSpacing, Math.min(idealSpacing, maxSpacing)) : 0;

  const slitWidthRatio = Math.max(0.14, Math.min(0.58, (aMm / Math.max(0.05, dMm)) * 1.15));
  const slitW = N > 1
    ? Math.max(2.5, Math.min(dPx * 0.62, Math.max(3, dPx * slitWidthRatio)))
    : Math.max(6, (aMm / 0.1) * 26);

  const slitTop = winPadY + winH * 0.12;
  const slitH = winH * 0.76;
  const cx = w / 2;
  const startX = N > 1 ? cx - ((N - 1) * dPx) / 2 : cx;

  // Draw laser bloom glow behind slit openings
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < N; i += 1) {
    const sx = startX + i * dPx;
    const glowW = Math.max(12, slitW * 3.8);
    const glowGrad = ctx.createLinearGradient(sx - glowW / 2, 0, sx + glowW / 2, 0);
    glowGrad.addColorStop(0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
    glowGrad.addColorStop(0.5, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.55)`);
    glowGrad.addColorStop(1, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0)`);
    ctx.fillStyle = glowGrad;
    ctx.fillRect(sx - glowW / 2, slitTop - 10, glowW, slitH + 20);
  }
  ctx.restore();

  // Draw crisp individual slit openings with white-hot core
  for (let i = 0; i < N; i += 1) {
    const sx = startX + i * dPx;
    const coreGrad = ctx.createLinearGradient(sx - slitW / 2, 0, sx + slitW / 2, 0);
    coreGrad.addColorStop(0, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.9)`);
    coreGrad.addColorStop(0.5, '#f8fafc');
    coreGrad.addColorStop(1, `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.9)`);
    ctx.fillStyle = coreGrad;
    ctx.fillRect(sx - slitW / 2, slitTop, slitW, slitH);

    // Subtle hairline top/bottom alignment tick marks
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    ctx.fillRect(sx - 0.8, winPadY + 4, 1.6, 12);
    ctx.fillRect(sx - 0.8, winPadY + winH - 16, 1.6, 12);
  }

  // Etched plate legend
  ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
  ctx.font = "600 22px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`N = ${N} SLITS  ·  d = ${dMm.toFixed(2)} mm`, w / 2, h - 34);

  ctx.fillStyle = 'rgba(125, 211, 252, 0.65)';
  ctx.font = "600 17px 'JetBrains Mono', monospace";
  ctx.fillText(`a = ${aMm.toFixed(3)} mm`, w / 2, 34);
}

/**
 * Draw dark translucent XZ graph grid card texture.
 */
function drawGraphCardCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Full card maps to X: [screenX + 0.35 - 0.17, screenX + 2.40 + 0.17] and Z: [-(SCREEN_WIDTH/2+0.17), +(SCREEN_WIDTH/2+0.17)]
  const cardPadX = 0.17;
  const cardPadZ = 0.17;
  const totalW = GRAPH_DEPTH + cardPadX * 2;
  const totalH = SCREEN_WIDTH + cardPadZ * 2;

  const toPxX = (localX) => ((localX + cardPadX) / totalW) * w;
  const toPxY = (localZ) => ((localZ + SCREEN_WIDTH / 2 + cardPadZ) / totalH) * h;

  // Rounded dark translucent card
  ctx.fillStyle = 'rgba(7, 13, 25, 0.88)';
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, 20);
  ctx.fill();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Subtle vertical grid lines for intensity I = 0, 0.25, 0.5, 0.75, 1.0
  const x0 = toPxX(0);
  const x1 = toPxX(GRAPH_DEPTH);
  const yTop = toPxY(-SCREEN_WIDTH / 2);
  const yBot = toPxY(SCREEN_WIDTH / 2);

  for (let i = 0; i <= 4; i += 1) {
    const frac = i / 4;
    const gx = toPxX(frac * GRAPH_DEPTH);
    ctx.strokeStyle = i === 0
      ? 'rgba(148, 163, 184, 0.75)'
      : i === 4
        ? 'rgba(56, 189, 248, 0.45)'
        : 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = i === 0 ? 3 : 2;
    ctx.setLineDash(i === 0 ? [] : [8, 8]);
    ctx.beginPath();
    ctx.moveTo(gx, yTop);
    ctx.lineTo(gx, yBot);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Horizontal grid lines matching millimeter ticks (-20, -10, 0, +10, +20 mm)
  for (let mm = -20; mm <= 20; mm += 5) {
    const isMajor = mm % 10 === 0;
    const isZero = mm === 0;
    const zPos = yMetersToZ(mm * 1e-3);
    const gy = toPxY(zPos);
    ctx.strokeStyle = isZero
      ? 'rgba(56, 189, 248, 0.45)'
      : isMajor
        ? 'rgba(148, 163, 184, 0.22)'
        : 'rgba(148, 163, 184, 0.10)';
    ctx.lineWidth = isZero ? 2.5 : isMajor ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, gy);
    ctx.lineTo(x1, gy);
    ctx.stroke();

    if (isMajor) {
      ctx.fillStyle = isZero ? '#7dd3fc' : 'rgba(148, 163, 184, 0.78)';
      ctx.font = "600 18px 'JetBrains Mono', monospace";
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(isZero ? '0' : `${mm > 0 ? '+' : ''}${mm}`, x0 - 8, gy);
    }
  }

  // Axis scale captions at bottom/top of graph
  ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
  ctx.font = "600 18px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('0', x0 + 6, yTop + 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(125, 211, 252, 0.88)';
  ctx.fillText('I₀', x1 - 6, yTop + 6);
}

/**
 * Draw soft radial beam fan gradient texture.
 */
function createFanTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const gradX = ctx.createLinearGradient(0, 0, 256, 0);
  gradX.addColorStop(0.0, 'rgba(255,255,255,0.65)');
  gradX.addColorStop(0.28, 'rgba(255,255,255,0.28)');
  gradX.addColorStop(1.0, 'rgba(255,255,255,0.08)');
  ctx.fillStyle = gradX;
  ctx.fillRect(0, 0, 256, 256);

  // Soft vertical edge fade so the fan edges don't look harshly clipped
  ctx.globalCompositeOperation = 'destination-in';
  const gradY = ctx.createLinearGradient(0, 0, 0, 256);
  gradY.addColorStop(0.0, 'rgba(255,255,255,0)');
  gradY.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  gradY.addColorStop(0.5, 'rgba(255,255,255,1)');
  gradY.addColorStop(0.82, 'rgba(255,255,255,0.85)');
  gradY.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradY;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Render high-resolution viewing screen interference pattern CanvasTexture.
 * Uses sub-pixel max pooling so ultra-sharp N=20 principal maxima never drop out.
 * Supports both monochromatic and 23-sample spectrally integrated white light.
 */
function drawViewingScreenCanvas(canvas, params, rgb, principalOrders) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const { N, d, a, wavelength, D, showEnvelope, sourceMode } = params;
  const isWhite = sourceMode === 'white';

  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const lambdaMeters = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;

  // Precompute vertical Gaussian band profile (leaving clean margin for bottom scale)
  const vProfile = new Float32Array(h);
  const bandCenter = h * 0.44;
  const bandSigma = h * 0.27;
  for (let py = 0; py < h; py += 1) {
    if (py > h - 64) {
      vProfile[py] = 0;
    } else {
      const dv = (py - bandCenter) / bandSigma;
      vProfile[py] = Math.exp(-0.5 * dv * dv);
    }
  }

  const colEnv = new Float32Array(w);
  const imgData = ctx.createImageData(w, h);
  const data = imgData.data;

  if (!isWhite) {
    // ─── Monochromatic Mode (preserved sub-pixel max pooling) ───────
    const colIntensity = new Float32Array(w);
    const subSamples = 5;

    for (let px = 0; px < w; px += 1) {
      let maxI = 0;
      let envCenter = 1;
      for (let s = 0; s < subSamples; s += 1) {
        const u = (px + (s + 0.5) / subSamples) / w;
        const y = (u * 2 - 1) * Y_MAX_METERS;
        const sinT = y / Math.hypot(y, D);
        const val = multipleSlitIntensity(sinT, N, dMeters, aMeters, lambdaMeters, showEnvelope);
        if (val > maxI) maxI = val;
        if (s === 2) {
          envCenter = singleSlitEnvelope(sinT, aMeters, lambdaMeters);
        }
      }
      colIntensity[px] = maxI;
      colEnv[px] = envCenter;
    }

    // Analytically inject exact principal maxima into their corresponding pixel bin
    for (const ord of principalOrders) {
      if (Math.abs(ord.yM) > Y_MAX_METERS) continue;
      const u = (ord.yM / Y_MAX_METERS + 1) * 0.5;
      const px = Math.max(0, Math.min(w - 1, Math.round(u * (w - 1))));
      const exactI = showEnvelope ? ord.env : 1.0;
      if (exactI > colIntensity[px]) colIntensity[px] = exactI;
    }

    for (let px = 0; px < w; px += 1) {
      const rawI = colIntensity[px];
      // Perceptual gamma lifts weak subsidiary (N-2) maxima so they stay clearly visible
      const lifted = Math.pow(Math.max(0, Math.min(1, rawI)), 0.44);
      // Slight neighboring bloom estimate for principal maxima glow realism
      const leftI = px > 1 ? colIntensity[px - 2] : 0;
      const rightI = px < w - 2 ? colIntensity[px + 2] : 0;
      const bloom = 0.26 * Math.max(leftI, rightI);
      const whiteMix = Math.max(0, (rawI - 0.58) / 0.42) * 0.72;

      const baseR = rgb.r * (1 - whiteMix) + whiteMix;
      const baseG = rgb.g * (1 - whiteMix) + whiteMix;
      const baseB = rgb.b * (1 - whiteMix) + whiteMix;

      const total = Math.min(1.0, lifted + bloom * 0.45);
      const pixR = Math.round(Math.min(1, baseR * total) * 255);
      const pixG = Math.round(Math.min(1, baseG * total) * 255);
      const pixB = Math.round(Math.min(1, baseB * total) * 255);

      for (let py = 0; py < h; py += 1) {
        const idx = (py * w + px) * 4;
        const vp = vProfile[py];
        // Subtle matte lab dark-blue screen background
        data[idx] = Math.min(255, 6 + Math.round(pixR * vp));
        data[idx + 1] = Math.min(255, 10 + Math.round(pixG * vp));
        data[idx + 2] = Math.min(255, 19 + Math.round(pixB * vp));
        data[idx + 3] = 255;
      }
    }
  } else {
    // ─── White Light Mode: 23-Sample Spectral Integration + Peak Pool ─
    const subSamples = 5;
    const wMaxGrid = new Float32Array(w * WHITE_SPECTRAL_COUNT);
    const sinMax = Y_MAX_METERS / Math.hypot(Y_MAX_METERS, D);

    for (let px = 0; px < w; px += 1) {
      const rowOff = px * WHITE_SPECTRAL_COUNT;
      for (let s = 0; s < subSamples; s += 1) {
        const u = (px + (s + 0.5) / subSamples) / w;
        const y = (u * 2 - 1) * Y_MAX_METERS;
        const sinT = y / Math.hypot(y, D);
        for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
          const val = multipleSlitIntensity(
            sinT,
            N,
            dMeters,
            aMeters,
            WHITE_SAMPLES[k].lambdaM,
            showEnvelope
          );
          if (val > wMaxGrid[rowOff + k]) {
            wMaxGrid[rowOff + k] = val;
          }
        }
        if (s === 2) {
          colEnv[px] = singleSlitEnvelope(sinT, aMeters, WHITE_REF_M);
        }
      }
    }

    // Analytically inject exact principal maxima for every spectral sample
    // so m = 0 (white) and razor-sharp rainbow m = ±1, ±2, ... never drop out
    for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
      const lamM = WHITE_SAMPLES[k].lambdaM;
      const maxM = Math.min(60, Math.floor((dMeters * sinMax) / lamM + 1e-6));
      for (let m = -maxM; m <= maxM; m += 1) {
        const sinTM = (m * lamM) / dMeters;
        if (Math.abs(sinTM) >= 0.999) continue;
        const yM = D * (sinTM / Math.sqrt(1 - sinTM * sinTM));
        if (Math.abs(yM) > Y_MAX_METERS) continue;
        const u = (yM / Y_MAX_METERS + 1) * 0.5;
        const px = Math.max(0, Math.min(w - 1, Math.round(u * (w - 1))));
        const exactI = showEnvelope ? singleSlitEnvelope(sinTM, aMeters, lamM) : 1.0;
        const cell = px * WHITE_SPECTRAL_COUNT + k;
        if (exactI > wMaxGrid[cell]) wMaxGrid[cell] = exactI;
      }
    }

    const colR = new Float32Array(w);
    const colG = new Float32Array(w);
    const colB = new Float32Array(w);
    const colLum = new Float32Array(w);

    for (let px = 0; px < w; px += 1) {
      const rowOff = px * WHITE_SPECTRAL_COUNT;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let sumI = 0;
      let maxI = 0;
      for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
        const val = wMaxGrid[rowOff + k];
        sumI += val;
        if (val > maxI) maxI = val;
        const sRgb = WHITE_SAMPLES[k].rgb;
        accR += val * sRgb.r;
        accG += val * sRgb.g;
        accB += val * sRgb.b;
      }
      const nr = accR / WHITE_SUM_R;
      const ng = accG / WHITE_SUM_G;
      const nb = accB / WHITE_SUM_B;
      const maxCh = Math.max(nr, ng, nb);
      const meanI = sumI / WHITE_SPECTRAL_COUNT;

      // Balanced luminance: white m=0 hits 1.0, isolated N=20 rainbow peaks stay vivid, gaps stay dark
      const lum = Math.min(
        1.0,
        0.38 * Math.pow(Math.max(0, meanI), 0.44) +
          0.62 * Math.pow(Math.max(0, meanI * 0.4 + maxI * 0.6), 0.5)
      );
      const whiteMix = Math.max(0, (meanI - 0.56) / 0.44) * 0.78;
      if (maxCh > 1e-6) {
        const cr = nr / maxCh;
        const cg = ng / maxCh;
        const cb = nb / maxCh;
        colR[px] = cr * (1 - whiteMix) + whiteMix;
        colG[px] = cg * (1 - whiteMix) + whiteMix;
        colB[px] = cb * (1 - whiteMix) + whiteMix;
      }
      colLum[px] = lum;
    }

    for (let px = 0; px < w; px += 1) {
      const leftL = px > 1 ? colLum[px - 2] : 0;
      const rightL = px < w - 2 ? colLum[px + 2] : 0;
      const bloom = 0.22 * Math.max(leftL, rightL);
      const total = Math.min(1.0, colLum[px] + bloom * 0.35);

      const pixR = Math.round(Math.min(1, colR[px] * total) * 255);
      const pixG = Math.round(Math.min(1, colG[px] * total) * 255);
      const pixB = Math.round(Math.min(1, colB[px] * total) * 255);

      for (let py = 0; py < h; py += 1) {
        const idx = (py * w + px) * 4;
        const vp = vProfile[py];
        data[idx] = Math.min(255, 6 + Math.round(pixR * vp));
        data[idx + 1] = Math.min(255, 10 + Math.round(pixG * vp));
        data[idx + 2] = Math.min(255, 19 + Math.round(pixB * vp));
        data[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle horizontal optical axis hairline
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, bandCenter);
  ctx.lineTo(w, bandCenter);
  ctx.stroke();

  // Optional dashed amber envelope trace directly on screen for extra intuition
  if (showEnvelope) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    for (let px = 0; px < w; px += 2) {
      const ey = h - 72 - colEnv[px] * (h * 0.62);
      if (px === 0) ctx.moveTo(px, ey);
      else ctx.lineTo(px, ey);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Order labels (m = 0, ±1, ±2...) along the top when sufficiently spaced
  ctx.font = "600 17px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let lastLabelX = -100;
  for (const ord of principalOrders) {
    if (Math.abs(ord.yM) > Y_MAX_METERS * 0.94) continue;
    const u = (ord.yM / Y_MAX_METERS + 1) * 0.5;
    const px = u * w;
    if (ord.m === 0 || Math.abs(px - lastLabelX) >= 48) {
      const isVisible = !showEnvelope || ord.env > 0.04;
      if (isVisible) {
        ctx.fillStyle = ord.m === 0 ? '#7dd3fc' : 'rgba(226, 232, 240, 0.78)';
        ctx.fillText(ord.m === 0 ? 'm=0' : `${ord.m > 0 ? '+' : ''}${ord.m}`, px, 14);
        lastLabelX = px;
      }
    }
  }

  // Subtle dark footer strip for millimeter scale
  ctx.fillStyle = 'rgba(5, 9, 18, 0.88)';
  ctx.fillRect(0, h - 62, w, 62);
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h - 62);
  ctx.lineTo(w, h - 62);
  ctx.stroke();

  // Millimeter tick scale from -25 to +25 mm
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let mm = -25; mm <= 25; mm += 1) {
    const u = (mm * 1e-3 / Y_MAX_METERS + 1) * 0.5;
    const px = u * w;
    const isMajor = mm % 5 === 0;
    const isZero = mm === 0;
    const tickH = isZero ? 24 : isMajor ? 18 : 9;

    ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isZero ? 3 : isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(px, h - 62);
    ctx.lineTo(px, h - 62 + tickH);
    ctx.stroke();

    if (isMajor && Math.abs(mm) <= 25) {
      ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
      ctx.font = `${isZero ? '700' : '600'} 18px 'JetBrains Mono', monospace`;
      const lbl = isZero ? '0' : `${mm > 0 ? '+' : ''}${mm}`;
      ctx.fillText(lbl, Math.max(22, Math.min(w - 22, px)), h - 24);
    }
  }

  // Unit badge bottom-right
  ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.fillText('mm', w - 10, h - 46);
}

/**
 * Sample dense curve points + exact analytical principal maxima & flanking shoulders
 * so peaks never clip or skip even at N = 20, d = 0.45 mm, λ = 380 nm, D = 0.5 m.
 * In white mode, integrates spectrally across 23 visible wavelengths (390-690 nm)
 * and injects analytical peaks for every wavelength so m = 0 and dispersed orders stay razor-sharp.
 */
function buildSampleData(params) {
  const { N, d, a, wavelength, D, showEnvelope, sourceMode } = params;
  const isWhite = sourceMode === 'white';
  const dMeters = d * 1e-3;
  const aMeters = a * 1e-3;
  const refLambdaMeters = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;

  const ySet = [];
  for (let i = 0; i < UNIFORM_SAMPLES; i += 1) {
    const t = i / (UNIFORM_SAMPLES - 1);
    ySet.push((t * 2 - 1) * Y_MAX_METERS);
  }

  // Compute reference principal maxima (exact λ in mono mode, 550 nm ref in white mode)
  const sinMax = Y_MAX_METERS / Math.hypot(Y_MAX_METERS, D);
  const maxM = Math.min(60, Math.floor((dMeters * sinMax) / refLambdaMeters + 1e-6));
  const halfWidthApprox = (refLambdaMeters * D) / (N * dMeters);
  const principalOrders = [];

  for (let m = -maxM; m <= maxM; m += 1) {
    const sinThetaM = (m * refLambdaMeters) / dMeters;
    if (Math.abs(sinThetaM) >= 0.999) continue;
    const yM = D * (sinThetaM / Math.sqrt(1 - sinThetaM * sinThetaM));
    if (Math.abs(yM) > Y_MAX_METERS) continue;

    const env = singleSlitEnvelope(sinThetaM, aMeters, refLambdaMeters);
    principalOrders.push({ m, sinTheta: sinThetaM, yM, env });

    if (!isWhite) {
      // Inject exact peak and narrow flanking shoulders to preserve razor-sharp shape
      const offsets = [0, -0.35, 0.35, -0.75, 0.75];
      for (const off of offsets) {
        const yCand = yM + off * halfWidthApprox;
        if (Math.abs(yCand) <= Y_MAX_METERS) ySet.push(yCand);
      }
    }
  }

  if (isWhite) {
    // Inject exact central m = 0 and dispersed principal maxima across all 23 wavelengths
    const includeShoulders = maxM <= 12;
    ySet.push(0);
    for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
      const lamM = WHITE_SAMPLES[k].lambdaM;
      const hw = (lamM * D) / (N * dMeters);
      const maxMK = Math.min(60, Math.floor((dMeters * sinMax) / lamM + 1e-6));
      for (let m = -maxMK; m <= maxMK; m += 1) {
        if (m === 0) continue;
        const sinTM = (m * lamM) / dMeters;
        if (Math.abs(sinTM) >= 0.999) continue;
        const yM = D * (sinTM / Math.sqrt(1 - sinTM * sinTM));
        if (Math.abs(yM) > Y_MAX_METERS) continue;
        ySet.push(yM);
        if (includeShoulders) {
          const yLeft = yM - 0.45 * hw;
          const yRight = yM + 0.45 * hw;
          if (Math.abs(yLeft) <= Y_MAX_METERS) ySet.push(yLeft);
          if (Math.abs(yRight) <= Y_MAX_METERS) ySet.push(yRight);
        }
      }
    }
  }

  ySet.sort((p, q) => p - q);

  // Deduplicate ultra-close samples across full [-Y_MAX, +Y_MAX] span
  const minGap = isWhite ? 5e-6 : 1e-7;
  const dedupedY = [];
  for (let i = 0; i < ySet.length; i += 1) {
    const y = ySet[i];
    if (dedupedY.length > 0 && y - dedupedY[dedupedY.length - 1] < minGap) continue;
    dedupedY.push(y);
  }

  // If extreme parameters exceed MAX_CURVE_PTS, evenly subsample so the full screen span is preserved
  let finalY = dedupedY;
  if (dedupedY.length > MAX_CURVE_PTS) {
    finalY = [];
    const lastIdx = dedupedY.length - 1;
    let zeroAdded = false;
    for (let i = 0; i < MAX_CURVE_PTS; i += 1) {
      const idx = Math.round((i / (MAX_CURVE_PTS - 1)) * lastIdx);
      const y = dedupedY[idx];
      if (!zeroAdded && y > 0) {
        finalY.push(0);
        zeroAdded = true;
      } else if (y === 0) {
        zeroAdded = true;
      }
      finalY.push(y);
    }
    if (finalY.length > MAX_CURVE_PTS) finalY.length = MAX_CURVE_PTS;
  }

  const samples = [];
  for (let i = 0; i < finalY.length; i += 1) {
    const y = finalY[i];
    const sinT = y / Math.hypot(y, D);

    if (!isWhite) {
      const I = multipleSlitIntensity(sinT, N, dMeters, aMeters, refLambdaMeters, showEnvelope);
      const env = singleSlitEnvelope(sinT, aMeters, refLambdaMeters);
      samples.push({ y, I, env });
    } else {
      let sumI = 0;
      let accR = 0;
      let accG = 0;
      let accB = 0;
      for (let k = 0; k < WHITE_SPECTRAL_COUNT; k += 1) {
        const ws = WHITE_SAMPLES[k];
        const val = multipleSlitIntensity(sinT, N, dMeters, aMeters, ws.lambdaM, showEnvelope);
        sumI += val;
        accR += val * ws.rgb.r;
        accG += val * ws.rgb.g;
        accB += val * ws.rgb.b;
      }
      const I = sumI / WHITE_SPECTRAL_COUNT;
      const nr = accR / WHITE_SUM_R;
      const ng = accG / WHITE_SUM_G;
      const nb = accB / WHITE_SUM_B;
      const maxCh = Math.max(nr, ng, nb);
      const cr = maxCh > 1e-6 ? nr / maxCh : 0.97;
      const cg = maxCh > 1e-6 ? ng / maxCh : 0.98;
      const cb = maxCh > 1e-6 ? nb / maxCh : 0.99;
      const env = singleSlitEnvelope(sinT, aMeters, WHITE_REF_M);
      samples.push({ y, I, env, r: cr, g: cg, b: cb });
    }
  }

  return { samples, principalOrders };
}

// ─── Module State ────────────────────────────────────────────────────
let rootGroup = null;
let uiRef = null;
let laserObj = null;
let slitPlateObj = null;
let screenObj = null;
let incomingRay = null;
let fanMesh = null;
let fanGeom = null;
let fanMat = null;

let slitCanvas = null;
let slitTex = null;
let screenCanvas = null;
let screenTex = null;
let graphCanvas = null;
let graphTex = null;

let graphGroup = null;
let fillGeom = null;
let fillMat = null;
let curveGeom = null;
let curveMat = null;
let curveLine = null;
let envelopeGeom = null;
let envelopeMat = null;
let envelopeLine = null;

let orderRays = [];
let orderDots = [];
let orderDotGeom = null;
let orderDotMat = null;

let laserLabel = null;
let slitLabel = null;
let screenLabel = null;
let graphLabel = null;
let lastLabelN = null;

// Interactive Screen Probe Pin P + XZ Curve Indicator Dot + Pattern Cache
let probePinGroup = null;
let probeDragMesh = null;
let probeHaloMesh = null;
let probeLabel = null;
let probeGraphDot = null;
let probeGraphHalo = null;
let probeGraphLineGeom = null;
let probeGraphLine = null;
let lastPatternKey = null;
let cachedPatternData = null;

function updateSlitLabel(N) {
  if (lastLabelN === N && slitLabel) return;
  lastLabelN = N;
  if (slitLabel && rootGroup) {
    rootGroup.remove(slitLabel);
    disposeObject3D(slitLabel);
  }
  slitLabel = createTextSprite(`${N}-Slit Plate`, {
    fontSize: 30,
    color: '#e2e8f0',
    borderColor: 'rgba(148, 163, 184, 0.42)',
    scale: 0.011,
  });
  slitLabel.position.set(SLIT_X, AXIS_Y + 2.02, 0);
  if (rootGroup) rootGroup.add(slitLabel);
}

const experiment = {
  id: 'multipleSlits',
  title: 'Multiple Slits Interference',
  shortTitle: 'Multiple Slits',
  formulaPreview: 'I = I₀ [sin(Nβ)/Nsinβ]²',
  description:
    'Observe how increasing the slit count N sharpens principal maxima as 1/N while forming (N − 2) faint subsidiary maxima between orders.',
  iconSvg: `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
    <line x1="2.5" y1="3" x2="2.5" y2="15"/>
    <line x1="5.75" y1="3" x2="5.75" y2="15"/>
    <line x1="9" y1="3" x2="9" y2="15"/>
    <line x1="12.25" y1="3" x2="12.25" y2="15"/>
    <line x1="15.5" y1="3" x2="15.5" y2="15"/>
  </svg>`,
  cameraPreset: {
    pos3D: [2.0, 8.6, 18.0],
    target3D: [1.5, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
    view2D: 'top',
    orthoHeight: 12.8,
    target2D: [1.3, BENCH_CONSTANTS.OPTICAL_AXIS_Y, -0.8],
  },
  defaultParams: {
    sourceMode: 'mono',
    N: 5,
    d: 0.16,
    a: 0.03,
    wavelength: 520,
    D: 1.4,
    probeY: 0.0,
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
      key: 'N',
      type: 'range',
      label: 'Slit count N',
      min: 2,
      max: 20,
      step: 1,
      decimals: 0,
    },
    {
      key: 'd',
      type: 'range',
      label: 'Slit separation d',
      min: 0.05,
      max: 0.45,
      step: 0.01,
      unit: 'mm',
      decimals: 2,
    },
    {
      key: 'a',
      type: 'range',
      label: 'Slit width a',
      min: 0.01,
      max: 0.10,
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
      label: 'Screen distance D',
      min: 0.5,
      max: 3.0,
      step: 0.05,
      unit: 'm',
      decimals: 2,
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
      hint: 'Move probe P across screen to see how N electric-field phasor arrows add head-to-tail!',
    },
    {
      key: 'showEnvelope',
      type: 'toggle',
      label: 'Show Diffraction Envelope',
      hint: 'Single-slit sinc²(α) modulating envelope',
    },
  ],

  async init(scene, ui) {
    uiRef = ui;
    lastLabelN = null;
    lastPatternKey = null;
    cachedPatternData = null;
    rootGroup = new THREE.Group();
    rootGroup.name = 'multipleSlitsExperiment';
    scene.add(rootGroup);

    const [laser, slitPlate, screen] = await Promise.all([
      loadAsset('laserSource', { color: 0x22c55e }),
      loadAsset('slitPlate'),
      loadAsset('viewingScreen', { width: SCREEN_WIDTH, height: SCREEN_HEIGHT }),
    ]);

    laserObj = laser;
    laserObj.position.set(LASER_X, 0, 0);
    rootGroup.add(laserObj);

    slitPlateObj = slitPlate;
    slitPlateObj.position.set(SLIT_X, 0, 0);
    rootGroup.add(slitPlateObj);

    screenObj = screen;
    screenObj.position.set(0, 0, 0);
    rootGroup.add(screenObj);

    // Dynamic slit aperture decal applied to both front (+X) and back (-X) of the slit plate
    slitCanvas = document.createElement('canvas');
    slitCanvas.width = SLIT_TEX_W;
    slitCanvas.height = SLIT_TEX_H;
    slitTex = new THREE.CanvasTexture(slitCanvas);
    slitTex.colorSpace = THREE.SRGBColorSpace;
    slitTex.anisotropy = 4;

    const plateW = slitPlateObj.userData.plateWidth ?? 3.2;
    const plateH = slitPlateObj.userData.plateHeight ?? 2.9;
    const decalGeom = new THREE.PlaneGeometry(plateW * 0.96, plateH * 0.94);
    const decalMat = new THREE.MeshBasicMaterial({
      map: slitTex,
      toneMapped: false,
    });

    const frontDecal = new THREE.Mesh(decalGeom, decalMat);
    frontDecal.rotation.y = Math.PI / 2;
    frontDecal.position.set(0.075, AXIS_Y, 0);
    slitPlateObj.add(frontDecal);

    const backDecal = new THREE.Mesh(decalGeom, decalMat);
    backDecal.rotation.y = -Math.PI / 2;
    backDecal.position.set(-0.075, AXIS_Y, 0);
    slitPlateObj.add(backDecal);

    // Dynamic CanvasTexture on the viewing screen face
    screenCanvas = document.createElement('canvas');
    screenCanvas.width = SCREEN_TEX_W;
    screenCanvas.height = SCREEN_TEX_H;
    screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = 8;

    const screenFace = screenObj.userData.screenFace;
    if (screenFace) {
      if (screenFace.material) screenFace.material.dispose();
      screenFace.material = new THREE.MeshBasicMaterial({
        map: screenTex,
        toneMapped: false,
      });
    }

    // Incoming collimated laser beam from aperture to slit plate
    incomingRay = createLaserRay(0x22c55e, 0.04, 0.11);
    rootGroup.add(incomingRay);

    // Subtle horizontal diverging fan cone from slit plate to viewing screen
    fanGeom = new THREE.BufferGeometry();
    const fanPositions = new Float32Array(4 * 3);
    fanGeom.setAttribute('position', new THREE.BufferAttribute(fanPositions, 3));
    fanGeom.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), 2)
    );
    fanGeom.setIndex([0, 2, 1, 1, 2, 3]);
    fanMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      map: createFanTexture(),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    fanMesh = new THREE.Mesh(fanGeom, fanMat);
    fanMesh.renderOrder = 3;
    rootGroup.add(fanMesh);

    // Pool of faint principal-maximum order rays and glowing peak markers on the graph
    orderRays = [];
    orderDots = [];
    orderDotGeom = new THREE.SphereGeometry(0.055, 12, 12);
    orderDotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });

    for (let i = 0; i < MAX_ORDER_RAYS; i += 1) {
      const ray = createLaserRay(0x22c55e, 0.016, 0.048);
      ray.visible = false;
      rootGroup.add(ray);
      orderRays.push(ray);

      const dot = new THREE.Mesh(orderDotGeom, orderDotMat);
      dot.visible = false;
      dot.renderOrder = 14;
      rootGroup.add(dot);
      orderDots.push(dot);
    }

    // ─── Synchronized Horizontal XZ Intensity Graph I(θ) ─────────────
    graphGroup = new THREE.Group();
    graphGroup.name = 'intensityGraphXZ';
    rootGroup.add(graphGroup);

    graphCanvas = document.createElement('canvas');
    graphCanvas.width = GRAPH_TEX_W;
    graphCanvas.height = GRAPH_TEX_H;
    drawGraphCardCanvas(graphCanvas);
    graphTex = new THREE.CanvasTexture(graphCanvas);
    graphTex.colorSpace = THREE.SRGBColorSpace;
    graphTex.anisotropy = 4;

    const cardGeom = new THREE.PlaneGeometry(GRAPH_DEPTH + 0.34, SCREEN_WIDTH + 0.34);
    cardGeom.rotateX(-Math.PI / 2);
    const cardMat = new THREE.MeshBasicMaterial({
      map: graphTex,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cardMesh = new THREE.Mesh(cardGeom, cardMat);
    cardMesh.position.set(GRAPH_DEPTH / 2, AXIS_Y - 0.02, 0);
    cardMesh.renderOrder = 5;
    graphGroup.add(cardMesh);

    // Pre-allocated translucent fill ribbon under I(θ) curve
    fillGeom = new THREE.BufferGeometry();
    const fillPos = new Float32Array(MAX_CURVE_PTS * 2 * 3);
    const fillColors = new Float32Array(MAX_CURVE_PTS * 2 * 3);
    const fillIndices = new Uint32Array((MAX_CURVE_PTS - 1) * 6);
    for (let i = 0; i < MAX_CURVE_PTS - 1; i += 1) {
      const a0 = i * 2;
      const b0 = a0 + 1;
      const a1 = a0 + 2;
      const b1 = a0 + 3;
      const base = i * 6;
      fillIndices[base] = a0;
      fillIndices[base + 1] = b0;
      fillIndices[base + 2] = a1;
      fillIndices[base + 3] = b0;
      fillIndices[base + 4] = b1;
      fillIndices[base + 5] = a1;
    }
    fillGeom.setAttribute('position', new THREE.BufferAttribute(fillPos, 3));
    fillGeom.setAttribute('color', new THREE.BufferAttribute(fillColors, 3));
    fillGeom.setIndex(new THREE.BufferAttribute(fillIndices, 1));
    fillGeom.setDrawRange(0, 0);

    fillMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.position.y = AXIS_Y + 0.01;
    fillMesh.renderOrder = 8;
    graphGroup.add(fillMesh);

    // Crisp intensity curve I(θ)
    curveGeom = new THREE.BufferGeometry();
    curveGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_CURVE_PTS * 3), 3));
    curveGeom.setDrawRange(0, 0);
    curveMat = new THREE.LineBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.98,
      toneMapped: false,
    });
    curveLine = new THREE.Line(curveGeom, curveMat);
    curveLine.position.y = AXIS_Y + 0.032;
    curveLine.renderOrder = 11;
    graphGroup.add(curveLine);

    // Optional dashed amber single-slit diffraction envelope sinc²(α)
    envelopeGeom = new THREE.BufferGeometry();
    envelopeGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_CURVE_PTS * 3), 3));
    envelopeGeom.setDrawRange(0, 0);
    envelopeMat = new THREE.LineDashedMaterial({
      color: 0xf59e0b,
      dashSize: 0.16,
      gapSize: 0.11,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    envelopeLine = new THREE.Line(envelopeGeom, envelopeMat);
    envelopeLine.position.y = AXIS_Y + 0.048;
    envelopeLine.renderOrder = 12;
    graphGroup.add(envelopeLine);

    // Floating crisp labels
    laserLabel = createTextSprite('Laser', {
      fontSize: 30,
      color: '#e2e8f0',
      borderColor: 'rgba(148, 163, 184, 0.42)',
      scale: 0.011,
    });
    laserLabel.position.set(LASER_X, AXIS_Y + 1.05, 0);
    rootGroup.add(laserLabel);

    screenLabel = createTextSprite('Screen (D)', {
      fontSize: 30,
      color: '#e2e8f0',
      borderColor: 'rgba(56, 189, 248, 0.45)',
      scale: 0.011,
    });
    rootGroup.add(screenLabel);

    graphLabel = createTextSprite('I(θ)', {
      fontSize: 32,
      color: '#7dd3fc',
      borderColor: 'rgba(56, 189, 248, 0.5)',
      scale: 0.0115,
    });
    rootGroup.add(graphLabel);

    // ─── Interactive Glowing Amber 3D Probe Pin P on Viewing Screen ──
    probePinGroup = new THREE.Group();
    probePinGroup.name = 'screenProbePinP';
    rootGroup.add(probePinGroup);

    // Subtle vertical hairline reticle across the fringe band at y_P
    const reticleMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, SCREEN_HEIGHT * 0.84, 8),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        toneMapped: false,
      })
    );
    reticleMesh.position.set(-0.012, 0.08, 0);
    reticleMesh.renderOrder = 13;
    probePinGroup.add(reticleMesh);

    // Contact point dot + subtle target ring flush on screen face
    const contactDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfde047, toneMapped: false })
    );
    contactDot.position.set(-0.014, 0, 0);
    contactDot.renderOrder = 15;
    probePinGroup.add(contactDot);

    const contactRing = new THREE.Mesh(
      new THREE.RingGeometry(0.085, 0.13, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    contactRing.rotation.y = -Math.PI / 2;
    contactRing.position.set(-0.012, 0, 0);
    contactRing.renderOrder = 14;
    probePinGroup.add(contactRing);

    // Sleek amber/gold pointer needle pointing +X onto the viewing screen face
    const pinNeedle = new THREE.Mesh(
      new THREE.ConeGeometry(0.07, 0.28, 16),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.65,
        roughness: 0.28,
        metalness: 0.72,
      })
    );
    pinNeedle.rotation.z = -Math.PI / 2;
    pinNeedle.position.set(-0.16, 0, 0);
    pinNeedle.renderOrder = 15;
    probePinGroup.add(pinNeedle);

    // Glowing amber spherical pinhead handle + soft additive halo
    const pinHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false })
    );
    pinHead.position.set(-0.31, 0, 0);
    pinHead.renderOrder = 16;
    probePinGroup.add(pinHead);

    probeHaloMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 16, 16),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    probeHaloMesh.position.set(-0.31, 0, 0);
    probeHaloMesh.renderOrder = 14;
    probePinGroup.add(probeHaloMesh);

    // Crisp compact floating amber 'P' sprite badge
    probeLabel = createTextSprite('P', {
      fontSize: 32,
      color: '#fde68a',
      bg: 'rgba(42, 24, 6, 0.88)',
      borderColor: 'rgba(251, 191, 36, 0.82)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0095,
    });
    probeLabel.position.set(-0.42, 0.38, 0);
    probeLabel.renderOrder = 18;
    probePinGroup.add(probeLabel);

    // Generous invisible raycast collider for direct 3D & 2D screen-plane dragging
    probeDragMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, SCREEN_HEIGHT * 0.92, 0.95),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    probeDragMesh.position.set(-0.22, 0, 0);
    probeDragMesh.name = 'dragHandle_probeP';
    probeDragMesh.userData.dragId = 'probeP';
    probeDragMesh.renderOrder = -1;
    probePinGroup.add(probeDragMesh);

    // ─── Tiny Glowing Amber Indicator Dot & Guide on XZ Intensity Curve
    probeGraphLineGeom = new THREE.BufferGeometry();
    probeGraphLineGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(6), 3)
    );
    probeGraphLine = new THREE.Line(
      probeGraphLineGeom,
      new THREE.LineBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        toneMapped: false,
      })
    );
    probeGraphLine.position.y = AXIS_Y + 0.056;
    probeGraphLine.renderOrder = 14;
    graphGroup.add(probeGraphLine);

    probeGraphDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, toneMapped: false })
    );
    probeGraphDot.renderOrder = 16;
    graphGroup.add(probeGraphDot);

    probeGraphHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 14, 14),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    probeGraphHalo.renderOrder = 15;
    graphGroup.add(probeGraphHalo);
  },

  update(params) {
    if (!rootGroup || !screenObj || !laserObj || !slitPlateObj) return;

    const sourceMode = params.sourceMode === 'white' ? 'white' : 'mono';
    const isWhite = sourceMode === 'white';
    const N = Math.max(2, Math.min(20, Math.round(params.N ?? 5)));
    const d = Math.max(0.05, Number(params.d ?? 0.16));
    const a = Math.max(0.01, Number(params.a ?? 0.03));
    const wavelength = Math.max(380, Math.min(700, Number(params.wavelength ?? 520)));
    const D = Math.max(0.5, Math.min(3.0, Number(params.D ?? 1.4)));
    const probeY = Math.max(
      -PROBE_Y_MAX_MM,
      Math.min(PROBE_Y_MAX_MM, Number(params.probeY ?? 0.0))
    );
    const showEnvelope = Boolean(params.showEnvelope);

    const safeParams = { sourceMode, N, d, a, wavelength, D, probeY, showEnvelope };
    const rgb = isWhite ? WHITE_RGB : wavelengthToRGB(wavelength);
    const beamHex = isWhite ? WHITE_HEX : rgb.hex;

    const screenOffset = screenOffsetFromD(D);
    const screenX = SLIT_X + screenOffset;
    const screenFaceX = screenX - 0.018;
    const dMeters = d * 1e-3;
    const aMeters = a * 1e-3;

    const patternKey = `${sourceMode}|${N}|${d.toFixed(4)}|${a.toFixed(4)}|${wavelength.toFixed(2)}|${D.toFixed(4)}|${showEnvelope ? 1 : 0}`;
    if (patternKey !== lastPatternKey || !cachedPatternData) {
      // Move screen and graph synchronously along X according to D
      screenObj.position.x = screenX;
      graphGroup.position.x = screenX + GRAPH_OFFSET_X;

      // Update floating labels
      updateSlitLabel(N);
      screenLabel.position.set(screenX, AXIS_Y + 2.42, 0);
      graphLabel.position.set(screenX + GRAPH_OFFSET_X + GRAPH_DEPTH * 0.5, AXIS_Y + 0.35, -SCREEN_WIDTH / 2 - 0.58);

      // Update laser emitter color & incoming collimated beam
      if (typeof laserObj.userData.setColor === 'function') {
        laserObj.userData.setColor(beamHex);
      }
      const apertureOffset = laserObj.userData.apertureOffset ?? new THREE.Vector3(1.27, AXIS_Y, 0);
      const beamStart = new THREE.Vector3(LASER_X + apertureOffset.x, AXIS_Y, 0);
      const beamEnd = new THREE.Vector3(SLIT_X - 0.06, AXIS_Y, 0);
      incomingRay.setEndpoints(beamStart, beamEnd, 1.0, beamHex);

      // Update diverging fan cone geometry from slit array to screen face
      const fanAttr = fanGeom.attributes.position;
      const slitSpanHalf = Math.min(0.95, 0.25 + N * 0.035);
      const screenHalf = SCREEN_WIDTH / 2;
      fanAttr.setXYZ(0, SLIT_X + 0.078, AXIS_Y, -slitSpanHalf);
      fanAttr.setXYZ(1, SLIT_X + 0.078, AXIS_Y, slitSpanHalf);
      fanAttr.setXYZ(2, screenFaceX, AXIS_Y, -screenHalf);
      fanAttr.setXYZ(3, screenFaceX, AXIS_Y, screenHalf);
      fanAttr.needsUpdate = true;
      fanGeom.computeBoundingSphere();
      fanMat.color.setHex(beamHex);
      fanMat.opacity = isWhite ? 0.26 : 0.42;

      // Compute exact high-resolution interference samples & principal maxima
      const { samples, principalOrders } = buildSampleData(safeParams);

      // Update slit plate decal & viewing screen pattern
      drawSlitPlateCanvas(slitCanvas, N, d, a, rgb);
      slitTex.needsUpdate = true;

      drawViewingScreenCanvas(screenCanvas, safeParams, rgb, principalOrders);
      screenTex.needsUpdate = true;

      // Update synchronized horizontal XZ intensity graph
      const count = samples.length;
      const fillPosAttr = fillGeom.attributes.position;
      const fillColAttr = fillGeom.attributes.color;
      const curvePosAttr = curveGeom.attributes.position;
      const envPosAttr = envelopeGeom.attributes.position;

      // Brightened color for crisp intensity curve line (luminous white in white mode)
      if (isWhite) {
        curveMat.color.setHex(WHITE_HEX);
        fillMat.opacity = 0.48;
      } else {
        const brightR = Math.min(1, rgb.r * 0.72 + 0.28);
        const brightG = Math.min(1, rgb.g * 0.72 + 0.28);
        const brightB = Math.min(1, rgb.b * 0.72 + 0.28);
        curveMat.color.setRGB(brightR, brightG, brightB);
        fillMat.opacity = 0.44;
      }

      for (let i = 0; i < count; i += 1) {
        const s = samples[i];
        const z = yMetersToZ(s.y);
        const xVal = s.I * GRAPH_DEPTH;
        const envVal = s.env * GRAPH_DEPTH;

        curvePosAttr.setXYZ(i, xVal, 0, z);
        envPosAttr.setXYZ(i, envVal, 0, z);

        const baseIdx = i * 2;
        fillPosAttr.setXYZ(baseIdx, 0, 0, z);
        fillPosAttr.setXYZ(baseIdx + 1, xVal, 0, z);

        const sr = isWhite ? s.r : rgb.r;
        const sg = isWhite ? s.g : rgb.g;
        const sb = isWhite ? s.b : rgb.b;
        const intensityLift = 0.2 + 0.8 * Math.pow(s.I, 0.55);
        fillColAttr.setXYZ(baseIdx, sr * 0.12, sg * 0.12, sb * 0.12);
        fillColAttr.setXYZ(baseIdx + 1, sr * intensityLift, sg * intensityLift, sb * intensityLift);
      }

      curvePosAttr.needsUpdate = true;
      curveGeom.setDrawRange(0, count);
      curveGeom.computeBoundingSphere();

      fillPosAttr.needsUpdate = true;
      fillColAttr.needsUpdate = true;
      fillGeom.setDrawRange(0, Math.max(0, (count - 1) * 6));
      fillGeom.computeBoundingSphere();

      envPosAttr.needsUpdate = true;
      envelopeGeom.setDrawRange(0, count);
      envelopeLine.visible = showEnvelope;
      if (showEnvelope) {
        envelopeLine.computeLineDistances();
      }
      envelopeGeom.computeBoundingSphere();

      // Update principal maximum order rays & graph peak highlight dots
      const rayStart = new THREE.Vector3(SLIT_X + 0.08, AXIS_Y, 0);
      const rayEnd = new THREE.Vector3();
      let poolIdx = 0;

      if (!isWhite) {
        // Sort by |m| so central and low orders always get priority if MAX_ORDER_RAYS is reached
        const sortedOrders = [...principalOrders].sort((p, q) => Math.abs(p.m) - Math.abs(q.m));
        for (const ord of sortedOrders) {
          if (poolIdx >= MAX_ORDER_RAYS) break;
          const peakI = showEnvelope ? ord.env : 1.0;
          if (peakI < 0.02) continue;

          const zPos = yMetersToZ(ord.yM);
          rayEnd.set(screenFaceX, AXIS_Y, zPos);

          const ray = orderRays[poolIdx];
          const rayOpacity = ord.m === 0 ? 0.58 : Math.min(0.45, 0.12 + 0.36 * peakI);
          ray.setEndpoints(rayStart, rayEnd, rayOpacity, rgb.hex);

          const dot = orderDots[poolIdx];
          dot.visible = true;
          dot.position.set(screenX + GRAPH_OFFSET_X + peakI * GRAPH_DEPTH, AXIS_Y + 0.055, zPos);
          const dotScale = ord.m === 0 ? 1.15 : 0.72 + 0.35 * peakI;
          dot.scale.setScalar(dotScale);

          poolIdx += 1;
        }
      } else {
        // White central ray (m = 0) + white peak dot on XZ graph
        const centralRay = orderRays[poolIdx];
        rayEnd.set(screenFaceX, AXIS_Y, 0);
        centralRay.setEndpoints(rayStart, rayEnd, 0.72, WHITE_HEX);

        const centralDot = orderDots[poolIdx];
        centralDot.visible = true;
        centralDot.position.set(screenX + GRAPH_OFFSET_X + GRAPH_DEPTH, AXIS_Y + 0.055, 0);
        centralDot.scale.setScalar(1.18);
        poolIdx += 1;

        // Representative rainbow-dispersed rays for m = ±1, ±2, ...
        for (let absM = 1; absM <= 4 && poolIdx < MAX_ORDER_RAYS; absM += 1) {
          for (const sign of [-1, 1]) {
            const m = sign * absM;
            for (const lamNm of WHITE_RAY_WAVELENGTHS) {
              if (poolIdx >= MAX_ORDER_RAYS) break;
              const lamM = lamNm * 1e-9;
              const sinTM = (m * lamM) / dMeters;
              if (Math.abs(sinTM) >= 0.999) continue;
              const yM = D * (sinTM / Math.sqrt(1 - sinTM * sinTM));
              if (Math.abs(yM) > Y_MAX_METERS) continue;
              const env = showEnvelope ? singleSlitEnvelope(sinTM, aMeters, lamM) : 1.0;
              if (env < 0.05) continue;

              const lamRgb = wavelengthToRGB(lamNm);
              rayEnd.set(screenFaceX, AXIS_Y, yMetersToZ(yM));
              const ray = orderRays[poolIdx];
              ray.setEndpoints(rayStart, rayEnd, Math.min(0.42, 0.14 + 0.24 * env), lamRgb.hex);
              orderDots[poolIdx].visible = false;
              poolIdx += 1;
            }
          }
        }
      }

      for (let i = poolIdx; i < MAX_ORDER_RAYS; i += 1) {
        orderRays[i].visible = false;
        orderDots[i].visible = false;
      }

      // Precompute Lab Graph curve series once per optical configuration
      const refLambdaM = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;
      const graphSeries = [
        {
          points: samples.map((s) => ({ x: s.y * 1000, y: s.I })),
          color: isWhite ? '#f8fafc' : rgb.hexString,
          width: 1.6,
          fill: isWhite
            ? 'rgba(248, 250, 252, 0.14)'
            : `rgba(${rgb.r255}, ${rgb.g255}, ${rgb.b255}, 0.16)`,
        },
      ];

      if (showEnvelope) {
        const envPoints = [];
        const envSteps = 240;
        for (let i = 0; i <= envSteps; i += 1) {
          const yMm = -25 + (i / envSteps) * 50;
          const yM = yMm * 1e-3;
          const sinT = yM / Math.hypot(yM, D);
          envPoints.push({
            x: yMm,
            y: singleSlitEnvelope(sinT, aMeters, refLambdaM),
          });
        }
        graphSeries.push({
          points: envPoints,
          color: '#f59e0b',
          dash: [5, 4],
          width: 1.3,
        });
      }

      cachedPatternData = { samples, principalOrders, graphSeries };
      lastPatternKey = patternKey;

      // Update HUD readouts
      if (uiRef && typeof uiRef.setHUD === 'function') {
        const refLambdaMeters = (isWhite ? WHITE_REF_NM : wavelength) * 1e-9;
        const principalSpacingMm = ((refLambdaMeters * D) / dMeters) * 1000;
        const halfWidthMm = ((refLambdaMeters * D) / (N * dMeters)) * 1000;
        const subsidiary = Math.max(0, N - 2);

        uiRef.setHUD({
          formulaLatex:
            'I(\\theta) = I_0 \\left(\\frac{\\sin(N\\beta)}{N\\sin\\beta}\\right)^2\\left(\\frac{\\sin\\alpha}{\\alpha}\\right)^2',
          formulaText: isWhite
            ? 'I(θ) = ⟨[sin(Nβ)/(N sin β)]² [sin(α)/α]²⟩_λ'
            : 'I(θ) = I₀ [sin(Nβ)/(N sin β)]² [sin(α)/α]²',
          metrics: isWhite
            ? [
                { label: 'Slits N', value: `${N}` },
                { label: 'Subsidiary (N-2)', value: `${subsidiary}` },
                { label: 'Δy (550nm)', value: `${principalSpacingMm.toFixed(2)} mm` },
                { label: 'Half-W (550nm)', value: `${halfWidthMm.toFixed(3)} mm` },
                { label: 'Source', value: '390–690 nm' },
                { label: 'D', value: `${D.toFixed(2)} m` },
              ]
            : [
                { label: 'Slits N', value: `${N}` },
                { label: 'Subsidiary (N-2)', value: `${subsidiary}` },
                { label: 'Principal Δy', value: `${principalSpacingMm.toFixed(2)} mm` },
                { label: 'Half-Width', value: `${halfWidthMm.toFixed(3)} mm` },
                { label: 'λ', value: `${Math.round(wavelength)} nm` },
                { label: 'D', value: `${D.toFixed(2)} m` },
              ],
          badge: isWhite
            ? { text: N >= 10 ? 'Sharp Spectra' : 'White Light', tone: N >= 10 ? 'good' : 'info' }
            : N >= 10
              ? { text: 'Sharp Maxima', tone: 'good' }
              : { text: `N = ${N} Slits`, tone: 'info' },
          note: isWhite
            ? `White central maximum (m = 0) flanked by rainbow-dispersed principal maxima (m = ±1, ±2…) across 23 spectral samples${showEnvelope ? ' · amber envelope at 550 nm.' : '.'}`
            : `Principal maxima sharpen as 1/N while ${subsidiary} weak subsidiary maxima lie between consecutive orders.`,
        });
      }
    }

    // ─── Fast Probe Pin P, XZ Curve Indicator & Phasor Polygon Inset ─
    const probeData = computeProbePhasor(safeParams);
    const probeZ = yMetersToZ(probeData.yPMeters);

    if (probePinGroup) {
      probePinGroup.position.set(screenFaceX, AXIS_Y, probeZ);
    }

    if (probeGraphDot && probeGraphHalo && probeGraphLineGeom) {
      const probeGraphX = probeData.curveI * GRAPH_DEPTH;
      probeGraphDot.position.set(probeGraphX, AXIS_Y + 0.068, probeZ);
      probeGraphHalo.position.set(probeGraphX, AXIS_Y + 0.068, probeZ);

      const linePos = probeGraphLineGeom.attributes.position;
      linePos.setXYZ(0, 0, 0, probeZ);
      linePos.setXYZ(1, probeGraphX, 0, probeZ);
      linePos.needsUpdate = true;
      probeGraphLineGeom.computeBoundingSphere();
    }

    // Update Live Phasor Vector Addition Polygon Inset (ui.setImagePreview)
    if (uiRef && typeof uiRef.setImagePreview === 'function') {
      const phiSign = probeData.deltaPhiPi < -0.004 ? '−' : '';
      const degSign = probeData.deltaPhiDeg < -0.4 ? '−' : '';
      uiRef.setImagePreview({
        title: isWhite ? 'Phasor Sum (550nm)' : 'Phasor Polygon',
        badge: `Δφ = ${phiSign}${Math.abs(probeData.deltaPhiPi).toFixed(2)}π`,
        badgeTone: probeData.badgeTone,
        caption: `Δφ = ${degSign}${Math.abs(probeData.deltaPhiDeg).toFixed(0)}° · |E_res|/(NE₀) = ${probeData.ampRatio.toFixed(2)} · I/I₀ = ${probeData.phasorI.toFixed(3)}`,
        draw: (ctx, w, h) => drawPhasorPolygonCanvas(ctx, w, h, probeData, safeParams, rgb),
      });
    }

    // Update High School Lab Graph (ui.setGraph) with live amber Probe P marker
    if (uiRef && typeof uiRef.setGraph === 'function' && cachedPatternData) {
      const subsidiary = Math.max(0, N - 2);
      uiRef.setGraph({
        title: 'Intensity I / I₀ vs Position y',
        subtitle: isWhite
          ? `N = ${N} · d = ${d.toFixed(2)} mm · White (390–690 nm) · D = ${D.toFixed(2)} m`
          : `N = ${N} · d = ${d.toFixed(2)} mm · λ = ${Math.round(wavelength)} nm · D = ${D.toFixed(2)} m`,
        xMin: -25,
        xMax: 25,
        xTicks: 10,
        yMin: 0,
        yMax: 1.05,
        yTicks: 5,
        xLabel: 'Screen Position y (mm)',
        yLabel: 'Normalized Intensity I / I₀',
        formatX: (v) => {
          const r = Math.round(v);
          return r === 0 ? '0' : `${r > 0 ? '+' : ''}${r}`;
        },
        formatY: (v) => v.toFixed(2),
        guides: [
          { y: 1.0, color: 'rgba(148, 163, 184, 0.35)', dash: [3, 3], width: 1, label: 'I₀' },
          { x: probeY, color: 'rgba(251, 191, 36, 0.55)', dash: [3, 3], width: 1.1, label: 'P' },
        ],
        series: cachedPatternData.graphSeries,
        currentPoint: {
          x: probeY,
          y: probeData.curveI,
          color: '#fbbf24',
        },
        badgeText: isWhite
          ? `White · N=${N}${showEnvelope ? ' · env 550nm' : ''}`
          : `N=${N} · ${subsidiary} sub. peak${subsidiary === 1 ? '' : 's'}`,
      });
    }
  },

  tick(elapsed) {
    const pulse = 1 + 0.14 * Math.sin(elapsed * 4.5);
    if (probeHaloMesh) probeHaloMesh.scale.setScalar(pulse);
    if (probeGraphHalo) probeGraphHalo.scale.setScalar(pulse);
  },

  getDragHandles() {
    if (!rootGroup || !probeDragMesh) return [];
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
    if (!rootGroup || id !== 'probeP' || worldPos == null) return null;
    const zVal = typeof worldPos === 'number' ? worldPos : worldPos.z;
    if (!Number.isFinite(zVal)) return null;
    const rawMm = zToYMeters(zVal) * 1000;
    const nextProbeY = Math.max(
      -PROBE_Y_MAX_MM,
      Math.min(PROBE_Y_MAX_MM, Math.round(rawMm * 10) / 10)
    );
    if (uiRef && typeof uiRef.setParams === 'function') {
      uiRef.setParams({ probeY: nextProbeY });
    }
    return { probeY: nextProbeY };
  },

  dispose(scene) {
    if (rootGroup) {
      scene.remove(rootGroup);
      disposeObject3D(rootGroup);
    }

    rootGroup = null;
    uiRef = null;
    laserObj = null;
    slitPlateObj = null;
    screenObj = null;
    incomingRay = null;
    fanMesh = null;
    fanGeom = null;
    fanMat = null;

    slitCanvas = null;
    slitTex = null;
    screenCanvas = null;
    screenTex = null;
    graphCanvas = null;
    graphTex = null;

    graphGroup = null;
    fillGeom = null;
    fillMat = null;
    curveGeom = null;
    curveMat = null;
    curveLine = null;
    envelopeGeom = null;
    envelopeMat = null;
    envelopeLine = null;

    orderRays = [];
    orderDots = [];
    orderDotGeom = null;
    orderDotMat = null;

    laserLabel = null;
    slitLabel = null;
    screenLabel = null;
    graphLabel = null;
    lastLabelN = null;

    probePinGroup = null;
    probeDragMesh = null;
    probeHaloMesh = null;
    probeLabel = null;
    probeGraphDot = null;
    probeGraphHalo = null;
    probeGraphLineGeom = null;
    probeGraphLine = null;
    lastPatternKey = null;
    cachedPatternData = null;
  },
};

export default experiment;
