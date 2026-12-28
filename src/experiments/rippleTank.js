import * as THREE from 'three';
import {
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Tank & Physics Constants (1 world unit = 1 cm) ──────────────────
const TANK_W = 13.0;
const TANK_D = 9.5;
const HALF_W = TANK_W / 2; // 6.5 cm
const HALF_D = TANK_D / 2; // 4.75 cm

const BOTTOM_Y = 0.12;
const WATER_Y = 0.80;
const WALL_TOP_Y = 1.26;
const OVERLAY_Y = 1.05;

const V_DEEP = 3.6; // Deep-water wave speed in cm/s (at f = 2.0 Hz -> λ₁ = 1.80 cm)
const X_PADDLE = -6.26;
const X_REFLECT = 1.60;
const X_SLIT = -1.60;

const WAVE_SEG_X = 140;
const WAVE_SEG_Z = 110;
const WAVE_AMP_3D = 0.155;
const ARC_SEGMENTS = 32;

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2.2 4.2V13.8" stroke="#94a3b8" />
  <path d="M5.2 4.2V13.8" stroke="#38bdf8" />
  <path d="M8.2 4.2L10.8 13.8" stroke="rgba(148, 163, 184, 0.55)" stroke-dasharray="1.8 1.6" />
  <path d="M9.6 5.2L11.8 13.0" stroke="#67e8f9" />
  <path d="M12.2 4.8L14.4 12.6" stroke="#34d399" />
  <path d="M14.7 4.4L16.3 10.4" stroke="#34d399" />
</svg>`;

const COLORS = Object.freeze({
  incident: 0xfbbf24, // Amber gold
  refracted: 0x34d399, // Emerald green
  reflected: 0x34d399, // Emerald green
  normal: 0xcbd5e1, // Slate white
  cyan: 0x38bdf8, // Bright cyan
  shallowGlow: 0x22d3ee, // Translucent cyan glass
  diffraction: 0x67e8f9, // Soft cyan-aqua
});

// ─── GLSL Animated Water Wave Shaders ────────────────────────────────
const WATER_VERTEX_SHADER = /* glsl */ `
  uniform int uMode;
  uniform float uPhase;
  uniform float uK1;
  uniform float uLambda1;
  uniform float uN;
  uniform float uAlpha;
  uniform float uGapWidth;
  uniform float uWaveAmp;
  uniform vec2 uRefU;

  varying vec2 vTankXZ;
  varying vec3 vWorldPos;
  varying float vHeight;

  float evalWaveHeight(vec2 xz) {
    // Gentle perimeter wave-absorber damping right at the sponge edges
    float edgeDamp = smoothstep(-6.50, -6.12, xz.x)
                   * (1.0 - smoothstep(6.18, 6.50, xz.x))
                   * (1.0 - smoothstep(4.42, 4.75, abs(xz.y)));

    if (uMode == 0) {
      // Mode 0: Deep -> Shallow Refraction across x = z * tan(alpha)
      float ca = cos(uAlpha);
      float sa = sin(uAlpha);
      float s = xz.x * ca - xz.y * sa;
      float u = xz.x * sa + xz.y * ca;
      float sinT2 = clamp(sa / max(uN, 1.0), 0.0, 0.999);
      float cosT2 = sqrt(max(0.0, 1.0 - sinT2 * sinT2));

      float k1n = uK1 * ca;
      float k2n = uN * uK1 * cosT2;
      float kTan = uK1 * sa;

      float shallowMask = smoothstep(-0.055, 0.055, s);
      float kn = mix(k1n, k2n, shallowMask);
      float phi = kTan * u + kn * s;
      float amp = mix(1.0, 0.93, shallowMask);
      return amp * cos(phi - uPhase) * edgeDamp;
    }

    if (uMode == 1) {
      // Mode 1: Angled Plane Metal Barrier Reflection
      float ca = cos(uAlpha);
      float sa = sin(uAlpha);
      float dx = xz.x - 1.60;
      float s = dx * ca - xz.y * sa;
      float u = dx * sa + xz.y * ca;

      float kTan = uK1 * sa;
      float kNorm = uK1 * ca;
      float phiInc = uK1 * xz.x;
      float phiRef = uK1 * 1.60 + kTan * u - kNorm * s;

      float tanA = sa / max(ca, 0.001);
      float u0 = u + s * tanA;
      float refFootprint = smoothstep(uRefU.x - 0.50, uRefU.x + 0.30, u0)
                         * (1.0 - smoothstep(uRefU.y - 0.30, uRefU.y + 0.50, u0));

      float frontMask = 1.0 - smoothstep(-0.08, 0.08, s);
      float refDecay = exp(-0.025 * max(0.0, -s));
      float incW = cos(phiInc - uPhase);
      float refW = 0.85 * refDecay * refFootprint * cos(phiRef - uPhase);
      return frontMask * (incW + refW) * 0.65 * edgeDamp;
    }

    // Mode 2: Gap Diffraction via 28-source 2D Huygens-Fresnel Superposition
    float dx = xz.x - (-1.60);
    float halfA = 0.5 * uGapWidth;
    float phi0 = uK1 * (-1.60);

    float incW = cos(uK1 * xz.x - uPhase);
    float wallMask = smoothstep(halfA - 0.14, halfA + 0.26, abs(xz.y));
    float leftRef = 0.24 * wallMask * exp(-0.15 * max(0.0, -dx)) * cos(phi0 - uK1 * dx - uPhase);
    float leftW = (incW + leftRef) * 0.92;

    float diffW = 0.0;
    if (dx > -0.26) {
      float dxPos = max(dx, 0.02);
      float dz = uGapWidth / 28.0;
      float sumC = 0.0;
      float sumS = 0.0;
      for (int j = 0; j < 28; j++) {
        float zs = -halfA + (float(j) + 0.5) * dz;
        float dzz = xz.y - zs;
        float r = sqrt(dxPos * dxPos + dzz * dzz + 0.035);
        float cosT = dxPos / r;
        float obliq = 0.46 + 0.54 * cosT;
        float ph = phi0 + uK1 * r - 0.78539816;
        float w = (obliq / sqrt(r + 0.22)) * dz;
        sumC += w * cos(ph);
        sumS += w * sin(ph);
      }
      float aOverL = uGapWidth / max(uLambda1, 0.35);
      float boost = 1.0 + 0.68 / (0.42 + aOverL);
      float raw = (sumC * cos(uPhase) + sumS * sin(uPhase)) * (boost / sqrt(max(uLambda1, 0.35)));
      diffW = raw / (1.0 + 0.22 * abs(raw));
    }

    float inGap = 1.0 - smoothstep(halfA - 0.06, halfA + 0.08, abs(xz.y));
    float tRight = smoothstep(-0.14, 0.22, dx);
    float h = mix(leftW, diffW, tRight);
    float inWall = (1.0 - inGap) * (1.0 - smoothstep(0.10, 0.20, abs(dx)));
    return h * (1.0 - inWall) * edgeDamp;
  }

  void main() {
    vec3 pos = position;
    vTankXZ = pos.xz;
    float h = evalWaveHeight(pos.xz);
    vHeight = h;
    pos.y += h * uWaveAmp;

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform int uMode;
  uniform float uPhase;
  uniform float uK1;
  uniform float uLambda1;
  uniform float uN;
  uniform float uAlpha;
  uniform float uGapWidth;
  uniform float uWaveAmp;
  uniform vec2 uRefU;

  varying vec2 vTankXZ;
  varying vec3 vWorldPos;
  varying float vHeight;

  // Returns vec3(height, dh/dx, dh/dz) analytically in a single pass
  vec3 evalWaveAndGrad(vec2 xz) {
    float edgeDamp = smoothstep(-6.50, -6.12, xz.x)
                   * (1.0 - smoothstep(6.18, 6.50, xz.x))
                   * (1.0 - smoothstep(4.42, 4.75, abs(xz.y)));

    if (uMode == 0) {
      float ca = cos(uAlpha);
      float sa = sin(uAlpha);
      float s = xz.x * ca - xz.y * sa;
      float u = xz.x * sa + xz.y * ca;
      float sinT2 = clamp(sa / max(uN, 1.0), 0.0, 0.999);
      float cosT2 = sqrt(max(0.0, 1.0 - sinT2 * sinT2));

      float k1n = uK1 * ca;
      float k2n = uN * uK1 * cosT2;
      float kTan = uK1 * sa;

      float shallowMask = smoothstep(-0.055, 0.055, s);
      float kn = mix(k1n, k2n, shallowMask);
      float phi = kTan * u + kn * s;
      float amp = mix(1.0, 0.93, shallowMask) * edgeDamp;

      float c = cos(phi - uPhase);
      float sn = sin(phi - uPhase);
      float dphiDx = kTan * sa + kn * ca;
      float dphiDz = kTan * ca - kn * sa;
      return vec3(amp * c, -amp * sn * dphiDx, -amp * sn * dphiDz);
    }

    if (uMode == 1) {
      float ca = cos(uAlpha);
      float sa = sin(uAlpha);
      float dx = xz.x - 1.60;
      float s = dx * ca - xz.y * sa;
      float u = dx * sa + xz.y * ca;

      float kTan = uK1 * sa;
      float kNorm = uK1 * ca;
      float phiInc = uK1 * xz.x;
      float phiRef = uK1 * 1.60 + kTan * u - kNorm * s;

      float tanA = sa / max(ca, 0.001);
      float u0 = u + s * tanA;
      float refFootprint = smoothstep(uRefU.x - 0.50, uRefU.x + 0.30, u0)
                         * (1.0 - smoothstep(uRefU.y - 0.30, uRefU.y + 0.50, u0));

      float frontMask = (1.0 - smoothstep(-0.08, 0.08, s)) * 0.65 * edgeDamp;
      float rAmp = 0.85 * exp(-0.025 * max(0.0, -s)) * refFootprint;

      float incC = cos(phiInc - uPhase);
      float incS = sin(phiInc - uPhase);
      float refC = cos(phiRef - uPhase);
      float refS = sin(phiRef - uPhase);

      float kRefX = -uK1 * cos(2.0 * uAlpha);
      float kRefZ =  uK1 * sin(2.0 * uAlpha);

      float h = frontMask * (incC + rAmp * refC);
      float dhdx = frontMask * (-uK1 * incS - rAmp * refS * kRefX);
      float dhdz = frontMask * (-rAmp * refS * kRefZ);
      return vec3(h, dhdx, dhdz);
    }

    // Mode 2: 28-source 2D Huygens-Fresnel wavelets with exact single-pass gradient
    float dx = xz.x - (-1.60);
    float halfA = 0.5 * uGapWidth;
    float phi0 = uK1 * (-1.60);

    float incC = cos(uK1 * xz.x - uPhase);
    float incS = sin(uK1 * xz.x - uPhase);
    float wallMask = smoothstep(halfA - 0.14, halfA + 0.26, abs(xz.y));
    float refDecay = 0.24 * wallMask * exp(-0.15 * max(0.0, -dx));
    float phLR = phi0 - uK1 * dx - uPhase;
    float leftH = (incC + refDecay * cos(phLR)) * 0.92;
    float leftDx = (-uK1 * incS + refDecay * uK1 * sin(phLR)) * 0.92;
    float leftDz = 0.0;

    float diffH = 0.0;
    float diffDx = 0.0;
    float diffDz = 0.0;

    if (dx > -0.26) {
      float dxPos = max(dx, 0.02);
      float dz = uGapWidth / 28.0;
      float sumC = 0.0;
      float sumS = 0.0;
      float dCdx = 0.0;
      float dSdx = 0.0;
      float dCdz = 0.0;
      float dSdz = 0.0;

      for (int j = 0; j < 28; j++) {
        float zs = -halfA + (float(j) + 0.5) * dz;
        float dzz = xz.y - zs;
        float r = sqrt(dxPos * dxPos + dzz * dzz + 0.035);
        float cosT = dxPos / r;
        float sinT = dzz / r;
        float obliq = 0.46 + 0.54 * cosT;
        float ph = phi0 + uK1 * r - 0.78539816;
        float w = (obliq / sqrt(r + 0.22)) * dz;
        float cp = cos(ph);
        float sp = sin(ph);

        sumC += w * cp;
        sumS += w * sp;

        float wkX = w * uK1 * cosT;
        float wkZ = w * uK1 * sinT;
        dCdx -= wkX * sp;
        dSdx += wkX * cp;
        dCdz -= wkZ * sp;
        dSdz += wkZ * cp;
      }

      float aOverL = uGapWidth / max(uLambda1, 0.35);
      float boost = 1.0 + 0.68 / (0.42 + aOverL);
      float scale = boost / sqrt(max(uLambda1, 0.35));
      float cP = cos(uPhase);
      float sP = sin(uPhase);

      float raw = (sumC * cP + sumS * sP) * scale;
      float dRawDx = (dCdx * cP + dSdx * sP) * scale;
      float dRawDz = (dCdz * cP + dSdz * sP) * scale;

      float denom = 1.0 + 0.22 * abs(raw);
      float invD2 = 1.0 / (denom * denom);
      diffH = raw / denom;
      diffDx = dRawDx * invD2;
      diffDz = dRawDz * invD2;
    }

    float inGap = 1.0 - smoothstep(halfA - 0.06, halfA + 0.08, abs(xz.y));
    float tRight = smoothstep(-0.14, 0.22, dx);
    float inWall = (1.0 - inGap) * (1.0 - smoothstep(0.10, 0.20, abs(dx)));
    float m = (1.0 - inWall) * edgeDamp;

    float h = mix(leftH, diffH, tRight) * m;
    float dhdx = mix(leftDx, diffDx, tRight) * m;
    float dhdz = mix(leftDz, diffDz, tRight) * m;
    return vec3(h, dhdx, dhdz);
  }

  void main() {
    vec3 wg = evalWaveAndGrad(vTankXZ);
    float h = wg.x;
    float dhdx = wg.y;
    float dhdz = wg.z;

    // Analytical water surface normal
    vec3 N = normalize(vec3(-dhdx * uWaveAmp * 1.45, 1.0, -dhdz * uWaveAmp * 1.45));
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Overhead laboratory illumination + cyan rim light
    vec3 L1 = normalize(vec3(0.28, 0.92, 0.26));
    vec3 L2 = normalize(vec3(-0.42, 0.74, -0.52));

    float diff1 = max(dot(N, L1), 0.0);
    float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 68.0);
    float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 30.0);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.1);

    // Deep cobalt troughs -> sapphire body -> glowing cyan-white caustic crests
    float t = clamp(h * 0.5 + 0.5, 0.0, 1.0);
    vec3 troughCol = vec3(0.018, 0.072, 0.195);
    vec3 midCol    = vec3(0.042, 0.235, 0.455);
    vec3 crestCol  = vec3(0.20,  0.76,  0.98);

    vec3 baseCol = mix(troughCol, midCol, smoothstep(0.0, 0.55, t));
    baseCol = mix(baseCol, crestCol, smoothstep(0.48, 0.96, t));

    // Ripple-tank lens-focusing caustic brightening along wave crests
    float causticBand = pow(t, 3.0) * 0.56 + smoothstep(0.56, 0.98, h) * 0.52;
    vec3 col = baseCol * (0.68 + 0.46 * diff1)
             + vec3(0.76, 0.98, 1.0) * causticBand
             + vec3(0.88, 0.98, 1.0) * spec1 * 0.72
             + vec3(0.32, 0.85, 1.0) * spec2 * 0.32
             + vec3(0.20, 0.72, 0.95) * fresnel * 0.30;

    float alpha = 0.88;

    if (uMode == 0) {
      // Translucent glowing cyan glass shallow shelf highlight & crisp boundary edge
      float s = vTankXZ.x * cos(uAlpha) - vTankXZ.y * sin(uAlpha);
      float shallowMask = smoothstep(-0.04, 0.04, s);
      float shelfStrength = clamp((uN - 1.0) / 1.4, 0.0, 1.0);
      col += shallowMask * vec3(0.015, 0.11, 0.145) * (0.35 + 0.65 * shelfStrength);

      // Luminous boundary seam along x = z * tan(alpha)
      float seam = exp(-abs(s) * 26.0);
      col += vec3(0.38, 0.92, 1.0) * seam * (0.28 + 0.42 * shelfStrength);
      alpha = mix(0.88, 0.83, shallowMask);
    } else if (uMode == 1) {
      // Calm deep shadow behind the solid reflection barrier
      float s = (vTankXZ.x - 1.60) * cos(uAlpha) - vTankXZ.y * sin(uAlpha);
      float behindMask = smoothstep(0.02, 0.16, s);
      col = mix(col, vec3(0.018, 0.055, 0.135) + vec3(0.06, 0.18, 0.32) * fresnel, behindMask * 0.85);
    } else {
      // Subtle Huygens glow right inside the diffraction gap aperture
      float dx = vTankXZ.x - (-1.60);
      float inGap = 1.0 - smoothstep(0.5 * uGapWidth - 0.08, 0.5 * uGapWidth + 0.10, abs(vTankXZ.y));
      float gapGlow = exp(-dx * dx * 16.0) * inGap;
      col += vec3(0.25, 0.85, 1.0) * gapGlow * 0.22;
    }

    // Subtle dark vignette right at the sponge perimeter walls
    float rimFade = (1.0 - smoothstep(6.26, 6.50, abs(vTankXZ.x)))
                  * (1.0 - smoothstep(4.52, 4.75, abs(vTankXZ.y)));
    col *= (0.72 + 0.28 * rimFade);

    gl_FragColor = vec4(col, alpha);
  }
