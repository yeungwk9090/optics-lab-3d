import * as THREE from 'three';
import { BENCH_CONSTANTS } from '../assetLoader.js';
import {
  createDashedLine,
  createLaserRay,
  createTextSprite,
  disposeObject3D,
  thinLensEquation,
} from '../utils/opticsMath.js';

// ─── Coordinate System & Uniform Metric Scale ────────────────────────
// Uniform world scale (1 cm = 0.50 world units in X, Y, and Z) guarantees
// that spherical arcs are exact circles, parabolic dishes are exact parabolas,
// and surface-normal reflection angles (θ_i = θ_r) are visually exact in both
// 3D perspective and 2D side orthographic views.
const AXIS_Y = BENCH_CONSTANTS.OPTICAL_AXIS_Y;
const VERTEX_X = 4.0; // Mirror vertex (Pole P) seated at x = +4.0 facing -X
const SCALE = 0.5;    // Uniform world units per cm

// Mirror-local cm bounds: X = 0 at Pole P, X < 0 in front (real), X > 0 behind (virtual)
const X_MIN_CM = -29.2; // world x = -10.6
const X_MAX_CM = 13.6;  // world x = +10.8
const Y_MIN_CM = -4.85; // world y = +0.175 (safely above bench top y = 0)
const Y_MAX_CM = 7.4;   // world y = +6.30
const REAL_BENCH_MAX_V = 27.5;
const VIRT_BENCH_MAX_V = 12.5;
const IMAGE_CLIP_Y_CM = 4.65; // keeps inverted image cleanly above rail (y >= 0.275)
const MAX_APERTURE_CM = 4.12; // world radius <= 2.06 (rim clears bench rail by 0.54 u)
const ABERRATION_FRACS = [-0.93, -0.63, -0.31, 0.31, 0.63, 0.93];
const ABERRATION_RAY_COLORS = [
  0xfb7185, // outer marginal (-)
  0xfbbf24, // mid zone (-)
  0x38bdf8, // inner paraxial (-)
  0x38bdf8, // inner paraxial (+)
  0xfbbf24, // mid zone (+)
  0xfb7185, // outer marginal (+)
];

const COLORS = Object.freeze({
  axis: 0x38bdf8,
  tangentPlane: 0x94a3b8,
  mirrorSilver: 0xdcf4ff,
  mirrorRim: 0x7dd3fc,
  mirrorBack: 0x162033,
  mirrorHatch: 0x64748b,
  concaveFocus: 0x7dd3fc,
  convexFocus: 0xc4b5fd,
  poleDot: 0xf1f5f9,
  object: 0xfb7185,
  objectTop: 0xfde047,
  realImage: 0xfb923c,
  virtualImage: 0xa78bfa,
  ray1: 0x38bdf8, // Parallel -> F (cyan)
  ray2: 0xfbbf24, // Pole P symmetric reflection (amber)
  ray3: 0x34d399, // Through F -> Parallel / C normal fallback (emerald)
  causticBar: 0xfb7185,
  exactFocus: 0xfde047,
  radiusSpoke: 0x64748b,
});

const ICON_SVG = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12.2 2.2C14.8 5.2 14.8 12.8 12.2 15.8" stroke-width="1.8" />
  <line x1="13.5" y1="4.4" x2="15.3" y2="3.2" stroke-opacity="0.5" stroke-width="1.1" />
  <line x1="14.2" y1="9" x2="16.0" y2="7.8" stroke-opacity="0.5" stroke-width="1.1" />
  <line x1="13.5" y1="13.6" x2="15.3" y2="12.4" stroke-opacity="0.5" stroke-width="1.1" />
  <line x1="2.0" y1="5.4" x2="13.3" y2="5.4" stroke-opacity="0.92" />
  <line x1="13.3" y1="5.4" x2="4.2" y2="12.1" stroke-opacity="0.92" />
  <circle cx="8.4" cy="9" r="1.15" fill="currentColor" stroke="none" />
  <line x1="1.8" y1="9" x2="14.0" y2="9" stroke-opacity="0.4" stroke-dasharray="1.5 1.5" />
