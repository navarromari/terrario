import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadBugTexture, loadPainterlyBumpTexture, disposeOwnedTexture } from './bugTextures.js';

function normalizeForMerge(rawGeo) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  Object.keys(g.attributes).forEach((key) => {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  });
  return g;
}

/**
 * Gently bowed tapered chitin segment along Y (-0.5..+0.5) with watertight end caps.
 */
function buildCurvedTubeY(baseR, midR, tipR, bowX, bowZ = 0, radialSegs = 10, heightSegs = 8) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= heightSegs; j++) {
    const t = j / heightSegs;
    const y = t - 0.5;
    const r =
      t < 0.36
        ? THREE.MathUtils.lerp(baseR, midR, Math.sin((t / 0.36) * Math.PI * 0.5))
        : THREE.MathUtils.lerp(midR, tipR, Math.pow((t - 0.36) / 0.64, 0.94));
    const swell = 1 + Math.sin(t * Math.PI * 2.5) * 0.04;
    const cx = Math.sin(t * Math.PI) * bowX;
    const cz = Math.sin(t * Math.PI) * bowZ;

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const ang = u * Math.PI * 2;
      positions.push(cx + Math.cos(ang) * r * swell, y, cz + Math.sin(ang) * r * swell);
      uvs.push(u, t);
    }
  }

  const row = radialSegs + 1;
  for (let j = 0; j < heightSegs; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const botC = positions.length / 3;
  positions.push(0, -0.5, 0);
  uvs.push(0.5, 0);
  for (let i = 0; i < radialSegs; i++) indices.push(botC, i, i + 1);

  const topC = positions.length / 3;
  const topOff = heightSegs * row;
  positions.push(0, 0.5, 0);
  uvs.push(0.5, 1);
  for (let i = 0; i < radialSegs; i++) indices.push(topC, topOff + i + 1, topOff + i);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight tapered organic tube swept along any 3D CatmullRomCurve3 using
 * parallel transport frames (zero twist) with closed end caps.
 */
function buildTaperedCurveTube(curve, segs, radial, radiusFn, scaleX = 1, scaleY = 1) {
  const frames = curve.computeFrenetFrames(segs, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[j];
    const B = frames.binormals[j];
    const r = Math.max(0.001, radiusFn(t));

    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const ang = u * Math.PI * 2;
      const sinA = Math.sin(ang) * scaleX;
      const cosA = Math.cos(ang) * scaleY;
      positions.push(
        p.x + r * (cosA * N.x + sinA * B.x),
        p.y + r * (cosA * N.y + sinA * B.y),
        p.z + r * (cosA * N.z + sinA * B.z)
      );
      uvs.push(u, t);
    }
  }

  const row = radial + 1;
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Tangent T = N x B -> check: as i increases, moves along (-sin*N + cos*B); as j increases, moves along T
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const p0 = curve.getPointAt(0);
  const botC = positions.length / 3;
  positions.push(p0.x, p0.y, p0.z);
  uvs.push(0.5, 0);
  for (let i = 0; i < radial; i++) indices.push(botC, i, i + 1);

  const p1 = curve.getPointAt(1);
  const topC = positions.length / 3;
  const topOff = segs * row;
  positions.push(p1.x, p1.y, p1.z);
  uvs.push(0.5, 1);
  for (let i = 0; i < radial; i++) indices.push(topC, topOff + i + 1, topOff + i);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight double-walled sculpted beetle elytron half (side = -1 left, +1 right)
 * with real shell thickness, gently beveled outer epipleural rim, and clean
 * straight central suture seam so even open wing-cases look solid in 3D.
 */
export function createWatertightElytronHalfGeometry(
  side,
  { rx = 0.225, ry = 0.168, rz = 0.25, thickness = 0.012, rearTaper = 0.1, frontSquare = 0.18 } = {}
) {
  const uSegs = 18;
  const vSegs = 22;
  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPt = (u, v, isInner) => {
    const zNorm = 1 - 2 * v; // +1 front (+Z) -> -1 rear (-Z)
    // Gentle squaring at front shoulders, subtle sleek taper toward rear apex
    const shoulder = zNorm > 0 ? 1 + frontSquare * Math.pow(zNorm, 2.2) * (1 - zNorm * 0.7) : 1 - rearTaper * (-zNorm);
    const latEnv = Math.sqrt(Math.max(0.012, 1 - Math.pow(Math.abs(zNorm), 2.15)));
    const alpha = u * Math.PI * 0.5; // 0 = suture, PI/2 = outer epipleural flank
    const sinA = Math.sin(alpha);
    const cosA = Math.cos(alpha);

    const tOff = isInner ? thickness : 0;
    const effRx = Math.max(0.008, rx * shoulder - tOff);
    const effRy = Math.max(0.008, ry - tOff);
    const effRz = Math.max(0.01, rz - tOff * 0.7);

    // Tiny beveled rim roll right along outer epipleural edge (u -> 1)
    const rimFlare = !isInner && u > 0.88 ? Math.sin(((u - 0.88) / 0.12) * Math.PI * 0.5) * 0.006 * latEnv : 0;

    const x = side * (sinA * effRx * latEnv + rimFlare);
    const y = Math.pow(cosA, 0.9) * effRy * latEnv;
    const z = zNorm * effRz;

    const uvU = 0.5 + side * sinA * latEnv * 0.46;
    const uvV = 0.5 + zNorm * 0.46;
    return [x, y, z, uvU, uvV];
  };

  const row = uSegs + 1;
  const layerVerts = row * (vSegs + 1);

  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, false);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, true);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }

  // Outer surface winding verified per side:
  // side=+1: (b-a)=(+X), (c-a)=(-Z) -> (+X) x (-Z) = +Y outward
  // side=-1: (c-a)=(-Z), (b-a)=(-X) -> (-Z) x (-X) = +Y outward
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (side > 0) {
        indices.push(a, b, c);
        indices.push(b, d, c);
      } else {
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
  }
  // Inner surface (reversed)
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = layerVerts + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      if (side > 0) {
        indices.push(a, c, b);
        indices.push(b, c, d);
      } else {
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }
  }

  // Stitch all 4 edges watertight
  const stitchEdge = (idxA, idxB, flip) => {
    for (let k = 0; k < idxA.length - 1; k++) {
      const o0 = idxA[k];
      const o1 = idxA[k + 1];
      const i0 = idxB[k];
      const i1 = idxB[k + 1];
      if (!flip) {
        indices.push(o0, i0, o1);
        indices.push(o1, i0, i1);
      } else {
        indices.push(o0, o1, i0);
        indices.push(o1, i1, i0);
      }
    }
  };
  const range = (n, fn) => Array.from({ length: n }, (_, k) => fn(k));
  const sutO = range(vSegs + 1, (j) => j * row);
  const sutI = sutO.map((x) => x + layerVerts);
  const rimO = range(vSegs + 1, (j) => j * row + uSegs);
  const rimI = rimO.map((x) => x + layerVerts);
  const frO = range(uSegs + 1, (i) => i);
  const frI = frO.map((x) => x + layerVerts);
  const bkO = range(uSegs + 1, (i) => vSegs * row + i);
  const bkI = bkO.map((x) => x + layerVerts);

  stitchEdge(sutO, sutI, side > 0);
  stitchEdge(rimO, rimI, side < 0);
  stitchEdge(frO, frI, side > 0);
  stitchEdge(bkO, bkI, side < 0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight double-walled full beetle elytra dome with subtle medial suture
 * crease, micro longitudinal contour, and beveled outer rim (Stag Beetle).
 */
export function createWatertightFullElytraGeometry({ rx = 0.175, ry = 0.132, rz = 0.285, thickness = 0.012 } = {}) {
  const uSegs = 36;
  const vSegs = 24;
  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPt = (u, v, isInner) => {
    const zNorm = 1 - 2 * v; // +1 front -> -1 rear
    const latEnv = Math.sqrt(Math.max(0.012, 1 - Math.pow(Math.abs(zNorm), 2.25)));
    const shoulder = zNorm > 0 ? 1 + 0.14 * Math.pow(zNorm, 1.8) * (1 - zNorm * 0.65) : 1 - 0.1 * Math.pow(-zNorm, 1.6);
    const alpha = (u - 0.5) * Math.PI; // -PI/2 left -> +PI/2 right
    const sinA = Math.sin(alpha);
    const cosA = Math.max(0, Math.cos(alpha));

    // Delicate recessed medial suture groove down center seam (u = 0.5)
    const suture = !isInner ? Math.exp(-Math.pow((u - 0.5) / 0.025, 2)) * 0.006 * latEnv : 0;
    const tOff = isInner ? thickness : 0;
    const effRx = Math.max(0.008, rx * shoulder - tOff);
    const effRy = Math.max(0.008, ry - tOff);
    const effRz = Math.max(0.01, rz - tOff * 0.7);
    const rimFlare = !isInner && Math.abs(u - 0.5) > 0.42 ? ((Math.abs(u - 0.5) - 0.42) / 0.08) * 0.007 * latEnv : 0;

    const x = sinA * effRx * latEnv + Math.sign(sinA) * rimFlare;
    const y = Math.pow(cosA, 0.88) * effRy * latEnv - suture;
    const z = zNorm * effRz;

    const uvU = 0.5 + sinA * latEnv * 0.46;
    const uvV = 0.5 + zNorm * 0.46;
    return [x, y, z, uvU, uvV];
  };

  const row = uSegs + 1;
  const layerVerts = row * (vSegs + 1);
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, false);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, true);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }

  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = layerVerts + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const stitch = (o, inn, flip) => {
    for (let k = 0; k < o.length - 1; k++) {
      if (flip) {
        indices.push(o[k], o[k + 1], inn[k]);
        indices.push(o[k + 1], inn[k + 1], inn[k]);
      } else {
        indices.push(o[k], inn[k], o[k + 1]);
        indices.push(o[k + 1], inn[k], inn[k + 1]);
      }
    }
  };
  const range = (n, fn) => Array.from({ length: n }, (_, k) => fn(k));
  const leftO = range(vSegs + 1, (j) => j * row);
  const rightO = range(vSegs + 1, (j) => j * row + uSegs);
  const frO = range(uSegs + 1, (i) => i);
  const bkO = range(uSegs + 1, (i) => vSegs * row + i);
  stitch(leftO, leftO.map((x) => x + layerVerts), false);
  stitch(rightO, rightO.map((x) => x + layerVerts), true);
  stitch(frO, frO.map((x) => x + layerVerts), true);
  stitch(bkO, bkO.map((x) => x + layerVerts), false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Plump sculpted beetle pronotum shield with gently beveled side flanges
 * hugging the elytra shoulder and head collar.
 */
export function createSculptedPronotumGeometry({ rx = 0.16, ry = 0.105, rz = 0.105, isStag = false } = {}) {
  const geo = new THREE.SphereGeometry(1, 28, 18);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const sideMask = Math.pow(Math.abs(x), 1.8);
    // Slight lateral flange & front gentle collar arch
    const flange = sideMask * (isStag ? 0.12 : 0.08);
    const frontPinch = z > 0 ? 1 - z * (isStag ? 0.08 : 0.16) : 1;
    const flattenBottom = y < 0 ? 0.48 : 1.0;

    x = x * rx * (frontPinch + flange * 0.5);
    y = y * ry * flattenBottom;
    z = z * rz;

    pos.setXYZ(i, x, y, z);
    uv.setXY(i, 0.5 + (x / (rx * 1.1)) * 0.46, 0.5 + (z / rz) * 0.46);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solid sculpted beetle sternum + abdomen underbody with 6 rounded coxal hip
 * socket bosses directly covering each walking IKLeg attachment point.
 */
export function createSculptedBeetleUnderbody(hipSpecs, { rx = 0.175, ry = 0.068, rz = 0.225, yCenter = 0.068, zCenter = -0.028 }, mat, jointMat, disposables) {
  const group = new THREE.Group();

  const coreGeo = new THREE.SphereGeometry(1, 20, 14);
  const cp = coreGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i);
    const y = cp.getY(i);
    const z = cp.getZ(i);
    cp.setXYZ(i, x * rx, y * ry * (y < 0 ? 0.68 : 1.0), z * rz);
  }
  coreGeo.computeVertexNormals();
  disposables.push(coreGeo);
  const core = new THREE.Mesh(coreGeo, mat);
  core.position.set(0, yCenter, zCenter);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  const socketGeo = new THREE.SphereGeometry(0.022, 10, 8);
  socketGeo.scale(1.15, 0.85, 0.98);
  disposables.push(socketGeo);
  hipSpecs.forEach((p) => {
    for (const side of [-1, 1]) {
      const sock = new THREE.Mesh(socketGeo, jointMat);
      sock.position.set(side * (p.xHip - 0.008), p.yHip ?? yCenter, p.zHip);
      sock.castShadow = true;
      group.add(sock);
    }
  });

  return group;
}

