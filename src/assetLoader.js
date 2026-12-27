import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Shared optical bench coordinate constants (1 world unit = 1 cm).
 * All assets rest cleanly on RAIL_TOP_Y = 0 and align beams to OPTICAL_AXIS_Y.
 */
export const BENCH_CONSTANTS = Object.freeze({
  MIN_X: -10,
  MAX_X: 10,
  LENGTH: 20,
  RAIL_TOP_Y: 0,
  RAIL_HEIGHT: 0.72,
  RAIL_WIDTH: 2.1,
  OPTICAL_AXIS_Y: 2.6,
});

/**
 * Central registry mapping optical hardware keys to Blender .glb paths.
 */
export const ASSET_PATHS = Object.freeze({
  opticalBench: './models/opticalBench.glb',
  laserSource: './models/laserSource.glb',
  glassBlock: './models/glassBlock.glb',
  convexLens: './models/convexLens.glb',
  concaveLens: './models/concaveLens.glb',
  polarizerFilter: './models/polarizerFilter.glb',
  slitPlate: './models/slitPlate.glb',
  viewingScreen: './models/viewingScreen.glb',
});

const gltfLoader = new GLTFLoader();
let manifestPromise = null;
const availableSet = new Set();

function loadManifest() {
  if (manifestPromise) return manifestPromise;
  manifestPromise = fetch('./models/manifest.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : { available: [] }))
    .then((data) => {
      if (Array.isArray(data?.available)) {
        for (const name of data.available) availableSet.add(name);
      }
      return availableSet;
    })
    .catch(() => availableSet);
  return manifestPromise;
}

// ─── Shared Procedural Materials ─────────────────────────────────────
function makeAnodizedMaterial(color = 0x1a2232, roughness = 0.38, metalness = 0.78) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeBrushedMetalMaterial(color = 0x64748b, roughness = 0.3, metalness = 0.88) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeBrassMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });
}

function makeGlassMaterial({
  color = 0xbce8ff,
  ior = 1.52,
  thickness = 1.2,
  opacity = 0.34,
  transmission = 0.9,
  roughness = 0.04,
} = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.0,
    transmission,
    ior,
    thickness,
    transparent: true,
    opacity,
    attenuationColor: new THREE.Color(0x67e8f9),
    attenuationDistance: 8.5,
    envMapIntensity: 1.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });
}

function enableShadows(group, cast = true, receive = true) {
  group.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

/**
 * Reusable anodized optical post & saddle clamp resting at y = 0.
 */
function buildOpticalPost(topHeight = 1.55) {
  const postGroup = new THREE.Group();
  const baseMat = makeAnodizedMaterial(0x111827, 0.48, 0.68);
  const railClampMat = makeAnodizedMaterial(0x1f2937, 0.36, 0.82);
  const rodMat = makeBrushedMetalMaterial(0x94a3b8, 0.26, 0.92);
  const brassMat = makeBrassMaterial();

  // Saddle foot gripping bench rail
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 1.85), baseMat);
  foot.position.y = 0.11;
  postGroup.add(foot);

  // Side lips curving slightly over rail edge
  const lipGeom = new THREE.BoxGeometry(0.95, 0.24, 0.12);
  for (const sign of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeom, baseMat);
    lip.position.set(0, -0.02, sign * 0.98);
    postGroup.add(lip);
  }

  // Post holder cylinder
  const holderH = Math.min(0.85, topHeight * 0.6);
  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, holderH, 16), railClampMat);
  holder.position.y = 0.22 + holderH / 2;
  postGroup.add(holder);

  // Brass thumbscrew
  const screwShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.26, 10), brassMat);
  screwShaft.rotation.x = Math.PI / 2;
  screwShaft.position.set(0, 0.22 + holderH * 0.65, 0.28);
  postGroup.add(screwShaft);
  const screwKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12), brassMat);
  screwKnob.rotation.x = Math.PI / 2;
  screwKnob.position.set(0, 0.22 + holderH * 0.65, 0.42);
  postGroup.add(screwKnob);

  // Inner stainless steel rod up to topHeight
  const rodLen = Math.max(0.2, topHeight - 0.2);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, rodLen, 16), rodMat);
  rod.position.y = 0.2 + rodLen / 2;
  postGroup.add(rod);

  return postGroup;
}