</svg>`;

// ─── Scratch Vectors & Pure Math Helpers ─────────────────────────────
const _up = new THREE.Vector3(0, 1, 0);
const _tmpDir = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();

function clamp(val, lo, hi) {
  return Math.max(lo, Math.min(hi, val));
}

/**
 * Convert mirror-local cm coordinates (xCm = 0 at vertex P, xCm < 0 in front,
 * yCm = 0 on optical axis) to Three.js world coordinates.
 */
function toWorld(xCm, yCm, target = new THREE.Vector3()) {
  return target.set(VERTEX_X + xCm * SCALE, AXIS_Y + yCm * SCALE, 0);
}

/**
 * Compute mirror half-aperture radius in cm.
 * Capped at 0.70 * R = 1.40 * |f| so spherical marginal incidence stays < 45°
 * (ensuring reflected rays never bounce back into the mirror bowl).
 */
function computeApertureCm(fAbs) {
  return Math.min(MAX_APERTURE_CM, 0.7 * 2 * fAbs);
}

/**
 * Exact signed X-sag (in cm relative to vertex P at xCm = 0) at radial height rCm.
 * Concave (f > 0): curves toward -X (sag <= 0).
 * Convex  (f < 0): bulges toward -X, rim curves toward +X (sag >= 0).
 */
function surfaceSagCm(rCm, f, isParabolic) {
  if (isParabolic) {
    return -(rCm * rCm) / (4 * f);
  }
  const R = 2 * Math.abs(f);
  const rClamped = Math.min(Math.abs(rCm), R * 0.995);
  const mag = R - Math.sqrt(Math.max(1e-8, R * R - rClamped * rClamped));
  return f > 0 ? -mag : mag;
}

/**
 * Exact unit surface normal (nx, ny) in mirror-local cm XY plane, pointing INTO
 * the reflective front medium (-X side, opposing incoming +X rays).
 */
function surfaceNormalXY(yCm, f, isParabolic) {
  if (isParabolic) {
    // Surface: x + y^2 / (4f) = 0  =>  inward normal proportional to (-1, -y/(2f))
    const k = yCm / (2 * f);
    const inv = 1 / Math.hypot(1, k);
    return { nx: -inv, ny: -k * inv };
  }
  // Exact sphere of radius R = 2|f| centered at (-2f, 0)
  const R = 2 * Math.abs(f);
  const yClamped = clamp(yCm, -R * 0.995, R * 0.995);
  const nx = -Math.sqrt(Math.max(1e-8, R * R - yClamped * yClamped)) / R;
  const ny = -yClamped / (2 * f);
  return { nx, ny };
}

/**
 * Ray-box exit distance t >= 0 from (x0, y0) along unit direction (dx, dy).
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

function clampTargetToBox(x0, y0, tx, ty, minX, maxX, minY, maxY) {
  const dx = tx - x0;
  const dy = ty - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { x: x0, y: y0, clamped: false };
  const hit = clipRayToBox(x0, y0, dx / dist, dy / dist, minX, maxX, minY, maxY);
  if (!hit || hit.t >= dist) return { x: tx, y: ty, clamped: false };
  return { x: hit.x, y: hit.y, clamped: true };
}

/**
 * Curved mirror thin-paraxial solver (delegates exact algebra to opticsMath.thinLensEquation
 * and enriches mirror-specific classification labels).
 */
function solveCurvedMirror(f, u, ho) {
  const base = thinLensEquation(f, u, ho);
  const R = 2 * f;
  let caseLabel = base.caseLabel;
  let shortType = 'At ∞';
  let applicationHint = '';

  if (base.isAtInfinity) {
    caseLabel = 'Image at Infinity (u = f · Searchlight / Headlamp)';
    shortType = 'At ∞';
    applicationHint = 'Parallel beam (headlamp / searchlight)';
  } else if (f > 0) {
    if (u > 2 * f + 0.08) {
      caseLabel = 'Real, Inverted, Diminished (u > C)';
      shortType = 'Real, Inverted';
      applicationHint = 'Telescope primary / solar collector';
    } else if (Math.abs(u - 2 * f) <= 0.08) {
      caseLabel = 'Real, Inverted, Same Size (u = C = 2f)';
      shortType = 'Real, Inverted';
      applicationHint = 'Unit magnification at C';
    } else if (u > f) {
      caseLabel = 'Real, Inverted, Magnified (F < u < C)';
      shortType = 'Real, Inverted';
      applicationHint = 'Projector reflector';
    } else {
      caseLabel = 'Virtual, Upright, Magnified (Makeup / Dentist Mirror)';
      shortType = 'Virtual, Upright';
      applicationHint = 'Makeup / shaving / dentist mirror';
    }
  } else {
    caseLabel = 'Virtual, Upright, Diminished (Convex Wide-Field Mirror)';
    shortType = 'Virtual, Upright';
    applicationHint = 'Car rear-view / shop security mirror';
  }

  return {
    ...base,
    R,
    caseLabel,
    shortType,
    applicationHint,
  };
}

// ─── Procedural Hardware & 3D Optics Builders ────────────────────────
function createDirCone(color, radius = 0.075, height = 0.2) {
  const geom = new THREE.ConeGeometry(radius, height, 12);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  const cone = new THREE.Mesh(geom, mat);
  cone.renderOrder = 15;
  return cone;
}

function placeDirCone(cone, p1, p2, frac = 0.5, minLen = 0.65, opacity = 0.95) {
  _tmpDir.subVectors(p2, p1);
  const len = _tmpDir.length();
  if (len < minLen) {
    cone.visible = false;
    return;
  }
  cone.visible = true;
  cone.material.opacity = opacity;
  cone.position.copy(p1).addScaledVector(_tmpDir, frac);
  _tmpDir.normalize();
  cone.quaternion.setFromUnitVectors(_up, _tmpDir);
}

/**
 * Reusable anodized optical bench saddle post seated cleanly at y = 0.
 * Dynamically stretches its stainless inner rod to support either the mirror rim
 * or the movable glowing 'F' object carrier.
 */
function createBenchPost({ footWidth = 0.9, rodRadius = 0.1 } = {}) {
  const g = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.48, metalness: 0.7 });
  const holderMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.36, metalness: 0.82 });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.92 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a950, roughness: 0.28, metalness: 0.92 });

  const foot = new THREE.Mesh(new THREE.BoxGeometry(footWidth, 0.2, 1.82), baseMat);
  foot.position.y = 0.1;
  foot.castShadow = true;
  foot.receiveShadow = true;
  g.add(foot);

  const lipGeom = new THREE.BoxGeometry(footWidth, 0.22, 0.11);
  for (const sign of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeom, baseMat);
    lip.position.set(0, -0.02, sign * 0.96);
    g.add(lip);
  }

  const holder = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.23, 0.42, 16), holderMat);
  holder.position.y = 0.2 + 0.21;
  holder.castShadow = true;
  g.add(holder);

  const screwShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 10), brassMat);
  screwShaft.rotation.x = Math.PI / 2;
  screwShaft.position.set(0, 0.42, 0.23);
  g.add(screwShaft);

  const screwKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), brassMat);
  screwKnob.rotation.x = Math.PI / 2;
  screwKnob.position.set(0, 0.42, 0.35);
  g.add(screwKnob);

  // Unit-height inner stainless rod stretched vertically to target topHeight
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(rodRadius, rodRadius, 1.0, 16), rodMat);
  rod.castShadow = true;
  g.add(rod);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(rodRadius * 1.65, rodRadius * 1.4, 0.12, 16), holderMat);
  g.add(collar);

  g.setTopHeight = (topY) => {
    const h = Math.max(0.24, topY);
    const holderH = clamp(h * 0.52, 0.22, 0.82);
    holder.scale.set(1, holderH / 0.42, 1);
    holder.position.y = 0.2 + holderH * 0.5;
    screwShaft.position.y = 0.2 + holderH * 0.65;
    screwKnob.position.y = 0.2 + holderH * 0.65;

    const rodLen = Math.max(0.12, h - 0.2);
    rod.scale.set(1, rodLen, 1);
    rod.position.y = 0.2 + rodLen * 0.5;
    collar.position.y = h - 0.03;
  };

  return g;
}

/**
 * Sculpted 3D Curved Mirror Dish (LatheGeometry) with glossy silver-cyan
 * reflective front, thick dark anodized backing shell, luminous 2D meridian profile,
 * textbook rear backing hatch marks, and bench pedestal post seated at y = 0.
 */
function createCurvedMirrorAssembly() {
  const assembly = new THREE.Group();
  assembly.name = 'curvedMirrorAssembly';

  const dishGroup = new THREE.Group();
  dishGroup.position.set(VERTEX_X, AXIS_Y, 0);
  assembly.add(dishGroup);

  const frontMat = new THREE.MeshPhysicalMaterial({
    color: COLORS.mirrorSilver,
    metalness: 0.93,
    roughness: 0.055,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.55,
    side: THREE.DoubleSide,
  });

  const backMat = new THREE.MeshStandardMaterial({
    color: COLORS.mirrorBack,
    metalness: 0.78,
    roughness: 0.36,
    side: THREE.DoubleSide,
  });

  const bezelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.85,
    roughness: 0.25,
  });

  const rimGlowMat = new THREE.MeshBasicMaterial({
    color: COLORS.mirrorRim,
    transparent: true,
    opacity: 0.9,
    toneMapped: false,
  });

  const meridianMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    toneMapped: false,
  });

  const hatchMat = new THREE.LineBasicMaterial({
    color: COLORS.mirrorHatch,
    transparent: true,
    opacity: 0.72,
  });

  const frontMesh = new THREE.Mesh(new THREE.BufferGeometry(), frontMat);
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = true;
  frontMesh.renderOrder = 6;

  const backMesh = new THREE.Mesh(new THREE.BufferGeometry(), backMat);
  backMesh.castShadow = true;
  backMesh.receiveShadow = true;
  backMesh.renderOrder = 5;

  const bezelRing = new THREE.Mesh(new THREE.BufferGeometry(), bezelMat);
  bezelRing.rotation.y = Math.PI / 2;
  bezelRing.renderOrder = 7;

  const rimGlowRing = new THREE.Mesh(new THREE.BufferGeometry(), rimGlowMat);
  rimGlowRing.rotation.y = Math.PI / 2;
  rimGlowRing.renderOrder = 10;

  const meridianTube = new THREE.Mesh(new THREE.BufferGeometry(), meridianMat);
  meridianTube.renderOrder = 11;

  const hatchLines = new THREE.LineSegments(new THREE.BufferGeometry(), hatchMat);
  hatchLines.renderOrder = 9;

  dishGroup.add(backMesh, frontMesh, bezelRing, rimGlowRing, meridianTube, hatchLines);

  // Anodized optical bench pedestal post supporting bottom bezel of mirror dish
  const post = createBenchPost({ footWidth: 0.96, rodRadius: 0.115 });
  assembly.add(post);

  let lastKey = '';

  assembly.rebuild = (f, isParabolic) => {
    const fAbs = Math.abs(f);
    const apCm = computeApertureCm(fAbs);
    const key = `${f.toFixed(3)}|${isParabolic ? 'P' : 'S'}`;
    if (key === lastKey) return { apCm, sagRimCm: surfaceSagCm(apCm, f, isParabolic) };
    lastKey = key;

    const apW = apCm * SCALE;
    const radSegs = 40;
    const latheSegs = 64;
    const backThick = 0.2;

    // 1. Exact Reflective Front Dish LatheGeometry (rotateZ(-PI/2) maps Lathe +Y -> World +X)
    const frontPts = [];
    for (let i = 0; i <= radSegs; i += 1) {
      const rW = i === 0 ? 0.0005 : (i / radSegs) * apW;
      const sW = surfaceSagCm(rW / SCALE, f, isParabolic) * SCALE;
      frontPts.push(new THREE.Vector2(rW, sW));
    }
    const nextFrontGeom = new THREE.LatheGeometry(frontPts, latheSegs);
    nextFrontGeom.rotateZ(-Math.PI / 2);
    nextFrontGeom.computeVertexNormals();
    frontMesh.geometry.dispose();
    frontMesh.geometry = nextFrontGeom;

    // 2. Dark Anodized Backing Shell LatheGeometry (+X behind front dish)
    const sRimW = surfaceSagCm(apCm, f, isParabolic) * SCALE;
    const backPts = [
      new THREE.Vector2(apW + 0.04, sRimW - 0.015),
      new THREE.Vector2(apW + 0.095, sRimW + 0.02),
      new THREE.Vector2(apW + 0.095, sRimW + backThick),
    ];
    for (let i = radSegs; i >= 0; i -= 1) {
      const rW = i === 0 ? 0.0005 : (i / radSegs) * apW;
      const sW = surfaceSagCm(rW / SCALE, f, isParabolic) * SCALE;
      // Add subtle machined rear hub near center (rW < 0.42)
      const hubBump = rW < 0.42 ? 0.12 * Math.cos((rW / 0.42) * (Math.PI / 2)) : 0;
      backPts.push(new THREE.Vector2(rW, sW + backThick + hubBump));
    }
    const nextBackGeom = new THREE.LatheGeometry(backPts, latheSegs);
    nextBackGeom.rotateZ(-Math.PI / 2);
    nextBackGeom.computeVertexNormals();
    backMesh.geometry.dispose();
    backMesh.geometry = nextBackGeom;

    // 3. Machined Outer Bezel & Glowing Cyan Rim Torus
    const nextBezelGeom = new THREE.TorusGeometry(apW + 0.055, 0.052, 14, 64);
    bezelRing.geometry.dispose();
    bezelRing.geometry = nextBezelGeom;
    bezelRing.position.set(sRimW + 0.03, 0, 0);

    const nextRimGlowGeom = new THREE.TorusGeometry(apW, 0.022, 10, 64);
    rimGlowRing.geometry.dispose();
    rimGlowRing.geometry = nextRimGlowGeom;
    rimGlowRing.position.set(sRimW - 0.004, 0, 0);
    rimGlowMat.color.set(f > 0 ? COLORS.mirrorRim : 0xc4b5fd);

    // 4. Crisp Glowing Meridian Curve on the z = 0 slice (razor-sharp in 2D Side View!)
    const curvePts = [];
    const curveSegs = 48;
    for (let i = 0; i <= curveSegs; i += 1) {
      const yW = -apW + (2 * apW * i) / curveSegs;
      const sW = surfaceSagCm(Math.abs(yW) / SCALE, f, isParabolic) * SCALE;
      curvePts.push(new THREE.Vector3(sW - 0.008, yW, 0));
    }
    const curve = new THREE.CatmullRomCurve3(curvePts);
    const nextMeridianGeom = new THREE.TubeGeometry(curve, 52, 0.028, 8, false);
    meridianTube.geometry.dispose();
    meridianTube.geometry = nextMeridianGeom;
    meridianMat.color.set(f > 0 ? 0xe0f2fe : 0xede9fe);

    // 5. Textbook Mirror Rear Hatching Ticks along z = 0 backing edge
    const hatchPts = [];
    const numTicks = 15;
    for (let i = 0; i <= numTicks; i += 1) {
      const yW = -apW * 0.94 + (2 * apW * 0.94 * i) / numTicks;
      const sW = surfaceSagCm(Math.abs(yW) / SCALE, f, isParabolic) * SCALE;
      const xStart = sW + backThick + 0.015;
      hatchPts.push(
        new THREE.Vector3(xStart, yW, 0),
        new THREE.Vector3(xStart + 0.2, yW - 0.14, 0)
      );
    }
    const nextHatchGeom = new THREE.BufferGeometry().setFromPoints(hatchPts);
    hatchLines.geometry.dispose();
    hatchLines.geometry = nextHatchGeom;

    // 6. Seat Bench Pedestal Post directly beneath lower rim anodized bezel
    const rimBottomY = AXIS_Y - apW - 0.055;
    post.position.set(VERTEX_X + sRimW + 0.09, 0, 0);
    post.setTopHeight(rimBottomY);

    return { apCm, sagRimCm: sRimW / SCALE };
  };

  return assembly;
}

/**
 * Illuminated 3D letter 'F' in the YZ plane (parallel to mirror vertex).
 * Uses explicit rotation.x = Math.PI for inverted real images (true 180° inversion
 * in both Y and Z with clean outward normals) and rotation.x = 0 for upright virtual images.
 */
function createGlowingLetterF(
  color,
  { isVirtual = false, topHighlight = COLORS.objectTop, showSlideFrame = false, showStand = false } = {}
) {
  const outer = new THREE.Group();
  const glyph = new THREE.Group();
  outer.add(glyph);

  const coreMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.36 : 0.96,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isVirtual ? 0.12 : 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const tipMat = new THREE.MeshBasicMaterial({
    color: topHighlight,
    transparent: true,
    opacity: isVirtual ? 0.72 : 1.0,
    depthWrite: !isVirtual,
    toneMapped: false,
  });

  const outlineMat = isVirtual
    ? new THREE.LineBasicMaterial({
        color: 0xddd6fe,
        transparent: true,
        opacity: 0.88,
      })
    : null;

  // Bars extend toward -Z so viewed from the mirror (+X facing -X), 'F' reads upright & left-to-right
  const stemSpec = [0.0, 0.5, 0.155, 1.0];
  const topBarSpec = [-0.25, 0.922, 0.65, 0.156];
  const midBarSpec = [-0.18, 0.51, 0.51, 0.138];
  const depthX = isVirtual ? 0.065 : 0.095;

  for (const [cz, cy, wz, hy] of [stemSpec, topBarSpec, midBarSpec]) {
    const geom = new THREE.BoxGeometry(depthX, hy, wz);
    const bar = new THREE.Mesh(geom, coreMat);
    bar.position.set(0, cy, cz);
    bar.renderOrder = isVirtual ? 11 : 13;
    glyph.add(bar);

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

  // Bright top accent strip + beacon sphere so inversion is unmistakable
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(depthX + 0.025, 0.052, 0.66), tipMat);
  topCap.position.set(0, 1.0, -0.25);
  topCap.renderOrder = 14;
  glyph.add(topCap);

  const cornerDot = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 12), tipMat);
  cornerDot.position.set(0, 1.0, 0);
  cornerDot.renderOrder = 15;
  glyph.add(cornerDot);

  // Subtle YZ-plane glass slide frame for the real 'F' object
  let slideGlass = null;
  let slideTopRail = null;
  let slideBotRail = null;
  let slideFrontRail = null;
  let slideBackRail = null;
  if (showSlideFrame) {
    const slideFrame = new THREE.Group();
    slideGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 1, 1),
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
      opacity: 0.65,
      toneMapped: false,
    });
    const railUnit = new THREE.BoxGeometry(0.04, 1, 1);
    slideTopRail = new THREE.Mesh(railUnit, railMat);
    slideBotRail = new THREE.Mesh(railUnit, railMat);
    slideFrontRail = new THREE.Mesh(railUnit, railMat);
    slideBackRail = new THREE.Mesh(railUnit, railMat);
    for (const r of [slideTopRail, slideBotRail, slideFrontRail, slideBackRail]) {
      r.renderOrder = 11;
      slideFrame.add(r);
    }
    outer.add(slideFrame);
  }

  // Optional bench sliding carrier stand seated at y = 0 (real object 'F')
  let carrierPost = null;
  if (showStand) {
    carrierPost = createBenchPost({ footWidth: 0.68, rodRadius: 0.08 });
    carrierPost.setTopHeight(AXIS_Y - 0.13);
    outer.add(carrierPost);
  }

  // Base collar seated on optical axis
  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.022, 10, 24),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: isVirtual ? 0.65 : 0.92,
      toneMapped: false,
    })
  );
  baseRing.rotation.y = Math.PI / 2;
  baseRing.renderOrder = 13;
  outer.add(baseRing);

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

  outer.setF = (xCm, heightCm, { clipped = false } = {}) => {
    const absHWorld = Math.abs(heightCm) * SCALE;
    if (absHWorld < 0.04) {
      outer.visible = false;
      return;
    }
    outer.visible = true;
    const xW = VERTEX_X + xCm * SCALE;
    const isInverted = heightCm < 0;

    baseRing.position.set(xW, AXIS_Y, 0);
    glyph.position.set(xW, AXIS_Y, 0);

    const sz = clamp(absHWorld, 0.32, 2.4);
    glyph.rotation.set(isInverted ? Math.PI : 0, 0, 0);
    glyph.scale.set(1, absHWorld, sz);

    if (carrierPost) {
      carrierPost.position.set(xW, 0, 0);
    }

    if (slideGlass) {
      const padTop = 0.13;
      const padBot = 0.11;
      const padZ = 0.13;
      const railT = 0.026;

      const yMin = -padBot;
      const yMax = absHWorld + padTop;
      const zMin = -0.575 * sz - padZ;
      const zMax = 0.078 * sz + padZ;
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

    topCap.visible = !clipped;
    cornerDot.visible = !clipped;

    if (dashedGuide) {
      _tmpA.set(xW, AXIS_Y, 0);
      _tmpB.set(xW, AXIS_Y + heightCm * SCALE, 0);
      dashedGuide.setEndpoints(_tmpA, _tmpB);
    }
  };

  return outer;
}

function createFocusMarker(color, { isDouble = false, radius = null } = {}) {
  const group = new THREE.Group();
  const r = radius ?? (isDouble ? 0.08 : 0.105);
  const sphereMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.82 : 0.98,
    toneMapped: false,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 16), sphereMat);
  sphere.renderOrder = 15;

  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.22 : 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(r * 2.15, 14, 14), haloMat);
  halo.renderOrder = 14;

  const tickMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: isDouble ? 0.62 : 0.88,
  });
  const tick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, isDouble ? 0.32 : 0.44, 8),
    tickMat
  );
  tick.renderOrder = 13;

  group.add(halo, sphere, tick);
  group.setColor = (hex) => {
    sphereMat.color.set(hex);
    haloMat.color.set(hex);
    tickMat.color.set(hex);
  };
  return group;
}

function setDynamicSpriteText(sprite, text, options = {}) {
  if (sprite.userData.lastText === text && sprite.userData.lastColor === options.color) return;
  sprite.userData.lastText = text;
  sprite.userData.lastColor = options.color;

  const {
    fontSize = 28,
    color = '#fde68a',
    bg = 'rgba(15, 23, 42, 0.88)',
    borderColor = 'rgba(251, 191, 36, 0.48)',
    paddingX = 13,
    paddingY = 7,
    scale = 0.0092,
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

// ─── 2D Reflected 'F' Mirror Preview Canvas ──────────────────────────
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
  const stemW = heightPx * 0.175;
  const topW = heightPx * 0.65;
  const midW = heightPx * 0.5;
  const barH = heightPx * 0.158;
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

function drawMirrorPreviewCanvas(ctx, w, h, info) {
  const { isConcave, isParabolic, isAtInfinity, isReal, M, hi, ho, maxAberrationCm } = info;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Studio backdrop
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 8, w * 0.5, h * 0.5, Math.max(w, h) * 0.68);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.7, '#060a14');
  bg.addColorStop(1, '#02040a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.52;
  const cy = h * 0.5;
  const mirrorR = Math.min(w, h) * 0.41;

  // Draw realistic circular curved-mirror frame for virtual views or matte screen for real image
  ctx.save();
  if (!isReal) {
    // Metallic curved mirror disc
    ctx.beginPath();
    ctx.arc(cx, cy, mirrorR, 0, Math.PI * 2);
    const mirrorGrad = ctx.createRadialGradient(
      cx - mirrorR * 0.25,
      cy - mirrorR * 0.25,
      6,
      cx,
      cy,
      mirrorR
    );
    mirrorGrad.addColorStop(0, isConcave ? '#1d2d44' : '#1b2640');
    mirrorGrad.addColorStop(0.75, '#0b1324');
    mirrorGrad.addColorStop(1, '#070d1b');
    ctx.fillStyle = mirrorGrad;
    ctx.fill();

    ctx.clip();

    // Subtle curved grid lines hinting wide-angle convex bulge or concave cup
    ctx.strokeStyle = isConcave ? 'rgba(125, 211, 252, 0.13)' : 'rgba(196, 181, 253, 0.16)';
    ctx.lineWidth = 1;
    const bow = isConcave ? -7 : 12;
    for (let i = -2; i <= 2; i += 1) {
      const off = i * (mirrorR * 0.36);
      ctx.beginPath();
      ctx.moveTo(cx + off, cy - mirrorR);
      ctx.quadraticCurveTo(cx + off * (1 + bow / 55), cy, cx + off, cy + mirrorR);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - mirrorR, cy + off);
      ctx.quadraticCurveTo(cx, cy + off * (1 + bow / 55), cx + mirrorR, cy + off);
      ctx.stroke();
    }
  } else {
    // Dark-room projection screen grid for real reflected image
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.11)';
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
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw the reflected 'F' image
  if (isAtInfinity) {
    ctx.save();
    ctx.translate(cx, cy);
    if ('filter' in ctx) ctx.filter = 'blur(8px)';
    drawLetterF2D(ctx, 56, {
      fill: 'rgba(253, 224, 71, 0.48)',
      glow: 'rgba(251, 191, 36, 0.65)',
      tip: 'rgba(254, 240, 138, 0.6)',
      shadowBlur: 22,
    });
    ctx.restore();
  } else {
    const refPx = 42 * (ho / 1.6);
    const imgPxRaw = refPx * Math.abs(M);
    const imgPx = clamp(imgPxRaw, 12, 128);
    const isCropped = imgPxRaw > 128;

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle spherical aberration edge softness when Spherical mode has noticeable Δf
    const aberrBlur = !isParabolic && maxAberrationCm > 0.35 ? clamp((maxAberrationCm - 0.3) * 1.1, 0, 1.5) : 0;
    if (aberrBlur > 0.1 && 'filter' in ctx) {
      ctx.filter = `blur(${aberrBlur.toFixed(1)}px)`;
    }

    if (isReal) {
      // Real reflected image on screen: 180° inverted
      ctx.scale(-1, -1);
      drawLetterF2D(ctx, imgPx, {
        fill: 'rgba(251, 146, 60, 0.94)',
        glow: 'rgba(251, 146, 60, 0.82)',
        tip: '#fde047',
        shadowBlur: 14,
      });
    } else {
      // Virtual mirror image: Upright & Laterally Inverted (flipped left-right!)
      ctx.scale(-1, 1);
      const fillCol = isConcave ? 'rgba(125, 211, 252, 0.56)' : 'rgba(167, 139, 250, 0.54)';
      const strokeCol = isConcave ? 'rgba(186, 230, 253, 0.92)' : 'rgba(221, 214, 254, 0.92)';
      drawLetterF2D(ctx, imgPx, {
        fill: fillCol,
        glow: isConcave ? 'rgba(56, 189, 248, 0.72)' : 'rgba(167, 139, 250, 0.72)',
        tip: '#fef08a',
        stroke: strokeCol,
        dash: [4, 3],
        shadowBlur: 12,
      });
    }
    ctx.restore();

    if (isCropped) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.85)';
      ctx.font = "600 9px 'JetBrains Mono', monospace";
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('MAG > frame', w - 8, 8);
    }
  }
  ctx.restore();

  // Metallic mirror bezel ring overlay for virtual views
  if (!isReal) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, mirrorR, 0, Math.PI * 2);
    ctx.strokeStyle = isConcave ? 'rgba(125, 211, 252, 0.75)' : 'rgba(196, 181, 253, 0.75)';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Subtle specular glass glint arc
    ctx.beginPath();
    ctx.arc(cx, cy, mirrorR - 4, -Math.PI * 0.78, -Math.PI * 0.42);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // Miniature 'Obj F' reference in top-left corner for instant orientation & scale comparison
  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.strokeStyle = 'rgba(251, 113, 133, 0.48)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(7, 7, 46, 42, 6);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(30, 23);
  drawLetterF2D(ctx, 19, {
    fill: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.65)',
    tip: '#fde047',
    shadowBlur: 5,
  });
  ctx.restore();

  ctx.fillStyle = '#fecdd3';
  ctx.font = "600 8.5px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Obj F', 30, 46);
  ctx.restore();

  // Bottom-left orientation badge
  ctx.save();
  const badgeText = isAtInfinity
    ? 'Parallel (u ≈ f)'
    : isReal
      ? 'Inverted Real'
      : isConcave
        ? 'Upright · Magnified'
        : 'Upright · Wide-Field';
  const badgeColor = isAtInfinity ? '#fde68a' : isReal ? '#fed7aa' : isConcave ? '#bae6fd' : '#ddd6fe';
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  const tw = ctx.measureText(badgeText).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(7, h - 22, tw + 12, 16, 4);
  ctx.fill();
  ctx.fillStyle = badgeColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 13, h - 14);
  ctx.restore();

  // Bottom-right magnification readout
  ctx.save();
  const mText = isAtInfinity ? 'M = ∞' : `M = ${M > 0 ? '+' : ''}${M.toFixed(2)}×`;
  ctx.font = "600 9px 'JetBrains Mono', monospace";
  const mw = ctx.measureText(mText).width;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.beginPath();
  ctx.roundRect(w - mw - 18, h - 22, mw + 11, 16, 4);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(mText, w - 12, h - 14);
  ctx.restore();

  ctx.restore();
}

// ─── Module State ────────────────────────────────────────────────────
let state = null;

export default {
  id: 'curvedMirrors',
  title: 'Curved Mirrors & Aberration',
  shortTitle: 'Curved Mirrors',
  formulaPreview: '1/f = 1/u + 1/v',
  description:
    'Interactive 3D ray-tracing workbench for concave and convex spherical vs parabolic mirrors, demonstrating real/virtual image formation, magnification, and exact geometric spherical aberration.',
  iconSvg: ICON_SVG,
  cameraPreset: {
    pos3D: [-2.6, 5.2, 15.8],
    target3D: [0.8, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
    view2D: 'side',
    orthoHeight: 11.4,
    target2D: [0.8, BENCH_CONSTANTS.OPTICAL_AXIS_Y, 0],
  },
  defaultParams: {
    mirrorType: 'concave',
    profileMode: 'spherical',
    focalLength: 4.5,
    u: 11.0,
    ho: 1.6,
    showAberrationRays: false,
  },
  controls: [
    {
      key: 'mirrorType',
      type: 'segmented',
      label: 'Mirror Type',
      options: [
        { label: 'Concave (f > 0)', value: 'concave' },
        { label: 'Convex (f < 0)', value: 'convex' },
      ],
    },
    {
      key: 'profileMode',
      type: 'segmented',
      label: 'Mirror Profile',
      options: [
        { label: 'Spherical (Aberration)', value: 'spherical' },
        { label: 'Parabolic (Exact)', value: 'parabolic' },
      ],
    },
    {
      key: 'focalLength',
      type: 'range',
      label: 'Focal length |f|',
      min: 2.0,
      max: 9.0,
      step: 0.2,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'u',
      type: 'range',
      label: 'Object distance u',
      min: 1.0,
      max: 22.0,
      step: 0.2,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'ho',
      type: 'range',
      label: 'Object height h₀',
      min: 0.6,
      max: 2.8,
      step: 0.1,
      unit: 'cm',
      decimals: 1,
    },
    {
      key: 'showAberrationRays',
      type: 'toggle',
      label: 'Show Wide Parallel Aberration Beam',
      hint: 'Compare marginal vs paraxial parallel rays on spherical vs parabolic surface',
    },
  ],

  async init(scene, ui) {
    const root = new THREE.Group();
    root.name = 'curvedMirrorsRoot';
    scene.add(root);

    // 1. Glowing optical axis spanning bench & virtual space
    const axisCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 22.0, 12),
      new THREE.MeshBasicMaterial({
        color: COLORS.axis,
        transparent: true,
        opacity: 0.72,
        toneMapped: false,
      })
    );
    axisCore.rotation.z = Math.PI / 2;
    axisCore.position.set(0.2, AXIS_Y, 0);
    axisCore.renderOrder = 8;
    root.add(axisCore);

    const axisHalo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.068, 22.0, 12),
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
    axisHalo.position.set(0.2, AXIS_Y, 0);
    axisHalo.renderOrder = 7;
    root.add(axisHalo);

    // Subtle cm distance ticks measured from Pole P (every 5 cm)
    const tickGeom = new THREE.CylinderGeometry(0.011, 0.011, 0.16, 6);
    const tickMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.55,
    });
    for (let cm = -25; cm <= 10; cm += 5) {
      if (cm === 0) continue;
      const tick = new THREE.Mesh(tickGeom, tickMat);
      tick.position.set(VERTEX_X + cm * SCALE, AXIS_Y, 0);
      tick.renderOrder = 8;
      root.add(tick);
    }

    // Vertical paraxial tangent line through Pole P (x = VERTEX_X)
    const tangentPlane = createDashedLine(
      new THREE.Vector3(VERTEX_X, 0.35, 0),
      new THREE.Vector3(VERTEX_X, 5.2, 0),
      COLORS.tangentPlane,
      0.18,
      0.14,
      0.46
    );
    tangentPlane.renderOrder = 8;
    root.add(tangentPlane);

    // Subtle radius-of-curvature spoke (C -> upper rim) shown in Spherical mode
    const radiusSpoke = createDashedLine(
      new THREE.Vector3(0, AXIS_Y, 0),
      new THREE.Vector3(VERTEX_X, AXIS_Y + 1, 0),
      COLORS.radiusSpoke,
      0.16,
      0.14,
      0.45
    );
    radiusSpoke.renderOrder = 8;
    root.add(radiusSpoke);

    const labelR = createTextSprite('R = 2f', {
      fontSize: 22,
      color: '#cbd5e1',
      bg: 'rgba(15, 23, 42, 0.78)',
      borderColor: 'rgba(148, 163, 184, 0.35)',
      paddingX: 9,
      paddingY: 4,
      scale: 0.008,
    });
    root.add(labelR);

    // 2. Sculpted 3D Curved Mirror Assembly (dish + backing + pedestal)
    const mirrorAssembly = createCurvedMirrorAssembly();
    root.add(mirrorAssembly);

    // 3. Axis Markers & Labels (P, F, C = 2F)
    const markerP = createFocusMarker(COLORS.poleDot, { radius: 0.078 });
    markerP.position.set(VERTEX_X, AXIS_Y, 0);
    const markerF = createFocusMarker(COLORS.concaveFocus, { isDouble: false });
    const markerC = createFocusMarker(COLORS.concaveFocus, { isDouble: true });
    root.add(markerP, markerF, markerC);

    const labelP = createTextSprite('P', {
      fontSize: 26,
      color: '#f1f5f9',
      borderColor: 'rgba(226, 232, 240, 0.5)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0086,
    });
    const labelF = createTextSprite('F', {
      fontSize: 26,
      color: '#bae6fd',
      borderColor: 'rgba(125, 211, 252, 0.55)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0088,
    });
    const labelC = createTextSprite('C = 2F', {
      fontSize: 24,
      color: '#bae6fd',
      borderColor: 'rgba(125, 211, 252, 0.42)',
      paddingX: 10,
      paddingY: 5,
      scale: 0.0085,
    });
    root.add(labelP, labelF, labelC);

    // 4. Glowing 'F' Object, Real Image, and Virtual Image
    const objectF = createGlowingLetterF(COLORS.object, {
      isVirtual: false,
      topHighlight: COLORS.objectTop,
      showSlideFrame: true,
      showStand: true,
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

    // Generous invisible raycast drag target attached to 'F' object for getDragHandles()
    const objectDragMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.0, 1.1),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    objectDragMesh.name = 'dragHandle_object';
    objectDragMesh.userData.dragId = 'object';
    root.add(objectDragMesh);

    const labelObj = createTextSprite('Object F', {
      fontSize: 24,
      color: '#fecdd3',
      bg: 'rgba(40, 10, 22, 0.84)',
      borderColor: 'rgba(251, 113, 133, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0084,
    });
    const labelRealImg = createTextSprite('Real Image', {
      fontSize: 24,
      color: '#fed7aa',
      bg: 'rgba(42, 18, 6, 0.84)',
      borderColor: 'rgba(251, 146, 60, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0084,
    });
    const labelVirtualImg = createTextSprite('Virtual Image', {
      fontSize: 24,
      color: '#ddd6fe',
      bg: 'rgba(24, 14, 48, 0.86)',
      borderColor: 'rgba(167, 139, 250, 0.55)',
      paddingX: 11,
      paddingY: 5,
      scale: 0.0084,
    });
    const dynamicStatusSprite = createTextSprite(' ', {
      fontSize: 25,
      color: '#fde68a',
      bg: 'rgba(30, 22, 8, 0.9)',
      borderColor: 'rgba(251, 191, 36, 0.55)',
      paddingX: 12,
      paddingY: 6,
      scale: 0.0086,
    });
    dynamicStatusSprite.visible = false;
    root.add(labelObj, labelRealImg, labelVirtualImg, dynamicStatusSprite);

    // Image tip convergence glow
    const convergeDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.082, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false })
    );
    convergeDot.renderOrder = 16;
    const convergeHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 14, 14),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    convergeHalo.renderOrder = 15;
    const convergeGroup = new THREE.Group();
    convergeGroup.add(convergeHalo, convergeDot);
    root.add(convergeGroup);

    // 5. Three Principal Rays (incident + reflected + virtual dashed extensions + direction cones)
    const ray1In = createLaserRay(COLORS.ray1, 0.026, 0.066);
    const ray1Out = createLaserRay(COLORS.ray1, 0.026, 0.066);
    const ray2In = createLaserRay(COLORS.ray2, 0.026, 0.066);
    const ray2Out = createLaserRay(COLORS.ray2, 0.026, 0.066);
    const ray3In = createLaserRay(COLORS.ray3, 0.026, 0.066);
    const ray3Out = createLaserRay(COLORS.ray3, 0.026, 0.066);
    for (const r of [ray1In, ray1Out, ray2In, ray2Out, ray3In, ray3Out]) {
      r.userData.core.renderOrder = 12;
      r.userData.halo.renderOrder = 11;
      root.add(r);
    }

    const dummyA = new THREE.Vector3(0, 0, 0);
    const dummyB = new THREE.Vector3(1, 0, 0);
    const ray1Virt = createDashedLine(dummyA, dummyB, COLORS.ray1, 0.2, 0.14, 0.88);
    const ray2Virt = createDashedLine(dummyA, dummyB, COLORS.ray2, 0.2, 0.14, 0.88);
    const ray3Virt = createDashedLine(dummyA, dummyB, COLORS.ray3, 0.2, 0.14, 0.88);
    const ray3Aux = createDashedLine(dummyA, dummyB, COLORS.ray3, 0.16, 0.14, 0.65);
    for (const d of [ray1Virt, ray2Virt, ray3Virt, ray3Aux]) {
      d.renderOrder = 10;
      d.visible = false;
      root.add(d);
    }

    const cone1In = createDirCone(COLORS.ray1);
    const cone1Out = createDirCone(COLORS.ray1);
    const cone2In = createDirCone(COLORS.ray2);
    const cone2Out = createDirCone(COLORS.ray2);
    const cone3In = createDirCone(COLORS.ray3);
    const cone3Out = createDirCone(COLORS.ray3);
    root.add(cone1In, cone1Out, cone2In, cone2Out, cone3In, cone3Out);

    // 6. Wide Parallel Aberration Beam Pool (6 rays reflecting off EXACT curved surface normals)
    const aberrationGroup = new THREE.Group();
    aberrationGroup.visible = false;
    root.add(aberrationGroup);

    const aberrRays = ABERRATION_FRACS.map((_, idx) => {
      const col = ABERRATION_RAY_COLORS[idx];
      const inc = createLaserRay(col, 0.022, 0.056);
      const ref = createLaserRay(col, 0.022, 0.056);
      const virt = createDashedLine(dummyA, dummyB, col, 0.18, 0.12, 0.82);
      const coneIn = createDirCone(col, 0.06, 0.16);
      const coneOut = createDirCone(col, 0.06, 0.16);
      const hitSpark = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
      );
      inc.userData.core.renderOrder = 13;
      ref.userData.core.renderOrder = 13;
      virt.renderOrder = 11;
      hitSpark.renderOrder = 16;
      aberrationGroup.add(inc, ref, virt, coneIn, coneOut, hitSpark);
      return { inc, ref, virt, coneIn, coneOut, hitSpark, color: col };
    });

    // 3 optical-axis crossing beads (one per symmetric ray pair: outer, mid, inner)
    const pairColors = [0xfb7185, 0xfbbf24, 0x38bdf8];
    const causticDots = pairColors.map((col) => {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.074, 14, 14),
        new THREE.MeshBasicMaterial({ color: col, toneMapped: false })
      );
      dot.renderOrder = 17;
      aberrationGroup.add(dot);
      return dot;
    });

    // Sharp Parabolic Focus Halo (pulses cleanly when Δf === 0)
    const sharpFocusHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 16, 16),
      new THREE.MeshBasicMaterial({
        color: COLORS.exactFocus,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      })
    );
    sharpFocusHalo.renderOrder = 16;
    aberrationGroup.add(sharpFocusHalo);

    // Caustic longitudinal spherical aberration bar (connecting marginal crossing to F)
    const causticBar = createLaserRay(COLORS.causticBar, 0.036, 0.095);
    causticBar.userData.core.renderOrder = 16;
    aberrationGroup.add(causticBar);

    const aberrBadgeSprite = createTextSprite(' ', {
      fontSize: 24,
      color: '#fecdd3',
      bg: 'rgba(38, 12, 22, 0.9)',
      borderColor: 'rgba(251, 113, 133, 0.6)',
      paddingX: 12,
      paddingY: 6,
      scale: 0.0086,
    });
    aberrationGroup.add(aberrBadgeSprite);

    state = {
      root,
      ui,
      mirrorAssembly,
      tangentPlane,
      radiusSpoke,
      labelR,
      markerP,
      markerF,
      markerC,
      labelP,
      labelF,
      labelC,
      objectF,
      realImageF,
      virtualImageF,
      objectDragMesh,
      labelObj,
      labelRealImg,
      labelVirtualImg,
      dynamicStatusSprite,
      convergeGroup,
      convergeDot,
      convergeHalo,
      ray1In,
      ray1Out,
      ray2In,
      ray2Out,
      ray3In,
      ray3Out,
      ray1Virt,
      ray2Virt,
      ray3Virt,
      ray3Aux,
      cone1In,
      cone1Out,
      cone2In,
      cone2Out,
      cone3In,
      cone3Out,
      aberrationGroup,
      aberrRays,
      causticDots,
      sharpFocusHalo,
      causticBar,
      aberrBadgeSprite,
      lastParams: null,
    };
  },

  update(params) {
    if (!state) return;

    const isConcave = params.mirrorType !== 'convex';
    const isParabolic = params.profileMode === 'parabolic';
    const fAbs = clamp(Number(params.focalLength) || 4.5, 2.0, 9.0);
    const f = isConcave ? fAbs : -fAbs;
    const u = clamp(Number(params.u) || 11.0, 1.0, 22.0);
    const ho = clamp(Number(params.ho) || 1.6, 0.6, 2.8);
    const showAberration = Boolean(params.showAberrationRays);

    state.lastParams = { isConcave, isParabolic, fAbs, f, u, ho, showAberration };

    // 1. Rebuild exact 3D curved mirror dish & pedestal (cached on f + profile)
    const { apCm, sagRimCm } = state.mirrorAssembly.rebuild(f, isParabolic);
    const apW = apCm * SCALE;

    // 2. Solve thin-mirror paraxial equation
    const res = solveCurvedMirror(f, u, ho);
    const { R, v, M, hi, isAtInfinity, isReal, isVirtual, caseLabel, shortType } = res;

    // 3. Position P, F, C = 2F markers & labels cleanly
    const focusColor = isConcave ? COLORS.concaveFocus : COLORS.convexFocus;
    state.markerF.setColor(focusColor);
    state.markerC.setColor(focusColor);

    const xF = VERTEX_X - f * SCALE;
    const xC = VERTEX_X - 2 * f * SCALE;
    state.markerF.position.set(xF, AXIS_Y, 0);
    state.markerC.position.set(xC, AXIS_Y, 0);

    // Avoid label overlap when |f| is small (2.0 - 2.6 cm)
    const tightSpacing = fAbs < 2.8;
    state.labelP.position.set(VERTEX_X + (isConcave ? 0.24 : -0.24), AXIS_Y - 0.56, 0);
    state.labelF.position.set(xF, AXIS_Y - (tightSpacing ? 0.96 : 0.62), 0);
    state.labelC.position.set(xC, AXIS_Y - 0.62, 0);

    // Tangent plane spans slightly beyond active aperture
    state.tangentPlane.setEndpoints(
      _tmpA.set(VERTEX_X, Math.max(0.2, AXIS_Y - apW - 0.25), 0),
      _tmpB.set(VERTEX_X, Math.min(6.2, AXIS_Y + apW + 0.35), 0)
    );

    // Subtle Spherical Radius-of-Curvature spoke (C -> upper mirror rim)
    const showSpoke = !isParabolic && !showAberration;
    state.radiusSpoke.visible = showSpoke;
    state.labelR.visible = showSpoke;
    if (showSpoke) {
      const pC = _tmpA.set(xC, AXIS_Y, 0);
      const pRimTop = _tmpB.set(VERTEX_X + sagRimCm * SCALE, AXIS_Y + apW, 0);
      state.radiusSpoke.setEndpoints(pC, pRimTop);
      state.labelR.position.set((pC.x + pRimTop.x) * 0.5, (pC.y + pRimTop.y) * 0.5 + 0.24, 0);
    }

    // 4. Glowing 'F' Object + Invisible Drag Hit Target
    state.objectF.setF(-u, ho, { clipped: false });
    const xObjW = VERTEX_X - u * SCALE;
    const hoW = ho * SCALE;
    state.labelObj.position.set(xObjW, AXIS_Y + hoW + 0.44, 0);

    // Keep drag hit-box snugly wrapping the 'F' object & carrier handle
    const dragH = Math.max(1.3, hoW + 0.55);
    state.objectDragMesh.scale.set(1, dragH, 1);
    state.objectDragMesh.position.set(xObjW, AXIS_Y + hoW * 0.5, 0);

    // 5. Three Principal Rays (dimmed gracefully when wide parallel aberration beam is ON)
    const pOpacity = showAberration ? 0.3 : 1.0;
    const vOpacity = showAberration ? 0.28 : 0.88;
    const pObjTip = toWorld(-u, ho, new THREE.Vector3());
    const pPole = toWorld(0, 0, new THREE.Vector3());

    // ── Ray 1 (Cyan): Parallel to optical axis -> reflects through F (or diverges from virtual F)
    const pHit1 = toWorld(0, ho, new THREE.Vector3());
    state.ray1In.setEndpoints(pObjTip, pHit1, pOpacity);
    placeDirCone(state.cone1In, pObjTip, pHit1, 0.5, 0.65, pOpacity);

    const slope1 = ho / f; // reflected ray goes toward -X: (dx = -1, dy = -ho/f)
    const len1 = Math.hypot(1, slope1);
    const outHit1 = clipRayToBox(0, ho, -1 / len1, -slope1 / len1, X_MIN_CM, 0.01, Y_MIN_CM, Y_MAX_CM);
    if (outHit1) {
      const pOut1 = toWorld(outHit1.x, outHit1.y, new THREE.Vector3());
      state.ray1Out.setEndpoints(pHit1, pOut1, pOpacity);
      placeDirCone(state.cone1Out, pHit1, pOut1, 0.44, 0.7, pOpacity);
    } else {
      state.ray1Out.visible = false;
      state.cone1Out.visible = false;
    }

    if (isVirtual) {
      // Extend behind mirror through virtual image tip (and all the way to virtual F for convex)
      const targetX1 = isConcave ? -v : Math.max(-v, -f);
      const targetY1 = isConcave ? hi : 0;
      const virtEnd1 = clampTargetToBox(0, ho, targetX1, targetY1, 0, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
      state.ray1Virt.visible = true;
      state.ray1Virt.setEndpoints(pHit1, toWorld(virtEnd1.x, virtEnd1.y, _tmpB), null, vOpacity);
    } else {
      state.ray1Virt.visible = false;
    }

    // ── Ray 2 (Amber): Aimed at Pole P -> symmetric reflection (θ_i = θ_r about axis)
    state.ray2In.setEndpoints(pObjTip, pPole, pOpacity);
    placeDirCone(state.cone2In, pObjTip, pPole, 0.5, 0.65, pOpacity);

    const len2 = Math.hypot(u, ho);
    const outHit2 = clipRayToBox(0, 0, -u / len2, -ho / len2, X_MIN_CM, 0.01, Y_MIN_CM, Y_MAX_CM);
    if (outHit2) {
      const pOut2 = toWorld(outHit2.x, outHit2.y, new THREE.Vector3());
      state.ray2Out.setEndpoints(pPole, pOut2, pOpacity);
      placeDirCone(state.cone2Out, pPole, pOut2, 0.45, 0.7, pOpacity);
    } else {
      state.ray2Out.visible = false;
      state.cone2Out.visible = false;
    }

    if (isVirtual) {
      const virtEnd2 = clampTargetToBox(0, 0, -v, hi, 0, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
      state.ray2Virt.visible = true;
      state.ray2Virt.setEndpoints(pPole, toWorld(virtEnd2.x, virtEnd2.y, _tmpB), null, vOpacity);
    } else {
      state.ray2Virt.visible = false;
    }

    // ── Ray 3 (Emerald): Through F -> reflects parallel (or C-normal fallback when u ≈ f)
    const nearFocal = Math.abs(u - f) < 0.24;
    const yHit3F = nearFocal ? Infinity : (-f * ho) / (u - f);
    const useFocalRay3 = !isAtInfinity && !nearFocal && Number.isFinite(yHit3F) && Math.abs(yHit3F) <= apCm * 1.18;

    state.ray3Virt.visible = false;
    state.ray3Aux.visible = false;

    if (useFocalRay3) {
      const pHit3 = toWorld(0, yHit3F, new THREE.Vector3());
      state.ray3In.setEndpoints(pObjTip, pHit3, pOpacity);
      placeDirCone(state.cone3In, pObjTip, pHit3, 0.5, 0.65, pOpacity);

      const pOut3 = toWorld(X_MIN_CM, yHit3F, new THREE.Vector3());
      state.ray3Out.setEndpoints(pHit3, pOut3, pOpacity);
      placeDirCone(state.cone3Out, pHit3, pOut3, 0.42, 0.7, pOpacity);

      if (isVirtual) {
        const virtEnd3 = clampTargetToBox(0, yHit3F, -v, yHit3F, 0, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        state.ray3Virt.visible = true;
        state.ray3Virt.setEndpoints(pHit3, toWorld(virtEnd3.x, virtEnd3.y, _tmpB), null, vOpacity);
      }

      // Faint auxiliary dashed guide linking ray 3 to F when F is behind object (u < f) or behind mirror (convex)
      if (isConcave && u < f) {
        const auxEnd = clampTargetToBox(-u, ho, -f, 0, X_MIN_CM, 0.01, Y_MIN_CM, Y_MAX_CM);
        state.ray3Aux.visible = true;
        state.ray3Aux.setEndpoints(pObjTip, toWorld(auxEnd.x, auxEnd.y, _tmpB), null, vOpacity * 0.75);
      } else if (!isConcave) {
        const auxEnd = clampTargetToBox(0, yHit3F, -f, 0, 0, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        state.ray3Aux.visible = true;
        state.ray3Aux.setEndpoints(pHit3, toWorld(auxEnd.x, auxEnd.y, _tmpB), null, vOpacity * 0.75);
      }
    } else {
      // Fallback: Normal-incidence ray through Center of Curvature C (-2f, 0), reflecting straight back!
      const denomC = 2 * f - u;
      const yHit3C = Math.abs(denomC) < 0.15 ? Infinity : (2 * f * ho) / denomC;
      if (Number.isFinite(yHit3C) && Math.abs(yHit3C) <= apCm * 1.25) {
        const pHit3C = toWorld(0, yHit3C, new THREE.Vector3());
        state.ray3In.setEndpoints(pObjTip, pHit3C, pOpacity);
        placeDirCone(state.cone3In, pObjTip, pHit3C, 0.5, 0.65, pOpacity);

        // Reflects straight back along line from (0, yHit3C) through (-u, ho) & C (-2f, 0)
        const dxC = -u;
        const dyC = ho - yHit3C;
        const lenC = Math.hypot(dxC, dyC) || 1;
        const outHitC = clipRayToBox(0, yHit3C, dxC / lenC, dyC / lenC, X_MIN_CM, 0.01, Y_MIN_CM, Y_MAX_CM);
        if (outHitC) {
          const pOutC = toWorld(outHitC.x, outHitC.y, new THREE.Vector3());
          state.ray3Out.setEndpoints(pHit3C, pOutC, pOpacity);
          placeDirCone(state.cone3Out, pHit3C, pOutC, 0.58, 0.7, pOpacity);
        } else {
          state.ray3Out.visible = false;
          state.cone3Out.visible = false;
        }
        if (isVirtual) {
          const virtEndC = clampTargetToBox(0, yHit3C, -v, hi, 0, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
          state.ray3Virt.visible = true;
          state.ray3Virt.setEndpoints(pHit3C, toWorld(virtEndC.x, virtEndC.y, _tmpB), null, vOpacity);
        }
      } else {
        state.ray3In.visible = false;
        state.ray3Out.visible = false;
        state.cone3In.visible = false;
        state.cone3Out.visible = false;
      }
    }

    // 6. Wide Parallel Aberration Beam (6 exact geometric surface-normal reflections)
    // Always compute theoretical marginal Δf so HUD & preview know the exact aberration
    const yOuterCm = Math.abs(ABERRATION_FRACS[0]) * apCm;
    const outerSagCm = surfaceSagCm(yOuterCm, f, isParabolic);
    const outerNorm = surfaceNormalXY(yOuterCm, f, isParabolic);
    const outerRx = 1 - 2 * outerNorm.nx * outerNorm.nx;
    const outerRy = -2 * outerNorm.nx * outerNorm.ny;
    const outerCrossXCm = Math.abs(outerRy) > 1e-6 ? outerSagCm - yOuterCm * (outerRx / outerRy) : -f;
    const maxAberrationCm = isParabolic ? 0 : Math.abs(outerCrossXCm - -f);

    state.aberrationGroup.visible = showAberration;
    if (showAberration) {
      const startXCm = -25.5; // world x = -8.75 (clean parallel beam entering from left)
      const pairCrossingsCm = [0, 0, 0]; // [outer, mid, inner]

      ABERRATION_FRACS.forEach((frac, idx) => {
        const rayObj = state.aberrRays[idx];
        const yCm = frac * apCm;
        const xHitCm = surfaceSagCm(Math.abs(yCm), f, isParabolic);
        const { nx, ny } = surfaceNormalXY(yCm, f, isParabolic);

        // Exact vector reflection of horizontal incident I = (+1, 0): R = I - 2(I·N)N
        const rx = 1 - 2 * nx * nx;
        const ry = -2 * nx * ny;
        const rLen = Math.hypot(rx, ry) || 1;
        const rux = rx / rLen;
        const ruy = ry / rLen;

        const pStart = toWorld(startXCm, yCm, new THREE.Vector3());
        const pHit = toWorld(xHitCm, yCm, new THREE.Vector3());
        rayObj.inc.setEndpoints(pStart, pHit, 0.94);
        placeDirCone(rayObj.coneIn, pStart, pHit, 0.34, 0.7, 0.92);
        rayObj.hitSpark.position.copy(pHit);

        // Reflected ray clipped cleanly inside visible region
        const hitOut = clipRayToBox(xHitCm, yCm, rux, ruy, X_MIN_CM, X_MAX_CM, Y_MIN_CM, Y_MAX_CM);
        if (hitOut) {
          const pRefEnd = toWorld(hitOut.x, hitOut.y, new THREE.Vector3());
          rayObj.ref.setEndpoints(pHit, pRefEnd, 0.95);
          placeDirCone(rayObj.coneOut, pHit, pRefEnd, 0.34, 0.7, 0.92);
        } else {
          rayObj.ref.visible = false;
          rayObj.coneOut.visible = false;
        }

        // Exact optical axis intersection xCrossCm where y = 0
        const xCrossCm = Math.abs(ruy) > 1e-6 ? xHitCm - yCm * (rux / ruy) : -f;
        const pairIdx = idx < 3 ? idx : 5 - idx; // 0 = outer, 1 = mid, 2 = inner
        pairCrossingsCm[pairIdx] = xCrossCm;

        // Convex mirrors reflect outward: draw dashed virtual extensions back to exact axis crossing!
        if (!isConcave) {
          const extTarget = clampTargetToBox(
            xHitCm,
            yCm,
            xCrossCm,
            0,
            xHitCm - 0.01,
            X_MAX_CM,
            Y_MIN_CM,
            Y_MAX_CM
          );
          rayObj.virt.visible = true;
          rayObj.virt.setEndpoints(pHit, toWorld(extTarget.x, extTarget.y, _tmpB), null, 0.84);
        } else {
          rayObj.virt.visible = false;
        }
      });

      // Position axis crossing beads for outer / mid / inner pairs
      for (let p = 0; p < 3; p += 1) {
        state.causticDots[p].position.set(VERTEX_X + pairCrossingsCm[p] * SCALE, AXIS_Y, 0.04);
      }

      if (isParabolic) {
        // Exact single-point focus at F!
        state.sharpFocusHalo.visible = true;
        state.sharpFocusHalo.position.set(xF, AXIS_Y, 0);
        state.causticBar.visible = false;
        setDynamicSpriteText(state.aberrBadgeSprite, 'Parabolic: Δf = 0.00 cm (Exact Focus)', {
          color: '#fef08a',
          bg: 'rgba(30, 26, 8, 0.92)',
          borderColor: 'rgba(253, 224, 71, 0.65)',
        });
        state.aberrBadgeSprite.position.set(xF, AXIS_Y + 0.92, 0);
      } else {
        // Spherical aberration longitudinal focal smear bar between outer marginal crossing & F
        state.sharpFocusHalo.visible = false;
        const xMargW = VERTEX_X + pairCrossingsCm[0] * SCALE;
        state.causticBar.visible = true;
        state.causticBar.setEndpoints(
          _tmpA.set(xMargW, AXIS_Y + 0.24, 0.03),
          _tmpB.set(xF, AXIS_Y + 0.24, 0.03),
          0.95
        );
        setDynamicSpriteText(
          state.aberrBadgeSprite,
          `Spherical Aberration: Δf = ${maxAberrationCm.toFixed(2)} cm`,
          {
            color: '#fecdd3',
            bg: 'rgba(42, 10, 22, 0.92)',
            borderColor: 'rgba(251, 113, 133, 0.65)',
          }
        );
        state.aberrBadgeSprite.position.set((xMargW + xF) * 0.5, AXIS_Y + 0.92, 0);
      }
    }

    // 7. Reflected Real or Virtual 'F' Image + Status Labels
    state.realImageF.visible = false;
    state.virtualImageF.visible = false;
    state.labelRealImg.visible = false;
    state.labelVirtualImg.visible = false;
    state.convergeGroup.visible = false;
    state.dynamicStatusSprite.visible = false;

    let isOffBenchX = false;
    let isClippedY = false;

    if (isAtInfinity) {
      setDynamicSpriteText(state.dynamicStatusSprite, 'Image at ∞  (parallel reflected rays)', {
        color: '#fde68a',
        bg: 'rgba(30, 22, 8, 0.92)',
        borderColor: 'rgba(251, 191, 36, 0.6)',
      });
      state.dynamicStatusSprite.visible = true;
      state.dynamicStatusSprite.position.set(-4.2, AXIS_Y + 1.15, 0);
    } else {
      isOffBenchX = isReal ? v > REAL_BENCH_MAX_V : Math.abs(v) > VIRT_BENCH_MAX_V;
      isClippedY = Math.abs(hi) > IMAGE_CLIP_Y_CM;

      if (isOffBenchX) {
        const txt = isReal
          ? `← Real Image  v = +${v.toFixed(1)} cm (off-scale)`
          : `Virtual Image →  v = ${v.toFixed(1)} cm (off-scale)`;
        setDynamicSpriteText(state.dynamicStatusSprite, txt, {
          color: isReal ? '#fed7aa' : '#ddd6fe',
          bg: isReal ? 'rgba(42, 18, 6, 0.92)' : 'rgba(24, 14, 48, 0.92)',
          borderColor: isReal ? 'rgba(251, 146, 60, 0.58)' : 'rgba(167, 139, 250, 0.58)',
        });
        state.dynamicStatusSprite.visible = true;
        state.dynamicStatusSprite.position.set(
          isReal ? -5.8 : 7.4,
          AXIS_Y + (hi >= 0 ? 1.15 : -1.15),
          0
        );
      } else {
        const drawH = isClippedY ? Math.sign(hi) * IMAGE_CLIP_Y_CM : hi;
        const imgF = isReal ? state.realImageF : state.virtualImageF;
        const imgLabel = isReal ? state.labelRealImg : state.labelVirtualImg;
        imgF.setF(-v, drawH, { clipped: isClippedY });

        const xImgW = VERTEX_X - v * SCALE;
        const tipYWorld = AXIS_Y + drawH * SCALE;
        imgLabel.visible = true;
        imgLabel.position.set(xImgW, tipYWorld + (hi >= 0 ? 0.38 : -0.38), 0);

        if (!isClippedY) {
          state.convergeGroup.visible = true;
          state.convergeGroup.position.set(xImgW, tipYWorld, 0);
          state.convergeDot.material.color.set(isReal ? COLORS.realImage : COLORS.virtualImage);
          state.convergeHalo.material.color.set(isReal ? COLORS.realImage : COLORS.virtualImage);
        } else {
          setDynamicSpriteText(
            state.dynamicStatusSprite,
            `hᵢ = ${hi > 0 ? '+' : ''}${hi.toFixed(1)} cm (tall)`,
            {
              color: isReal ? '#fed7aa' : '#ddd6fe',
              bg: isReal ? 'rgba(42, 18, 6, 0.92)' : 'rgba(24, 14, 48, 0.92)',
              borderColor: isReal ? 'rgba(251, 146, 60, 0.58)' : 'rgba(167, 139, 250, 0.58)',
            }
          );
          state.dynamicStatusSprite.visible = true;
          state.dynamicStatusSprite.position.set(xImgW, tipYWorld + (hi >= 0 ? 0.72 : -0.72), 0);
        }
      }
    }

    // 8. Live Mirror Image Preview Window
    if (typeof state.ui.setImagePreview === 'function') {
      const previewBadge = isAtInfinity
        ? 'Blur (∞)'
        : isReal
          ? 'Real · Inverted'
          : isConcave
            ? 'Makeup Mirror'
            : 'Wide-Field Convex';
      const previewTone = isAtInfinity ? 'warn' : isReal ? 'good' : 'info';
      const previewCaption = isAtInfinity
        ? 'Object at F: parallel beam (searchlight / car headlamp)'
        : isReal
          ? `Inverted real image in front of mirror (|M| = ${Math.abs(M).toFixed(2)}×)`
          : isConcave
            ? `Magnified upright virtual reflection (${M.toFixed(2)}× makeup mirror)`
            : `Diminished wide-field upright reflection (${M.toFixed(2)}× rear-view)`;

      state.ui.setImagePreview({
        title: "Reflected 'F' Appearance",
        badge: previewBadge,
        badgeTone: previewTone,
        caption: previewCaption,
        draw: (ctx, w, h) =>
          drawMirrorPreviewCanvas(ctx, w, h, {
            isConcave,
            isParabolic,
            isAtInfinity,
            isReal,
            M,
            hi,
            ho,
            maxAberrationCm,
          }),
      });
    }

    // 9. Lab Graph (Mode 0: 1/v vs 1/u linear verification, Mode 1: v vs u curve)
    if (typeof state.ui.setGraph === 'function') {
      const invF = 1 / f;
      const invU = 1 / u;
      const invV = isAtInfinity ? 0 : 1 / v;

      const xMin0 = isConcave ? -0.06 : Math.min(-0.6, invF * 1.35);
      const xMax0 = Math.max(0.62, invU * 1.15, isConcave ? invF * 1.38 : 0.48);
      const yMin0 = Math.min(-0.5, invF - xMax0 - 0.08, invV - 0.08);
      const yMax0 = Math.max(0.48, invF - xMin0 + 0.08, invV + 0.08);

      const linePts = [
        { x: xMin0, y: invF - xMin0 },
        { x: xMax0, y: invF - xMax0 },
      ];

      const hypPts = [];
      const steps = 160;
      for (let i = 0; i <= steps; i += 1) {
        const uu = 1.0 + (21.0 * i) / steps;
        const denom = uu - f;
        if (isConcave && Math.abs(denom) < 0.22) {
          hypPts.push({ x: uu, y: NaN });
          continue;
        }
        const vv = (f * uu) / denom;
        hypPts.push({ x: uu, y: Math.abs(vv) <= 34 ? vv : NaN });
      }

      const guidesMode1 = [
        {
          y: f,
          color: isConcave ? 'rgba(125, 211, 252, 0.55)' : 'rgba(196, 181, 253, 0.55)',
          dash: [4, 3],
          label: `v = ${f > 0 ? '+' : ''}${f.toFixed(1)}`,
        },
      ];
      if (isConcave) {
        guidesMode1.push({
          x: f,
          color: 'rgba(251, 191, 36, 0.72)',
          dash: [4, 3],
          label: `u = f (${f.toFixed(1)})`,
        });
      }

      state.ui.setGraph({
        modes: [
          {
            tabLabel: '1/v vs 1/u',
            title: '1/v vs 1/u (Mirror Equation Verification)',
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
                color: isConcave ? 'rgba(125, 211, 252, 0.45)' : 'rgba(196, 181, 253, 0.45)',
                dash: [3, 3],
                label: '1/f',
              },
              {
                y: invF,
                color: isConcave ? 'rgba(125, 211, 252, 0.45)' : 'rgba(196, 181, 253, 0.45)',
                dash: [3, 3],
                label: '1/f',
              },
            ],
            series: [
              {
                points: linePts,
                color: isConcave ? '#38bdf8' : '#a78bfa',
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
            title: 'v vs u (Curved Mirror Curve)',
            subtitle: isConcave
              ? `v = fu/(u - f) · Asymptotes at u = ${f.toFixed(1)} cm, v = ${f.toFixed(1)} cm`
              : `v = fu/(u - f) · Always virtual (v < 0), asymptote v = ${f.toFixed(1)} cm`,
            xLabel: 'Object distance u (cm)',
            yLabel: 'Image distance v (cm)',
            xMin: 0,
            xMax: 23,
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
                color: isConcave ? '#fb923c' : '#a78bfa',
                width: 2.0,
                breakOnJump: 18,
              },
            ],
            currentPoint:
              !isAtInfinity && Math.abs(v) <= 30
                ? { x: u, y: v, color: isReal ? '#fb923c' : '#a78bfa' }
                : null,
            badgeText: `f = ${f > 0 ? '+' : ''}${f.toFixed(1)} cm (R = ${R > 0 ? '+' : ''}${R.toFixed(1)} cm)`,
          },
        ],
      });
    }

    // 10. Governing Equation HUD
    let note = isParabolic
      ? 'Parabolic profile (x = xᵥ − y²/4f) eliminates spherical aberration: all parallel rays focus to exact F (Δf = 0.00 cm).'
      : `Spherical profile (R = 2|f| = ${Math.abs(R).toFixed(1)} cm): outer marginal rays focus Δf = ${maxAberrationCm.toFixed(2)} cm closer to P than paraxial rays. Toggle the Wide Parallel Beam to compare!`;

    if (showAberration) {
      note = isParabolic
        ? 'Wide parallel beam on Parabolic mirror: exact surface normals direct all 6 paraxial & marginal rays cleanly through exact F (Δf = 0.00 cm)!'
        : `Wide parallel beam on Spherical mirror: marginal rays (rose) cross the axis ${maxAberrationCm.toFixed(2)} cm closer to P than F — forming a spherical aberration caustic! Switch to Parabolic to fix it.`;
    } else if (isAtInfinity) {
      note = 'Object sits at F (u ≈ f): reflected rays emerge parallel — the exact principle of car headlamps and searchlights!';
    } else if (isOffBenchX) {
      note = `Image forms off-bench at v = ${v > 0 ? '+' : ''}${v.toFixed(1)} cm; reflected rays continue straight toward the exact intersection.`;
    } else if (isClippedY) {
      note = `Tall magnified image (hᵢ = ${hi > 0 ? '+' : ''}${hi.toFixed(1)} cm) is clipped vertically at ±${IMAGE_CLIP_Y_CM.toFixed(1)} cm to stay clear of the rail.`;
    }

    const metrics = [
      {
        label: 'f',
        value: `${f > 0 ? '+' : ''}${f.toFixed(1)} cm`,
        tone: isConcave ? 'accent' : '',
      },
      {
        label: 'R = 2f',
        value: `${R > 0 ? '+' : ''}${R.toFixed(1)} cm`,
        tone: isConcave ? 'accent' : '',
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
        label: 'Image Type',
        value: shortType,
        tone: isAtInfinity ? 'amber' : isReal ? 'emerald' : 'accent',
      },
    ];

    if (showAberration) {
      metrics.push({
        label: 'Aberration Δf',
        value: isParabolic ? '0.00 cm (Exact)' : `${maxAberrationCm.toFixed(2)} cm`,
        tone: isParabolic ? 'emerald' : 'amber',
      });
    }

    state.ui.setHUD({
      formulaLatex: '\\frac{1}{f} = \\frac{1}{u} + \\frac{1}{v}, \\quad f = \\frac{R}{2}',
      formulaText: '1/f = 1/u + 1/v,   f = R/2',
      badge: {
        text: showAberration
          ? isParabolic
            ? 'Parabolic · Zero Spherical Aberration (Δf = 0)'
            : `Spherical Aberration Caustic (Δf = ${maxAberrationCm.toFixed(2)} cm)`
          : caseLabel,
        tone: showAberration
          ? isParabolic
            ? 'good'
            : 'warn'
          : isAtInfinity
            ? 'warn'
            : isReal
              ? 'good'
              : 'info',
      },
      metrics,
      note,
    });
  },

  tick(elapsed) {
    if (!state) return;
    if (state.sharpFocusHalo.visible) {
      const pulse = 1.0 + 0.14 * Math.sin(elapsed * 4.2);
      state.sharpFocusHalo.scale.setScalar(pulse);
    }
    if (state.convergeGroup.visible) {
      const pulse = 1.0 + 0.1 * Math.sin(elapsed * 3.5);
      state.convergeHalo.scale.setScalar(pulse);
    }
  },

  getDragHandles() {
    if (!state || !state.objectDragMesh) return [];
    return [
      {
        id: 'object',
        object: state.objectDragMesh,
        mesh: state.objectDragMesh,
        axis: 'x',
        plane: 'xy',
        cursor: 'ew-resize',
        label: 'Drag Object F',
      },
    ];
  },

  onDrag(id, worldPos) {
    if (!state || !worldPos) return null;
    if (id === 'object') {
      const xVal = typeof worldPos === 'number' ? worldPos : worldPos.x;
      if (!Number.isFinite(xVal)) return null;
      const rawU = (VERTEX_X - xVal) / SCALE;
      const nextU = clamp(Math.round(rawU * 5) / 5, 1.0, 22.0);
      if (state.ui && typeof state.ui.setParams === 'function') {
        state.ui.setParams({ u: nextU });
      }
      return { u: nextU };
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
