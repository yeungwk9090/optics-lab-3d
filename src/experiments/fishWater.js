import * as THREE from 'three';
import { BENCH_CONSTANTS } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  degToRad,
  disposeObject3D,
  radToDeg,
  snellRefract,
} from '../utils/opticsMath.js';

// ─── Tank & Optical Geometry Constants (XY Plane, z = 0) ─────────────
const TANK_LEFT = -5.2;
const TANK_RIGHT = 5.4;
const TANK_WIDTH = TANK_RIGHT - TANK_LEFT; // 10.6
const TANK_CENTER_X = (TANK_LEFT + TANK_RIGHT) / 2; // +0.1
const TANK_DEPTH_Z = 2.8;
const TANK_HALF_Z = TANK_DEPTH_Z / 2; // 1.4

const BASE_HEIGHT = 0.25;
const SAND_TOP_Y = 0.25;
const Y_SURF = 4.6;
const WATER_HEIGHT = Y_SURF - SAND_TOP_Y; // 4.35
const TANK_TOP_Y = 5.0; // Glass rim extends slightly above water surface
const WORLD_PER_M = 0.85; // 4.5 m max depth -> 3.825 world units -> y_fish = 0.775 (> 0.25 sand)
const X_FISH = -2.2;
const N_AIR = 1.0;

const RAY_HALF_SPREAD_DEG = 2.2;
const ARC_SEGMENTS = 28;
const WAVE_SEG_X = 72;
const WAVE_SEG_Z = 20;
const BUBBLE_COUNT = 20;

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M1.5 5.2C3 4 4.5 4 6 5.2C7.5 6.4 9 6.4 10.5 5.2C12 4 13.5 4 15 5.2C15.8 5.8 16.2 5.9 16.5 5.8" stroke="#38bdf8" />
  <path d="M4.2 12.1C5.8 9.9 8.8 9.7 11.2 11.9C8.8 14.1 5.8 13.9 4.2 12.1Z" fill="rgba(251, 146, 60, 0.28)" stroke="#fb923c" />
  <path d="M11.1 11.9L13.8 10.1V13.7L11.1 11.9Z" fill="rgba(251, 146, 60, 0.22)" stroke="#fb923c" />
  <circle cx="6.6" cy="11.6" r="0.65" fill="currentColor" stroke="none" />
</svg>`;

const COLORS = Object.freeze({
  waterRay: 0x38bdf8,
  airRay: 0xfde047,
  secondRay: 0x7dd3fc,
  virtualExt: 0x22d3ee,
  tirRay: 0xfb7185,
  normal: 0x94a3b8,
  critCone: 0x67e8f9,
  realBracket: 0xfb923c,
  appBracket: 0x22d3ee,
  shiftLine: 0xfbbf24,
  arcWater: 0x38bdf8,
  arcAir: 0xfde047,
  arcCrit: 0x67e8f9,
  arcTir: 0xfb7185,
  fishBody: 0xff6b1a,
  fishBelly: 0xfed7aa,
  fishFin: 0xfb923c,
  ghostFish: 0x22d3ee,
  laserEmerald: 0x10b981,
  laserBright: 0x34d399,
  spearTraj: 0xfb7185,
  spearAmber: 0xf59e0b,
  missBracket: 0xfb7185,
});

// ─── Module Runtime State ────────────────────────────────────────────
let state = null;

// Reusable scratch vectors (avoid per-frame allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _normDown = new THREE.Vector3(0, -1, 0);
const _upY = new THREE.Vector3(0, 1, 0);

// ─── Math & Physics Helpers ──────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function deterministicRand(seedStart) {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/**
 * Shared analytical wave displacement used by both the 3D water surface shader
 * and the glowing front glass meniscus ribbon so they undulate in lockstep.
 */
function sampleWaterWaveY(x, z, elapsed) {
  return (
    Math.sin(x * 1.35 + elapsed * 2.05) * 0.022 +
    Math.sin(x * 2.45 - z * 1.65 - elapsed * 2.7) * 0.011 +
    Math.cos(z * 2.35 + x * 0.6 - elapsed * 1.55) * 0.012 +
    Math.sin((x - z) * 3.2 + elapsed * 3.1) * 0.005
  );
}

/**
 * Exact analytic apparent depth & lateral shift along the caustic evolute
 * for a narrow bundle of rays around viewing angle thetaAirRad in air.
 *
 *   d' = d * (cos θ_air / cos θ_water)^3 / n
 *   Δx = d * tan θ_water * [1 - (cos θ_air / cos θ_water)^2]
 */
function analyticApparent(dMeters, thetaAirRad, nWater) {
  const n = Math.max(1.0, nWater);
  if (n <= 1.0005) {
    return {
      dApp: dMeters,
      dxShift: 0,
      thetaWater: thetaAirRad,
    };
  }
  const sinA = Math.sin(thetaAirRad);
  const cosA = Math.max(1e-4, Math.cos(thetaAirRad));
  const sinW = clamp(sinA / n, 0, 0.9999);
  const thetaW = Math.asin(sinW);
  const cosW = Math.max(1e-4, Math.cos(thetaW));
  const ratio = cosA / cosW;
  const dApp = dMeters * (ratio * ratio * ratio) / n;
  const dxShift = dMeters * Math.tan(thetaW) * (1 - ratio * ratio);
  return { dApp, dxShift, thetaWater: thetaW };
}

/**
 * 2D intersection of two backward ray extensions from (x1, Y_SURF) and (x2, Y_SURF)
 * heading downward with angles a1, a2 measured from the -Y normal toward -X.
 *
 * Line k: x(y) = xk - (Y_SURF - y) * tan(ak)
 */
function intersectBackwardExtensions(x1, a1Rad, x2, a2Rad) {
  const t1 = Math.tan(a1Rad);
  const t2 = Math.tan(a2Rad);
  const denom = t2 - t1;
  if (Math.abs(denom) < 1e-6) {
    return null;
  }
  const dAppWorld = (x2 - x1) / denom;
  const xApp = x1 - dAppWorld * t1;
  const yApp = Y_SURF - dAppWorld;
  return { xApp, yApp, dAppWorld };
}

/**
 * Clip a ray starting at (ox, oy) with unit direction (dx, dy) against a box region.
 */
function clipRayToBox(ox, oy, dx, dy, xMin, xMax, yMin, yMax, maxLen = 14) {
  let tBest = maxLen;
  if (dx > 1e-6) tBest = Math.min(tBest, (xMax - ox) / dx);
  else if (dx < -1e-6) tBest = Math.min(tBest, (xMin - ox) / dx);
  if (dy > 1e-6) tBest = Math.min(tBest, (yMax - oy) / dy);
  else if (dy < -1e-6) tBest = Math.min(tBest, (yMin - oy) / dy);
  tBest = Math.max(0.05, tBest);
  return { x: ox + dx * tBest, y: oy + dy * tBest, t: tBest };
}

// ─── Procedural Textures & Custom Shaders ────────────────────────────
function createGlowSpriteTexture(innerColor = '#ffffff', midColor = '#67e8f9', outerColor = 'rgba(14,165,233,0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, innerColor);
  grad.addColorStop(0.28, midColor);
  grad.addColorStop(0.65, outerColor);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSandTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Rich warm golden seabed sand gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#d8b478');
  grad.addColorStop(0.45, '#c59d60');
  grad.addColorStop(1.0, '#9e7844');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Sculpted organic underwater sand ripples
  for (let i = 0; i < 12; i += 1) {
    const ry = 12 + i * 21;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 240, 200, 0.28)' : 'rgba(94, 62, 28, 0.22)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 12) {
      const y = ry + Math.sin((x / w) * Math.PI * 6 + i * 0.95) * 4.5 + Math.cos((x / w) * Math.PI * 10 - i) * 1.8;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Fine mineral quartz & shell speckles
  const rand = deterministicRand(4219);
  for (let i = 0; i < 2400; i += 1) {
    const px = rand() * w;
    const py = rand() * h;
    const r = 0.6 + rand() * 1.8;
    const pick = rand();
    ctx.fillStyle =
      pick > 0.62
        ? 'rgba(255, 247, 218, 0.34)'
        : pick > 0.28
          ? 'rgba(130, 92, 46, 0.24)'
          : 'rgba(68, 46, 22, 0.26)';
    ctx.fillRect(px, py, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 1.0);
  return tex;
}

/**
 * Procedural vibrant tropical clownfish / koi body texture mapped onto our LatheGeometry body.
 * V maps along the body length: v = 0 at tail peduncle (-X), v = 1 at snout tip (+X).
 * U maps around the body circumference (dorsal / flanks / belly).
 */
function createClownfishBodyTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Vertical (y = 0 is top of canvas = v = 1 snout; y = h is v = 0 tail)
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.0, '#ff6814'); // Vibrant warm tangerine nose
  baseGrad.addColorStop(0.35, '#ff771c');
  baseGrad.addColorStop(0.75, '#f97316');
  baseGrad.addColorStop(1.0, '#ea580c');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dorsal rich tangerine darkening (u = 0.5 -> +Y top) and warm pearlescent belly (u = 0, 1 -> -Y bottom)
  const dorsalBelly = ctx.createLinearGradient(0, 0, w, 0);
  dorsalBelly.addColorStop(0.0, 'rgba(255, 232, 184, 0.42)');
  dorsalBelly.addColorStop(0.25, 'rgba(255, 210, 140, 0.18)');
  dorsalBelly.addColorStop(0.5, 'rgba(180, 48, 8, 0.28)');
  dorsalBelly.addColorStop(0.75, 'rgba(255, 210, 140, 0.18)');
  dorsalBelly.addColorStop(1.0, 'rgba(255, 232, 184, 0.42)');
  ctx.fillStyle = dorsalBelly;
  ctx.fillRect(0, 0, w, h);

  // Subtle iridescent fish-scale diamond shimmer
  ctx.strokeStyle = 'rgba(255, 236, 200, 0.14)';
  ctx.lineWidth = 1.2;
  for (let row = 0; row < 28; row += 1) {
    const sy = row * 19;
    const xOff = (row % 2) * 14;
    for (let col = -1; col < 20; col += 1) {
      ctx.beginPath();
      ctx.arc(col * 28 + xOff, sy, 12, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
  }

  // Helper for crisp clownfish pearlescent-white stripe with dark charcoal-navy edge border
  const drawStripe = (yCenter, bandHeight, waveAmp = 10) => {
    const drawBand = (fillStyle, extraH) => {
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) {
        const t = (x / w) * Math.PI * 2;
        const dy = Math.cos(t) * waveAmp;
        const y = yCenter - bandHeight / 2 - extraH + dy;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let x = w; x >= 0; x -= 8) {
        const t = (x / w) * Math.PI * 2;
        const dy = Math.cos(t) * waveAmp;
        const y = yCenter + bandHeight / 2 + extraH + dy;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Dark obsidian-charcoal border (signature clownfish contrast!)
    drawBand('#1c1917', 7.5);
    // Warm pearl glow inner border
    drawBand('#fff7ed', 0);
    // Soft pearl sheen highlight along stripe center
    drawBand('rgba(224, 242, 254, 0.35)', -bandHeight * 0.28);
  };

  // 1. Head collar stripe (behind eye, near v ~ 0.72 -> y ~ 0.28*h)
  drawStripe(h * 0.29, 44, 11);
  // 2. Iconic wide mid-body saddle stripe (near v ~ 0.45 -> y ~ 0.55*h)
  drawStripe(h * 0.54, 62, 16);
  // 3. Narrow tail-peduncle stripe (near v ~ 0.15 -> y ~ 0.85*h)
  drawStripe(h * 0.84, 30, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Translucent warm tangerine fin texture with delicate dark-tipped edge & fin rays.
 */
function createFishFinTexture() {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Horizontal gradient: x = 0 base attached to body -> x = w outer trailing edge
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(249, 115, 22, 0.94)');
  grad.addColorStop(0.62, 'rgba(251, 146, 60, 0.82)');
  grad.addColorStop(0.84, 'rgba(255, 237, 213, 0.88)');
  grad.addColorStop(0.92, 'rgba(28, 25, 23, 0.88)');
  grad.addColorStop(1.0, 'rgba(28, 25, 23, 0.65)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle fanning fin striations
  ctx.strokeStyle = 'rgba(255, 247, 237, 0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i += 1) {
    const y = (i + 0.5) * (h / 16);
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5 + (y - h * 0.5) * 0.28);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Detailed procedural vibrant sky-blue iris texture for the 3D Observer Eye.
 */
function createIrisTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const base = ctx.createRadialGradient(c, c, c * 0.18, c, c, c);
  base.addColorStop(0.0, '#070b14');
  base.addColorStop(0.36, '#070b14');
  base.addColorStop(0.41, '#fbbf24'); // subtle warm golden collarette
  base.addColorStop(0.49, '#38bdf8');
  base.addColorStop(0.78, '#0284c7');
  base.addColorStop(0.92, '#0c4a6e'); // dark limbal ring
  base.addColorStop(1.0, '#082f49');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  // Radial iris stroma fibers
  const rand = deterministicRand(9012);
  for (let i = 0; i < 96; i += 1) {
    const ang = (i / 96) * Math.PI * 2 + (rand() - 0.5) * 0.04;
    const r0 = c * (0.4 + rand() * 0.08);
    const r1 = c * (0.82 + rand() * 0.12);
    ctx.strokeStyle =
      i % 3 === 0
        ? 'rgba(186, 230, 253, 0.42)'
        : i % 3 === 1
          ? 'rgba(56, 189, 248, 0.36)'
          : 'rgba(12, 74, 110, 0.42)';
    ctx.lineWidth = 1.2 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * r0, c + Math.sin(ang) * r0);
    ctx.lineTo(c + Math.cos(ang) * r1, c + Math.sin(ang) * r1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Custom GLSL animated underwater caustics + sunlit golden sand seabed shader.
 * Projects shimmering interlocking aqua-gold caustic webs onto the sculpted sand floor.
 */
function createCausticSeabedMaterial(sandTex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSandMap: { value: sandTex },
      uTime: { value: 0 },
      uCausticStrength: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D uSandMap;
      uniform float uTime;
      uniform float uCausticStrength;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      // Dual-layer domain-warped interference web producing realistic bright caustic filaments
      float causticLayer(vec2 p, float t) {
        vec2 i = p;
        float c = 0.0;
        float inten = 0.065;
        for (int n = 0; n < 4; n++) {
          float fn = float(n) + 1.0;
          float time = t * (1.0 - 0.35 / fn);
          i = p + vec2(
            cos(time - i.x) + sin(time + i.y),
            sin(time - i.y) + cos(time + i.x)
          );
          float denom = max(0.08, length(vec2(
            p.x / (sin(i.x + time) / inten),
            p.y / (cos(i.y + time) / inten)
          )));
          c += 1.0 / denom;
        }
        c /= 4.0;
        c = 1.17 - pow(max(c, 0.0), 1.38);
        return pow(clamp(abs(c), 0.0, 1.0), 6.2);
      }

      void main() {
        vec2 sandUv = vec2(vUv.x * 2.4, vUv.y * 1.0);
        vec3 baseSand = texture2D(uSandMap, sandUv).rgb;

        // Soft overhead aquarium sunlight + cool teal underwater fill
        vec3 sunDir = normalize(vec3(0.18, 0.94, 0.28));
        float ndl = max(0.25, dot(normalize(vWorldNormal), sunDir));
        vec3 litSand = baseSand * (0.62 + 0.56 * ndl);
        // Subtle turquoise water absorption tint
        litSand = mix(litSand, litSand * vec3(0.68, 0.92, 1.0), 0.34);

        // Chromatically dispersed animated caustic web across seabed world coordinates
        vec2 cp = vWorldPos.xz * 1.12;
        float t = uTime * 0.58;
        float cR = causticLayer(cp + vec2(0.03, 0.01), t);
        float cG = causticLayer(cp, t);
        float cB = causticLayer(cp - vec2(0.03, 0.015), t);
        // Secondary slower cross-drifting caustic lattice for organic shimmer
        float c2 = causticLayer(cp * 0.72 + vec2(2.4, -1.3), -t * 0.74);

        vec3 causticWeb = vec3(
          cR * 0.95 + c2 * 0.55,
          cG * 1.18 + c2 * 0.75,
          cB * 1.12 + c2 * 0.85
        );
        // Aqua-gold sunlit caustic tint
        vec3 causticColor = causticWeb * vec3(0.76, 0.98, 0.96) * 0.92 + vec3(cG * 0.34, cG * 0.26, 0.05);

        // Soft spotlight concentration toward center of aquarium
        float edgeX = smoothstep(5.35, 3.6, abs(vWorldPos.x - 0.1));
        float edgeZ = smoothstep(1.42, 0.65, abs(vWorldPos.z));
        float poolMask = 0.52 + 0.48 * edgeX * edgeZ;

        vec3 finalCol = litSand + causticColor * uCausticStrength * poolMask;
        // Subtle front-glass edge shadow framing
        float borderShade = smoothstep(1.42, 1.18, abs(vWorldPos.z));
        finalCol *= (0.76 + 0.24 * borderShade);

        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL underwater pebble/rock material with sunlit top-facing animated caustic shimmer.
 */
function createCausticRockMaterial(baseHex, roughnessTint = 0.22) {
  const baseCol = new THREE.Color(baseHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uBaseColor: { value: baseCol },
      uTime: { value: 0 },
      uCausticStrength: { value: 1.0 },
      uSpecPower: { value: roughnessTint },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform float uTime;
      uniform float uCausticStrength;
      uniform float uSpecPower;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(vec3(0.22, 0.92, 0.32));
        float diff = max(0.0, dot(N, L));
        vec3 H = normalize(L + V);
        float spec = pow(max(0.0, dot(N, H)), 24.0) * uSpecPower;

        // Subtle animated caustic shimmer dancing on upward-facing rock surfaces
        vec2 p = vWorldPos.xz * 2.4;
        float w1 = sin(p.x * 1.9 + uTime * 1.3 + sin(p.y * 2.1 - uTime * 0.9));
        float w2 = cos(p.y * 2.2 - uTime * 1.1 + cos(p.x * 1.7 + uTime * 1.2));
        float caust = pow(clamp(0.5 + 0.5 * w1 * w2, 0.0, 1.0), 4.0);
        float upMask = smoothstep(0.15, 0.85, N.y);

        vec3 ambient = uBaseColor * vec3(0.24, 0.38, 0.46);
        vec3 lit = ambient + uBaseColor * diff * vec3(0.86, 0.98, 1.0) + vec3(0.65, 0.95, 1.0) * spec;
        lit += vec3(0.42, 0.92, 0.96) * caust * upMask * 0.45 * uCausticStrength;
        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

/**
 * Custom GLSL animated 3D water surface with overlapping waves, analytic wave normals,
 * Fresnel sky/aqua reflections, and sparkling overhead specular highlights.
 */
function createWaterSurfaceMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.42 },
      uSnellMode: { value: 0.0 },
    },
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying vec2 vUv;

      float waveHeight(float x, float z, float t) {
        return sin(x * 1.35 + t * 2.05) * 0.022
             + sin(x * 2.45 - z * 1.65 - t * 2.7) * 0.011
             + cos(z * 2.35 + x * 0.6 - t * 1.55) * 0.012
             + sin((x - z) * 3.2 + t * 3.1) * 0.005;
      }

      void main() {
        vUv = uv;
        vec3 pos = position;
        vec4 baseWorld = modelMatrix * vec4(pos, 1.0);
        float wx = baseWorld.x;
        float wz = baseWorld.z;
        float h = waveHeight(wx, wz, uTime);
        pos.y += h;

        // Analytic-style finite difference normal for crisp wave shimmer
        float eps = 0.04;
        float hx = waveHeight(wx + eps, wz, uTime) - waveHeight(wx - eps, wz, uTime);
        float hz = waveHeight(wx, wz + eps, uTime) - waveHeight(wx, wz - eps, uTime);
        vWaveNormal = normalize(vec3(-hx / (2.0 * eps), 1.0, -hz / (2.0 * eps)));

        vec4 wp = modelMatrix * vec4(pos, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSnellMode;
      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vWaveNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Realistic water Fresnel reflection (grazing angles shine sky-cyan/silver)
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.8);

        // Two overhead aquarium lights creating sparkling wave-crest glints
        vec3 L1 = normalize(vec3(0.32, 0.90, 0.30));
        vec3 L2 = normalize(vec3(-0.38, 0.85, 0.36));
        float spec1 = pow(max(0.0, dot(N, normalize(L1 + V))), 64.0);
        float spec2 = pow(max(0.0, dot(N, normalize(L2 + V))), 36.0);

        // Fine capillary ripple sparkle
        float ripple = sin(vWorldPos.x * 5.2 + vWorldPos.z * 3.1 + uTime * 2.4) * 0.5 + 0.5;
        float shimmer = pow(ripple, 5.0) * 0.28;

        vec3 deepAqua = vec3(0.04, 0.52, 0.78);
        vec3 skyAqua = vec3(0.58, 0.93, 1.0);
        vec3 col = mix(deepAqua, skyAqua, clamp(fresnel * 1.15 + 0.22, 0.0, 1.0));
        col += vec3(0.95, 0.99, 1.0) * (spec1 * 1.15 + spec2 * 0.45 + shimmer);

        // Bright capillary meniscus edge glow where water kisses the crystal glass walls
        float wallEdge = max(
          smoothstep(0.45, 0.50, abs(vUv.x - 0.5)),
          smoothstep(0.43, 0.50, abs(vUv.y - 0.5))
        );
        col += vec3(0.52, 0.95, 1.0) * wallEdge * 0.55;

        float baseAlpha = uOpacity * (0.65 + 0.55 * fresnel + wallEdge * 0.35 + spec1 * 0.45);
        // Slightly reduce base water surface opacity when Snell's Window portal overlay is active
        baseAlpha *= mix(1.0, 0.42, uSnellMode);

        gl_FragColor = vec4(col, clamp(baseAlpha, 0.06, 0.88));
      }
    `,
  });
}

/**
 * Rich translucent deep-aquarium vertical gradient backdrop shader behind the back glass.
 */
function createAquaBackdropMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uTintStrength: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uTintStrength;
      varying vec2 vUv;

      void main() {
        // Rich ocean depth gradient: sunlit turquoise near surface -> jewel sapphire-teal at bottom
        vec3 abyss = vec3(0.015, 0.11, 0.21);
        vec3 midOcean = vec3(0.03, 0.27, 0.44);
        vec3 sunlitTop = vec3(0.08, 0.52, 0.72);
        vec3 col = mix(abyss, midOcean, smoothstep(0.0, 0.58, vUv.y));
        col = mix(col, sunlitTop, smoothstep(0.52, 1.0, vUv.y));

        // Subtle overhead sunlit dome bloom in center-top
        float centerGlow = exp(-pow((vUv.x - 0.48) * 2.2, 2.0)) * smoothstep(0.18, 1.0, vUv.y);
        col += vec3(0.09, 0.34, 0.44) * centerGlow;

        // Soft undulating underwater caustic shimmer bands high on back glass
        float waveBand = sin(vUv.x * 16.0 + uTime * 1.4) * sin(vUv.x * 9.0 - uTime * 0.9);
        col += vec3(0.18, 0.58, 0.74) * max(0.0, waveBand) * smoothstep(0.55, 0.98, vUv.y) * 0.18;

        float alpha = (0.20 + 0.34 * uTintStrength) * (0.78 + 0.22 * smoothstep(0.0, 0.8, vUv.y));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Soft volumetric underwater god-ray (sunlight shaft) shader.
 */
function createGodRayMaterial(phase = 0) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uIntensity: { value: 0.14 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPhase;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        // Soft bell curve across shaft width, tapering smoothly downward from water surface (vUv.y = 1)
        float horiz = exp(-pow((vUv.x - 0.5) * 3.1, 2.0));
        float vertFade = pow(clamp(vUv.y, 0.0, 1.0), 1.45) * smoothstep(1.0, 0.90, vUv.y);

        // Internal silky shimmer streaks reacting to surface ripples
        float streak1 = 0.65 + 0.35 * sin(vUv.x * 12.0 + uTime * 1.35 + uPhase);
        float streak2 = 0.75 + 0.25 * cos(vUv.x * 20.0 - uTime * 0.95 + uPhase * 1.7);
        float pulse = 0.82 + 0.18 * sin(uTime * 0.85 + uPhase);

        vec3 rayCol = mix(vec3(0.32, 0.84, 0.98), vec3(0.92, 0.99, 0.90), vUv.y * 0.65);
        float alpha = horiz * vertFade * streak1 * streak2 * pulse * uIntensity;
        gl_FragColor = vec4(rayCol, alpha);
      }
    `,
  });
}

/**
 * Translucent glowing glass-like underwater air bubble Fresnel shader.
 */
function createBubbleMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uOpacity: { value: 0.75 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);
        vec3 L = normalize(vec3(0.35, 0.85, 0.45));
        float spec = pow(max(0.0, dot(N, normalize(L + V))), 32.0);
        vec3 col = mix(vec3(0.45, 0.90, 1.0), vec3(0.95, 1.0, 1.0), fresnel * 0.75 + spec);
        float alpha = clamp((0.12 + fresnel * 0.78 + spec * 0.9) * uOpacity, 0.0, 0.95);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Ethereal holographic aqua-cyan Fresnel shader for the Virtual Apparent Fish.
 */
function createHologramFishMaterial(isFin = false) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: isFin ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uBaseOpacity: { value: isFin ? 0.34 : 0.44 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uBaseOpacity;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.1);

        // Subtle ethereal holographic scan shimmer
        float scan = 0.88 + 0.12 * sin(vLocalPos.y * 36.0 - uTime * 3.8);
        float pulse = 0.92 + 0.08 * sin(uTime * 2.4);

        vec3 coreCol = vec3(0.05, 0.68, 0.86);
        vec3 rimCol = vec3(0.68, 0.98, 1.0);
        vec3 col = mix(coreCol, rimCol, clamp(fresnel * 1.25, 0.0, 1.0)) * scan * pulse;

        // Crisp glowing rim with airy see-through interior so ray intersections shine cleanly
        float alpha = clamp(uBaseOpacity * (0.36 + 1.25 * fresnel) * scan, 0.12, 0.90);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Radiant overhead Snell's Window sky portal inside ±θ_c + gleaming liquid-silver
 * Total Internal Reflection mirror sheen outside ±θ_c!
 */
function createSnellPortalSurfaceMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWinCenterX: { value: X_FISH },
      uWinRx: { value: 2.5 },
      uWinRz: { value: 1.3 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWinCenterX;
      uniform float uWinRx;
      uniform float uWinRz;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec2 rel = vec2(
          (vWorldPos.x - uWinCenterX) / max(0.08, uWinRx),
          vWorldPos.z / max(0.08, uWinRz)
        );
        float r = length(rel);

        // 1. Inside ±θ_c: Radiant bright sky-blue Snell's Window overhead portal
        float insideMask = 1.0 - smoothstep(0.955, 1.015, r);
        // Sunlit zenith -> cerulean sky -> glowing cyan horizon rim
        vec3 zenithCol = vec3(0.94, 0.99, 1.0);
        vec3 midSky = vec3(0.32, 0.80, 0.99);
        vec3 horizonSky = vec3(0.06, 0.56, 0.88);
        vec3 skyCol = mix(zenithCol, midSky, smoothstep(0.0, 0.62, r));
        skyCol = mix(skyCol, horizonSky, smoothstep(0.55, 0.96, r));

        // Gentle animated sky cloud & ripple luminosity inside portal
        float cloud = 0.5 + 0.5 * sin(rel.x * 5.2 + uTime * 1.1) * cos(rel.y * 4.4 - uTime * 0.85);
        skyCol += vec3(0.18, 0.24, 0.28) * cloud * (1.0 - r * 0.6);

        // Glowing critical-angle boundary ring with delicate prismatic spectral glint
        float rimBand = exp(-pow((r - 0.985) * 28.0, 2.0));
        float prismOuter = exp(-pow((r - 1.015) * 32.0, 2.0));
        vec3 rimGlow = vec3(0.65, 0.98, 1.0) * rimBand * 1.35 + vec3(1.0, 0.86, 0.52) * prismOuter * 0.45;

        // 2. Outside ±θ_c: Gleaming liquid-silver TIR mirror underside sheen!
        float outsideMask = smoothstep(0.995, 1.05, r);
        float mr1 = sin(vWorldPos.x * 2.9 + vWorldPos.z * 2.1 + uTime * 2.2);
        float mr2 = cos(vWorldPos.x * 4.3 - vWorldPos.z * 3.4 - uTime * 1.85);
        float mirrorWave = 0.5 + 0.5 * (mr1 * 0.58 + mr2 * 0.42);
        float glint = pow(mirrorWave, 3.2);

        vec3 darkMirror = vec3(0.10, 0.20, 0.32);
        vec3 silverSheen = vec3(0.76, 0.86, 0.95);
        vec3 chromeFlash = vec3(0.95, 0.98, 1.0);
        vec3 tirCol = mix(darkMirror, silverSheen, 0.42 + 0.45 * mirrorWave) + chromeFlash * glint * 0.55;

        // Subtle rose-silver sheen right outside the critical rim for visual clarity
        tirCol += vec3(0.32, 0.16, 0.24) * exp(-max(0.0, r - 1.0) * 3.2) * 0.35;

        vec3 col = skyCol * insideMask + tirCol * outsideMask + rimGlow;
        float alpha = clamp(insideMask * 0.54 + outsideMask * (0.44 + glint * 0.24) + rimBand * 0.92, 0.0, 0.95);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Soft glowing radial floor reflection disc under the studio plinth.
 */
function createStudioGlowPlaneMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(vec2(p.x * 0.88, p.y * 1.15));
        float glow = exp(-d * d * 3.1) * 0.26;
        float ring = exp(-pow((d - 0.58) * 5.0, 2.0)) * 0.12;
        float breathe = 0.92 + 0.08 * sin(uTime * 1.4);
        vec3 col = mix(vec3(0.04, 0.62, 0.88), vec3(0.28, 0.92, 0.98), ring * 3.0);
        gl_FragColor = vec4(col, (glow + ring) * breathe);
      }
    `,
  });
}

// ─── Aquarium Showcase & Living Underwater Builders ──────────────────
function buildWaterTank() {
  const tankGroup = new THREE.Group();
  tankGroup.name = 'cutawayWaterTank';
  const customShaderMats = [];
  const extraTextures = [];

  // Dedicated museum aquarium lighting (disposed cleanly when experiment exits)
  const aquaKeyLight = new THREE.PointLight(0xd8f6ff, 16, 22, 1.4);
  aquaKeyLight.position.set(TANK_CENTER_X - 0.8, Y_SURF + 2.4, 2.2);
  tankGroup.add(aquaKeyLight);

  const aquaFillLight = new THREE.PointLight(0x22d3ee, 8, 16, 1.6);
  aquaFillLight.position.set(TANK_CENTER_X + 1.8, 2.3, 1.9);
  tankGroup.add(aquaFillLight);

  const plinthUnderLight = new THREE.PointLight(0x06b6d4, 5.5, 11, 1.7);
  plinthUnderLight.position.set(TANK_CENTER_X, -0.32, 1.6);
  tankGroup.add(plinthUnderLight);

  // ── 1. Modern Dark Anodized / Slate Museum Studio Plinth ───────────
  const slateMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.42,
    metalness: 0.68,
  });
  const anodizedTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.26,
    metalness: 0.86,
  });
  const ledCyanMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    toneMapped: false,
  });

  // Subtle dark slate circular museum studio stage disc beneath plinth
  const stageMat = new THREE.MeshStandardMaterial({
    color: 0x071222,
    roughness: 0.55,
    metalness: 0.35,
    transparent: true,
    opacity: 0.92,
  });
  const studioStage = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 9.2, 0.08, 64), stageMat);
  studioStage.position.set(TANK_CENTER_X, -0.74, 0);
  studioStage.receiveShadow = true;
  tankGroup.add(studioStage);

  // Soft additive cyan reflection pool on the studio stage around plinth
  const underglowPlaneMat = createStudioGlowPlaneMaterial();
  customShaderMats.push(underglowPlaneMat);
  const underglowPool = new THREE.Mesh(new THREE.PlaneGeometry(TANK_WIDTH + 5.6, TANK_DEPTH_Z + 4.8), underglowPlaneMat);
  underglowPool.rotation.x = -Math.PI / 2;
  underglowPool.position.set(TANK_CENTER_X, -0.695, 0);
  tankGroup.add(underglowPool);

  // Lower architectural plinth block (sits solidly on studio stage)
  const lowerPlinth = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + 0.84, 0.58, TANK_DEPTH_Z + 0.84),
    slateMat
  );
  lowerPlinth.position.set(TANK_CENTER_X, -0.41, 0);
  lowerPlinth.receiveShadow = true;
  lowerPlinth.castShadow = true;
  tankGroup.add(lowerPlinth);

  // Recessed shadow-gap LED underglow core between lower plinth & upper cradle
  const ledStrip = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + 0.44, 0.055, TANK_DEPTH_Z + 0.44),
    ledCyanMat
  );
  ledStrip.position.set(TANK_CENTER_X, -0.095, 0);
  tankGroup.add(ledStrip);

  // Soft halo lip around LED strip
  const ledGlowStrip = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + 0.62, 0.09, TANK_DEPTH_Z + 0.62),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  ledGlowStrip.position.set(TANK_CENTER_X, -0.095, 0);
  tankGroup.add(ledGlowStrip);

  // Upper anodized bezel cradle holding the frameless aquarium cleanly (top at y = BASE_HEIGHT = 0.25)
  const upperCradle = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + 0.36, BASE_HEIGHT + 0.07, TANK_DEPTH_Z + 0.36),
    anodizedTrimMat
  );
  upperCradle.position.set(TANK_CENTER_X, BASE_HEIGHT - (BASE_HEIGHT + 0.07) / 2, 0);
  upperCradle.receiveShadow = true;
  upperCradle.castShadow = true;
  tankGroup.add(upperCradle);

  // Crisp subtle cyan hairline bevel trim along the plinth shoulder
  const plinthEdge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK_WIDTH + 0.37, BASE_HEIGHT + 0.075, TANK_DEPTH_Z + 0.37)),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.38 })
  );
  plinthEdge.position.copy(upperCradle.position);
  tankGroup.add(plinthEdge);

  // ── 2. Sculpted Rippled Golden Sandy Seabed with Live Animated Caustics ─
  const sandTex = createSandTexture();
  extraTextures.push(sandTex);
  const causticSandMat = createCausticSeabedMaterial(sandTex);
  customShaderMats.push(causticSandMat);

  // Top sculpted sand dune plane
  const sandGeom = new THREE.PlaneGeometry(TANK_WIDTH - 0.1, TANK_DEPTH_Z - 0.1, 68, 20);
  sandGeom.rotateX(-Math.PI / 2);
  const sPos = sandGeom.attributes.position;
  for (let i = 0; i < sPos.count; i += 1) {
    const sx = sPos.getX(i);
    const sz = sPos.getZ(i);
    // Gentle organic seabed ripples (clamped small so fish at max 4.5m depth stays well above)
    const dune =
      Math.sin(sx * 1.15 + 0.4) * 0.028 +
      Math.cos(sx * 2.35 - sz * 1.45) * 0.015 +
      Math.sin(sz * 2.1 + sx * 0.7) * 0.014;
    // Slightly higher toward back corners for lush museum aquascaping depth
    const backSlope = clamp((-sz / TANK_HALF_Z) * 0.045, -0.01, 0.055);
    sPos.setY(i, dune + backSlope);
  }
  sandGeom.computeVertexNormals();
  const sandTopMesh = new THREE.Mesh(sandGeom, causticSandMat);
  sandTopMesh.position.set(TANK_CENTER_X, SAND_TOP_Y + 0.035, 0);
  sandTopMesh.renderOrder = 1;
  tankGroup.add(sandTopMesh);

  // Layered sand cross-section side base visible cleanly through front & side glass
  const sandBaseMat = new THREE.MeshStandardMaterial({
    map: sandTex,
    color: 0xa47c48,
    roughness: 0.92,
    metalness: 0.02,
  });
  const sandBaseBox = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH - 0.12, 0.14, TANK_DEPTH_Z - 0.12),
    sandBaseMat
  );
  sandBaseBox.position.set(TANK_CENTER_X, SAND_TOP_Y - 0.055, 0);
  tankGroup.add(sandBaseBox);

  // ── 3. Smooth River Pebbles & Sculpted Reef Coral Rocks ────────────
  // Kept near back half (z <= -0.45) and outer edges so z = 0 ray plane stays crystal clear!
  const pebbleSpecs = [
    [-4.35, -0.82, 0.30, 1.38, 0.56, 0.95, 0x64748b],
    [-3.72, -0.96, 0.22, 1.25, 0.52, 0.88, 0x9b8262],
    [-3.15, -0.68, 0.16, 1.3, 0.46, 0.9, 0x475569],
    [-1.15, -0.95, 0.21, 1.35, 0.48, 0.92, 0x7c6a56],
    [-0.48, -0.82, 0.15, 1.28, 0.5, 0.86, 0x5c6f82],
    [1.45, -0.96, 0.24, 1.4, 0.52, 0.9, 0x87725a],
    [2.15, -0.78, 0.18, 1.25, 0.48, 0.85, 0x4b5e73],
    [3.42, -0.84, 0.26, 1.42, 0.58, 0.96, 0x726558],
    [4.18, -0.96, 0.32, 1.36, 0.62, 0.92, 0x52657a],
    [4.68, -0.68, 0.19, 1.22, 0.5, 0.88, 0x967c5c],
  ];
  pebbleSpecs.forEach(([px, pz, pr, sx, sy, sz, col], idx) => {
    const rockMat = createCausticRockMaterial(col, 0.24);
    customShaderMats.push(rockMat);
    const peb = new THREE.Mesh(new THREE.SphereGeometry(pr, 16, 12), rockMat);
    peb.scale.set(sx, sy, sz);
    peb.rotation.y = idx * 0.9;
    peb.position.set(px, SAND_TOP_Y + pr * sy * 0.62, pz);
    tankGroup.add(peb);
  });

  // Charming sculpted coral branches & layered reef stones in back corners (muted rose/amber/teal so hero fish dominates)
  const buildCoralCluster = (cx, cz, scale, colorHex, seed) => {
    const cluster = new THREE.Group();
    cluster.position.set(cx, SAND_TOP_Y + 0.04, cz);
    const coralMat = createCausticRockMaterial(colorHex, 0.16);
    customShaderMats.push(coralMat);
    const rand = deterministicRand(seed);

    // Base reef stone
    const baseStoneMat = createCausticRockMaterial(0x3f5468, 0.14);
    customShaderMats.push(baseStoneMat);
    const baseStone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 * scale, 1), baseStoneMat);
    baseStone.scale.set(1.35, 0.65, 1.0);
    baseStone.position.y = 0.08 * scale;
    cluster.add(baseStone);

    // 5 organic curving coral fingers
    for (let b = 0; b < 5; b += 1) {
      const ang = (b / 5) * Math.PI * 1.4 - Math.PI * 0.7;
      const h = (0.42 + rand() * 0.32) * scale;
      const leanX = Math.sin(ang) * 0.24 * scale;
      const leanZ = Math.cos(ang) * 0.14 * scale;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(leanX * 0.18, 0.06 * scale, leanZ * 0.18),
        new THREE.Vector3(leanX * 0.65, h * 0.52, leanZ * 0.55),
        new THREE.Vector3(leanX, h, leanZ),
      ]);
      const branchGeom = new THREE.TubeGeometry(curve, 10, 0.046 * scale, 8, false);
      const branch = new THREE.Mesh(branchGeom, coralMat);
      cluster.add(branch);

      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.052 * scale, 10, 8), coralMat);
      tip.position.set(leanX, h, leanZ);
      cluster.add(tip);
    }
    tankGroup.add(cluster);
  };

  buildCoralCluster(-4.52, -0.95, 1.05, 0xc96b82, 3101);
  buildCoralCluster(4.36, -0.92, 1.15, 0xb8739e, 4709);
  buildCoralCluster(2.75, -1.04, 0.78, 0x3b8f8c, 5813);

  // ── 4. Multi-Segment Swaying 3D Emerald Kelp / Seaweed Fronds ──────
  const kelpSpecs = [
    [-4.62, -1.02, 2.05, 0.22, 0x0d9488, 0.0],
    [-4.30, -1.12, 1.55, 0.18, 0x10b981, 1.1],
    [-3.95, -0.98, 1.25, 0.17, 0x0f766e, 2.3],
    [-3.52, -1.14, 1.75, 0.19, 0x14b8a6, 3.4],
    [1.62, -1.12, 1.18, 0.15, 0x0f766e, 0.8],
    [3.65, -1.08, 1.48, 0.18, 0x10b981, 1.9],
    [4.02, -0.96, 2.15, 0.22, 0x0d9488, 2.8],
    [4.48, -1.10, 1.82, 0.20, 0x14b8a6, 4.1],
    [4.78, -0.94, 1.32, 0.16, 0x059669, 5.2],
  ];
  const kelpFronds = [];
  kelpSpecs.forEach(([kx, kz, kh, kw, colHex, phase], idx) => {
    const segY = 14;
    const geom = new THREE.PlaneGeometry(kw, kh, 2, segY);
    // Shift origin to bottom root (y = 0..kh) and taper into an organic curved botanical blade
    const pos = geom.attributes.position;
    const basePos = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      const lx = pos.getX(i);
      const ly = pos.getY(i) + kh * 0.5;
      const frac = clamp(ly / kh, 0, 1);
      // Leaf blade width profile: narrow stem -> full wavy mid-blade -> graceful pointed tip
      const taper = Math.sin(Math.pow(frac, 0.72) * Math.PI) * (0.85 + 0.22 * Math.sin(frac * 14.0));
      const bx = lx * Math.max(0.08, taper);
      // Gentle natural arch & midrib cupping
      const cupZ = (Math.abs(lx) < 0.001 ? -0.025 : 0.012) * taper;
      const archX = Math.sin(frac * Math.PI * 1.25 + phase) * 0.08 * frac;
      pos.setXYZ(i, bx + archX, ly, cupZ);
      basePos[i * 3] = bx + archX;
      basePos[i * 3 + 1] = ly;
      basePos[i * 3 + 2] = cupZ;
    }
    geom.computeVertexNormals();
    const kelpMat = new THREE.MeshStandardMaterial({
      color: colHex,
      emissive: 0x064e3b,
      emissiveIntensity: 0.22,
      roughness: 0.52,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const frond = new THREE.Mesh(geom, kelpMat);
    frond.position.set(kx, SAND_TOP_Y + 0.02, kz);
    frond.rotation.y = (idx % 2 === 0 ? 1 : -1) * 0.28 + (idx * 0.11);
    frond.userData.phase = phase;
    frond.userData.height = kh;
    frond.userData.basePos = basePos;
    tankGroup.add(frond);
    kelpFronds.push(frond);
  });

  // ── 5. Soft Volumetric Underwater God-Rays (Sunlight Shafts) ───────
  const godRaySpecs = [
    [-3.3, -0.78, 1.35, 0.13, 0.0],
    [-1.4, -0.92, 1.65, 0.14, 1.4],
    [0.5, -0.68, 1.55, 0.15, 2.7],
    [2.3, -0.88, 1.45, 0.13, 4.1],
    [3.8, -0.74, 1.25, 0.11, 5.3],
  ];
  const godRayMats = [];
  godRaySpecs.forEach(([gx, gz, gw, inten, phase]) => {
    const rayMat = createGodRayMaterial(phase);
    rayMat.uniforms.uIntensity.value = inten;
    customShaderMats.push(rayMat);
    godRayMats.push({ mat: rayMat, baseIntensity: inten });
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(gw, WATER_HEIGHT * 0.98), rayMat);
    shaft.position.set(gx, SAND_TOP_Y + WATER_HEIGHT * 0.5, gz);
    shaft.rotation.z = -0.22; // gentle natural sunlit slant
    shaft.renderOrder = 3;
    tankGroup.add(shaft);
  });

  // ── 6. 20 Rising Translucent Glowing Air Bubbles ───────────────────
  const bubbleMat = createBubbleMaterial();
  customShaderMats.push(bubbleMat);
  const bubbleGeom = new THREE.SphereGeometry(1, 14, 10);
  const bubbleRand = deterministicRand(7331);
  const ventXs = [-4.22, -0.58, 4.08];
  const bubbles = [];
  for (let i = 0; i < BUBBLE_COUNT; i += 1) {
    const ventX = ventXs[i % ventXs.length] + (bubbleRand() - 0.5) * 0.55;
    const baseZ = -0.46 - bubbleRand() * 0.68; // behind z = 0 optical plane
    const radius = 0.028 + bubbleRand() * 0.044;
    const speed = 0.42 + bubbleRand() * 0.48;
    const phase = bubbleRand() * Math.PI * 2;
    const startOffset = bubbleRand();
    const wobbleAmp = 0.05 + bubbleRand() * 0.08;
    const wobbleFreq = 1.6 + bubbleRand() * 1.8;

    const mesh = new THREE.Mesh(bubbleGeom, bubbleMat);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = 5;
    tankGroup.add(mesh);
    bubbles.push({
      mesh,
      baseX: ventX,
      baseZ,
      radius,
      speed,
      phase,
      startOffset,
      wobbleAmp,
      wobbleFreq,
    });
  }

  // ── 7. Jewel-Like Frameless Crystal Glass Aquarium Walls & Bevels ──
  const glassHeight = TANK_TOP_Y - BASE_HEIGHT;
  const glassMidY = BASE_HEIGHT + glassHeight / 2;

  // Deep ocean gradient translucent backdrop right inside the back glass
  const aquaBackdropMat = createAquaBackdropMaterial();
  customShaderMats.push(aquaBackdropMat);
  const backWaterBackdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK_WIDTH - 0.04, WATER_HEIGHT),
    aquaBackdropMat
  );
  backWaterBackdrop.position.set(TANK_CENTER_X, SAND_TOP_Y + WATER_HEIGHT / 2, -TANK_HALF_Z + 0.02);
  backWaterBackdrop.renderOrder = 1;
  tankGroup.add(backWaterBackdrop);

  // Museum etched depth ruler strip behind back glass inside tank
  const depthScaleCanvas = document.createElement('canvas');
  depthScaleCanvas.width = 128;
  depthScaleCanvas.height = 512;
  const dCtx = depthScaleCanvas.getContext('2d');
  dCtx.clearRect(0, 0, 128, 512);
  dCtx.font = "600 22px 'JetBrains Mono', monospace";
  dCtx.textAlign = 'left';
  dCtx.textBaseline = 'middle';
  for (let m = 0; m <= 5; m += 0.5) {
    const wy = Y_SURF - m * WORLD_PER_M;
    if (wy < SAND_TOP_Y + 0.04) continue;
    const py = ((TANK_TOP_Y - wy) / (TANK_TOP_Y - SAND_TOP_Y)) * 512;
    const isMajor = Math.abs(m - Math.round(m)) < 1e-4;
    dCtx.strokeStyle = isMajor ? 'rgba(125, 211, 252, 0.72)' : 'rgba(148, 163, 184, 0.36)';
    dCtx.lineWidth = isMajor ? 2.5 : 1.5;
    dCtx.beginPath();
    dCtx.moveTo(0, py);
    dCtx.lineTo(isMajor ? 26 : 14, py);
    dCtx.stroke();
    if (isMajor) {
      dCtx.fillStyle = 'rgba(207, 250, 254, 0.85)';
      dCtx.fillText(`${m.toFixed(0)} m`, 32, py);
    }
  }
  const scaleTex = new THREE.CanvasTexture(depthScaleCanvas);
  scaleTex.colorSpace = THREE.SRGBColorSpace;
  const scaleStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, TANK_TOP_Y - SAND_TOP_Y),
    new THREE.MeshBasicMaterial({ map: scaleTex, transparent: true, depthWrite: false })
  );
  scaleStrip.position.set(TANK_RIGHT - 0.55, (TANK_TOP_Y + SAND_TOP_Y) / 2, -TANK_HALF_Z + 0.05);
  scaleStrip.renderOrder = 3;
  tankGroup.add(scaleStrip);

  // Ultra-clear crystal glass panes (back + left + right; front cutaway stays open!)
  const glassPaneMat = new THREE.MeshPhysicalMaterial({
    color: 0xcffafe,
    emissive: 0x083344,
    emissiveIntensity: 0.14,
    roughness: 0.04,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const backPane = new THREE.Mesh(new THREE.PlaneGeometry(TANK_WIDTH, glassHeight), glassPaneMat);
  backPane.position.set(TANK_CENTER_X, glassMidY, -TANK_HALF_Z);
  backPane.renderOrder = 2;
  tankGroup.add(backPane);

  for (const sx of [-1, 1]) {
    const sidePane = new THREE.Mesh(new THREE.PlaneGeometry(TANK_DEPTH_Z, glassHeight), glassPaneMat);
    sidePane.rotation.y = Math.PI / 2;
    sidePane.position.set(sx < 0 ? TANK_LEFT : TANK_RIGHT, glassMidY, 0);
    sidePane.renderOrder = 4;
    tankGroup.add(sidePane);
  }

  // Frameless polished crystal-glass bevel edge prisms (iconic starphire teal-cyan rim glow!)
  const glassBevelMat = new THREE.MeshPhysicalMaterial({
    color: 0x99f6e4,
    emissive: 0x0891b2,
    emissiveIntensity: 0.36,
    roughness: 0.06,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const bevelThick = 0.055;
  const vBevelGeom = new THREE.BoxGeometry(bevelThick, glassHeight, bevelThick);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const vBevel = new THREE.Mesh(vBevelGeom, glassBevelMat);
      vBevel.position.set(sx < 0 ? TANK_LEFT : TANK_RIGHT, glassMidY, sz * TANK_HALF_Z);
      vBevel.renderOrder = 7;
      tankGroup.add(vBevel);
    }
    // Polished glass top edge thickness along left & right walls
    const sideRimBevel = new THREE.Mesh(
      new THREE.BoxGeometry(bevelThick, bevelThick, TANK_DEPTH_Z + bevelThick),
      glassBevelMat
    );
    sideRimBevel.position.set(sx < 0 ? TANK_LEFT : TANK_RIGHT, TANK_TOP_Y, 0);
    sideRimBevel.renderOrder = 7;
    tankGroup.add(sideRimBevel);
  }
  // Back top polished glass rim bevel + delicate front top glass rim hairline
  const backRimBevel = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH + bevelThick, bevelThick, bevelThick),
    glassBevelMat
  );
  backRimBevel.position.set(TANK_CENTER_X, TANK_TOP_Y, -TANK_HALF_Z);
  backRimBevel.renderOrder = 7;
  tankGroup.add(backRimBevel);

  // Luminous teal-cyan specular highlight lines along the glass bevels
  const glassRimLineMat = new THREE.LineBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.62,
  });
  const glassRimWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(TANK_WIDTH, glassHeight, TANK_DEPTH_Z)),
    glassRimLineMat
  );
  glassRimWire.position.set(TANK_CENTER_X, glassMidY, 0);
  glassRimWire.renderOrder = 8;
  tankGroup.add(glassRimWire);

  // Subtle translucent jewel-aqua water body tint (depthWrite: false keeps internal fish & rays crisp)
  const waterBodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0284c7,
    emissiveIntensity: 0.16,
    roughness: 0.08,
    metalness: 0.02,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const waterBody = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_WIDTH - 0.06, WATER_HEIGHT, TANK_DEPTH_Z - 0.06),
    waterBodyMat
  );
  waterBody.position.set(TANK_CENTER_X, SAND_TOP_Y + WATER_HEIGHT / 2, 0);
  waterBody.renderOrder = 2;
  tankGroup.add(waterBody);

  // ── 8. Animated Rippling 3D Water Surface + Glowing Meniscus Curve ─
  const surfGeom = new THREE.PlaneGeometry(TANK_WIDTH - 0.06, TANK_DEPTH_Z - 0.06, WAVE_SEG_X, WAVE_SEG_Z);
  surfGeom.rotateX(-Math.PI / 2);
  const surfMat = createWaterSurfaceMaterial();
  customShaderMats.push(surfMat);
  const waterSurface = new THREE.Mesh(surfGeom, surfMat);
  waterSurface.position.set(TANK_CENTER_X, Y_SURF, 0);
  waterSurface.renderOrder = 5;
  tankGroup.add(waterSurface);

  // Crisp glowing optical-plane waterline at z = 0
  const wavePtsCenter = [];
  const wavePtsFront = [];
  for (let i = 0; i <= WAVE_SEG_X; i += 1) {
    const x = TANK_LEFT + 0.03 + (i / WAVE_SEG_X) * (TANK_WIDTH - 0.06);
    wavePtsCenter.push(new THREE.Vector3(x, Y_SURF, 0));
    wavePtsFront.push(new THREE.Vector3(x, Y_SURF, TANK_HALF_Z - 0.02));
  }
  const surfaceLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(wavePtsCenter),
    new THREE.LineBasicMaterial({ color: 0xa5f3fc, transparent: true, opacity: 0.9 })
  );
  surfaceLine.renderOrder = 11;
  tankGroup.add(surfaceLine);

  // Bright undulating front glass meniscus line + subtle glowing capillary meniscus ribbon!
  const frontEdgeLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(wavePtsFront),
    new THREE.LineBasicMaterial({ color: 0xecfeff, transparent: true, opacity: 0.94 })
  );
  frontEdgeLine.renderOrder = 12;
  tankGroup.add(frontEdgeLine);

  const meniscusRibbonGeom = new THREE.PlaneGeometry(TANK_WIDTH - 0.06, 0.095, WAVE_SEG_X, 1);
  const meniscusRibbonMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const meniscusRibbon = new THREE.Mesh(meniscusRibbonGeom, meniscusRibbonMat);
  meniscusRibbon.position.set(TANK_CENTER_X, Y_SURF, TANK_HALF_Z - 0.015);
  meniscusRibbon.renderOrder = 11;
  tankGroup.add(meniscusRibbon);

  // Subtle medium label above water surface ('Air (n = 1.00)')
  const airLabel = createTextSprite('Air (n = 1.00)', {
    fontSize: 24,
    color: '#cbd5e1',
    bg: 'rgba(10, 18, 34, 0.62)',
    borderColor: 'rgba(148, 163, 184, 0.28)',
    scale: 0.0095,
  });
  airLabel.position.set(TANK_RIGHT - 1.35, Y_SURF + 0.62, 0);
  tankGroup.add(airLabel);

  return {
    tankGroup,
    waterBody,
    waterBodyMat,
    waterSurface,
    surfMat,
    surfaceLine,
    frontEdgeLine,
    meniscusRibbon,
    aquaBackdropMat,
    causticSandMat,
    godRayMats,
    kelpFronds,
    bubbles,
    customShaderMats,
    extraTextures,
  };
}

