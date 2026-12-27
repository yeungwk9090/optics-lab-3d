import * as THREE from 'three';
import { translateText } from '../i18n/translations.js';

/**
 * Convert visible wavelength in nm (380-700) to smooth perceptual RGB.
 * Based on Dan Bruton's spectral approximation with gentle intensity roll-off at ends.
 */
export function wavelengthToRGB(nm) {
  const w = Math.max(380, Math.min(700, Number(nm) || 550));
  let r = 0;
  let g = 0;
  let b = 0;

  if (w >= 380 && w < 440) {
    r = -(w - 440) / (440 - 380);
    g = 0;
    b = 1;
  } else if (w >= 440 && w < 490) {
    r = 0;
    g = (w - 440) / (490 - 440);
    b = 1;
  } else if (w >= 490 && w < 510) {
    r = 0;
    g = 1;
    b = -(w - 510) / (510 - 490);
  } else if (w >= 510 && w < 580) {
    r = (w - 510) / (580 - 510);
    g = 1;
    b = 0;
  } else if (w >= 580 && w < 645) {
    r = 1;
    g = -(w - 645) / (645 - 580);
    b = 0;
  } else if (w >= 645 && w <= 700) {
    r = 1;
    g = 0;
    b = 0;
  }

  // Perceptual intensity roll-off near UV / IR edges
  let factor = 1.0;
  if (w >= 380 && w < 420) {
    factor = 0.35 + 0.65 * (w - 380) / (420 - 380);
  } else if (w > 660 && w <= 700) {
    factor = 0.45 + 0.55 * (700 - w) / (700 - 660);
  }

  const gamma = 0.8;
  const adjust = (c) => (c <= 0 ? 0 : Math.pow(c * factor, gamma));
  const rf = Math.max(0, Math.min(1, adjust(r)));
  const gf = Math.max(0, Math.min(1, adjust(g)));
  const bf = Math.max(0, Math.min(1, adjust(b)));

  const ri = Math.round(rf * 255);
  const gi = Math.round(gf * 255);
  const bi = Math.round(bf * 255);
  const hex = (ri << 16) | (gi << 8) | bi;
  const css = `rgb(${ri}, ${gi}, ${bi})`;
  const hexString = `#${hex.toString(16).padStart(6, '0')}`;

  return {
    r: rf,
    g: gf,
    b: bf,
    r255: ri,
    g255: gi,
    b255: bi,
    hex,
    hexString,
    css,
    threeColor: new THREE.Color(rf, gf, bf),
  };
}

/**
 * Normalize angle to degrees / radians helpers.
 */
export const degToRad = (deg) => (deg * Math.PI) / 180;
export const radToDeg = (rad) => (rad * 180) / Math.PI;

/**
 * 3D vector Snell's Law refraction & unpolarized Fresnel reflectance solver.
 *
 * @param {THREE.Vector3} incidentDir - Normalized incoming ray direction vector.
 * @param {THREE.Vector3} surfaceNormal - Unit normal pointing INTO the incident medium (against incidentDir).
 * @param {number} n1 - Incident medium refractive index.
 * @param {number} n2 - Transmitted medium refractive index.
 * @returns {{
 *   refracted: THREE.Vector3 | null,
 *   reflected: THREE.Vector3,
 *   tir: boolean,
 *   theta1: number,
 *   theta2: number | null,
 *   criticalAngle: number | null,
 *   fresnelR: number,
 *   fresnelT: number
 * }}
 */
export function snellRefract(incidentDir, surfaceNormal, n1, n2) {
  const I = incidentDir.clone().normalize();
  const N = surfaceNormal.clone().normalize();

  // Ensure normal opposes incident ray
  if (I.dot(N) > 0) N.negate();

  const cosI = Math.max(-1, Math.min(1, -N.dot(I)));
  const sinISq = Math.max(0, 1 - cosI * cosI);
  const eta = n1 / n2;
  const sinTSq = eta * eta * sinISq;

  const reflected = I.clone().addScaledVector(N, 2 * cosI).normalize();
  const theta1 = Math.acos(cosI);
  const criticalAngle = n1 > n2 ? Math.asin(Math.min(1, n2 / n1)) : null;

  if (sinTSq > 1.0 - 1e-9) {
    return {
      refracted: null,
      reflected,
      tir: true,
      theta1,
      theta2: null,
      criticalAngle,
      fresnelR: 1.0,
      fresnelT: 0.0,
    };
  }

  const cosT = Math.sqrt(Math.max(0, 1 - sinTSq));
  const theta2 = Math.acos(Math.max(-1, Math.min(1, cosT)));
  const refracted = I.clone()
    .multiplyScalar(eta)
    .addScaledVector(N, eta * cosI - cosT)
    .normalize();

  // Exact Fresnel equations for unpolarized light
  const denomS = n1 * cosI + n2 * cosT;
  const denomP = n1 * cosT + n2 * cosI;
  const rs = denomS === 0 ? 0 : (n1 * cosI - n2 * cosT) / denomS;
  const rp = denomP === 0 ? 0 : (n1 * cosT - n2 * cosI) / denomP;
  const fresnelR = Math.max(0, Math.min(1, 0.5 * (rs * rs + rp * rp)));
  const fresnelT = 1 - fresnelR;

  return {
    refracted,
    reflected,
    tir: false,
    theta1,
    theta2,
    criticalAngle,
    fresnelR,
    fresnelT,
  };
}

