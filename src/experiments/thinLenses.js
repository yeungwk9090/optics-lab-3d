import * as THREE from 'three';
import { BENCH_CONSTANTS, loadAsset } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  thinLensEquation,
} from '../utils/opticsMath.js';

// ─── Coordinate Scaling ──────────────────────────────────────────────
// Physical optical bench spans x = -10..+10 world units while u spans 1..25 cm.
// Separate uniform X_SCALE and Y_SCALE preserve exact mathematical ray-tip
// convergence (hi/v = -ho/u scaled consistently by Y_SCALE / X_SCALE) while
// fitting the full 25 cm object range and filling the 1.48-radius lens.
const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
const X_SCALE = 0.38; // world units per cm horizontally (25 cm -> 9.5 u)
const Y_SCALE = 0.62; // world units per cm vertically (1.9 cm -> 1.18 u)

const X_MIN_CM = -27.2; // world x ≈ -10.34
const X_MAX_CM = 27.2;  // world x ≈ +10.34
const Y_MIN_CM = -4.15; // world y ≈ +0.03 (just above bench rail top)
const Y_MAX_CM = 6.2;   // world y ≈ +6.44
const BENCH_EDGE_CM = 25.0;
const IMAGE_CLIP_Y_CM = 5.4;
const DEFAULT_LENS_RADIUS = 1.48;
const SCREEN_MIN_CM = 2.0;
const SCREEN_MAX_CM = 24.0;
const SCREEN_W = 2.8;
const SCREEN_H = 3.5;
const SCREEN_CANVAS_W = 320;
const SCREEN_CANVAS_H = 400;
const SHARP_FOCUS_TOL_CM = 0.25;