`;

// ─── Module State ────────────────────────────────────────────────────
let state = null;
const _upY = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();

// ─── Math & Geometry Helpers ─────────────────────────────────────────
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute valid tangent interval [uMin, uMax] along the angled reflection barrier
 * passing through (X_REFLECT, 0) clipped cleanly inside the tank walls.
 */
function computeReflectionBarrierSpan(alphaRad) {
  const ca = Math.cos(alphaRad);
  const sa = Math.sin(alphaRad);
  const zLim = HALF_D - 0.08;
  const xMinLim = -HALF_W + 0.52;
  const xMaxLim = HALF_W - 0.08;

  let uMin = -zLim / Math.max(ca, 1e-4);
  let uMax = zLim / Math.max(ca, 1e-4);

  if (sa > 1e-4) {
    const uXMin = (xMinLim - X_REFLECT) / sa;
    const uXMax = (xMaxLim - X_REFLECT) / sa;
    uMin = Math.max(uMin, Math.min(uXMin, uXMax));
    uMax = Math.min(uMax, Math.max(uXMin, uXMax));
  }

  return { uMin, uMax, length: Math.max(0.2, uMax - uMin) };
}

/**
 * Clip the tank interior rectangle against half-plane s(x,z) = x*cos(a) - z*sin(a) >= 0
 * using Sutherland-Hodgman polygon clipping. Returns polygon points + boundary segment.
 */
function clipShallowShelfPolygon(alphaRad) {
  const xMin = -HALF_W + 0.05;
  const xMax = HALF_W - 0.05;
  const zMin = -HALF_D + 0.05;
  const zMax = HALF_D - 0.05;

  const rect = [
    { x: xMin, z: zMin },
    { x: xMax, z: zMin },
    { x: xMax, z: zMax },
    { x: xMin, z: zMax },
  ];

  const ca = Math.cos(alphaRad);
  const sa = Math.sin(alphaRad);
  const evalS = (p) => p.x * ca - p.z * sa;

  const out = [];
  const cuts = [];
  for (let i = 0; i < rect.length; i += 1) {
    const a = rect[i];
    const b = rect[(i + 1) % rect.length];
    const saVal = evalS(a);
    const sbVal = evalS(b);
    const aIn = saVal >= -1e-6;
    const bIn = sbVal >= -1e-6;

    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const t = saVal / (saVal - sbVal);
      const pt = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
      out.push(pt);
      cuts.push(pt);
    } else if (!aIn && bIn) {
      const t = saVal / (saVal - sbVal);
      const pt = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
      out.push(pt);
      out.push(b);
      cuts.push(pt);
    }
  }

  // Fallback boundary segment along s = 0
  let p1 = cuts[0] || { x: zMin * Math.tan(alphaRad), z: zMin };
  let p2 = cuts[1] || { x: zMax * Math.tan(alphaRad), z: zMax };
  if (p1.z > p2.z) {
    const tmp = p1;
    p1 = p2;
    p2 = tmp;
  }
  return { polygon: out, edgeStart: p1, edgeEnd: p2 };
}

/**
 * Compute all derived wave physics values for HUD, Graph, and 3D overlays.
 */
function computePhysics(params) {
  const mode = params.tankMode || 'refraction';
  const freqHz = clamp(Number(params.freqHz) || 2.0, 1.0, 4.0);
  const depthRatio = clamp(Number(params.depthRatio) || 1.65, 1.0, 2.4);
  const barrierAngle = clamp(Number(params.barrierAngle) ?? 30, 0, 55);
  const gapWidth = clamp(Number(params.gapWidth) || 1.4, 0.6, 4.5);
  const paused = Boolean(params.paused);

  const v1 = V_DEEP;
  const lambda1 = v1 / freqHz; // cm
  const k1 = (2 * Math.PI) / lambda1;

  const n = mode === 'refraction' ? depthRatio : 1.0;
  const v2 = v1 / n;
  const lambda2 = lambda1 / n;

  const alphaRad = degToRad(barrierAngle);
  const theta1Deg = barrierAngle;
  const sinT1 = Math.sin(alphaRad);
  const sinT2 = clamp(sinT1 / n, 0, 1);
  const theta2Rad = Math.asin(sinT2);
  const theta2Deg = radToDeg(theta2Rad);

  const ratioAOverL = gapWidth / lambda1;
  // Characteristic diffraction spread half-angle: arcsin(min(1, lambda / a))
  const spreadRad = Math.asin(clamp(lambda1 / gapWidth, 0.05, 1.0));
  const spreadDeg = radToDeg(spreadRad);

  const refSpan = computeReflectionBarrierSpan(alphaRad);

  return {
    mode,
    freqHz,
    depthRatio,
    barrierAngle,
    gapWidth,
    paused,
    v1,
    v2,
    lambda1,
    lambda2,
    k1,
    n,
    alphaRad,
    theta1Deg,
    theta2Rad,
    theta2Deg,
    sinT1,
    sinT2,
    ratioAOverL,
    spreadRad,
    spreadDeg,
    refSpan,
  };
}

// ─── Procedural Textures ─────────────────────────────────────────────
function createFloorGridTexture() {
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep illuminated optical-table glass backdrop
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.62);
  bgGrad.addColorStop(0.0, '#0b1e36');
  bgGrad.addColorStop(0.65, '#071426');
  bgGrad.addColorStop(1.0, '#040b16');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // 1 cm measurement grid mapped across TANK_W (13 cm) x TANK_D (9.5 cm)
  const pxPerCmX = w / TANK_W;
  const pxPerCmZ = h / TANK_D;
  const cx = w / 2;
  const cy = h / 2;

  for (let cm = -6; cm <= 6; cm += 1) {
    const x = cx + cm * pxPerCmX;
    ctx.strokeStyle = cm === 0 ? 'rgba(56, 189, 248, 0.28)' : cm % 2 === 0 ? 'rgba(56, 189, 248, 0.16)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = cm === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  for (let cm = -4; cm <= 4; cm += 1) {
    const y = cy + cm * pxPerCmZ;
    ctx.strokeStyle = cm === 0 ? 'rgba(56, 189, 248, 0.25)' : cm % 2 === 0 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = cm === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Subtle cm ruler scale along the front edge (+Z) so frozen wavelengths can be read directly
  ctx.fillStyle = 'rgba(125, 211, 252, 0.58)';
  ctx.font = "600 18px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let cm = -6; cm <= 6; cm += 1) {
    const x = cx + cm * pxPerCmX;
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.50)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, h - 18);
    ctx.lineTo(x, h - 2);
    ctx.stroke();
    if (cm % 2 === 0 && Math.abs(cm) <= 6) {
      ctx.fillText(`${cm >= 0 ? '+' : ''}${cm}`, x, h - 22);
    }
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.fillText('cm scale', w - 16, h - 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ─── Reusable 3D Overlay Builders ────────────────────────────────────
function createRayArrow(colorHex, shaftRadius = 0.048, headRadius = 0.145, headLen = 0.38) {
  const group = new THREE.Group();

  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
    depthTest: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });

  const shaftGeom = new THREE.CylinderGeometry(shaftRadius, shaftRadius, 1, 10);
  const haloGeom = new THREE.CylinderGeometry(shaftRadius * 2.4, shaftRadius * 2.4, 1, 10);
  const headGeom = new THREE.ConeGeometry(headRadius, headLen, 14);

  const shaft = new THREE.Mesh(shaftGeom, mat);
  const halo = new THREE.Mesh(haloGeom, haloMat);
  const head = new THREE.Mesh(headGeom, mat);
  shaft.renderOrder = 16;
  halo.renderOrder = 15;
  head.renderOrder = 17;

  group.add(halo, shaft, head);

  group.setEndpoints = (p1, p2) => {
    _tmpDir.subVectors(p2, p1);
    const totalLen = _tmpDir.length();
    if (totalLen < 0.15) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const dir = _tmpDir.clone().normalize();
    const sLen = Math.max(0.05, totalLen - headLen * 0.85);

    shaft.position.copy(p1).addScaledVector(dir, sLen * 0.5);
    shaft.scale.set(1, sLen, 1);
    shaft.quaternion.setFromUnitVectors(_upY, dir);

    halo.position.copy(shaft.position);
    halo.scale.set(1, sLen, 1);
    halo.quaternion.copy(shaft.quaternion);

    head.position.copy(p1).addScaledVector(dir, totalLen - headLen * 0.5);
    head.quaternion.setFromUnitVectors(_upY, dir);
  };

  return group;
}

function createDashedSegment(colorHex, dashSize = 0.24, gapSize = 0.16, opacity = 0.82) {
  const geom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(1, 0, 0),
  ]);
  const mat = new THREE.LineDashedMaterial({
    color: colorHex,
    dashSize,
    gapSize,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.renderOrder = 14;
  line.setEndpoints = (a, b) => {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    line.computeLineDistances();
  };
  return line;
}

/**
 * Horizontal XZ-plane angle arc + soft translucent wedge at height OVERLAY_Y.
 */
function createAngleArc(colorHex) {
  const group = new THREE.Group();

  const linePositions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lineMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const arcLine = new THREE.Line(lineGeom, lineMat);
  arcLine.renderOrder = 18;

  const wedgePositions = new Float32Array((ARC_SEGMENTS + 2) * 3);
  const wedgeIndices = [];
  for (let i = 0; i < ARC_SEGMENTS; i += 1) {
    wedgeIndices.push(0, i + 1, i + 2);
  }
  const wedgeGeom = new THREE.BufferGeometry();
  wedgeGeom.setAttribute('position', new THREE.BufferAttribute(wedgePositions, 3));
  wedgeGeom.setIndex(wedgeIndices);
  const wedgeMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const wedge = new THREE.Mesh(wedgeGeom, wedgeMat);
  wedge.renderOrder = 13;

  group.add(wedge, arcLine);

  group.setArc = (cx, cz, radius, angleStart, angleEnd, y = OVERLAY_Y) => {
    if (Math.abs(angleEnd - angleStart) < 0.035) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const lPos = arcLine.geometry.attributes.position;
    const wPos = wedge.geometry.attributes.position;
    wPos.setXYZ(0, cx, y, cz);
    for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
      const a = angleStart + (i / ARC_SEGMENTS) * (angleEnd - angleStart);
      const x = cx + Math.cos(a) * radius;
      const z = cz + Math.sin(a) * radius;
      lPos.setXYZ(i, x, y, z);
      wPos.setXYZ(i + 1, x, y, z);
    }
    lPos.needsUpdate = true;
    wPos.needsUpdate = true;
  };

  return group;
}

/**
 * Double-ticked caliper bracket in the XZ plane for measuring λ₁, λ₂, or gap width a.
 */
function createCaliperBracket(colorHex, tickHalf = 0.24) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
    depthTest: false,
  });

  const barGeom = new THREE.CylinderGeometry(0.032, 0.032, 1, 8);
  const tickGeom = new THREE.CylinderGeometry(0.028, 0.028, tickHalf * 2, 8);

  const mainBar = new THREE.Mesh(barGeom, mat);
  const tickA = new THREE.Mesh(tickGeom, mat);
  const tickB = new THREE.Mesh(tickGeom, mat);
  mainBar.renderOrder = 18;
  tickA.renderOrder = 18;
  tickB.renderOrder = 18;

  group.add(mainBar, tickA, tickB);

  group.setColor = (hex) => {
    mat.color.setHex(hex);
  };

  group.setSpan = (p1, p2) => {
    _tmpDir.subVectors(p2, p1);
    const len = _tmpDir.length();
    if (len < 0.1) {
      group.visible = false;
      return;
    }
    group.visible = true;
    const dir = _tmpDir.clone().normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();

    mainBar.position.copy(p1).addScaledVector(dir, len * 0.5);
    mainBar.scale.set(1, len, 1);
    mainBar.quaternion.setFromUnitVectors(_upY, dir);

    tickA.position.copy(p1);
    tickA.quaternion.setFromUnitVectors(_upY, perp);

    tickB.position.copy(p2);
    tickB.quaternion.setFromUnitVectors(_upY, perp);
  };

  return group;
}

// ─── 3D Ripple Tank Hardware Builders ────────────────────────────────
function buildRippleTankFrame() {
  const group = new THREE.Group();
  group.name = 'rippleTankHardware';

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x162235,
    metalness: 0.78,
    roughness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x263854,
    metalness: 0.82,
    roughness: 0.22,
  });
  const glassWallMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.05,
    transmission: 0.72,
    transparent: true,
    opacity: 0.34,
    ior: 1.49,
    depthWrite: false,
  });
  const spongeMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.94,
    metalness: 0.05,
  });

  // 1. Dark anodized laboratory base tray
  const basePlate = new THREE.Mesh(
    new THREE.BoxGeometry(TANK_W + 0.72, 0.14, TANK_D + 0.72),
    frameMat
  );
  basePlate.position.set(0, 0.04, 0);
  basePlate.receiveShadow = true;
  group.add(basePlate);

  // 4 machined cylindrical rubber-tipped laboratory feet
  const legGeom = new THREE.CylinderGeometry(0.18, 0.22, 0.42, 16);
  const footOffsets = [
    [-HALF_W + 0.25, -HALF_D + 0.25],
    [HALF_W - 0.25, -HALF_D + 0.25],
    [-HALF_W + 0.25, HALF_D - 0.25],
    [HALF_W - 0.25, HALF_D - 0.25],
  ];
  for (const [fx, fz] of footOffsets) {
    const leg = new THREE.Mesh(legGeom, trimMat);
    leg.position.set(fx, -0.22, fz);
    group.add(leg);
  }

  // 2. Backlit centimeter measurement grid floor inside tank
  const floorTex = createFloorGridTexture();
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK_W - 0.04, TANK_D - 0.04),
    new THREE.MeshBasicMaterial({ map: floorTex })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, BOTTOM_Y, 0);
  group.add(floorMesh);

  // 3. Translucent acrylic perimeter walls
  const wallH = WALL_TOP_Y - BOTTOM_Y;
  const wallMidY = BOTTOM_Y + wallH / 2;
  const wallT = 0.10;

  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(TANK_W + wallT * 2, wallH, wallT), glassWallMat);
  frontWall.position.set(0, wallMidY, HALF_D + wallT / 2);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(TANK_W + wallT * 2, wallH, wallT), glassWallMat);
  backWall.position.set(0, wallMidY, -(HALF_D + wallT / 2));
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, TANK_D), glassWallMat);
  leftWall.position.set(-(HALF_W + wallT / 2), wallMidY, 0);
  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, wallH, TANK_D), glassWallMat);
  rightWall.position.set(HALF_W + wallT / 2, wallMidY, 0);
  group.add(frontWall, backWall, leftWall, rightWall);

  // 4. Anodized top & bottom frame rails + 4 corner stanchions
  const railH = 0.09;
  const railW = 0.16;
  const topFront = new THREE.Mesh(new THREE.BoxGeometry(TANK_W + 0.42, railH, railW), frameMat);
  topFront.position.set(0, WALL_TOP_Y + railH / 2, HALF_D + 0.08);
  const topBack = new THREE.Mesh(new THREE.BoxGeometry(TANK_W + 0.42, railH, railW), frameMat);
  topBack.position.set(0, WALL_TOP_Y + railH / 2, -(HALF_D + 0.08));
  const topLeft = new THREE.Mesh(new THREE.BoxGeometry(railW, railH, TANK_D + 0.32), frameMat);
  topLeft.position.set(-(HALF_W + 0.08), WALL_TOP_Y + railH / 2, 0);
  const topRight = new THREE.Mesh(new THREE.BoxGeometry(railW, railH, TANK_D + 0.32), frameMat);
  topRight.position.set(HALF_W + 0.08, WALL_TOP_Y + railH / 2, 0);
  group.add(topFront, topBack, topLeft, topRight);

  // Crisp glowing cyan perimeter accent rim along the top bezel
  const rimEdgeGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-HALF_W - 0.04, WALL_TOP_Y + 0.095, -HALF_D - 0.04),
    new THREE.Vector3(HALF_W + 0.04, WALL_TOP_Y + 0.095, -HALF_D - 0.04),
    new THREE.Vector3(HALF_W + 0.04, WALL_TOP_Y + 0.095, HALF_D + 0.04),
    new THREE.Vector3(-HALF_W - 0.04, WALL_TOP_Y + 0.095, HALF_D + 0.04),
    new THREE.Vector3(-HALF_W - 0.04, WALL_TOP_Y + 0.095, -HALF_D - 0.04),
  ]);
  const rimEdgeLine = new THREE.Line(
    rimEdgeGeom,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42 })
  );
  group.add(rimEdgeLine);

  const postGeom = new THREE.BoxGeometry(0.22, wallH + 0.24, 0.22);
  const corners = [
    [-HALF_W - 0.09, -HALF_D - 0.09],
    [HALF_W + 0.09, -HALF_D - 0.09],
    [-HALF_W - 0.09, HALF_D + 0.09],
    [HALF_W + 0.09, HALF_D + 0.09],
  ];
  for (const [cx, cz] of corners) {
    const post = new THREE.Mesh(postGeom, trimMat);
    post.position.set(cx, BOTTOM_Y + wallH / 2 + 0.02, cz);
    group.add(post);
  }

  // 5. Wave-absorber foam beach strips along inner right, top, and bottom walls
  const spongeH = WATER_Y - BOTTOM_Y + 0.06;
  const rightBeach = new THREE.Mesh(new THREE.BoxGeometry(0.16, spongeH, TANK_D - 0.22), spongeMat);
  rightBeach.position.set(HALF_W - 0.09, BOTTOM_Y + spongeH / 2, 0);
  const topBeach = new THREE.Mesh(new THREE.BoxGeometry(TANK_W - 0.28, spongeH, 0.14), spongeMat);
  topBeach.position.set(0, BOTTOM_Y + spongeH / 2, -(HALF_D - 0.08));
  const botBeach = new THREE.Mesh(new THREE.BoxGeometry(TANK_W - 0.28, spongeH, 0.14), spongeMat);
  botBeach.position.set(0, BOTTOM_Y + spongeH / 2, HALF_D - 0.08);
  group.add(rightBeach, topBeach, botBeach);

  return { group, floorTex };
}

function buildVibratingPaddle() {
  const mountGroup = new THREE.Group();
  mountGroup.name = 'vibratingPaddleRig';

  const alumMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    metalness: 0.84,
    roughness: 0.22,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.72,
    roughness: 0.34,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.3,
  });

  // Static support gantry bridge above the left tank rim
  const bridgeBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, TANK_D + 0.65), darkMetalMat);
  bridgeBar.position.set(X_PADDLE - 0.14, WALL_TOP_Y + 0.66, 0);
  mountGroup.add(bridgeBar);

  for (const sign of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.64, 0.20), darkMetalMat);
    leg.position.set(X_PADDLE - 0.14, WALL_TOP_Y + 0.36, sign * (HALF_D + 0.14));
    mountGroup.add(leg);
  }

  // Motor housing & glowing cyan frequency LED
  const motorBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.62), darkMetalMat);
  motorBox.position.set(X_PADDLE - 0.16, WALL_TOP_Y + 0.88, 0);
  mountGroup.add(motorBox);

  const ledBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), accentMat);
  ledBeacon.position.set(X_PADDLE + 0.08, WALL_TOP_Y + 0.92, 0);
  mountGroup.add(ledBeacon);

  // Rotating eccentric cam disc
  const camWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 20), alumMat);
  camWheel.rotation.z = Math.PI / 2;
  camWheel.position.set(X_PADDLE + 0.12, WALL_TOP_Y + 0.86, 0.36);
  const camPin = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.12, 10), accentMat);
  camPin.position.set(0.075, 0.03, 0);
  camWheel.add(camPin);
  mountGroup.add(camWheel);

  // Moving dipper sub-assembly (bobs vertically in exact lockstep with wave crests!)
  const dipperGroup = new THREE.Group();
  dipperGroup.position.set(X_PADDLE, WATER_Y, 0);

  const dipperBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, TANK_D - 0.34), alumMat);
  dipperBar.position.set(0, 0.04, 0);
  dipperGroup.add(dipperBar);

  // Glowing cyan leading edge along the paddle waterline
  const dipperGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.05, TANK_D - 0.38),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, toneMapped: false })
  );
  dipperGlow.position.set(0.085, 0.01, 0);
  dipperGroup.add(dipperGlow);

  // Twin vertical drive rods connecting dipper to gantry
  const rodGeom = new THREE.CylinderGeometry(0.042, 0.042, WALL_TOP_Y + 0.62 - WATER_Y, 12);
  for (const rz of [-2.4, 2.4]) {
    const rod = new THREE.Mesh(rodGeom, alumMat);
    rod.position.set(0, (WALL_TOP_Y + 0.62 - WATER_Y) / 2 + 0.08, rz);
    dipperGroup.add(rod);
  }

  mountGroup.add(dipperGroup);

  return { mountGroup, dipperGroup, camWheel, ledBeacon };
}

function buildWaterSurface() {
  const geom = new THREE.PlaneGeometry(TANK_W, TANK_D, WAVE_SEG_X, WAVE_SEG_Z);
  geom.rotateX(-Math.PI / 2);

  const uniforms = {
    uMode: { value: 0 },
    uPhase: { value: 0 },
    uK1: { value: (2 * Math.PI) / 1.8 },
    uLambda1: { value: 1.8 },
    uN: { value: 1.65 },
    uAlpha: { value: degToRad(30) },
    uGapWidth: { value: 1.4 },
    uWaveAmp: { value: WAVE_AMP_3D },
    uRefU: { value: new THREE.Vector2(-5.4, 5.4) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(0, WATER_Y, 0);
  mesh.renderOrder = 5;
  return { mesh, uniforms };
}

function buildDynamicShelfGeometry(alphaRad, shelfHeight) {
  const { polygon, edgeStart, edgeEnd } = clipShallowShelfPolygon(alphaRad);
  const shape = new THREE.Shape();
  if (polygon.length >= 3) {
    shape.moveTo(polygon[0].x, -polygon[0].z);
    for (let i = 1; i < polygon.length; i += 1) {
      shape.lineTo(polygon[i].x, -polygon[i].z);
    }
    shape.closePath();
  }
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.04, shelfHeight),
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geom.rotateX(-Math.PI / 2);
  return { geom, edgeStart, edgeEnd };
}

// ─── Dynamic Label Manager (Disposes Replaced Sprites Cleanly) ───────
function setDynamicLabel(labelMap, parent, key, text, position, options = {}) {
  const prev = labelMap.get(key);
  if (!text) {
    if (prev) prev.sprite.visible = false;
    return;
  }
  if (prev && prev.text === text) {
    prev.sprite.visible = true;
    prev.sprite.position.copy(position);
    return;
  }
  if (prev) {
    parent.remove(prev.sprite);
    disposeObject3D(prev.sprite);
    labelMap.delete(key);
  }
  const sprite = createTextSprite(text, {
    fontSize: 30,
    paddingX: 14,
    paddingY: 7,
    scale: 0.0098,
    ...options,
  });
  sprite.position.copy(position);
  parent.add(sprite);
  labelMap.set(key, { text, sprite });
}

function hideAllLabels(labelMap) {
  for (const entry of labelMap.values()) {
    entry.sprite.visible = false;
  }
}

// ─── HUD & Lab Graph Updaters ────────────────────────────────────────
function updateHUD(ui, phys) {
  if (!ui || typeof ui.setHUD !== 'function') return;

  const {
    mode,
    freqHz,
    lambda1,
    lambda2,
    n,
    v1,
    v2,
    theta1Deg,
    theta2Deg,
    gapWidth,
    ratioAOverL,
    spreadDeg,
    paused,
  } = phys;

  const pauseSuffix = paused
    ? ' [Wavefronts frozen — compare crests directly against the cm scale and caliper brackets!]'
    : '';

  if (mode === 'refraction') {
    let badge;
    if (n <= 1.005) {
      badge = { text: 'Uniform Depth (n = 1.00 — No Refraction)', tone: 'info' };
    } else if (theta1Deg < 0.5) {
      badge = { text: 'Normal Incidence (λ₂ < λ₁, No Direction Change)', tone: 'info' };
    } else {
      badge = { text: `Bends Toward Normal: θ₁ = ${theta1Deg.toFixed(0)}° → θ₂ = ${theta2Deg.toFixed(1)}°`, tone: 'good' };
    }

    const note =
      n <= 1.005
        ? `Water depth is uniform: speed v = ${v1.toFixed(1)} cm/s and wavelength λ = ${lambda1.toFixed(2)} cm remain unchanged across the line.${pauseSuffix}`
        : `Frequency f stays constant (${freqHz.toFixed(1)} Hz) across the shelf; slower shallow speed v₂ = ${v2.toFixed(2)} cm/s compresses wavelength λ₂ = λ₁ / n = ${lambda2.toFixed(2)} cm.${pauseSuffix}`;

    ui.setHUD({
      formulaLatex:
        'v = f\\lambda, \\quad n = \\frac{v_1}{v_2} = \\frac{\\lambda_1}{\\lambda_2} = \\frac{\\sin\\theta_1}{\\sin\\theta_2}',
      formulaText: 'v = f λ,  n = v₁/v₂ = λ₁/λ₂ = sin θ₁ / sin θ₂',
      badge,
      metrics: [
        { label: 'Freq f', value: `${freqHz.toFixed(1)} Hz`, tone: 'accent' },
        { label: 'λ₁ (Deep)', value: `${lambda1.toFixed(2)} cm`, tone: 'accent' },
        { label: 'λ₂ (Shallow)', value: `${lambda2.toFixed(2)} cm`, tone: 'emerald' },
        { label: 'Speed Ratio n', value: n.toFixed(2), tone: 'amber' },
        { label: 'θ₁', value: `${theta1Deg.toFixed(0)}°`, tone: 'amber' },
        { label: 'θ₂', value: `${theta2Deg.toFixed(1)}°`, tone: 'emerald' },
      ],
      note,
    });
    return;
  }

  if (mode === 'reflection') {
    const badge =
      theta1Deg < 0.5
        ? { text: 'Normal Incidence — Standing Wave Superposition!', tone: 'info' }
        : { text: `Law of Reflection: θᵢ = θᵣ = ${theta1Deg.toFixed(0)}°`, tone: 'good' };

    ui.setHUD({
      formulaLatex:
        'v = f\\lambda, \\quad \\theta_i = \\theta_r, \\quad \\lambda_{\\text{ref}} = \\lambda_1',
      formulaText: 'v = f λ,  θᵢ = θᵣ,  λ_ref = λ₁',
      badge,
      metrics: [
        { label: 'Freq f', value: `${freqHz.toFixed(1)} Hz`, tone: 'accent' },
        { label: 'λ₁ (Deep)', value: `${lambda1.toFixed(2)} cm`, tone: 'accent' },
        { label: 'λ (Reflected)', value: `${lambda1.toFixed(2)} cm`, tone: 'emerald' },
        { label: 'Speed Ratio n', value: '1.00' },
        { label: 'θ₁ (θᵢ)', value: `${theta1Deg.toFixed(0)}°`, tone: 'amber' },
        { label: 'θ₂ (θᵣ)', value: `${theta1Deg.toFixed(0)}°`, tone: 'emerald' },
      ],
      note: `Incident and reflected waves share the same depth, speed (${v1.toFixed(1)} cm/s), and wavelength (${lambda1.toFixed(2)} cm), superposing in front of the metal barrier.${pauseSuffix}`,
    });
    return;
  }

  // Mode 2: Gap Diffraction
  let spreadLabel = 'Moderate Fan';
  let badge = { text: `Clear Diffraction Spreading (a / λ = ${ratioAOverL.toFixed(2)})`, tone: 'info' };
  let ratioTone = 'accent';

  if (ratioAOverL <= 1.05) {
    spreadLabel = 'Strong Circular';
    badge = { text: `Strong Circular Huygens Wavelets (a ≤ λ)`, tone: 'good' };
    ratioTone = 'emerald';
  } else if (ratioAOverL >= 2.2) {
    spreadLabel = 'Narrow Beam';
    badge = { text: `Weak Diffraction — Straight Beam (a ≫ λ)`, tone: 'warn' };
    ratioTone = 'amber';
  }

  ui.setHUD({
    formulaLatex:
      'v = f\\lambda, \\quad n = \\frac{v_1}{v_2} = \\frac{\\lambda_1}{\\lambda_2}, \\quad \\sin\\theta \\approx \\frac{\\lambda}{a}',
    formulaText: 'v = f λ,  sin θ ≈ λ / a',
    badge,
    metrics: [
      { label: 'Freq f', value: `${freqHz.toFixed(1)} Hz`, tone: 'accent' },
      { label: 'λ₁ (Deep)', value: `${lambda1.toFixed(2)} cm`, tone: 'accent' },
      { label: 'Gap Width a', value: `${gapWidth.toFixed(1)} cm`, tone: 'amber' },
      { label: 'Ratio a / λ', value: ratioAOverL.toFixed(2), tone: ratioTone },
      { label: 'Spread ±θ', value: `±${spreadDeg.toFixed(0)}°`, tone: 'emerald' },
      { label: 'Pattern', value: spreadLabel, tone: ratioTone },
    ],
    note: `By Huygens' principle, every point across the gap emits secondary circular wavelets. Spreading is maximized when gap width a ≈ λ (now a/λ = ${ratioAOverL.toFixed(2)}).${pauseSuffix}`,
  });
}