/**
 * Unnormalized sinc(x) = sin(x) / x with analytical limit sinc(0) = 1.
 */
export function sinc(x) {
  if (Math.abs(x) < 1e-7) return 1.0;
  return Math.sin(x) / x;
}

/**
 * Squared sinc function sinc^2(x).
 */
export function sincSq(x) {
  const s = sinc(x);
  return s * s;
}

/**
 * Single-slit diffraction envelope intensity for angle theta (rad).
 * a and lambda must share the same length units (e.g. meters).
 */
export function singleSlitEnvelope(sinTheta, a, lambda) {
  if (a <= 0 || lambda <= 0) return 1.0;
  const alpha = (Math.PI * a * sinTheta) / lambda;
  return sincSq(alpha);
}

/**
 * Young's double-slit intensity:
 * I(theta) = I0 * cos^2(pi*d*sin(theta)/lambda) * sinc^2(pi*a*sin(theta)/lambda)
 */
export function doubleSlitIntensity(sinTheta, d, a, lambda, useEnvelope = true) {
  const beta = (Math.PI * d * sinTheta) / lambda;
  const c = Math.cos(beta);
  const interference = c * c;
  if (!useEnvelope) return interference;
  return interference * singleSlitEnvelope(sinTheta, a, lambda);
}

/**
 * N-slit interference intensity:
 * I(theta) = I0 * [sin(N*beta) / (N*sin(beta))]^2 * [sin(alpha)/alpha]^2
 * Analytical limit when sin(beta) -> 0 prevents NaN at principal maxima.
 */
export function multipleSlitIntensity(sinTheta, N, d, a, lambda, useEnvelope = true) {
  const beta = (Math.PI * d * sinTheta) / lambda;
  const sinBeta = Math.sin(beta);
  let gratingFactor;
  if (Math.abs(sinBeta) < 1e-6) {
    gratingFactor = 1.0;
  } else {
    const ratio = Math.sin(N * beta) / (N * sinBeta);
    gratingFactor = ratio * ratio;
  }
  if (!useEnvelope) return gratingFactor;
  return gratingFactor * singleSlitEnvelope(sinTheta, a, lambda);
}

/**
 * Compute all valid diffraction grating order angles m where |sin(theta_m)| < 1.
 *
 * @param {number} linesPerMm - Grating density (lines/mm).
 * @param {number} lambdaNm - Wavelength in nm.
 * @returns {{ dMeters: number, maxOrder: number, orders: Array<{ m: number, sinTheta: number, thetaRad: number, thetaDeg: number }> }}
 */
export function gratingOrderAngles(linesPerMm, lambdaNm) {
  const dMeters = 1e-3 / Math.max(1, linesPerMm);
  const lambdaMeters = lambdaNm * 1e-9;
  const maxOrder = Math.floor(dMeters / lambdaMeters - 1e-9);
  const orders = [];
  for (let m = -maxOrder; m <= maxOrder; m += 1) {
    const sinTheta = (m * lambdaMeters) / dMeters;
    if (Math.abs(sinTheta) < 0.9995) {
      const thetaRad = Math.asin(sinTheta);
      orders.push({ m, sinTheta, thetaRad, thetaDeg: radToDeg(thetaRad) });
    }
  }
  return { dMeters, maxOrder, orders };
}

/**
 * Malus's Law solver for 2 or 3 polarisers.
 * Unpolarized source (I0 = 1.0) -> P1 (I1 = 0.5) -> [optional P_mid] -> Analyser (I_out).
 */