/**
 * Sculpted 3D Tropical Clownfish / Koi (real) or Ethereal Holographic Apparent Fish (ghost).
 * Local origin (0, 0, 0) marks the exact optical fish center; faces +X.
 */
function buildFishMesh({ ghost = false } = {}) {
  const fish = new THREE.Group();
  fish.name = ghost ? 'virtualGhostFish' : 'realCoralFish';
  const shaderMats = [];
  const extraTextures = [];

  // 1. Sleek fusiform sculpted fish body via LatheGeometry revolved around X
  // Profile runs from tail peduncle (x = -0.40) to rounded nose snout (x = +0.46)
  const profilePts = [
    new THREE.Vector2(0.018, -0.40),
    new THREE.Vector2(0.095, -0.35),
    new THREE.Vector2(0.185, -0.24),
    new THREE.Vector2(0.275, -0.10),
    new THREE.Vector2(0.320, 0.04),
    new THREE.Vector2(0.305, 0.18),
    new THREE.Vector2(0.240, 0.30),
    new THREE.Vector2(0.135, 0.40),
    new THREE.Vector2(0.035, 0.45),
    new THREE.Vector2(0.002, 0.465),
  ];
  const bodyGeom = new THREE.LatheGeometry(profilePts, 28);
  // Rotate Lathe Y axis onto +X so nose points +X, tail points -X
  bodyGeom.rotateZ(-Math.PI / 2);
  // Sculpt realistic lateral tropical fish compression (tall & graceful in XY, streamlined in Z)
  bodyGeom.scale(1.0, 0.94, 0.54);
  bodyGeom.computeVertexNormals();

  let bodyMat;
  let finMat;
  if (ghost) {
    bodyMat = createHologramFishMaterial(false);
    finMat = createHologramFishMaterial(true);
    shaderMats.push(bodyMat, finMat);
  } else {
    const bodyTex = createClownfishBodyTexture();
    const finTex = createFishFinTexture();
    extraTextures.push(bodyTex, finTex);
    bodyMat = new THREE.MeshPhysicalMaterial({
      map: bodyTex,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.16,
    });
    finMat = new THREE.MeshPhysicalMaterial({
      map: finTex,
      transparent: true,
      opacity: 0.92,
      roughness: 0.28,
      metalness: 0.02,
      clearcoat: 0.65,
      emissive: 0x9a3412,
      emissiveIntensity: 0.18,
      side: THREE.DoubleSide,
    });
  }

  const body = new THREE.Mesh(bodyGeom, bodyMat);
  body.renderOrder = ghost ? 13 : 6;
  fish.add(body);

  // 2. Translucent fanning caudal (tail) fin pivoted cleanly at tail peduncle
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.37, 0, 0);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0.02, 0.06);
  tailShape.quadraticCurveTo(-0.18, 0.24, -0.34, 0.28);
  tailShape.bezierCurveTo(-0.42, 0.12, -0.42, -0.12, -0.34, -0.28);
  tailShape.quadraticCurveTo(-0.18, -0.24, 0.02, -0.06);
  tailShape.closePath();
  const tailGeom = new THREE.ShapeGeometry(tailShape, 14);
  // Normalize UVs so u=0 at tail base, u=1 at dark-tipped trailing edge
  const tUv = tailGeom.attributes.uv;
  const tPos = tailGeom.attributes.position;
  for (let i = 0; i < tPos.count; i += 1) {
    tUv.setXY(i, clamp(-tPos.getX(i) / 0.41, 0, 1), clamp((tPos.getY(i) + 0.3) / 0.6, 0, 1));
  }
  const tailMesh = new THREE.Mesh(tailGeom, finMat);
  tailMesh.renderOrder = ghost ? 13 : 6;
  tailPivot.add(tailMesh);
  fish.add(tailPivot);

  // 3. Graceful two-lobed dorsal crest fin
  const dorsalPivot = new THREE.Group();
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(-0.28, 0.16);
  dorsalShape.quadraticCurveTo(-0.22, 0.38, -0.09, 0.36);
  dorsalShape.quadraticCurveTo(-0.02, 0.28, 0.04, 0.42);
  dorsalShape.quadraticCurveTo(0.16, 0.45, 0.22, 0.24);
  dorsalShape.lineTo(0.18, 0.18);
  dorsalShape.closePath();
  const dorsalGeom = new THREE.ShapeGeometry(dorsalShape, 14);
  const dUv = dorsalGeom.attributes.uv;
  const dPos = dorsalGeom.attributes.position;
  for (let i = 0; i < dPos.count; i += 1) {
    dUv.setXY(i, clamp((dPos.getY(i) - 0.16) / 0.29, 0, 1), clamp((dPos.getX(i) + 0.3) / 0.55, 0, 1));
  }
  const dorsalMesh = new THREE.Mesh(dorsalGeom, finMat);
  dorsalMesh.renderOrder = ghost ? 13 : 6;
  dorsalPivot.add(dorsalMesh);
  fish.add(dorsalPivot);

  // 4. Ventral anal & pelvic fins
  const analShape = new THREE.Shape();
  analShape.moveTo(-0.27, -0.14);
  analShape.quadraticCurveTo(-0.18, -0.34, -0.04, -0.29);
  analShape.lineTo(0.02, -0.22);
  analShape.closePath();
  const analGeom = new THREE.ShapeGeometry(analShape, 10);
  const aUv = analGeom.attributes.uv;
  const aPos = analGeom.attributes.position;
  for (let i = 0; i < aPos.count; i += 1) {
    aUv.setXY(i, clamp((-aPos.getY(i) - 0.14) / 0.21, 0, 1), clamp((aPos.getX(i) + 0.28) / 0.32, 0, 1));
  }
  const analMesh = new THREE.Mesh(analGeom, finMat);
  analMesh.renderOrder = ghost ? 13 : 6;
  fish.add(analMesh);

  // 5. Rounded translucent pectoral paddle fins (animated flutter in tick!)
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0.03);
  pecShape.quadraticCurveTo(-0.14, 0.08, -0.24, -0.02);
  pecShape.quadraticCurveTo(-0.25, -0.16, -0.11, -0.18);
  pecShape.quadraticCurveTo(-0.02, -0.12, 0, -0.03);
  pecShape.closePath();
  const pecGeom = new THREE.ShapeGeometry(pecShape, 10);
  const pUv = pecGeom.attributes.uv;
  const pPos = pecGeom.attributes.position;
  for (let i = 0; i < pPos.count; i += 1) {
    pUv.setXY(i, clamp(-pPos.getX(i) / 0.25, 0, 1), clamp((pPos.getY(i) + 0.18) / 0.26, 0, 1));
  }
  const pecPivots = [];
  for (const sz of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(0.12, -0.05, sz * 0.155);
    const pec = new THREE.Mesh(pecGeom, finMat);
    pec.rotation.y = sz * 0.45;
    pec.renderOrder = ghost ? 13 : 6;
    piv.add(pec);
    fish.add(piv);
    pecPivots.push({ piv, sign: sz });
  }

  // 6. Expressive Glossy 3D Eyes with Bright White Specular Catchlights
  const irisRingMat = new THREE.MeshStandardMaterial({
    color: ghost ? 0x67e8f9 : 0xf59e0b,
    emissive: ghost ? 0x22d3ee : 0x78350f,
    emissiveIntensity: ghost ? 0.5 : 0.2,
    roughness: 0.2,
    transparent: ghost,
    opacity: ghost ? 0.65 : 1.0,
  });
  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: ghost ? 0x083344 : 0x050811,
    roughness: 0.04,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: ghost,
    opacity: ghost ? 0.72 : 1.0,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: ghost ? 0xe0f2fe : 0xffffff,
    toneMapped: false,
    transparent: ghost,
    opacity: ghost ? 0.78 : 1.0,
  });
  for (const sz of [-1, 1]) {
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.064, 14, 12), irisRingMat);
    iris.scale.set(1.0, 1.0, 0.75);
    iris.position.set(0.285, 0.068, sz * 0.105);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), pupilMat);
    pupil.scale.set(1.0, 1.0, 0.72);
    pupil.position.set(0.302, 0.070, sz * 0.128);
    // Crisp Pixar specular catchlight dot
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), glintMat);
    glint.position.set(0.320, 0.092, sz * 0.152);
    const glint2 = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 8), glintMat);
    glint2.position.set(0.292, 0.052, sz * 0.152);
    iris.renderOrder = ghost ? 14 : 7;
    pupil.renderOrder = ghost ? 14 : 7;
    glint.renderOrder = ghost ? 15 : 8;
    glint2.renderOrder = ghost ? 15 : 8;
    fish.add(iris, pupil, glint, glint2);
  }

  // Cute subtle mouth accent at nose tip (real fish)
  if (!ghost) {
    const mouth = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.011, 8, 14, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.4 })
    );
    mouth.position.set(0.435, -0.025, 0);
    mouth.rotation.set(0, Math.PI / 2, Math.PI * 0.92);
    fish.add(mouth);
  }

  // 7. Delicate Dashed Fish-Silhouette Outline for Ethereal Virtual Apparent Fish
  if (ghost) {
    const silPts = [
      new THREE.Vector3(0.51, 0.0, 0.02),
      new THREE.Vector3(0.44, 0.16, 0.02),
      new THREE.Vector3(0.26, 0.30, 0.02),
      new THREE.Vector3(0.08, 0.42, 0.02),
      new THREE.Vector3(-0.16, 0.36, 0.02),
      new THREE.Vector3(-0.34, 0.15, 0.02),
      new THREE.Vector3(-0.68, 0.32, 0.02),
      new THREE.Vector3(-0.77, 0.0, 0.02),
      new THREE.Vector3(-0.68, -0.32, 0.02),
      new THREE.Vector3(-0.34, -0.15, 0.02),
      new THREE.Vector3(-0.14, -0.32, 0.02),
      new THREE.Vector3(0.16, -0.30, 0.02),
      new THREE.Vector3(0.43, -0.17, 0.02),
      new THREE.Vector3(0.51, 0.0, 0.02),
    ];
    const silCurve = new THREE.CatmullRomCurve3(silPts, true);
    const silSampled = silCurve.getPoints(72);
    const silGeom = new THREE.BufferGeometry().setFromPoints(silSampled);
    const silLine = new THREE.Line(
      silGeom,
      new THREE.LineDashedMaterial({
        color: 0x67e8f9,
        dashSize: 0.11,
        gapSize: 0.075,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    silLine.computeLineDistances();
    silLine.renderOrder = 16;
    fish.add(silLine);
  }

  // Exact optical center pinpoint marker
  const centerDot = new THREE.Mesh(
    new THREE.SphereGeometry(ghost ? 0.068 : 0.055, 12, 12),
    new THREE.MeshBasicMaterial({
      color: ghost ? 0x67e8f9 : 0xfef08a,
      toneMapped: false,
      depthTest: false,
    })
  );
  centerDot.position.z = 0.22;
  centerDot.renderOrder = 19;
  fish.add(centerDot);

  fish.userData.tailPivot = tailPivot;
  fish.userData.dorsalPivot = dorsalPivot;
  fish.userData.pecPivots = pecPivots;
  fish.userData.shaderMats = shaderMats;
  fish.userData.extraTextures = extraTextures;
  return fish;
}

/**
 * Detailed glossy 3D Observer Eyeball oriented so local -X looks straight down
 * along the refracted air ray toward the water surface.
 */
function buildObserverEye() {
  const g = new THREE.Group();
  g.name = 'observerEye';

  const irisTex = createIrisTexture();

  // 1. Glossy Porcelain Sclera Globe
  const scleraMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    emissive: 0x1e293b,
    emissiveIntensity: 0.06,
    roughness: 0.12,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.28, 28, 22), scleraMat);
  sclera.position.set(0.14, 0, 0);
  g.add(sclera);

  // 2. Vibrant Sky-Blue Curved Iris Dome wrapping around the -X pole
  // (Clearly visible in BOTH 2D side-profile AND 3D perspective!)
  const irisCapGeom = new THREE.SphereGeometry(
    0.285,
    28,
    18,
    0,
    Math.PI * 2,
    0,
    0.66
  );
  // Default spherical cap points toward +Y; rotateZ(+PI/2) aims it cleanly toward -X
  irisCapGeom.rotateZ(Math.PI / 2);
  // Remap planar UVs on the -X face so radial iris texture centers cleanly on the pupil
  const iPos = irisCapGeom.attributes.position;
  const iUv = irisCapGeom.attributes.uv;
  const maxR = 0.285 * Math.sin(0.66);
  for (let i = 0; i < iPos.count; i += 1) {
    const uy = iPos.getY(i) / maxR;
    const uz = iPos.getZ(i) / maxR;
    iUv.setXY(i, 0.5 + uz * 0.49, 0.5 + uy * 0.49);
  }
  const irisMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    emissive: 0x0284c7,
    emissiveIntensity: 0.22,
  });
  const irisCap = new THREE.Mesh(irisCapGeom, irisMat);
  irisCap.position.set(0.14, 0, 0);
  g.add(irisCap);

  // 3. Deep Glossy Black Pupil Dome right at the optical center (-X)
  const pupilCapGeom = new THREE.SphereGeometry(0.289, 20, 12, 0, Math.PI * 2, 0, 0.27);
  pupilCapGeom.rotateZ(Math.PI / 2);
  const pupil = new THREE.Mesh(
    pupilCapGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0x030712,
      roughness: 0.03,
      clearcoat: 1.0,
    })
  );
  pupil.position.set(0.14, 0, 0);
  g.add(pupil);

  // 4. Transparent Crystal Cornea Bulge over the front of the iris
  const corneaGeom = new THREE.SphereGeometry(0.195, 22, 16);
  corneaGeom.scale(0.68, 1.0, 1.0);
  const cornea = new THREE.Mesh(
    corneaGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.02,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    })
  );
  cornea.position.set(-0.085, 0, 0);
  cornea.renderOrder = 14;
  g.add(cornea);

  // 5. Bright White Pixar Specular Catchlight Glints (visible from side & 3D)
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const glintPrimary = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), glintMat);
  glintPrimary.scale.set(0.72, 1.15, 0.9);
  glintPrimary.position.set(-0.162, 0.092, 0.095);
  glintPrimary.renderOrder = 16;

  const glintSecondary = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), glintMat);
  glintSecondary.position.set(-0.172, -0.056, 0.072);
  glintSecondary.renderOrder = 16;

  const glintBack = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), glintMat);
  glintBack.position.set(-0.162, 0.092, -0.095);
  glintBack.renderOrder = 16;
  g.add(glintPrimary, glintSecondary, glintBack);

  // 6. Sculpted 3D Curved Upper & Lower Eyelids wrapping gracefully around the eyeball
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.36,
    metalness: 0.55,
    side: THREE.DoubleSide,
  });
  const upperLidGeom = new THREE.SphereGeometry(0.312, 24, 12, 0, Math.PI * 2, 0, 1.05);
  const upperLid = new THREE.Mesh(upperLidGeom, lidMat);
  upperLid.position.set(0.14, 0.01, 0);
  upperLid.rotation.z = -0.34; // tilts lid slightly back over the upper globe so cornea stays wide open
  g.add(upperLid);

  const lowerLidGeom = new THREE.SphereGeometry(0.312, 24, 12, 0, Math.PI * 2, Math.PI - 0.95, 0.95);
  const lowerLid = new THREE.Mesh(lowerLidGeom, lidMat);
  lowerLid.position.set(0.14, -0.01, 0);
  lowerLid.rotation.z = 0.34;
  g.add(lowerLid);

  // Crisp luminous golden eyelid contour curves for instant optical schematic readability
  const outlineMat = new THREE.LineBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0.92,
  });
  const upperPts = [];
  const lowerPts = [];
  for (let i = 0; i <= 20; i += 1) {
    const t = i / 20;
    const x = -0.24 + t * 0.72;
    const y = Math.sin(t * Math.PI * 0.76) * 0.36;
    upperPts.push(new THREE.Vector3(x, y, 0.04));
    lowerPts.push(new THREE.Vector3(x, -y, 0.04));
  }
  const upperContour = new THREE.Line(new THREE.BufferGeometry().setFromPoints(upperPts), outlineMat);
  const lowerContour = new THREE.Line(new THREE.BufferGeometry().setFromPoints(lowerPts), outlineMat);
  upperContour.renderOrder = 15;
  lowerContour.renderOrder = 15;
  g.add(upperContour, lowerContour);

  g.userData.extraTextures = [irisTex];
  return g;
}