const COLORS = Object.freeze({
  axis: 0x38bdf8,
  plane: 0x94a3b8,
  object: 0xfb7185,
  objectTop: 0xfde047,
  realImage: 0xfb923c,
  virtualImage: 0xa78bfa,
  ray1: 0x38bdf8, // Parallel -> Focus (cyan)
  ray2: 0xfbbf24, // Optical Center (amber)
  ray3: 0x34d399, // Focus -> Parallel (emerald)
  bundleRay: 0xfef3c7, // Subtle aperture-edge cone rays
  blocked: 0xef4444, // Stop dot where rays hit opaque mount/iris
  irisRim: 0x38bdf8,
  convexFocus: 0x7dd3fc,
  concaveFocus: 0xc4b5fd,
  sharpFocus: 0x34d399,
  screenFrame: 0x38bdf8,
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M9 2.2C11.2 4.8 11.2 13.2 9 15.8C6.8 13.2 6.8 4.8 9 2.2Z" />
  <line x1="1.8" y1="6.2" x2="9" y2="6.2" stroke-opacity="0.9" />
  <line x1="9" y1="6.2" x2="16.2" y2="11.4" stroke-opacity="0.9" />
  <line x1="1.8" y1="9" x2="16.2" y2="9" stroke-opacity="0.45" stroke-dasharray="1.6 1.6" />
</svg>`;

// ─── Geometry & Math Helpers ─────────────────────────────────────────
const _up = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();
const _tmpC = new THREE.Vector3();
const _tmpD = new THREE.Vector3();

function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

function toWorld(xCm, yCm, target = new THREE.Vector3()) {
  return target.set(xCm * X_SCALE, AXIS_Y + yCm * Y_SCALE, 0);
}

/**
 * Positive distance t >= 0 from (x0, y0) along direction (dx, dy) to exit box.
 */
function clipRayToBox(x0, y0, dx, dy, minX, maxX, minY, maxY) {
  let tMax = Infinity;
  if (dx > 1e-8) tMax = Math.min(tMax, (maxX - x0) / dx);
  else if (dx < -1e-8) tMax = Math.min(tMax, (minX - x0) / dx);
  if (dy > 1e-8) tMax = Math.min(tMax, (maxY - y0) / dy);
  else if (dy < -1e-8) tMax = Math.min(tMax, (minY - y0) / dy);
  if (!Number.isFinite(tMax) || tMax < 0) return null;
  return { x: x0 + dx * tMax, y: y0 + dy * tMax, t: tMax };
}

/**
 * Walk from (x0, y0) toward (tx, ty), stopping at box boundary if target is outside.
 */
function clampTargetToBox(x0, y0, tx, ty, minX, maxX, minY, maxY) {
  const dx = tx - x0;
  const dy = ty - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: x0, y: y0, clamped: false };
  const hit = clipRayToBox(x0, y0, dx / dist, dy / dist, minX, maxX, minY, maxY);
  if (!hit) return { x: x0, y: y0, clamped: true };
  if (hit.t < dist) return { x: hit.x, y: hit.y, clamped: true };
  return { x: tx, y: ty, clamped: false };
}

function createDirCone(color) {
  const geom = new THREE.ConeGeometry(0.085, 0.22, 12);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const cone = new THREE.Mesh(geom, mat);
  cone.renderOrder = 14;
  return cone;
}

function placeDirCone(cone, p1, p2, frac = 0.52, minLen = 0.72) {
  _tmpDir.subVectors(p2, p1);
  const len = _tmpDir.length();
  if (len < minLen) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.position.copy(p1).addScaledVector(_tmpDir, frac);
  _tmpDir.normalize();
  cone.quaternion.setFromUnitVectors(_up, _tmpDir);
}

/**
 * Small red/rose stop indicator placed at x = 0 where a ray is blocked by the lens iris/mount.
 */
function createBlockedMarker() {
  const group = new THREE.Group();
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.072, 14, 14),
    new THREE.MeshBasicMaterial({
      color: COLORS.blocked,
      transparent: true,
      opacity: 0.96,
      toneMapped: false,
    })
  );
  dot.renderOrder = 16;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.145, 20),
    new THREE.MeshBasicMaterial({
      color: 0xfca5a5,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    })
  );
  ring.renderOrder = 16;

  const slashGeom = new THREE.BoxGeometry(0.24, 0.028, 0.02);
  const slashMat = new THREE.MeshBasicMaterial({
    color: 0xfee2e2,
    toneMapped: false,
  });
  const s1 = new THREE.Mesh(slashGeom, slashMat);
  s1.rotation.z = Math.PI / 4;
  s1.position.z = 0.02;
  s1.renderOrder = 17;
  const s2 = new THREE.Mesh(slashGeom, slashMat);
  s2.rotation.z = -Math.PI / 4;
  s2.position.z = 0.02;
  s2.renderOrder = 17;

  group.add(dot, ring, s1, s2);
  group.visible = false;
  return group;
}

/**
 * Dynamic translucent light-cone quad/triangle ribbon in the XY plane.
 */
function createLightConeMesh(color, opacity = 0.09) {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(6 * 3); // 2 triangles = 6 vertices
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;

  mesh.setQuad = (p0, p1, p2, p3, z = -0.02) => {
    const pos = geom.attributes.position.array;
    // Tri 1: p0 -> p1 -> p2
    pos[0] = p0.x; pos[1] = p0.y; pos[2] = z;
    pos[3] = p1.x; pos[4] = p1.y; pos[5] = z;
    pos[6] = p2.x; pos[7] = p2.y; pos[8] = z;
    // Tri 2: p1 -> p3 -> p2
    pos[9] = p1.x; pos[10] = p1.y; pos[11] = z;
    pos[12] = p3.x; pos[13] = p3.y; pos[14] = z;
    pos[15] = p2.x; pos[16] = p2.y; pos[17] = z;
    geom.attributes.position.needsUpdate = true;
    mesh.visible = true;
  };

  mesh.setTriangle = (p0, p1, p2, z = -0.02) => {
    mesh.setQuad(p0, p1, p2, p2, z);
  };

  mesh.setOpacity = (val) => {
    mat.opacity = val;
  };

  return mesh;
}

/**
 * Reusable adjustable dark anodized iris/diaphragm mount seated at x = 0, y = AXIS_Y.
 * Visible in BOTH 3D perspective (circular iris disc + inner ring) and pure 2D side
 * schematic (upper/lower anodized shutter jaws closing from top & bottom edges).
 */
function createIrisMount(lensRadius) {
  const group = new THREE.Group();
  group.position.set(0, AXIS_Y, 0);

  const irisMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.48,
    metalness: 0.72,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });

  const rimMat = new THREE.MeshBasicMaterial({
    color: COLORS.irisRim,
    transparent: true,
    opacity: 0.88,
    toneMapped: false,
  });

  // Circular diaphragm annulus lying in the YZ plane (rebuilt smoothly on aperture change)
  let ringGeom = new THREE.RingGeometry(lensRadius * 0.99, lensRadius + 0.05, 56);
  const irisDisc = new THREE.Mesh(ringGeom, irisMat);
  irisDisc.rotation.y = Math.PI / 2;
  irisDisc.renderOrder = 9;
  group.add(irisDisc);

  // Thin crisp inner aperture rim torus in YZ plane
  let innerRimGeom = new THREE.TorusGeometry(lensRadius, 0.028, 10, 56);
  const innerRim = new THREE.Mesh(innerRimGeom, rimMat);
  innerRim.rotation.y = Math.PI / 2;
  innerRim.renderOrder = 10;
  group.add(innerRim);

  // Side-profile opaque shutter jaws so the narrowed aperture is unmistakably visible
  // in 2D orthographic side view (+Z camera)
  const jawMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.44,
    metalness: 0.75,
    transparent: true,
    opacity: 0.95,
  });
  const topJaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1, 0.34), jawMat);
  const botJaw = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1, 0.34), jawMat);
  topJaw.renderOrder = 10;
  botJaw.renderOrder = 10;
  group.add(topJaw, botJaw);

  // Glowing XY edge ticks marking the exact open aperture boundary (±apRadius)
  const tickGeom = new THREE.BoxGeometry(0.28, 0.036, 0.06);
  const topTick = new THREE.Mesh(tickGeom, rimMat);
  const botTick = new THREE.Mesh(tickGeom, rimMat);
  topTick.renderOrder = 13;
  botTick.renderOrder = 13;
  group.add(topTick, botTick);

  let lastApPct = -1;
  group.setAperture = (aperturePct) => {
    const clampedPct = clamp(aperturePct, 25, 100);
    if (Math.abs(clampedPct - lastApPct) < 0.01) return;
    lastApPct = clampedPct;

    const closed = clampedPct < 99.5;
    const apR = lensRadius * (clampedPct / 100);
    const shutterH = Math.max(0.01, lensRadius + 0.04 - apR);

    irisDisc.visible = closed;
    innerRim.visible = closed;
    topJaw.visible = closed;
    botJaw.visible = closed;
    topTick.visible = closed;
    botTick.visible = closed;

    if (closed) {
      const nextRing = new THREE.RingGeometry(apR, lensRadius + 0.06, 56);
      irisDisc.geometry.dispose();
      irisDisc.geometry = nextRing;
      ringGeom = nextRing;

      const nextRim = new THREE.TorusGeometry(apR, 0.026, 10, 56);
      innerRim.geometry.dispose();
      innerRim.geometry = nextRim;
      innerRimGeom = nextRim;

      topJaw.scale.set(1, shutterH, 1);
      topJaw.position.set(0, apR + shutterH * 0.5, 0);
      botJaw.scale.set(1, shutterH, 1);
      botJaw.position.set(0, -(apR + shutterH * 0.5), 0);

      topTick.position.set(0, apR, 0.16);
      botTick.position.set(0, -apR, 0.16);
    }
  };

  return group;
}

/**
 * Matte dark opaque blocker card clipped over the upper half (y > 0) of the lens aperture.
 * Demonstrates the classic physics exam principle: blocking half a lens dims the entire
 * image to 50% brightness rather than cutting off half of the 'F'.
 */
function createHalfLensBlocker(lensRadius) {
  const group = new THREE.Group();
  group.name = 'halfLensOpaqueCard';
  group.position.set(0, AXIS_Y, 0);

  const cardW = lensRadius * 2 + 0.34;
  const cardH = lensRadius + 0.22;
  const cardT = 0.12;

  // Matte dark charcoal cardboard texture for the -X and +X faces
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#141821';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle matte paper fiber / diagonal hatching
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 2;
  for (let i = -160; i < 420; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - 160, 160);
    ctx.stroke();
  }

  // Subtle inset cardstock border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 18);

  // Crimson cutoff stripe along bottom edge (y = 0 optical axis)
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, c.height - 7, c.width, 7);

  // Clean subtle lab card label
  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.font = "700 18px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OPAQUE CARD', c.width / 2, c.height * 0.42);

  ctx.fillStyle = 'rgba(248, 113, 113, 0.9)';
  ctx.font = "600 13px 'JetBrains Mono', monospace";
  ctx.fillText('TOP HALF BLOCKED (y > 0)', c.width / 2, c.height * 0.66);

  const cardTex = new THREE.CanvasTexture(c);
  cardTex.colorSpace = THREE.SRGBColorSpace;
  cardTex.minFilter = THREE.LinearFilter;

  const faceMat = new THREE.MeshStandardMaterial({
    map: cardTex,
    roughness: 0.92,
    metalness: 0.04,
    transparent: true,
    opacity: 0.97,
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x0d1017,
    roughness: 0.9,
    metalness: 0.08,
    transparent: true,
    opacity: 0.97,
  });

  // Render above lens glass (renderOrder 5) and iris (9-10) while sitting squarely at x = 0
  const cardMesh = new THREE.Mesh(
    new THREE.BoxGeometry(cardT, cardH, cardW),
    [faceMat, faceMat, edgeMat, edgeMat, edgeMat, edgeMat]
  );
  cardMesh.position.set(0, cardH * 0.5, 0);
  cardMesh.renderOrder = 11;
  group.add(cardMesh);

  // Crisp glowing crimson cutoff line along y = 0 (unmistakable in both 3D & 2D side views)
  const cutEdge = new THREE.Mesh(
    new THREE.BoxGeometry(cardT + 0.06, 0.036, cardW + 0.04),
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.92,
      toneMapped: false,
    })
  );
  cutEdge.position.set(0, 0.018, 0);
  cutEdge.renderOrder = 12;
  group.add(cutEdge);

  // Small spring binder clip at top of card gripping the lens rim
  const clipMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.85,
  });
  const clipBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.42), clipMat);
  clipBody.position.set(0, cardH + 0.04, 0);
  clipBody.renderOrder = 12;
  group.add(clipBody);

  const wireMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.25,
    metalness: 0.92,
  });
  for (const sx of [-0.08, 0.08]) {
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.014, 8, 18, Math.PI), wireMat);
    wire.rotation.y = Math.PI / 2;
    wire.position.set(sx, cardH + 0.12, 0);
    wire.renderOrder = 12;
    group.add(wire);
  }

  group.visible = false;
  return group;
}

/**
 * Draw an inverted or upright 'F' onto the 3D frosted viewing screen canvas,
 * anchored accurately to the optical axis and applying exact geometric
 * circle-of-confusion defocus blur.
 */
function drawViewingScreenCanvas(ctx, w, h, info) {
  const {
    isAtInfinity,
    isReal,
    ho,
    u,
    v,
    screenX,
    aperture,
    visualGain,
    brightnessPct,
    coverHalfLens,
    blurPxScreen,
    isSharpOnScreen,
  } = info;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;

  // Frosted translucent ground-glass acrylic base
  const bg = ctx.createRadialGradient(cx, cy, 14, cx, cy, Math.max(w, h) * 0.62);
  bg.addColorStop(0, 'rgba(28, 39, 58, 0.74)');
  bg.addColorStop(0.68, 'rgba(15, 23, 38, 0.80)');
  bg.addColorStop(1, 'rgba(8, 13, 24, 0.88)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle frosted calibration grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  const step = 32;
  for (let gx = cx % step; gx < w; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = cy % step; gy < h; gy += step) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Optical axis dashed crosshair centered at (z = 0, y = AXIS_Y)
  ctx.strokeStyle = isSharpOnScreen
    ? 'rgba(52, 211, 153, 0.42)'
    : 'rgba(148, 163, 184, 0.28)';
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.stroke();
  ctx.setLineDash([]);

  const gain = clamp(visualGain, 0.08, 1.0);
  const pxPerWorld = h / SCREEN_H;
  const hasFilter = 'filter' in ctx;

  // Projected light onto frosted screen
  ctx.save();
  ctx.beginPath();
  ctx.rect(6, 6, w - 12, h - 38);
  ctx.clip();

  if (isAtInfinity) {
    // Parallel beam -> broad unfocused amber glow
    const blurAmt = clamp(10 + 14 * (aperture / 100), 6, 26);
    const alpha = clamp(0.14 + 0.36 * gain, 0.1, 0.55);
    const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 110);
    glow.addColorStop(0, `rgba(251, 191, 36, ${(alpha * 0.55).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);
    if (hasFilter) ctx.filter = `blur(${blurAmt.toFixed(1)}px)`;
    drawLetterF2D(ctx, 96, {
      fill: `rgba(253, 224, 71, ${alpha.toFixed(3)})`,
      glow: `rgba(251, 191, 36, ${(alpha * 0.8).toFixed(3)})`,
      tip: null,
      shadowBlur: 24,
    });
    ctx.restore();
  } else if (!isReal) {
    // Virtual image: emerging rays diverge and CANNOT form a real image on the screen
    const alpha = clamp(0.12 + 0.3 * gain, 0.08, 0.42);
    const spread = clamp(78 + screenX * 4.5, 85, 165);
    const wash = ctx.createRadialGradient(cx, cy, 10, cx, cy, spread);
    wash.addColorStop(0, `rgba(167, 139, 250, ${(alpha * 0.65).toFixed(3)})`);
    wash.addColorStop(0.55, `rgba(139, 92, 246, ${(alpha * 0.28).toFixed(3)})`);
    wash.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Real image: chief ray from object tip hits y = -(ho / u) * screenX below optical axis
    const projHWorld = Math.abs(ho / u) * screenX * Y_SCALE;
    const projHPx = clamp(projHWorld * pxPerWorld, 18, h * 0.85);

    // Align inverted 'F' stem center directly to z = 0 (x = cx), base at y = AXIS_Y (y = cy),
    // tip extending downward to y = cy + projHPx, bars extending left (world +Z)
    const stemW = projHPx * 0.17;
    const topW = projHPx * 0.64;
    const x0 = -topW * 0.46;
    const stemCenterOffset = x0 + stemW * 0.5;
    const anchorX = cx + stemCenterOffset;
    const anchorY = cy + projHPx * 0.5;

    // Energy spreads over the blur disc as defocus grows
    const defocusFade = 1 / (1 + 0.032 * blurPxScreen);
    const fillAlpha = clamp((0.12 + 0.86 * gain) * defocusFade, 0.1, 0.98);
    const glowAlpha = clamp((0.14 + 0.78 * gain) * defocusFade, 0.08, 0.95);

    // Soft ambient warm splash around the projected image on the frosted glass
    const splashR = clamp(projHPx * 0.85 + blurPxScreen * 2.4 + 24, 48, 175);
    const splash = ctx.createRadialGradient(
      cx - topW * 0.25,
      anchorY,
      6,
      cx - topW * 0.25,
      anchorY,
      splashR
    );
    splash.addColorStop(0, `rgba(251, 146, 60, ${(0.34 * gain * defocusFade).toFixed(3)})`);
    splash.addColorStop(1, 'rgba(251, 146, 60, 0)');
    ctx.fillStyle = splash;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(anchorX, anchorY);
    ctx.scale(-1, -1); // True 180° point-inversion (top-bottom + left-right)

    if (blurPxScreen > 0.25) {
      if (hasFilter) {
        ctx.filter = `blur(${blurPxScreen.toFixed(1)}px)`;
        drawLetterF2D(ctx, projHPx, {
          fill: `rgba(251, 146, 60, ${fillAlpha.toFixed(3)})`,
          glow: `rgba(251, 146, 60, ${glowAlpha.toFixed(3)})`,
          tip: `rgba(253, 224, 71, ${clamp(fillAlpha * 1.05, 0.12, 1).toFixed(3)})`,
          shadowBlur: 10 + 12 * gain,
        });
      } else {
        // Multi-sample ring fallback when Canvas2D filter is unavailable
        const samples = 8;
        const r = Math.min(blurPxScreen * 0.75, 18);
        for (let i = 0; i < samples; i += 1) {
          const ang = (i / samples) * Math.PI * 2;
          ctx.save();
          ctx.translate(Math.cos(ang) * r, Math.sin(ang) * r);
          drawLetterF2D(ctx, projHPx, {
            fill: `rgba(251, 146, 60, ${(fillAlpha / 3.4).toFixed(3)})`,
            glow: null,
            tip: null,
          });
          ctx.restore();
        }
      }
    } else {
      // Razor-sharp focus!
      drawLetterF2D(ctx, projHPx, {
        fill: `rgba(251, 146, 60, ${fillAlpha.toFixed(3)})`,
        glow: `rgba(251, 146, 60, ${glowAlpha.toFixed(3)})`,
        tip: `rgba(253, 224, 71, ${clamp(fillAlpha * 1.08, 0.18, 1).toFixed(3)})`,
        shadowBlur: 8 + 14 * gain,
      });
    }
    ctx.restore();
  }
  ctx.restore();

  // Subtle translucent inner border matching focus status
  ctx.strokeStyle = isSharpOnScreen
    ? 'rgba(52, 211, 153, 0.88)'
    : isReal && !isAtInfinity
      ? 'rgba(56, 189, 248, 0.45)'
      : 'rgba(167, 139, 250, 0.45)';
  ctx.lineWidth = isSharpOnScreen ? 4 : 2;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  // Crisp non-blurred footer telemetry strip on the viewing screen bezel
  ctx.fillStyle = 'rgba(7, 11, 20, 0.84)';
  ctx.fillRect(4, h - 34, w - 8, 30);

  let statusText = 'DEFOCUSED';
  let statusColor = '#fbbf24';
  if (isAtInfinity) {
    statusText = 'PARALLEL RAYS (u ≈ f)';
    statusColor = '#fde68a';
  } else if (!isReal) {
    statusText = 'VIRTUAL · NO SCREEN FOCUS';
    statusColor = '#c4b5fd';
  } else if (isSharpOnScreen) {
    statusText = 'SHARP FOCUS (x_s ≈ v)';
    statusColor = '#6ee7b7';
  } else {
    statusText = `BLURRED · Δx = ${Math.abs(screenX - v).toFixed(1)} cm`;
    statusColor = '#fdba74';
  }

  ctx.font = "700 12px 'JetBrains Mono', monospace";
  ctx.fillStyle = statusColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(statusText, 12, h - 19);

  const rightTxt = coverHalfLens ? `${brightnessPct}% · ½` : `${brightnessPct}%`;
  ctx.fillStyle = '#bae6fd';
  ctx.textAlign = 'right';
  ctx.fillText(rightTxt, w - 12, h - 19);

  ctx.restore();
}

/**
 * Sleek movable 3D frosted translucent viewing screen mounted on a bench carrier
 * pedestal seated at y = 0.
 */
function createMovableViewingScreen() {
  const group = new THREE.Group();
  group.name = 'movableViewingScreen';

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.48,
    metalness: 0.68,
  });
  const clampMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.36,
    metalness: 0.82,
  });
  const rodMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.26,
    metalness: 0.92,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a950,
    roughness: 0.28,
    metalness: 0.92,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.84,
  });

  // Bench saddle carrier resting cleanly at y = 0
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 1.82), baseMat);
  foot.position.y = 0.1;
  group.add(foot);

  const lipGeom = new THREE.BoxGeometry(0.76, 0.22, 0.12);
  for (const sz of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeom, baseMat);
    lip.position.set(0, -0.02, sz * 0.97);
    group.add(lip);
  }

  const bottomFrameY = AXIS_Y - SCREEN_H * 0.5 - 0.06;
  const holderH = Math.min(0.46, Math.max(0.24, bottomFrameY * 0.55));
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, holderH, 16), clampMat);
  holder.position.y = 0.2 + holderH * 0.5;
  group.add(holder);

  // Brass locking thumbscrew on +Z side
  const screwShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.24, 10), brassMat);
  screwShaft.rotation.x = Math.PI / 2;
  screwShaft.position.set(0, 0.2 + holderH * 0.62, 0.26);
  group.add(screwShaft);
  const screwKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.09, 12), brassMat);
  screwKnob.rotation.x = Math.PI / 2;
  screwKnob.position.set(0, 0.2 + holderH * 0.62, 0.39);
  group.add(screwKnob);

  // Stainless steel vertical post rising into frame bottom
  const rodLen = Math.max(0.2, bottomFrameY - 0.18);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, rodLen, 16), rodMat);
  rod.position.y = 0.18 + rodLen * 0.5;
  group.add(rod);

  // Slim anodized aluminum screen frame (around SCREEN_W x SCREEN_H centered at AXIS_Y)
  const frameDepth = 0.09;
  const railThick = 0.08;
  const topBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, railThick, SCREEN_W + railThick * 2),
    frameMat
  );
  topBar.position.set(0, AXIS_Y + SCREEN_H * 0.5 + railThick * 0.5, 0);
  const botBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth, railThick, SCREEN_W + railThick * 2),
    frameMat
  );
  botBar.position.set(0, AXIS_Y - SCREEN_H * 0.5 - railThick * 0.5, 0);
  const frontBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.72, SCREEN_H, railThick),
    frameMat
  );
  frontBar.position.set(0, AXIS_Y, SCREEN_W * 0.5 + railThick * 0.5);
  const backBar = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth * 0.72, SCREEN_H, railThick),
    frameMat
  );
  backBar.position.set(0, AXIS_Y, -SCREEN_W * 0.5 - railThick * 0.5);
  group.add(topBar, botBar, frontBar, backBar);

  // Subtle focus-status glowing bezel trim strips (emerald when razor-sharp!)
  const ledMat = new THREE.MeshBasicMaterial({
    color: COLORS.screenFrame,
    transparent: true,
    opacity: 0.78,
    toneMapped: false,
  });
  const topLed = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth + 0.02, 0.026, SCREEN_W + 0.04),
    ledMat
  );
  topLed.position.set(0, AXIS_Y + SCREEN_H * 0.5 + 0.015, 0);
  topLed.renderOrder = 13;
  const botLed = new THREE.Mesh(
    new THREE.BoxGeometry(frameDepth + 0.02, 0.026, SCREEN_W + 0.04),
    ledMat
  );
  botLed.position.set(0, AXIS_Y - SCREEN_H * 0.5 - 0.015, 0);
  botLed.renderOrder = 13;
  group.add(topLed, botLed);

  // Dynamic frosted translucent viewing panel backed by a reusable CanvasTexture
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = SCREEN_CANVAS_W;
  screenCanvas.height = SCREEN_CANVAS_H;
  const screenCtx = screenCanvas.getContext('2d');

  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.minFilter = THREE.LinearFilter;
  screenTex.magFilter = THREE.LinearFilter;

  const faceMat = new THREE.MeshBasicMaterial({
    map: screenTex,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), faceMat);
  faceMesh.rotation.y = Math.PI / 2; // Normal +X: local +X -> world -Z, local +Y -> world +Y
  faceMesh.position.set(0, AXIS_Y, 0);
  faceMesh.renderOrder = 12;
  group.add(faceMesh);

  let lastDrawKey = '';
  group.updateScreen = (info) => {
    const key = [
      info.isAtInfinity ? 1 : 0,
      info.isReal ? 1 : 0,
      info.ho.toFixed(2),
      info.u.toFixed(2),
      Number.isFinite(info.v) ? info.v.toFixed(2) : 'inf',
      info.screenX.toFixed(2),
      Math.round(info.aperture),
      info.brightnessPct,
      info.coverHalfLens ? 1 : 0,
      info.blurPxScreen.toFixed(2),
      info.isSharpOnScreen ? 1 : 0,
    ].join('|');

    if (key === lastDrawKey) return;
    lastDrawKey = key;

    ledMat.color.set(
      info.isSharpOnScreen
        ? COLORS.sharpFocus
        : info.isReal && !info.isAtInfinity
          ? COLORS.screenFrame
          : COLORS.virtualImage
    );
    ledMat.opacity = info.isSharpOnScreen ? 0.98 : 0.65;

    drawViewingScreenCanvas(screenCtx, SCREEN_CANVAS_W, SCREEN_CANVAS_H, info);
    screenTex.needsUpdate = true;
  };

  group.visible = false;
  return group;
}