export function malusLaw(theta1Deg, analyserDeg, hasMiddle = false, midDeg = 45) {
  const I0 = 1.0;
  const I1 = 0.5 * I0;
  if (!hasMiddle) {
    const c = Math.cos(degToRad(analyserDeg - theta1Deg));
    const Iout = I1 * c * c;
    return { I0, I1, Imid: null, Iout, ratio: Iout / I0 };
  }
  const cMid = Math.cos(degToRad(midDeg - theta1Deg));
  const Imid = I1 * cMid * cMid;
  const cOut = Math.cos(degToRad(analyserDeg - midDeg));
  const Iout = Imid * cOut * cOut;
  return { I0, I1, Imid, Iout, ratio: Iout / I0 };
}

/**
 * Thin lens equation solver: 1/f = 1/u + 1/v, M = -v/u.
 * Sign convention: real object u > 0, convex f > 0, concave f < 0.
 */
export function thinLensEquation(f, u, ho) {
  const denom = u - f;
  if (Math.abs(denom) < 0.08) {
    return {
      f,
      u,
      v: Infinity,
      M: Infinity,
      hi: Infinity,
      isAtInfinity: true,
      isReal: false,
      isVirtual: false,
      isInverted: false,
      isUpright: false,
      caseLabel: 'Image at Infinity (u = f)',
    };
  }
  const v = (f * u) / denom;
  const M = -v / u;
  const hi = M * ho;
  const isReal = v > 0;
  const isVirtual = v < 0;
  const isInverted = M < 0;
  const isUpright = M > 0;

  let caseLabel = '';
  if (f > 0) {
    if (u > 2 * f + 0.05) caseLabel = 'Real, Inverted, Diminished (u > 2f)';
    else if (Math.abs(u - 2 * f) <= 0.05) caseLabel = 'Real, Inverted, Same Size (u = 2f)';
    else if (u > f) caseLabel = 'Real, Inverted, Magnified (f < u < 2f)';
    else caseLabel = 'Virtual, Upright, Magnified (u < f)';
  } else {
    caseLabel = 'Virtual, Upright, Diminished (Diverging)';
  }

  return {
    f,
    u,
    v,
    M,
    hi,
    isAtInfinity: false,
    isReal,
    isVirtual,
    isInverted,
    isUpright,
    caseLabel,
  };
}

/**
 * Cauchy dispersion model anchored so n(589 nm) === nBase.
 * Produces physically plausible visible dispersion (violet refracts more than red).
 */
export function cauchyIndex(nBase, lambdaNm, dispersionStrength = 1.0) {
  if (nBase <= 1.005) return nBase;
  const ref = 589.0; // Sodium D-line in nm
  // Realistic crown/flint glass B scaled by excess refractivity (nBase - 1)
  const B = 0.0115 * Math.pow(nBase - 1.0, 1.35) * dispersionStrength;
  const lamUm = Math.max(0.36, Math.min(0.76, lambdaNm / 1000));
  const refUm = ref / 1000;
  return Math.max(1.0, nBase + B * (1 / (lamUm * lamUm) - 1 / (refUm * refUm)));
}

/**
 * Evenly spaced visible spectrum samples for white-light integration & dispersion fans.
 */
export function whiteLightSamples(count = 25, minNm = 390, maxNm = 690) {
  const out = [];
  const step = count > 1 ? (maxNm - minNm) / (count - 1) : 0;
  for (let i = 0; i < count; i += 1) {
    const nm = minNm + i * step;
    const rgb = wavelengthToRGB(nm);
    out.push({ nm, rgb });
  }
  return out;
}

/**
 * Bessel function of the first kind, order 1: J1(x).
 * Accurate Abramowitz & Stegun polynomial/asymptotic approximation (< 1e-7 error).
 */
export function besselJ1(x) {
  const ax = Math.abs(x);
  if (ax < 8.0) {
    const y = x * x;
    const ans1 =
      x *
      (72362614232.0 +
        y *
          (-7895059235.0 +
            y *
              (242396853.1 +
                y * (-2972611.439 + y * (15704.4826 + y * -30.16036606)))));
    const ans2 =
      144725228442.0 +
      y *
        (2300535178.0 +
          y *
            (18583304.74 +
              y * (99447.43394 + y * (376.9991397 + y * 1.0))));
    return ans1 / ans2;
  }
  const z = 8.0 / ax;
  const y = z * z;
  const xx = ax - 2.356194491;
  const ans1 =
    1.0 +
    y *
      (0.183105e-2 +
        y * (-0.3516396496e-4 + y * (0.2457520174e-5 + y * -0.240337019e-6)));
  const ans2 =
    0.04687499995 +
    y *
      (-0.2002690873e-3 +
        y * (0.8449199096e-5 + y * (-0.88228987e-6 + y * 0.105787412e-6)));
  const ans =
    Math.sqrt(0.636619772 / ax) *
    (Math.cos(xx) * ans1 - z * Math.sin(xx) * ans2);
  return x < 0 ? -ans : ans;
}