/**
 * Sleek metallic 3D Harpoon Spear oriented along local +X:
 * sharp barbed tip at local (0, 0, 0), tapered titanium shaft extending back to x = -1.88.
 */
function buildHarpoonSpear(glowTex) {
  const g = new THREE.Group();
  g.name = 'mechanicalHarpoonSpear';

  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x334155,
    emissiveIntensity: 0.22,
    metalness: 0.94,
    roughness: 0.14,
  });
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0x1e293b,
    emissiveIntensity: 0.18,
    metalness: 0.88,
    roughness: 0.22,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: 0xe11d48,
    emissiveIntensity: 0.45,
    metalness: 0.62,
    roughness: 0.28,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.35,
    metalness: 0.7,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });

  // 1. Razor-sharp conical steel spearhead (apex at x = 0, base at x = -0.34)
  const tipGeom = new THREE.ConeGeometry(0.068, 0.34, 16);
  tipGeom.rotateZ(-Math.PI / 2);
  const tip = new THREE.Mesh(tipGeom, tipMat);
  tip.position.set(-0.17, 0, 0);
  tip.renderOrder = 18;
  g.add(tip);

  // 2. Twin swept-back harpoon barbs in XY plane (unmistakable in both 2D and 3D views!)
  const barbShape = new THREE.Shape();
  barbShape.moveTo(-0.15, 0.032);
  barbShape.lineTo(-0.46, 0.145);
  barbShape.lineTo(-0.37, 0.035);
  barbShape.closePath();
  const barbExtrude = new THREE.ExtrudeGeometry(barbShape, {
    depth: 0.022,
    bevelEnabled: false,
  });
  barbExtrude.translate(0, 0, -0.011);
  const barbTop = new THREE.Mesh(barbExtrude, tipMat);
  barbTop.renderOrder = 18;
  const barbBot = new THREE.Mesh(barbExtrude, tipMat);
  barbBot.scale.y = -1;
  barbBot.renderOrder = 18;
  g.add(barbTop, barbBot);

  // 3. Anodized rose-amber collar bands near arrowhead & tail
  const collarGeom = new THREE.CylinderGeometry(0.048, 0.048, 0.06, 16);
  collarGeom.rotateZ(Math.PI / 2);
  const collar1 = new THREE.Mesh(collarGeom, accentMat);
  collar1.position.set(-0.37, 0, 0);
  collar1.renderOrder = 18;
  const collar2 = new THREE.Mesh(collarGeom, accentMat);
  collar2.position.set(-0.47, 0, 0);
  collar2.scale.set(0.75, 0.9, 0.9);
  collar2.renderOrder = 18;
  const collarTail = new THREE.Mesh(collarGeom, accentMat);
  collarTail.position.set(-1.58, 0, 0);
  collarTail.scale.set(1.1, 0.88, 0.88);
  collarTail.renderOrder = 18;
  g.add(collar1, collar2, collarTail);

  // 4. Sleek tapered metallic harpoon shaft (x = -0.34 back to x = -1.88)
  const shaftGeom = new THREE.CylinderGeometry(0.031, 0.024, 1.54, 16);
  shaftGeom.rotateZ(Math.PI / 2);
  const shaft = new THREE.Mesh(shaftGeom, shaftMat);
  shaft.position.set(-1.11, 0, 0);
  shaft.renderOrder = 17;
  g.add(shaft);

  // 5. Stabilizing tail fletching vanes (4-way cross fins so direction reads instantaneously)
  const vaneShape = new THREE.Shape();
  vaneShape.moveTo(-1.58, 0.024);
  vaneShape.lineTo(-1.88, 0.115);
  vaneShape.lineTo(-1.85, 0.024);
  vaneShape.closePath();
  const vaneGeom = new THREE.ShapeGeometry(vaneShape);
  for (let i = 0; i < 4; i += 1) {
    const vane = new THREE.Mesh(vaneGeom, finMat);
    vane.rotation.x = (i * Math.PI) / 2;
    vane.renderOrder = 17;
    g.add(vane);
  }

  // 6. Subtle luminous amber-rose glint right at the harpoon point
  const tipHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: COLORS.spearAmber,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  tipHalo.scale.setScalar(0.36);
  tipHalo.position.set(-0.02, 0, 0.04);
  tipHalo.renderOrder = 20;
  g.add(tipHalo);

  g.userData.tipHalo = tipHalo;
  g.userData.length = 1.88;
  return g;
}

/**
 * Compact 3D anodized emerald laser pointer aimed along local +X
 * (emission aperture sits at local (0, 0, 0), body extends back to x = -0.62).
 */
function buildLaserPointer(glowTex) {
  const g = new THREE.Group();
  g.name = 'emeraldLaserPointer';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.3,
    metalness: 0.82,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.92,
  });
  const emeraldMat = new THREE.MeshBasicMaterial({
    color: COLORS.laserBright,
    toneMapped: false,
  });

  // Main cylindrical handheld body
  const barrelGeom = new THREE.CylinderGeometry(0.062, 0.068, 0.50, 18);
  barrelGeom.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeom, bodyMat);
  barrel.position.set(-0.35, 0, 0);
  barrel.renderOrder = 16;
  g.add(barrel);

  // Brushed chrome tapered emission nozzle
  const nozzleGeom = new THREE.CylinderGeometry(0.036, 0.062, 0.11, 18);
  nozzleGeom.rotateZ(Math.PI / 2);
  const nozzle = new THREE.Mesh(nozzleGeom, chromeMat);
  nozzle.position.set(-0.055, 0, 0);
  nozzle.renderOrder = 16;
  g.add(nozzle);

  // Glowing emerald power indicator ring & top activation button
  const ringGeom = new THREE.CylinderGeometry(0.067, 0.067, 0.035, 18);
  ringGeom.rotateZ(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeom, emeraldMat);
  ring.position.set(-0.22, 0, 0);
  ring.renderOrder = 17;
  g.add(ring);

  const btn = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.04), emeraldMat);
  btn.position.set(-0.34, 0.07, 0);
  btn.renderOrder = 17;
  g.add(btn);

  // Luminous emerald aperture diode & glow halo at local (0, 0, 0)
  const diode = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), emeraldMat);
  diode.renderOrder = 19;
  g.add(diode);

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: COLORS.laserBright,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  glow.scale.setScalar(0.42);
  glow.renderOrder = 19;
  g.add(glow);

  g.userData.glow = glow;
  return g;
}

/**
 * Pulsing emerald hit bullseye target reticle locked onto the real clownfish
 * in Spear vs. Laser Aim mode.
 */
function buildBullseyeTarget(glowTex) {
  const g = new THREE.Group();
  g.name = 'laserBullseyeTarget';

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xecfdf5,
    toneMapped: false,
    depthTest: false,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), coreMat);
  core.renderOrder = 23;
  g.add(core);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: COLORS.laserBright,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  );
  halo.scale.setScalar(0.85);
  halo.renderOrder = 21;
  g.add(halo);

  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.19, 0.245, 40),
    new THREE.MeshBasicMaterial({
      color: COLORS.laserBright,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  );
  innerRing.renderOrder = 22;
  g.add(innerRing);

  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.395, 48),
    new THREE.MeshBasicMaterial({
      color: COLORS.laserEmerald,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    })
  );
  outerRing.renderOrder = 22;
  g.add(outerRing);

  const pulseRingMat = new THREE.MeshBasicMaterial({
    color: 0x6ee7b7,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.32, 48), pulseRingMat);
  pulseRing.renderOrder = 21;
  g.add(pulseRing);

  // 4 precision crosshair ticks around the bullseye
  const tickPts = [
    new THREE.Vector3(0.28, 0, 0),
    new THREE.Vector3(0.47, 0, 0),
    new THREE.Vector3(-0.28, 0, 0),
    new THREE.Vector3(-0.47, 0, 0),
    new THREE.Vector3(0, 0.28, 0),
    new THREE.Vector3(0, 0.47, 0),
    new THREE.Vector3(0, -0.28, 0),
    new THREE.Vector3(0, -0.47, 0),
  ];
  const ticks = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(tickPts),
    new THREE.LineBasicMaterial({
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    })
  );
  ticks.renderOrder = 22;
  g.add(ticks);

  g.userData.halo = halo;
  g.userData.innerRing = innerRing;
  g.userData.outerRing = outerRing;
  g.userData.pulseRing = pulseRing;
  return g;
}

function createDirCone(color = 0x38bdf8, r = 0.08, h = 0.22) {
  const geom = new THREE.ConeGeometry(r, h, 12);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const cone = new THREE.Mesh(geom, mat);
  cone.renderOrder = 15;
  return cone;
}

function placeDirCone(cone, p1, p2, frac = 0.52, hexColor = null) {
  _vDir.subVectors(p2, p1);
  const len = _vDir.length();
  if (len < 0.35) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.position.copy(p1).addScaledVector(_vDir, frac);
  _vDir.normalize();
  cone.quaternion.setFromUnitVectors(_upY, _vDir);
  if (hexColor !== null) cone.material.color.set(hexColor);
}

function createArcLine(color = 0x38bdf8, opacity = 0.92) {
  const positions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.renderOrder = 18;
  return line;
}

function updateArcXY(line, center, radius, angStart, angEnd, z = 0.08) {
  let diff = angEnd - angStart;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) < 0.015) {
    line.visible = false;
    return;
  }
  line.visible = true;
  const pos = line.geometry.attributes.position;
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const a = angStart + (i / ARC_SEGMENTS) * diff;
    pos.setXYZ(i, center.x + Math.cos(a) * radius, center.y + Math.sin(a) * radius, z);
  }
  pos.needsUpdate = true;
}

/**
 * Dynamic vertical measurement bracket with top & bottom horizontal end ticks.
 */
function createBracket(color) {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geom, mat);
  lines.renderOrder = 17;
  lines.setSpan = (x, yTop, yBot, tickHalf = 0.14, z = 0.07) => {
    const pos = lines.geometry.attributes.position;
    pos.setXYZ(0, x, yTop, z);
    pos.setXYZ(1, x, yBot, z);
    pos.setXYZ(2, x - tickHalf, yTop, z);
    pos.setXYZ(3, x + tickHalf, yTop, z);
    pos.setXYZ(4, x - tickHalf, yBot, z);
    pos.setXYZ(5, x + tickHalf, yBot, z);
    pos.needsUpdate = true;
  };
  return lines;
}

/**
 * Glowing refraction splash/spark hit point with luminous core, halo sprite,
 * and subtle pulsing water-surface ripple ring.
 */
function createSurfaceSparkDot(glowTex, radius = 0.072, color = 0xffffff, withRipple = false) {
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 14), coreMat);
  core.renderOrder = 20;
  group.add(core);

  const haloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(radius * 7.2);
  halo.renderOrder = 19;
  group.add(halo);

  let rippleRing = null;
  if (withRipple) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    rippleRing = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.175, 32), ringMat);
    rippleRing.rotation.x = -Math.PI / 2;
    rippleRing.position.y = 0.015;
    rippleRing.renderOrder = 18;
    group.add(rippleRing);
  }

  group.setColor = (c) => {
    coreMat.color.set(c);
    haloMat.color.set(c);
    if (rippleRing) rippleRing.material.color.set(c);
  };
  group.userData.halo = halo;
  group.userData.rippleRing = rippleRing;
  return group;
}

/**
 * Animated light-pulse photon bead gliding along the refracted rays.
 */
function createPulseBead(glowTex, coreR = 0.052) {
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const core = new THREE.Mesh(new THREE.SphereGeometry(coreR, 10, 10), coreMat);
  core.renderOrder = 21;

  const haloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(coreR * 8.5);
  halo.renderOrder = 20;

  group.add(halo, core);
  group.visible = false;
  group.setColor = (hex) => {
    haloMat.color.set(hex);
  };
  return group;
}

function buildSnellWindowObjects() {
  const group = new THREE.Group();
  group.name = 'snellWindowGroup';

  // Volumetric shimmering upward Snell's Window sky cone spanning ±θ_c from fish to surface
  const coneGeom = new THREE.ConeGeometry(1, 1, 48, 1, true);
  coneGeom.rotateX(Math.PI);
  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vNormal);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorldPos);
        float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.6);
        // Bright near the water surface aperture (vUv.y ~ 0 after rotateX(PI)), softer near fish apex
        float topGrad = smoothstep(1.0, 0.05, vUv.y);
        float rays = 0.78 + 0.22 * sin(vUv.x * 37.699 + uTime * 1.4);
        vec3 col = mix(vec3(0.22, 0.78, 0.98), vec3(0.84, 0.98, 1.0), topGrad * 0.65);
        float alpha = (0.08 + 0.16 * rim) * (0.35 + 0.65 * topGrad) * rays;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const coneMesh = new THREE.Mesh(coneGeom, coneMat);
  coneMesh.renderOrder = 7;
  group.add(coneMesh);

  // Unified full-surface Snell's Window sky portal (r <= 1) + gleaming silver-mirror TIR ceiling (r > 1)
  const portalMat = createSnellPortalSurfaceMaterial();
  const portalSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK_WIDTH - 0.08, TANK_DEPTH_Z - 0.08),
    portalMat
  );
  portalSurface.rotation.x = -Math.PI / 2;
  portalSurface.position.set(TANK_CENTER_X, Y_SURF + 0.014, 0);
  portalSurface.renderOrder = 8;
  group.add(portalSurface);

  // Crisp glowing cyan rim ring around Snell's window perimeter
  const rimGeom = new THREE.RingGeometry(0.955, 1.015, 56);
  rimGeom.rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({
    color: 0xa5f3fc,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const windowRim = new THREE.Mesh(rimGeom, rimMat);
  windowRim.renderOrder = 10;
  group.add(windowRim);

  // Left & right dashed critical boundary rays at ±θ_c
  const edgeLeft = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    COLORS.critCone,
    0.16,
    0.12,
    0.88
  );
  const edgeRight = createDashedLine(
    new THREE.Vector3(),
    new THREE.Vector3(),
    COLORS.critCone,
    0.16,
    0.12,
    0.88
  );
  edgeLeft.renderOrder = 16;
  edgeRight.renderOrder = 16;
  group.add(edgeLeft, edgeRight);

  return { group, coneMesh, coneMat, portalSurface, portalMat, windowRim, edgeLeft, edgeRight };
}

/**
 * Place a floating text sprite and guarantee zero AABB overlap with previously placed labels
 * across all parameter combinations.
 */
function placeNonOverlappingSprite(parent, placedBoxes, text, opts, pos, nudgeDirY = 1) {
  const s = createTextSprite(text, opts);
  const hw = s.scale.x * 0.52;
  const hh = s.scale.y * 0.56;
  const pad = 0.08;

  let x = pos.x;
  let y = pos.y;
  const z = pos.z;

  const overlapsAny = (cx, cy) =>
    placedBoxes.some(
      (b) => Math.abs(cx - b.x) < hw + b.hw + pad && Math.abs(cy - b.y) < hh + b.hh + pad
    );

  if (overlapsAny(x, y)) {
    // Try gentle vertical/horizontal candidate shifts while staying cleanly near the feature
    const candidates = [
      [0, nudgeDirY * (hh * 2 + 0.14)],
      [0, -nudgeDirY * (hh * 2 + 0.14)],
      [0, nudgeDirY * (hh * 4 + 0.26)],
      [0, -nudgeDirY * (hh * 4 + 0.26)],
      [hw * 1.45, 0],
      [-hw * 1.45, 0],
      [hw * 1.2, nudgeDirY * (hh * 2 + 0.14)],
      [-hw * 1.2, nudgeDirY * (hh * 2 + 0.14)],
      [hw * 1.2, -nudgeDirY * (hh * 2 + 0.14)],
      [-hw * 1.2, -nudgeDirY * (hh * 2 + 0.14)],
    ];
    for (const [dx, dy] of candidates) {
      if (!overlapsAny(x + dx, y + dy)) {
        x += dx;
        y += dy;
        break;
      }
    }
  }

  s.position.set(x, y, z);
  parent.add(s);
  placedBoxes.push({ x, y, hw, hh });
  return s;
}

// ─── Image Preview Canvas Renderers ──────────────────────────────────
function drawDepthGaugePreview(ctx, w, h, info) {
  const { realDepth, dApp, dParaxial, nWater, thetaAirDeg } = info;
  ctx.clearRect(0, 0, w, h);

  // Background
  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, w, h);

  const surfY = 30;
  const bottomY = h - 22;
  const maxD = 4.6;
  const toY = (d) => surfY + (clamp(d, 0, maxD) / maxD) * (bottomY - surfY);

  // Sky strip above water
  const skyGrad = ctx.createLinearGradient(0, 0, 0, surfY);
  skyGrad.addColorStop(0, '#0f172a');
  skyGrad.addColorStop(1, '#1e3a5f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, surfY);

  // Underwater gradient
  const waterGrad = ctx.createLinearGradient(0, surfY, 0, h);
  waterGrad.addColorStop(0, 'rgba(14, 165, 233, 0.28)');
  waterGrad.addColorStop(1, 'rgba(12, 74, 110, 0.42)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, surfY, w, h - surfY);

  // Depth grid lines (1m, 2m, 3m, 4m)
  ctx.font = "9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let m = 1; m <= 4; m += 1) {
    const gy = toY(m);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(28, gy);
    ctx.lineTo(w - 8, gy);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillText(`${m}m`, 6, gy);
  }

  // Water surface wave line
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 6) {
    const wy = surfY + Math.sin(x * 0.09) * 1.4;
    if (x === 0) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();
  ctx.fillStyle = '#bae6fd';
  ctx.font = "600 9.5px 'Inter', sans-serif";
  ctx.textAlign = 'center';
  ctx.fillText(`Water Surface (n = ${nWater.toFixed(2)})`, w / 2, 14);

  const leftX = w * 0.34;
  const rightX = w * 0.72;
  const realY = toY(realDepth);
  const appY = toY(dApp);
  const parY = toY(dParaxial);

  // Paraxial d/n dashed reference tick mark
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(rightX - 38, parY);
  ctx.lineTo(rightX + 38, parY);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#fcd34d';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`d/n = ${dParaxial.toFixed(2)}m`, w - 6, parY - 2);

  // Left vertical bar (Real Depth)
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(leftX, surfY + 1);
  ctx.lineTo(leftX, realY);
  ctx.stroke();

  // Right vertical bar (Apparent Depth)
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rightX, surfY + 1);
  ctx.lineTo(rightX, appY);
  ctx.stroke();

  // Tiny canvas fish icon helper
  const drawMiniFish = (fx, fy, fill, stroke, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fx, fy);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.lineTo(-19, -5.5);
    ctx.lineTo(-19, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(6.5, -1.2, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawMiniFish(leftX, realY, '#f97316', '#ffedd5', 1.0);
  drawMiniFish(rightX, appY, '#22d3ee', '#cffafe', 0.85);

  // Column labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = "600 10px 'JetBrains Mono', monospace";
  ctx.fillStyle = '#fdba74';
  ctx.fillText(`Real d = ${realDepth.toFixed(1)}m`, leftX, bottomY + 5);
  ctx.fillStyle = '#67e8f9';
  ctx.fillText(`App d' = ${dApp.toFixed(2)}m`, rightX, bottomY + 5);

  // Subtle corner angle readout
  ctx.fillStyle = 'rgba(203, 213, 225, 0.8)';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`θ_air = ${thetaAirDeg.toFixed(0)}°`, w - 8, h - 24);
}

function drawSnellWindowPreview(ctx, w, h, info) {
  const { thetaCritDeg, thetaWaterDeg, isTir, nWater } = info;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#040a14';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2 - 4;
  const outerR = Math.min(w, h) * 0.39;
  const winR = outerR * clamp(thetaCritDeg / 90, 0.08, 1.0);

  // Outer underwater TIR mirror zone (dark blue-teal reflective ceiling)
  const mirrorGrad = ctx.createRadialGradient(cx, cy, winR * 0.9, cx, cy, outerR);
  mirrorGrad.addColorStop(0, '#0f2942');
  mirrorGrad.addColorStop(0.55, '#091829');
  mirrorGrad.addColorStop(1, '#040b14');
  ctx.fillStyle = mirrorGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fill();

  // Bright fisheye Snell's Window sky dome (θ < θ_c)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, winR, 0, Math.PI * 2);
  ctx.clip();
  const skyGrad = ctx.createRadialGradient(cx, cy - winR * 0.18, 4, cx, cy, winR);
  skyGrad.addColorStop(0, '#f0f9ff');
  skyGrad.addColorStop(0.32, '#7dd3fc');
  skyGrad.addColorStop(0.82, '#0ea5e9');
  skyGrad.addColorStop(1, '#0284c7');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(cx - winR, cy - winR, winR * 2, winR * 2);

  // Subtle zenith sun glow & horizon cloud arcs for instant sky intuition
  ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy - winR * 0.25, Math.max(4, winR * 0.14), 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i += 1) {
    const a = i * (Math.PI / 2) + 0.35;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * winR * 0.52, cy + Math.sin(a) * winR * 0.52, winR * 0.24, 0.3, 2.2);
    ctx.stroke();
  }
  ctx.restore();

  // Critical circle ring
  ctx.strokeStyle = '#67e8f9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, winR, 0, Math.PI * 2);
  ctx.stroke();

  // Outer 90° horizon border + crosshairs
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(cx - outerR, cy);
  ctx.lineTo(cx + outerR, cy);
  ctx.moveTo(cx, cy - outerR);
  ctx.lineTo(cx, cy + outerR);
  ctx.stroke();
  ctx.setLineDash([]);

  // Current ray viewing angle marker along +X axis
  const rayR = outerR * clamp(thetaWaterDeg / 90, 0, 1);
  const mx = cx + rayR;
  const my = cy;
  ctx.fillStyle = isTir ? 'rgba(251, 113, 133, 0.35)' : 'rgba(52, 211, 153, 0.35)';
  ctx.beginPath();
  ctx.arc(mx, my, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isTir ? '#fb7185' : '#34d399';
  ctx.beginPath();
  ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#070c16';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Labels
  ctx.font = "600 9.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#67e8f9';
  ctx.fillText(`θc = ${thetaCritDeg.toFixed(1)}° (n = ${nWater.toFixed(2)})`, cx, cy + outerR + 5);

  ctx.fillStyle = isTir ? '#fda4af' : '#0f172a';
  ctx.font = "700 9px 'Inter', sans-serif";
  ctx.textBaseline = 'middle';
  if (isTir) {
    ctx.fillText('TIR', cx - outerR * 0.72, cy - 10);
  } else {
    ctx.fillText('SKY', cx, cy + winR * 0.45);
  }
}

