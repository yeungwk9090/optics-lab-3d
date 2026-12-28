import * as THREE from 'three';
import {
  snellRefract,
  createLaserRay,
  createDashedLine,
  createTextSprite,
  disposeObject3D,
  degToRad,
  radToDeg,
} from '../utils/opticsMath.js';

// ─── Scene Geometry & Optical Constants (XY Plane, z = 0) ────────────
const N_AIR = 1.0;

const Y_SURF = 2.0;
const Y_BED = -1.25;
const SLAB_HALF_W = 6.0;
const SLAB_DEPTH = 4.4;
const SLAB_HALF_Z = SLAB_DEPTH / 2;
const SLAB_HEIGHT = Y_SURF - Y_BED;

const INC_LEN = 4.65;
const REFL_LEN = 4.75;
const LENS_DIST = 2.85;
const REFR_MAX_LEN = 3.9;

const WAVE_K = 4.6;
const WAVE_OMEGA = 4.8;
const MAX_POL_AMP = 0.44;
const BREWSTER_SNAP_DEG = 1.5;

const WAVE_SEG_X = 64;
const WAVE_SEG_Z = 22;
const CURVE_SAMPLES = 56;
const ARC_SEGMENTS = 28;

const COLORS = Object.freeze({
  sunCore: 0xfffbeb,
  sunGold: 0xfde047,
  incBeam: 0xfef3c7,
  pPol: 0x38bdf8, // Cyan: in-plane (XY) p-polarised component
  sPol: 0xfbbf24, // Amber: horizontal (Z, parallel to surface) s-polarised component
  refrBeam: 0x7dd3fc,
  brewsterGood: 0x34d399, // Emerald: right-angle / glare eliminated
  glareAlert: 0xfb7185,
  normal: 0x94a3b8,
  fishOrange: 0xff6b1a,
  fishCream: 0xfff7ed,
  fishFin: 0xfb923c,
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <line x1="1.5" y1="12.2" x2="16.5" y2="12.2" stroke="#38bdf8" />
  <path d="M2.6 4.2L9 12.2L15.4 4.2" stroke="#fbbf24" />
  <path d="M9 12.2L12.6 16.5" stroke="#38bdf8" stroke-opacity="0.85" />
  <rect x="11.2" y="5.1" width="3.4" height="2.4" rx="0.9" fill="rgba(52,211,153,0.22)" stroke="#34d399" />
  <line x1="12.9" y1="5.4" x2="12.9" y2="7.2" stroke="#34d399" />
</svg>`;

// Reusable scratch math objects (zero GC allocations inside tick())
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _vPos = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vZ = new THREE.Vector3(0, 0, 1);
const _matBasis = new THREE.Matrix4();

// Module runtime state
let state = null;

// ─── Exact Fresnel & Brewster Physics ────────────────────────────────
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
 * Exact Fresnel intensity reflectances R_s (horizontal, perpendicular to plane of incidence)
 * and R_p (vertical / in-plane, parallel to plane of incidence) at an air -> dielectric interface.
 */
function computeFresnelPol(theta1Rad, n1, n2) {
  const sin1 = Math.sin(theta1Rad);
  const cos1 = Math.cos(theta1Rad);
  const sin2 = clamp((n1 / n2) * sin1, -1, 1);
  const cos2 = Math.sqrt(Math.max(0, 1 - sin2 * sin2));
  const theta2Rad = Math.asin(sin2);

  const denomS = n1 * cos1 + n2 * cos2;
  const denomP = n2 * cos1 + n1 * cos2;
  const rs = denomS > 1e-12 ? (n1 * cos1 - n2 * cos2) / denomS : 0;
  const rp = denomP > 1e-12 ? (n2 * cos1 - n1 * cos2) / denomP : 0;

  const Rs = rs * rs;
  const Rp = rp * rp;
  const Ravg = 0.5 * (Rs + Rp);
  const sumR = Rs + Rp;
  const dop = sumR > 1e-12 ? Math.abs(Rs - Rp) / sumR : 0;
  const thetaBRad = Math.atan(n2 / n1);

  return {
    theta1Rad,
    theta2Rad,
    thetaBRad,
    cos1,
    cos2,
    rs,
    rp,
    Rs,
    Rp,
    Ravg,
    Ts: Math.max(0, 1 - Rs),
    Tp: Math.max(0, 1 - Rp),
    dop,
  };
}

/**
 * Smooth perceptual visual amplitude from Fresnel reflectance R ∈ [0, 1].
 * Preserves exact 0 when R_p vanishes at Brewster's angle while keeping
 * 2%-10% dielectric reflections clearly readable in the 3D diagram.
 */
function visualPolAmp(R) {
  if (R < 1.2e-4) return 0;
  return Math.min(1.0, Math.pow(R, 0.36) * 1.08);
}

/**
 * Analytical surface ripple wave matching vertex shader displacement.
 */
function sampleRippleY(x, z, elapsed, calmFactor = 1.0) {
  return (
    calmFactor *
    (Math.sin(x * 1.45 + elapsed * 2.1) * 0.018 +
      Math.cos(z * 2.1 - x * 0.85 + elapsed * 1.75) * 0.011 +
      Math.sin((x + z) * 2.6 - elapsed * 2.6) * 0.006)
  );
}

/**
 * Identify readable surface preset label from refractive index n2.
 */
function describeMedium(n2) {
  if (n2 < 1.29) return 'Low-Index Fluid';
  if (n2 <= 1.37) return 'Water Surface';
  if (n2 <= 1.47) return 'Oil / Acrylic';
  if (n2 <= 1.535) return 'Glass Surface';
  if (n2 <= 1.62) return 'Wet Asphalt / Road';
  if (n2 <= 1.85) return 'Flint Glass / Crystal';
  return 'High-Index Diamond';
}

// ─── Procedural Textures & Custom Shaders ────────────────────────────
function createGlowTexture(inner = '#ffffff', mid = '#fde047', outer = 'rgba(251,191,36,0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, inner);
  grad.addColorStop(0.28, mid);
  grad.addColorStop(0.65, outer);
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSeabedTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1d3c53');
  grad.addColorStop(0.5, '#26495c');
  grad.addColorStop(1.0, '#183244');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle warm sand ripples + aquatic caustic highlights
  for (let i = 0; i < 11; i += 1) {
    const ry = 14 + i * 22;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(186, 230, 253, 0.16)' : 'rgba(245, 208, 140, 0.15)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 14) {
      const y = ry + Math.sin((x / w) * Math.PI * 6 + i * 0.9) * 4.5;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const rand = deterministicRand(8831);
  for (let i = 0; i < 1400; i += 1) {
    const px = rand() * w;
    const py = rand() * h;
    const r = 0.8 + rand() * 1.9;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(253, 230, 178, 0.18)' : 'rgba(12, 32, 48, 0.25)';
    ctx.fillRect(px, py, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 1.0);
  return tex;
}

function createWaterSurfaceShaderMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uRippleAmp: { value: 1.0 },
      uGlareStrength: { value: 0.5 },
      uDeepColor: { value: new THREE.Color(0x0c4a6e) },
      uBrightColor: { value: new THREE.Color(0x38bdf8) },
      uGlintColor: { value: new THREE.Color(0xfffbeb) },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uRippleAmp;
      varying vec3 vLocalPos;
      varying vec2 vUv;
      varying float vWaveH;

      void main() {
        vUv = uv;
        vec3 p = position;
        // PlaneGeometry rotated -PI/2 around X puts world X in p.x and world -Z in p.y
        float wx = p.x;
        float wz = -p.y;
        float h = uRippleAmp * (
          sin(wx * 1.45 + uTime * 2.1) * 0.018 +
          cos(wz * 2.1 - wx * 0.85 + uTime * 1.75) * 0.011 +
          sin((wx + wz) * 2.6 - uTime * 2.6) * 0.006
        );
        p.z += h;
        vWaveH = h;
        vLocalPos = vec3(wx, h, wz);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uRippleAmp;
      uniform float uGlareStrength;
      uniform vec3 uDeepColor;
      uniform vec3 uBrightColor;
      uniform vec3 uGlintColor;
      varying vec3 vLocalPos;
      varying vec2 vUv;
      varying float vWaveH;

      void main() {
        float shimmer = 0.5 + 0.5 * sin(vLocalPos.x * 2.8 - uTime * 2.4 + cos(vLocalPos.z * 2.6 + uTime * 1.5));
        float crest = smoothstep(-0.02, 0.028, vWaveH) * uRippleAmp;
        vec3 col = mix(uDeepColor, uBrightColor, 0.32 + 0.34 * shimmer + 0.25 * crest);

        // Sun reflection hotspot around hit point (0, 0) elongated slightly toward +X
        float dx = (vLocalPos.x - 0.15) * 0.55;
        float dz = vLocalPos.z * 0.85;
        float distSq = dx * dx + dz * dz;
        float hotspot = exp(-distSq * 1.55);
        float sparkles = pow(max(0.0, sin(vLocalPos.x * 9.0 + uTime * 4.2) * cos(vLocalPos.z * 8.0 - uTime * 3.1)), 4.0);

        float glare = hotspot * (0.28 + 0.72 * uGlareStrength) + hotspot * sparkles * 0.55 * uGlareStrength;
        col = mix(col, uGlintColor, clamp(glare, 0.0, 0.92));

        // Subtle clean border highlight along slab rim
        float edgeX = smoothstep(0.46, 0.5, abs(vUv.x - 0.5));
        float edgeY = smoothstep(0.45, 0.5, abs(vUv.y - 0.5));
        float rim = max(edgeX, edgeY);
        col += vec3(0.45, 0.85, 1.0) * rim * 0.28;

        float alpha = clamp(0.44 + 0.28 * glare + 0.18 * rim, 0.38, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

// ─── 3D Props Builders ───────────────────────────────────────────────

/**
 * Build the shimmering translucent water/glass slab, sandy seabed, pebbles,
 * swaying seagrass, and cute glowing underwater fish.
 */
function buildWaterSlabEnvironment(parent, glowTex, seabedTex) {
  const envGroup = new THREE.Group();
  envGroup.name = 'waterSlabEnv';
  parent.add(envGroup);

  // 1. Animated water / glass top surface
  const surfGeom = new THREE.PlaneGeometry(SLAB_HALF_W * 2, SLAB_DEPTH, WAVE_SEG_X, WAVE_SEG_Z);
  const surfMat = createWaterSurfaceShaderMaterial();
  const surfMesh = new THREE.Mesh(surfGeom, surfMat);
  surfMesh.rotation.x = -Math.PI / 2;
  surfMesh.position.set(0, Y_SURF, 0);
  surfMesh.renderOrder = 5;
  envGroup.add(surfMesh);

  // 2. Crisp z = 0 waterline & front glass meniscus lines
  const linePtsCenter = [];
  const linePtsFront = [];
  for (let i = 0; i <= WAVE_SEG_X; i += 1) {
    const x = -SLAB_HALF_W + (i / WAVE_SEG_X) * SLAB_HALF_W * 2;
    linePtsCenter.push(new THREE.Vector3(x, Y_SURF, 0.015));
    linePtsFront.push(new THREE.Vector3(x, Y_SURF, SLAB_HALF_Z));
  }
  const waterlineCenter = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(linePtsCenter),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.92 })
  );
  waterlineCenter.renderOrder = 8;
  const waterlineFront = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(linePtsFront),
    new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.65 })
  );
  waterlineFront.renderOrder = 8;
  envGroup.add(waterlineCenter, waterlineFront);

  // 3. Translucent slab body + sleek bevel wireframe
  const bodyGeom = new THREE.BoxGeometry(SLAB_HALF_W * 2, SLAB_HEIGHT, SLAB_DEPTH);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c4a6e,
    emissive: 0x082f49,
    emissiveIntensity: 0.35,
    roughness: 0.18,
    metalness: 0.05,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
  bodyMesh.position.set(0, Y_BED + SLAB_HEIGHT * 0.5, 0);
  bodyMesh.renderOrder = 2;
  envGroup.add(bodyMesh);

  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.34,
  });
  const bodyEdges = new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeom), edgeMat);
  bodyEdges.position.copy(bodyMesh.position);
  bodyEdges.renderOrder = 6;
  envGroup.add(bodyEdges);

  // 4. Seabed floor plate + underwater pebbles & seagrass
  const bedMesh = new THREE.Mesh(
    new THREE.BoxGeometry(SLAB_HALF_W * 2, 0.16, SLAB_DEPTH),
    new THREE.MeshStandardMaterial({
      map: seabedTex,
      color: 0x94c5d8,
      roughness: 0.85,
      metalness: 0.08,
    })
  );
  bedMesh.position.set(0, Y_BED - 0.08, 0);
  bedMesh.receiveShadow = true;
  envGroup.add(bedMesh);

  // Smooth river pebbles on seabed
  const rand = deterministicRand(2026);
  const pebbleGeom = new THREE.SphereGeometry(1, 10, 8);
  const pebblePalette = [0x64748b, 0x475569, 0x78716c, 0x94a3b8, 0x3f6275];
  for (let i = 0; i < 18; i += 1) {
    const px = -SLAB_HALF_W + 0.55 + rand() * (SLAB_HALF_W * 2 - 1.1);
    const pz = -SLAB_HALF_Z + 0.45 + rand() * (SLAB_DEPTH - 0.9);
    const sx = 0.14 + rand() * 0.24;
    const sy = 0.06 + rand() * 0.09;
    const sz = 0.12 + rand() * 0.2;
    const peb = new THREE.Mesh(
      pebbleGeom,
      new THREE.MeshStandardMaterial({
        color: pebblePalette[i % pebblePalette.length],
        roughness: 0.72,
        metalness: 0.1,
      })
    );
    peb.scale.set(sx, sy, sz);
    peb.position.set(px, Y_BED + sy * 0.55, pz);
    peb.rotation.y = rand() * Math.PI;
    envGroup.add(peb);
  }

  // Swaying underwater seagrass fronds (kept on left & far right edges, clear of refracted ray)
  const kelpFronds = [];
  const kelpClusters = [
    { x: -4.85, z: -0.75, count: 4 },
    { x: -3.7, z: 0.95, count: 3 },
    { x: 4.65, z: -0.65, count: 4 },
    { x: 3.9, z: 1.05, count: 3 },
  ];
  const kelpMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x065f46,
    emissiveIntensity: 0.35,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });

  for (const cl of kelpClusters) {
    for (let k = 0; k < cl.count; k += 1) {
      const h = 0.72 + rand() * 0.65;
      const w = 0.11 + rand() * 0.06;
      const geom = new THREE.PlaneGeometry(w, h, 1, 7);
      geom.translate(0, h / 2, 0);
      // Taper blade near tip
      const pos = geom.attributes.position;
      for (let vi = 0; vi < pos.count; vi += 1) {
        const y = pos.getY(vi);
        const frac = clamp(y / h, 0, 1);
        const taper = 1.0 - 0.78 * Math.pow(frac, 1.5);
        pos.setX(vi, pos.getX(vi) * taper);
      }
      geom.computeVertexNormals();
      const basePos = new Float32Array(pos.array);
      const blade = new THREE.Mesh(geom, kelpMat);
      blade.position.set(cl.x + (rand() - 0.5) * 0.45, Y_BED + 0.01, cl.z + (rand() - 0.5) * 0.45);
      blade.rotation.y = rand() * Math.PI;
      blade.userData = { basePos, height: h, phase: rand() * Math.PI * 2 };
      envGroup.add(blade);
      kelpFronds.push(blade);
    }
  }

  // 5. Cute Glowing Underwater Fish (positioned left-of-center so refracted ray never clips it)
  const fish = buildGlowingFish(glowTex);
  fish.position.set(-2.35, 0.32, 0.18);
  envGroup.add(fish);

  // Subtle glowing seabed caustic spotlight pool under the fish
  const causticHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  causticHalo.position.set(-2.35, 0.32, -0.35);
  causticHalo.scale.set(2.4, 1.4, 1);
  envGroup.add(causticHalo);

  // 6. Rising translucent micro-bubbles near the fish
  const bubbles = [];
  const bubbleGeom = new THREE.SphereGeometry(1, 10, 8);
  const bubbleMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  for (let i = 0; i < 12; i += 1) {
    const bMesh = new THREE.Mesh(bubbleGeom, bubbleMat);
    const radius = 0.03 + rand() * 0.035;
    bMesh.scale.setScalar(radius);
    envGroup.add(bMesh);
    bubbles.push({
      mesh: bMesh,
      baseX: -3.4 + rand() * 2.4,
      baseZ: -0.7 + rand() * 1.4,
      radius,
      speed: 0.35 + rand() * 0.32,
      startOffset: rand(),
      phase: rand() * Math.PI * 2,
    });
  }

  return {
    envGroup,
    surfMat,
    waterlineCenter,
    waterlineFront,
    bodyMat,
    edgeMat,
    fish,
    kelpFronds,
    bubbles,
  };
}

/**
 * Build a cute luminous tropical clownfish swimming smoothly underwater.
 */
function buildGlowingFish(glowTex) {
  const group = new THREE.Group();
  group.name = 'glowingFish';

  // Sculpted plump body (oriented facing +X)
  const bodyGeom = new THREE.SphereGeometry(0.42, 24, 18);
  bodyGeom.scale(1.48, 0.86, 0.62);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: COLORS.fishOrange,
    emissive: 0xc2410c,
    emissiveIntensity: 0.48,
    roughness: 0.32,
    metalness: 0.08,
  });
  const body = new THREE.Mesh(bodyGeom, bodyMat);
  group.add(body);

  // Two crisp cream clownfish stripes wrapping around the body
  const stripeMat = new THREE.MeshStandardMaterial({
    color: COLORS.fishCream,
    emissive: 0xfef3c7,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  const stripe1 = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 10, 24), stripeMat);
  stripe1.rotation.y = Math.PI / 2;
  stripe1.scale.set(0.68, 1.04, 1.0);
  stripe1.position.set(0.12, 0, 0);
  group.add(stripe1);

  const stripe2 = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.045, 10, 24), stripeMat);
  stripe2.rotation.y = Math.PI / 2;
  stripe2.scale.set(0.68, 1.02, 1.0);
  stripe2.position.set(-0.24, 0, 0);
  group.add(stripe2);

  // Wagging tail fin pivot at -X
  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.56, 0, 0);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.quadraticCurveTo(-0.22, 0.28, -0.42, 0.32);
  tailShape.quadraticCurveTo(-0.3, 0, -0.42, -0.32);
  tailShape.quadraticCurveTo(-0.22, -0.28, 0, 0);
  const tailGeom = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  tailGeom.translate(0, 0, -0.02);
  const finMat = new THREE.MeshStandardMaterial({
    color: COLORS.fishFin,
    emissive: 0xea580c,
    emissiveIntensity: 0.42,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const tailMesh = new THREE.Mesh(tailGeom, finMat);
  tailPivot.add(tailMesh);
  group.add(tailPivot);

  // Cute dorsal fin on top
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(-0.25, 0);
  dorsalShape.quadraticCurveTo(0.0, 0.3, 0.24, 0.06);
  dorsalShape.lineTo(-0.25, 0);
  const dorsalMesh = new THREE.Mesh(new THREE.ShapeGeometry(dorsalShape), finMat);
  dorsalMesh.position.set(-0.04, 0.3, 0);
  group.add(dorsalMesh);

  // Fluttering pectoral fins on both sides
  const pecPivots = [];
  const pecGeom = new THREE.CircleGeometry(0.16, 12);
  pecGeom.scale(1.25, 0.65, 1);
  for (const sign of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(0.1, -0.08, sign * 0.23);
    const fin = new THREE.Mesh(pecGeom, finMat);
    fin.position.set(-0.09, -0.02, 0);
    fin.rotation.y = sign * 0.45;
    piv.add(fin);
    group.add(piv);
    pecPivots.push({ piv, sign });
  }

  // Expressive glossy eyes on both sides
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  for (const sign of [-1, 1]) {
    const eyeWhite = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), whiteMat);
    eyeWhite.position.set(0.36, 0.09, sign * 0.17);
    const eyePupil = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), pupilMat);
    eyePupil.position.set(0.41, 0.095, sign * 0.21);
    group.add(eyeWhite, eyePupil);
  }

  // Soft warm bioluminescent aura so fish pops clearly through translucent water
  const aura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xfdba74,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  aura.scale.set(1.75, 1.15, 1);
  group.add(aura);

  group.userData = {
    baseY: 0.32,
    tailPivot,
    pecPivots,
  };
  return group;
}

/**
 * Build radiant 3D Sun emitter at the start of the incident beam.
 */
function buildSunEmitter(glowTex) {
  const group = new THREE.Group();
  group.name = 'sunEmitter';

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 20, 16),
    new THREE.MeshBasicMaterial({ color: COLORS.sunCore, toneMapped: false })
  );
  const innerHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: COLORS.sunGold,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  innerHalo.scale.set(1.25, 1.25, 1);

  const outerHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  outerHalo.scale.set(2.35, 2.35, 1);

  group.add(outerHalo, innerHalo, core);
  group.userData = { innerHalo, outerHalo };
  return group;
}

/**
 * Build stylish 3D Polaroid Sunglasses Lens with rotatable transmission axis ticks.
 * Local coordinates:
 *   +Y = e_p (vertical in observer view, φ = 0°)
 *   +X = e_s (horizontal, parallel to water surface, φ = 90°)
 *   +Z = facing incoming glare (-reflDir)
 */
function buildPolaroidSunglasses() {
  const group = new THREE.Group();
  group.name = 'polaroidSunglasses';

  // Stylized aviator-rounded sunglasses rim (single featured lens centered on beam + bridge/temple hints)
  const rimW = 0.56;
  const rimH = 0.44;
  const shape = new THREE.Shape();
  shape.moveTo(-rimW * 0.72, rimH);
  shape.lineTo(rimW * 0.72, rimH);
  shape.quadraticCurveTo(rimW, rimH, rimW, rimH * 0.45);
  shape.quadraticCurveTo(rimW * 0.96, -rimH, rimW * 0.25, -rimH);
  shape.lineTo(-rimW * 0.25, -rimH);
  shape.quadraticCurveTo(-rimW * 0.96, -rimH, -rimW, rimH * 0.45);
  shape.quadraticCurveTo(-rimW, rimH, -rimW * 0.72, rimH);

  // Translucent dark-teal polarised lens glass
  const lensGeom = new THREE.ShapeGeometry(shape, 20);
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f3d4c,
    emissive: 0x0e7490,
    emissiveIntensity: 0.28,
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.54,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const lensMesh = new THREE.Mesh(lensGeom, lensMat);
  lensMesh.renderOrder = 12;
  group.add(lensMesh);

  // Sleek titanium outer frame ring tracing the lens contour
  const contourPts = shape.getPoints(48).map((p) => new THREE.Vector3(p.x, p.y, 0));
  const frameCurve = new THREE.CatmullRomCurve3(contourPts, true);
  const frameTube = new THREE.Mesh(
    new THREE.TubeGeometry(frameCurve, 56, 0.042, 10, true),
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      emissive: 0x0f172a,
      roughness: 0.28,
      metalness: 0.82,
    })
  );
  frameTube.renderOrder = 14;
  group.add(frameTube);

  // Stylish gold top brow-bar + nose-bridge & side temple-hinge accents (reads immediately as sunglasses!)
  const accentMetal = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0x78350f,
    emissiveIntensity: 0.25,
    roughness: 0.25,
    metalness: 0.88,
  });
  const browBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, rimW * 1.48, 10), accentMetal);
  browBar.rotation.z = Math.PI / 2;
  browBar.position.set(0, rimH + 0.035, 0);
  group.add(browBar);

  // Side temple arm hint extending cleanly backward toward eye (-Z)
  const templeArm = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.045, 0.58), accentMetal);
  templeArm.position.set(rimW + 0.03, rimH * 0.58, -0.28);
  group.add(templeArm);

  const bridgeStub = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.035), accentMetal);
  bridgeStub.position.set(-rimW - 0.06, rimH * 0.52, 0);
  group.add(bridgeStub);

  // Subtle dial reference ticks at 0° (vertical, cyan/emerald) and 90° (horizontal, amber)
  const refVMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.65 });
  const refHMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.65 });
  for (const s of [-1, 1]) {
    const tickV = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.09, 0.02), refVMat);
    tickV.position.set(0, s * (rimH + 0.085), 0.01);
    group.add(tickV);

    const tickH = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.02), refHMat);
    tickH.position.set(s * (rimW + 0.085), 0, 0.01);
    group.add(tickH);
  }

  // Rotatable Polaroid transmission axis group (rotated by -filterAngle around +Z)
  const axisRotor = new THREE.Group();
  axisRotor.name = 'polaroidAxisRotor';
  group.add(axisRotor);

  const louverMat = new THREE.LineBasicMaterial({
    color: COLORS.brewsterGood,
    transparent: true,
    opacity: 0.72,
  });

  // Parallel transmission axis ticks inside lens area
  const louverPts = [];
  const offsets = [-0.28, -0.14, 0.0, 0.14, 0.28];
  for (const ox of offsets) {
    const halfLen = Math.sqrt(Math.max(0.04, 0.34 * 0.34 - ox * ox * 0.62));
    louverPts.push(new THREE.Vector3(ox, -halfLen, 0.018), new THREE.Vector3(ox, halfLen, 0.018));
    louverPts.push(new THREE.Vector3(ox, -halfLen, -0.018), new THREE.Vector3(ox, halfLen, -0.018));
  }
  const louvers = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(louverPts), louverMat);
  louvers.renderOrder = 15;
  axisRotor.add(louvers);

  // Prominent double-headed transmission axis arrow along local +Y / -Y of rotor
  const arrowMat = new THREE.MeshBasicMaterial({
    color: COLORS.brewsterGood,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const axisShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.64, 8), arrowMat);
  axisShaft.position.z = 0.025;
  const coneGeom = new THREE.ConeGeometry(0.052, 0.12, 10);
  const topTip = new THREE.Mesh(coneGeom, arrowMat);
  topTip.position.set(0, 0.34, 0.025);
  const botTip = new THREE.Mesh(coneGeom, arrowMat);
  botTip.rotation.z = Math.PI;
  botTip.position.set(0, -0.34, 0.025);
  axisRotor.add(axisShaft, topTip, botTip);

  // Soft emerald "glare blocked" shield pulse ring when glare is eliminated
  const shieldRingMat = new THREE.MeshBasicMaterial({
    color: COLORS.brewsterGood,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shieldRing = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.63, 36), shieldRingMat);
  shieldRing.renderOrder = 13;
  group.add(shieldRing);

  group.userData = {
    axisRotor,
    louverMat,
    arrowMat,
    lensMat,
    shieldRing,
    shieldRingMat,
  };
  return group;
}

/**
 * Build stylized 3D Observer Eye with dynamic glare dazzle flare.
 * Local -Z faces backward along the incoming reflected ray toward the water hit point.
 */
function buildObserverEye(glowTex) {
  const group = new THREE.Group();
  group.name = 'observerEye';

  const sclera = new THREE.Mesh(
    new THREE.SphereGeometry(0.27, 22, 16),
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  group.add(sclera);

  const iris = new THREE.Mesh(
    new THREE.CylinderGeometry(0.135, 0.135, 0.04, 20),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0369a1,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    })
  );
  iris.rotation.x = Math.PI / 2;
  iris.position.z = 0.245;
  group.add(iris);

  const pupil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.045, 16),
    new THREE.MeshBasicMaterial({ color: 0x020617 })
  );
  pupil.rotation.x = Math.PI / 2;
  pupil.position.z = 0.255;
  group.add(pupil);

  // Upper & lower eyelid rim accents
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 });
  const upperLid = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.025, 8, 24, Math.PI), lidMat);
  upperLid.position.z = 0.04;
  group.add(upperLid);

  // Glare dazzle starburst sprite directly in front of pupil (scales with transmitted glare!)
  const dazzleSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xfffbeb,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  dazzleSprite.position.z = 0.34;
  dazzleSprite.scale.set(1.15, 1.15, 1);
  dazzleSprite.renderOrder = 18;
  group.add(dazzleSprite);

  group.userData = { dazzleSprite };
  return group;
}

// ─── Polarisation Field Marker Pools (Zero-Alloc Animation) ──────────

/**
 * Create a pool of dual-component polarisation markers along a ray segment:
 *  - p-pol: cyan double-headed in-plane arrows (along e_p)
 *  - s-pol: amber horizontal double-ended Z-bars + crisp core dot (along e_s = +Z)
 */
function createPolMarkerPool(parent, count, sharedGeoms, options = {}) {
  const { includeP = true, includeS = true } = options;
  const items = [];

  for (let i = 0; i < count; i += 1) {
    const slot = {
      frac: (i + 0.65) / (count + 0.3),
      pGroup: null,
      pShaft: null,
      pTipA: null,
      pTipB: null,
      pMat: null,
      sGroup: null,
      sBar: null,
      sDot: null,
      sCapA: null,
      sCapB: null,
      sMat: null,
    };

    if (includeP) {
      const pMat = new THREE.MeshBasicMaterial({
        color: COLORS.pPol,
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      });
      const pGroup = new THREE.Group();
      const pShaft = new THREE.Mesh(sharedGeoms.pShaft, pMat);
      const pTipA = new THREE.Mesh(sharedGeoms.pTip, pMat);
      const pTipB = new THREE.Mesh(sharedGeoms.pTip, pMat);
      pTipB.rotation.z = Math.PI;
      pGroup.add(pShaft, pTipA, pTipB);
      pGroup.renderOrder = 11;
      parent.add(pGroup);
      slot.pGroup = pGroup;
      slot.pShaft = pShaft;
      slot.pTipA = pTipA;
      slot.pTipB = pTipB;
      slot.pMat = pMat;
    }

    if (includeS) {
      const sMat = new THREE.MeshBasicMaterial({
        color: COLORS.sPol,
        transparent: true,
        opacity: 0.95,
        toneMapped: false,
      });
      const sGroup = new THREE.Group();
      // Bar aligned along Z (horizontal, parallel to water surface)
      const sBar = new THREE.Mesh(sharedGeoms.sBar, sMat);
      sBar.rotation.x = Math.PI / 2;
      // Core dot stays unmistakably readable in 2D Side View looking down the Z axis!
      const sDot = new THREE.Mesh(sharedGeoms.sDot, sMat);
      const sCapA = new THREE.Mesh(sharedGeoms.sCap, sMat);
      const sCapB = new THREE.Mesh(sharedGeoms.sCap, sMat);
      sGroup.add(sBar, sDot, sCapA, sCapB);
      sGroup.renderOrder = 11;
      parent.add(sGroup);
      slot.sGroup = sGroup;
      slot.sBar = sBar;
      slot.sDot = sDot;
      slot.sCapA = sCapA;
      slot.sCapB = sCapB;
      slot.sMat = sMat;
    }

    items.push(slot);
  }

  return items;
}

/**
 * Update a pool of dual s/p markers along ray [pStart -> pEnd] with unit axes eP (in-plane) and eS (+Z).
 */
function updateDualPolPool(pool, pStart, pEnd, eP, ampP, ampS, elapsed, phaseSign = 1) {
  const segLen = pStart.distanceTo(pEnd);
  if (segLen < 0.12) {
    for (const slot of pool) {
      if (slot.pGroup) slot.pGroup.visible = false;
      if (slot.sGroup) slot.sGroup.visible = false;
    }
    return;
  }

  for (let i = 0; i < pool.length; i += 1) {
    const slot = pool[i];
    const dist = slot.frac * segLen;
    _vPos.lerpVectors(pStart, pEnd, slot.frac);
    const waveP = Math.sin(WAVE_K * dist * phaseSign - WAVE_OMEGA * elapsed);
    const waveS = Math.sin(WAVE_K * dist * phaseSign - WAVE_OMEGA * elapsed + 1.15);

    // p-polarised in-plane arrow (along eP in XY plane)
    if (slot.pGroup) {
      const magP = ampP * MAX_POL_AMP * (0.34 + 0.66 * Math.abs(waveP));
      if (ampP < 0.015 || magP < 0.03) {
        slot.pGroup.visible = false;
      } else {
        slot.pGroup.visible = true;
        slot.pGroup.position.copy(_vPos);
        slot.pGroup.quaternion.setFromUnitVectors(_vUp, eP);
        const tipH = Math.min(0.11, magP * 0.42);
        const shaftHalf = Math.max(0.01, magP - tipH);
        slot.pShaft.scale.set(1, shaftHalf * 2, 1);
        slot.pTipA.position.y = shaftHalf + tipH * 0.5;
        slot.pTipA.scale.set(1, tipH / 0.1, 1);
        slot.pTipB.position.y = -(shaftHalf + tipH * 0.5);
        slot.pTipB.scale.set(1, tipH / 0.1, 1);
        slot.pMat.opacity = clamp(0.42 + ampP * 0.58, 0.35, 0.96);
      }
    }

    // s-polarised horizontal bar along Z + textbook core dot
    if (slot.sGroup) {
      const magS = ampS * MAX_POL_AMP * (0.38 + 0.62 * Math.abs(waveS));
      if (ampS < 0.015 || magS < 0.028) {
        slot.sGroup.visible = false;
      } else {
        slot.sGroup.visible = true;
        slot.sGroup.position.copy(_vPos);
        slot.sGroup.quaternion.identity();
        slot.sBar.scale.set(1, magS * 2, 1);
        slot.sCapA.position.z = magS;
        slot.sCapB.position.z = -magS;
        const dotScale = clamp(0.55 + ampS * 0.85, 0.5, 1.3);
        slot.sDot.scale.setScalar(dotScale);
        slot.sMat.opacity = clamp(0.45 + ampS * 0.55, 0.4, 0.98);
      }
    }
  }
}

/**
 * Update post-Polaroid linearly polarised arrows oscillating along unit transmission axis uPhi.
 */
function updateLinearPolPool(pool, pStart, pEnd, uAxis, amp, colorHex, elapsed) {
  const segLen = pStart.distanceTo(pEnd);
  if (segLen < 0.12 || amp < 0.015) {
    for (const slot of pool) {
      if (slot.pGroup) slot.pGroup.visible = false;
      if (slot.sGroup) slot.sGroup.visible = false;
    }
    return;
  }

  for (let i = 0; i < pool.length; i += 1) {
    const slot = pool[i];
    const dist = slot.frac * segLen;
    _vPos.lerpVectors(pStart, pEnd, slot.frac);
    const wave = Math.sin(WAVE_K * dist - WAVE_OMEGA * elapsed);
    const mag = amp * MAX_POL_AMP * (0.36 + 0.64 * Math.abs(wave));

    if (slot.sGroup) slot.sGroup.visible = false;
    if (slot.pGroup) {
      if (mag < 0.025) {
        slot.pGroup.visible = false;
      } else {
        slot.pGroup.visible = true;
        slot.pGroup.position.copy(_vPos);
        slot.pGroup.quaternion.setFromUnitVectors(_vUp, uAxis);
        const tipH = Math.min(0.11, mag * 0.42);
        const shaftHalf = Math.max(0.01, mag - tipH);
        slot.pShaft.scale.set(1, shaftHalf * 2, 1);
        slot.pTipA.position.y = shaftHalf + tipH * 0.5;
        slot.pTipA.scale.set(1, tipH / 0.1, 1);
        slot.pTipB.position.y = -(shaftHalf + tipH * 0.5);
        slot.pTipB.scale.set(1, tipH / 0.1, 1);
        slot.pMat.color.setHex(colorHex);
        slot.pMat.opacity = clamp(0.45 + amp * 0.55, 0.4, 0.98);
      }
    }
  }
}

/**
 * Create a reusable animated sinusoidal wave polyline along a ray segment.
 */
function createWaveRibbon(colorHex, opacity = 0.52) {
  const positions = new Float32Array(CURVE_SAMPLES * 3);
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
  line.renderOrder = 10;
  return line;
}

function updateWaveRibbon(line, pStart, pEnd, polAxis, amp, elapsed, phaseOffset = 0, colorHex = null) {
  const segLen = pStart.distanceTo(pEnd);
  if (segLen < 0.1 || amp < 0.015) {
    line.visible = false;
    return;
  }
  line.visible = true;
  if (colorHex !== null) line.material.color.setHex(colorHex);
  const posAttr = line.geometry.attributes.position;
  const maxA = amp * MAX_POL_AMP * 0.88;

  for (let i = 0; i < CURVE_SAMPLES; i += 1) {
    const t = i / (CURVE_SAMPLES - 1);
    const d = t * segLen;
    // Smooth taper at endpoints so wave meets hit point & lens cleanly
    const env = Math.sin(Math.PI * clamp(t * 7.5, 0, 0.5)) * Math.sin(Math.PI * clamp((1 - t) * 7.5, 0, 0.5));
    const w = maxA * env * Math.sin(WAVE_K * d - WAVE_OMEGA * elapsed + phaseOffset);
    posAttr.setXYZ(
      i,
      THREE.MathUtils.lerp(pStart.x, pEnd.x, t) + polAxis.x * w,
      THREE.MathUtils.lerp(pStart.y, pEnd.y, t) + polAxis.y * w,
      THREE.MathUtils.lerp(pStart.z, pEnd.z, t) + polAxis.z * w
    );
  }
  posAttr.needsUpdate = true;
}

// ─── Angle Arcs & Right-Angle Square Marker ──────────────────────────
function createAngleArc(colorHex, opacity = 0.85) {
  const positions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.renderOrder = 12;
  return line;
}

function updateAngleArcXY(line, cx, cy, z, radius, startAng, endAng, colorHex = null) {
  const pos = line.geometry.attributes.position;
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const a = startAng + (i / ARC_SEGMENTS) * (endAng - startAng);
    pos.setXYZ(i, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z);
  }
  pos.needsUpdate = true;
  if (colorHex !== null) line.material.color.setHex(colorHex);
  line.visible = Math.abs(endAng - startAng) > 0.03;
}

/**
 * Create an exact 90-degree square corner marker between reflected and refracted rays.
 * Lights up bright emerald when within 1.5° of Brewster's angle θ_B!
 */
function createRightAngleMarker(parent) {
  const group = new THREE.Group();
  group.name = 'rightAngleMarker';

  // Outline of the two inner square legs
  const lineGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  const lineMat = new THREE.LineBasicMaterial({
    color: COLORS.brewsterGood,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
  });
  const borderLine = new THREE.Line(lineGeom, lineMat);
  borderLine.renderOrder = 14;

  // Translucent emerald square fill between HIT, cornerA, cornerAB, cornerB
  const quadGeom = new THREE.BufferGeometry();
  quadGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
  const quadMat = new THREE.MeshBasicMaterial({
    color: COLORS.brewsterGood,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillMesh = new THREE.Mesh(quadGeom, quadMat);
  fillMesh.renderOrder = 13;

  group.add(fillMesh, borderLine);
  parent.add(group);
  return { group, borderLine, fillMesh, lineMat, quadMat };
}

function updateRightAngleMarker(marker, origin, reflDir, refrDir, size = 0.56) {
  const z = 0.07;
  _vA.copy(origin).addScaledVector(reflDir, size);
  _vB.copy(origin).addScaledVector(refrDir, size);
  _vC.copy(origin).addScaledVector(reflDir, size).addScaledVector(refrDir, size);

  const lPos = marker.borderLine.geometry.attributes.position;
  lPos.setXYZ(0, _vA.x, _vA.y, z);
  lPos.setXYZ(1, _vC.x, _vC.y, z);
  lPos.setXYZ(2, _vB.x, _vB.y, z);
  lPos.needsUpdate = true;

  const qPos = marker.fillMesh.geometry.attributes.position;
  // Triangle 1: origin, A, C
  qPos.setXYZ(0, origin.x, origin.y, z - 0.005);
  qPos.setXYZ(1, _vA.x, _vA.y, z - 0.005);
  qPos.setXYZ(2, _vC.x, _vC.y, z - 0.005);
  // Triangle 2: origin, C, B
  qPos.setXYZ(3, origin.x, origin.y, z - 0.005);
  qPos.setXYZ(4, _vC.x, _vC.y, z - 0.005);
  qPos.setXYZ(5, _vB.x, _vB.y, z - 0.005);
  qPos.needsUpdate = true;
}

// ─── Live Sunglasses Glare Preview Canvas Renderer ───────────────────
function drawGlarePreview(ctx, w, h, info) {
  const {
    n2,
    Rs,
    Rp,
    sunglassesOn,
    filterAngle,
    iGlare,
    glareFraction,
    isNearBrewster,
  } = info;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Perceptual glare mapping: bare water glare at θ_B (R_s ≈ 7.8%) is already dazzlingly bright
  const bareRaw = Rs + Rp;
  const bareGlare = clamp(1.0 - Math.exp(-bareRaw * 19.5), 0.14, 0.98);
  const filteredGlare = sunglassesOn
    ? clamp(1.0 - Math.exp(-iGlare * 19.5), 0, 0.98)
    : bareGlare;

  // Helper to paint the rich underwater scene (fish, caustics, seabed, ripples)
  const paintUnderwaterWorld = (tintDarken = 0) => {
    // Deep sunlit aquatic gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (n2 > 1.48) {
      bgGrad.addColorStop(0, '#0f3047');
      bgGrad.addColorStop(0.55, '#0b2538');
      bgGrad.addColorStop(1, '#122938');
    } else {
      bgGrad.addColorStop(0, '#0c4a6e');
      bgGrad.addColorStop(0.55, '#073552');
      bgGrad.addColorStop(1, '#183f54');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle sunlit seabed floor strip
    const sandGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
    sandGrad.addColorStop(0, 'rgba(194, 154, 96, 0.28)');
    sandGrad.addColorStop(1, 'rgba(154, 114, 62, 0.58)');
    ctx.fillStyle = sandGrad;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);

    // Shimmering underwater caustic ribbons
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath();
      const y0 = 26 + i * 32;
      for (let x = 0; x <= w; x += 12) {
        const y = y0 + Math.sin(x * 0.065 + i * 1.6) * 6;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Swaying green seagrass silhouettes along bottom
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.78)';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    const reeds = [
      [20, 26], [28, 20], [56, 18], [176, 28], [186, 22], [198, 25],
    ];
    for (const [rx, rh] of reeds) {
      ctx.beginPath();
      ctx.moveTo(rx, h - 8);
      ctx.quadraticCurveTo(rx + 6, h - 8 - rh * 0.55, rx - 3, h - 8 - rh);
      ctx.stroke();
    }

    // Smooth underwater pebbles
    const pebbles = [
      [34, h - 14, 9, 4.5, '#64748b'],
      [88, h - 12, 11, 5, '#78716c'],
      [148, h - 13, 10, 4.5, '#64748b'],
      [190, h - 11, 8, 4, '#94a3b8'],
    ];
    for (const [px, py, rx, ry, col] of pebbles) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Helper to draw a cute colourful clownfish at (fx, fy)
    const drawClownfish = (fx, fy, sc = 1.0, flip = 1) => {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(sc * flip, sc);

      // Soft warm glow under fish
      const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
      aura.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
      aura.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();

      // Tail fin
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.moveTo(-16, 0);
      ctx.lineTo(-29, -11);
      ctx.quadraticCurveTo(-24, 0, -29, 11);
      ctx.closePath();
      ctx.fill();

      // Dorsal fin
      ctx.beginPath();
      ctx.moveTo(-8, -11);
      ctx.quadraticCurveTo(2, -22, 11, -9);
      ctx.closePath();
      ctx.fill();

      // Plump tangerine body
      ctx.fillStyle = '#ff6b1a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 20, 12.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cream stripes clipped to body
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 20, 12.5, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#fff7ed';
      ctx.fillRect(-10, -14, 5.2, 28);
      ctx.fillRect(4, -14, 5.5, 28);
      ctx.restore();

      // Pectoral fin
      ctx.fillStyle = '#fdba74';
      ctx.beginPath();
      ctx.ellipse(-2, 4, 6.5, 3.6, 0.35, 0, Math.PI * 2);
      ctx.fill();

      // Eye
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(12, -2.5, 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(13, -2.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(13.6, -3.2, 0.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    // Hero clownfish right inside the main Polaroid view + smaller companion on the left
    drawClownfish(w * 0.64, h * 0.54, 1.12, 1);
    drawClownfish(w * 0.21, h * 0.64, 0.68, -1);

    // Subtle bubbles rising from hero fish
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
    ctx.lineWidth = 1;
    for (const [bx, by, br] of [[w * 0.75, h * 0.36, 2.8], [w * 0.78, h * 0.25, 2.0], [w * 0.73, h * 0.19, 1.5]]) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle tinted Polaroid glass absorption (natural dark sunglass contrast boost)
    if (tintDarken > 0) {
      ctx.fillStyle = `rgba(3, 18, 28, ${tintDarken})`;
      ctx.fillRect(0, 0, w, h);
    }
  };

  // Helper to overlay blinding white-amber sunlit glare sheet + specular shimmer streaks
  const paintGlareSheet = (strength, x0, x1) => {
    if (strength <= 0.008) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, x1 - x0, h);
    ctx.clip();

    // Broad washing glare veil
    const veil = ctx.createLinearGradient(0, 0, 0, h);
    veil.addColorStop(0.0, `rgba(255, 251, 235, ${clamp(strength * 0.95, 0, 0.95)})`);
    veil.addColorStop(0.48, `rgba(254, 240, 178, ${clamp(strength * 0.88, 0, 0.90)})`);
    veil.addColorStop(1.0, `rgba(251, 191, 36, ${clamp(strength * 0.66, 0, 0.72)})`);
    ctx.fillStyle = veil;
    ctx.fillRect(x0, 0, x1 - x0, h);

    // Blinding solar hotspot center
    const hotspot = ctx.createRadialGradient(w * 0.56, h * 0.44, 4, w * 0.56, h * 0.44, w * 0.55);
    hotspot.addColorStop(0.0, `rgba(255, 255, 255, ${clamp(strength * 0.96, 0, 0.96)})`);
    hotspot.addColorStop(0.45, `rgba(254, 243, 199, ${clamp(strength * 0.62, 0, 0.7)})`);
    hotspot.addColorStop(1.0, 'rgba(254, 243, 199, 0)');
    ctx.fillStyle = hotspot;
    ctx.fillRect(x0, 0, x1 - x0, h);

    // Crisp horizontal water-glint sparkle streaks (horizontally s-polarised!)
    const streaks = [
      [0.14, 0.24, 38], [0.46, 0.28, 56], [0.24, 0.42, 48],
      [0.62, 0.46, 66], [0.16, 0.58, 44], [0.54, 0.62, 58],
      [0.36, 0.74, 40], [0.74, 0.34, 42],
    ];
    for (const [sxFrac, syFrac, len] of streaks) {
      const sx = sxFrac * w;
      const sy = syFrac * h;
      const sg = ctx.createLinearGradient(sx - len * 0.5, sy, sx + len * 0.5, sy);
      sg.addColorStop(0, 'rgba(255,255,255,0)');
      sg.addColorStop(0.5, `rgba(255, 255, 255, ${clamp(strength * 0.92, 0, 0.95)})`);
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx - len * 0.5, sy - 1.5, len, 3.0);
    }

    ctx.restore();
  };

  if (!sunglassesOn) {
    // Full Bare-Eye View with blinding glare
    paintUnderwaterWorld(0);
    paintGlareSheet(bareGlare, 0, w);

    // Bottom pill tag
    ctx.fillStyle = 'rgba(8, 13, 24, 0.78)';
    ctx.beginPath();
    ctx.roundRect(8, h - 24, 126, 17, 5);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.font = "600 9.5px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('BARE EYE (NO FILTER)', 14, h - 15.5);
  } else {
    // Split Comparison View: Left 32% = Bare Eye Glare | Right 68% = Through Polaroid Sunglasses
    const splitX = Math.round(w * 0.32);

    // Left: Bare Eye
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, h);
    ctx.clip();
    paintUnderwaterWorld(0);
    paintGlareSheet(bareGlare, 0, splitX);
    ctx.restore();

    // Right: Polaroid Sunglasses Lens
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, w - splitX, h);
    ctx.clip();
    paintUnderwaterWorld(0.14);
    paintGlareSheet(filteredGlare, splitX, w);

    // Subtle sunglasses frame bezel around the Polaroid side
    ctx.strokeStyle = isNearBrewster && filterAngle <= 8 ? 'rgba(52, 211, 153, 0.72)' : 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(splitX + 1.5, 1.5, w - splitX - 3, h - 3);
    ctx.restore();

    // Crisp divider line
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, h);
    ctx.stroke();

    // Mini Polaroid axis dial badge in top-right corner
    const dialX = w - 22;
    const dialY = 22;
    const dialR = 13;
    ctx.fillStyle = 'rgba(7, 18, 34, 0.82)';
    ctx.beginPath();
    ctx.arc(dialX, dialY, dialR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = glareFraction < 0.12 ? '#34d399' : glareFraction < 0.55 ? '#fbbf24' : '#fb7185';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const phiRad = degToRad(filterAngle);
    const dx = Math.sin(phiRad) * (dialR - 3.5);
    const dy = -Math.cos(phiRad) * (dialR - 3.5);
    ctx.strokeStyle = glareFraction < 0.12 ? '#6ee7b7' : glareFraction < 0.55 ? '#fde047' : '#fda4af';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(dialX - dx, dialY - dy);
    ctx.lineTo(dialX + dx, dialY + dy);
    ctx.stroke();

    // Bottom split labels
    ctx.font = "600 9px 'JetBrains Mono', monospace";
    ctx.textBaseline = 'middle';

    ctx.fillStyle = 'rgba(8, 13, 24, 0.78)';
    ctx.beginPath();
    ctx.roundRect(5, h - 22, splitX - 10, 16, 4);
    ctx.fill();
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.fillText('BARE EYE', splitX / 2, h - 14);

    const rightTag = `POLAROID φ=${filterAngle.toFixed(0)}°`;
    ctx.fillStyle = 'rgba(8, 13, 24, 0.82)';
    ctx.beginPath();
    ctx.roundRect(splitX + 6, h - 22, w - splitX - 12, 16, 4);
    ctx.fill();
    ctx.fillStyle = glareFraction < 0.12 ? '#6ee7b7' : glareFraction < 0.55 ? '#fcd34d' : '#fda4af';
    ctx.textAlign = 'center';
    ctx.fillText(rightTag, splitX + (w - splitX) / 2, h - 14);
  }

  ctx.restore();
}

// ─── Experiment Module Export ────────────────────────────────────────
export default {
  id: 'brewsterGlare',
  hideOpticalBench: true,
  sceneBackground: 0x071222,
  title: "Brewster's Angle & Polaroid Glare",
  shortTitle: "Brewster's Angle",
  formulaPreview: 'tan θ_B = n₂ / n₁',
  description:
    'Discover how sunlight reflecting off water or glass becomes 100% horizontally polarised at Brewster’s angle (θ_B + θ₂ = 90°), allowing vertical Polaroid sunglasses to eliminate blinding glare completely.',
  iconSvg: ICON_SVG,

  cameraPreset: {
    pos3D: [2.2, 5.1, 14.4],
    target3D: [0.1, 2.05, 0],
    view2D: 'side',
    orthoHeight: 9.8,
    target2D: [0.1, 2.15, 0],
  },

  defaultParams: {
    theta1: 53,
    n2: 1.33,
    sunglassesOn: true,
    filterAngle: 0,
  },

  controls: [
    {
      key: 'theta1',
      type: 'range',
      label: 'Incident Sunlight Angle θ₁',
      min: 5,
      max: 85,
      step: 1,
      unit: '°',
      decimals: 0,
    },
    {
      key: 'n2',
      type: 'range',
      label: 'Surface Index n₂',
      min: 1.20,
      max: 2.42,
      step: 0.01,
      decimals: 2,
      hint: 'Water = 1.33 (θ_B = 53.1°) · Glass = 1.52 (56.7°) · Road ≈ 1.55',
    },
    {
      key: 'sunglassesOn',
      type: 'toggle',
      label: 'Wear Polaroid Sunglasses',
    },
    {
      key: 'filterAngle',
      type: 'range',
      label: 'Polaroid Transmission Axis φ',
      min: 0,
      max: 90,
      step: 1,
      unit: '°',
      decimals: 0,
      hint: '0° = Vertical (blocks horizontal glare!) · 90° = Horizontal (passes glare!)',
      enabledWhen: (p) => p.sunglassesOn,
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'brewsterGlareRoot';
    scene.add(root);

    const glowTex = createGlowTexture('#ffffff', '#fde047', 'rgba(251, 191, 36, 0)');
    const seabedTex = createSeabedTexture();

    // 1. Shimmering Water / Glass Slab + Cute Underwater Fish & Seabed
    const env = buildWaterSlabEnvironment(root, glowTex, seabedTex);

    // 2. Vertical Dashed Surface Normal at x = 0
    const normalLine = createDashedLine(
      new THREE.Vector3(0, Y_BED + 0.25, 0.04),
      new THREE.Vector3(0, Y_SURF + 3.4, 0.04),
      COLORS.normal,
      0.18,
      0.12,
      0.72
    );
    normalLine.renderOrder = 7;
    root.add(normalLine);

    // 3. Laser Rays (Incident, Reflected Pre-Lens, Transmitted Post-Lens, Refracted Underwater)
    const incRay = createLaserRay(COLORS.incBeam, 0.04, 0.11);
    const reflPreRay = createLaserRay(COLORS.sPol, 0.036, 0.095);
    const reflPostRay = createLaserRay(COLORS.sPol, 0.034, 0.09);
    const refrRay = createLaserRay(COLORS.refrBeam, 0.036, 0.095);
    root.add(incRay, reflPreRay, reflPostRay, refrRay);

    // Glowing surface hit dot
    const hitDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, toneMapped: false })
    );
    hitDot.position.set(0, Y_SURF, 0.02);
    hitDot.renderOrder = 15;
    root.add(hitDot);

    // 4. Shared Polarisation Marker Geometries & Pools
    const sharedGeoms = {
      pShaft: new THREE.CylinderGeometry(0.017, 0.017, 1, 8),
      pTip: new THREE.ConeGeometry(0.048, 0.1, 8),
      sBar: new THREE.CylinderGeometry(0.018, 0.018, 1, 8),
      sDot: new THREE.SphereGeometry(0.062, 12, 10),
      sCap: new THREE.SphereGeometry(0.034, 8, 8),
    };

    const incPolPool = createPolMarkerPool(root, 7, sharedGeoms);
    const reflPrePool = createPolMarkerPool(root, 5, sharedGeoms);
    const reflPostPool = createPolMarkerPool(root, 4, sharedGeoms);
    const refrPolPool = createPolMarkerPool(root, 5, sharedGeoms);

    // Continuous subtle wave envelope curves for s-pol (amber) & p-pol (cyan)
    const incWaveP = createWaveRibbon(COLORS.pPol, 0.42);
    const incWaveS = createWaveRibbon(COLORS.sPol, 0.42);
    const reflPreWaveP = createWaveRibbon(COLORS.pPol, 0.48);
    const reflPreWaveS = createWaveRibbon(COLORS.sPol, 0.54);
    const reflPostWave = createWaveRibbon(COLORS.sPol, 0.56);
    const refrWaveP = createWaveRibbon(COLORS.pPol, 0.42);
    const refrWaveS = createWaveRibbon(COLORS.sPol, 0.38);
    root.add(incWaveP, incWaveS, reflPreWaveP, reflPreWaveS, reflPostWave, refrWaveP, refrWaveS);

    // 5. Sun Emitter, Stylish Polaroid Sunglasses Lens, Observer Eye
    const sunEmitter = buildSunEmitter(glowTex);
    const sunglasses = buildPolaroidSunglasses();
    const eye = buildObserverEye(glowTex);
    root.add(sunEmitter, sunglasses, eye);

    // 6. Angle Arcs & Right-Angle Marker
    const arcTheta1 = createAngleArc(COLORS.sunGold, 0.85);
    const arcTheta1Refl = createAngleArc(COLORS.sPol, 0.78);
    const arcTheta2 = createAngleArc(COLORS.pPol, 0.85);
    const arcBetween = createAngleArc(0x94a3b8, 0.65);
    root.add(arcTheta1, arcTheta1Refl, arcTheta2, arcBetween);

    const rightAngleMarker = createRightAngleMarker(root);

    // 7. Dynamic Label Sprite Container (disposed & rebuilt cleanly on update)
    const labelGroup = new THREE.Group();
    labelGroup.name = 'brewsterLabels';
    root.add(labelGroup);

    state = {
      root,
      ui,
      manualTextures: [glowTex, seabedTex],
      env,
      normalLine,
      incRay,
      reflPreRay,
      reflPostRay,
      refrRay,
      hitDot,
      incPolPool,
      reflPrePool,
      reflPostPool,
      refrPolPool,
      incWaveP,
      incWaveS,
      reflPreWaveP,
      reflPreWaveS,
      reflPostWave,
      refrWaveP,
      refrWaveS,
      sunEmitter,
      sunglasses,
      eye,
      arcTheta1,
      arcTheta1Refl,
      arcTheta2,
      arcBetween,
      rightAngleMarker,
      labelGroup,
      lastElapsed: 0,
      sim: {
        hit: new THREE.Vector3(0, Y_SURF, 0),
        pSun: new THREE.Vector3(),
        pLens: new THREE.Vector3(),
        pEye: new THREE.Vector3(),
        pRefrEnd: new THREE.Vector3(),
        incEP: new THREE.Vector3(),
        reflEP: new THREE.Vector3(),
        refrEP: new THREE.Vector3(),
        transAxis: new THREE.Vector3(),
        sunglassesOn: true,
        ampReflP: 0,
        ampReflS: 0.5,
        ampRefrP: 1.0,
        ampRefrS: 0.9,
        ampPost: 0,
        postColor: COLORS.sPol,
        rippleCalm: 1.0,
        isNearBrewster: true,
        glareFraction: 0,
      },
    };
  },

  update(params) {
    if (!state) return;

    const theta1 = clamp(Number.isFinite(Number(params.theta1)) ? Number(params.theta1) : 53, 5, 85);
    const n2 = clamp(Number.isFinite(Number(params.n2)) ? Number(params.n2) : 1.33, 1.20, 2.42);
    const sunglassesOn = Boolean(params.sunglassesOn);
    const filterAngle = clamp(Number.isFinite(Number(params.filterAngle)) ? Number(params.filterAngle) : 0, 0, 90);

    const theta1Rad = degToRad(theta1);
    const phiRad = degToRad(filterAngle);
    const hit = state.sim.hit;

    // ── Exact Vector Snell's Law & Fresnel Polarisation ──────────────
    const incDir = new THREE.Vector3(Math.sin(theta1Rad), -Math.cos(theta1Rad), 0).normalize();
    const surfaceNormal = new THREE.Vector3(0, 1, 0);
    const snell = snellRefract(incDir, surfaceNormal, N_AIR, n2);

    const reflDir = snell.reflected.clone().normalize();
    const refrDir = snell.refracted
      ? snell.refracted.clone().normalize()
      : new THREE.Vector3(0, -1, 0);

    const fres = computeFresnelPol(theta1Rad, N_AIR, n2);
    const theta2Deg = radToDeg(fres.theta2Rad);
    const thetaBDeg = radToDeg(fres.thetaBRad);
    const sumAnglesDeg = theta1 + theta2Deg;
    const interRayDeg = 180 - sumAnglesDeg;
    const isNearBrewster = Math.abs(theta1 - thetaBDeg) <= BREWSTER_SNAP_DEG;

    // Polaroid filter: φ = 0° aligns with vertical (in-plane p-pol) -> blocks horizontal s-pol!
    const sinPhi = Math.sin(phiRad);
    const cosPhi = Math.cos(phiRad);
    const iGlareFiltered = fres.Rs * sinPhi * sinPhi + fres.Rp * cosPhi * cosPhi;
    const bareGlareSum = fres.Rs + fres.Rp;
    const iGlareActive = sunglassesOn ? iGlareFiltered : bareGlareSum;
    const glareFraction = bareGlareSum > 1e-12 ? iGlareActive / bareGlareSum : 0;

    // ── Key 3D Ray Endpoints ─────────────────────────────────────────
    const pSun = state.sim.pSun.copy(hit).addScaledVector(incDir, -INC_LEN);
    const pLens = state.sim.pLens.copy(hit).addScaledVector(reflDir, LENS_DIST);
    const pEye = state.sim.pEye.copy(hit).addScaledVector(reflDir, REFL_LEN);

    // Clip refracted ray cleanly inside slab (above seabed & within right boundary)
    const tBed = refrDir.y < -1e-5 ? (Y_BED + 0.14 - Y_SURF) / refrDir.y : REFR_MAX_LEN;
    const tRight = refrDir.x > 1e-5 ? (SLAB_HALF_W - 0.25) / refrDir.x : REFR_MAX_LEN;
    const refrLen = Math.min(REFR_MAX_LEN, tBed, tRight);
    const pRefrEnd = state.sim.pRefrEnd.copy(hit).addScaledVector(refrDir, refrLen);

    // In-plane p-polarisation unit vectors perpendicular to each ray (all lie in XY plane)
    state.sim.incEP.set(Math.cos(theta1Rad), Math.sin(theta1Rad), 0).normalize();
    state.sim.reflEP.set(-Math.cos(theta1Rad), Math.sin(theta1Rad), 0).normalize();
    state.sim.refrEP.set(Math.cos(fres.theta2Rad), Math.sin(fres.theta2Rad), 0).normalize();

    // Polaroid transmission axis unit vector u_φ = cos(φ) e_p + sin(φ) e_s
    state.sim.transAxis
      .copy(state.sim.reflEP)
      .multiplyScalar(cosPhi)
      .addScaledVector(_vZ, sinPhi)
      .normalize();

    // ── Update Water / Glass Surface Appearance with n2 ──────────────
    const tGlass = clamp((n2 - 1.33) / (1.85 - 1.33), 0, 1);
    const rippleCalm = 1.0 - tGlass * 0.65;
    state.sim.rippleCalm = rippleCalm;

    state.env.surfMat.uniforms.uRippleAmp.value = rippleCalm;
    state.env.surfMat.uniforms.uGlareStrength.value = clamp(Math.pow(bareGlareSum, 0.35), 0.18, 1.0);
    state.env.surfMat.uniforms.uDeepColor.value
      .setHex(0x0c4a6e)
      .lerp(new THREE.Color(0x1e293b), tGlass * 0.65);
    state.env.surfMat.uniforms.uBrightColor.value
      .setHex(0x38bdf8)
      .lerp(new THREE.Color(0x93c5fd), tGlass * 0.55);

    state.env.bodyMat.color.setHex(0x0c4a6e).lerp(new THREE.Color(0x334155), tGlass * 0.68);
    state.env.bodyMat.opacity = 0.22 + tGlass * 0.14;
    state.env.edgeMat.color.setHex(0x38bdf8).lerp(new THREE.Color(0x94a3b8), tGlass * 0.5);

    // ── Position Sun, Sunglasses Lens, and Observer Eye ──────────────
    state.sunEmitter.position.copy(pSun);

    // Build orthonormal basis for Sunglasses & Eye:
    // Local +X = e_s (+Z), Local +Y = e_p, Local +Z = -reflDir (facing incoming glare!)
    const negRefl = _vD.copy(reflDir).negate();
    _matBasis.makeBasis(_vZ, state.sim.reflEP, negRefl);

    state.sunglasses.visible = sunglassesOn;
    state.sunglasses.position.copy(pLens);
    state.sunglasses.quaternion.setFromRotationMatrix(_matBasis);

    // Rotate transmission axis louvers by -φ around local +Z so local +Y aligns with u_φ
    const sgData = state.sunglasses.userData;
    sgData.axisRotor.rotation.z = -phiRad;

    const lensAxisHex =
      glareFraction < 0.12
        ? COLORS.brewsterGood
        : glareFraction < 0.55
          ? COLORS.sPol
          : COLORS.glareAlert;
    sgData.louverMat.color.setHex(lensAxisHex);
    sgData.arrowMat.color.setHex(lensAxisHex);
    sgData.lensMat.emissive.setHex(glareFraction < 0.15 ? 0x065f46 : 0x0e7490);
    sgData.shieldRingMat.opacity = sunglassesOn && isNearBrewster && glareFraction < 0.08 ? 0.58 : 0.0;

    state.eye.position.copy(pEye);
    state.eye.quaternion.setFromRotationMatrix(_matBasis);

    // Eye dazzle flare scales with transmitted glare intensity
    const eyeGlareVis = clamp(1.0 - Math.exp(-iGlareActive * 16.0), 0, 1);
    const dazzle = state.eye.userData.dazzleSprite;
    dazzle.material.opacity = eyeGlareVis * 0.92;
    const dazzleScale = 0.45 + eyeGlareVis * 1.15;
    dazzle.scale.set(dazzleScale, dazzleScale, 1);

    // ── Update Core Beams ────────────────────────────────────────────
    state.incRay.setEndpoints(pSun, hit, 0.96, COLORS.incBeam);

    const reflBeamOp = clamp(0.38 + Math.pow(bareGlareSum, 0.35) * 0.62, 0.38, 1.0);
    const reflPreHex = fres.Rp < 1.2e-4 ? COLORS.sPol : 0xfde68a;
    state.reflPreRay.setEndpoints(hit, sunglassesOn ? pLens : pEye, reflBeamOp, reflPreHex);

    if (sunglassesOn) {
      const postOp = iGlareFiltered < 2.5e-4 ? 0.0 : clamp(0.24 + Math.pow(iGlareFiltered, 0.35) * 0.76, 0.24, 1.0);
      const postColor = filterAngle < 30 ? COLORS.pPol : filterAngle < 60 ? 0xfde68a : COLORS.sPol;
      state.reflPostRay.setEndpoints(pLens, pEye, postOp, postColor);
      state.sim.postColor = postColor;
    } else {
      state.reflPostRay.visible = false;
    }

    const refrOp = clamp(0.45 + 0.5 * (1 - fres.Ravg), 0.4, 0.96);
    state.refrRay.setEndpoints(hit, pRefrEnd, refrOp, COLORS.refrBeam);

    // Store visual polarisation amplitudes for smooth tick() wave animation
    state.sim.sunglassesOn = sunglassesOn;
    state.sim.ampReflP = visualPolAmp(fres.Rp);
    state.sim.ampReflS = visualPolAmp(fres.Rs);
    state.sim.ampRefrP = clamp(Math.sqrt(fres.Tp) * 0.85, 0.2, 0.92);
    state.sim.ampRefrS = clamp(Math.sqrt(fres.Ts) * 0.82, 0.2, 0.9);
    state.sim.ampPost = sunglassesOn ? visualPolAmp(iGlareFiltered) : 0;
    state.sim.isNearBrewster = isNearBrewster;
    state.sim.glareFraction = glareFraction;

    // ── Angle Arcs & Right-Angle Square Marker ───────────────────────
    updateAngleArcXY(state.arcTheta1, 0, Y_SURF, 0.06, 0.92, Math.PI / 2, Math.PI / 2 + theta1Rad);
    updateAngleArcXY(state.arcTheta1Refl, 0, Y_SURF, 0.06, 0.92, Math.PI / 2 - theta1Rad, Math.PI / 2);
    updateAngleArcXY(state.arcTheta2, 0, Y_SURF, 0.06, 0.95, -Math.PI / 2, -Math.PI / 2 + fres.theta2Rad);

    if (isNearBrewster) {
      state.rightAngleMarker.group.visible = true;
      state.arcBetween.visible = false;
      updateRightAngleMarker(state.rightAngleMarker, hit, reflDir, refrDir, 0.58);
    } else {
      state.rightAngleMarker.group.visible = false;
      updateAngleArcXY(
        state.arcBetween,
        0,
        Y_SURF,
        0.06,
        0.68,
        -Math.PI / 2 + fres.theta2Rad,
        Math.PI / 2 - theta1Rad,
        0x94a3b8
      );
    }

    // ── Dynamic Scene Text Labels (disposed cleanly before rebuild) ──
    while (state.labelGroup.children.length > 0) {
      const ch = state.labelGroup.children[0];
      state.labelGroup.remove(ch);
      disposeObject3D(ch);
    }

    const addLabel = (text, pos, opts = {}) => {
      const sp = createTextSprite(text, {
        fontSize: 22,
        scale: 0.0082,
        paddingX: 12,
        paddingY: 7,
        ...opts,
      });
      sp.position.copy(pos);
      state.labelGroup.add(sp);
      return sp;
    };

    // Unpolarised sunlight callout near sun (stays inside 2D frame even at θ₁ = 5°)
    const sunLabelPos =
      theta1 < 20
        ? new THREE.Vector3(pSun.x - 1.55, Math.min(6.35, pSun.y - 0.12), 0.12)
        : new THREE.Vector3(pSun.x - 0.1, Math.min(6.45, pSun.y + 0.56), 0.12);
    addLabel('Unpolarised Sunlight (s + p)', sunLabelPos, {
      color: '#fef3c7',
      borderColor: 'rgba(253, 224, 71, 0.5)',
    });

    // θ₁ & θ₂ crisp labels
    if (theta1 >= 12) {
      const mid1 = Math.PI / 2 + theta1Rad * 0.52;
      addLabel(`θ₁ = ${theta1.toFixed(0)}°`, new THREE.Vector3(Math.cos(mid1) * 1.48, Y_SURF + Math.sin(mid1) * 1.48, 0.14), {
        color: '#fde047',
        borderColor: 'rgba(253, 224, 71, 0.48)',
      });
    }
    if (theta2Deg >= 8) {
      const mid2 = -Math.PI / 2 + fres.theta2Rad * 0.5;
      addLabel(`θ₂ = ${theta2Deg.toFixed(1)}°`, new THREE.Vector3(Math.cos(mid2) * 1.48, Y_SURF + Math.sin(mid2) * 1.48, 0.14), {
        color: '#7dd3fc',
        borderColor: 'rgba(56, 189, 248, 0.48)',
      });
    }

    // Right-angle Brewster callout between reflected & refracted rays
    const bisector = _vA.copy(reflDir).add(refrDir).normalize();
    if (isNearBrewster) {
      addLabel(
        '90° (θ_B + θ₂ = 90°)',
        new THREE.Vector3(bisector.x * 1.72, Y_SURF + bisector.y * 1.72, 0.16),
        {
          color: '#a7f3d0',
          bg: 'rgba(6, 78, 59, 0.88)',
          borderColor: 'rgba(52, 211, 153, 0.72)',
        }
      );
    } else {
      addLabel(
        `${interRayDeg.toFixed(1)}°`,
        new THREE.Vector3(bisector.x * 1.18, Y_SURF + bisector.y * 1.18, 0.14),
        {
          fontSize: 20,
          color: '#cbd5e1',
          borderColor: 'rgba(148, 163, 184, 0.42)',
        }
      );
    }

    // Reflected glare polarisation callout (always stays cleanly on +X side of normal)
    const midRefl = _vB.lerpVectors(hit, pLens, 0.52);
    const reflLabelText = isNearBrewster ? '100% Horiz. s-Pol (R_p = 0!)' : `Glare (${(fres.dop * 100).toFixed(0)}% s-Pol)`;
    const reflLabelPos =
      theta1 < 24
        ? new THREE.Vector3(Math.max(1.55, midRefl.x + 1.2), midRefl.y + 0.1, 0.15)
        : new THREE.Vector3(Math.max(1.25, midRefl.x - 0.35), midRefl.y + 0.78, 0.15);
    addLabel(reflLabelText, reflLabelPos, {
      color: '#fde68a',
      borderColor: 'rgba(251, 191, 36, 0.55)',
    });

    // Polaroid sunglasses label
    if (sunglassesOn) {
      const axisDesc =
        filterAngle <= 5 ? 'Vertical 0°' : filterAngle >= 85 ? 'Horiz. 90°' : `φ = ${filterAngle.toFixed(0)}°`;
      const lensLabelPos =
        theta1 < 24
          ? new THREE.Vector3(pLens.x + 1.45, pLens.y + 0.14, 0.18)
          : new THREE.Vector3(pLens.x + 0.1, pLens.y + 0.92, 0.18);
      addLabel(`Polaroid (${axisDesc})`, lensLabelPos, {
        color: glareFraction < 0.15 ? '#a7f3d0' : glareFraction < 0.55 ? '#fde68a' : '#fecdd3',
        borderColor:
          glareFraction < 0.15
            ? 'rgba(52, 211, 153, 0.6)'
            : glareFraction < 0.55
              ? 'rgba(251, 191, 36, 0.55)'
              : 'rgba(251, 113, 133, 0.6)',
      });
    }

    // Medium label on bottom-left of slab
    addLabel(
      `${describeMedium(n2)} (n₂ = ${n2.toFixed(2)})`,
      new THREE.Vector3(-4.15, Y_BED + 0.38, 0.14),
      {
        fontSize: 20,
        color: '#bae6fd',
        borderColor: 'rgba(56, 189, 248, 0.4)',
      }
    );

    // ── Live Sunglasses Glare Preview Window (ui.setImagePreview) ────
    if (typeof state.ui.setImagePreview === 'function') {
      let prevBadge;
      let prevTone = '';
      if (!sunglassesOn) {
        prevBadge = 'Glare Blinding';
        prevTone = 'real';
      } else if (glareFraction < 0.05) {
        prevBadge = 'Glare Blocked!';
        prevTone = '';
      } else if (glareFraction < 0.35) {
        prevBadge = 'Glare Reduced';
        prevTone = 'virtual';
      } else {
        prevBadge = 'Glare Passing';
        prevTone = 'infinity';
      }

      const prevCaption = !sunglassesOn
        ? `Bare eye receives full ${(fres.dop * 100).toFixed(0)}% horizontally-polarised surface glare — toggle Polaroid Sunglasses on!`
        : glareFraction < 0.05
          ? `Vertical Polaroid (φ = ${filterAngle.toFixed(0)}°) blocks horizontal s-pol glare cleanly, revealing the underwater fish!`
          : filterAngle >= 60
            ? `Axis φ = ${filterAngle.toFixed(0)}° aligns with horizontal glare — rotate toward 0° (Vertical) to eliminate it!`
            : `Away from θ_B (${thetaBDeg.toFixed(1)}°), R_p = ${(fres.Rp * 100).toFixed(1)}% still leaks through vertical Polaroids.`;

      state.ui.setImagePreview({
        title: 'Sunglasses Glare View',
        badge: prevBadge,
        badgeTone: prevTone,
        caption: prevCaption,
        draw: (ctx, w, h) =>
          drawGlarePreview(ctx, w, h, {
            n2,
            Rs: fres.Rs,
            Rp: fres.Rp,
            sunglassesOn,
            filterAngle,
            iGlare: iGlareActive,
            glareFraction,
            isNearBrewster,
          }),
      });
    }

    // ── Lab Graph (ui.setGraph): R_s (amber) & R_p (cyan) vs θ₁ ─────
    if (typeof state.ui.setGraph === 'function') {
      const rsPts = [];
      const rpPts = [];
      for (let deg = 0; deg <= 88; deg += 1) {
        const f = computeFresnelPol(degToRad(deg), N_AIR, n2);
        rsPts.push({ x: deg, y: f.Rs * 100 });
        rpPts.push({ x: deg, y: f.Rp * 100 });
      }

      // Secondary tab: Glare Passed (%) vs Polaroid Axis φ at current θ₁
      const phiPts = [];
      for (let phi = 0; phi <= 90; phi += 1) {
        const pr = degToRad(phi);
        const s = Math.sin(pr);
        const c = Math.cos(pr);
        const frac = bareGlareSum > 1e-12 ? ((fres.Rs * s * s + fres.Rp * c * c) / bareGlareSum) * 100 : 0;
        phiPts.push({ x: phi, y: frac });
      }

      state.ui.setGraph({
        modes: [
          {
            tabLabel: 'R_s & R_p vs θ₁',
            title: 'Fresnel Reflectance vs Incident Angle θ₁',
            subtitle: `Amber = R_s (Horiz) · Cyan = R_p (Vert) · dips to 0% at θ_B = ${thetaBDeg.toFixed(1)}°`,
            xLabel: 'Incident Angle θ₁ (°)',
            yLabel: 'Reflectance R (%)',
            xMin: 0,
            xMax: 88,
            yMin: 0,
            yMax: 100,
            xTicks: 4,
            yTicks: 5,
            formatX: (v) => `${v.toFixed(0)}°`,
            formatY: (v) => `${v.toFixed(0)}%`,
            guides: [
              {
                x: thetaBDeg,
                color: 'rgba(52, 211, 153, 0.88)',
                dash: [4, 3],
                label: `θ_B = ${thetaBDeg.toFixed(1)}°`,
              },
            ],
            series: [
              {
                points: rsPts,
                color: '#fbbf24',
                width: 2.3,
                fill: 'rgba(251, 191, 36, 0.08)',
              },
              {
                points: rpPts,
                color: '#38bdf8',
                width: 2.3,
                fill: 'rgba(56, 189, 248, 0.10)',
              },
            ],
            scatter: [
              { x: theta1, y: fres.Rs * 100, color: '#fbbf24', r: 4.5 },
              { x: thetaBDeg, y: 0, color: '#34d399', r: 4.2 },
            ],
            currentPoint: {
              x: theta1,
              y: fres.Rp * 100,
              color: isNearBrewster ? '#34d399' : '#38bdf8',
            },
            badgeText: `R_s=${(fres.Rs * 100).toFixed(1)}% · R_p=${(fres.Rp * 100).toFixed(1)}%`,
          },
          {
            tabLabel: 'Glare vs φ',
            title: 'Polaroid Glare Transmitted vs Filter Axis φ',
            subtitle: `At θ₁ = ${theta1.toFixed(0)}°, n₂ = ${n2.toFixed(2)} (DoP = ${(fres.dop * 100).toFixed(1)}%)`,
            xLabel: 'Polaroid Axis φ from Vertical (°)',
            yLabel: 'Glare Passed (%)',
            xMin: 0,
            xMax: 90,
            yMin: 0,
            yMax: 100,
            xTicks: 6,
            yTicks: 5,
            formatX: (v) => `${v.toFixed(0)}°`,
            formatY: (v) => `${v.toFixed(0)}%`,
            guides: [
              {
                x: 0,
                color: 'rgba(52, 211, 153, 0.72)',
                dash: [3, 3],
                label: 'Vertical (0°)',
              },
            ],
            series: [
              {
                points: phiPts,
                color: '#34d399',
                width: 2.3,
                fill: 'rgba(52, 211, 153, 0.12)',
              },
            ],
            currentPoint: sunglassesOn
              ? {
                  x: filterAngle,
                  y: glareFraction * 100,
                  color: glareFraction < 0.15 ? '#34d399' : glareFraction < 0.55 ? '#fbbf24' : '#fb7185',
                }
              : null,
            badgeText: sunglassesOn
              ? `φ=${filterAngle.toFixed(0)}° → ${(glareFraction * 100).toFixed(1)}% glare`
              : 'Sunglasses OFF (100% glare)',
          },
        ],
      });
    }

    // ── HUD Readout (ui.setHUD) ──────────────────────────────────────
    let badge;
    if (isNearBrewster && sunglassesOn && filterAngle <= 6) {
      badge = { text: 'Brewster Glare Eliminated!', tone: 'good' };
    } else if (isNearBrewster && sunglassesOn && filterAngle >= 80) {
      badge = { text: 'Horiz. Axis Passes Glare!', tone: 'alert' };
    } else if (isNearBrewster && !sunglassesOn) {
      badge = { text: 'Brewster Angle — 100% s-Pol', tone: 'warn' };
    } else if (isNearBrewster) {
      badge = { text: 'At Brewster Angle (R_p = 0)', tone: 'good' };
    } else if (sunglassesOn && glareFraction < 0.22) {
      badge = { text: 'Glare Strongly Reduced', tone: 'good' };
    } else if (!sunglassesOn) {
      badge = { text: 'Unfiltered Glare', tone: 'warn' };
    } else {
      badge = { text: 'Partial Polarisation', tone: 'info' };
    }

    const glareTone = glareFraction < 0.08 ? 'emerald' : glareFraction < 0.55 ? 'amber' : 'rose';

    let note;
    if (isNearBrewster) {
      note = sunglassesOn
        ? `At θ_B = ${thetaBDeg.toFixed(1)}°, reflected and refracted rays meet at 90° (θ₁ + θ₂ = ${sumAnglesDeg.toFixed(1)}°) so R_p = 0 and glare is 100% horizontal s-pol. Polaroid at φ = ${filterAngle.toFixed(0)}° passes ${(glareFraction * 100).toFixed(1)}% of glare (I_glare = ${(iGlareActive * 100).toFixed(2)}%).`
        : `At θ_B = ${thetaBDeg.toFixed(1)}°, θ₁ + θ₂ = ${sumAnglesDeg.toFixed(1)}° ≈ 90° so R_p drops to 0% — reflected glare is 100% horizontally polarised! Put on vertical Polaroid sunglasses to extinguish it.`;
    } else {
      note = `θ₁ + θ₂ = ${sumAnglesDeg.toFixed(1)}° (target 90° at θ_B = ${thetaBDeg.toFixed(1)}°). Reflected glare contains both R_s = ${(fres.Rs * 100).toFixed(1)}% and R_p = ${(fres.Rp * 100).toFixed(1)}%; ${sunglassesOn ? `Polaroid at φ = ${filterAngle.toFixed(0)}° passes ${(glareFraction * 100).toFixed(1)}% of glare.` : 'without sunglasses, 100% of surface glare reaches the eye.'}`;
    }

    state.ui.setHUD({
      formulaLatex: '\\tan\\theta_B = \\frac{n_2}{n_1}, \\quad \\theta_B + \\theta_2 = 90^\\circ',
      formulaText: 'tan θ_B = n₂ / n₁,   θ_B + θ₂ = 90°',
      badge,
      metrics: [
        { label: 'θ₁', value: `${theta1.toFixed(0)}°`, tone: isNearBrewster ? 'emerald' : 'accent' },
        { label: 'Brewster θ_B', value: `${thetaBDeg.toFixed(1)}°`, tone: 'emerald' },
        { label: 'R_s (Horiz)', value: `${(fres.Rs * 100).toFixed(1)}%`, tone: 'amber' },
        { label: 'R_p (Vert)', value: `${(fres.Rp * 100).toFixed(1)}%`, tone: fres.Rp < 0.001 ? 'emerald' : 'accent' },
        {
          label: 'Degree Pol.',
          value: `${(fres.dop * 100).toFixed(1)}%`,
          tone: fres.dop > 0.95 ? 'emerald' : fres.dop > 0.65 ? 'amber' : '',
        },
        { label: 'Glare Passed', value: `${(glareFraction * 100).toFixed(1)}%`, tone: glareTone },
      ],
      note,
    });

    // Immediately sync wave arrows & ribbons without frame lag
    this.tick(state.lastElapsed, 0);
  },

  tick(elapsed) {
    if (!state) return;
    state.lastElapsed = elapsed;

    const { sim, env } = state;

    // 1. Animate water surface shader + waterline meniscus lines
    env.surfMat.uniforms.uTime.value = elapsed;
    const centerPos = env.waterlineCenter.geometry.attributes.position;
    const frontPos = env.waterlineFront.geometry.attributes.position;
    for (let i = 0; i < centerPos.count; i += 1) {
      const lx = centerPos.getX(i);
      centerPos.setY(i, Y_SURF + sampleRippleY(lx, 0, elapsed, sim.rippleCalm));
      frontPos.setY(i, Y_SURF + sampleRippleY(lx, SLAB_HALF_Z, elapsed, sim.rippleCalm));
    }
    centerPos.needsUpdate = true;
    frontPos.needsUpdate = true;

    // 2. Animate cute glowing underwater fish (tail wag, pectoral flutter, gentle buoyancy bob)
    const fish = env.fish;
    fish.userData.tailPivot.rotation.y = Math.sin(elapsed * 5.0) * 0.3;
    for (const p of fish.userData.pecPivots) {
      p.piv.rotation.y = p.sign * Math.sin(elapsed * 6.0) * 0.22;
    }
    fish.position.y = fish.userData.baseY + Math.sin(elapsed * 1.9) * 0.06;
    fish.rotation.z = Math.sin(elapsed * 1.9 - 0.5) * 0.045;

    // 3. Swaying underwater seagrass fronds (zero heap allocations)
    for (const frond of env.kelpFronds) {
      const pos = frond.geometry.attributes.position;
      const basePos = frond.userData.basePos;
      const kh = frond.userData.height;
      const phase = frond.userData.phase;
      for (let i = 0; i < pos.count; i += 1) {
        const bx = basePos[i * 3];
        const by = basePos[i * 3 + 1];
        const bz = basePos[i * 3 + 2];
        const frac = by / kh;
        const sway = Math.sin(elapsed * 1.6 + phase - frac * 2.4) * 0.14 * frac * frac;
        pos.setXYZ(i, bx + sway, by, bz);
      }
      pos.needsUpdate = true;
    }

    // 4. Rising micro-bubbles
    const travel = SLAB_HEIGHT - 0.24;
    for (const b of env.bubbles) {
      const u = (b.startOffset + (elapsed * b.speed) / travel) % 1.0;
      const y = Y_BED + 0.12 + u * travel;
      const dx = Math.sin(elapsed * 2.2 + b.phase) * 0.08;
      b.mesh.position.set(b.baseX + dx, y, b.baseZ);
      const envFade = Math.min(1, u * 10) * Math.min(1, (1 - u) * 12);
      b.mesh.scale.setScalar(Math.max(0.001, b.radius * envFade));
    }

    // 5. Radiant Sun corona breath & Brewster right-angle glow pulse
    const sunPulse = 1.0 + 0.07 * Math.sin(elapsed * 2.4);
    state.sunEmitter.userData.innerHalo.scale.setScalar(1.25 * sunPulse);
    state.sunEmitter.userData.outerHalo.scale.setScalar(2.35 * (1.0 + 0.05 * Math.cos(elapsed * 1.6)));

    if (sim.isNearBrewster) {
      state.rightAngleMarker.quadMat.opacity = 0.22 + 0.11 * Math.sin(elapsed * 3.8);
    }

    // 6. Animate dual s-pol (amber horizontal Z bars) & p-pol (cyan in-plane XY arrows) wave pools
    // Incident unpolarised sunlight (equal strong p and s)
    updateDualPolPool(state.incPolPool, sim.pSun, sim.hit, sim.incEP, 0.88, 0.88, elapsed, 1);
    updateWaveRibbon(state.incWaveP, sim.pSun, sim.hit, sim.incEP, 0.78, elapsed, 0);
    updateWaveRibbon(state.incWaveS, sim.pSun, sim.hit, _vZ, 0.78, elapsed, 1.15);

    // Reflected glare ray (before Polaroid lens, or all the way to eye when sunglasses are off)
    const reflSegEnd = sim.sunglassesOn ? sim.pLens : sim.pEye;
    updateDualPolPool(state.reflPrePool, sim.hit, reflSegEnd, sim.reflEP, sim.ampReflP, sim.ampReflS, elapsed, 1);
    updateWaveRibbon(state.reflPreWaveP, sim.hit, reflSegEnd, sim.reflEP, sim.ampReflP, elapsed, 0);
    updateWaveRibbon(state.reflPreWaveS, sim.hit, reflSegEnd, _vZ, sim.ampReflS, elapsed, 1.15);

    // Post-Polaroid transmitted glare ray (linearly polarised along u_φ, vanishes cleanly at θ_B & φ=0°!)
    if (sim.sunglassesOn) {
      updateLinearPolPool(state.reflPostPool, sim.pLens, sim.pEye, sim.transAxis, sim.ampPost, sim.postColor, elapsed);
      updateWaveRibbon(state.reflPostWave, sim.pLens, sim.pEye, sim.transAxis, sim.ampPost, elapsed, 0, sim.postColor);
    } else {
      updateLinearPolPool(state.reflPostPool, sim.pLens, sim.pEye, sim.transAxis, 0, sim.postColor, elapsed);
      state.reflPostWave.visible = false;
    }

    // Refracted ray entering water / glass
    updateDualPolPool(state.refrPolPool, sim.hit, sim.pRefrEnd, sim.refrEP, sim.ampRefrP, sim.ampRefrS, elapsed, 1);
    updateWaveRibbon(state.refrWaveP, sim.hit, sim.pRefrEnd, sim.refrEP, sim.ampRefrP * 0.85, elapsed, 0);
    updateWaveRibbon(state.refrWaveS, sim.hit, sim.pRefrEnd, _vZ, sim.ampRefrS * 0.85, elapsed, 1.15);
  },

  dispose(scene) {
    if (!state) return;
    scene.remove(state.root);
    for (const tex of state.manualTextures) {
      if (tex && typeof tex.dispose === 'function') {
        tex.dispose();
      }
    }
    disposeObject3D(state.root);
    state = null;
  },
};