/**
 * Circular aperture Airy disk normalized intensity:
 * I(theta) = I0 * [2 * J1(x) / x]^2, where x = pi * apertureDia * sinTheta / lambda.
 */
export function airyIntensity(sinTheta, apertureDia, lambda) {
  if (apertureDia <= 0 || lambda <= 0) return 1.0;
  const x = (Math.PI * apertureDia * sinTheta) / lambda;
  if (Math.abs(x) < 1e-6) return 1.0;
  const v = (2 * besselJ1(x)) / x;
  return v * v;
}

/**
 * Exact 2D ray trace through an isosceles triangular prism in the XZ plane.
 * Apex sits at (0, 0, -h*2/3) pointing toward -Z, base sits at z = +h/3 facing +Z.
 *
 * @param {number} apexDeg - Apex angle A in degrees (20-90).
 * @param {number} i1Deg - Incident angle on left face relative to outward normal (0-85).
 * @param {number} n1 - Surrounding medium index.
 * @param {number} n2 - Prism refractive index.
 */
export function prismAngles(apexDeg, i1Deg, n1, n2) {
  const A = degToRad(apexDeg);
  const i1 = degToRad(i1Deg);
  const sinR1 = (n1 / n2) * Math.sin(i1);
  if (Math.abs(sinR1) >= 1) {
    return {
      A,
      i1,
      r1: null,
      r2: null,
      i2: null,
      deviation: null,
      tirAtEntry: true,
      tirAtExit: false,
      minDeviation: n2 > n1 ? 2 * Math.asin(Math.min(1, (n2 / n1) * Math.sin(A / 2))) - A : null,
      criticalAngle: n1 > n2 ? Math.asin(n2 / n1) : n2 > n1 ? Math.asin(n1 / n2) : null,
    };
  }
  const r1 = Math.asin(sinR1);
  const r2 = A - r1;
  const sinI2 = (n2 / n1) * Math.sin(r2);
  const minDeviation =
    n2 > n1 && (n2 / n1) * Math.sin(A / 2) <= 1
      ? 2 * Math.asin((n2 / n1) * Math.sin(A / 2)) - A
      : null;
  const criticalAngle = n2 > n1 ? Math.asin(n1 / n2) : n1 > n2 ? Math.asin(n2 / n1) : null;

  if (sinI2 >= 1 || sinI2 <= -1) {
    return {
      A,
      i1,
      r1,
      r2,
      i2: null,
      deviation: null,
      tirAtEntry: false,
      tirAtExit: true,
      minDeviation,
      criticalAngle,
    };
  }
  const i2 = Math.asin(sinI2);
  const deviation = i1 + i2 - A;
  return {
    A,
    i1,
    r1,
    r2,
    i2,
    deviation,
    tirAtEntry: false,
    tirAtExit: false,
    minDeviation,
    criticalAngle,
  };
}

/**
 * Step-index optical fibre numerical aperture, acceptance angle, and TIR bounce solver.
 */