/**
 * Curved tapered beetle IKLeg assets (Y = -0.5..+0.5) with muscular femur,
 * apical tibial spurs (plus outer digging teeth for Stag Beetle), knee ball,
 * and tapered claw foot.
 */
export function createBeetleWalkingLegAssets(thickness = 0.011, { isStag = false } = {}) {
  const femurGeo = buildCurvedTubeY(thickness * 1.15, thickness * 1.48, thickness * 0.94, thickness * 0.72, 0, 8, 8);

  const tibParts = [
    normalizeForMerge(buildCurvedTubeY(thickness * 0.9, thickness * 0.74, thickness * 0.28, -thickness * 0.56, 0, 8, 8))
  ];
  // Apical tibial spurs
  for (const s of [-1, 1]) {
    const spur = new THREE.ConeGeometry(thickness * 0.28, thickness * 1.6, 5);
    spur.rotateZ(s * 0.48);
    spur.translate(s * thickness * 0.34, 0.42, thickness * 0.16);
    tibParts.push(normalizeForMerge(spur));
  }
  if (isStag) {
    // Signature outer digging teeth along stag beetle tibia
    for (let i = 0; i < 3; i++) {
      const tooth = new THREE.ConeGeometry(thickness * 0.36, thickness * 1.9, 5);
      tooth.rotateZ(-1.62);
      tooth.translate(thickness * 0.95, -0.18 + i * 0.24, 0);
      tibParts.push(normalizeForMerge(tooth));
    }
  }
  const tibiaGeo = mergeGeometries(tibParts, false);
  tibParts.forEach((p) => p.dispose());

  const jointGeo = new THREE.SphereGeometry(thickness * 1.0, 8, 8);
  const footGeo = new THREE.ConeGeometry(thickness * 0.38, thickness * 1.55, 6);
  footGeo.rotateX(Math.PI);

  return { femurGeo, tibiaGeo, jointGeo, footGeo };
}