function updateGraph(ui, phys) {
  if (!ui || typeof ui.setGraph !== 'function') return;
  const { mode, freqHz, lambda1, lambda2, n, sinT1, sinT2, theta1Deg, ratioAOverL, spreadDeg } = phys;

  if (mode === 'refraction') {
    const invPts = [];
    for (let i = 0; i <= 70; i += 1) {
      const nv = 1.0 + (i / 70) * 1.4;
      invPts.push({ x: nv, y: 1 / nv });
    }

    const snellPts = [];
    const unityPts = [];
    for (let i = 0; i <= 50; i += 1) {
      const sx = i / 50;
      snellPts.push({ x: sx, y: sx / n });
      unityPts.push({ x: sx, y: sx });
    }

    ui.setGraph({
      modes: [
        {
          tabLabel: 'λ₂ / λ₁ vs n',
          title: 'Wavelength Ratio λ₂ / λ₁ vs Speed Ratio n',
          subtitle: `Inverse law λ₂ / λ₁ = 1 / n · Live: λ₁ = ${lambda1.toFixed(2)} cm → λ₂ = ${lambda2.toFixed(2)} cm`,
          xLabel: 'Speed Ratio n = v₁ / v₂',
          yLabel: 'Wavelength Ratio λ₂ / λ₁',
          xMin: 1.0,
          xMax: 2.4,
          yMin: 0.35,
          yMax: 1.05,
          xTicks: 7,
          yTicks: 5,
          formatX: (v) => v.toFixed(2),
          formatY: (v) => v.toFixed(2),
          guides: [
            { y: 1.0, color: 'rgba(148, 163, 184, 0.45)', dash: [4, 4], label: 'Uniform depth (λ₂ = λ₁)' },
          ],
          series: [
            { points: invPts, color: '#38bdf8', width: 2.3, fill: 'rgba(56, 189, 248, 0.12)' },
          ],
          currentPoint: {
            x: n,
            y: lambda2 / lambda1,
            color: '#34d399',
          },
          badgeText: `n = ${n.toFixed(2)} → λ₂/λ₁ = ${(1 / n).toFixed(3)}`,
        },
        {
          tabLabel: 'sin θ₂ vs sin θ₁',
          title: "Snell's Law: sin θ₂ vs sin θ₁",
          subtitle: `Linear slope = 1 / n = ${(1 / n).toFixed(3)} · Water refraction from deep to shallow`,
          xLabel: 'sin θ₁ (Deep Water)',
          yLabel: 'sin θ₂ (Shallow Water)',
          xMin: 0,
          xMax: 1.0,
          yMin: 0,
          yMax: 1.0,
          xTicks: 5,
          yTicks: 5,
          formatX: (v) => v.toFixed(2),
          formatY: (v) => v.toFixed(2),
          series: [
            { points: unityPts, color: 'rgba(148, 163, 184, 0.42)', width: 1.4, dash: [5, 4] },
            { points: snellPts, color: '#34d399', width: 2.4 },
          ],
          currentPoint: {
            x: sinT1,
            y: sinT2,
            color: '#fbbf24',
          },
          badgeText: `Slope = 1/n = ${(1 / n).toFixed(3)}`,
        },
      ],
    });
    return;
  }

  if (mode === 'reflection') {
    const refPts = [
      { x: 0, y: 0 },
      { x: 55, y: 55 },
    ];
    const lamPts = [];
    for (let i = 0; i <= 60; i += 1) {
      const f = 1.0 + (i / 60) * 3.0;
      lamPts.push({ x: f, y: V_DEEP / f });
    }

    ui.setGraph({
      modes: [
        {
          tabLabel: 'θᵣ vs θᵢ',
          title: 'Law of Reflection: θᵣ vs θᵢ',
          subtitle: `Angle of reflection equals angle of incidence (slope = 1.00)`,
          xLabel: 'Incident Angle θᵢ (°)',
          yLabel: 'Reflected Angle θᵣ (°)',
          xMin: 0,
          xMax: 55,
          yMin: 0,
          yMax: 55,
          xTicks: 5,
          yTicks: 5,
          formatX: (v) => `${v.toFixed(0)}°`,
          formatY: (v) => `${v.toFixed(0)}°`,
          series: [{ points: refPts, color: '#34d399', width: 2.3 }],
          currentPoint: { x: theta1Deg, y: theta1Deg, color: '#fbbf24' },
          badgeText: `θᵢ = θᵣ = ${theta1Deg.toFixed(0)}°`,
        },
        {
          tabLabel: 'λ vs f',
          title: 'Wave Equation: λ = v / f (Deep Water)',
          subtitle: `Constant wave speed v = ${V_DEEP.toFixed(1)} cm/s`,
          xLabel: 'Frequency f (Hz)',
          yLabel: 'Wavelength λ (cm)',
          xMin: 1.0,
          xMax: 4.0,
          yMin: 0.5,
          yMax: 4.0,
          xTicks: 6,
          yTicks: 5,
          formatX: (v) => `${v.toFixed(1)}`,
          formatY: (v) => `${v.toFixed(1)}`,
          series: [{ points: lamPts, color: '#38bdf8', width: 2.3, fill: 'rgba(56, 189, 248, 0.12)' }],
          currentPoint: { x: freqHz, y: lambda1, color: '#34d399' },
          badgeText: `f = ${freqHz.toFixed(1)} Hz → λ = ${lambda1.toFixed(2)} cm`,
        },
      ],
    });
    return;
  }

  // Mode 2: Diffraction
  const spreadPts = [];
  for (let i = 0; i <= 80; i += 1) {
    const r = 0.25 + (i / 80) * 4.75;
    const ang = radToDeg(Math.asin(clamp(1 / r, 0, 1)));
    spreadPts.push({ x: r, y: ang });
  }
  const lamPts = [];
  for (let i = 0; i <= 60; i += 1) {
    const f = 1.0 + (i / 60) * 3.0;
    lamPts.push({ x: f, y: V_DEEP / f });
  }

  ui.setGraph({
    modes: [
      {
        tabLabel: 'Spread θ vs a/λ',
        title: 'Diffraction Spreading Angle vs Gap Ratio a / λ',
        subtitle: `Maximum circular spreading when a ≤ λ · Current a / λ = ${ratioAOverL.toFixed(2)}`,
        xLabel: 'Gap-to-Wavelength Ratio a / λ',
        yLabel: 'Spread Half-Angle θ (°)',
        xMin: 0.2,
        xMax: 5.0,
        yMin: 0,
        yMax: 95,
        xTicks: 6,
        yTicks: 5,
        formatX: (v) => v.toFixed(1),
        formatY: (v) => `${v.toFixed(0)}°`,
        guides: [
          { x: 1.0, color: 'rgba(52, 211, 153, 0.78)', dash: [4, 3], label: 'a = λ (Strong Circular)' },
        ],
        series: [{ points: spreadPts, color: '#38bdf8', width: 2.3, fill: 'rgba(56, 189, 248, 0.14)' }],
        currentPoint: {
          x: clamp(ratioAOverL, 0.2, 5.0),
          y: spreadDeg,
          color: ratioAOverL <= 1.05 ? '#34d399' : '#fbbf24',
        },
        badgeText: `a/λ = ${ratioAOverL.toFixed(2)} → ±${spreadDeg.toFixed(0)}°`,
      },
      {
        tabLabel: 'λ vs f',
        title: 'Wave Equation: λ = v / f',
        subtitle: `Higher frequency shortens λ and reduces diffraction for fixed gap a`,
        xLabel: 'Frequency f (Hz)',
        yLabel: 'Wavelength λ (cm)',
        xMin: 1.0,
        xMax: 4.0,
        yMin: 0.5,
        yMax: 4.0,
        xTicks: 6,
        yTicks: 5,
        formatX: (v) => v.toFixed(1),
        formatY: (v) => v.toFixed(1),
        series: [{ points: lamPts, color: '#38bdf8', width: 2.3, fill: 'rgba(56, 189, 248, 0.12)' }],
        currentPoint: { x: freqHz, y: lambda1, color: '#34d399' },
        badgeText: `λ = ${lambda1.toFixed(2)} cm`,
      },
    ],
  });
}