export function opticalFibreSolve(theta0Deg, n0, nCore, nClad, coreRadius, length) {
  const canGuide = nCore > nClad;
  const criticalAngle = canGuide ? Math.asin(nClad / nCore) : null;
  const na = canGuide ? Math.sqrt(nCore * nCore - nClad * nClad) : 0;
  const sinMax = n0 > 0 ? na / n0 : 0;
  const acceptanceAngle = sinMax >= 1 ? Math.PI / 2 : canGuide ? Math.asin(sinMax) : 0;

  const theta0 = degToRad(theta0Deg);
  const sinCore = (n0 / nCore) * Math.sin(theta0);
  const entersCore = Math.abs(sinCore) < 1;
  const thetaCore = entersCore ? Math.asin(sinCore) : Math.PI / 2;
  // Angle of incidence on the core-cladding wall measured from wall normal
  const wallIncidence = Math.PI / 2 - Math.abs(thetaCore);
  const isGuided = canGuide && entersCore && wallIncidence >= criticalAngle - 1e-6;

  // Trace bounce segments along x in [0, length], starting at (0, 0)
  const segments = [];
  let bounces = 0;
  const tanT = Math.tan(thetaCore);
  if (Math.abs(tanT) < 1e-5) {
    segments.push({ x1: 0, y1: 0, x2: length, y2: 0, tir: false, leaked: false });
  } else {
    let x = 0;
    let y = 0;
    let slope = tanT;
    const maxSegs = 28;
    for (let s = 0; s < maxSegs && x < length - 1e-4; s += 1) {
      const targetWallY = slope > 0 ? coreRadius : -coreRadius;
      const dxToWall = (targetWallY - y) / slope;
      if (x + dxToWall >= length) {
        const yEnd = y + slope * (length - x);
        segments.push({ x1: x, y1: y, x2: length, y2: yEnd, tir: false, leaked: false });
        break;
      }
      const xHit = x + dxToWall;
      const yHit = targetWallY;
      bounces += 1;
      segments.push({
        x1: x,
        y1: y,
        x2: xHit,
        y2: yHit,
        tir: isGuided,
        leaked: !isGuided,
      });
      if (!isGuided) {
        // Compute refracted leakage angle out into cladding (and stop after exiting)
        const sinLeak = (nCore / nClad) * Math.sin(wallIncidence);
        const leakAngle = Math.min(Math.PI / 2 - 0.05, Math.asin(Math.min(1, Math.abs(sinLeak))));
        const leakSlope = (slope > 0 ? 1 : -1) * Math.tan(Math.PI / 2 - leakAngle);
        const leakLen = 1.6;
        const dxLeak = Math.min(length - xHit + 0.8, leakLen / Math.sqrt(1 + leakSlope * leakSlope));
        segments.push({
          x1: xHit,
          y1: yHit,
          x2: xHit + dxLeak,
          y2: yHit + leakSlope * dxLeak,
          tir: false,
          leaked: true,
          isExitLeak: true,
        });
        break;
      }
      x = xHit;
      y = yHit;
      slope = -slope;
    }
  }

  return {
    canGuide,
    na,
    criticalAngle,
    acceptanceAngle,
    theta0,
    thetaCore,
    wallIncidence,
    isGuided,
    bounces,
    segments,
    // Relative transmitted power approximation (Fresnel entry loss + guided/leaky factor)
    transmittance: isGuided ? 0.96 : canGuide ? 0.08 : 0.0,
  };
}

/**
 * Extended Malus's Law solver supporting unpolarised, linear polarised, and circular polarised input.
 */
export function malusLawExtended(
  theta1Deg,
  analyserDeg,
  hasMiddle = false,
  midDeg = 45,
  sourceType = 'unpolarised',
  sourceAngleDeg = 0
) {
  const I0 = 1.0;
  let I1 = 0.5 * I0;
  if (sourceType === 'linear') {
    const c0 = Math.cos(degToRad(theta1Deg - sourceAngleDeg));
    I1 = I0 * c0 * c0;
  } else if (sourceType === 'circular') {
    I1 = 0.5 * I0;
  }
  if (!hasMiddle) {
    const c = Math.cos(degToRad(analyserDeg - theta1Deg));
    const Iout = I1 * c * c;
    return { I0, I1, Imid: null, Iout, ratio: Iout / I0 };
  }
  const cMid = Math.cos(degToRad(midDeg - theta1Deg));
  const Imid = I1 * cMid * cMid;
  const cOut = Math.cos(degToRad(analyserDeg - midDeg));
  const Iout = Imid * cOut * cOut;
  return { I0, I1, Imid, Iout, ratio: Iout / I0 };
}

/**
 * Recursively dispose geometries, materials, and canvas/image textures inside an Object3D.
 */