// ─── Ruler CanvasTexture for Optical Bench ───────────────────────────
function createRulerTexture(isTop = true) {
  const w = 2048;
  const h = isTop ? 256 : 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Dark anodized aluminum base
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (isTop) {
    grad.addColorStop(0, '#1e293b');
    grad.addColorStop(0.5, '#172033');
    grad.addColorStop(1, '#1e293b');
  } else {
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.2, '#1a2538');
    grad.addColorStop(1, '#0b1120');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Center brushed rail slot on top
  if (isTop) {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.62)';
    ctx.fillRect(0, h * 0.36, w, h * 0.28);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, h * 0.36, w, h * 0.28);
  }

  // Ruler ticks from -10 cm to +10 cm
  const minX = BENCH_CONSTANTS.MIN_X;
  const maxX = BENCH_CONSTANTS.MAX_X;
  const span = maxX - minX;
  const padX = w * 0.03;
  const usableW = w - padX * 2;
  const toPx = (x) => padX + ((x - minX) / span) * usableW;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = minX * 2; i <= maxX * 2; i += 1) {
    const val = i / 2;
    const px = toPx(val);
    const isMajor = Math.abs(val - Math.round(val)) < 1e-4;
    const isZero = Math.abs(val) < 1e-4;
    const isEven = isMajor && Math.abs(Math.round(val)) % 2 === 0;

    if (isTop) {
      const tickLen = isZero ? 52 : isMajor ? 38 : 20;
      ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = isZero ? 3.5 : isMajor ? 2.5 : 1.5;

      // Top & bottom edge ticks
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, tickLen);
      ctx.moveTo(px, h);
      ctx.lineTo(px, h - tickLen);
      ctx.stroke();

      if (isEven || isZero) {
        ctx.fillStyle = isZero ? '#7dd3fc' : '#e2e8f0';
        ctx.font = `${isZero ? '700' : '600'} 28px 'JetBrains Mono', monospace`;
        ctx.fillText(val === 0 ? '0' : `${val > 0 ? '+' : ''}${val}`, px, h - 62);
      }
    } else {
      const tickLen = isZero ? 48 : isMajor ? 36 : 18;
      ctx.strokeStyle = isZero ? '#38bdf8' : isMajor ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = isZero ? 4 : isMajor ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, tickLen);
      ctx.stroke();

      if (isZero || isEven) {
        ctx.fillStyle = isZero ? '#7dd3fc' : '#cbd5e1';
        ctx.font = `${isZero ? '700' : '600'} 30px 'JetBrains Mono', monospace`;
        ctx.fillText(isZero ? '0 cm' : `${val}`, px, 96);
      }
    }
  }

  // Subtle cyan edge highlight
  ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.fillRect(0, 0, w, isTop ? 3 : 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ─── Procedural Fallbacks ────────────────────────────────────────────
function buildOpticalBenchFallback() {
  const g = new THREE.Group();
  g.name = 'opticalBench_procedural';

  const length = BENCH_CONSTANTS.LENGTH + 1.2; // slight end padding for ticks at -10/+10
  const height = BENCH_CONSTANTS.RAIL_HEIGHT;
  const width = BENCH_CONSTANTS.RAIL_WIDTH;

  const sideMat = makeAnodizedMaterial(0x131b2a, 0.44, 0.72);
  const topTex = createRulerTexture(true);
  const frontTex = createRulerTexture(false);
  const topMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.36, metalness: 0.65 });
  const frontMat = new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.4, metalness: 0.58 });

  // Order of BoxGeometry materials: +x, -x, +y, -y, +z, -z
  const railGeom = new THREE.BoxGeometry(length, height, width);
  const rail = new THREE.Mesh(railGeom, [sideMat, sideMat, topMat, sideMat, frontMat, frontMat]);
  rail.position.y = -height / 2;
  rail.receiveShadow = true;
  rail.castShadow = true;
  g.add(rail);

  // Subtle steel guide rails on left/right edges
  const stripMat = makeBrushedMetalMaterial(0x475569, 0.25, 0.9);
  for (const sign of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(length + 0.05, 0.06, 0.1), stripMat);
    strip.position.set(0, -0.02, sign * (width / 2 + 0.01));
    g.add(strip);
  }

  // End caps & leveling feet
  const capMat = makeAnodizedMaterial(0x0b101b, 0.55, 0.5);
  const footMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.88, metalness: 0.1 });
  const brassMat = makeBrassMaterial();
  for (const sign of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, height + 0.12, width + 0.22), capMat);
    cap.position.set(sign * (length / 2 + 0.1), -height / 2 - 0.02, 0);
    g.add(cap);

    // Wide support foot
    const footBar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, width + 1.4), capMat);
    footBar.position.set(sign * 8.4, -height - 0.11, 0);
    g.add(footBar);

    for (const zSign of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.36, 16), footMat);
      pad.position.set(sign * 8.4, -height - 0.4, zSign * 1.35);
      g.add(pad);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.07, 6), brassMat);
      nut.position.set(sign * 8.4, -height - 0.24, zSign * 1.35);
      g.add(nut);
    }
  }

  enableShadows(g, true, true);
  return g;
}