// ─── Caliper Positioning Helper (Locks Crest-to-Crest When Frozen!) ──
function updateWavelengthCalipers(phys, simPhase) {
  if (!state) return;
  const { mode, lambda1, lambda2, k1, n, alphaRad, theta2Rad, gapWidth, paused } = phys;

  if (mode === 'refraction') {
    state.caliperLambda2.setColor(COLORS.refracted);
    // Deep-water λ₁ caliper around (-4.0, +3.1)
    let x1Start = -4.2 - lambda1 * 0.5;
    if (paused) {
      // Snap start exactly to a bright incident wave crest: k1 * x - simPhase = 2π m
      const m = Math.round((k1 * (-3.9) - simPhase) / (2 * Math.PI));
      x1Start = (simPhase + 2 * Math.PI * m) / k1;
      if (x1Start + lambda1 > -0.6) x1Start -= lambda1;
      if (x1Start < -5.9) x1Start += lambda1;
    }
    const z1 = 3.15;
    const p1a = new THREE.Vector3(x1Start, OVERLAY_Y, z1);
    const p1b = new THREE.Vector3(x1Start + lambda1, OVERLAY_Y, z1);
    state.caliperLambda1.setSpan(p1a, p1b);

    setDynamicLabel(
      state.labels,
      state.overlayGroup,
      'lambda1',
      `λ₁ = ${lambda1.toFixed(2)} cm`,
      new THREE.Vector3((p1a.x + p1b.x) * 0.5, OVERLAY_Y + 0.34, z1 + 0.55),
      { color: '#7dd3fc', borderColor: 'rgba(56, 189, 248, 0.6)' }
    );

    // Shallow-water λ₂ caliper around (+3.2, -2.2), aligned perpendicular to shallow wavefronts (along k̂₂)
    const dev = alphaRad - theta2Rad;
    const k2x = Math.cos(dev);
    const k2z = -Math.sin(dev);
    let cx2 = 3.35;
    let cz2 = -2.25;
    if (paused) {
      const k2Mag = n * k1;
      const phiAnchor = k2Mag * (cx2 * k2x + cz2 * k2z);
      const m2 = Math.round((phiAnchor - simPhase) / (2 * Math.PI));
      const targetPhi = simPhase + 2 * Math.PI * m2;
      const shift = (targetPhi - phiAnchor) / k2Mag;
      cx2 += shift * k2x;
      cz2 += shift * k2z;
      // Keep both endpoints comfortably inside the shallow region and tank interior
      if (cx2 + lambda2 * k2x > HALF_W - 0.35 || cz2 + lambda2 * k2z < -HALF_D + 0.35) {
        cx2 -= lambda2 * k2x;
        cz2 -= lambda2 * k2z;
      }
      const sStart = cx2 * Math.cos(alphaRad) - cz2 * Math.sin(alphaRad);
      if (sStart < 0.25) {
        cx2 += lambda2 * k2x;
        cz2 += lambda2 * k2z;
      }
      const p2a = new THREE.Vector3(cx2, OVERLAY_Y, cz2);
      const p2b = new THREE.Vector3(cx2 + lambda2 * k2x, OVERLAY_Y, cz2 + lambda2 * k2z);
      state.caliperLambda2.setSpan(p2a, p2b);
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'lambda2',
        `λ₂ = ${lambda2.toFixed(2)} cm`,
        new THREE.Vector3((p2a.x + p2b.x) * 0.5, OVERLAY_Y + 0.34, (p2a.z + p2b.z) * 0.5 - 0.65),
        { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.6)' }
      );
    } else {
      const p2a = new THREE.Vector3(cx2 - lambda2 * 0.5 * k2x, OVERLAY_Y, cz2 - lambda2 * 0.5 * k2z);
      const p2b = new THREE.Vector3(cx2 + lambda2 * 0.5 * k2x, OVERLAY_Y, cz2 + lambda2 * 0.5 * k2z);
      state.caliperLambda2.setSpan(p2a, p2b);
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'lambda2',
        `λ₂ = ${lambda2.toFixed(2)} cm`,
        new THREE.Vector3(cx2, OVERLAY_Y + 0.34, cz2 - 0.68),
        { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.6)' }
      );
    }
  } else if (mode === 'diffraction') {
    state.caliperLambda2.setColor(COLORS.incident);
    // Incident λ caliper on left
    let xStart = -4.2 - lambda1 * 0.5;
    if (paused) {
      const m = Math.round((k1 * (-4.1) - simPhase) / (2 * Math.PI));
      xStart = (simPhase + 2 * Math.PI * m) / k1;
      if (xStart + lambda1 > -2.1) xStart -= lambda1;
      if (xStart < -5.8) xStart += lambda1;
    }
    const zLam = -3.35;
    const pa = new THREE.Vector3(xStart, OVERLAY_Y, zLam);
    const pb = new THREE.Vector3(xStart + lambda1, OVERLAY_Y, zLam);
    state.caliperLambda1.setSpan(pa, pb);
    setDynamicLabel(
      state.labels,
      state.overlayGroup,
      'lambda1',
      `λ = ${lambda1.toFixed(2)} cm`,
      new THREE.Vector3((pa.x + pb.x) * 0.5, OVERLAY_Y + 0.34, zLam - 0.55),
      { color: '#7dd3fc', borderColor: 'rgba(56, 189, 248, 0.6)' }
    );

    // Gap width caliper right across the slit aperture
    const ga = new THREE.Vector3(X_SLIT + 0.24, OVERLAY_Y + 0.16, -gapWidth / 2);
    const gb = new THREE.Vector3(X_SLIT + 0.24, OVERLAY_Y + 0.16, gapWidth / 2);
    state.caliperLambda2.setSpan(ga, gb);
    setDynamicLabel(
      state.labels,
      state.overlayGroup,
      'gapLabel',
      `a = ${gapWidth.toFixed(1)} cm`,
      new THREE.Vector3(X_SLIT + 1.05, OVERLAY_Y + 0.38, gapWidth / 2 + 0.42),
      { color: '#fcd34d', borderColor: 'rgba(251, 191, 36, 0.6)' }
    );
  } else {
    state.caliperLambda1.visible = false;
    state.caliperLambda2.visible = false;
  }
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'rippleTank',
  title: "Ripple Tank — Wavefronts & Huygens' Principle",
  shortTitle: 'Ripple Tank',
  formulaPreview: 'v = f λ, n = λ₁ / λ₂',
  description:
    "Explore animated 3D water wavefronts undergoing deep-to-shallow refraction (λ₂ = λ₁/n), plane-barrier reflection (θᵢ = θᵣ), and Huygens' circular gap diffraction.",
  iconSvg: ICON_SVG,
  hideOpticalBench: true,
  sceneBackground: 0x06101d,
  cameraPreset: {
    pos3D: [0.0, 10.6, 8.8],
    target3D: [0, 0.8, 0],
    view2D: 'top',
    orthoHeight: 11.4,
    target2D: [0, 0.8, 0],
  },
  defaultParams: {
    tankMode: 'refraction',
    freqHz: 2.0,
    depthRatio: 1.65,
    barrierAngle: 30,
    gapWidth: 1.4,
    paused: false,
  },
  controls: [
    {
      key: 'tankMode',
      type: 'segmented',
      label: 'Ripple Tank Mode',
      options: [
        { label: 'Refraction (Deep→Shallow)', value: 'refraction' },
        { label: 'Reflection', value: 'reflection' },
        { label: 'Gap Diffraction', value: 'diffraction' },
      ],
    },
    {
      key: 'freqHz',
      type: 'range',
      label: 'Wave Frequency f',
      min: 1.0,
      max: 4.0,
      step: 0.1,
      unit: 'Hz',
      decimals: 1,
    },
    {
      key: 'depthRatio',
      type: 'range',
      label: 'Refractive Ratio n = v₁/v₂',
      min: 1.0,
      max: 2.4,
      step: 0.05,
      decimals: 2,
      enabledWhen: (p) => p.tankMode === 'refraction',
      hint: 'Higher n = shallower submerged shelf → slower speed v₂ and shorter λ₂!',
    },
    {
      key: 'barrierAngle',
      type: 'range',
      label: 'Boundary / Barrier Angle',
      min: 0,
      max: 55,
      step: 1,
      unit: '°',
      decimals: 0,
      enabledWhen: (p) => p.tankMode !== 'diffraction',
    },
    {
      key: 'gapWidth',
      type: 'range',
      label: 'Barrier Gap Width a',
      min: 0.6,
      max: 4.5,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
      enabledWhen: (p) => p.tankMode === 'diffraction',
      hint: 'Narrow gap (a ≈ λ) fans out circular wavelets; wide gap (a ≫ λ) stays straight',
    },
    {
      key: 'paused',
      type: 'toggle',
      label: 'Freeze Wavefronts',
      hint: 'Pause crests to measure λ₁ and λ₂ directly!',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'rippleTankExperiment';
    scene.add(root);

    // 1. Dark-anodized translucent ripple tank & backlit centimeter measurement floor
    const hardware = buildRippleTankFrame();
    root.add(hardware.group);

    // 2. Vibrating left-edge wave generator paddle bar
    const paddle = buildVibratingPaddle();
    root.add(paddle.mountGroup);

    // 3. Real-time GLSL animated 3D water plane (140×110)
    const water = buildWaterSurface();
    root.add(water.mesh);

    // 4. Submerged glowing cyan glass shallow-water shelf (Refraction mode)
    const shelfGroup = new THREE.Group();
    const shelfMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.46,
    });
    const initShelf = buildDynamicShelfGeometry(degToRad(30), 0.34);
    const shelfMesh = new THREE.Mesh(initShelf.geom, shelfMat);
    shelfMesh.position.set(0, BOTTOM_Y + 0.01, 0);
    shelfMesh.renderOrder = 3;

    const shelfEdgeBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 1, 10),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.9, toneMapped: false })
    );
    shelfEdgeBeam.renderOrder = 6;
    shelfGroup.add(shelfMesh, shelfEdgeBeam);
    root.add(shelfGroup);

    // 5. Sleek brushed-aluminum reflection barrier (Reflection mode)
    const barrierMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.86,
      roughness: 0.22,
    });
    const barrierGlowMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });

    const reflectGroup = new THREE.Group();
    const reflectWallMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.06, 1.0), barrierMat);
    const reflectFaceStrip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.06, 1.0), barrierGlowMat);
    reflectFaceStrip.position.set(-0.13, 0.18, 0);
    reflectWallMesh.add(reflectFaceStrip);
    reflectGroup.add(reflectWallMesh);
    root.add(reflectGroup);

    // 6. Adjustable brushed-aluminum diffraction gap walls (Diffraction mode)
    const slitGroup = new THREE.Group();
    const slitWallTop = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.08, 1.0), barrierMat);
    const slitWallBot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.08, 1.0), barrierMat);
    const jawTipTop = new THREE.Mesh(new THREE.BoxGeometry(0.30, 1.10, 0.06), barrierGlowMat);
    const jawTipBot = new THREE.Mesh(new THREE.BoxGeometry(0.30, 1.10, 0.06), barrierGlowMat);
    slitGroup.add(slitWallTop, slitWallBot, jawTipTop, jawTipBot);
    root.add(slitGroup);

    // 7. Crisp 3D ray arrows, normal line, boundary trace, angle arcs & wavelength calipers
    const overlayGroup = new THREE.Group();
    const incidentArrow = createRayArrow(COLORS.incident, 0.052, 0.16, 0.42);
    const outArrow = createRayArrow(COLORS.refracted, 0.052, 0.16, 0.42);
    const normalLine = createDashedSegment(COLORS.normal, 0.25, 0.16, 0.86);
    const boundaryLine = createDashedSegment(COLORS.shallowGlow, 0.22, 0.14, 0.65);
    const diffFanTop = createDashedSegment(COLORS.diffraction, 0.22, 0.15, 0.68);
    const diffFanBot = createDashedSegment(COLORS.diffraction, 0.22, 0.15, 0.68);
    const arc1 = createAngleArc(COLORS.incident);
    const arc2 = createAngleArc(COLORS.refracted);
    const caliperLambda1 = createCaliperBracket(COLORS.cyan, 0.22);
    const caliperLambda2 = createCaliperBracket(COLORS.refracted, 0.22);

    overlayGroup.add(
      incidentArrow,
      outArrow,
      normalLine,
      boundaryLine,
      diffFanTop,
      diffFanBot,
      arc1,
      arc2,
      caliperLambda1,
      caliperLambda2
    );
    root.add(overlayGroup);

    state = {
      root,
      ui,
      hardware,
      paddle,
      water,
      shelfGroup,
      shelfMesh,
      shelfEdgeBeam,
      shelfKey: '',
      reflectGroup,
      reflectWallMesh,
      slitGroup,
      slitWallTop,
      slitWallBot,
      jawTipTop,
      jawTipBot,
      overlayGroup,
      incidentArrow,
      outArrow,
      normalLine,
      boundaryLine,
      diffFanTop,
      diffFanBot,
      arc1,
      arc2,
      caliperLambda1,
      caliperLambda2,
      labels: new Map(),
      simPhase: 0,
      phys: computePhysics(this.defaultParams),
    };
  },

  update(params) {
    if (!state) return;
    const phys = computePhysics(params);
    state.phys = phys;

    const {
      mode,
      lambda1,
      k1,
      n,
      alphaRad,
      theta1Deg,
      theta2Rad,
      theta2Deg,
      gapWidth,
      ratioAOverL,
      spreadRad,
      refSpan,
    } = phys;

    // 1. Sync GLSL water shader uniforms
    const u = state.water.uniforms;
    u.uMode.value = mode === 'refraction' ? 0 : mode === 'reflection' ? 1 : 2;
    u.uK1.value = k1;
    u.uLambda1.value = lambda1;
    u.uN.value = n;
    u.uAlpha.value = alphaRad;
    u.uGapWidth.value = gapWidth;
    u.uRefU.value.set(refSpan.uMin, refSpan.uMax);

    // 2. Toggle mode-specific hardware & reset labels cleanly
    state.shelfGroup.visible = mode === 'refraction' && n > 1.005;
    state.reflectGroup.visible = mode === 'reflection';
    state.slitGroup.visible = mode === 'diffraction';
    hideAllLabels(state.labels);

    // 3. Mode-specific geometry & crisp 3D optical/wavefront overlays
    if (mode === 'refraction') {
      // Rebuild extruded submerged glass shelf only when angle or depth ratio changes
      const shelfHeight = 0.08 + ((n - 1.0) / 1.4) * 0.44;
      const shelfKey = `${theta1Deg.toFixed(1)}:${shelfHeight.toFixed(3)}`;
      if (state.shelfKey !== shelfKey) {
        state.shelfKey = shelfKey;
        const { geom, edgeStart, edgeEnd } = buildDynamicShelfGeometry(alphaRad, shelfHeight);
        state.shelfMesh.geometry.dispose();
        state.shelfMesh.geometry = geom;

        // Position luminous cyan bevel edge along boundary line
        const e1 = new THREE.Vector3(edgeStart.x, BOTTOM_Y + shelfHeight + 0.015, edgeStart.z);
        const e2 = new THREE.Vector3(edgeEnd.x, BOTTOM_Y + shelfHeight + 0.015, edgeEnd.z);
        const edgeDir = _tmpDir.subVectors(e2, e1);
        const edgeLen = edgeDir.length();
        state.shelfEdgeBeam.position.copy(e1).addScaledVector(edgeDir, 0.5);
        state.shelfEdgeBeam.scale.set(1, Math.max(0.05, edgeLen), 1);
        state.shelfEdgeBeam.quaternion.setFromUnitVectors(_upY, edgeDir.normalize());

        // Crisp dashed boundary indicator slightly above water
        state.boundaryLine.setEndpoints(
          new THREE.Vector3(edgeStart.x, OVERLAY_Y - 0.04, edgeStart.z),
          new THREE.Vector3(edgeEnd.x, OVERLAY_Y - 0.04, edgeEnd.z)
        );
      }

      state.boundaryLine.visible = true;
      state.normalLine.visible = true;
      state.diffFanTop.visible = false;
      state.diffFanBot.visible = false;

      // Normal line perpendicular to boundary at origin: nHat = (cos a, -sin a)
      const nx = Math.cos(alphaRad);
      const nz = -Math.sin(alphaRad);
      state.normalLine.setEndpoints(
        new THREE.Vector3(-nx * 3.1, OVERLAY_Y, -nz * 3.1),
        new THREE.Vector3(nx * 3.1, OVERLAY_Y, nz * 3.1)
      );

      // Incident ray arrow perpendicular to incident wavefronts (+x direction into origin)
      state.incidentArrow.setEndpoints(
        new THREE.Vector3(-4.5, OVERLAY_Y, 0),
        new THREE.Vector3(-0.08, OVERLAY_Y, 0)
      );

      // Refracted ray arrow perpendicular to shallow wavefronts: kHat2 = (cos(a-t2), -sin(a-t2))
      const dev = alphaRad - theta2Rad;
      const rx = Math.cos(dev);
      const rz = -Math.sin(dev);
      state.outArrow.setEndpoints(
        new THREE.Vector3(0.06 * rx, OVERLAY_Y, 0.06 * rz),
        new THREE.Vector3(4.3 * rx, OVERLAY_Y, 4.3 * rz)
      );

      // Angle arcs around the normal at (0, 0)
      // Incident ray points FROM (-1, 0) (angle π); deep-side normal is (-nx, -nz) (angle π - α)
      state.arc1.setArc(0, 0, 1.55, Math.PI - alphaRad, Math.PI);
      // Refracted ray is at angle -(α - θ₂); shallow-side normal is at angle -α
      state.arc2.setArc(0, 0, 1.75, -alphaRad, -dev);

      // Floating text labels
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'deep',
        'Deep Water (v₁, λ₁)',
        new THREE.Vector3(-4.1, OVERLAY_Y + 0.42, -3.55),
        { color: '#7dd3fc', borderColor: 'rgba(56, 189, 248, 0.5)' }
      );
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'shallow',
        'Shallow Shelf (v₂, λ₂)',
        new THREE.Vector3(4.0, OVERLAY_Y + 0.42, 3.55),
        { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.5)' }
      );
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'normal',
        'Normal',
        new THREE.Vector3(-nx * 3.45, OVERLAY_Y + 0.35, -nz * 3.45),
        { color: '#e2e8f0', borderColor: 'rgba(148, 163, 184, 0.45)', scale: 0.0085 }
      );

      if (theta1Deg >= 5) {
        const midA1 = Math.PI - alphaRad * 0.5;
        setDynamicLabel(
          state.labels,
          state.overlayGroup,
          'theta1',
          `θ₁ = ${theta1Deg.toFixed(0)}°`,
          new THREE.Vector3(Math.cos(midA1) * 2.25, OVERLAY_Y + 0.36, Math.sin(midA1) * 2.25),
          { color: '#fcd34d', borderColor: 'rgba(251, 191, 36, 0.55)', scale: 0.0088 }
        );
        const midA2 = -alphaRad + theta2Rad * 0.5;
        setDynamicLabel(
          state.labels,
          state.overlayGroup,
          'theta2',
          `θ₂ = ${theta2Deg.toFixed(1)}°`,
          new THREE.Vector3(Math.cos(midA2) * 2.45, OVERLAY_Y + 0.36, Math.sin(midA2) * 2.45),
          { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.55)', scale: 0.0088 }
        );
      }
    } else if (mode === 'reflection') {
      // Position brushed-aluminum barrier bar along x - X_REFLECT = z * tan(alpha)
      const uMid = 0.5 * (refSpan.uMin + refSpan.uMax);
      const bx = X_REFLECT + uMid * Math.sin(alphaRad);
      const bz = uMid * Math.cos(alphaRad);

      state.reflectWallMesh.position.set(bx, BOTTOM_Y + 0.54, bz);
      state.reflectWallMesh.scale.set(1, 1, refSpan.length);
      // Local +Z rotates to (sin(alpha), 0, cos(alpha)) when rotation.y = +alphaRad!
      state.reflectWallMesh.rotation.set(0, alphaRad, 0);

      state.boundaryLine.visible = false;
      state.normalLine.visible = true;
      state.diffFanTop.visible = false;
      state.diffFanBot.visible = false;

      // Outward normal pointing back into incident water: (-cos a, +sin a)
      const nx = -Math.cos(alphaRad);
      const nz = Math.sin(alphaRad);
      state.normalLine.setEndpoints(
        new THREE.Vector3(X_REFLECT, OVERLAY_Y, 0),
        new THREE.Vector3(X_REFLECT + nx * 3.5, OVERLAY_Y, nz * 3.5)
      );

      // Incident ray arrow (+x hitting barrier at (X_REFLECT, 0))
      state.incidentArrow.setEndpoints(
        new THREE.Vector3(-4.4, OVERLAY_Y, 0),
        new THREE.Vector3(X_REFLECT - 0.12, OVERLAY_Y, 0)
      );

      // Reflected ray arrow leaving (X_REFLECT, 0) along (-cos 2a, +sin 2a)
      const rx = -Math.cos(2 * alphaRad);
      const rz = Math.sin(2 * alphaRad);
      // Clip ray length cleanly inside tank interior
      let rLen = 4.2;
      if (rz > 1e-4) rLen = Math.min(rLen, (HALF_D - 0.55) / rz);
      if (rx < -1e-4) rLen = Math.min(rLen, (-HALF_W + 0.85 - X_REFLECT) / rx);
      if (rx > 1e-4) rLen = Math.min(rLen, (HALF_W - 0.55 - X_REFLECT) / rx);
      rLen = Math.max(1.2, rLen);

      state.outArrow.setEndpoints(
        new THREE.Vector3(X_REFLECT + rx * 0.1, OVERLAY_Y, rz * 0.1),
        new THREE.Vector3(X_REFLECT + rx * rLen, OVERLAY_Y, rz * rLen)
      );

      // Angle arcs: incident side (angle π -> π - α) vs reflected side (angle π - 2α -> π - α)
      state.arc1.setArc(X_REFLECT, 0, 1.55, Math.PI - alphaRad, Math.PI);
      state.arc2.setArc(X_REFLECT, 0, 1.80, Math.PI - 2 * alphaRad, Math.PI - alphaRad);

      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'barrier',
        'Plane Metal Barrier',
        new THREE.Vector3(X_REFLECT + 1.85, OVERLAY_Y + 0.44, -2.55),
        { color: '#e2e8f0', borderColor: 'rgba(148, 163, 184, 0.5)' }
      );
      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'incRay',
        'Incident Wavefronts',
        new THREE.Vector3(-3.3, OVERLAY_Y + 0.36, -0.78),
        { color: '#fcd34d', borderColor: 'rgba(251, 191, 36, 0.55)', scale: 0.0088 }
      );
      if (theta1Deg >= 5) {
        setDynamicLabel(
          state.labels,
          state.overlayGroup,
          'refRay',
          `Reflected (θᵢ = θᵣ = ${theta1Deg.toFixed(0)}°)`,
          new THREE.Vector3(
            X_REFLECT + rx * (rLen * 0.68) - 0.3,
            OVERLAY_Y + 0.38,
            rz * (rLen * 0.68) + 0.62
          ),
          { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.55)', scale: 0.0088 }
        );
      } else {
        setDynamicLabel(
          state.labels,
          state.overlayGroup,
          'refRay',
          'Standing Wave (θᵢ = θᵣ = 0°)',
          new THREE.Vector3(-1.2, OVERLAY_Y + 0.38, 1.45),
          { color: '#6ee7b7', borderColor: 'rgba(52, 211, 153, 0.55)', scale: 0.0088 }
        );
      }
    } else {
      // Mode 2: Gap Diffraction
      const halfA = gapWidth * 0.5;
      const armLen = Math.max(0.25, HALF_D - 0.06 - halfA);
      const topMidZ = -(halfA + armLen * 0.5);
      const botMidZ = halfA + armLen * 0.5;

      state.slitWallTop.position.set(X_SLIT, BOTTOM_Y + 0.55, topMidZ);
      state.slitWallTop.scale.set(1, 1, armLen);
      state.slitWallBot.position.set(X_SLIT, BOTTOM_Y + 0.55, botMidZ);
      state.slitWallBot.scale.set(1, 1, armLen);

      state.jawTipTop.position.set(X_SLIT, BOTTOM_Y + 0.56, -halfA - 0.02);
      state.jawTipBot.position.set(X_SLIT, BOTTOM_Y + 0.56, halfA + 0.02);

      state.boundaryLine.visible = false;
      state.normalLine.visible = false;
      state.outArrow.visible = false;
      state.arc1.visible = false;
      state.arc2.visible = false;

      // Incident direction arrow on left of slit
      state.incidentArrow.setEndpoints(
        new THREE.Vector3(-5.3, OVERLAY_Y, 0),
        new THREE.Vector3(X_SLIT - 0.42, OVERLAY_Y, 0)
      );

      // Subtle Huygens diffraction spread envelope fan rays
      const visualSpread = Math.min(degToRad(74), spreadRad);
      const fx = Math.cos(visualSpread);
      const fz = Math.sin(visualSpread);
      const fanLen = Math.min(5.2, (HALF_D - 0.5) / Math.max(fz, 0.15));

      state.diffFanTop.visible = true;
      state.diffFanBot.visible = true;
      state.diffFanTop.setEndpoints(
        new THREE.Vector3(X_SLIT + 0.15, OVERLAY_Y, -halfA * 0.4),
        new THREE.Vector3(X_SLIT + 0.15 + fx * fanLen, OVERLAY_Y, -halfA * 0.4 - fz * fanLen)
      );
      state.diffFanBot.setEndpoints(
        new THREE.Vector3(X_SLIT + 0.15, OVERLAY_Y, halfA * 0.4),
        new THREE.Vector3(X_SLIT + 0.15 + fx * fanLen, OVERLAY_Y, halfA * 0.4 + fz * fanLen)
      );

      const desc =
        ratioAOverL <= 1.05
          ? `Circular Huygens Wavelets (a/λ = ${ratioAOverL.toFixed(2)})`
          : ratioAOverL >= 2.2
            ? `Straight Beam, Weak Spreading (a/λ = ${ratioAOverL.toFixed(2)})`
            : `Diffracted Wavefronts (a/λ = ${ratioAOverL.toFixed(2)})`;

      setDynamicLabel(
        state.labels,
        state.overlayGroup,
        'huygens',
        desc,
        new THREE.Vector3(2.85, OVERLAY_Y + 0.42, -3.55),
        { color: '#67e8f9', borderColor: 'rgba(103, 232, 249, 0.55)' }
      );
    }

    // 4. Sync measurement calipers, HUD, and Lab Graph
    updateWavelengthCalipers(phys, state.simPhase);
    updateHUD(state.ui, phys);
    updateGraph(state.ui, phys);
  },

  tick(_elapsed, dt) {
    if (!state) return;
    const { freqHz, k1, paused } = state.phys;
    const safeDt = Number.isFinite(dt) ? dt : 0;

    if (!paused) {
      const omega = 2 * Math.PI * freqHz;
      state.simPhase = (state.simPhase + omega * safeDt) % (Math.PI * 2);
    }

    // Drive GPU wave shader phase
    state.water.uniforms.uPhase.value = state.simPhase;

    // Synchronize physical vibrating paddle dipper bar with exact wave elevation at X_PADDLE
    const paddleWave = Math.cos(k1 * X_PADDLE - state.simPhase);
    state.paddle.dipperGroup.position.y = WATER_Y + paddleWave * 0.085;
    state.paddle.camWheel.rotation.x = state.simPhase;
    const ledPulse = 0.65 + 0.35 * (paddleWave * 0.5 + 0.5);
    state.paddle.ledBeacon.material.emissiveIntensity = paused ? 0.35 : ledPulse * 1.45;
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    if (state.hardware?.floorTex) {
      state.hardware.floorTex.dispose();
    }
    disposeObject3D(state.root);
    state.labels.clear();
    state = null;
  },
};