export function disposeObject3D(obj) {
  if (!obj) return;
  const disposedGeoms = new Set();
  const disposedMats = new Set();
  const disposedTex = new Set();

  obj.traverse((child) => {
    if (child.geometry && !disposedGeoms.has(child.geometry)) {
      disposedGeoms.add(child.geometry);
      child.geometry.dispose();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!mat || disposedMats.has(mat)) continue;
        disposedMats.add(mat);
        for (const key of Object.keys(mat)) {
          const val = mat[key];
          if (val && val.isTexture && !disposedTex.has(val)) {
            disposedTex.add(val);
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

/**
 * Create a glowing cylinder beam connecting 3D points p1 and p2.
 */
export function createBeamMesh(p1, p2, radius = 0.045, color = 0x38bdf8, opacity = 0.95) {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const geom = new THREE.CylinderGeometry(radius, radius, Math.max(len, 0.001), 10, 1, false);
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: opacity > 0.75,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  positionCylinderBetween(mesh, p1, p2, radius);
  return mesh;
}

/**
 * Update an existing unit-height or cylinder beam mesh to connect p1 and p2.
 */
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
export function positionCylinderBetween(mesh, p1, p2, radius = null) {
  _dir.subVectors(p2, p1);
  const len = _dir.length();
  if (len < 1e-5) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  mesh.position.copy(p1).addScaledVector(_dir, 0.5);
  _dir.normalize();
  mesh.quaternion.setFromUnitVectors(_up, _dir);
  // Expect base geometry height = 1 if reusing dynamically, otherwise scale Y appropriately.
  if (mesh.userData.unitCylinder) {
    const r = radius ?? mesh.userData.radius ?? 0.04;
    mesh.scale.set(r, len, r);
  }
}

/**
 * Create a reusable unit-length beam group with bright core + soft additive glow halo.
 */
export function createLaserRay(color = 0x38bdf8, radius = 0.036, glowRadius = 0.095) {
  const group = new THREE.Group();
  const coreGeom = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  const coreMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const core = new THREE.Mesh(coreGeom, coreMat);
  core.userData.unitCylinder = true;
  core.userData.radius = radius;

  const haloGeom = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  const haloMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Mesh(haloGeom, haloMat);
  halo.userData.unitCylinder = true;
  halo.userData.radius = glowRadius;

  group.add(halo, core);
  group.userData.core = core;
  group.userData.halo = halo;

  group.setEndpoints = (p1, p2, opacity = 1.0, hexColor = null) => {
    const dist = p1.distanceTo(p2);
    if (dist < 1e-4 || opacity <= 0.01) {
      group.visible = false;
      return;
    }
    group.visible = true;
    positionCylinderBetween(core, p1, p2, radius);
    positionCylinderBetween(halo, p1, p2, glowRadius);
    coreMat.opacity = Math.min(1, 0.96 * opacity);
    haloMat.opacity = Math.min(0.45, 0.26 * opacity);
    if (hexColor !== null) {
      coreMat.color.set(hexColor);
      haloMat.color.set(hexColor);
    }
  };

  return group;
}

/**
 * Create a dashed line segment between p1 and p2.
 */
export function createDashedLine(p1, p2, color = 0x94a3b8, dashSize = 0.22, gapSize = 0.14, opacity = 0.85) {
  const geom = new THREE.BufferGeometry().setFromPoints([p1.clone(), p2.clone()]);
  const mat = new THREE.LineDashedMaterial({
    color,
    dashSize,
    gapSize,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const line = new THREE.Line(geom, mat);
  line.computeLineDistances();
  line.setEndpoints = (a, b, newColor = null, newOpacity = null) => {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    line.computeLineDistances();
    if (newColor !== null) mat.color.set(newColor);
    if (newOpacity !== null) mat.opacity = newOpacity;
  };
  return line;
}

/**
 * Create a crisp floating canvas-sprite text label.
 */
export function createTextSprite(text, options = {}) {
  const {
    fontSize = 36,
    color = '#e2e8f0',
    bg = 'rgba(8, 13, 24, 0.78)',
    borderColor = 'rgba(148, 163, 184, 0.35)',
    paddingX = 16,
    paddingY = 9,
    scale = 0.0115,
    fontWeight = '600',
    mono = true,
  } = options;

  const displayText = translateText(text);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `${fontWeight} ${fontSize}px ${mono ? "'JetBrains Mono', 'Noto Sans TC', 'Noto Sans SC', monospace" : "'Inter', 'Noto Sans TC', 'Noto Sans SC', sans-serif"}`;
  ctx.font = font;
  const metrics = ctx.measureText(displayText);
  const w = Math.ceil(metrics.width + paddingX * 2);
  const h = Math.ceil(fontSize + paddingY * 2);
  canvas.width = Math.max(4, w);
  canvas.height = Math.max(4, h);

  // Rounded pill background
  const r = Math.min(12, h / 2);
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.fill();
  }
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.stroke();
  }

  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(displayText, w / 2, h / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(w * scale, h * scale, 1);
  sprite.renderOrder = 25;
  return sprite;
}