function buildLaserSourceFallback(options = {}) {
  const g = new THREE.Group();
  g.name = 'laserSource_procedural';
  const beamColor = options.color ?? 0xef4444;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

  const post = buildOpticalPost(axisY - 0.38);
  g.add(post);

  // V-block cradle under barrel
  const bodyMat = makeAnodizedMaterial(0x162032, 0.35, 0.82);
  const accentMat = makeBrushedMetalMaterial(0x94a3b8, 0.24, 0.92);
  const cradle = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.24, 0.72), bodyMat);
  cradle.position.set(0, axisY - 0.42, 0);
  g.add(cradle);

  // Cylindrical laser housing aligned along X axis
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 2.2, 24), bodyMat);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(0, axisY, 0);
  g.add(barrel);

  // Cooling fins near rear
  for (let i = 0; i < 4; i += 1) {
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 24), bodyMat);
    fin.rotation.z = Math.PI / 2;
    fin.position.set(-0.65 + i * 0.18, axisY, 0);
    g.add(fin);
  }

  // Front machined collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.33, 0.26, 24), accentMat);
  collar.rotation.z = Math.PI / 2;
  collar.position.set(1.12, axisY, 0);
  g.add(collar);

  // Glowing emitter aperture disc
  const apertureMat = new THREE.MeshBasicMaterial({ color: beamColor, toneMapped: false });
  const aperture = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), apertureMat);
  aperture.rotation.y = Math.PI / 2;
  aperture.position.set(1.26, axisY, 0);
  aperture.name = 'laserAperture';
  g.add(aperture);

  // Rear status LED
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x34d399, toneMapped: false })
  );
  led.position.set(-0.92, axisY + 0.33, 0);
  g.add(led);

  // Power cord stub
  const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.28, 12), makeAnodizedMaterial(0x090d16, 0.8, 0.2));
  stub.rotation.z = Math.PI / 2;
  stub.position.set(-1.18, axisY - 0.1, 0);
  g.add(stub);

  g.userData.apertureOffset = new THREE.Vector3(1.27, axisY, 0);
  g.userData.setColor = (hex) => apertureMat.color.set(hex);
  enableShadows(g, true, true);
  return g;
}