/**
 * Procedural 3D illuminated letter 'F' seated on the optical axis in the YZ plane
 * (parallel to the thin lens surface, normal along the X-axis / principal axis).
 * Normalized so its vertical stem runs along Y (0 -> 1.0) at x = 0, z = 0,
 * with horizontal bars pointing toward -Z (so looking from the lens side toward
 * the object, or from the 3D +X/+Z bench view, it reads upright and left-to-right),
 * and thin thickness along X.
 * For real inverted images (heightCm < 0), rotating 180° around X (rotation.x = Math.PI)
 * inverts BOTH Y and Z simultaneously — true point-inversion through optical center O!
 */
function createGlowingLetterF(
  color,
  { isVirtual = false, topHighlight = COLORS.objectTop, showSlideFrame = false } = {}
) {
  const outer = new THREE.Group();
  const glyph = new THREE.Group();
  outer.add(glyph);

  const baseCoreColor = new THREE.Color(color);
  const baseTipColor = new THREE.Color(topHighlight);

  const coreMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.34 : 0.96,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.11 : 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const tipMat = new THREE.MeshBasicMaterial({
    color: topHighlight,
    transparent: true,
    opacity: isVirtual ? 0.65 : 1.0,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const outlineMat = isVirtual
    ? new THREE.LineBasicMaterial({
        color: 0xddd6fe,
        transparent: true,
        opacity: 0.85,
      })
    : null;

  // Normalized glyph bar specs in YZ plane: [centerZ, centerY, widthZ, heightY]
  // Bars extend toward -Z so the 'F' reads left-to-right from the lens side (-X forward).
  // Left edge of stem (+Z side) sits flush at z = +0.0725.
  const stemSpec = [0.0, 0.5, 0.145, 1.0];
  const topBarSpec = [-0.245, 0.925, 0.635, 0.15];
  const midBarSpec = [-0.175, 0.51, 0.495, 0.132];
  const depthX = isVirtual ? 0.065 : 0.09;

  for (const [cz, cy, wz, hy] of [stemSpec, topBarSpec, midBarSpec]) {
    const geom = new THREE.BoxGeometry(depthX, hy, wz);
    const bar = new THREE.Mesh(geom, coreMat);
    bar.position.set(0, cy, cz);
    bar.renderOrder = isVirtual ? 11 : 13;
    glyph.add(bar);

    // Subtle additive glow shell
    const hGeom = new THREE.BoxGeometry(depthX + 0.07, hy + 0.07, wz + 0.075);
    const halo = new THREE.Mesh(hGeom, haloMat);
    halo.position.set(0, cy, cz);
    halo.renderOrder = isVirtual ? 10 : 12;
    glyph.add(halo);

    if (outlineMat) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), outlineMat);
      edges.position.set(0, cy, cz);
      edges.renderOrder = 14;
      glyph.add(edges);
    }
  }

  // Bright top accent strip & corner beacon so top vs bottom & lateral orientation are unmistakable
  const topCapGeom = new THREE.BoxGeometry(depthX + 0.025, 0.048, 0.65);
  const topCap = new THREE.Mesh(topCapGeom, tipMat);
  topCap.position.set(0, 1.0, -0.245);
  topCap.renderOrder = 14;
  glyph.add(topCap);

  const cornerDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 12, 12),
    tipMat
  );
  cornerDot.position.set(0, 1.0, 0);
  cornerDot.renderOrder = 15;
  glyph.add(cornerDot);

  // Subtle translucent thin glass slide & perimeter frame in the YZ plane (object 'F' only)
  // Makes it unmistakable from both 3D oblique and 2D side views that the object plane
  // is parallel to the lens and strictly normal to the principal axis.
  let slideFrame = null;
  let slideGlass = null;
  let slideTopRail = null;
  let slideBotRail = null;
  let slideFrontRail = null;
  let slideBackRail = null;
  if (showSlideFrame) {
    slideFrame = new THREE.Group();

    slideGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.024, 1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xfce7f3,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    slideGlass.renderOrder = 9;
    slideFrame.add(slideGlass);

    const railMat = new THREE.MeshBasicMaterial({
      color: 0xfda4af,
      transparent: true,
      opacity: 0.62,
      toneMapped: false,
    });
    const railUnitGeom = new THREE.BoxGeometry(0.042, 1, 1);
    slideTopRail = new THREE.Mesh(railUnitGeom, railMat);
    slideBotRail = new THREE.Mesh(railUnitGeom, railMat);
    slideFrontRail = new THREE.Mesh(railUnitGeom, railMat);
    slideBackRail = new THREE.Mesh(railUnitGeom, railMat);
    for (const r of [slideTopRail, slideBotRail, slideFrontRail, slideBackRail]) {
      r.renderOrder = 11;
      slideFrame.add(r);
    }

    outer.add(slideFrame);
  }

  // Base collar seated on the optical axis (lies in the YZ plane)
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.022, 10, 24),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isVirtual ? 0.62 : 0.9,
      toneMapped: false,
    })
  );
  baseRing.rotation.y = Math.PI / 2;
  baseRing.renderOrder = 13;
  outer.add(baseRing);

  // Optional subtle dashed vertical axis guide for virtual image
  let dashedGuide = null;
  if (isVirtual) {
    dashedGuide = createDashedLine(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
      color,
      0.16,
      0.11,
      0.72
    );
    dashedGuide.renderOrder = 12;
    outer.add(dashedGuide);
  }

  outer.setF = (
    xCm,
    heightCm,
    { brightness = 1.0, visualGain = null, clipped = false } = {}
  ) => {
    const absHWorld = Math.abs(heightCm) * Y_SCALE;
    if (absHWorld < 0.05) {
      outer.visible = false;
      return;
    }
    outer.visible = true;
    const xW = xCm * X_SCALE;
    const isInverted = heightCm < 0;

    baseRing.position.set(xW, AXIS_Y, 0);
    glyph.position.set(xW, AXIS_Y, 0);

    // Keep crisp readable lateral width even if image is very tall.
    // True 180° point-inversion for real images (heightCm < 0): rotation.x = Math.PI
    // flips both Y and Z without negative scale winding issues.
    const sz = clamp(absHWorld, 0.35, 3.0);
    glyph.rotation.set(isInverted ? Math.PI : 0, 0, 0);
    glyph.scale.set(1, absHWorld, sz);

    if (slideFrame) {
      // Normalized 'F' spans y ∈ [0, 1.0] and z ∈ [-0.5625, +0.0725]
      const padTop = 0.14;
      const padBot = 0.12;
      const padZ = 0.14;
      const railT = 0.028;

      const yMin = -padBot;
      const yMax = absHWorld + padTop;
      const zMin = -0.5625 * sz - padZ;
      const zMax = 0.0725 * sz + padZ;
      const frameH = yMax - yMin;
      const frameW = zMax - zMin;
      const centerY = AXIS_Y + (yMin + yMax) * 0.5;
      const centerZ = (zMin + zMax) * 0.5;

      slideGlass.position.set(xW, centerY, centerZ);
      slideGlass.scale.set(1, frameH, frameW);

      slideTopRail.position.set(xW, AXIS_Y + yMax, centerZ);
      slideTopRail.scale.set(1, railT, frameW + railT);

      slideBotRail.position.set(xW, AXIS_Y + yMin, centerZ);
      slideBotRail.scale.set(1, railT, frameW + railT);

      slideFrontRail.position.set(xW, centerY, zMax);
      slideFrontRail.scale.set(1, frameH, railT);

      slideBackRail.position.set(xW, centerY, zMin);
      slideBackRail.scale.set(1, frameH, railT);
    }

    // Modulate glow, color luminance & opacity smoothly by physical image brightness
    if (visualGain !== null) {
      const g = clamp(visualGain, 0.08, 1.0);
      const colorMul = 0.48 + 0.52 * g;
      coreMat.color.copy(baseCoreColor).multiplyScalar(colorMul);
      tipMat.color.copy(baseTipColor).multiplyScalar(colorMul);
      if (isVirtual) {
        coreMat.opacity = clamp(0.11 + 0.34 * g, 0.1, 0.5);
        haloMat.opacity = clamp(0.03 + 0.12 * g, 0.025, 0.18);
        tipMat.opacity = clamp(0.24 + 0.54 * g, 0.2, 0.85);
        if (outlineMat) outlineMat.opacity = clamp(0.35 + 0.5 * g, 0.3, 0.92);
      } else {
        coreMat.opacity = clamp(0.2 + 0.78 * g, 0.18, 0.98);
        haloMat.opacity = clamp(0.03 + 0.25 * g, 0.025, 0.34);
        tipMat.opacity = clamp(0.28 + 0.72 * g, 0.25, 1.0);
      }
    } else {
      coreMat.color.copy(baseCoreColor);
      tipMat.color.copy(baseTipColor);
      const b = clamp(brightness, 0.12, 1.5);
      if (isVirtual) {
        coreMat.opacity = clamp(0.16 + 0.28 * b, 0.14, 0.56);
        haloMat.opacity = clamp(0.05 + 0.1 * b, 0.04, 0.22);
        tipMat.opacity = clamp(0.32 + 0.45 * b, 0.28, 0.9);
        if (outlineMat) outlineMat.opacity = clamp(0.45 + 0.4 * b, 0.42, 0.95);
      } else {
        coreMat.opacity = clamp(0.32 + 0.66 * b, 0.28, 1.0);
        haloMat.opacity = clamp(0.06 + 0.24 * b, 0.05, 0.42);
        tipMat.opacity = clamp(0.4 + 0.6 * b, 0.38, 1.0);
      }
    }

    topCap.visible = !clipped;
    cornerDot.visible = !clipped;

    if (dashedGuide) {
      _tmpA.set(xW, AXIS_Y, 0);
      _tmpB.set(xW, AXIS_Y + heightCm * Y_SCALE, 0);
      dashedGuide.setEndpoints(_tmpA, _tmpB);
    }
  };

  return outer;
}

/**
 * Create a focal marker (glowing sphere + vertical axis tick bar).
 */
function createFocusMarker(color, isDouble = false) {
  const group = new THREE.Group();
  const radius = isDouble ? 0.075 : 0.1;
  const sphereMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.72 : 0.98,
    toneMapped: false,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 16), sphereMat);
  sphere.renderOrder = 14;

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.18 : 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(radius * 2.1, 14, 14), haloMat);
  halo.renderOrder = 13;

  const tickMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.55 : 0.85,
  });
  const tick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, isDouble ? 0.3 : 0.42, 8),
    tickMat
  );
  tick.renderOrder = 12;

  group.add(halo, sphere, tick);
  group.setColor = (hex) => {
    sphereMat.color.set(hex);
    haloMat.color.set(hex);
    tickMat.color.set(hex);
  };
  return group;
}

/**
 * Update a canvas-sprite label only when text changes, disposing previous texture.
 */