/* ============================================================================
 * SEVEN-SPOT LADYBUG (Coccinella septempunctata)
 * ============================================================================ */

function drawFeatheredSpot(ctx, x, y, rx, ry, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const g = ctx.createRadialGradient(0, 0, Math.min(rx, ry) * 0.7, 0, 0, Math.max(rx, ry));
  g.addColorStop(0, 'rgba(18, 12, 10, 1)');
  g.addColorStop(0.84, 'rgba(22, 15, 12, 0.96)');
  g.addColorStop(1, 'rgba(35, 18, 10, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function createLadybugElytraMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Rich glossy scarlet-vermilion elytra
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.44, 24, size * 0.5, size * 0.5, size * 0.52);
  grad.addColorStop(0.0, '#f04210');
  grad.addColorStop(0.38, '#da2e08');
  grad.addColorStop(0.74, '#b81d04');
  grad.addColorStop(1.0, '#7c1003');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Crisp suture seam
  ctx.strokeStyle = 'rgba(22, 12, 10, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx, 12);
  ctx.lineTo(cx, size - 12);
  ctx.stroke();

  // Scutellum
  ctx.fillStyle = '#14100f';
  ctx.beginPath();
  ctx.moveTo(cx - 22, 30);
  ctx.lineTo(cx + 22, 30);
  ctx.lineTo(cx, 72);
  ctx.closePath();
  ctx.fill();

  // Crisp ivory flashes flanking scutellum
  ctx.fillStyle = '#faf3de';
  ctx.beginPath();
  ctx.ellipse(cx - 26, 48, 13, 6.5, -0.35, 0, Math.PI * 2);
  ctx.ellipse(cx + 26, 48, 13, 6.5, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Authentic 1-4-2 seven-spot layout
  [
    [0, 108, 33, 28, 0],
    [-90, 232, 36, 32, -0.2],
    [90, 232, 36, 32, 0.2],
    [-176, 256, 28, 32, -0.4],
    [176, 256, 28, 32, 0.4],
    [-92, 368, 32, 29, 0.18],
    [92, 368, 32, 29, -0.18]
  ].forEach(([ox, y, rx, ry, rot]) => drawFeatheredSpot(ctx, cx + ox, y, rx, ry, rot));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLadybugPronotumMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181312';
  ctx.fillRect(0, 0, size, size);

  // Two crisp organic ivory-cream anterolateral corner patches
  [
    [96, 148, -0.32],
    [size - 96, 148, 0.32]
  ].forEach(([px, py, rot]) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(0, 0, 28, 0, 0, 74);
    g.addColorStop(0, '#fcf6e4');
    g.addColorStop(0.84, '#f3e8cb');
    g.addColorStop(1, 'rgba(24, 19, 18, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, 76, 54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLadybugHindwingMap() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0.0, '#6a4628');
  g.addColorStop(0.55, '#9d6c3d');
  g.addColorStop(1.0, '#c89b6a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(42, 24, 10, 0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(20, 24 + i * 22);
    ctx.quadraticCurveTo(size * 0.5, 45 + i * 38, size - 18, 85 + i * 40);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLadybugMaterials() {
  const elytraTex = loadBugTexture('ladybug-elytra.png', createLadybugElytraMap());
  const pronotumTex = createLadybugPronotumMap();
  const hindwingTex = createLadybugHindwingMap();
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.0032 } : {};

  const elytraMat = new THREE.MeshPhysicalMaterial({
    map: elytraTex,
    ...bOpt,
    roughness: 0.42,
    metalness: 0.0,
    clearcoat: 0.24,
    clearcoatRoughness: 0.34,
    envMapIntensity: 0.3,
    side: THREE.FrontSide
  });
  elytraMat.userData = { storybookStyled: true };
  elytraMat.customProgramCacheKey = () => 'ladybug-elytra-v1';
  elytraMat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float edgeMask = smoothstep(0.28, 0.49, abs(vMapUv.x - 0.5));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.35 + 0.28, 0.2, 1.15);
        outgoingLight += vec3(0.58, 0.14, 0.05) * edgeMask * litAmt * 0.18;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  elytraMat.needsUpdate = true;

  const pronotumMat = new THREE.MeshPhysicalMaterial({
    map: pronotumTex,
    ...bOpt,
    roughness: 0.52,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.26
  });
  const wingMat = new THREE.MeshPhysicalMaterial({
    map: hindwingTex,
    roughness: 0.38,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide
  });
  const blackMat = new THREE.MeshPhysicalMaterial({
    color: 0x191413,
    ...bOpt,
    roughness: 0.54,
    clearcoat: 0.14,
    clearcoatRoughness: 0.44,
    envMapIntensity: 0.26
  });
  const paleSpotMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbf4e0,
    roughness: 0.56,
    clearcoat: 0.12,
    envMapIntensity: 0.24
  });
  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0x221b18,
    roughness: 0.56,
    clearcoat: 0.14,
    envMapIntensity: 0.26
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b2a20,
    roughness: 0.58,
    clearcoat: 0.12,
    envMapIntensity: 0.26
  });
  const antennaMat = new THREE.MeshPhysicalMaterial({
    color: 0x6c4328,
    roughness: 0.54,
    clearcoat: 0.14,
    envMapIntensity: 0.26
  });

  [pronotumMat, wingMat, blackMat, paleSpotMat, legMat, footMat, antennaMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });

  const textures = [elytraTex, pronotumTex, hindwingTex];
  return {
    elytraMat,
    pronotumMat,
    wingMat,
    blackMat,
    paleSpotMat,
    legMat,
    footMat,
    antennaMat,
    textures,
    dispose: () => {
      textures.forEach((t) => disposeOwnedTexture(t));
      [elytraMat, pronotumMat, wingMat, blackMat, paleSpotMat, legMat, footMat, antennaMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Curved organic beetle hindwing outline (replaces raw CircleGeometry).
 */
export function createLadybugHindwingGeometry(side) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(side * 0.08, 0.03, side * 0.16, -0.04);
  shape.quadraticCurveTo(side * 0.17, -0.18, side * 0.09, -0.32);
  shape.quadraticCurveTo(side * 0.02, -0.34, 0, -0.2);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 16);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, x, Math.sin(Math.abs(x) * 8) * 0.004, z);
    uv.setXY(i, Math.min(1, Math.abs(x) / 0.17), Math.min(1, Math.abs(z) / 0.34));
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smoothly curved tapered clavate ladybug antenna.
 */
export function createClavateAntennaGeometry(side) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(side * 0.015, 0.004, 0.016),
    new THREE.Vector3(side * 0.028, 0.008, 0.034)
  ]);
  return buildTaperedCurveTube(curve, 10, 7, (t) => (t < 0.7 ? THREE.MathUtils.lerp(0.0055, 0.0042, t / 0.7) : THREE.MathUtils.lerp(0.0042, 0.0095, Math.sin(((t - 0.7) / 0.3) * Math.PI * 0.75))));
}

