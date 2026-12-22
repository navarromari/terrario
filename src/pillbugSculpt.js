import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadBugTexture, loadPainterlyBumpTexture, disposeOwnedTexture } from './bugTextures.js';

/**
 * Compact, sleek ovoid dome proportions inspired by the user's reference
 * Armadillidium vulgare render (length : width ≈ 1.85 : 1.0, nested flush plates).
 *   0: small glossy espresso cephalon nestled inside Pereonite 1's collar
 *   1..7: 7 thick solid beveled pereonites (each carries 1 pair of spiny amber IK legs)
 *   8..12: 5 tighter rear pleonites tapering to a smooth flush rounded pleotelson dome
 */
export const PILLBUG_DOME_SPECS = {
  head: {
    w: 0.208,
    h: 0.112,
    l: 0.136,
    rideHeight: 0.056
  },
  pereonites: [
    { w: 0.258, h: 0.128, l: 0.098, thickness: 0.011, flare: 0.014, spacing: 0.044, frontSweep: 0.022, rideHeight: 0.058 },
    { w: 0.292, h: 0.146, l: 0.096, thickness: 0.011, flare: 0.015, spacing: 0.05, frontSweep: 0.014, rideHeight: 0.059 },
    { w: 0.308, h: 0.156, l: 0.096, thickness: 0.011, flare: 0.016, spacing: 0.052, frontSweep: 0.008, rideHeight: 0.06 },
    { w: 0.312, h: 0.158, l: 0.096, thickness: 0.011, flare: 0.016, spacing: 0.052, frontSweep: 0.004, rideHeight: 0.06 },
    { w: 0.302, h: 0.151, l: 0.094, thickness: 0.01, flare: 0.015, spacing: 0.05, frontSweep: 0, rideHeight: 0.059 },
    { w: 0.28, h: 0.138, l: 0.09, thickness: 0.01, flare: 0.013, spacing: 0.047, frontSweep: 0, rideHeight: 0.058 },
    { w: 0.248, h: 0.12, l: 0.084, thickness: 0.0095, flare: 0.011, spacing: 0.043, frontSweep: 0, rideHeight: 0.057 }
  ],
  pleonites: [
    { w: 0.214, h: 0.102, l: 0.068, thickness: 0.0085, flare: 0.008, spacing: 0.034, rideHeight: 0.055 },
    { w: 0.184, h: 0.086, l: 0.062, thickness: 0.008, flare: 0.006, spacing: 0.03, rideHeight: 0.054 },
    { w: 0.152, h: 0.072, l: 0.056, thickness: 0.0075, flare: 0.005, spacing: 0.026, rideHeight: 0.053 },
    { w: 0.122, h: 0.058, l: 0.05, thickness: 0.007, flare: 0.004, spacing: 0.024, rideHeight: 0.052 },
    { w: 0.094, h: 0.046, l: 0.054, thickness: 0.0065, flare: 0.002, spacing: 0.022, rideHeight: 0.05, isTelson: true }
  ]
};

/**
 * Builds a true watertight double-walled solid curved armor plate with:
 *   - Full-shouldered dome cross-section
 *   - Rounded bevel lip along the exposed rear rim (catches silky specular highlight)
 *   - Gently rounded epimera side-skirt corners
 *   - Real shell wall thickness (outer + inner surfaces stitched cleanly around all 4 edges)
 *
 * UVs:
 *   u: 0 (left skirt) -> 0.5 (dorsal crown) -> 1 (right skirt)
 *   v: 0 (rear exposed beveled lip, -Z) -> 1 (front tucked edge, +Z)
 */