function setDynamicSpriteText(sprite, text, options = {}) {
  if (sprite.userData.lastText === text) return;
  sprite.userData.lastText = text;

  const {
    fontSize = 30,
    color = '#fde68a',
    bg = 'rgba(15, 23, 42, 0.86)',
    borderColor = 'rgba(251, 191, 36, 0.45)',
    paddingX = 14,
    paddingY = 8,
    scale = 0.0096,
    fontWeight = '600',
  } = options;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${fontWeight} ${fontSize}px 'JetBrains Mono', monospace`;
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const w = Math.ceil(metrics.width + paddingX * 2);
  const h = Math.ceil(fontSize + paddingY * 2);
  canvas.width = Math.max(4, w);
  canvas.height = Math.max(4, h);

  const r = Math.min(11, h / 2);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, r);
  ctx.fill();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(1, 1, w - 2, h - 2, r);
  ctx.stroke();

  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 1);

  const newTex = new THREE.CanvasTexture(canvas);
  newTex.colorSpace = THREE.SRGBColorSpace;
  newTex.minFilter = THREE.LinearFilter;

  const oldTex = sprite.material.map;
  sprite.material.map = newTex;
  sprite.material.needsUpdate = true;
  if (oldTex) oldTex.dispose();

  sprite.scale.set(w * scale, h * scale, 1);
}

// ─── 2D Image Preview Canvas Helpers ─────────────────────────────────
function drawLetterF2D(
  ctx,
  heightPx,
  {
    fill = '#fb923c',
    glow = 'rgba(251, 146, 60, 0.75)',
    tip = '#fde047',
    stroke = null,
    dash = null,
    shadowBlur = 12,
  } = {}
) {
  const stemW = heightPx * 0.17;
  const topW = heightPx * 0.64;
  const midW = heightPx * 0.49;
  const barH = heightPx * 0.155;
  const x0 = -topW * 0.46;
  const yTop = -heightPx * 0.5;
  const yMid = -barH * 0.42;

  ctx.save();
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = shadowBlur;
  }
  ctx.fillStyle = fill;
  if (dash) ctx.setLineDash(dash);

  // Unified 'F' outline path so stroke & fill look super crisp
  ctx.beginPath();
  ctx.moveTo(x0, yTop);
  ctx.lineTo(x0 + topW, yTop);
  ctx.lineTo(x0 + topW, yTop + barH);
  ctx.lineTo(x0 + stemW, yTop + barH);
  ctx.lineTo(x0 + stemW, yMid);
  ctx.lineTo(x0 + midW, yMid);
  ctx.lineTo(x0 + midW, yMid + barH * 0.92);
  ctx.lineTo(x0 + stemW, yMid + barH * 0.92);
  ctx.lineTo(x0 + stemW, yTop + heightPx);
  ctx.lineTo(x0, yTop + heightPx);
  ctx.closePath();

  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.1, heightPx * 0.032);
    ctx.stroke();
  }

  // Bright top bar highlight & top-left corner dot so 180° rotation is unmistakable
  if (tip) {
    ctx.shadowBlur = shadowBlur * 0.7;
    ctx.shadowColor = tip;
    ctx.fillStyle = tip;
    ctx.fillRect(x0, yTop, topW, Math.max(2, barH * 0.34));
    ctx.beginPath();
    ctx.arc(x0 + stemW * 0.5, yTop + Math.max(2, barH * 0.25), Math.max(2, stemW * 0.42), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPreviewCanvas(ctx, w, h, info) {
  const {
    isAtInfinity,
    isReal,
    hi,
    ho,
    relativeBrightness,
    visualGain,
    brightnessPct,
    aperture,
    showScreen = false,
    coverHalfLens = false,
    blurPxPreview = 0,
    isSharpOnScreen = false,
  } = info;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Dark-room background with soft radial vignetting
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.52, 8, w * 0.5, h * 0.52, Math.max(w, h) * 0.68);
  bg.addColorStop(0, isReal ? '#131622' : '#121326');
  bg.addColorStop(0.65, '#070b14');
  bg.addColorStop(1, '#02040a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.52;

  // Faint optical crosshair grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
  ctx.lineWidth = 1;
  for (let gx = 20; gx < w; gx += 22) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
  }
  for (let gy = 18; gy < h; gy += 22) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  // Emphasized center crosshair axes
  ctx.strokeStyle =
    showScreen && isSharpOnScreen
      ? 'rgba(52, 211, 153, 0.38)'
      : 'rgba(148, 163, 184, 0.24)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle ambient screen illumination modulated by brightness & defocus
  const visualB = visualGain != null ? clamp(visualGain, 0.08, 1.0) : clamp(relativeBrightness, 0.1, 1.35);
  const defocusAtten = showScreen && isReal && !isAtInfinity ? 1 / (1 + 0.045 * blurPxPreview) : 1.0;
  const ambientGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 74);
  if (isAtInfinity) {
    ambientGlow.addColorStop(0, `rgba(251, 191, 36, ${(0.22 * clamp(visualB, 0.15, 1)).toFixed(3)})`);
    ambientGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  } else if (isReal) {
    ambientGlow.addColorStop(
      0,
      `rgba(251, 146, 60, ${(0.28 * clamp(visualB, 0.1, 1.1) * defocusAtten).toFixed(3)})`
    );
    ambientGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
  } else {
    ambientGlow.addColorStop(0, `rgba(167, 139, 250, ${(0.24 * clamp(visualB, 0.12, 1.1)).toFixed(3)})`);
    ambientGlow.addColorStop(1, 'rgba(167, 139, 250, 0)');
  }
  ctx.fillStyle = ambientGlow;
  ctx.fillRect(0, 0, w, h);

  // Subtle circular screen bezel vignette
  const vignette = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.36, cx, cy, Math.max(w, h) * 0.56);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(2, 4, 10, 0.72)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  const hasFilter = 'filter' in ctx;

  // Main projected 'F' image
  if (isAtInfinity) {
    ctx.save();
    ctx.translate(cx, cy);
    if (hasFilter) ctx.filter = 'blur(8px)';
    const blurAlpha = clamp(0.14 + 0.44 * visualB, 0.1, 0.7);
    drawLetterF2D(ctx, 56, {
      fill: `rgba(253, 224, 71, ${blurAlpha.toFixed(3)})`,
      glow: `rgba(251, 191, 36, ${blurAlpha.toFixed(3)})`,
      tip: `rgba(254, 240, 138, ${(blurAlpha * 0.85).toFixed(3)})`,
      shadowBlur: 22,
    });
    if (!hasFilter) {
      for (const ox of [-5, 5]) {
        ctx.save();
        ctx.translate(ox, 0);
        drawLetterF2D(ctx, 58, {
          fill: `rgba(251, 191, 36, ${(blurAlpha * 0.32).toFixed(3)})`,
          glow: null,
          tip: null,
        });
        ctx.restore();
      }
    }
    ctx.restore();
  } else if (showScreen && !isReal) {
    // Viewing screen is ON while image is virtual -> cannot focus on screen (diffuse wash)
    const washAlpha = clamp(0.16 + 0.36 * visualB, 0.12, 0.52);
    const wash = ctx.createRadialGradient(cx, cy, 4, cx, cy, 68);
    wash.addColorStop(0, `rgba(167, 139, 250, ${washAlpha.toFixed(3)})`);
    wash.addColorStop(0.6, `rgba(139, 92, 246, ${(washAlpha * 0.35).toFixed(3)})`);
    wash.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(221, 214, 254, 0.82)';
    ctx.font = "600 10px 'JetBrains Mono', monospace";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Diverging rays', cx, cy - 8);
    ctx.fillStyle = 'rgba(196, 181, 253, 0.68)';
    ctx.font = "500 9px 'JetBrains Mono', monospace";
    ctx.fillText('(no focus on screen)', cx, cy + 8);
  } else {
    // Scale image proportionally to actual height, relative to nominal reference (ho = 1.9 -> 44 px)
    const refPx = 44 * (ho / 1.9);
    const imgPxRaw = refPx * (Math.abs(hi) / Math.max(0.1, ho));
    const imgPx = clamp(imgPxRaw, 12, 132);
    const isCropped = imgPxRaw > 132;

    const alpha = clamp((0.12 + 0.86 * Math.min(visualB, 1.0)) * defocusAtten, 0.1, 1.0);
    const extraBoost = relativeBrightness > 1.0 && !coverHalfLens ? clamp((relativeBrightness - 1.0) * 12, 0, 14) : 0;

    ctx.save();
    ctx.translate(cx, cy);
    if (isReal) {
      // True 2D screen image: 180° rotation (flipped BOTH top-bottom AND left-right!)
      ctx.scale(-1, -1);
      const activeBlur = showScreen ? blurPxPreview : 0;
      if (activeBlur > 0.25) {
        if (hasFilter) {
          ctx.filter = `blur(${activeBlur.toFixed(1)}px)`;
          drawLetterF2D(ctx, imgPx, {
            fill: `rgba(251, 146, 60, ${alpha.toFixed(3)})`,
            glow: `rgba(251, 146, 60, ${clamp(alpha * 0.9, 0.12, 1).toFixed(3)})`,
            tip: `rgba(253, 224, 71, ${clamp(alpha * 1.05, 0.14, 1).toFixed(3)})`,
            shadowBlur: 10 + 12 * Math.min(visualB, 1),
          });
        } else {
          const r = Math.min(activeBlur * 0.7, 10);
          for (const [ox, oy] of [[-r, 0], [r, 0], [0, -r], [0, r]]) {
            ctx.save();
            ctx.translate(ox, oy);
            drawLetterF2D(ctx, imgPx, {
              fill: `rgba(251, 146, 60, ${(alpha * 0.34).toFixed(3)})`,
              glow: null,
              tip: null,
            });
            ctx.restore();
          }
        }
      } else {
        drawLetterF2D(ctx, imgPx, {
          fill: `rgba(251, 146, 60, ${alpha.toFixed(3)})`,
          glow: `rgba(251, 146, 60, ${clamp(alpha * 0.9, 0.15, 1).toFixed(3)})`,
          tip: `rgba(253, 224, 71, ${clamp(alpha * 1.05, 0.2, 1).toFixed(3)})`,
          shadowBlur: 10 + 14 * Math.min(visualB, 1) + extraBoost,
        });
      }
    } else {
      // Virtual image: upright translucent violet with dashed outline
      ctx.scale(1, 1);
      drawLetterF2D(ctx, imgPx, {
        fill: `rgba(167, 139, 250, ${(alpha * 0.44).toFixed(3)})`,
        glow: `rgba(167, 139, 250, ${(alpha * 0.74).toFixed(3)})`,
        tip: `rgba(221, 214, 254, ${(alpha * 0.92).toFixed(3)})`,
        stroke: `rgba(221, 214, 254, ${clamp(alpha * 0.88, 0.3, 0.95).toFixed(3)})`,
        dash: [4, 3],
        shadowBlur: 10 + 10 * Math.min(visualB, 1),
      });
    }
    ctx.restore();

    if (isCropped) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
      ctx.font = "600 9px 'JetBrains Mono', monospace";
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('MAG > frame', w - 8, 8);
    }
  }

  // Subtle emerald sharp-focus frame ring when viewing screen snaps into focus
  if (showScreen && isSharpOnScreen && isReal && !isAtInfinity) {
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.restore();
  }

  // Miniature 'Obj F' reference in top-left corner for instant orientation comparison
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(7, 7, 48, 42, 6);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(31, 24);
  drawLetterF2D(ctx, 20, {
    fill: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.65)',
    tip: '#fde047',
    shadowBlur: 6,
  });
  ctx.restore();

  ctx.fillStyle = '#fecdd3';
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Obj F', 31, 46);
  ctx.restore();

  // Orientation / focus status notice badge at bottom-left
  ctx.save();
  let badgeText = isAtInfinity
    ? 'Unfocused (u ≈ f)'
    : isReal
      ? '180° inverted (screen)'
      : 'Upright (virtual)';
  let badgeColor = isAtInfinity ? '#fde68a' : isReal ? '#fed7aa' : '#ddd6fe';
  if (showScreen && !isAtInfinity) {
    if (!isReal) {
      badgeText = 'No screen focus';
      badgeColor = '#ddd6fe';
    } else if (isSharpOnScreen) {
      badgeText = 'Sharp (x_s ≈ v)';
      badgeColor = '#6ee7b7';
    } else {
      badgeText = `Blurred (${blurPxPreview.toFixed(0)}px)`;
      badgeColor = '#fdba74';
    }
  }
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  const tw = ctx.measureText(badgeText).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.beginPath();
  ctx.roundRect(7, h - 22, tw + 12, 16, 4);
  ctx.fill();
  ctx.fillStyle = badgeColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 13, h - 14);
  ctx.restore();

  // Small aperture / half-lens / brightness pill at bottom-right
  ctx.save();
  const brText = coverHalfLens
    ? `${brightnessPct}% · ½ lens`
    : `${brightnessPct}% · ⌀${Math.round(aperture)}%`;
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  const btw = ctx.measureText(brText).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.beginPath();
  ctx.roundRect(w - btw - 18, h - 22, btw + 11, 16, 4);
  ctx.fill();
  ctx.fillStyle = coverHalfLens ? '#fde68a' : '#bae6fd';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(brText, w - 12, h - 14);
  ctx.restore();

  ctx.restore();
}

// ─── Module State ────────────────────────────────────────────────────
let state = null;

export default {
  id: 'thinLenses',
  title: 'Thin Lenses',
  shortTitle: 'Thin Lenses',
  formulaPreview: '1/f = 1/u + 1/v',
  description:
    'Interactive ray-tracing diagram for converging (convex) and diverging (concave) thin lenses with glowing F-object, physical aperture iris, live screen preview, and lab graphs.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [5.8, 4.8, 14.8],
    target3D: [0.0, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'side',
    orthoHeight: 11.5,
    target2D: [0, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
  },
  defaultParams: {
    lensType: 'convex',
    focalLength: 4.5,
    u: 10.0,
    ho: 1.9,
    aperture: 100,
    showScreen: false,
    screenX: 8.2,
    coverHalfLens: false,
  },
  controls: [
    {
      key: 'lensType',
      type: 'segmented',
      label: 'Lens Type',
      options: [
        { label: 'Convex (f > 0)', value: 'convex' },
        { label: 'Concave (f < 0)', value: 'concave' },
      ],
    },
    {
      key: 'focalLength',
      type: 'range',
      label: 'Focal length |f|',
      min: 2,
      max: 10,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'u',
      type: 'range',
      label: 'Object distance u',
      min: 1,
      max: 25,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'ho',
      type: 'range',
      label: 'Object height h₀',
      min: 0.6,
      max: 3.2,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'aperture',
      type: 'range',
      label: 'Lens Aperture',
      min: 25,
      max: 100,
      step: 5,
      unit: '%',
      decimals: 0,
    },
    {
      key: 'showScreen',
      type: 'toggle',
      label: 'Show Movable Viewing Screen',
      hint: 'Slide or drag the frosted screen along the bench to hunt for sharpest focus (x_s ≈ v)',
    },
    {
      key: 'screenX',
      type: 'range',
      label: 'Screen Position x_s',
      min: 2.0,
      max: 24.0,
      step: 0.2,
      unit: 'cm',
      decimals: 1,
      enabledWhen: (p) => Boolean(p.showScreen),
    },
    {
      key: 'coverHalfLens',
      type: 'toggle',
      label: 'Cover Top Half of Lens (Opaque Card)',
      hint: 'Classic exam question: covering half a lens dims the image to 50% — it does NOT cut off half the F!',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'thinLensesRoot';
    scene.add(root);

    // Load both lenses upfront so switching lens type is instant & flicker-free
    const [convexLens, concaveLens] = await Promise.all([
      loadAsset('convexLens'),
      loadAsset('concaveLens'),
    ]);
    convexLens.position.set(0, 0, 0);
    concaveLens.position.set(0, 0, 0);
    root.add(convexLens, concaveLens);

    const lensRadius =
      convexLens.userData?.lensRadius ??
      concaveLens.userData?.lensRadius ??
      DEFAULT_LENS_RADIUS;

    // Adjustable dark anodized iris diaphragm ring mounted on the lens
    const irisMount = createIrisMount(lensRadius);
    root.add(irisMount);

    // Matte dark opaque card covering the upper half (y > 0) of the lens aperture
    const halfLensBlocker = createHalfLensBlocker(lensRadius);
    root.add(halfLensBlocker);

    // Movable 3D frosted translucent viewing screen on a bench carrier pedestal
    const viewingScreen = createMovableViewingScreen();
    root.add(viewingScreen);

    const labelScreen = createTextSprite('Screen', {
      fontSize: 24,
      color: '#bae6fd',
      bg: 'rgba(15, 23, 42, 0.88)',
      borderColor: 'rgba(56, 189, 248, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0085,
    });
    labelScreen.visible = false;
    root.add(labelScreen);

    // Glowing optical axis along y = OPTICAL_AXIS_Y
    const axisCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 21.0, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.axis,
        transparent: true,
        opacity: 0.72,
        toneMapped: false,
      })
    );
    axisCore.rotation.z = Math.PI / 2;
    axisCore.position.set(0, AXIS_Y, 0);
    axisCore.renderOrder = 8;
    root.add(axisCore);

    const axisHalo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 21.0, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.axis,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    axisHalo.rotation.z = Math.PI / 2;
    axisHalo.position.set(0, AXIS_Y, 0);
    axisHalo.renderOrder = 7;
    root.add(axisHalo);

    // Subtle scaled optical-axis ticks every 5 cm (-25..+25)
    const tickGeom = new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6);
    const tickMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.55,
    });
    for (let cm = -25; cm <= 25; cm += 5) {
      if (cm === 0) continue;
      const tick = new THREE.Mesh(tickGeom, tickMat);
      tick.position.set(cm * X_SCALE, AXIS_Y, 0);
      tick.renderOrder = 8;
      root.add(tick);
    }

    // Thin-lens vertical principal plane dashed line at x = 0
    const principalPlane = createDashedLine(
      new THREE.Vector3(0, 0.15, 0),
      new THREE.Vector3(0, 5.4, 0),
      COLORS.plane,
      0.22,
      0.16,
      0.62
    );
    principalPlane.renderOrder = 9;
    root.add(principalPlane);

    // Optical center marker O
    const centerDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.072, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, toneMapped: false })
    );
    centerDot.position.set(0, AXIS_Y, 0);
    centerDot.renderOrder = 15;
    root.add(centerDot);

    const labelO = createTextSprite('O', {
      fontSize: 28,
      color: '#e2e8f0',
      borderColor: 'rgba(226, 232, 240, 0.45)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0088,
    });
    labelO.position.set(0, AXIS_Y - 0.34, 0);
    root.add(labelO);

    // Focal markers (left: 2F, F; right: F', 2F')
    const marker2FL = createFocusMarker(COLORS.convexFocus, true);
    const markerFL = createFocusMarker(COLORS.convexFocus, false);
    const markerFR = createFocusMarker(COLORS.convexFocus, false);
    const marker2FR = createFocusMarker(COLORS.convexFocus, true);
    root.add(marker2FL, markerFL, markerFR, marker2FR);

    const mkFocusLabel = (text) =>
      createTextSprite(text, {
        fontSize: 26,
        color: '#bae6fd',
        borderColor: 'rgba(125, 211, 252, 0.45)',
        paddingX: 10,
        paddingY: 5,
        scale: 0.0086,
      });

    const label2FL = mkFocusLabel('2F');
    const labelFL = mkFocusLabel('F');
    const labelFR = mkFocusLabel("F'");
    const label2FR = mkFocusLabel("2F'");
    root.add(label2FL, labelFL, labelFR, label2FR);

    // Glowing 'F' Object (with translucent YZ glass slide frame), Real Image, and Virtual Image meshes
    const objectF = createGlowingLetterF(COLORS.object, {
      isVirtual: false,
      topHighlight: COLORS.objectTop,
      showSlideFrame: true,
    });
    const realImageF = createGlowingLetterF(COLORS.realImage, {
      isVirtual: false,
      topHighlight: COLORS.objectTop,
    });
    const virtualImageF = createGlowingLetterF(COLORS.virtualImage, {
      isVirtual: true,
      topHighlight: 0xe9d5ff,
    });
    root.add(objectF, realImageF, virtualImageF);

    // Generous invisible raycast drag targets for getDragHandles() / onDrag()
    const dragHitMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const objectDragMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.0, 1.25),
      dragHitMat
    );
    objectDragMesh.name = 'dragHandle_objectF';
    objectDragMesh.userData.dragId = 'objectF';
    root.add(objectDragMesh);

    const screenDragMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, SCREEN_H + 0.6, SCREEN_W + 0.4),
      dragHitMat
    );
    screenDragMesh.name = 'dragHandle_screen';
    screenDragMesh.userData.dragId = 'screen';
    screenDragMesh.visible = false;
    root.add(screenDragMesh);

    const labelObj = createTextSprite('Object F', {
      fontSize: 25,
      color: '#fecdd3',
      bg: 'rgba(40, 10, 22, 0.82)',
      borderColor: 'rgba(251, 113, 133, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0086,
    });
    const labelRealImg = createTextSprite('Real Image', {
      fontSize: 25,
      color: '#fed7aa',
      bg: 'rgba(42, 18, 6, 0.82)',
      borderColor: 'rgba(251, 146, 60, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0086,
    });
    const labelVirtualImg = createTextSprite('Virtual Image', {
      fontSize: 25,
      color: '#ddd6fe',
      bg: 'rgba(24, 14, 48, 0.84)',
      borderColor: 'rgba(167, 139, 250, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0086,
    });

    const dynamicStatusSprite = createTextSprite(' ', {
      fontSize: 26,
      color: '#fde68a',
      bg: 'rgba(30, 22, 8, 0.88)',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      paddingX: 12,
      paddingY: 6,
      scale: 0.0088,
    });
    dynamicStatusSprite.visible = false;
    root.add(labelObj, labelRealImg, labelVirtualImg, dynamicStatusSprite);

    // Exact convergence indicator sphere at image tip
    const focusConvergeDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false })
    );
    focusConvergeDot.renderOrder = 16;
    const focusConvergeHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 14, 14),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    focusConvergeHalo.renderOrder = 15;
    const convergeGroup = new THREE.Group();
    convergeGroup.add(focusConvergeHalo, focusConvergeDot);
    root.add(convergeGroup);

    // Subtle light-cone ribbon meshes filling the open aperture bundle
    const incidentCone = createLightConeMesh(COLORS.bundleRay, 0.065);
    const transmittedCone = createLightConeMesh(COLORS.realImage, 0.085);
    const transmittedConePost = createLightConeMesh(COLORS.realImage, 0.065);
    transmittedConePost.visible = false;
    root.add(incidentCone, transmittedCone, transmittedConePost);

    // Three Principal Rays (incident + refracted solid beams)
    const ray1In = createLaserRay(COLORS.ray1, 0.026, 0.068);
    const ray1Out = createLaserRay(COLORS.ray1, 0.026, 0.068);
    const ray2In = createLaserRay(COLORS.ray2, 0.026, 0.068);
    const ray2Out = createLaserRay(COLORS.ray2, 0.026, 0.068);
    const ray3In = createLaserRay(COLORS.ray3, 0.026, 0.068);
    const ray3Out = createLaserRay(COLORS.ray3, 0.026, 0.068);
    for (const r of [ray1In, ray1Out, ray2In, ray2Out, ray3In, ray3Out]) {
      r.userData.core.renderOrder = 12;
      r.userData.halo.renderOrder = 11;
      root.add(r);
    }

    // Subtle aperture-edge bundle rays (top edge +apRadius, bottom edge -apRadius, lower-mid -0.5*apRadius)
    const bundleTopIn = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    const bundleTopOut = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    const bundleBotIn = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    const bundleBotOut = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    const bundleMidBotIn = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    const bundleMidBotOut = createLaserRay(COLORS.bundleRay, 0.013, 0.032);
    for (const r of [
      bundleTopIn,
      bundleTopOut,
      bundleBotIn,
      bundleBotOut,
      bundleMidBotIn,
      bundleMidBotOut,
    ]) {
      r.userData.core.material.transparent = true;
      r.userData.core.material.opacity = 0.42;
      r.userData.halo.material.opacity = 0.14;
      r.userData.core.renderOrder = 9;
      r.userData.halo.renderOrder = 8;
      root.add(r);
    }
    bundleMidBotIn.visible = false;
    bundleMidBotOut.visible = false;

    // Virtual / construction dashed extensions
    const ray1Virt = createDashedLine(_tmpA, _tmpB, COLORS.ray1, 0.2, 0.14, 0.85);
    const ray2Virt = createDashedLine(_tmpA, _tmpB, COLORS.ray2, 0.2, 0.14, 0.85);
    const ray3Virt = createDashedLine(_tmpA, _tmpB, COLORS.ray3, 0.2, 0.14, 0.85);
    const ray3Aux = createDashedLine(_tmpA, _tmpB, COLORS.ray3, 0.18, 0.14, 0.7);
    const bundleTopVirt = createDashedLine(_tmpA, _tmpB, COLORS.bundleRay, 0.16, 0.16, 0.32);
    const bundleBotVirt = createDashedLine(_tmpA, _tmpB, COLORS.bundleRay, 0.16, 0.16, 0.32);
    const bundleMidBotVirt = createDashedLine(_tmpA, _tmpB, COLORS.bundleRay, 0.16, 0.16, 0.32);
    for (const d of [
      ray1Virt,
      ray2Virt,
      ray3Virt,
      ray3Aux,
      bundleTopVirt,
      bundleBotVirt,
      bundleMidBotVirt,
    ]) {
      d.renderOrder = 10;
      d.visible = false;
      root.add(d);
    }

    // Blocked ray stop indicators (shown on x = 0 mount/iris/opaque card)
    const blockDot1 = createBlockedMarker();
    const blockDot3 = createBlockedMarker();
    const blockDotTop = createBlockedMarker();
    root.add(blockDot1, blockDot3, blockDotTop);

    // Small propagation direction cones on each principal ray
    const cone1In = createDirCone(COLORS.ray1);
    const cone1Out = createDirCone(COLORS.ray1);
    const cone2In = createDirCone(COLORS.ray2);
    const cone2Out = createDirCone(COLORS.ray2);
    const cone3In = createDirCone(COLORS.ray3);
    const cone3Out = createDirCone(COLORS.ray3);
    root.add(cone1In, cone1Out, cone2In, cone2Out, cone3In, cone3Out);

    state = {
      root,
      ui,
      lensRadius,
      convexLens,
      concaveLens,
      irisMount,
      halfLensBlocker,
      viewingScreen,
      labelScreen,
      objectDragMesh,
      screenDragMesh,
      showScreen: false,
      principalPlane,
      marker2FL,
      markerFL,
      markerFR,
      marker2FR,
      label2FL,
      labelFL,
      labelFR,
      label2FR,
      objectF,
      realImageF,
      virtualImageF,
      labelObj,
      labelRealImg,
      labelVirtualImg,
      dynamicStatusSprite,
      convergeGroup,
      focusConvergeDot,
      focusConvergeHalo,
      incidentCone,
      transmittedCone,
      transmittedConePost,
      ray1In,
      ray1Out,
      ray2In,
      ray2Out,
      ray3In,
      ray3Out,
      bundleTopIn,
      bundleTopOut,
      bundleBotIn,
      bundleBotOut,
      bundleMidBotIn,
      bundleMidBotOut,
      bundleTopVirt,
      bundleBotVirt,
      bundleMidBotVirt,
      ray1Virt,
      ray2Virt,
      ray3Virt,
      ray3Aux,
      blockDot1,
      blockDot3,
      blockDotTop,
      cone1In,
      cone1Out,
      cone2In,
      cone2Out,
      cone3In,
      cone3Out,
    };
  },

  update(params) {
    if (!state) return;

    const isConvex = params.lensType !== 'concave';
    const fAbs = clamp(Number(params.focalLength) || 4.5, 2, 10);
    const f = isConvex ? fAbs : -fAbs;
    const u = clamp(Number(params.u) || 10, 1, 25);
    const ho = clamp(Number(params.ho) || 1.9, 0.6, 3.2);
    const aperture = clamp(Number(params.aperture) || 100, 25, 100);
    const showScreen = Boolean(params.showScreen);
    const screenX = clamp(
      Number.isFinite(Number(params.screenX)) ? Number(params.screenX) : 8.2,
      SCREEN_MIN_CM,
      SCREEN_MAX_CM
    );
    const coverHalfLens = Boolean(params.coverHalfLens);
    state.showScreen = showScreen;

    const apFrac = aperture / 100;
    const apRadiusWorld = state.lensRadius * apFrac;
    const apRadiusCm = apRadiusWorld / Y_SCALE;

    const res = thinLensEquation(f, u, ho);
    const { v, M, hi, isAtInfinity, isReal, isVirtual, caseLabel } = res;

    // Physically grounded relative image brightness:
    // Scales as open lens area (aperture² * halfFactor) and 1/M² (image flux density).
    // Covering the top half of the lens reduces open area to exact 50% (halfFactor = 0.5).
    const rawM = isAtInfinity ? 10 : Math.abs(M);
    const halfFactor = coverHalfLens ? 0.5 : 1.0;
    const magFlux = clamp(1 / (rawM * rawM), 0.12, 2.2);
    const relativeBrightness = apFrac * apFrac * halfFactor * magFlux;
    const brightnessPct = Math.round(clamp(relativeBrightness * 100, 1, 220));
    // Display luminance gain that guarantees unmistakable 50% visual dimming when half-covered
    // across all object distances (even when 1/M² > 1).
    const uncoveredGain = clamp(apFrac * apFrac * (0.28 + 0.72 * Math.min(magFlux / 1.25, 1.0)), 0.12, 1.0);
    const visualGain = uncoveredGain * halfFactor;

    // Geometric circle-of-confusion defocus blur on the movable viewing screen:
    // blurPx ∝ aperture * |screenX - v| / v
    const isRealFinite = isReal && !isAtInfinity && Number.isFinite(v) && v > 0;
    const screenDeltaX = isRealFinite ? Math.abs(screenX - v) : Infinity;
    const isSharpOnScreen = isRealFinite && screenDeltaX <= SHARP_FOCUS_TOL_CM;
    const effectiveDelta = isRealFinite ? Math.max(0, screenDeltaX - 0.12) : 0;
    const cocRatio = isRealFinite ? apFrac * (effectiveDelta / Math.max(0.5, v)) : 0;
    const blurPxScreen = isRealFinite ? clamp(cocRatio * 74, 0, 34) : 22;
    const blurPxPreview = isRealFinite ? clamp(cocRatio * 38, 0, 20) : 14;

    // 1. Toggle lens mesh visibility, iris diaphragm, half-lens card & focal marker styling
    state.convexLens.visible = isConvex;
    state.concaveLens.visible = !isConvex;
    state.irisMount.setAperture(aperture);
    state.halfLensBlocker.visible = coverHalfLens;

    const focusColor = isConvex ? COLORS.convexFocus : COLORS.concaveFocus;
    state.marker2FL.setColor(focusColor);
    state.markerFL.setColor(focusColor);
    state.markerFR.setColor(focusColor);
    state.marker2FR.setColor(focusColor);

    const fW = fAbs * X_SCALE;
    state.marker2FL.position.set(-2 * fW, AXIS_Y, 0);
    state.markerFL.position.set(-fW, AXIS_Y, 0);
    state.markerFR.position.set(fW, AXIS_Y, 0);
    state.marker2FR.position.set(2 * fW, AXIS_Y, 0);

    const labelY = AXIS_Y - 0.62;
    state.label2FL.position.set(-2 * fW, labelY, 0);
    state.labelFL.position.set(-fW, labelY, 0);
    state.labelFR.position.set(fW, labelY, 0);
    state.label2FR.position.set(2 * fW, labelY, 0);

    // 2. Object glowing 'F', label & 3D drag hit target
    state.objectF.setF(-u, ho, { brightness: 1.0, clipped: false });
    const hoWorld = ho * Y_SCALE;
    const szObj = clamp(hoWorld, 0.35, 3.0);
    state.labelObj.position.set(-u * X_SCALE, AXIS_Y + hoWorld + 0.44, 0);
    state.objectDragMesh.scale.set(
      1,
      Math.max(1.3, hoWorld + 0.65),
      Math.max(1.0, szObj * 0.8 + 0.55)
    );
    state.objectDragMesh.position.set(-u * X_SCALE, AXIS_Y + hoWorld * 0.5, -0.24 * szObj);

    // Movable 3D frosted viewing screen & its drag target
    state.viewingScreen.visible = showScreen;
    state.screenDragMesh.visible = showScreen;
    state.labelScreen.visible = showScreen;
    if (showScreen) {
      const screenWorldX = screenX * X_SCALE;
      state.viewingScreen.position.set(screenWorldX, 0, 0);
      state.screenDragMesh.position.set(screenWorldX, AXIS_Y, 0);
      state.viewingScreen.updateScreen({
        isAtInfinity,
        isReal,
        ho,
        u,
        v,
        screenX,
        aperture,
        visualGain,
        brightnessPct,
        coverHalfLens,
        blurPxScreen,
        isSharpOnScreen,
      });

      const scrTxt = isSharpOnScreen
        ? `Screen x_s = ${screenX.toFixed(1)} cm · SHARP!`
        : isRealFinite
          ? `Screen x_s = ${screenX.toFixed(1)} cm · Blurred`
          : `Screen x_s = ${screenX.toFixed(1)} cm`;
      setDynamicSpriteText(state.labelScreen, scrTxt, {
        fontSize: 24,
        color: isSharpOnScreen ? '#6ee7b7' : '#bae6fd',
        bg: isSharpOnScreen ? 'rgba(6, 38, 28, 0.9)' : 'rgba(15, 23, 42, 0.88)',
        borderColor: isSharpOnScreen
          ? 'rgba(52, 211, 153, 0.72)'
          : 'rgba(56, 189, 248, 0.52)',
        paddingX: 11,
        paddingY: 5,
        scale: 0.0084,
      });
      state.labelScreen.position.set(screenWorldX, AXIS_Y + SCREEN_H * 0.5 + 0.42, 0);
    }

    const pObjTip = toWorld(-u, ho, new THREE.Vector3());
    const pCenter = toWorld(0, 0, new THREE.Vector3());
    const epsAp = 1e-4;
    const rayMaxX = showScreen ? screenX : X_MAX_CM;
    let blockedCount = 0;

    // 3. Ray 1: Parallel to optical axis -> refracts through far F' (convex) / diverges from near F (concave)
    const pLens1 = toWorld(0, ho, new THREE.Vector3());
    state.ray1In.setEndpoints(pObjTip, pLens1);
    placeDirCone(state.cone1In, pObjTip, pLens1, 0.5, 0.65);

    const ray1Passes = Math.abs(ho) <= apRadiusCm + epsAp && (!coverHalfLens || ho <= epsAp);
    if (ray1Passes) {
      state.blockDot1.visible = false;
      const slope1 = -ho / f;
      const len1 = Math.hypot(1, slope1);
      const hit1 = clipRayToBox(0, ho, 1 / len1, slope1 / len1, X_MIN_CM, rayMaxX, Y_MIN_CM, Y_MAX_CM);
      if (hit1) {
        const pEnd1 = toWorld(hit1.x, hit1.y, new THREE.Vector3());
        state.ray1Out.visible = true;
        state.ray1Out.setEndpoints(pLens1, pEnd1);
        placeDirCone(state.cone1Out, pLens1, pEnd1, 0.45, 0.7);
      } else {
        state.ray1Out.visible = false;
        state.cone1Out.visible = false;
      }

      if (isVirtual) {
        const targetX = isConvex ? v : f;
        const targetY = isConvex ? hi : 0;
        const back1 = clampTargetToBox(0, ho, targetX, targetY, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        state.ray1Virt.visible = true;
        state.ray1Virt.setEndpoints(pLens1, toWorld(back1.x, back1.y, _tmpB));
      } else {
        state.ray1Virt.visible = false;
      }
    } else {
      // Blocked by opaque lens mount / iris / half-lens card at x = 0!
      blockedCount += 1;
      state.blockDot1.visible = true;
      state.blockDot1.position.set(0, pLens1.y, 0.09);
      state.ray1Out.visible = false;
      state.cone1Out.visible = false;
      state.ray1Virt.visible = false;
    }

    // 4. Ray 2: Straight undeviated through optical center O (0, 0) (y_hit = 0 <= 0 -> always passes!)
    state.ray2In.setEndpoints(pObjTip, pCenter);
    placeDirCone(state.cone2In, pObjTip, pCenter, 0.5, 0.7);

    const slope2 = -ho / u;
    const len2 = Math.hypot(1, slope2);
    const hit2 = clipRayToBox(0, 0, 1 / len2, slope2 / len2, X_MIN_CM, rayMaxX, Y_MIN_CM, Y_MAX_CM);
    if (hit2) {
      const pEnd2 = toWorld(hit2.x, hit2.y, new THREE.Vector3());
      state.ray2Out.visible = true;
      state.ray2Out.setEndpoints(pCenter, pEnd2);
      placeDirCone(state.cone2Out, pCenter, pEnd2, 0.46, 0.7);
    } else {
      state.ray2Out.visible = false;
      state.cone2Out.visible = false;
    }

    if (isVirtual && isConvex && v < -u) {
      const back2 = clampTargetToBox(-u, ho, v, hi, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
      state.ray2Virt.visible = true;
      state.ray2Virt.setEndpoints(pObjTip, toWorld(back2.x, back2.y, _tmpB));
    } else {
      state.ray2Virt.visible = false;
    }

    // 5. Ray 3: Aimed through near F (convex) / far F' (concave) -> emerges parallel
    let maxHitYWorld = Math.max(AXIS_Y + ho * Y_SCALE, AXIS_Y + 1.9);
    let minHitYWorld = AXIS_Y - 1.9;
    const nearFocalCase = Math.abs(u - f) < 0.16;
    const yHit3 = nearFocalCase ? Infinity : (-f * ho) / (u - f);
    const showRay3 =
      !isAtInfinity && !nearFocalCase && Number.isFinite(yHit3) && Math.abs(yHit3) <= 6.2;

    if (showRay3) {
      const pLens3 = toWorld(0, yHit3, new THREE.Vector3());
      state.ray3In.visible = true;
      state.ray3In.setEndpoints(pObjTip, pLens3);
      placeDirCone(state.cone3In, pObjTip, pLens3, 0.5, 0.65);

      const hit3WorldY = pLens3.y;
      maxHitYWorld = Math.max(maxHitYWorld, hit3WorldY);
      minHitYWorld = Math.min(minHitYWorld, hit3WorldY);

      const ray3Passes =
        Math.abs(yHit3) <= apRadiusCm + epsAp && (!coverHalfLens || yHit3 <= epsAp);
      if (ray3Passes) {
        state.blockDot3.visible = false;
        const pEnd3 = toWorld(rayMaxX, yHit3, new THREE.Vector3());
        state.ray3Out.visible = true;
        state.ray3Out.setEndpoints(pLens3, pEnd3);
        placeDirCone(state.cone3Out, pLens3, pEnd3, 0.46, 0.7);

        if (isVirtual) {
          const back3 = clampTargetToBox(0, yHit3, v, yHit3, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
          state.ray3Virt.visible = true;
          state.ray3Virt.setEndpoints(pLens3, toWorld(back3.x, back3.y, _tmpB));
        } else {
          state.ray3Virt.visible = false;
        }

        if (isConvex && u < f) {
          const auxEnd = clampTargetToBox(-u, ho, -f, 0, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
          state.ray3Aux.visible = true;
          state.ray3Aux.setEndpoints(pObjTip, toWorld(auxEnd.x, auxEnd.y, _tmpB));
        } else if (!isConvex) {
          const auxEnd = clampTargetToBox(0, yHit3, -f, 0, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
          state.ray3Aux.visible = true;
          state.ray3Aux.setEndpoints(pLens3, toWorld(auxEnd.x, auxEnd.y, _tmpB));
        } else {
          state.ray3Aux.visible = false;
        }
      } else {
        // Blocked by lens mount / iris / half-lens opaque card at x = 0!
        blockedCount += 1;
        state.blockDot3.visible = yHit3 >= Y_MIN_CM - 0.1 && yHit3 <= Y_MAX_CM + 0.1;
        state.blockDot3.position.set(0, pLens3.y, 0.09);
        state.ray3Out.visible = false;
        state.cone3Out.visible = false;
        state.ray3Virt.visible = false;
        state.ray3Aux.visible = false;
      }
    } else {
      state.ray3In.visible = false;
      state.ray3Out.visible = false;
      state.cone3In.visible = false;
      state.cone3Out.visible = false;
      state.ray3Virt.visible = false;
      state.ray3Aux.visible = false;
      state.blockDot3.visible = false;
    }

    // 6. Aperture-bundle cone rays (top edge +apRadius, bottom edge -apRadius, plus lower-mid when half-covered)
    // Thin-lens exact paraxial deflection: m_out = (yHit - ho)/u - yHit/f
    const apEdge = apRadiusCm * 0.98;
    const pTopLens = toWorld(0, apEdge, new THREE.Vector3());
    const pBotLens = toWorld(0, -apEdge, new THREE.Vector3());
    state.bundleTopIn.setEndpoints(pObjTip, pTopLens);
    state.bundleBotIn.setEndpoints(pObjTip, pBotLens);
    state.incidentCone.setTriangle(pObjTip, pTopLens, pBotLens, -0.025);
    state.incidentCone.setOpacity(clamp(0.035 + 0.055 * apFrac, 0.03, 0.095));

    const slopeTopOut = (apEdge - ho) / u - apEdge / f;
    const slopeBotOut = (-apEdge - ho) / u - -apEdge / f;
    const lenTop = Math.hypot(1, slopeTopOut);
    const lenBot = Math.hypot(1, slopeBotOut);

    let pTopEnd = null;
    let pBotEnd = null;

    if (coverHalfLens) {
      // Upper-half bundle ray (+apEdge > 0) is blocked by the opaque card with red stop marker!
      state.blockDotTop.visible = true;
      state.blockDotTop.position.set(0, pTopLens.y, 0.09);
      state.bundleTopOut.visible = false;
      state.bundleTopVirt.visible = false;
    } else {
      state.blockDotTop.visible = false;
      const hitTop = clipRayToBox(
        0,
        apEdge,
        1 / lenTop,
        slopeTopOut / lenTop,
        X_MIN_CM,
        rayMaxX,
        Y_MIN_CM,
        Y_MAX_CM
      );
      if (hitTop) {
        pTopEnd = toWorld(hitTop.x, hitTop.y, new THREE.Vector3());
        state.bundleTopOut.visible = true;
        state.bundleTopOut.setEndpoints(pTopLens, pTopEnd);
      } else {
        state.bundleTopOut.visible = false;
      }
    }

    const hitBot = clipRayToBox(
      0,
      -apEdge,
      1 / lenBot,
      slopeBotOut / lenBot,
      X_MIN_CM,
      rayMaxX,
      Y_MIN_CM,
      Y_MAX_CM
    );
    if (hitBot) {
      pBotEnd = toWorld(hitBot.x, hitBot.y, new THREE.Vector3());
      state.bundleBotOut.visible = true;
      state.bundleBotOut.setEndpoints(pBotLens, pBotEnd);
    } else {
      state.bundleBotOut.visible = false;
    }

    // Extra subtle lower-half ray at y = -0.5 * apEdge when top half is covered
    // so students clearly see multiple lower-half rays converging/diverging to form the complete 'F'
    if (coverHalfLens) {
      const yMidBot = -0.5 * apEdge;
      const pMidBotLens = toWorld(0, yMidBot, new THREE.Vector3());
      state.bundleMidBotIn.visible = true;
      state.bundleMidBotIn.setEndpoints(pObjTip, pMidBotLens);
      const slopeMidBotOut = (yMidBot - ho) / u - yMidBot / f;
      const lenMidBot = Math.hypot(1, slopeMidBotOut);
      const hitMidBot = clipRayToBox(
        0,
        yMidBot,
        1 / lenMidBot,
        slopeMidBotOut / lenMidBot,
        X_MIN_CM,
        rayMaxX,
        Y_MIN_CM,
        Y_MAX_CM
      );
      if (hitMidBot) {
        state.bundleMidBotOut.visible = true;
        state.bundleMidBotOut.setEndpoints(pMidBotLens, toWorld(hitMidBot.x, hitMidBot.y, _tmpC));
      } else {
        state.bundleMidBotOut.visible = false;
      }
      if (isVirtual) {
        const backMid = clampTargetToBox(0, yMidBot, v, hi, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        state.bundleMidBotVirt.visible = true;
        state.bundleMidBotVirt.setEndpoints(pMidBotLens, toWorld(backMid.x, backMid.y, _tmpD));
      } else {
        state.bundleMidBotVirt.visible = false;
      }
    } else {
      state.bundleMidBotIn.visible = false;
      state.bundleMidBotOut.visible = false;
      state.bundleMidBotVirt.visible = false;
    }

    // Translucent transmitted cone ribbon from open aperture toward image tip / viewing screen
    const openUpperLens = coverHalfLens ? pCenter : pTopLens;
    const openUpperEnd = coverHalfLens
      ? hit2
        ? toWorld(hit2.x, hit2.y, new THREE.Vector3())
        : null
      : pTopEnd;

    const coneColor = isAtInfinity ? 0xfbbf24 : isReal ? COLORS.realImage : COLORS.virtualImage;
    const coneOpacity = clamp(0.025 + 0.09 * visualGain, 0.02, 0.12);
    state.transmittedCone.material.color.set(coneColor);
    state.transmittedCone.setOpacity(coneOpacity);
    state.transmittedConePost.material.color.set(coneColor);
    state.transmittedConePost.setOpacity(coneOpacity * 0.78);
    state.transmittedConePost.visible = false;

    if (isRealFinite && v <= rayMaxX && Math.abs(hi) <= Y_MAX_CM + 1.5) {
      const pImgTip = toWorld(v, hi, _tmpC);
      state.transmittedCone.setTriangle(openUpperLens, pBotLens, pImgTip, -0.025);
      // When viewing screen sits BEHIND v, show the diverging post-focus cone spreading onto the screen!
      if (showScreen && screenX > v + 0.15 && openUpperEnd && pBotEnd) {
        state.transmittedConePost.setTriangle(pImgTip, openUpperEnd, pBotEnd, -0.025);
      }
    } else if (openUpperEnd && pBotEnd) {
      state.transmittedCone.setQuad(openUpperLens, pBotLens, openUpperEnd, pBotEnd, -0.025);
    } else {
      state.transmittedCone.visible = false;
    }

    // Faint virtual backward extensions of the open aperture-edge rays
    if (isVirtual) {
      if (!coverHalfLens) {
        const backTop = clampTargetToBox(0, apEdge, v, hi, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        state.bundleTopVirt.visible = true;
        state.bundleTopVirt.setEndpoints(pTopLens, toWorld(backTop.x, backTop.y, _tmpC));
      }
      const backBot = clampTargetToBox(0, -apEdge, v, hi, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
      state.bundleBotVirt.visible = true;
      state.bundleBotVirt.setEndpoints(pBotLens, toWorld(backBot.x, backBot.y, _tmpD));
    } else {
      state.bundleTopVirt.visible = false;
      state.bundleBotVirt.visible = false;
    }

    // Dynamically adjust thin-lens principal plane dashed height to span active ray hits
    state.principalPlane.setEndpoints(
      _tmpA.set(0, Math.max(0.1, minHitYWorld - 0.55), 0),
      _tmpB.set(0, Math.min(6.4, maxHitYWorld + 0.55), 0)
    );

    // 7. Image glowing 'F', convergence dot, and off-scale/infinity indicators
    state.realImageF.visible = false;
    state.virtualImageF.visible = false;
    state.labelRealImg.visible = false;
    state.labelVirtualImg.visible = false;
    state.convergeGroup.visible = false;
    state.dynamicStatusSprite.visible = false;

    let isOffBenchX = false;
    let isClippedY = false;

    if (isAtInfinity) {
      setDynamicSpriteText(state.dynamicStatusSprite, 'Image at ∞  (parallel rays)', {
        color: '#fde68a',
        bg: 'rgba(30, 22, 8, 0.9)',
        borderColor: 'rgba(251, 191, 36, 0.55)',
      });
      state.dynamicStatusSprite.visible = true;
      state.dynamicStatusSprite.position.set(6.2, AXIS_Y + 0.95, 0);
    } else {
      isOffBenchX = Math.abs(v) > BENCH_EDGE_CM;
      isClippedY = Math.abs(hi) > IMAGE_CLIP_Y_CM;

      if (isOffBenchX) {
        const sideSign = v > 0 ? 1 : -1;
        const txt = `${v > 0 ? 'I →' : '← I'}  v = ${v > 0 ? '+' : ''}${v.toFixed(1)} cm (off-scale)`;
        setDynamicSpriteText(state.dynamicStatusSprite, txt, {
          color: isReal ? '#fed7aa' : '#ddd6fe',
          bg: isReal ? 'rgba(42, 18, 6, 0.9)' : 'rgba(24, 14, 48, 0.9)',
          borderColor: isReal ? 'rgba(251, 146, 60, 0.55)' : 'rgba(167, 139, 250, 0.55)',
        });
        state.dynamicStatusSprite.visible = true;
        state.dynamicStatusSprite.position.set(sideSign * 6.8, AXIS_Y + (hi >= 0 ? 1.05 : -1.05), 0);
      } else {
        const drawH = isClippedY ? Math.sign(hi) * IMAGE_CLIP_Y_CM : hi;
        const tipYWorld = AXIS_Y + drawH * Y_SCALE;
        const labelOffset = hi >= 0 ? 0.36 : -0.36;

        // When movable viewing screen is ON for a real image:
        // - If screen sits in front of or right on v (screenX <= v + 0.55), hide the 3D floating
        //   realImageF so there is zero Z-fighting with the frosted screen's live projected 'F'.
        // - If screen sits behind v (screenX > v + 0.55), render realImageF softly in mid-air
        //   where the rays cross before diverging onto the screen.
        const hideFloatingRealF = showScreen && isReal && screenX <= v + 0.55;
        const aerialScreenGhost = showScreen && isReal && screenX > v + 0.55;

        if (!hideFloatingRealF) {
          const imgF = isReal ? state.realImageF : state.virtualImageF;
          const label = isReal ? state.labelRealImg : state.labelVirtualImg;
          imgF.setF(v, drawH, {
            brightness: relativeBrightness,
            visualGain: aerialScreenGhost ? visualGain * 0.42 : visualGain,
            clipped: isClippedY,
          });
          label.visible = true;
          label.position.set(v * X_SCALE, tipYWorld + labelOffset, 0);
        }

        const showConvergePoint =
          !isClippedY && (!showScreen || !isReal || screenX >= v - SHARP_FOCUS_TOL_CM);
        if (showConvergePoint) {
          state.convergeGroup.visible = true;
          state.convergeGroup.position.set(v * X_SCALE, tipYWorld, 0);
          state.focusConvergeDot.material.color.set(
            isSharpOnScreen && showScreen
              ? COLORS.sharpFocus
              : isReal
                ? COLORS.realImage
                : COLORS.virtualImage
          );
          state.focusConvergeHalo.material.color.set(
            isSharpOnScreen && showScreen
              ? COLORS.sharpFocus
              : isReal
                ? COLORS.realImage
                : COLORS.virtualImage
          );
          state.focusConvergeHalo.material.opacity = clamp(0.16 + 0.28 * visualGain, 0.12, 0.48);
        }

        if (isClippedY && !hideFloatingRealF) {
          setDynamicSpriteText(
            state.dynamicStatusSprite,
            `hᵢ = ${hi > 0 ? '+' : ''}${hi.toFixed(1)} cm (tall)`,
            {
              color: isReal ? '#fed7aa' : '#ddd6fe',
              bg: isReal ? 'rgba(42, 18, 6, 0.9)' : 'rgba(24, 14, 48, 0.9)',
              borderColor: isReal ? 'rgba(251, 146, 60, 0.55)' : 'rgba(167, 139, 250, 0.55)',
            }
          );
          state.dynamicStatusSprite.visible = true;
          state.dynamicStatusSprite.position.set(
            v * X_SCALE,
            tipYWorld + (hi >= 0 ? 0.72 : -0.72),
            0
          );
        }
      }
    }

    // 8. Live 2D Image Preview Window (220×170 canvas)
    if (typeof state.ui.setImagePreview === 'function') {
      let previewBadge = isAtInfinity
        ? 'Blur (∞)'
        : isReal
          ? 'Real · 180°'
          : 'Virtual · Upright';
      let previewTone = isAtInfinity ? 'warn' : isReal ? 'good' : 'info';
      const halfSuffix = coverHalfLens ? ' (½ lens)' : '';
      let previewCaption = isAtInfinity
        ? `At focal plane (u ≈ f) · Brightness: ${brightnessPct}%${halfSuffix}`
        : isReal
          ? `180° inverted on screen · Brightness: ${brightnessPct}%${halfSuffix}`
          : `Upright virtual image · Brightness: ${brightnessPct}%${halfSuffix}`;

      if (showScreen) {
        if (isAtInfinity) {
          previewBadge = 'Blur (∞)';
          previewTone = 'warn';
          previewCaption = `Screen x_s = ${screenX.toFixed(1)} cm · Parallel rays · Brightness: ${brightnessPct}%${halfSuffix}`;
        } else if (!isReal) {
          previewBadge = 'No Screen Focus';
          previewTone = 'info';
          previewCaption = `Virtual image cannot form on screen · Brightness: ${brightnessPct}%${halfSuffix}`;
        } else if (isSharpOnScreen) {
          previewBadge = 'Sharp Focus';
          previewTone = 'good';
          previewCaption = `Screen x_s = ${screenX.toFixed(1)} cm (≈ v) · Sharp! · Brightness: ${brightnessPct}%${halfSuffix}`;
        } else {
          previewBadge = 'Defocused';
          previewTone = 'warn';
          previewCaption = `Screen x_s = ${screenX.toFixed(1)} cm (Δx = ${screenDeltaX.toFixed(1)} cm) · Brightness: ${brightnessPct}%${halfSuffix}`;
        }
      }

      state.ui.setImagePreview({
        title: showScreen ? "Viewing Screen 'F' Image" : "Projected 'F' Image",
        badge: previewBadge,
        badgeTone: previewTone,
        caption: previewCaption,
        draw: (ctx, w, h) =>
          drawPreviewCanvas(ctx, w, h, {
            isAtInfinity,
            isReal,
            hi,
            ho,
            relativeBrightness,
            visualGain,
            brightnessPct,
            aperture,
            showScreen,
            coverHalfLens,
            blurPxPreview,
            isSharpOnScreen,
          }),
      });
    }

    // 9. High School Lab Graph (Mode 0: 1/v vs 1/u, Mode 1: v vs u)
    if (typeof state.ui.setGraph === 'function') {
      const invF = 1 / f;
      const invU = 1 / u;
      const invV = isAtInfinity ? 0 : 1 / v;

      // Mode 0 bounds ensuring both intercepts (1/f, 0) & (0, 1/f) and current point fit cleanly
      const xMin0 = isConvex ? -0.06 : Math.min(-0.6, invF * 1.35);
      const xMax0 = Math.max(0.6, invU * 1.15, isConvex ? invF * 1.38 : 0.45);
      const yAtMaxX = invF - xMax0;
      const yAtMinX = invF - xMin0;
      const yMin0 = Math.min(-0.5, yAtMaxX - 0.08, invV - 0.08);
      const yMax0 = Math.max(0.45, yAtMinX + 0.08, invV + 0.08);

      const linePts = [
        { x: xMin0, y: invF - xMin0 },
        { x: xMax0, y: invF - xMax0 },
      ];

      // Mode 1: hyperbolic curve v = f*u / (u - f) across u ∈ [1, 25]
      const hypPts = [];
      const steps = 160;
      for (let i = 0; i <= steps; i += 1) {
        const uu = 1 + (24 * i) / steps;
        const denom = uu - f;
        if (isConvex && Math.abs(denom) < 0.22) {
          hypPts.push({ x: uu, y: NaN });
          continue;
        }
        const vv = (f * uu) / denom;
        hypPts.push({ x: uu, y: Math.abs(vv) <= 36 ? vv : NaN });
      }

      const guidesMode1 = [
        {
          y: f,
          color: isConvex ? 'rgba(125, 211, 252, 0.55)' : 'rgba(196, 181, 253, 0.55)',
          dash: [4, 3],
          label: `v = ${f > 0 ? '+' : ''}${f.toFixed(1)}`,
        },
      ];
      if (isConvex) {
        guidesMode1.push({
          x: f,
          color: 'rgba(251, 191, 36, 0.7)',
          dash: [4, 3],
          label: `u = f (${f.toFixed(1)})`,
        });
      }

      state.ui.setGraph({
        modes: [
          {
            tabLabel: '1/v vs 1/u',
            title: '1/v vs 1/u (Linear Verification)',
            subtitle: `1/v = -1/u + 1/f · Slope = -1 · Intercepts = ${invF > 0 ? '+' : ''}${invF.toFixed(3)} cm⁻¹`,
            xLabel: '1/u (cm⁻¹)',
            yLabel: '1/v (cm⁻¹)',
            xMin: xMin0,
            xMax: xMax0,
            yMin: yMin0,
            yMax: yMax0,
            xTicks: 5,
            yTicks: 5,
            formatX: (val) => val.toFixed(2),
            formatY: (val) => val.toFixed(2),
            guides: [
              {
                x: invF,
                color: isConvex ? 'rgba(125, 211, 252, 0.45)' : 'rgba(196, 181, 253, 0.45)',
                dash: [3, 3],
                label: '1/f',
              },
              {
                y: invF,
                color: isConvex ? 'rgba(125, 211, 252, 0.45)' : 'rgba(196, 181, 253, 0.45)',
                dash: [3, 3],
                label: '1/f',
              },
            ],
            series: [
              {
                points: linePts,
                color: isConvex ? '#38bdf8' : '#a78bfa',
                width: 2.0,
              },
            ],
            currentPoint: {
              x: invU,
              y: invV,
              color: isAtInfinity ? '#fde047' : isReal ? '#fb923c' : '#a78bfa',
            },
            badgeText: `slope = -1.00 | 1/f = ${invF > 0 ? '+' : ''}${invF.toFixed(2)} cm⁻¹`,
          },
          {
            tabLabel: 'v vs u',
            title: 'v vs u (Hyperbolic Lens Curve)',
            subtitle: isConvex
              ? `v = fu/(u - f) · Asymptotes at u = ${f.toFixed(1)} cm, v = ${f.toFixed(1)} cm`
              : `v = fu/(u - f) · Always virtual (v < 0), asymptote v = ${f.toFixed(1)} cm`,
            xLabel: 'Object distance u (cm)',
            yLabel: 'Image distance v (cm)',
            xMin: 0,
            xMax: 26,
            yMin: -30,
            yMax: 30,
            xTicks: 5,
            yTicks: 6,
            formatX: (val) => val.toFixed(0),
            formatY: (val) => val.toFixed(0),
            guides: guidesMode1,
            series: [
              {
                points: hypPts,
                color: isConvex ? '#fb923c' : '#a78bfa',
                width: 2.0,
                breakOnJump: 18,
              },
            ],
            currentPoint:
              !isAtInfinity && Math.abs(v) <= 30
                ? { x: u, y: v, color: isReal ? '#fb923c' : '#a78bfa' }
                : null,
            badgeText: `f = ${f > 0 ? '+' : ''}${f.toFixed(1)} cm`,
          },
        ],
      });
    }

    // 10. HUD readout
    let note =
      'Only rays passing inside the open aperture transmit. Even if a principal ray is blocked by the iris/mount, aperture-edge rays still form the full (dimmer) F-image.';
    if (coverHalfLens && showScreen) {
      if (isRealFinite && isSharpOnScreen) {
        note = `Sharp complete 'F' focused on screen at x_s ≈ v! Covering the top half of the lens blocks upper rays (red ⊗) and dims the image to 50% brightness (${brightnessPct}%) — it does NOT cut off half the F.`;
      } else if (isRealFinite) {
        note = `Top half of lens covered (50% brightness, complete F). Slide or drag the viewing screen toward v = ${v.toFixed(1)} cm to eliminate circle-of-confusion blur!`;
      } else if (isVirtual) {
        note = `Virtual image cannot be focused on the viewing screen (rays diverge). Covering the top half dims the complete virtual 'F' to 50% brightness (${brightnessPct}%).`;
      } else {
        note = 'Object at focal plane (u ≈ f): parallel emerging rays cannot focus on the screen; covering top half halves transmitted light.';
      }
    } else if (coverHalfLens) {
      note = `Opaque card blocks all upper-half rays (y > 0, red ⊗), yet lower-half rays still form the COMPLETE 'F' image at 50% brightness (${brightnessPct}%) — covering half a lens never cuts off half the F!`;
    } else if (showScreen) {
      if (isAtInfinity) {
        note = 'Object sits at the focal plane (u ≈ f): parallel emerging rays cannot focus on the viewing screen at any finite position.';
      } else if (isVirtual) {
        note = 'Virtual image (v < 0): emerging rays diverge, so no sharp image can be captured on the movable viewing screen.';
      } else if (isSharpOnScreen) {
        note = `Razor-sharp focus! Viewing screen x_s = ${screenX.toFixed(1)} cm matches v = ${v.toFixed(2)} cm (circle of confusion ≈ 0). Drag Object F or Screen along the bench to experiment!`;
      } else {
        note = `Screen at x_s = ${screenX.toFixed(1)} cm is ${screenDeltaX.toFixed(1)} cm from v = ${v.toFixed(2)} cm — rays spread into a circle of confusion. Slide or drag the screen to hunt for sharpest focus!`;
      }
    } else if (isAtInfinity) {
      note =
        'Object sits at the focal plane (u ≈ f): emerging rays are parallel, producing an unfocused blur at ∞.';
    } else if (blockedCount > 0) {
      note = `${blockedCount} principal ray${blockedCount > 1 ? 's' : ''} blocked by the iris/mount (red ⊗), yet the full image still forms via the open aperture at ${brightnessPct}% brightness!`;
    } else if (isOffBenchX) {
      note = `Image lies beyond the ±25 cm visual bench (v = ${v > 0 ? '+' : ''}${v.toFixed(1)} cm). Rays continue toward the exact intersection.`;
    } else if (isClippedY) {
      note = `Image height (hᵢ = ${hi > 0 ? '+' : ''}${hi.toFixed(1)} cm) exceeds vertical display bounds; F-image is clipped at ±${IMAGE_CLIP_Y_CM.toFixed(1)} cm.`;
    }

    const metrics = [
      {
        label: 'f',
        value: `${f > 0 ? '+' : ''}${f.toFixed(1)} cm`,
        tone: isConvex ? 'accent' : '',
      },
      {
        label: 'u',
        value: `${u.toFixed(1)} cm`,
      },
      {
        label: 'v',
        value: isAtInfinity ? '∞' : `${v > 0 ? '+' : ''}${v.toFixed(2)} cm`,
        tone: isAtInfinity ? 'amber' : isReal ? 'amber' : 'accent',
      },
      {
        label: 'M',
        value: isAtInfinity ? '∞' : `${M > 0 ? '+' : ''}${M.toFixed(2)}×`,
        tone: isAtInfinity ? 'amber' : '',
      },
      {
        label: 'hᵢ',
        value: isAtInfinity ? '∞' : `${hi > 0 ? '+' : ''}${hi.toFixed(2)} cm`,
        tone: isAtInfinity ? 'amber' : isReal ? 'amber' : 'accent',
      },
      {
        label: 'Aperture',
        value: coverHalfLens ? `${Math.round(aperture)}% (½ cov.)` : `${Math.round(aperture)}%`,
        tone: aperture < 60 || coverHalfLens ? 'amber' : 'accent',
      },
      {
        label: 'Brightness',
        value: `${brightnessPct}%`,
        tone: brightnessPct < 45 || coverHalfLens ? 'amber' : 'emerald',
      },
      {
        label: 'Image Type',
        value: isAtInfinity ? 'At ∞' : isReal ? 'Real' : 'Virtual',
        tone: isAtInfinity ? 'amber' : isReal ? 'emerald' : 'accent',
      },
    ];
    if (showScreen) {
      metrics.push({
        label: 'Screen x_s',
        value: isSharpOnScreen
          ? `${screenX.toFixed(1)} cm (Sharp)`
          : `${screenX.toFixed(1)} cm`,
        tone: isSharpOnScreen ? 'emerald' : 'amber',
      });
    }

    state.ui.setHUD({
      formulaLatex: '\\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v}, \\quad M = -\\frac{v}{u}',
      formulaText: '1/f = 1/u + 1/v,   M = -v/u',
      badge: {
        text: caseLabel,
        tone: isAtInfinity ? 'warn' : isReal ? 'good' : 'info',
      },
      metrics,
      note,
    });
  },

  getDragHandles() {
    if (!state || !state.objectDragMesh) return [];
    const handles = [
      {
        id: 'objectF',
        object: state.objectDragMesh,
        mesh: state.objectDragMesh,
        axis: 'x',
        plane: 'xy',
        cursor: 'ew-resize',
        label: 'Drag Object F',
      },
    ];
    if (state.showScreen && state.screenDragMesh) {
      handles.push({
        id: 'screen',
        object: state.screenDragMesh,
        mesh: state.screenDragMesh,
        axis: 'x',
        plane: 'xy',
        cursor: 'ew-resize',
        label: 'Drag Viewing Screen',
      });
    }
    return handles;
  },

  onDrag(id, worldPos) {
    if (!state || worldPos == null) return null;
    const xVal = typeof worldPos === 'number' ? worldPos : worldPos.x;
    if (!Number.isFinite(xVal)) return null;

    if (id === 'objectF') {
      const rawU = -xVal / X_SCALE;
      const nextU = clamp(Math.round(rawU * 10) / 10, 1.0, 25.0);
      if (state.ui && typeof state.ui.setParams === 'function') {
        state.ui.setParams({ u: nextU });
      }
      return { u: nextU };
    }

    if (id === 'screen' && state.showScreen) {
      const rawScreenX = xVal / X_SCALE;
      const nextScreenX = clamp(Math.round(rawScreenX * 5) / 5, SCREEN_MIN_CM, SCREEN_MAX_CM);
      if (state.ui && typeof state.ui.setParams === 'function') {
        state.ui.setParams({ screenX: nextScreenX });
      }
      return { screenX: nextScreenX };
    }

    return null;
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    disposeObject3D(state.root);
    state = null;
  },
};