function buildGlassBlockFallback(options = {}) {
  const g = new THREE.Group();
  g.name = 'glassBlock_procedural';

  const thickness = options.thickness ?? 2.4;
  const height = options.height ?? 1.85;
  const width = options.width ?? 5.4;
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;

  // Pedestal support platform underneath the block
  const platformTop = axisY - height / 2;
  const post = buildOpticalPost(platformTop - 0.06);
  g.add(post);

  const stageMat = makeAnodizedMaterial(0x161f30, 0.45, 0.72);
  const stage = new THREE.Mesh(new THREE.BoxGeometry(thickness + 0.35, 0.12, width + 0.35), stageMat);
  stage.position.set(0, platformTop - 0.06, 0);
  stage.name = 'blockStage';
  g.add(stage);

  // Optical glass block
  const glassGeom = new THREE.BoxGeometry(1, 1, 1);
  const glassMat = makeGlassMaterial({
    color: 0xa5e8ff,
    ior: options.ior ?? 1.52,
    thickness: 1.5,
    opacity: 0.42,
    transmission: 0.86,
    roughness: 0.04,
  });
  const glass = new THREE.Mesh(glassGeom, glassMat);
  glass.scale.set(thickness, height, width);
  glass.position.set(0, axisY, 0);
  glass.name = 'glassCore';
  glass.renderOrder = 4;
  g.add(glass);

  // Crisp subtle edge highlight wireframe for schematic clarity
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(glassGeom),
    new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.75 })
  );
  edges.scale.copy(glass.scale);
  edges.position.copy(glass.position);
  edges.name = 'glassEdges';
  g.add(edges);

  g.userData.glassMesh = glass;
  g.userData.glassEdges = edges;
  g.userData.stage = stage;
  g.userData.setDimensions = (d, h = height, w = width) => {
    glass.scale.set(d, h, w);
    edges.scale.set(d, h, w);
    stage.scale.set((d + 0.35) / (thickness + 0.35), 1, (w + 0.35) / (width + 0.35));
  };

  return g;
}

function buildLensFallback(isConvex = true) {
  const g = new THREE.Group();
  g.name = isConvex ? 'convexLens_procedural' : 'concaveLens_procedural';
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const lensRadius = 1.48;

  const post = buildOpticalPost(axisY - lensRadius - 0.06);
  g.add(post);

  // Dark anodized circular lens ring
  const ringMat = makeAnodizedMaterial(0x162032, 0.36, 0.8);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(lensRadius + 0.06, 0.085, 14, 48), ringMat);
  ring.rotation.y = Math.PI / 2;
  ring.position.set(0, axisY, 0);
  g.add(ring);

  // Build true biconvex or biconcave LatheGeometry rotated so symmetry axis aligns with X
  const pts = [];
  const segs = 22;
  if (isConvex) {
    // Convex: thick center (0.28 half-width), thin edge (0.04 half-width)
    for (let i = 0; i <= segs; i += 1) {
      const t = i / segs;
      const r = t * lensRadius;
      const h = 0.04 + 0.28 * (1 - t * t);
      pts.push(new THREE.Vector2(r, h));
    }
    for (let i = segs; i >= 0; i -= 1) {
      const t = i / segs;
      const r = t * lensRadius;
      const h = -(0.04 + 0.28 * (1 - t * t));
      pts.push(new THREE.Vector2(r, h));
    }
  } else {
    // Concave: thin center (0.06 half-width), thick rim (0.28 half-width)
    for (let i = 0; i <= segs; i += 1) {
      const t = i / segs;
      const r = t * lensRadius;
      const h = 0.06 + 0.24 * (t * t);
      pts.push(new THREE.Vector2(r, h));
    }
    for (let i = segs; i >= 0; i -= 1) {
      const t = i / segs;
      const r = t * lensRadius;
      const h = -(0.06 + 0.24 * (t * t));
      pts.push(new THREE.Vector2(r, h));
    }
  }

  const latheGeom = new THREE.LatheGeometry(pts, 40);
  latheGeom.rotateZ(Math.PI / 2); // Align lathe Y axis along X optical axis
  const glassMat = makeGlassMaterial({
    color: isConvex ? 0x9be7ff : 0xc4b5fd,
    ior: 1.52,
    thickness: 0.7,
    opacity: 0.44,
    transmission: 0.85,
    roughness: 0.03,
  });
  const glass = new THREE.Mesh(latheGeom, glassMat);
  glass.position.set(0, axisY, 0);
  glass.renderOrder = 5;
  g.add(glass);

  // Subtle rim highlight ring for crispness in 2D schematic view
  const rimEdge = new THREE.Mesh(
    new THREE.TorusGeometry(lensRadius, 0.02, 8, 48),
    new THREE.MeshBasicMaterial({ color: isConvex ? 0x7dd3fc : 0xc4b5fd, transparent: true, opacity: 0.8 })
  );
  rimEdge.rotation.y = Math.PI / 2;
  rimEdge.position.set(0, axisY, 0);
  g.add(rimEdge);

  g.userData.lensRadius = lensRadius;
  return g;
}

function createPolarizerTickTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  // Translucent dark polarizing film with fine parallel grid lines along vertical (0 deg = Y axis)
  const rad = size * 0.44;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = 'rgba(20, 34, 58, 0.42)';
  ctx.fillRect(0, 0, size, size);

  // Micro-wire polarizer lines (vertical)
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x < size; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  // Prominent glowing transmission axis line
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(cx, cy - rad + 10);
  ctx.lineTo(cx, cy + rad - 10);
  ctx.stroke();

  // Double arrowheads at ends
  ctx.fillStyle = '#7dd3fc';
  ctx.beginPath();
  ctx.moveTo(cx, cy - rad + 6);
  ctx.lineTo(cx - 12, cy - rad + 28);
  ctx.lineTo(cx + 12, cy - rad + 28);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx, cy + rad - 6);
  ctx.lineTo(cx - 12, cy + rad - 28);
  ctx.lineTo(cx + 12, cy + rad - 28);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Subtle tick marks on edge
  for (let deg = 0; deg < 360; deg += 15) {
    const a = (deg * Math.PI) / 180;
    const inner = deg % 45 === 0 ? rad - 18 : rad - 9;
    ctx.strokeStyle = deg % 90 === 0 ? '#7dd3fc' : 'rgba(148,163,184,0.5)';
    ctx.lineWidth = deg % 90 === 0 ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * inner, cy - Math.cos(a) * inner);
    ctx.lineTo(cx + Math.sin(a) * rad, cy - Math.cos(a) * rad);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPolarizerFallback() {
  const g = new THREE.Group();
  g.name = 'polarizerFilter_procedural';
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const r = 1.42;

  const post = buildOpticalPost(axisY - r - 0.14);
  g.add(post);

  // Outer stationary anodized mount housing
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(r + 0.1, 0.11, 14, 48),
    makeAnodizedMaterial(0x131b2b, 0.42, 0.78)
  );
  outerRing.rotation.y = Math.PI / 2;
  outerRing.position.set(0, axisY, 0);
  g.add(outerRing);

  // Inner rotatable ring + polarizing film
  const rotor = new THREE.Group();
  rotor.name = 'polarizerRotor';
  rotor.position.set(0, axisY, 0);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(r - 0.01, 0.06, 12, 40),
    makeBrushedMetalMaterial(0x64748b, 0.25, 0.9)
  );
  innerRing.rotation.y = Math.PI / 2;
  rotor.add(innerRing);

  // Brass tab knob on top of rotor at 0 deg
  const tab = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), makeBrassMaterial());
  tab.position.set(0, r + 0.1, 0);
  rotor.add(tab);

  const filmTex = createPolarizerTickTexture();
  const filmMat = new THREE.MeshBasicMaterial({
    map: filmTex,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const film = new THREE.Mesh(new THREE.CircleGeometry(r - 0.02, 40), filmMat);
  film.rotation.y = Math.PI / 2;
  film.renderOrder = 6;
  rotor.add(film);

  // Crisp glowing 3D indicator bar showing transmission axis
  const axisBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, r * 1.94, 10),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, toneMapped: false })
  );
  rotor.add(axisBar);

  g.add(rotor);
  g.userData.rotor = rotor;
  g.userData.setAxisAngle = (deg) => {
    // Rotate around +X axis so 0 deg is vertical (+Y)
    rotor.rotation.x = -(deg * Math.PI) / 180;
  };
  g.userData.setAccentColor = (hex) => {
    axisBar.material.color.set(hex);
  };
  return g;
}