/* ============================================================================
 * EUROPEAN STAG BEETLE (Lucanus cervus — male)
 * ============================================================================ */

function createStagElytraMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Rich glossy mahogany-chestnut elytra
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.44, 24, size * 0.5, size * 0.5, size * 0.54);
  grad.addColorStop(0.0, '#852915');
  grad.addColorStop(0.45, '#641d0f');
  grad.addColorStop(0.82, '#431208');
  grad.addColorStop(1.0, '#2a0b05');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle longitudinal elytral micro-striae
  ctx.strokeStyle = 'rgba(26, 8, 4, 0.22)';
  ctx.lineWidth = 2;
  for (let x = 28; x < size - 28; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 24);
    ctx.quadraticCurveTo(x + (x < size * 0.5 ? -10 : 10), size * 0.5, size * 0.5 + (x - size * 0.5) * 0.72, size - 22);
    ctx.stroke();
  }

  // Crisp suture seam
  ctx.strokeStyle = 'rgba(20, 7, 4, 0.9)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 10);
  ctx.lineTo(size * 0.5, size - 10);
  ctx.stroke();

  // Dark scutellum triangle
  ctx.fillStyle = '#1b0f0c';
  ctx.beginPath();
  ctx.moveTo(size * 0.5 - 26, 22);
  ctx.lineTo(size * 0.5 + 26, 22);
  ctx.lineTo(size * 0.5, 68);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStagBeetleMaterials() {
  const elytraTex = loadBugTexture('stag-elytra.png', createStagElytraMap());
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.0042 } : {};

  const elytraMat = new THREE.MeshPhysicalMaterial({
    map: elytraTex,
    ...bOpt,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.38,
    envMapIntensity: 0.28,
    side: THREE.FrontSide
  });
  elytraMat.userData = { storybookStyled: true };
  elytraMat.customProgramCacheKey = () => 'stag-elytra-v1';
  elytraMat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float edgeMask = smoothstep(0.28, 0.49, abs(vMapUv.x - 0.5));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.4 + 0.24, 0.2, 1.15);
        outgoingLight += vec3(0.42, 0.11, 0.05) * edgeMask * litAmt * 0.18;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  elytraMat.needsUpdate = true;

  const thoraxMat = new THREE.MeshPhysicalMaterial({
    color: 0x221512,
    ...bOpt,
    roughness: 0.54,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.44,
    envMapIntensity: 0.26
  });
  const antlerMat = new THREE.MeshPhysicalMaterial({
    color: 0x711e12,
    ...bOpt,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.38,
    envMapIntensity: 0.28
  });
  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0x331610,
    roughness: 0.54,
    clearcoat: 0.16,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.26
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e0c08,
    roughness: 0.56,
    clearcoat: 0.14,
    clearcoatRoughness: 0.44,
    envMapIntensity: 0.26
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x090707,
    roughness: 0.05,
    clearcoat: 1.0
  });

  [thoraxMat, antlerMat, legMat, footMat, eyeMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });

  return {
    elytraMat,
    thoraxMat,
    antlerMat,
    legMat,
    footMat,
    eyeMat,
    textures: [elytraTex],
    dispose: () => {
      disposeOwnedTexture(elytraTex);
      [elytraMat, thoraxMat, antlerMat, legMat, footMat, eyeMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Sculpted crested Lucanus cervus male head with raised occipital/supra-orbital
 * ridges, glossy eyes, elbowed lamellate fan antennae, and sculpted tapered
 * organic antler mandibles with forked Y-apex + median wrestling tooth.
 */
export function buildSculptedStagHeadAndAntlers(mats, disposables) {
  const headGroup = new THREE.Group();

  // Broad crested rectangular-shielded male head
  const headGeo = new THREE.SphereGeometry(1, 24, 16);
  const hp = headGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i);
    let y = hp.getY(i);
    let z = hp.getZ(i);
    // Subtle raised occipital & supra-orbital rim crest along top/back edges
    const crest = y > 0.25 && (Math.abs(x) > 0.4 || z < -0.25) ? 1.18 : 1.0;
    const flatBottom = y < 0 ? 0.62 : 1.0;
    hp.setXYZ(i, x * 0.146, y * 0.068 * flatBottom * crest, z * 0.082);
  }
  headGeo.computeVertexNormals();
  disposables.push(headGeo);
  const headMesh = new THREE.Mesh(headGeo, mats.thoraxMat);
  headMesh.position.set(0, 0.006, 0.032);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headGroup.add(headMesh);

  // Glossy compound eyes + elbowed curved antennae with sculpted 4-blade fan clubs
  const eyeGeo = new THREE.SphereGeometry(0.019, 12, 10);
  const bladeGeo = new THREE.BoxGeometry(0.018, 0.004, 0.0065);
  disposables.push(eyeGeo, bladeGeo);

  const antennae = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.eyeMat);
    eye.position.set(side * 0.126, 0.006, 0.046);
    headGroup.add(eye);

    const antPivot = new THREE.Group();
    antPivot.position.set(side * 0.094, -0.006, 0.068);

    const antCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.048, 0.004, 0.018),
      new THREE.Vector3(side * 0.06, 0.008, 0.056),
      new THREE.Vector3(side * 0.064, 0.008, 0.082)
    ]);
    const antGeo = buildTaperedCurveTube(antCurve, 14, 7, (t) =>
      THREE.MathUtils.lerp(0.0065, 0.0042, t)
    );
    disposables.push(antGeo);
    const antMesh = new THREE.Mesh(antGeo, mats.legMat);
    antMesh.castShadow = true;
    antPivot.add(antMesh);

    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(bladeGeo, mats.antlerMat);
      blade.position.set(side * (0.066 + (side > 0 ? k : -k) * 0.001), 0.008, 0.072 + k * 0.0075);
      blade.rotation.y = side * 0.15;
      antPivot.add(blade);
    }

    headGroup.add(antPivot);
    antennae.push({ side, pivot: antPivot });
  }

  // Sculpted tapered curved antler mandibles with forked Y-apex & inner serrations
  const mandibles = [];
  for (const side of [-1, 1]) {
    const mPivot = new THREE.Group();
    mPivot.position.set(side * 0.07, -0.004, 0.08);

    const mainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.048, 0.008, 0.078),
      new THREE.Vector3(side * 0.068, 0.022, 0.165),
      new THREE.Vector3(side * 0.036, 0.03, 0.242),
      new THREE.Vector3(side * 0.008, 0.028, 0.282)
    ]);
    const mainGeo = buildTaperedCurveTube(mainCurve, 20, 10, (t) =>
      t < 0.25
        ? THREE.MathUtils.lerp(0.026, 0.018, t / 0.25)
        : THREE.MathUtils.lerp(0.018, 0.004, Math.pow((t - 0.25) / 0.75, 0.92))
    );

    const parts = [normalizeForMerge(mainGeo)];
    mainGeo.dispose();

    // Sculpted upper tine of the forked Y-apex
    const forkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04, 0.029, 0.236),
      new THREE.Vector3(side * 0.024, 0.046, 0.264),
      new THREE.Vector3(side * 0.01, 0.056, 0.288)
    ]);
    const forkGeo = buildTaperedCurveTube(forkCurve, 10, 8, (t) => THREE.MathUtils.lerp(0.0105, 0.0022, t));
    parts.push(normalizeForMerge(forkGeo));
    forkGeo.dispose();

    // Prominent curved inner median wrestling tooth
    const toothCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.064, 0.02, 0.158),
      new THREE.Vector3(side * 0.032, 0.024, 0.168),
      new THREE.Vector3(side * 0.012, 0.025, 0.174)
    ]);
    const toothGeo = buildTaperedCurveTube(toothCurve, 8, 7, (t) => THREE.MathUtils.lerp(0.011, 0.002, t));
    parts.push(normalizeForMerge(toothGeo));
    toothGeo.dispose();

    // 3 subtle inner serration denticles between base and median tooth
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const dent = new THREE.ConeGeometry(0.0045, 0.014, 5);
      dent.rotateZ(side * Math.PI * 0.52);
      dent.translate(side * (0.046 + sIdx * 0.006), 0.012 + sIdx * 0.002, 0.095 + sIdx * 0.02);
      parts.push(normalizeForMerge(dent));
      dent.dispose();
    }

    const antlerGeo = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    disposables.push(antlerGeo);

    const antlerMesh = new THREE.Mesh(antlerGeo, mats.antlerMat);
    antlerMesh.castShadow = true;
    antlerMesh.receiveShadow = true;
    mPivot.add(antlerMesh);

    headGroup.add(mPivot);
    mandibles.push({ side, pivot: mPivot });
  }

  return { headGroup, antennae, mandibles };
}