export function createSolidBeveledTergiteGeometry({
  w,
  h,
  l,
  thickness = 0.01,
  flare = 0.014,
  frontSweep = 0,
  uSegs = 36,
  vSegs = 10
}) {
  const halfW = w * 0.5;
  const positions = [];
  const uvs = [];
  const indices = [];

  const evalSurface = (u, v, isInner) => {
    const alpha = (u - 0.5) * Math.PI; // -PI/2 (left skirt) .. +PI/2 (right skirt)
    const sinA = Math.sin(alpha);
    const cosA = Math.max(0, Math.cos(alpha));
    const sideAmt = Math.pow(1 - cosA, 1.9);

    // Smooth anterior tuck so consecutive plates shingle seamlessly without gaps
    const tuck = 1 - Math.pow(v, 1.85) * 0.068;

    // Full-shouldered rounded arch profile matching reference silhouette
    const archH = Math.pow(cosA, 0.84);

    // Rounded posterior bevel lip (v = 0..0.16) gives crisp silky highlight ridge per plate
    let bevelDrop = 0;
    if (!isInner && v < 0.16) {
      const bt = 1 - v / 0.16;
      bevelDrop = bt * bt * thickness * 0.42;
    }
    // Slight lip flare at rear edge for authentic armor overlap
    const rearLift = !isInner ? Math.pow(1 - v, 2.2) * 0.0045 : 0;

    // Subtle rounded epimera side-skirt corner taper near v=0 and v=1
    const cornerMask = Math.pow(1 - cosA, 3.0);
    const vCenterDist = Math.abs(v - 0.48) * 2; // 0 middle .. 1 ends
    const cornerInset = cornerMask * Math.pow(vCenterDist, 2.4) * 0.008;

    // Gently lower mid-plate epimera skirt slightly for organic scallop
    const skirtDip = Math.sin(v * Math.PI) * 0.012 * cornerMask;

    const zSweep = frontSweep * Math.pow(1 - cosA, 2.0) * v;
    const zRearRound = v < 0.2 ? -cornerMask * (0.2 - v) * 0.045 : 0;
    const z = (v - 0.5) * l + zSweep + zRearRound;

    const rT = isInner ? thickness : 0;
    const effHalfW = Math.max(0.01, halfW * tuck + flare * sideAmt * tuck - rT * Math.abs(sinA) - cornerInset);
    const effH = Math.max(0.008, h * tuck - rT * Math.max(0.15, cosA) - bevelDrop);

    const x = sinA * effHalfW;
    const y = archH * effH + rearLift - Math.pow(v, 2.3) * 0.007 - skirtDip + (isInner ? rT * 0.15 : 0);

    return [x, y, z];
  };

  const row = uSegs + 1;
  const layerVerts = row * (vSegs + 1);

  // Outer dorsal shell (indices 0 .. layerVerts - 1)
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z] = evalSurface(u, v, false);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  // Inner ventral shell (indices layerVerts .. 2*layerVerts - 1)
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z] = evalSurface(u, v, true);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  // Outer faces: (+Z) x (+X) = +Y outward
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Inner faces: opposite winding so normals face inward/ventrally
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = layerVerts + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  // Stitch rear beveled edge (j = 0, facing -Z)
  for (let i = 0; i < uSegs; i++) {
    const o0 = i;
    const o1 = i + 1;
    const in0 = layerVerts + i;
    const in1 = layerVerts + i + 1;
    indices.push(o0, o1, in0);
    indices.push(o1, in1, in0);
  }

  // Stitch front tucked edge (j = vSegs, facing +Z)
  const frontOff = vSegs * row;
  for (let i = 0; i < uSegs; i++) {
    const o0 = frontOff + i;
    const o1 = frontOff + i + 1;
    const in0 = layerVerts + frontOff + i;
    const in1 = layerVerts + frontOff + i + 1;
    indices.push(o0, in0, o1);
    indices.push(o1, in0, in1);
  }

  // Stitch left epimera hem (i = 0, facing -X / down)
  for (let j = 0; j < vSegs; j++) {
    const o0 = j * row;
    const o1 = (j + 1) * row;
    const in0 = layerVerts + o0;
    const in1 = layerVerts + o1;
    indices.push(o0, in0, o1);
    indices.push(o1, in0, in1);
  }

  // Stitch right epimera hem (i = uSegs, facing +X / down)
  for (let j = 0; j < vSegs; j++) {
    const o0 = j * row + uSegs;
    const o1 = (j + 1) * row + uSegs;
    const in0 = layerVerts + o0;
    const in1 = layerVerts + o1;
    indices.push(o0, o1, in0);
    indices.push(o1, in1, in0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 512x512 silky espresso-chocolate to luminous translucent golden-amber chitin texture.
 * Note: CanvasTexture flipY=true means canvas y=0 -> v=1 (front tucked edge),
 * canvas y=size -> v=0 (rear exposed beveled lip).
 */
export function createReferenceChitinTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Across arch U (0 left skirt -> 0.5 dorsal crown -> 1 right skirt)
  const hGrad = ctx.createLinearGradient(0, 0, size, 0);
  hGrad.addColorStop(0.0, '#f2dfb6');   // bright warm-ivory beveled hem
  hGrad.addColorStop(0.035, '#e3c692'); // luminous golden-honey translucent skirt
  hGrad.addColorStop(0.11, '#cfa66c');  // warm amber edge
  hGrad.addColorStop(0.19, '#96683a');  // silky caramel transition
  hGrad.addColorStop(0.28, '#54341c');  // rich chestnut flank
  hGrad.addColorStop(0.38, '#2a1a10');  // deep espresso shoulder
  hGrad.addColorStop(0.5, '#1a100a');   // deep warm espresso-chocolate crown
  hGrad.addColorStop(0.62, '#2a1a10');
  hGrad.addColorStop(0.72, '#54341c');
  hGrad.addColorStop(0.81, '#96683a');
  hGrad.addColorStop(0.89, '#cfa66c');
  hGrad.addColorStop(0.965, '#e3c692');
  hGrad.addColorStop(1.0, '#f2dfb6');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle translucent organic mottling inside the golden-amber lower skirts
  let seed = 91823;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 65; i++) {
    const side = rand() > 0.5 ? 1 : 0;
    const x = side ? size * (0.76 + rand() * 0.22) : size * (0.02 + rand() * 0.22);
    const y = rand() * size;
    const rx = 8 + rand() * 20;
    const ry = 18 + rand() * 44;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(255, 232, 180, 0.08)' : 'rgba(68, 38, 16, 0.08)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Front tucked edge (v=0.72..1.0 -> canvas y=0..0.28*size): deep recessed espresso groove shadow
  const frontAO = ctx.createLinearGradient(0, 0, 0, size * 0.3);
  frontAO.addColorStop(0.0, 'rgba(12, 6, 3, 0.82)');
  frontAO.addColorStop(0.45, 'rgba(16, 8, 4, 0.46)');
  frontAO.addColorStop(1.0, 'rgba(16, 8, 4, 0)');
  ctx.fillStyle = frontAO;
  ctx.fillRect(0, 0, size, size * 0.3);

  // Rear exposed beveled lip (v=0.0..0.11 -> canvas y=0.89*size..size): warm highlight catch + crisp dark contact line
  const rearCatch = ctx.createLinearGradient(0, size * 0.88, 0, size);
  rearCatch.addColorStop(0.0, 'rgba(255, 230, 185, 0)');
  rearCatch.addColorStop(0.55, 'rgba(255, 230, 185, 0.24)');
  rearCatch.addColorStop(0.84, 'rgba(246, 212, 152, 0.34)');
  rearCatch.addColorStop(1.0, 'rgba(34, 18, 9, 0.42)');
  ctx.fillStyle = rearCatch;
  ctx.fillRect(0, size * 0.88, size, size * 0.12);

  // Gentle silky crown specular-tint glaze running softly lengthwise
  const crown = ctx.createLinearGradient(size * 0.36, 0, size * 0.64, 0);
  crown.addColorStop(0, 'rgba(255, 232, 198, 0)');
  crown.addColorStop(0.5, 'rgba(255, 232, 198, 0.06)');
  crown.addColorStop(1, 'rgba(255, 232, 198, 0)');
  ctx.fillStyle = crown;
  ctx.fillRect(size * 0.36, 0, size * 0.28, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Silky satin-glossy espresso-to-translucent-amber chitin material.
 * Marked `userData.storybookStyled = true` so Layer 1 preserves its signature
 * satin sheen and glowing honey-amber epimera skirts.
 */
export function createReferenceChitinMaterial() {
  const map = loadBugTexture('pillbug-chitin.png', createReferenceChitinTexture());
  const bumpMap = loadPainterlyBumpTexture();
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    ...(bumpMap ? { bumpMap, bumpScale: 0.0042 } : {}),
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.24,
    side: THREE.FrontSide
  });

  mat.userData = { storybookStyled: true };
  mat.customProgramCacheKey = () => 'pillbug-ref-chitin-v1';

  mat.onBeforeCompile = (shader) => {
    const patch = `
      {
        // Soft warm honey-amber subsurface glow on the lower translucent epimera skirts
        float edgeMask = smoothstep(0.24, 0.49, abs(vMapUv.x - 0.5));
        float lipMask = 1.0 - smoothstep(0.0, 0.14, vMapUv.y);
        vec3 sssAmber = vec3(0.56, 0.32, 0.10);
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.45 + 0.28, 0.2, 1.15);
        outgoingLight += sssAmber * edgeMask * litAmt * 0.24;
        outgoingLight += vec3(0.42, 0.24, 0.09) * lipMask * edgeMask * 0.16;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };

  mat.needsUpdate = true;
  return { mat, map };
}

export function createReferenceHeadMaterial() {
  const bumpMap = loadPainterlyBumpTexture();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x24160e,
    ...(bumpMap ? { bumpMap, bumpScale: 0.0042 } : {}),
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.1,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.24
  });
  mat.userData = { storybookStyled: true };
  return mat;
}

export function createAmberLimbMaterials() {
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.0038 } : {};
  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0x8b5222,
    ...bOpt,
    roughness: 0.6,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.22
  });
  const jointMat = new THREE.MeshPhysicalMaterial({
    color: 0x6c3d18,
    ...bOpt,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.52,
    envMapIntensity: 0.22
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: 0xa96f34,
    ...bOpt,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.22
  });
  const antennaMat = new THREE.MeshPhysicalMaterial({
    color: 0x7c4a21,
    ...bOpt,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.22
  });
  [legMat, jointMat, footMat, antennaMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });
  return { legMat, jointMat, footMat, antennaMat };
}

/**
 * Ensures consistent non-indexed attributes (position, normal, uv) before mergeGeometries.
 */
function normalizeForMerge(rawGeo) {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Remove extraneous attributes if any
  Object.keys(g.attributes).forEach((key) => {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  });
  return g;
}

/**
 * Gently bowed tapered chitin segment along Y (-0.5 .. +0.5) with closed caps.
 */
function buildCurvedLimbCore(baseR, midR, tipR, bowX, radialSegs = 10, heightSegs = 8) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= heightSegs; j++) {
    const t = j / heightSegs;
    const y = t - 0.5;
    const r =
      t < 0.38
        ? THREE.MathUtils.lerp(baseR, midR, Math.sin((t / 0.38) * Math.PI * 0.5))
        : THREE.MathUtils.lerp(midR, tipR, Math.pow((t - 0.38) / 0.62, 0.92));
    // Subtle chitin joint-ring swells
    const swell = 1 + Math.sin(t * Math.PI * 2.5) * 0.05;
    const cx = Math.sin(t * Math.PI) * bowX;

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const ang = u * Math.PI * 2;
      positions.push(cx + Math.cos(ang) * r * swell, y, Math.sin(ang) * r * swell);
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
      // Verified outward winding: (+Y) x (+Z) = +X
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return normalizeForMerge(geo);
}

function buildSpineBarb(radius, height, tx, ty, tz, rx, rz) {
  const cone = new THREE.ConeGeometry(radius, height, 6, 1);
  cone.translate(0, height * 0.42, 0);
  const m = new THREE.Matrix4()
    .makeTranslation(tx, ty, tz)
    .multiply(new THREE.Matrix4().makeRotationZ(rz))
    .multiply(new THREE.Matrix4().makeRotationX(rx));
  cone.applyMatrix4(m);
  return normalizeForMerge(cone);
}

/**
 * Builds sculpted spiny warm-amber femur & tibia-tarsus segments aligned along
 * Y (-0.5..+0.5) so they plug directly into IKLeg with ZERO solver changes.
 */
export function createSpinyLegGeometries(thickness = 0.0115) {
  // Femur: plump curved amber pod with 2 downward-angled outer chitin spines
  const femurParts = [
    buildCurvedLimbCore(thickness * 1.18, thickness * 1.48, thickness * 0.96, thickness * 0.72),
    buildSpineBarb(thickness * 0.56, thickness * 2.5, thickness * 1.15, -0.05, 0.002, 0.14, -1.95),
    buildSpineBarb(thickness * 0.52, thickness * 2.4, thickness * 0.98, 0.22, -0.002, 0.1, -1.82)
  ];
  const femurGeo = mergeGeometries(femurParts, false);
  femurParts.forEach((p) => p.dispose());

  // Tibia + tarsus: gracefully curved tapered segment with 3 progressive spines + curved claw tip
  const tibiaParts = [
    buildCurvedLimbCore(thickness * 0.94, thickness * 0.78, thickness * 0.22, -thickness * 0.62),
    buildSpineBarb(thickness * 0.44, thickness * 2.0, thickness * 0.52, -0.22, 0.002, 0.08, -2.0),
    buildSpineBarb(thickness * 0.38, thickness * 1.8, thickness * 0.38, 0.05, -0.002, 0.06, -1.96),
    buildSpineBarb(thickness * 0.3, thickness * 1.45, thickness * 0.22, 0.28, 0.001, 0.04, -1.9)
  ];
  const tibiaGeo = mergeGeometries(tibiaParts, false);
  tibiaParts.forEach((p) => p.dispose());

  const jointGeo = new THREE.SphereGeometry(thickness * 0.98, 8, 8);
  const footGeo = new THREE.ConeGeometry(thickness * 0.34, thickness * 1.5, 6);
  footGeo.rotateX(Math.PI);

  return { femurGeo, tibiaGeo, jointGeo, footGeo };
}

/**
 * Builds a stout, gently arched, subtly ringed warm-amber antenna segment
 * starting at (0,0,0) and extending forward (+Z) with a rounded sensory tip.
 */
export function createCurvedSegmentedAntennaGeometry(length = 0.085, baseR = 0.009, tipR = 0.0055, archY = 0.012, sweepX = 0.018) {
  const segs = 14;
  const radial = 8;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const z = t * length;
    const x = Math.pow(t, 1.35) * sweepX;
    const y = Math.sin(t * Math.PI * 0.85) * archY - t * t * 0.008;
    // Gentle chitinous ring undulations along the antenna segments
    const ring = 1 + Math.sin(t * Math.PI * 7) * 0.09;
    const r = (THREE.MathUtils.lerp(baseR, tipR, t) * ring) * (t > 0.92 ? 1 - (t - 0.92) * 5.2 : 1);

    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const ang = u * Math.PI * 2;
      positions.push(x + Math.cos(ang) * r, y + Math.sin(ang) * r, z);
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
      // (+X) x (+Y) = +Z along sweep -> outward radial normal
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ============================================================================
 * RUBBER DUCKY ISOPOD (Cubaris sp. "Rubber Ducky")
 * ============================================================================ */

export const RUBBER_DUCKY_DOME_SPECS = {
  head: {
    w: 0.228,
    h: 0.118,
    l: 0.144,
    rideHeight: 0.056
  },
  pereonites: [
    { w: 0.272, h: 0.132, l: 0.098, thickness: 0.0115, flare: 0.02, spacing: 0.044, frontSweep: 0.024, rideHeight: 0.058 },
    { w: 0.304, h: 0.148, l: 0.096, thickness: 0.0115, flare: 0.022, spacing: 0.05, frontSweep: 0.014, rideHeight: 0.059 },
    { w: 0.32, h: 0.158, l: 0.096, thickness: 0.0115, flare: 0.023, spacing: 0.052, frontSweep: 0.008, rideHeight: 0.06 },
    { w: 0.324, h: 0.16, l: 0.096, thickness: 0.0115, flare: 0.023, spacing: 0.052, frontSweep: 0.004, rideHeight: 0.06 },
    { w: 0.312, h: 0.153, l: 0.094, thickness: 0.0105, flare: 0.021, spacing: 0.05, frontSweep: 0, rideHeight: 0.059 },
    { w: 0.29, h: 0.14, l: 0.09, thickness: 0.0105, flare: 0.019, spacing: 0.047, frontSweep: 0, rideHeight: 0.058 },
    { w: 0.258, h: 0.122, l: 0.084, thickness: 0.01, flare: 0.016, spacing: 0.043, frontSweep: 0, rideHeight: 0.057 }
  ],
  pleonites: [
    { w: 0.224, h: 0.104, l: 0.068, thickness: 0.009, flare: 0.012, spacing: 0.034, rideHeight: 0.055 },
    { w: 0.194, h: 0.088, l: 0.062, thickness: 0.0085, flare: 0.01, spacing: 0.03, rideHeight: 0.054 },
    { w: 0.162, h: 0.074, l: 0.056, thickness: 0.008, flare: 0.008, spacing: 0.026, rideHeight: 0.053 },
    { w: 0.13, h: 0.06, l: 0.05, thickness: 0.0075, flare: 0.006, spacing: 0.024, rideHeight: 0.052 },
    { w: 0.102, h: 0.048, l: 0.056, thickness: 0.007, flare: 0.004, spacing: 0.022, rideHeight: 0.05, isTelson: true }
  ]
};

function createDuckySlateTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Velvety charcoal-slate crown -> soft slate flanks -> translucent cream-ivory skirt hem
  const hGrad = ctx.createLinearGradient(0, 0, size, 0);
  hGrad.addColorStop(0.0, '#efe7cf');
  hGrad.addColorStop(0.05, '#dfd5bc');
  hGrad.addColorStop(0.14, '#7d808c');
  hGrad.addColorStop(0.26, '#484d59');
  hGrad.addColorStop(0.42, '#2f333e');
  hGrad.addColorStop(0.5, '#2a2d36');
  hGrad.addColorStop(0.58, '#2f333e');
  hGrad.addColorStop(0.74, '#484d59');
  hGrad.addColorStop(0.86, '#7d808c');
  hGrad.addColorStop(0.95, '#dfd5bc');
  hGrad.addColorStop(1.0, '#efe7cf');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic velvety mottling
  let seed = 44219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(235, 232, 224, 0.05)' : 'rgba(18, 20, 26, 0.08)';
    ctx.beginPath();
    ctx.ellipse(x, y, 10 + rand() * 20, 14 + rand() * 28, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Front tucked-edge AO shadow (v -> 1, canvas y -> 0)
  const frontAO = ctx.createLinearGradient(0, 0, 0, size * 0.3);
  frontAO.addColorStop(0.0, 'rgba(14, 15, 20, 0.72)');
  frontAO.addColorStop(0.5, 'rgba(18, 20, 26, 0.32)');
  frontAO.addColorStop(1.0, 'rgba(18, 20, 26, 0)');
  ctx.fillStyle = frontAO;
  ctx.fillRect(0, 0, size, size * 0.3);

  // Soft silky rear bevel highlight (v -> 0, canvas y -> size)
  const rearCatch = ctx.createLinearGradient(0, size * 0.88, 0, size);
  rearCatch.addColorStop(0.0, 'rgba(248, 240, 218, 0)');
  rearCatch.addColorStop(0.65, 'rgba(248, 240, 218, 0.22)');
  rearCatch.addColorStop(1.0, 'rgba(26, 28, 36, 0.28)');
  ctx.fillStyle = rearCatch;
  ctx.fillRect(0, size * 0.88, size, size * 0.12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createDuckyYellowTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Luminous warm rubber-ducky gold -> buttery sunlit cheeks/lip
  const hGrad = ctx.createLinearGradient(0, 0, size, 0);
  hGrad.addColorStop(0.0, '#ffdf68');
  hGrad.addColorStop(0.14, '#ffd94e');
  hGrad.addColorStop(0.35, '#f6c328');
  hGrad.addColorStop(0.5, '#f4bc22');
  hGrad.addColorStop(0.65, '#f6c328');
  hGrad.addColorStop(0.86, '#ffd94e');
  hGrad.addColorStop(1.0, '#ffdf68');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle warm orange-amber AO groove at rear/tucked seams
  const frontAO = ctx.createLinearGradient(0, 0, 0, size * 0.28);
  frontAO.addColorStop(0.0, 'rgba(182, 102, 12, 0.45)');
  frontAO.addColorStop(0.55, 'rgba(196, 118, 18, 0.18)');
  frontAO.addColorStop(1.0, 'rgba(196, 118, 18, 0)');
  ctx.fillStyle = frontAO;
  ctx.fillRect(0, 0, size, size * 0.28);

  const rearCatch = ctx.createLinearGradient(0, size * 0.86, 0, size);
  rearCatch.addColorStop(0.0, 'rgba(255, 245, 190, 0)');
  rearCatch.addColorStop(0.68, 'rgba(255, 245, 190, 0.28)');
  rearCatch.addColorStop(1.0, 'rgba(176, 98, 10, 0.24)');
  ctx.fillStyle = rearCatch;
  ctx.fillRect(0, size * 0.86, size, size * 0.14);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createRubberDuckyMaterials() {
  const bodyTex = loadBugTexture('ducky-slate.png', createDuckySlateTexture());
  const yellowTex = loadBugTexture('ducky-gold.png', createDuckyYellowTexture());
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.0042 } : {};

  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: bodyTex,
    ...bOpt,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.1,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.24,
    side: THREE.FrontSide
  });
  bodyMat.userData = { storybookStyled: true };
  bodyMat.customProgramCacheKey = () => 'ducky-slate-body-v1';
  bodyMat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float edgeMask = smoothstep(0.24, 0.49, abs(vMapUv.x - 0.5));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.4 + 0.28, 0.22, 1.15);
        outgoingLight += vec3(0.46, 0.42, 0.31) * edgeMask * litAmt * 0.18;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  bodyMat.needsUpdate = true;

  const yellowMat = new THREE.MeshPhysicalMaterial({
    map: yellowTex,
    ...bOpt,
    roughness: 0.54,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.24,
    side: THREE.FrontSide
  });
  yellowMat.userData = { storybookStyled: true };
  yellowMat.customProgramCacheKey = () => 'ducky-yellow-gold-v1';
  yellowMat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float edgeMask = smoothstep(0.2, 0.49, abs(vMapUv.x - 0.5));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.3 + 0.32, 0.26, 1.15);
        outgoingLight += vec3(0.62, 0.44, 0.08) * edgeMask * litAmt * 0.16;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  yellowMat.needsUpdate = true;

  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0xe3cca6,
    roughness: 0.6,
    metalness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.22
  });
  const jointMat = new THREE.MeshPhysicalMaterial({
    color: 0xcab087,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: 0xb19268,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const antennaMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcb873,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const antennaTipMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2934e,
    roughness: 0.6,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });

  [legMat, jointMat, footMat, antennaMat, antennaTipMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });

  const textures = [bodyTex, yellowTex];
  return {
    bodyMat,
    yellowMat,
    legMat,
    jointMat,
    footMat,
    antennaMat,
    antennaTipMat,
    textures,
    dispose: () => {
      textures.forEach((t) => disposeOwnedTexture(t));
      [bodyMat, yellowMat, legMat, jointMat, footMat, antennaMat, antennaTipMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Sculpted smooth rounded Cubaris duckbill cephalon with softly flared lower
 * anterior lip rim and smooth plump cheeks.
 */
export function createDuckbillHeadGeometry(w, h, l) {
  const geo = new THREE.SphereGeometry(1, 24, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Gently flare the lower front duckbill lip forward and slightly outward
    const frontMask = Math.max(0, z);
    const lowerMask = Math.max(0, -y + 0.25);
    const billFlare = frontMask * frontMask * Math.min(1, lowerMask * 1.15);

    x *= w * (0.5 + billFlare * 0.14);
    y = y >= 0 ? y * h * 0.56 : y * h * 0.36;
    z = z * l * 0.52 + billFlare * l * 0.18;

    // Slight smooth rounded cheek fullness
    const cheek = Math.exp(-Math.pow(z / (l * 0.45), 2)) * (1 - Math.abs(y) / (h * 0.65));
    x *= 1 + Math.max(0, cheek) * 0.06;

    pos.setXYZ(i, x, y + h * 0.32, z + l * 0.14);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ============================================================================
 * DAIRY COW ISOPOD (Porcellio laevis "Dairy Cow")
 * ============================================================================ */

export const DAIRY_COW_DOME_SPECS = {
  head: {
    w: 0.265,
    h: 0.104,
    l: 0.14,
    rideHeight: 0.056
  },
  pereonites: [
    { w: 0.338, h: 0.122, l: 0.118, thickness: 0.011, flare: 0.026, spacing: 0.062, frontSweep: 0.028, rideHeight: 0.058 },
    { w: 0.378, h: 0.135, l: 0.118, thickness: 0.011, flare: 0.03, spacing: 0.066, frontSweep: 0.014, rideHeight: 0.059 },
    { w: 0.398, h: 0.142, l: 0.118, thickness: 0.011, flare: 0.032, spacing: 0.068, frontSweep: 0.006, rideHeight: 0.06 },
    { w: 0.402, h: 0.144, l: 0.118, thickness: 0.011, flare: 0.032, spacing: 0.068, frontSweep: 0.002, rideHeight: 0.06 },
    { w: 0.388, h: 0.138, l: 0.116, thickness: 0.0105, flare: 0.03, spacing: 0.066, frontSweep: 0, rideHeight: 0.059 },
    { w: 0.362, h: 0.128, l: 0.112, thickness: 0.01, flare: 0.027, spacing: 0.062, frontSweep: 0, rideHeight: 0.058 },
    { w: 0.326, h: 0.116, l: 0.108, thickness: 0.0095, flare: 0.024, spacing: 0.058, frontSweep: 0, rideHeight: 0.057 }
  ],
  pleonites: [
    { w: 0.272, h: 0.098, l: 0.082, thickness: 0.009, flare: 0.022, spacing: 0.046, rideHeight: 0.055 },
    { w: 0.24, h: 0.088, l: 0.076, thickness: 0.0085, flare: 0.02, spacing: 0.043, rideHeight: 0.054 },
    { w: 0.206, h: 0.076, l: 0.07, thickness: 0.0082, flare: 0.018, spacing: 0.039, rideHeight: 0.053 },
    { w: 0.17, h: 0.064, l: 0.064, thickness: 0.008, flare: 0.015, spacing: 0.035, rideHeight: 0.052 },
    { w: 0.132, h: 0.05, l: 0.068, thickness: 0.008, flare: 0.012, spacing: 0.034, rideHeight: 0.05, isTelson: true }
  ]
};

function createDairyCowPlateTexture(variantIdx = 0) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Porcelain-cream base (#f4ecda -> #e8dcc2) — clean smooth 3D look, no ink borders
  const hGrad = ctx.createLinearGradient(0, 0, size, 0);
  hGrad.addColorStop(0.0, '#f4ecda');
  hGrad.addColorStop(0.22, '#f0e6d0');
  hGrad.addColorStop(0.5, '#e8dcc2');
  hGrad.addColorStop(0.78, '#f0e6d0');
  hGrad.addColorStop(1.0, '#f4ecda');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, size, size);

  // Bold irregular velvety espresso-charcoal cow blotches with softly feathered edges
  const patchSets = [
    [
      [124, 240, 56, 175, 0.08],
      [164, 300, 44, 130, -0.06],
      [388, 192, 52, 165, -0.05]
    ],
    [
      [268, 256, 68, 185, 0.05],
      [92, 304, 44, 138, 0.08],
      [420, 284, 48, 142, -0.08]
    ],
    [
      [192, 196, 52, 160, -0.07],
      [352, 308, 64, 180, 0.06]
    ]
  ];
  const patches = patchSets[variantIdx % patchSets.length];
  patches.forEach(([x, y, rx, ry, rot], pIdx) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    // Soft feathered outer edge
    ctx.fillStyle = 'rgba(35, 28, 24, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.12, ry * 1.07, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#231c18';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    const s = pIdx % 2 === 0 ? 1 : -1;
    ctx.beginPath();
    ctx.ellipse(s * rx * 0.34, -ry * 0.24, rx * 0.62, ry * 0.56, s * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-s * rx * 0.28, ry * 0.3, rx * 0.58, ry * 0.48, -s * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // Front tucked-edge AO groove (v -> 1, canvas y -> 0)
  const frontAO = ctx.createLinearGradient(0, 0, 0, size * 0.26);
  frontAO.addColorStop(0.0, 'rgba(35, 28, 24, 0.48)');
  frontAO.addColorStop(0.55, 'rgba(42, 34, 28, 0.18)');
  frontAO.addColorStop(1.0, 'rgba(42, 34, 28, 0)');
  ctx.fillStyle = frontAO;
  ctx.fillRect(0, 0, size, size * 0.26);

  // Subtle pearlescent rear bevel highlight (v -> 0, canvas y -> size)
  const rearCatch = ctx.createLinearGradient(0, size * 0.88, 0, size);
  rearCatch.addColorStop(0.0, 'rgba(255, 250, 238, 0)');
  rearCatch.addColorStop(0.65, 'rgba(255, 250, 238, 0.28)');
  rearCatch.addColorStop(1.0, 'rgba(48, 38, 30, 0.2)');
  ctx.fillStyle = rearCatch;
  ctx.fillRect(0, size * 0.88, size, size * 0.12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createDairyCowMaterials() {
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.0022 } : {};
  const textures = [0, 1, 2].map((i) =>
    loadBugTexture(`dairy-cow-${i}.png`, createDairyCowPlateTexture(i))
  );
  const plateMats = textures.map((map, idx) => {
    const mat = new THREE.MeshPhysicalMaterial({
      map,
      ...(bumpMap ? { bumpMap, bumpScale: 0.0042 } : {}),
      roughness: 0.54,
      metalness: 0.0,
      clearcoat: 0.12,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.24,
      side: THREE.FrontSide
    });
    mat.userData = { storybookStyled: true };
    mat.customProgramCacheKey = () => `dairy-cow-plate-${idx}-v1`;
    mat.onBeforeCompile = (shader) => {
      const patch = `
        {
          float edgeMask = smoothstep(0.24, 0.49, abs(vMapUv.x - 0.5));
          float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.35 + 0.3, 0.24, 1.15);
          outgoingLight += vec3(0.54, 0.49, 0.39) * edgeMask * litAmt * 0.14;
        }
        #include <opaque_fragment>
      `;
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
    };
    mat.needsUpdate = true;
    return mat;
  });

  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0xede4d0,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const jointMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8cbb2,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: 0xbfb198,
    roughness: 0.62,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const antennaMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6dcc6,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const antennaTipMat = new THREE.MeshPhysicalMaterial({
    color: 0xc8b9a0,
    roughness: 0.6,
    metalness: 0.0,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b0909,
    roughness: 0.06,
    clearcoat: 1.0
  });

  [legMat, jointMat, footMat, antennaMat, antennaTipMat, eyeMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });

  return {
    plateMats,
    legMat,
    jointMat,
    footMat,
    antennaMat,
    antennaTipMat,
    eyeMat,
    textures,
    dispose: () => {
      textures.forEach((t) => disposeOwnedTexture(t));
      [...plateMats, legMat, jointMat, footMat, antennaMat, antennaTipMat, eyeMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Curved, tapered, watertight spear-like Porcellio uropod extending backward (-Z).
 */
export function createSculptedUropodGeometry(length = 0.088) {
  const segs = 12;
  const radial = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segs; j++) {
    const t = j / segs; // 0 = base inside pleotelson, 1 = rear spear tip (-Z)
    const z = -t * length;
    const xCurve = Math.sin(t * Math.PI * 0.7) * 0.004;
    const yArch = Math.sin(t * Math.PI * 0.85) * 0.006 - t * 0.008;
    const r =
      t < 0.25
        ? THREE.MathUtils.lerp(0.015, 0.0135, t / 0.25)
        : THREE.MathUtils.lerp(0.0135, 0.0018, Math.pow((t - 0.25) / 0.75, 0.88));
    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const ang = u * Math.PI * 2;
      positions.push(xCurve + Math.cos(ang) * r * 1.15, yArch + Math.sin(ang) * r * 0.68, z);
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
      // j increases along -Z, i increases (+X -> +Y): (b-a) x (c-a) = (+Y) x (-Z) = -X; wait: ang=0 is +X, ang=PI/2 is +Y -> (+Y) x (-Z) = -X (inward!).
      // So (c-a) x (b-a) = (-Z) x (+Y) = +X (outward!).
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const baseC = positions.length / 3;
  positions.push(0, 0, 0.002);
  uvs.push(0.5, 0);
  for (let i = 0; i < radial; i++) indices.push(baseC, i, i + 1);

  const tipC = positions.length / 3;
  const tipOff = segs * row;
  positions.push(0, -0.008, -length - 0.003);
  uvs.push(0.5, 1);
  for (let i = 0; i < radial; i++) indices.push(tipC, tipOff + i + 1, tipOff + i);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