function buildSlitPlateFallback() {
  const g = new THREE.Group();
  g.name = 'slitPlate_procedural';
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const plateW = 3.2;
  const plateH = 2.9;

  const post = buildOpticalPost(axisY - plateH / 2);
  g.add(post);

  const frameMat = makeAnodizedMaterial(0x111827, 0.55, 0.65);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.14, plateH, plateW), frameMat);
  plate.position.set(0, axisY, 0);
  plate.name = 'slitPlateBody';
  g.add(plate);

  // Subtle anodized bezel edges
  const bezelMat = makeBrushedMetalMaterial(0x475569, 0.32, 0.85);
  for (const sy of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, plateW + 0.1), bezelMat);
    bar.position.set(0, axisY + sy * (plateH / 2), 0);
    g.add(bar);
  }
  for (const sz of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, plateH + 0.1, 0.1), bezelMat);
    bar.position.set(0, axisY, sz * (plateW / 2));
    g.add(bar);
  }

  g.userData.plateWidth = plateW;
  g.userData.plateHeight = plateH;
  enableShadows(g, true, true);
  return g;
}

function buildViewingScreenFallback(options = {}) {
  const g = new THREE.Group();
  g.name = 'viewingScreen_procedural';
  const axisY = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
  const width = options.width ?? 6.2;
  const height = options.height ?? 3.6;

  const post = buildOpticalPost(axisY - height / 2);
  g.add(post);

  // Backing board
  const boardMat = makeAnodizedMaterial(0x111827, 0.55, 0.5);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.18, height + 0.16, width + 0.16), boardMat);
  board.position.set(0.09, axisY, 0);
  board.name = 'screenBacking';
  g.add(board);

  // Front matte viewing face facing -X
  const faceMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f19,
    roughness: 0.92,
    metalness: 0.05,
  });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), faceMat);
  face.rotation.y = -Math.PI / 2;
  face.position.set(-0.005, axisY, 0);
  face.name = 'screenFace';
  g.add(face);

  // Metallic slim frame
  const trimMat = makeBrushedMetalMaterial(0x475569, 0.34, 0.85);
  for (const sy of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, width + 0.24), trimMat);
    bar.position.set(0.06, axisY + sy * (height / 2 + 0.06), 0);
    g.add(bar);
  }
  for (const sz of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.24, height + 0.2, 0.08), trimMat);
    bar.position.set(0.06, axisY, sz * (width / 2 + 0.06));
    g.add(bar);
  }

  g.userData.screenFace = face;
  g.userData.width = width;
  g.userData.height = height;
  enableShadows(g, true, true);
  return g;
}

function buildProceduralFallback(name, options = {}) {
  switch (name) {
    case 'opticalBench':
      return buildOpticalBenchFallback();
    case 'laserSource':
      return buildLaserSourceFallback(options);
    case 'glassBlock':
      return buildGlassBlockFallback(options);
    case 'convexLens':
      return buildLensFallback(true);
    case 'concaveLens':
      return buildLensFallback(false);
    case 'polarizerFilter':
      return buildPolarizerFallback();
    case 'slitPlate':
      return buildSlitPlateFallback();
    case 'viewingScreen':
      return buildViewingScreenFallback(options);
    default: {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        makeAnodizedMaterial(0x334155)
      );
      box.position.y = 0.5;
      const g = new THREE.Group();
      g.add(box);
      return g;
    }
  }
}

/**
 * Load an optical hardware asset by key from ASSET_PATHS.
 * Uses GLTFLoader when available in models/manifest.json (or forceLoad=true),
 * and silently returns a matching procedural Three.js fallback on any missing/failed load.
 */
export async function loadAsset(name, options = {}) {
  const url = ASSET_PATHS[name];
  if (!url) {
    return buildProceduralFallback(name, options);
  }

  await loadManifest();
  const shouldAttemptGLB = options.forceLoad === true || availableSet.has(name);

  if (shouldAttemptGLB) {
    try {
      const gltf = await gltfLoader.loadAsync(url);
      const model = gltf.scene;
      model.name = `${name}_glb`;
      enableShadows(model, true, true);
      if (options.scale) model.scale.setScalar(options.scale);
      return model;
    } catch {
      // Silently fall back to procedural hardware mesh on 404 or parse error.
    }
  }

  return buildProceduralFallback(name, options);
}