function drawSpearLaserPreview(ctx, w, h, info) {
  const { realDepth, nWater, thetaAirDeg, thetaWaterDeg, missDeltaY, hasObliqueMiss } = info;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#070c16';
  ctx.fillRect(0, 0, w, h);

  const surfY = 44;
  const bottomY = h - 18;

  // Sky strip above water
  const skyGrad = ctx.createLinearGradient(0, 0, 0, surfY);
  skyGrad.addColorStop(0, '#0f172a');
  skyGrad.addColorStop(1, '#1e3a5f');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, surfY);

  // Underwater gradient
  const waterGrad = ctx.createLinearGradient(0, surfY, 0, h);
  waterGrad.addColorStop(0, 'rgba(14, 165, 233, 0.28)');
  waterGrad.addColorStop(1, 'rgba(12, 74, 110, 0.44)');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, surfY, w, h - surfY);

  // Water surface wave line
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let x = 0; x <= w; x += 6) {
    const wy = surfY + Math.sin(x * 0.1) * 1.2;
    if (x === 0) ctx.moveTo(x, wy);
    else ctx.lineTo(x, wy);
  }
  ctx.stroke();

  const thetaA = degToRad(thetaAirDeg);
  const thetaW = degToRad(thetaWaterDeg);
  const sinA = Math.sin(thetaA);
  const cosA = Math.max(1e-4, Math.cos(thetaA));
  const cosW = Math.max(1e-4, Math.cos(thetaW));
  const tanW = Math.tan(thetaW);

  // Choose preview geometry so fish, surface entry, and observer ALWAYS fit cleanly inside canvas
  const fishX = w * 0.30;
  const maxDepthPx = bottomY - surfY - 8;
  const desiredDepthPx = 28 + ((realDepth - 1.0) / 3.5) * (maxDepthPx - 28);
  const maxHitSpan = w * 0.40;
  const dPx = tanW > 0.02 ? Math.min(desiredDepthPx, maxHitSpan / tanW) : desiredDepthPx;
  const realY = surfY + Math.max(22, dPx);
  const effD = realY - surfY;
  const hitX = fishX + effD * tanW;

  // Observer aim origin above water along exact angle θ_air
  const obsClip = clipRayToBox(hitX, surfY, sinA, -cosA, 16, w - 18, 12, surfY, 52);
  const obsX = obsClip.x;
  const obsY = obsClip.y;

  // Exact apparent fish & spear crossing above fishX on the same straight aim line
  const ratio = cosA / cosW;
  const dAppPx = nWater > 1.005 ? (effD * ratio * ratio * ratio) / nWater : effD;
  const dxAppPx = nWater > 1.005 ? effD * tanW * (1 - ratio * ratio) : 0;
  const appX = fishX + dxAppPx;
  const appY = surfY + dAppPx;
  const spearAtFishY = hasObliqueMiss ? surfY + (effD * cosA) / (nWater * cosW) : realY;

  // Vertical dashed normal at water entry
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(hitX, surfY - 24);
  ctx.lineTo(hitX, Math.min(h - 10, surfY + effD * 0.72));
  ctx.stroke();
  ctx.restore();

  // 1. Straight Spear trajectory (rose-amber dashed line straight through apparent fish!)
  const spearEnd = clipRayToBox(hitX, surfY, -sinA, cosA, 14, w - 12, surfY, h - 10, 140);
  ctx.save();
  ctx.setLineDash([5, 3]);
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(obsX, obsY);
  ctx.lineTo(spearEnd.x, spearEnd.y);
  ctx.stroke();
  ctx.restore();

  // Tiny arrow tip along spear past fishX
  if (hasObliqueMiss) {
    const tipDist = Math.min(spearEnd.t - 2, Math.hypot(fishX - hitX, spearAtFishY - surfY) + 14);
    const tx = hitX - sinA * tipDist;
    const ty = surfY + cosA * tipDist;
    const ang = Math.atan2(cosA, -sinA);
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - Math.cos(ang - 0.45) * 7, ty - Math.sin(ang - 0.45) * 7);
    ctx.lineTo(tx - Math.cos(ang + 0.45) * 7, ty - Math.sin(ang + 0.45) * 7);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Glowing Emerald Laser Beam (same air line -> bends TOWARD normal -> HITS REAL FISH!)
  ctx.save();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.32)';
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(obsX, obsY);
  ctx.lineTo(hitX, surfY);
  ctx.lineTo(fishX, realY);
  ctx.stroke();

  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(obsX, obsY);
  ctx.lineTo(hitX, surfY);
  ctx.lineTo(fishX, realY);
  ctx.stroke();
  ctx.restore();

  // Tiny mini-fish helper
  const drawMiniFish = (fx, fy, fill, stroke, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(fx, fy);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(-15, -4.4);
    ctx.lineTo(-15, 4.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  // Apparent Ghost Fish (cyan translucent target)
  if (nWater > 1.005) {
    drawMiniFish(appX, appY, '#22d3ee', '#cffafe', 0.62);
  }
  // Real Fish (orange)
  drawMiniFish(fishX, realY, '#f97316', '#ffedd5', 1.0);

  // Emerald Bullseye Ring on Real Fish
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(fishX, realY, 11, 0, Math.PI * 2);
  ctx.stroke();

  // Observer / Laser Emitter dot above water
  ctx.fillStyle = '#34d399';
  ctx.beginPath();
  ctx.arc(obsX, obsY, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Surface refraction point spark
  ctx.fillStyle = '#a7f3d0';
  ctx.beginPath();
  ctx.arc(hitX, surfY, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Miss distance vertical bracket right at fishX
  if (hasObliqueMiss && realY - spearAtFishY > 6) {
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(fishX, spearAtFishY);
    ctx.lineTo(fishX, realY - 6);
    ctx.moveTo(fishX - 4, spearAtFishY);
    ctx.lineTo(fishX + 4, spearAtFishY);
    ctx.stroke();

    ctx.fillStyle = '#fda4af';
    ctx.font = "700 9px 'JetBrains Mono', monospace";
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`MISS Δy=${missDeltaY.toFixed(2)}m`, Math.max(84, fishX - 10), Math.max(surfY + 10, spearAtFishY - 4));
  }

  // Labels & Reversibility pill
  ctx.fillStyle = '#6ee7b7';
  ctx.font = "700 9px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(hasObliqueMiss ? 'LASER HIT!' : 'BOTH HIT!', fishX + 15, realY + 2);

  ctx.fillStyle = '#a7f3d0';
  ctx.font = "600 8.8px 'JetBrains Mono', monospace";
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('⇄ Reversible Light Path', 7, 6);

  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`θa=${thetaAirDeg.toFixed(0)}° → θw=${thetaWaterDeg.toFixed(1)}°`, w - 7, h - 4);
}

// ─── Experiment Module Definition ────────────────────────────────────
export default {
  id: 'fishWater',
  title: 'Apparent Depth (Fish in Water)',
  shortTitle: 'Fish in Water',
  formulaPreview: 'd′ ≈ d / n',
  description:
    'Trace refracted rays from a fish through a water surface to see why it looks shallower (d′ ≈ d/n), test Spear vs. Laser Aim via reversibility of light, and flip underwater to view Snell’s Window and total internal reflection.',
  iconSvg: ICON_SVG,
  hideOpticalBench: true,
  sceneBackground: 0x06101d,
  cameraPreset: {
    pos3D: [0.6, 4.6, 15.8],
    target3D: [0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
    view2D: 'side',
    orthoHeight: 10.6,
    target2D: [0.2, BENCH_CONSTANTS.OPTICAL_AXIS_Y + 0.5, 0],
  },
  defaultParams: {
    viewMode: 'airToFish',
    realDepth: 3.2,
    viewAngle: 26,
    nWater: 1.33,
    showCone: true,
  },
  controls: [
    {
      key: 'viewMode',
      type: 'segmented',
      label: 'Viewing Direction',
      options: [
        { label: 'Air → Fish', value: 'airToFish' },
        { label: 'Spear vs. Laser Aim', value: 'spearLaser' },
        { label: 'Fish → Air (Snell Window)', value: 'fishToAir' },
      ],
    },
    {
      key: 'realDepth',
      type: 'range',
      label: 'Real Depth d',
      min: 1.0,
      max: 4.5,
      step: 0.1,
      unit: 'm',
      decimals: 1,
    },
    {
      key: 'viewAngle',
      type: 'range',
      label: 'Viewing Angle θ',
      min: 0,
      max: 76,
      step: 1,
      unit: '°',
      hint: 'Near 0° obeys d′ ≈ d/n · Larger angles shift fish shallower!',
    },
    {
      key: 'nWater',
      type: 'range',
      label: 'Liquid Index n',
      min: 1.0,
      max: 1.6,
      step: 0.01,
      decimals: 2,
      hint: 'Water ≈ 1.33 · Glycerol ≈ 1.47',
    },
    {
      key: 'showCone',
      type: 'toggle',
      label: 'Show 2nd Ray & Depth Guides',
      hint: 'Display narrow ray pair locating exact virtual image intersection',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'fishWaterExperiment';
    scene.add(root);

    const glowTex = createGlowSpriteTexture('#ffffff', 'rgba(186, 230, 253, 0.85)', 'rgba(56, 189, 248, 0.0)');

    // 1. Jewel-like frameless glass aquarium + studio plinth + living underwater world
    const tank = buildWaterTank();
    root.add(tank.tankGroup);

    // 2. Sculpted 3D tropical clownfish & ethereal holographic virtual fish
    const realFish = buildFishMesh({ ghost: false });
    const ghostFish = buildFishMesh({ ghost: true });
    root.add(realFish, ghostFish);

    // 3. Detailed glossy 3D observer eye (airToFish & spearLaser modes)
    const eyeObj = buildObserverEye();
    root.add(eyeObj);

    // 3b. Spear vs. Laser Aim 3D hero props (harpoon spear, handheld emerald laser pointer, bullseye target)
    const spearObj = buildHarpoonSpear(glowTex);
    const laserPointerObj = buildLaserPointer(glowTex);
    const bullseyeTarget = buildBullseyeTarget(glowTex);
    spearObj.visible = false;
    laserPointerObj.visible = false;
    bullseyeTarget.visible = false;
    root.add(spearObj, laserPointerObj, bullseyeTarget);

    // 4. Radiant Snell's Window portal + silver-mirror TIR surface (fishToAir mode)
    const snellWin = buildSnellWindowObjects();
    root.add(snellWin.group);

    // 5. Primary & secondary luminous laser rays
    const rayWater1 = createLaserRay(COLORS.waterRay, 0.038, 0.115);
    const rayAir1 = createLaserRay(COLORS.airRay, 0.038, 0.115);
    const rayWater2 = createLaserRay(COLORS.secondRay, 0.024, 0.068);
    const rayAir2 = createLaserRay(COLORS.airRay, 0.024, 0.068);
    const rayRefl = createLaserRay(COLORS.tirRay, 0.034, 0.105);
    const rayBounce2 = createLaserRay(COLORS.tirRay, 0.028, 0.085);
    root.add(rayWater1, rayAir1, rayWater2, rayAir2, rayRefl, rayBounce2);

    // Direction cones
    const coneW1 = createDirCone(COLORS.waterRay, 0.075, 0.2);
    const coneA1 = createDirCone(COLORS.airRay, 0.075, 0.2);
    const coneRefl = createDirCone(COLORS.tirRay, 0.075, 0.2);
    root.add(coneW1, coneA1, coneRefl);

    // Glowing water-surface splash/spark dots & virtual intersection marker
    const hitDot1 = createSurfaceSparkDot(glowTex, 0.072, 0xe0f2fe, true);
    const hitDot2 = createSurfaceSparkDot(glowTex, 0.048, COLORS.secondRay, false);
    const appDot = createSurfaceSparkDot(glowTex, 0.064, COLORS.virtualExt, false);
    root.add(hitDot1, hitDot2, appDot);

    // Animated photon light-pulse beads travelling along primary & secondary rays
    const primaryBeads = [];
    for (let i = 0; i < 4; i += 1) {
      const bead = createPulseBead(glowTex, 0.048);
      root.add(bead);
      primaryBeads.push(bead);
    }
    const secondaryBeads = [];
    for (let i = 0; i < 2; i += 1) {
      const bead = createPulseBead(glowTex, 0.034);
      root.add(bead);
      secondaryBeads.push(bead);
    }

    // 6. Dashed virtual extensions, surface normal, horizontal guides & shift indicator
    const extLine1 = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.virtualExt,
      0.16,
      0.11,
      0.92
    );
    const extLine2 = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.virtualExt,
      0.14,
      0.11,
      0.78
    );
    const normalLine = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.normal,
      0.15,
      0.11,
      0.88
    );
    const guideReal = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.realBracket,
      0.12,
      0.1,
      0.65
    );
    const guideApp = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.appBracket,
      0.12,
      0.1,
      0.72
    );
    const shiftLine = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.shiftLine,
      0.12,
      0.09,
      0.75
    );
    extLine1.renderOrder = 16;
    extLine2.renderOrder = 16;
    normalLine.renderOrder = 16;
    guideReal.renderOrder = 15;
    guideApp.renderOrder = 15;
    shiftLine.renderOrder = 15;
    root.add(extLine1, extLine2, normalLine, guideReal, guideApp, shiftLine);

    // 7. Depth comparison brackets & Spear miss-distance bracket
    const realBracket = createBracket(COLORS.realBracket);
    const appBracket = createBracket(COLORS.appBracket);
    const missBracket = createBracket(COLORS.missBracket);
    const spearTrajLine = createDashedLine(
      new THREE.Vector3(),
      new THREE.Vector3(),
      COLORS.spearTraj,
      0.16,
      0.11,
      0.92
    );
    spearTrajLine.renderOrder = 17;
    const missDot = createSurfaceSparkDot(glowTex, 0.062, COLORS.spearAmber, false);
    root.add(realBracket, appBracket, missBracket, spearTrajLine, missDot);

    // 8. Angle arcs
    const arcWater = createArcLine(COLORS.arcWater, 0.92);
    const arcAir = createArcLine(COLORS.arcAir, 0.92);
    const arcCrit = createArcLine(COLORS.arcCrit, 0.85);
    const arcTir = createArcLine(COLORS.arcTir, 0.92);
    root.add(arcWater, arcAir, arcCrit, arcTir);

    // Dynamic text label container (cleanly rebuilt & disposed on update)
    const labelGroup = new THREE.Group();
    root.add(labelGroup);

    // Collect every shader material & manually-bound texture for leak-free disposal
    const allTimeShaderMats = [
      ...tank.customShaderMats,
      ...(ghostFish.userData.shaderMats || []),
      snellWin.coneMat,
      snellWin.portalMat,
    ];
    const manualTextures = [
      glowTex,
      ...tank.extraTextures,
      ...(realFish.userData.extraTextures || []),
      ...(eyeObj.userData.extraTextures || []),
    ];

    state = {
      root,
      ui,
      tank,
      realFish,
      ghostFish,
      eyeObj,
      spearObj,
      laserPointerObj,
      bullseyeTarget,
      snellWin,
      rayWater1,
      rayAir1,
      rayWater2,
      rayAir2,
      rayRefl,
      rayBounce2,
      coneW1,
      coneA1,
      coneRefl,
      hitDot1,
      hitDot2,
      appDot,
      missDot,
      primaryBeads,
      secondaryBeads,
      extLine1,
      extLine2,
      normalLine,
      guideReal,
      guideApp,
      shiftLine,
      spearTrajLine,
      realBracket,
      appBracket,
      missBracket,
      arcWater,
      arcAir,
      arcCrit,
      arcTir,
      labelGroup,
      allTimeShaderMats,
      manualTextures,
      fishBaseY: Y_SURF - 3.2 * WORLD_PER_M,
      ghostBaseY: Y_SURF - (3.2 / 1.33) * WORLD_PER_M,
      ghostVisible: true,
      bullseyeActive: false,
      spearAnim: {
        active: false,
        baseTipPos: new THREE.Vector3(),
        dir: new THREE.Vector3(0, -1, 0),
        maxStroke: 0.08,
      },
      // Active ray segment cache for zero-allocation photon pulse animation in tick()
      pulsePrimary: {
        active: false,
        seg1Start: new THREE.Vector3(),
        seg1End: new THREE.Vector3(),
        seg1Color: COLORS.waterRay,
        hasSeg2: false,
        seg2Start: new THREE.Vector3(),
        seg2End: new THREE.Vector3(),
        seg2Color: COLORS.airRay,
        seg2SpeedMul: 1.33,
      },
      pulseSecondary: {
        active: false,
        seg1Start: new THREE.Vector3(),
        seg1End: new THREE.Vector3(),
        seg1Color: COLORS.secondRay,
        hasSeg2: true,
        seg2Start: new THREE.Vector3(),
        seg2End: new THREE.Vector3(),
        seg2Color: COLORS.airRay,
        seg2SpeedMul: 1.33,
      },
    };
  },

  update(params) {
    if (!state) return;

    const viewMode =
      params.viewMode === 'fishToAir'
        ? 'fishToAir'
        : params.viewMode === 'spearLaser'
          ? 'spearLaser'
          : 'airToFish';
    const realDepth = clamp(Number(params.realDepth ?? 3.2), 1.0, 4.5);
    const viewAngleDeg = clamp(Number(params.viewAngle ?? 26), 0, 76);
    const nWater = clamp(Number(params.nWater ?? 1.33), 1.0, 1.6);
    const showCone = Boolean(params.showCone ?? true);

    const dWorld = realDepth * WORLD_PER_M;
    const yFish = Y_SURF - dWorld;
    const dParaxial = realDepth / nWater;
    const critRad = nWater > 1.0005 ? Math.asin(1 / nWater) : Math.PI / 2;
    const critDeg = radToDeg(critRad);

    // Subtle visual tint & caustic richness shift with refractive index
    const idxFrac = clamp((nWater - 1.0) / 0.6, 0, 1);
    state.tank.waterBodyMat.opacity = 0.05 + idxFrac * 0.16;
    state.tank.surfMat.uniforms.uOpacity.value = 0.24 + idxFrac * 0.28;
    state.tank.aquaBackdropMat.uniforms.uTintStrength.value = 0.22 + idxFrac * 0.85;
    const causticStrength = 0.25 + idxFrac * 0.92;
    for (const mat of state.tank.customShaderMats) {
      if (mat.uniforms && mat.uniforms.uCausticStrength) {
        mat.uniforms.uCausticStrength.value = causticStrength;
      }
    }
    for (const entry of state.tank.godRayMats) {
      entry.mat.uniforms.uIntensity.value = entry.baseIntensity * (0.42 + idxFrac * 0.72);
    }

    // Position real fish at exact (X_FISH, yFish, 0)
    state.fishBaseY = yFish;
    state.realFish.position.set(X_FISH, yFish, 0);
    state.realFish.rotation.z = viewMode === 'fishToAir' ? 0.35 : 0.08;

    // Clear previous dynamic labels safely
    while (state.labelGroup.children.length > 0) {
      const child = state.labelGroup.children[0];
      state.labelGroup.remove(child);
      disposeObject3D(child);
    }

    // Track placed label bounding boxes to guarantee ZERO overlaps across all slider values
    const placedBoxes = [];

    // Dynamic liquid refractive index label inside bottom-right of tank
    const liquidText =
      Math.abs(nWater - 1.33) < 0.02
        ? `Water (n = ${nWater.toFixed(2)})`
        : Math.abs(nWater - 1.47) < 0.02
          ? `Glycerol (n = ${nWater.toFixed(2)})`
          : `Liquid (n = ${nWater.toFixed(2)})`;
    placeNonOverlappingSprite(
      state.labelGroup,
      placedBoxes,
      liquidText,
      {
        fontSize: 22,
        color: '#bae6fd',
        bg: 'rgba(8, 47, 73, 0.74)',
        borderColor: 'rgba(56, 189, 248, 0.38)',
        scale: 0.0095,
      },
      new THREE.Vector3(TANK_RIGHT - 1.55, SAND_TOP_Y + 0.42, 0.08),
      1
    );

    // Reset visibility across modes
    state.ghostFish.visible = false;
    state.eyeObj.visible = false;
    state.spearObj.visible = false;
    state.laserPointerObj.visible = false;
    state.bullseyeTarget.visible = false;
    state.snellWin.group.visible = false;
    state.tank.surfMat.uniforms.uSnellMode.value = 0.0;
    state.rayWater1.visible = false;
    state.rayAir1.visible = false;
    state.rayWater2.visible = false;
    state.rayAir2.visible = false;
    state.rayRefl.visible = false;
    state.rayBounce2.visible = false;
    state.coneW1.visible = false;
    state.coneA1.visible = false;
    state.coneRefl.visible = false;
    state.hitDot1.visible = false;
    state.hitDot2.visible = false;
    state.appDot.visible = false;
    state.missDot.visible = false;
    state.extLine1.visible = false;
    state.extLine2.visible = false;
    state.normalLine.visible = false;
    state.guideReal.visible = false;
    state.guideApp.visible = false;
    state.shiftLine.visible = false;
    state.spearTrajLine.visible = false;
    state.realBracket.visible = false;
    state.appBracket.visible = false;
    state.missBracket.visible = false;
    state.arcWater.visible = false;
    state.arcAir.visible = false;
    state.arcCrit.visible = false;
    state.arcTir.visible = false;
    state.arcWater.material.color.set(COLORS.arcWater);
    state.arcAir.material.color.set(COLORS.arcAir);
    state.ghostVisible = false;
    state.bullseyeActive = false;
    state.spearAnim.active = false;
    state.pulsePrimary.active = false;
    state.pulseSecondary.active = false;
    for (const b of state.primaryBeads) b.visible = false;
    for (const b of state.secondaryBeads) b.visible = false;

    if (viewMode === 'airToFish') {
      // ── MODE 1: Looking AT the fish from air (Apparent Depth) ────────
      const thetaAirRad = degToRad(viewAngleDeg);
      const analytic = analyticApparent(realDepth, thetaAirRad, nWater);
      const thetaWaterRad = analytic.thetaWater;
      const thetaWaterDeg = radToDeg(thetaWaterRad);

      // Exact Snell's law check via opticsMath.snellRefract
      const dirW = new THREE.Vector3(Math.sin(thetaWaterRad), Math.cos(thetaWaterRad), 0);
      const snell = snellRefract(dirW, _normDown, nWater, N_AIR);
      const dirAir = snell.refracted
        ? snell.refracted
        : new THREE.Vector3(Math.sin(thetaAirRad), Math.cos(thetaAirRad), 0);

      const xHit1 = X_FISH + dWorld * Math.tan(thetaWaterRad);

      // Primary ray: Fish -> Surface -> Observer Eye
      _vA.set(X_FISH, yFish, 0);
      _vB.set(xHit1, Y_SURF, 0);
      state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
      placeDirCone(state.coneW1, _vA, _vB, 0.56, COLORS.waterRay);
      state.hitDot1.visible = true;
      state.hitDot1.position.copy(_vB);
      state.hitDot1.setColor(0xe0f2fe);

      const eyeDist = 2.65;
      const eyeClip = clipRayToBox(xHit1, Y_SURF, dirAir.x, dirAir.y, -7.8, 7.6, Y_SURF, 6.9, eyeDist);
      _vC.set(eyeClip.x, eyeClip.y, 0);
      state.rayAir1.setEndpoints(_vB, _vC, 1.0, COLORS.airRay);
      placeDirCone(state.coneA1, _vB, _vC, 0.5, COLORS.airRay);

      // Configure animated light-pulse beads along Fish -> Surface -> Observer Eye
      state.pulsePrimary.active = true;
      state.pulsePrimary.seg1Start.copy(_vA);
      state.pulsePrimary.seg1End.copy(_vB);
      state.pulsePrimary.seg1Color = COLORS.waterRay;
      state.pulsePrimary.hasSeg2 = true;
      state.pulsePrimary.seg2Start.copy(_vB);
      state.pulsePrimary.seg2End.copy(_vC);
      state.pulsePrimary.seg2Color = COLORS.airRay;
      state.pulsePrimary.seg2SpeedMul = nWater;

      // Detailed Glossy 3D Observer Eye aiming straight down along -dirAir
      state.eyeObj.visible = true;
      state.eyeObj.position.set(eyeClip.x + dirAir.x * 0.18, eyeClip.y + dirAir.y * 0.18, 0);
      state.eyeObj.rotation.z = Math.atan2(dirAir.y, dirAir.x);

      // 2nd closely-spaced ray (±2.2° pair clamped cleanly inside critical angle)
      // Intersect backward air extensions of the ray pair to locate exact virtual fish!
      let xApp = X_FISH;
      let yApp = yFish;
      let dAppMeters = realDepth;
      let dxShiftMeters = 0;

      if (nWater <= 1.0005) {
        xApp = X_FISH;
        yApp = yFish;
        dAppMeters = realDepth;
        dxShiftMeters = 0;
      } else {
        const margin = Math.max(0.008, (critRad - thetaWaterRad) * 0.72);
        const step = Math.min(degToRad(RAY_HALF_SPREAD_DEG), margin);
        const tW1 = thetaWaterRad;
        // Pick +step unless too close to critical angle, so both rays refract cleanly into air
        const secW =
          thetaWaterRad + step < critRad - 0.003
            ? thetaWaterRad + step
            : Math.max(0, thetaWaterRad - step);

        const tA1 = Math.asin(clamp(nWater * Math.sin(tW1), -0.9999, 0.9999));
        const tA2 = Math.asin(clamp(nWater * Math.sin(secW), -0.9999, 0.9999));
        const x1 = X_FISH + dWorld * Math.tan(tW1);
        const x2 = X_FISH + dWorld * Math.tan(secW);

        const ix = intersectBackwardExtensions(x1, tA1, x2, tA2);
        if (ix && Number.isFinite(ix.yApp) && ix.dAppWorld > 0.05) {
          xApp = ix.xApp;
          yApp = ix.yApp;
          dAppMeters = ix.dAppWorld / WORLD_PER_M;
          dxShiftMeters = (xApp - X_FISH) / WORLD_PER_M;
        } else {
          dAppMeters = analytic.dApp;
          dxShiftMeters = analytic.dxShift;
          xApp = X_FISH + dxShiftMeters * WORLD_PER_M;
          yApp = Y_SURF - dAppMeters * WORLD_PER_M;
        }

        if (showCone) {
          const xHit2 = x2;
          _vD.set(xHit2, Y_SURF, 0.02);
          state.rayWater2.setEndpoints(new THREE.Vector3(X_FISH, yFish, 0.02), _vD, 0.72, COLORS.secondRay);
          state.hitDot2.visible = true;
          state.hitDot2.position.copy(_vD);

          const air2Clip = clipRayToBox(
            xHit2,
            Y_SURF,
            Math.sin(tA2),
            Math.cos(tA2),
            -7.8,
            7.6,
            Y_SURF,
            6.9,
            eyeDist * 0.94
          );
          const air2End = new THREE.Vector3(air2Clip.x, air2Clip.y, 0.02);
          state.rayAir2.setEndpoints(_vD, air2End, 0.72, COLORS.airRay);

          // Secondary subtle light-pulse beads
          state.pulseSecondary.active = true;
          state.pulseSecondary.hasSeg2 = true;
          state.pulseSecondary.seg1Start.set(X_FISH, yFish, 0.02);
          state.pulseSecondary.seg1End.copy(_vD);
          state.pulseSecondary.seg1Color = COLORS.secondRay;
          state.pulseSecondary.seg2Start.copy(_vD);
          state.pulseSecondary.seg2End.copy(air2End);
          state.pulseSecondary.seg2Color = COLORS.airRay;
          state.pulseSecondary.seg2SpeedMul = nWater;

          // Dashed backward air extensions are strictly collinear with rayAir1 & rayAir2
          // and cross pixel-perfectly right at the ghosted virtual apparent fish (xApp, yApp)!
          state.extLine1.visible = true;
          state.extLine1.setEndpoints(
            new THREE.Vector3(xHit1, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
          state.extLine2.visible = true;
          state.extLine2.setEndpoints(
            new THREE.Vector3(xHit2, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
        } else {
          // Primary dashed backward extension still shown cleanly to virtual image
          state.extLine1.visible = true;
          state.extLine1.setEndpoints(
            new THREE.Vector3(xHit1, Y_SURF, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
        }
      }

      // Position ethereal holographic apparent fish at exact virtual image intersection
      state.ghostVisible = true;
      state.ghostBaseY = yApp;
      state.ghostFish.visible = true;
      state.ghostFish.position.set(xApp, yApp, 0.01);
      state.ghostFish.rotation.z = 0.08;

      state.appDot.visible = true;
      state.appDot.position.set(xApp, yApp, 0.06);

      // Dashed vertical normal at primary surface hit point
      state.normalLine.visible = true;
      state.normalLine.setEndpoints(
        new THREE.Vector3(xHit1, Math.max(SAND_TOP_Y + 0.1, Y_SURF - 1.5), 0.05),
        new THREE.Vector3(xHit1, Y_SURF + 1.55, 0.05)
      );

      // ── Labels: Priority-ordered & cleanly separated across viewAngle = 0°–76° ──
      // 1. Real Fish label neatly below real fish
      placeNonOverlappingSprite(
        state.labelGroup,
        placedBoxes,
        'Real Fish',
        {
          fontSize: 20,
          color: '#ffedd5',
          bg: 'rgba(124, 45, 18, 0.84)',
          borderColor: 'rgba(251, 146, 60, 0.55)',
          scale: 0.008,
        },
        new THREE.Vector3(X_FISH + 0.08, Math.max(SAND_TOP_Y + 0.28, yFish - 0.56), 0.14),
        -1
      );

      // 2. Apparent Image label cleanly LEFT/ABOVE the holographic ghost fish
      if (nWater > 1.005) {
        const appLabelNearSurface = yApp + 0.54 > Y_SURF - 0.24;
        const appLabelX = appLabelNearSurface
          ? Math.min(xHit1 - 1.05, Math.max(-2.15, xApp - 0.35))
          : Math.max(-2.18, xApp - 0.34);
        const appLabelY = appLabelNearSurface ? Y_SURF + 0.44 : yApp + 0.55;
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          'Apparent Image',
          {
            fontSize: 20,
            color: '#cffafe',
            bg: 'rgba(8, 51, 68, 0.86)',
            borderColor: 'rgba(34, 211, 238, 0.58)',
            scale: 0.008,
          },
          new THREE.Vector3(appLabelX, appLabelY, 0.14),
          1
        );
      }

      // 3. Angle arcs & labels: θ_w cleanly on the RIGHT side of surface normal/underwater ray!
      if (viewAngleDeg >= 2) {
        const hitCenter = new THREE.Vector3(xHit1, Y_SURF, 0.06);
        // θ_water measured from -Y (-π/2) toward fish (-X): -π/2 - θ_w
        updateArcXY(state.arcWater, hitCenter, 0.85, -Math.PI / 2 - thetaWaterRad, -Math.PI / 2, 0.08);
        // θ_air measured from +Y (+π/2) toward eye (+X): π/2 - θ_a
        updateArcXY(state.arcAir, hitCenter, 0.92, Math.PI / 2 - thetaAirRad, Math.PI / 2, 0.08);

        // Place θ_w cleanly to the RIGHT of the surface normal (zero overlap with Apparent Image!)
        const thetaWPos = new THREE.Vector3(
          Math.min(TANK_RIGHT - 0.85, xHit1 + 0.96),
          Y_SURF - 0.88,
          0.14
        );
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `θw = ${thetaWaterDeg.toFixed(1)}°`,
          {
            fontSize: 20,
            color: '#7dd3fc',
            bg: 'rgba(8, 13, 24, 0.84)',
            borderColor: 'rgba(56, 189, 248, 0.5)',
            scale: 0.0084,
          },
          thetaWPos,
          -1
        );

        // Place θ_a cleanly inside the upper air wedge (or to the right of ray for small angles)
        let thetaAX;
        let thetaAY;
        if (viewAngleDeg >= 30) {
          const halfA = thetaAirRad * 0.5;
          thetaAX = xHit1 + Math.sin(halfA) * 1.42;
          thetaAY = Y_SURF + Math.cos(halfA) * 1.42;
        } else {
          thetaAX = xHit1 + Math.sin(thetaAirRad) * 0.95 + 0.86;
          thetaAY = Y_SURF + Math.cos(thetaAirRad) * 0.95 + 0.12;
        }
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `θa = ${viewAngleDeg.toFixed(0)}°`,
          {
            fontSize: 20,
            color: '#fde047',
            bg: 'rgba(8, 13, 24, 0.84)',
            borderColor: 'rgba(253, 224, 71, 0.5)',
            scale: 0.0084,
          },
          new THREE.Vector3(Math.min(6.4, thetaAX), thetaAY, 0.14),
          1
        );
      }

      // 4. Vertical depth comparison brackets & guide lines
      if (showCone) {
        const xBracketReal = -4.78;
        const xBracketApp = -3.48;
        state.realBracket.visible = true;
        state.realBracket.setSpan(xBracketReal, Y_SURF, yFish, 0.13, 0.07);
        state.appBracket.visible = true;
        state.appBracket.setSpan(xBracketApp, Y_SURF, yApp, 0.13, 0.07);

        state.guideReal.visible = true;
        state.guideReal.setEndpoints(
          new THREE.Vector3(xBracketReal, yFish, 0.04),
          new THREE.Vector3(X_FISH, yFish, 0.04)
        );
        state.guideApp.visible = true;
        state.guideApp.setEndpoints(
          new THREE.Vector3(xBracketApp, yApp, 0.04),
          new THREE.Vector3(xApp, yApp, 0.04)
        );

        // Label brackets cleanly (generous horizontal clearance between d and d′)
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `d = ${realDepth.toFixed(1)} m`,
          {
            fontSize: 21,
            color: '#fdba74',
            bg: 'rgba(67, 20, 7, 0.86)',
            borderColor: 'rgba(251, 146, 60, 0.55)',
            scale: 0.0082,
          },
          new THREE.Vector3(xBracketReal - 0.14, (Y_SURF + yFish) / 2, 0.14),
          -1
        );
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `d′ = ${dAppMeters.toFixed(2)} m`,
          {
            fontSize: 21,
            color: '#67e8f9',
            bg: 'rgba(8, 51, 68, 0.88)',
            borderColor: 'rgba(34, 211, 238, 0.6)',
            scale: 0.0082,
          },
          new THREE.Vector3(xBracketApp + 0.02, Math.min(Y_SURF - 0.36, (Y_SURF + yApp) / 2), 0.14),
          -1
        );

        // Lateral caustic shift indicator when noticeably displaced
        if (Math.abs(xApp - X_FISH) > 0.18) {
          state.shiftLine.visible = true;
          state.shiftLine.setEndpoints(
            new THREE.Vector3(X_FISH, yApp, 0.05),
            new THREE.Vector3(xApp, yApp, 0.05)
          );
          placeNonOverlappingSprite(
            state.labelGroup,
            placedBoxes,
            `Δx = +${dxShiftMeters.toFixed(2)} m`,
            {
              fontSize: 19,
              color: '#fde68a',
              bg: 'rgba(15, 23, 42, 0.82)',
              borderColor: 'rgba(251, 191, 36, 0.45)',
              scale: 0.0078,
            },
            new THREE.Vector3((X_FISH + xApp) / 2, yApp - 0.54, 0.14),
            -1
          );
        }
      }

      // Live Image Preview (Depth Gauge)
      if (typeof state.ui.setImagePreview === 'function') {
        const isNearNormal = viewAngleDeg <= 15;
        state.ui.setImagePreview({
          title: 'Depth Comparison Gauge',
          badge: nWater <= 1.005 ? 'No Refraction' : isNearNormal ? 'd′ ≈ d / n' : 'Oblique Shift',
          badgeTone: isNearNormal ? '' : 'infinity',
          caption:
            nWater <= 1.005
              ? 'With n = 1.00 (no boundary), the apparent depth equals the real depth.'
              : isNearNormal
                ? `Near normal incidence, apparent depth matches paraxial d/n = ${dParaxial.toFixed(2)} m.`
                : `At θ = ${viewAngleDeg.toFixed(0)}°, exact ray intersection shifts fish ${((1 - dAppMeters / dParaxial) * 100).toFixed(0)}% shallower than d/n!`,
          draw: (ctx, w, h) =>
            drawDepthGaugePreview(ctx, w, h, {
              realDepth,
              dApp: dAppMeters,
              dParaxial,
              nWater,
              thetaAirDeg: viewAngleDeg,
            }),
        });
      }

      // Lab Graph (2 modes: d' vs d, and d' vs θ_air)
      if (typeof state.ui.setGraph === 'function') {
        const ptsMode0Exact = [];
        const ptsMode0Paraxial = [];
        const ptsMode0NoRef = [];
        for (let d = 1.0; d <= 4.5 + 1e-6; d += 0.25) {
          ptsMode0Exact.push({ x: d, y: analyticApparent(d, thetaAirRad, nWater).dApp });
          ptsMode0Paraxial.push({ x: d, y: d / nWater });
          ptsMode0NoRef.push({ x: d, y: d });
        }

        const ptsMode1 = [];
        for (let a = 0; a <= 76; a += 1) {
          ptsMode1.push({ x: a, y: analyticApparent(realDepth, degToRad(a), nWater).dApp });
        }

        const slopeNow = analyticApparent(1.0, thetaAirRad, nWater).dApp;

        state.ui.setGraph({
          modes: [
            {
              tabLabel: "d′ vs d",
              title: 'Apparent Depth d′ vs Real Depth d',
              subtitle: `Slope 1/n = ${(1 / nWater).toFixed(3)} (paraxial) · Active θ = ${viewAngleDeg.toFixed(0)}°`,
              xLabel: 'Real Depth d (m)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 1.0,
              xMax: 4.5,
              yMin: 0,
              yMax: 4.5,
              xTicks: 7,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(1)}`,
              formatY: (v) => `${v.toFixed(1)}`,
              series: [
                { points: ptsMode0NoRef, color: 'rgba(148, 163, 184, 0.35)', width: 1.2, dash: [2, 3] },
                { points: ptsMode0Paraxial, color: 'rgba(251, 191, 36, 0.85)', width: 1.6, dash: [5, 3] },
                { points: ptsMode0Exact, color: '#22d3ee', width: 2.3 },
              ],
              currentPoint: {
                x: realDepth,
                y: analytic.dApp,
                color: '#67e8f9',
              },
              badgeText: `d′/d = ${slopeNow.toFixed(3)} · 1/n = ${(1 / nWater).toFixed(3)}`,
            },
            {
              tabLabel: "d′ vs θ_air",
              title: 'Apparent Depth d′ vs Viewing Angle θ_air',
              subtitle: `Exact caustic intersection at d = ${realDepth.toFixed(1)} m, n = ${nWater.toFixed(2)}`,
              xLabel: 'Viewing Angle θ_air (°)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 0,
              xMax: 76,
              yMin: 0,
              yMax: Math.max(1.2, realDepth * 1.15),
              xTicks: 4,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(0)}°`,
              formatY: (v) => `${v.toFixed(2)}`,
              guides: [
                {
                  y: dParaxial,
                  color: 'rgba(251, 191, 36, 0.85)',
                  dash: [5, 3],
                  label: `Paraxial d/n = ${dParaxial.toFixed(2)} m`,
                },
                {
                  y: realDepth,
                  color: 'rgba(251, 146, 60, 0.55)',
                  dash: [2, 3],
                  label: `Real d = ${realDepth.toFixed(1)} m`,
                },
              ],
              series: [
                {
                  points: ptsMode1,
                  color: '#22d3ee',
                  width: 2.3,
                  fill: 'rgba(34, 211, 238, 0.1)',
                },
              ],
              currentPoint: {
                x: viewAngleDeg,
                y: analytic.dApp,
                color: viewAngleDeg > 20 ? '#fde047' : '#67e8f9',
              },
              badgeText: `d′(${viewAngleDeg.toFixed(0)}°) = ${analytic.dApp.toFixed(2)} m`,
            },
          ],
        });
      }

      // HUD Readout
      const badge =
        nWater <= 1.005
          ? { text: 'No Refraction (n = 1.00)', tone: 'info' }
          : viewAngleDeg <= 15
            ? { text: 'Paraxial Regime (d′ ≈ d/n)', tone: 'good' }
            : { text: 'Oblique Viewing (Shallower!)', tone: 'warn' };

      const note =
        nWater <= 1.005
          ? 'Same refractive index on both sides of the surface: rays pass straight through and d′ = d.'
          : viewAngleDeg <= 15
            ? `Near normal incidence, d′ ≈ d/n = ${realDepth.toFixed(1)} / ${nWater.toFixed(2)} = ${dParaxial.toFixed(2)} m. Drag Viewing Angle higher to watch the fish shoot upward!`
            : `At θ_air = ${viewAngleDeg.toFixed(0)}°, intersecting the refracted ray pair places the virtual image much shallower (${dAppMeters.toFixed(2)} m) than paraxial d/n (${dParaxial.toFixed(2)} m).`;

      state.ui.setHUD({
        formulaLatex: "d' \\approx \\frac{d}{n} \\quad (\\text{near normal})",
        formulaText: "d′ ≈ d / n   (near normal)",
        badge,
        metrics: [
          { label: 'Real d', value: `${realDepth.toFixed(2)} m`, tone: 'amber' },
          { label: 'Apparent d′', value: `${dAppMeters.toFixed(2)} m`, tone: 'accent' },
          { label: 'Paraxial d/n', value: `${dParaxial.toFixed(2)} m` },
          { label: 'Shift Δx', value: `+${dxShiftMeters.toFixed(2)} m` },
          { label: 'θ_water', value: `${thetaWaterDeg.toFixed(1)}°`, tone: 'accent' },
          { label: 'θ_air', value: `${viewAngleDeg.toFixed(0)}°`, tone: 'amber' },
        ],
        note,
      });
    } else if (viewMode === 'spearLaser') {
      // ── MODE 2: Spear vs. Laser Aim (Reversibility of Light!) ────────
      const thetaAirRad = degToRad(viewAngleDeg);
      const analytic = analyticApparent(realDepth, thetaAirRad, nWater);
      const thetaWaterRad = analytic.thetaWater;
      const thetaWaterDeg = radToDeg(thetaWaterRad);

      const dirAir = new THREE.Vector3(Math.sin(thetaAirRad), Math.cos(thetaAirRad), 0);
      const dirDown = new THREE.Vector3(-dirAir.x, -dirAir.y, 0);
      const xHit1 = X_FISH + dWorld * Math.tan(thetaWaterRad);

      // Compute exact apparent ghost fish position along the backward sightline
      let xApp = X_FISH;
      let yApp = yFish;
      let dAppMeters = realDepth;
      if (nWater > 1.0005) {
        const margin = Math.max(0.008, (critRad - thetaWaterRad) * 0.72);
        const step = Math.min(degToRad(RAY_HALF_SPREAD_DEG), margin);
        const secW =
          thetaWaterRad + step < critRad - 0.003
            ? thetaWaterRad + step
            : Math.max(0, thetaWaterRad - step);
        const tA1 = Math.asin(clamp(nWater * Math.sin(thetaWaterRad), -0.9999, 0.9999));
        const tA2 = Math.asin(clamp(nWater * Math.sin(secW), -0.9999, 0.9999));
        const x2 = X_FISH + dWorld * Math.tan(secW);
        const ix = intersectBackwardExtensions(xHit1, tA1, x2, tA2);
        if (ix && Number.isFinite(ix.yApp) && ix.dAppWorld > 0.05) {
          xApp = ix.xApp;
          yApp = ix.yApp;
          dAppMeters = ix.dAppWorld / WORLD_PER_M;
        } else {
          dAppMeters = analytic.dApp;
          xApp = X_FISH + analytic.dxShift * WORLD_PER_M;
          yApp = Y_SURF - dAppMeters * WORLD_PER_M;
        }
      }

      // Observer launch origin above the water on the exact sightline aimed at Apparent Fish
      const eyeDist = 2.65;
      const eyeClip = clipRayToBox(xHit1, Y_SURF, dirAir.x, dirAir.y, -7.8, 7.2, Y_SURF, 6.75, eyeDist);
      const pObs = new THREE.Vector3(eyeClip.x, eyeClip.y, 0);
      const pHit = new THREE.Vector3(xHit1, Y_SURF, 0);

      // Position Observer Eye slightly above the handheld Emerald Laser Pointer sighting the same line
      const perpUpX = -dirAir.y;
      const perpUpY = dirAir.x;
      state.eyeObj.visible = true;
      state.eyeObj.position.set(
        pObs.x + dirAir.x * 0.24 + perpUpX * 0.36,
        pObs.y + dirAir.y * 0.24 + perpUpY * 0.36,
        0
      );
      state.eyeObj.rotation.z = Math.atan2(dirAir.y, dirAir.x);

      state.laserPointerObj.visible = true;
      state.laserPointerObj.position.copy(pObs);
      state.laserPointerObj.rotation.z = Math.atan2(dirDown.y, dirDown.x);

      // 1. Glowing Emerald Laser Beam: EXACT air sightline -> refracts TOWARD normal -> REAL FISH BULLSEYE!
      const laserSnell = snellRefract(dirDown, _upY, N_AIR, nWater);
      const dirLaserWater = laserSnell.refracted
        ? laserSnell.refracted
        : new THREE.Vector3(-Math.sin(thetaWaterRad), -Math.cos(thetaWaterRad), 0);
      // Verify refracted beam endpoint analytically meets the real fish dead-center
      const tWaterLaser = dWorld / Math.max(1e-4, -dirLaserWater.y);
      const pLaserHitFish = new THREE.Vector3(
        pHit.x + dirLaserWater.x * tWaterLaser,
        pHit.y + dirLaserWater.y * tWaterLaser,
        0
      );

      state.rayAir1.setEndpoints(pObs, pHit, 1.0, COLORS.laserBright);
      state.rayWater1.setEndpoints(pHit, pLaserHitFish, 1.0, COLORS.laserEmerald);
      placeDirCone(state.coneA1, pObs, pHit, 0.50, COLORS.laserBright);
      placeDirCone(state.coneW1, pHit, pLaserHitFish, 0.56, COLORS.laserEmerald);

      state.hitDot1.visible = true;
      state.hitDot1.position.copy(pHit);
      state.hitDot1.setColor(COLORS.laserBright);

      // Animated emerald photon pulses traveling DOWNWARD (slowing to c/n in water!)
      state.pulsePrimary.active = true;
      state.pulsePrimary.seg1Start.copy(pObs);
      state.pulsePrimary.seg1End.copy(pHit);
      state.pulsePrimary.seg1Color = COLORS.laserBright;
      state.pulsePrimary.hasSeg2 = true;
      state.pulsePrimary.seg2Start.copy(pHit);
      state.pulsePrimary.seg2End.copy(pLaserHitFish);
      state.pulsePrimary.seg2Color = COLORS.laserEmerald;
      state.pulsePrimary.seg2SpeedMul = 1 / nWater;

      // Pulsing emerald bullseye target reticle locked onto the Real Clownfish
      state.bullseyeActive = true;
      state.bullseyeTarget.visible = true;
      state.bullseyeTarget.position.set(X_FISH, yFish, 0.28);

      // 2. Straight Mechanical Spear: EXACT same initial air line -> straight through Apparent Fish -> MISSES HIGH!
      const spearClip = clipRayToBox(
        xHit1,
        Y_SURF,
        dirDown.x,
        dirDown.y,
        TANK_LEFT + 0.08,
        TANK_RIGHT - 0.08,
        SAND_TOP_Y + 0.08,
        Y_SURF + 5.0,
        12.0
      );
      const pSpearObsZ = new THREE.Vector3(pObs.x, pObs.y, 0.055);
      const pSpearEndZ = new THREE.Vector3(spearClip.x, spearClip.y, 0.055);

      state.spearTrajLine.visible = true;
      state.spearTrajLine.setEndpoints(pSpearObsZ, pSpearEndZ, COLORS.spearTraj, 0.92);

      // Animated warm rose-amber spear trajectory tracer beads (straight line, no refraction!)
      state.pulseSecondary.active = true;
      state.pulseSecondary.hasSeg2 = false;
      state.pulseSecondary.seg1Start.copy(pSpearObsZ);
      state.pulseSecondary.seg1End.copy(pSpearEndZ);
      state.pulseSecondary.seg1Color = COLORS.spearAmber;
      state.pulseSecondary.seg2SpeedMul = 1.0;

      // Exact height where straight spear crosses directly above the real fish at x = X_FISH
      const hasObliqueMiss = nWater > 1.005 && viewAngleDeg >= 1;
      const cosA = Math.max(1e-4, Math.cos(thetaAirRad));
      const cosW = Math.max(1e-4, Math.cos(thetaWaterRad));
      const dSpearAtFishX = hasObliqueMiss ? (realDepth * cosA) / (nWater * cosW) : realDepth;
      const missDeltaY = Math.max(0, realDepth - dSpearAtFishX);
      const ySpearAtFishX = Y_SURF - dSpearAtFishX * WORLD_PER_M;

      // Exact lower angle needed for a mechanical spear to actually hit the real fish
      const aimRealFishRad = Math.atan2(pObs.x - X_FISH, Math.max(1e-4, pObs.y - yFish));
      const aimLowerDeg = Math.max(0, viewAngleDeg - radToDeg(aimRealFishRad));

      // Place sleek metallic 3D Harpoon Spear cleanly straddling the Apparent Fish & sailing HIGH above Real Fish
      const obsToHit = pObs.distanceTo(pHit);
      const tMissFromHit = dWorld / Math.max(1e-4, nWater * cosW);
      const sMiss = obsToHit + tMissFromHit;
      const sEnd = obsToHit + spearClip.t;
      const spearLen = state.spearObj.userData.length || 1.88;
      let sTipBase;
      if (hasObliqueMiss) {
        sTipBase = clamp(sMiss + 0.56, Math.min(sEnd - 0.14, spearLen + 0.12), sEnd - 0.14);
      } else {
        sTipBase = clamp(obsToHit + dWorld - 0.18, Math.min(sEnd - 0.16, spearLen + 0.12), sEnd - 0.16);
      }
      const maxStroke = Math.min(0.09, Math.max(0.0, sEnd - sTipBase - 0.08));

      state.spearObj.visible = true;
      state.spearAnim.active = true;
      state.spearAnim.baseTipPos.copy(pObs).addScaledVector(dirDown, sTipBase);
      state.spearAnim.baseTipPos.z = 0.06;
      state.spearAnim.dir.copy(dirDown);
      state.spearAnim.maxStroke = maxStroke;
      state.spearObj.position.copy(state.spearAnim.baseTipPos);
      state.spearObj.rotation.z = Math.atan2(dirDown.y, dirDown.x);

      // Position Translucent Holographic Apparent Ghost Fish right along the straight spear aim line
      state.ghostVisible = nWater > 1.005;
      state.ghostBaseY = yApp;
      state.ghostFish.visible = nWater > 1.005;
      state.ghostFish.position.set(xApp, yApp, 0.01);
      state.ghostFish.rotation.z = 0.08;

      state.appDot.visible = nWater > 1.005;
      state.appDot.position.set(xApp, yApp, 0.06);

      // Vertical surface normal at water entry
      state.normalLine.visible = true;
      state.normalLine.setEndpoints(
        new THREE.Vector3(xHit1, Math.max(SAND_TOP_Y + 0.1, Y_SURF - 1.55), 0.05),
        new THREE.Vector3(xHit1, Y_SURF + 1.55, 0.05)
      );

      // Miss-distance vertical bracket & glowing marker right above the Real Fish!
      if (hasObliqueMiss) {
        state.missBracket.visible = true;
        state.missBracket.setSpan(X_FISH, ySpearAtFishX, yFish, 0.15, 0.09);
        state.missDot.visible = true;
        state.missDot.position.set(X_FISH, ySpearAtFishX, 0.09);
      }

      // ── Crisp Non-Overlapping 3D Labels & Badges ────────────────────
      // 1. Emerald Bullseye Hit Badge right below the Real Clownfish
      placeNonOverlappingSprite(
        state.labelGroup,
        placedBoxes,
        hasObliqueMiss ? 'LASER HITS BULLSEYE!' : 'LASER & SPEAR BOTH HIT!',
        {
          fontSize: 20,
          color: '#a7f3d0',
          bg: 'rgba(6, 78, 59, 0.92)',
          borderColor: 'rgba(52, 211, 153, 0.85)',
          scale: 0.0082,
        },
        new THREE.Vector3(X_FISH + 0.35, Math.max(SAND_TOP_Y + 0.32, yFish - 0.58), 0.18),
        -1
      );

      // 2. Crisp Amber/Rose Spear Miss Badge right above the real fish / miss bracket
      if (hasObliqueMiss) {
        const badgeNearSurf = ySpearAtFishX + 0.56 > Y_SURF - 0.25;
        const missBadgeX = Math.max(TANK_LEFT + 1.85, X_FISH - 0.25);
        const missBadgeY = badgeNearSurf ? Y_SURF + 0.48 : ySpearAtFishX + 0.62;
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `SPEAR MISSES HIGH! (Δy = ${missDeltaY.toFixed(2)} m)`,
          {
            fontSize: 20,
            color: '#fef3c7',
            bg: 'rgba(136, 19, 55, 0.92)',
            borderColor: 'rgba(251, 146, 60, 0.88)',
            scale: 0.0082,
          },
          new THREE.Vector3(missBadgeX, missBadgeY, 0.18),
          1
        );
      } else {
        const edgeText =
          nWater <= 1.005
            ? 'NO REFRACTION (Δy = 0.00 m)'
            : 'θ = 0° NORMAL: STRAIGHT HIT!';
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          edgeText,
          {
            fontSize: 19,
            color: '#fde68a',
            bg: 'rgba(30, 41, 59, 0.88)',
            borderColor: 'rgba(251, 191, 36, 0.65)',
            scale: 0.008,
          },
          new THREE.Vector3(X_FISH + 1.55, Math.min(Y_SURF - 0.42, (Y_SURF + yFish) / 2), 0.18),
          1
        );
      }

      // 3. Apparent Fish (Aim Target) badge near translucent holographic fish
      if (nWater > 1.005) {
        const appNearSurf = yApp + 0.46 > Y_SURF - 0.22;
        const appXLabel = appNearSurf ? Math.min(xHit1 - 0.95, xApp - 0.1) : xApp + 1.25;
        const appYLabel = appNearSurf ? Y_SURF + 0.44 : yApp + 0.12;
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          'Apparent Fish (Aim)',
          {
            fontSize: 19,
            color: '#cffafe',
            bg: 'rgba(8, 51, 68, 0.86)',
            borderColor: 'rgba(34, 211, 238, 0.58)',
            scale: 0.0078,
          },
          new THREE.Vector3(appXLabel, appYLabel, 0.16),
          1
        );
      }

      // 4. Snell's Law angle arcs & labels (θ_a above surface, θ_w bent toward normal below surface)
      if (viewAngleDeg >= 2) {
        state.arcAir.material.color.set(COLORS.laserBright);
        state.arcWater.material.color.set(COLORS.laserEmerald);
        const hitCenter = new THREE.Vector3(xHit1, Y_SURF, 0.06);
        updateArcXY(state.arcAir, hitCenter, 0.92, Math.PI / 2 - thetaAirRad, Math.PI / 2, 0.08);
        updateArcXY(state.arcWater, hitCenter, 0.85, -Math.PI / 2 - thetaWaterRad, -Math.PI / 2, 0.08);

        const thetaAX =
          viewAngleDeg >= 30
            ? xHit1 + Math.sin(thetaAirRad * 0.5) * 1.42
            : xHit1 + Math.sin(thetaAirRad) * 0.95 + 0.86;
        const thetaAY =
          viewAngleDeg >= 30
            ? Y_SURF + Math.cos(thetaAirRad * 0.5) * 1.42
            : Y_SURF + Math.cos(thetaAirRad) * 0.95 + 0.12;
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `θa = ${viewAngleDeg.toFixed(0)}°`,
          {
            fontSize: 20,
            color: '#6ee7b7',
            bg: 'rgba(6, 78, 59, 0.86)',
            borderColor: 'rgba(52, 211, 153, 0.58)',
            scale: 0.0082,
          },
          new THREE.Vector3(Math.min(6.4, thetaAX), thetaAY, 0.15),
          1
        );

        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `θw = ${thetaWaterDeg.toFixed(1)}°`,
          {
            fontSize: 20,
            color: '#a7f3d0',
            bg: 'rgba(6, 78, 59, 0.86)',
            borderColor: 'rgba(16, 185, 129, 0.58)',
            scale: 0.0082,
          },
          new THREE.Vector3(Math.min(TANK_RIGHT - 0.85, xHit1 + 0.98), Y_SURF - 0.92, 0.15),
          -1
        );
      }

      // 5. Optional depth guides when showCone is toggled ON
      if (showCone) {
        const xBracketReal = -4.78;
        const xBracketApp = -3.72;
        state.realBracket.visible = true;
        state.realBracket.setSpan(xBracketReal, Y_SURF, yFish, 0.12, 0.07);
        state.guideReal.visible = true;
        state.guideReal.setEndpoints(
          new THREE.Vector3(xBracketReal, yFish, 0.04),
          new THREE.Vector3(X_FISH, yFish, 0.04)
        );
        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `d = ${realDepth.toFixed(1)} m`,
          {
            fontSize: 19,
            color: '#fdba74',
            bg: 'rgba(67, 20, 7, 0.86)',
            borderColor: 'rgba(251, 146, 60, 0.55)',
            scale: 0.0078,
          },
          new THREE.Vector3(xBracketReal - 0.1, (Y_SURF + yFish) / 2, 0.14),
          -1
        );

        if (nWater > 1.005) {
          state.appBracket.visible = true;
          state.appBracket.setSpan(xBracketApp, Y_SURF, yApp, 0.12, 0.07);
          state.guideApp.visible = true;
          state.guideApp.setEndpoints(
            new THREE.Vector3(xBracketApp, yApp, 0.04),
            new THREE.Vector3(xApp, yApp, 0.04)
          );
          placeNonOverlappingSprite(
            state.labelGroup,
            placedBoxes,
            `d′ = ${dAppMeters.toFixed(2)} m`,
            {
              fontSize: 19,
              color: '#67e8f9',
              bg: 'rgba(8, 51, 68, 0.88)',
              borderColor: 'rgba(34, 211, 238, 0.58)',
              scale: 0.0078,
            },
            new THREE.Vector3(xBracketApp - 0.04, Math.min(Y_SURF - 0.4, (Y_SURF + yApp) / 2), 0.14),
            -1
          );
        }
      }

      // Live Image Preview Window: Reversibility of Light (Spear vs. Laser)
      if (typeof state.ui.setImagePreview === 'function') {
        state.ui.setImagePreview({
          title: 'Reversibility: Spear vs. Laser',
          badge: !hasObliqueMiss
            ? nWater <= 1.005
              ? 'No Refraction'
              : 'Normal: Both Hit'
            : 'Laser Hits · Spear Misses',
          badgeTone: hasObliqueMiss ? 'real' : '',
          caption: hasObliqueMiss
            ? `Reversibility of light: light bent on the way up from fish → eye, so a laser aimed at the apparent fish retraces the exact refracted path to hit bullseye—while a straight spear misses HIGH by ${missDeltaY.toFixed(2)} m and must be aimed below the apparent fish!`
            : nWater <= 1.005
              ? 'With n = 1.00, light does not bend at the surface, so both the straight spear and laser hit the real fish.'
              : 'At θ = 0° (straight down along the normal), there is zero refraction—both spear and laser go straight into the fish! Increase θ to see the spear miss high.',
          draw: (ctx, w, h) =>
            drawSpearLaserPreview(ctx, w, h, {
              realDepth,
              nWater,
              thetaAirDeg: viewAngleDeg,
              thetaWaterDeg,
              missDeltaY,
              hasObliqueMiss,
            }),
        });
      }

      // Lab Graph (Mode 1: Spear Miss Δy vs θ_air with Laser = 0 m bullseye line; Mode 2: Classic d′ vs d)
      if (typeof state.ui.setGraph === 'function') {
        const ptsSpearMiss = [];
        const ptsLaserMiss = [];
        for (let a = 0; a <= 76; a += 1) {
          const radA = degToRad(a);
          const sinW = clamp(Math.sin(radA) / nWater, 0, 0.9999);
          const cosWi = Math.sqrt(Math.max(1e-6, 1 - sinW * sinW));
          const miss =
            nWater > 1.005
              ? Math.max(0, realDepth * (1 - Math.cos(radA) / (nWater * cosWi)))
              : 0;
          ptsSpearMiss.push({ x: a, y: miss });
          ptsLaserMiss.push({ x: a, y: 0 });
        }

        const ptsMode1Exact = [];
        const ptsMode1Paraxial = [];
        for (let d = 1.0; d <= 4.5 + 1e-6; d += 0.25) {
          ptsMode1Exact.push({ x: d, y: analyticApparent(d, thetaAirRad, nWater).dApp });
          ptsMode1Paraxial.push({ x: d, y: d / nWater });
        }

        state.ui.setGraph({
          modes: [
            {
              tabLabel: 'Miss Δy vs θ',
              title: 'Spear Miss Height Δy vs Aim Angle θ_air',
              subtitle: `Laser always hits bullseye (Δy = 0 m) by reversibility · d = ${realDepth.toFixed(1)} m, n = ${nWater.toFixed(2)}`,
              xLabel: 'Aim / Viewing Angle θ_air (°)',
              yLabel: 'Vertical Miss Δy (m)',
              xMin: 0,
              xMax: 76,
              yMin: 0,
              yMax: Math.max(1.2, realDepth * 0.95),
              xTicks: 4,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(0)}°`,
              formatY: (v) => `${v.toFixed(2)}`,
              series: [
                { points: ptsLaserMiss, color: '#34d399', width: 2.2, dash: [4, 3] },
                {
                  points: ptsSpearMiss,
                  color: '#fb7185',
                  width: 2.4,
                  fill: 'rgba(251, 113, 133, 0.14)',
                },
              ],
              currentPoint: {
                x: viewAngleDeg,
                y: missDeltaY,
                color: hasObliqueMiss ? '#fb923c' : '#34d399',
              },
              badgeText: hasObliqueMiss
                ? `Spear Δy = +${missDeltaY.toFixed(2)} m · Laser = 0.00 m`
                : 'Both Hit (Δy = 0.00 m)',
            },
            {
              tabLabel: 'd′ vs d',
              title: 'Apparent Depth d′ vs Real Depth d',
              subtitle: `Slope 1/n = ${(1 / nWater).toFixed(3)} (paraxial) · Active θ = ${viewAngleDeg.toFixed(0)}°`,
              xLabel: 'Real Depth d (m)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 1.0,
              xMax: 4.5,
              yMin: 0,
              yMax: 4.5,
              xTicks: 7,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(1)}`,
              formatY: (v) => `${v.toFixed(1)}`,
              series: [
                { points: ptsMode1Paraxial, color: 'rgba(251, 191, 36, 0.85)', width: 1.6, dash: [5, 3] },
                { points: ptsMode1Exact, color: '#22d3ee', width: 2.3 },
              ],
              currentPoint: {
                x: realDepth,
                y: analytic.dApp,
                color: '#67e8f9',
              },
              badgeText: `d′ = ${dAppMeters.toFixed(2)} m · d/n = ${dParaxial.toFixed(2)} m`,
            },
          ],
        });
      }

      // HUD Readout explaining Reversibility of Light
      const badge = hasObliqueMiss
        ? { text: 'Laser Hits · Spear Misses High!', tone: 'good' }
        : nWater <= 1.005
          ? { text: 'No Refraction — Both Hit!', tone: 'info' }
          : { text: 'Normal Incidence (θ = 0°) — Both Hit!', tone: 'info' };

      const note = hasObliqueMiss
        ? `Reversibility of light: rays from fish → eye bend away from the normal, so an emerald laser aimed back at the apparent fish bends TOWARD the normal (θa = ${viewAngleDeg.toFixed(0)}° → θw = ${thetaWaterDeg.toFixed(1)}°) and hits bullseye! A straight spear passes ${missDeltaY.toFixed(2)} m HIGH above the fish—you must aim ${aimLowerDeg.toFixed(1)}° lower (below the apparent fish)!`
        : nWater <= 1.005
          ? 'With n = 1.00, no refraction occurs at the boundary—the laser does not bend and both spear and laser travel straight to the real fish.'
          : 'Looking straight down (θ = 0°), light hits along the normal with zero bending—so a straight vertical spear hits the fish too. Increase Viewing Angle θ to watch the spear sail high above the fish!';

      state.ui.setHUD({
        formulaLatex: 'n_{\\text{air}}\\sin\\theta_a = n_{\\text{water}}\\sin\\theta_w \\;\\;(\\text{Reversible})',
        formulaText: 'n_air sin θ_a = n_water sin θ_w  (Reversible)',
        badge,
        metrics: [
          { label: 'Real d', value: `${realDepth.toFixed(2)} m`, tone: 'amber' },
          { label: 'Apparent d′', value: `${dAppMeters.toFixed(2)} m`, tone: 'accent' },
          {
            label: 'Spear Miss Δy',
            value: hasObliqueMiss ? `+${missDeltaY.toFixed(2)} m` : '0.00 m',
            tone: hasObliqueMiss ? 'rose' : 'emerald',
          },
          { label: 'Laser Aim', value: 'BULLSEYE', tone: 'emerald' },
          { label: 'Aim θ_air', value: `${viewAngleDeg.toFixed(0)}°`, tone: 'amber' },
          { label: 'Refracted θ_w', value: `${thetaWaterDeg.toFixed(1)}°`, tone: 'emerald' },
        ],
        note,
      });
    } else {
      // ── MODE 2: Looking UP from the fish (Snell's Window & TIR) ──────
      const thetaWaterRad = degToRad(viewAngleDeg);
      const dirW = new THREE.Vector3(Math.sin(thetaWaterRad), Math.cos(thetaWaterRad), 0);
      const snell = snellRefract(dirW, _normDown, nWater, N_AIR);
      const isTir = snell.tir;
      const thetaAirDeg = !isTir && snell.theta2 !== null ? radToDeg(snell.theta2) : null;

      // Radiant Snell's Window sky portal + gleaming silver-mirror TIR surface
      const hasWindow = nWater > 1.0005;
      state.snellWin.group.visible = showCone && hasWindow;
      state.tank.surfMat.uniforms.uSnellMode.value = state.snellWin.group.visible ? 1.0 : 0.0;
      if (state.snellWin.group.visible) {
        const winR = Math.min(7.2, dWorld * Math.tan(critRad));
        const winRz = Math.min(winR, TANK_HALF_Z - 0.08);
        state.snellWin.coneMesh.scale.set(winR, dWorld, winRz);
        state.snellWin.coneMesh.position.set(X_FISH, yFish + dWorld / 2, 0);
        state.snellWin.portalMat.uniforms.uWinCenterX.value = X_FISH;
        state.snellWin.portalMat.uniforms.uWinRx.value = winR;
        state.snellWin.portalMat.uniforms.uWinRz.value = winRz;
        state.snellWin.windowRim.scale.set(winR, 1, winRz);
        state.snellWin.windowRim.position.set(X_FISH, Y_SURF + 0.022, 0);

        // ±θ_c critical boundary dashed rays
        const edgeLen = Math.min(8.5, dWorld / Math.max(0.15, Math.cos(critRad)));
        const exL = X_FISH - Math.sin(critRad) * edgeLen;
        const eyL = yFish + Math.cos(critRad) * edgeLen;
        const exR = X_FISH + Math.sin(critRad) * edgeLen;
        const eyR = yFish + Math.cos(critRad) * edgeLen;
        state.snellWin.edgeLeft.setEndpoints(
          new THREE.Vector3(X_FISH, yFish, 0.03),
          new THREE.Vector3(Math.max(TANK_LEFT, exL), Math.min(Y_SURF, eyL), 0.03)
        );
        state.snellWin.edgeRight.setEndpoints(
          new THREE.Vector3(X_FISH, yFish, 0.03),
          new THREE.Vector3(Math.min(TANK_RIGHT, exR), Math.min(Y_SURF, eyR), 0.03)
        );

        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          `Snell's Window (±${critDeg.toFixed(1)}°)`,
          {
            fontSize: 21,
            color: '#e0f2fe',
            bg: 'rgba(8, 51, 68, 0.88)',
            borderColor: 'rgba(103, 232, 249, 0.62)',
            scale: 0.0086,
          },
          new THREE.Vector3(X_FISH, Y_SURF + 0.48, 0.14),
          1
        );
      }

      // Active ray leaving fish upward-right at viewAngle = θ_water
      const dxSurf = dWorld * Math.tan(thetaWaterRad);
      const xHit = X_FISH + dxSurf;
      const hitsTopSurface = xHit <= TANK_RIGHT;

      if (hitsTopSurface) {
        _vA.set(X_FISH, yFish, 0);
        _vB.set(xHit, Y_SURF, 0);
        state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
        placeDirCone(state.coneW1, _vA, _vB, 0.54, COLORS.waterRay);
        state.hitDot1.visible = true;
        state.hitDot1.position.copy(_vB);
        state.hitDot1.setColor(isTir ? COLORS.tirRay : COLORS.airRay);

        // Dashed normal at xHit
        state.normalLine.visible = true;
        state.normalLine.setEndpoints(
          new THREE.Vector3(xHit, Math.max(SAND_TOP_Y + 0.1, Y_SURF - 1.45), 0.05),
          new THREE.Vector3(xHit, Y_SURF + 1.55, 0.05)
        );

        const hitCenter = new THREE.Vector3(xHit, Y_SURF, 0.06);
        if (viewAngleDeg >= 2) {
          updateArcXY(state.arcWater, hitCenter, 0.78, -Math.PI / 2 - thetaWaterRad, -Math.PI / 2, 0.08);
        }

        if (!isTir && snell.refracted) {
          // Bright transmitted ray into air
          const dirA = snell.refracted;
          const airClip = clipRayToBox(xHit, Y_SURF, dirA.x, dirA.y, -7.8, 7.6, Y_SURF, 6.9, 3.2);
          _vC.set(airClip.x, airClip.y, 0);
          state.rayAir1.setEndpoints(_vB, _vC, 1.0, COLORS.airRay);
          placeDirCone(state.coneA1, _vB, _vC, 0.52, COLORS.airRay);

          // Animated light-pulse beads: Fish -> Surface -> Sky
          state.pulsePrimary.active = true;
          state.pulsePrimary.seg1Start.copy(_vA);
          state.pulsePrimary.seg1End.copy(_vB);
          state.pulsePrimary.seg1Color = COLORS.waterRay;
          state.pulsePrimary.hasSeg2 = true;
          state.pulsePrimary.seg2Start.copy(_vB);
          state.pulsePrimary.seg2End.copy(_vC);
          state.pulsePrimary.seg2Color = COLORS.airRay;
          state.pulsePrimary.seg2SpeedMul = nWater;

          // Faint partial Fresnel reflected ray back down into water
          const refDir = snell.reflected;
          const reflClip = clipRayToBox(xHit, Y_SURF, refDir.x, refDir.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 5.2);
          state.rayRefl.setEndpoints(
            _vB,
            new THREE.Vector3(reflClip.x, reflClip.y, 0.02),
            Math.max(0.22, snell.fresnelR * 0.9),
            COLORS.tirRay
          );

          if (thetaAirDeg !== null && thetaAirDeg >= 2) {
            updateArcXY(state.arcAir, hitCenter, 0.9, Math.PI / 2 - degToRad(thetaAirDeg), Math.PI / 2, 0.08);
            placeNonOverlappingSprite(
              state.labelGroup,
              placedBoxes,
              `θa = ${thetaAirDeg.toFixed(1)}°`,
              {
                fontSize: 21,
                color: '#fde047',
                bg: 'rgba(8, 13, 24, 0.84)',
                borderColor: 'rgba(253, 224, 71, 0.48)',
                scale: 0.0084,
              },
              new THREE.Vector3(Math.min(6.4, xHit + 0.92), Y_SURF + 1.18, 0.14),
              1
            );
          }

          placeNonOverlappingSprite(
            state.labelGroup,
            placedBoxes,
            `θw = ${viewAngleDeg.toFixed(0)}° < θc`,
            {
              fontSize: 20,
              color: '#7dd3fc',
              bg: 'rgba(8, 13, 24, 0.84)',
              borderColor: 'rgba(56, 189, 248, 0.48)',
              scale: 0.0082,
            },
            new THREE.Vector3(Math.min(TANK_RIGHT - 0.95, xHit + 1.05), Y_SURF - 0.92, 0.14),
            -1
          );
        } else {
          // TOTAL INTERNAL REFLECTION back into the tank!
          const refDir = snell.reflected;
          const reflClip = clipRayToBox(xHit, Y_SURF, refDir.x, refDir.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 8.0);
          _vC.set(reflClip.x, reflClip.y, 0);
          state.rayRefl.setEndpoints(_vB, _vC, 1.0, COLORS.tirRay);
          placeDirCone(state.coneRefl, _vB, _vC, 0.5, COLORS.tirRay);

          // Animated light-pulse beads: Fish -> Mirror Surface -> TIR reflection down into water
          state.pulsePrimary.active = true;
          state.pulsePrimary.seg1Start.copy(_vA);
          state.pulsePrimary.seg1End.copy(_vB);
          state.pulsePrimary.seg1Color = COLORS.waterRay;
          state.pulsePrimary.hasSeg2 = true;
          state.pulsePrimary.seg2Start.copy(_vB);
          state.pulsePrimary.seg2End.copy(_vC);
          state.pulsePrimary.seg2Color = COLORS.tirRay;
          state.pulsePrimary.seg2SpeedMul = 1.0;

          // Clean secondary bounce if TIR ray strikes the sandy tank bottom before the wall
          if (reflClip.y <= SAND_TOP_Y + 0.015 && reflClip.x < TANK_RIGHT - 0.08) {
            const b2Clip = clipRayToBox(
              reflClip.x,
              SAND_TOP_Y,
              refDir.x,
              -refDir.y,
              TANK_LEFT,
              TANK_RIGHT,
              SAND_TOP_Y,
              Y_SURF,
              6.0
            );
            state.rayBounce2.setEndpoints(_vC, new THREE.Vector3(b2Clip.x, b2Clip.y, 0), 0.72, COLORS.tirRay);
          }

          // θ_r reflection arc
          updateArcXY(state.arcTir, hitCenter, 0.88, -Math.PI / 2, -Math.PI / 2 + thetaWaterRad, 0.08);
          placeNonOverlappingSprite(
            state.labelGroup,
            placedBoxes,
            `TIR! θw = θr = ${viewAngleDeg.toFixed(0)}°`,
            {
              fontSize: 21,
              color: '#fecdd3',
              bg: 'rgba(136, 19, 55, 0.88)',
              borderColor: 'rgba(251, 113, 133, 0.72)',
              scale: 0.009,
            },
            new THREE.Vector3(Math.min(TANK_RIGHT - 0.4, xHit + 0.1), Y_SURF + 0.62, 0.14),
            1
          );
        }
      } else {
        // Extreme oblique angle reaches right tank wall before surface
        const wallClip = clipRayToBox(X_FISH, yFish, dirW.x, dirW.y, TANK_LEFT, TANK_RIGHT, SAND_TOP_Y, Y_SURF, 10.0);
        _vA.set(X_FISH, yFish, 0);
        _vB.set(wallClip.x, wallClip.y, 0);
        state.rayWater1.setEndpoints(_vA, _vB, 1.0, COLORS.waterRay);
        placeDirCone(state.coneW1, _vA, _vB, 0.55, COLORS.waterRay);

        state.pulsePrimary.active = true;
        state.pulsePrimary.seg1Start.copy(_vA);
        state.pulsePrimary.seg1End.copy(_vB);
        state.pulsePrimary.seg1Color = COLORS.waterRay;
        state.pulsePrimary.hasSeg2 = false;

        placeNonOverlappingSprite(
          state.labelGroup,
          placedBoxes,
          'Hits tank wall',
          {
            fontSize: 20,
            color: '#fde68a',
            bg: 'rgba(15, 23, 42, 0.84)',
            borderColor: 'rgba(251, 191, 36, 0.5)',
            scale: 0.0085,
          },
          new THREE.Vector3(wallClip.x - 0.9, wallClip.y + 0.35, 0.14),
          1
        );
      }

      // Fish label
      placeNonOverlappingSprite(
        state.labelGroup,
        placedBoxes,
        'Fish (Observer)',
        {
          fontSize: 20,
          color: '#ffedd5',
          bg: 'rgba(124, 45, 18, 0.82)',
          borderColor: 'rgba(251, 146, 60, 0.52)',
          scale: 0.008,
        },
        new THREE.Vector3(X_FISH + 0.05, Math.max(SAND_TOP_Y + 0.28, yFish - 0.56), 0.14),
        -1
      );

      // Compute apparent depth if ray exits into air (for consistent readout)
      const dAppFish =
        !isTir && thetaAirDeg !== null ? analyticApparent(realDepth, degToRad(thetaAirDeg), nWater) : null;

      // Live Image Preview: Circular fisheye Snell's Window looking straight up
      if (typeof state.ui.setImagePreview === 'function') {
        state.ui.setImagePreview({
          title: "Fisheye Snell's Window",
          badge: isTir ? 'TIR (Mirror)' : 'Sky Window',
          badgeTone: isTir ? 'real' : '',
          caption: isTir
            ? `θ = ${viewAngleDeg.toFixed(0)}° exceeds critical angle θc = ${critDeg.toFixed(1)}° — water surface acts as a total mirror!`
            : `All sky from horizon to horizon fits inside a bright cone of half-angle θc = ${critDeg.toFixed(1)}°.`,
          draw: (ctx, w, h) =>
            drawSnellWindowPreview(ctx, w, h, {
              thetaCritDeg: critDeg,
              thetaWaterDeg: viewAngleDeg,
              isTir,
              nWater,
            }),
        });
      }

      // Lab Graph (keep both useful modes available!)
      if (typeof state.ui.setGraph === 'function') {
        const refAirRad = !isTir && thetaAirDeg !== null ? degToRad(Math.min(76, thetaAirDeg)) : 0;
        const ptsMode0Exact = [];
        const ptsMode0Paraxial = [];
        for (let d = 1.0; d <= 4.5 + 1e-6; d += 0.25) {
          ptsMode0Exact.push({ x: d, y: analyticApparent(d, refAirRad, nWater).dApp });
          ptsMode0Paraxial.push({ x: d, y: d / nWater });
        }

        const ptsMode1 = [];
        for (let a = 0; a <= 76; a += 1) {
          ptsMode1.push({ x: a, y: analyticApparent(realDepth, degToRad(a), nWater).dApp });
        }

        state.ui.setGraph({
          modes: [
            {
              tabLabel: "d′ vs d",
              title: 'Apparent Depth d′ vs Real Depth d',
              subtitle: `Classic slope 1/n = ${(1 / nWater).toFixed(3)} · Critical angle θc = ${critDeg.toFixed(1)}°`,
              xLabel: 'Real Depth d (m)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 1.0,
              xMax: 4.5,
              yMin: 0,
              yMax: 4.5,
              xTicks: 7,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(1)}`,
              formatY: (v) => `${v.toFixed(1)}`,
              series: [
                { points: ptsMode0Paraxial, color: 'rgba(251, 191, 36, 0.85)', width: 1.6, dash: [5, 3] },
                { points: ptsMode0Exact, color: '#22d3ee', width: 2.3 },
              ],
              currentPoint: {
                x: realDepth,
                y: dAppFish ? dAppFish.dApp : dParaxial,
                color: isTir ? '#fb7185' : '#67e8f9',
              },
              badgeText: `θc = ${critDeg.toFixed(1)}° · 1/n = ${(1 / nWater).toFixed(3)}`,
            },
            {
              tabLabel: "d′ vs θ_air",
              title: 'Apparent Depth d′ vs Viewing Angle θ_air',
              subtitle: `Exact oblique curve at d = ${realDepth.toFixed(1)} m, n = ${nWater.toFixed(2)}`,
              xLabel: 'Viewing Angle θ_air (°)',
              yLabel: 'Apparent Depth d′ (m)',
              xMin: 0,
              xMax: 76,
              yMin: 0,
              yMax: Math.max(1.2, realDepth * 1.15),
              xTicks: 4,
              yTicks: 5,
              formatX: (v) => `${v.toFixed(0)}°`,
              formatY: (v) => `${v.toFixed(2)}`,
              guides: [
                {
                  y: dParaxial,
                  color: 'rgba(251, 191, 36, 0.85)',
                  dash: [5, 3],
                  label: `Paraxial d/n = ${dParaxial.toFixed(2)} m`,
                },
              ],
              series: [{ points: ptsMode1, color: '#22d3ee', width: 2.3 }],
              currentPoint:
                !isTir && thetaAirDeg !== null && thetaAirDeg <= 76 && dAppFish
                  ? { x: thetaAirDeg, y: dAppFish.dApp, color: '#34d399' }
                  : null,
              badgeText: isTir
                ? `TIR (θw = ${viewAngleDeg.toFixed(0)}° > θc)`
                : `θa = ${thetaAirDeg.toFixed(1)}°`,
            },
          ],
        });
      }

      // HUD Readout
      const badge = isTir
        ? { text: 'Total Internal Reflection!', tone: 'alert' }
        : { text: `Inside Snell's Window (θc = ${critDeg.toFixed(1)}°)`, tone: 'good' };
      const note = isTir
        ? `Because θ_water = ${viewAngleDeg.toFixed(0)}° ≥ θc (${critDeg.toFixed(1)}°), zero light escapes to air—100% reflects back down off the surface!`
        : `Ray hits inside Snell’s Window (|θ_water| < ${critDeg.toFixed(1)}°): ${(snell.fresnelT * 100).toFixed(0)}% transmits to air at θ_air = ${thetaAirDeg.toFixed(1)}°.`;

      state.ui.setHUD({
        formulaLatex: '\\sin\\theta_c = \\frac{1}{n_{\\text{water}}}',
        formulaText: 'sin θc = 1 / n_water',
        badge,
        metrics: [
          { label: 'Real d', value: `${realDepth.toFixed(2)} m`, tone: 'amber' },
          {
            label: 'Apparent d′',
            value: dAppFish ? `${dAppFish.dApp.toFixed(2)} m` : 'TIR',
            tone: isTir ? 'rose' : 'accent',
          },
          { label: 'Paraxial d/n', value: `${dParaxial.toFixed(2)} m` },
          {
            label: 'Shift Δx',
            value: dAppFish ? `+${dAppFish.dxShift.toFixed(2)} m` : '—',
          },
          {
            label: 'θ_water',
            value: `${viewAngleDeg.toFixed(0)}°`,
            tone: isTir ? 'rose' : 'accent',
          },
          {
            label: 'Critical θc',
            value: hasWindow ? `${critDeg.toFixed(1)}°` : 'None',
            tone: 'emerald',
          },
        ],
        note,
      });
    }
  },

  tick(elapsed) {
    if (!state) return;

    // 1. Advance all procedural GPU shaders (water surface, caustics, god-rays, hologram, Snell portal)
    for (const mat of state.allTimeShaderMats) {
      if (mat.uniforms && mat.uniforms.uTime) {
        mat.uniforms.uTime.value = elapsed;
      }
    }

    // 2. Sync glowing optical-plane waterline & front glass meniscus ribbon with exact surface wave
    const linePos = state.tank.surfaceLine.geometry.attributes.position;
    const frontPos = state.tank.frontEdgeLine.geometry.attributes.position;
    const ribPos = state.tank.meniscusRibbon.geometry.attributes.position;
    const frontZ = TANK_HALF_Z - 0.02;
    const segCols = WAVE_SEG_X + 1;
    for (let i = 0; i < linePos.count; i += 1) {
      const lx = linePos.getX(i);
      const wyCenter = Y_SURF + sampleWaterWaveY(lx, 0, elapsed);
      const wyFront = Y_SURF + sampleWaterWaveY(lx, frontZ, elapsed);
      linePos.setY(i, wyCenter);
      frontPos.setY(i, wyFront);

      // Update top & bottom rows of the capillary meniscus ribbon along front glass pane
      const ribLocalY = wyFront - Y_SURF;
      ribPos.setY(i, ribLocalY + 0.052);
      ribPos.setY(i + segCols, ribLocalY - 0.042);
    }
    linePos.needsUpdate = true;
    frontPos.needsUpdate = true;
    ribPos.needsUpdate = true;

    // 3. Smoothly animate sculpted tropical fish & holographic ghost fish (tail, dorsal, pectoral flutter & bob)
    const tailWag = Math.sin(elapsed * 5.2) * 0.28;
    const dorsalWave = Math.sin(elapsed * 4.4 - 0.6) * 0.08;
    const bob = Math.sin(elapsed * 2.0) * 0.024;
    const pecFlutter = Math.sin(elapsed * 6.5) * 0.24;

    state.realFish.userData.tailPivot.rotation.y = tailWag;
    state.realFish.userData.dorsalPivot.rotation.x = dorsalWave;
    for (const p of state.realFish.userData.pecPivots) {
      p.piv.rotation.y = p.sign * pecFlutter;
    }
    state.realFish.position.y = state.fishBaseY + bob;

    if (state.ghostVisible) {
      state.ghostFish.userData.tailPivot.rotation.y = tailWag;
      state.ghostFish.userData.dorsalPivot.rotation.x = dorsalWave;
      for (const p of state.ghostFish.userData.pecPivots) {
        p.piv.rotation.y = p.sign * pecFlutter;
      }
      state.ghostFish.position.y = state.ghostBaseY + bob;
    }

    // 3b. Animate Spear vs. Laser Aim hero elements (pulsing emerald bullseye + subtle kinetic harpoon thrust)
    if (state.bullseyeActive && state.bullseyeTarget.visible) {
      state.bullseyeTarget.position.y = state.fishBaseY + bob;
      const bPulse = 0.92 + 0.12 * Math.sin(elapsed * 5.2);
      state.bullseyeTarget.userData.innerRing.scale.setScalar(bPulse);
      state.bullseyeTarget.userData.outerRing.scale.setScalar(1.0 + 0.06 * Math.cos(elapsed * 4.0));
      state.bullseyeTarget.userData.halo.scale.setScalar(0.85 * (0.9 + 0.2 * Math.sin(elapsed * 5.8)));
      const pr = (elapsed * 0.85) % 1.0;
      state.bullseyeTarget.userData.pulseRing.scale.setScalar(0.95 + pr * 1.45);
      state.bullseyeTarget.userData.pulseRing.material.opacity = (1.0 - pr) * 0.82;
    }

    if (state.spearAnim.active && state.spearObj.visible) {
      const stroke = Math.sin(elapsed * 3.1) * state.spearAnim.maxStroke;
      state.spearObj.position
        .copy(state.spearAnim.baseTipPos)
        .addScaledVector(state.spearAnim.dir, stroke);
      if (state.spearObj.userData.tipHalo) {
        state.spearObj.userData.tipHalo.scale.setScalar(0.36 * (0.85 + 0.25 * Math.sin(elapsed * 6.0)));
      }
    }
    if (state.laserPointerObj.visible && state.laserPointerObj.userData.glow) {
      state.laserPointerObj.userData.glow.scale.setScalar(0.42 * (0.88 + 0.18 * Math.sin(elapsed * 7.2)));
    }

    // 4. Multi-segment traveling S-wave sway on 3D emerald kelp fronds (zero heap allocations)
    for (const frond of state.tank.kelpFronds) {
      const pos = frond.geometry.attributes.position;
      const basePos = frond.userData.basePos;
      const phase = frond.userData.phase;
      const kh = frond.userData.height;
      for (let i = 0; i < pos.count; i += 1) {
        const bx = basePos[i * 3];
        const by = basePos[i * 3 + 1];
        const bz = basePos[i * 3 + 2];
        const frac = by / kh;
        const bend = frac * frac;
        const swayX = Math.sin(elapsed * 1.45 + phase - frac * 2.6) * 0.16 * bend;
        const swayZ = Math.cos(elapsed * 1.15 + phase * 1.3 - frac * 2.1) * 0.07 * bend;
        pos.setXYZ(i, bx + swayX, by, bz + swayZ);
      }
      pos.needsUpdate = true;
    }

    // 5. Animate 20 rising translucent air bubbles drifting organically upward & resetting cleanly
    const travelSpan = WATER_HEIGHT - 0.16;
    for (const b of state.tank.bubbles) {
      const u = (b.startOffset + (elapsed * b.speed) / travelSpan) % 1.0;
      const y = SAND_TOP_Y + 0.08 + u * travelSpan;
      const driftX = Math.sin(elapsed * b.wobbleFreq + b.phase) * b.wobbleAmp;
      const driftZ = Math.cos(elapsed * (b.wobbleFreq * 0.78) + b.phase) * (b.wobbleAmp * 0.65);
      b.mesh.position.set(b.baseX + driftX, y, b.baseZ + driftZ);
      // Slight gentle expansion as water pressure decreases + crisp fade-in/pop at ends
      const popEnvelope = Math.min(1, u * 12) * Math.min(1, (1 - u) * 14);
      const rNow = b.radius * (0.85 + 0.35 * u) * popEnvelope;
      b.mesh.scale.setScalar(Math.max(0.001, rNow));
    }

    // 6. Animate glowing water-surface splash spark & concentric ripple ring
    if (state.hitDot1.visible) {
      const pulse = 0.88 + 0.22 * Math.sin(elapsed * 4.8);
      if (state.hitDot1.userData.halo) {
        state.hitDot1.userData.halo.scale.setScalar(0.072 * 7.2 * pulse);
      }
      const ring = state.hitDot1.userData.rippleRing;
      if (ring) {
        const rp = (elapsed * 0.65) % 1.0;
        const sc = 0.65 + rp * 2.1;
        ring.scale.setScalar(sc);
        ring.material.opacity = (1.0 - rp) * 0.68;
      }
    }

    // 7. Animate photon light-pulse beads along refracted rays (accelerating in air as v = c/n!)
    const updateBeads = (beads, path, baseSpeed, zLift) => {
      if (!path.active) {
        for (const bead of beads) bead.visible = false;
        return;
      }
      const len1 = path.seg1Start.distanceTo(path.seg1End);
      const len2 = path.hasSeg2 ? path.seg2Start.distanceTo(path.seg2End) : 0;
      const t1 = len1 / baseSpeed;
      const t2 = path.hasSeg2 ? len2 / (baseSpeed * Math.max(0.5, path.seg2SpeedMul)) : 0;
      const totalT = Math.max(0.01, t1 + t2);

      for (let i = 0; i < beads.length; i += 1) {
        const bead = beads[i];
        const phaseT = ((elapsed + (i / beads.length) * totalT) % totalT);
        if (phaseT <= t1 || !path.hasSeg2) {
          const f = t1 > 1e-4 ? clamp(phaseT / t1, 0, 1) : 0;
          bead.position.lerpVectors(path.seg1Start, path.seg1End, f);
          bead.position.z += zLift;
          bead.setColor(path.seg1Color);
        } else {
          const f = t2 > 1e-4 ? clamp((phaseT - t1) / t2, 0, 1) : 0;
          bead.position.lerpVectors(path.seg2Start, path.seg2End, f);
          bead.position.z += zLift;
          bead.setColor(path.seg2Color);
        }
        bead.visible = true;
      }
    };

    updateBeads(state.primaryBeads, state.pulsePrimary, 2.25, 0.03);
    updateBeads(state.secondaryBeads, state.pulseSecondary, 2.25, 0.03);
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    // Explicitly dispose manually referenced textures (including those inside ShaderMaterial uniforms)
    for (const tex of state.manualTextures) {
      if (tex && typeof tex.dispose === 'function') {
        tex.dispose();
      }
    }
    disposeObject3D(state.root);
    state = null;
  },
};
