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
 * Gently curved tapered organic tube along Y (-0.5..+0.5) with verified outward winding.
 */
function buildCurvedTubeY(baseR, midR, tipR, bowX, bowZ = 0, radialSegs = 10, heightSegs = 10) {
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
    const swell = 1 + Math.sin(t * Math.PI * 2.5) * 0.045;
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

  // Watertight bottom (-Y) and top (+Y) caps so open tube ends are never visible
  const botCenter = positions.length / 3;
  positions.push(0, -0.5, 0);
  uvs.push(0.5, 0.0);
  for (let i = 0; i < radialSegs; i++) {
    indices.push(botCenter, i, i + 1);
  }
  const topCenter = positions.length / 3;
  const topOff = heightSegs * row;
  positions.push(0, 0.5, 0);
  uvs.push(0.5, 1.0);
  for (let i = 0; i < radialSegs; i++) {
    indices.push(topCenter, topOff + i + 1, topOff + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Watertight 3D curved leaf/petal plate built from a symmetric scalloped profile
 * with real wall thickness, gentle cupping, curled wave, and bevel rounding.
 */
function buildSculptedLeafPlate({
  length,
  widthAt,
  thicknessAt,
  cupAt = () => 0,
  waveAt = () => 0,
  archY = () => 0,
  lenSegs = 16,
  uSegs = 14,
  edgeFloor = 0.28
}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const evalPt = (u, v, isTop) => {
    const s = (u - 0.5) * 2; // -1 left .. +1 right
    const halfW = Math.max(0.002, widthAt(v) * 0.5);
    const x = s * halfW;
    const z = -v * length;
    const edge = Math.abs(s);
    const thick = Math.max(0.003, thicknessAt(v, edge));
    const cup = cupAt(v) * edge * edge;
    const wave = waveAt(v, s);
    const baseY = archY(v) + cup + wave;
    // Cushioned rounded bevel fade near lateral edge (prevents knife-edge paper silhouettes)
    const edgeRound = Math.sqrt(Math.max(edgeFloor, 1 - Math.pow(edge, 3.2)));
    const y = baseY + (isTop ? thick * 0.5 * edgeRound : -thick * 0.5 * edgeRound);
    return [x, y, z];
  };

  const row = uSegs + 1;
  const layerVerts = row * (lenSegs + 1);

  // Top surface (0 .. layerVerts - 1)
  for (let j = 0; j <= lenSegs; j++) {
    const v = j / lenSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      positions.push(...evalPt(u, v, true));
      uvs.push(u, v);
    }
  }
  // Bottom surface
  for (let j = 0; j <= lenSegs; j++) {
    const v = j / lenSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      positions.push(...evalPt(u, v, false));
      uvs.push(u, v);
    }
  }

  // Top faces: z decreases with v, x increases with u -> (+X) x (-Z) = +Y outward
  for (let j = 0; j < lenSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }
  // Bottom faces
  for (let j = 0; j < lenSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = layerVerts + j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }
  // Stitch edges: front (j=0), back (j=lenSegs), left (i=0), right (i=uSegs)
  for (let i = 0; i < uSegs; i++) {
    const t0 = i;
    const t1 = i + 1;
    const b0 = layerVerts + i;
    const b1 = layerVerts + i + 1;
    indices.push(t0, b0, t1);
    indices.push(t1, b0, b1);
  }
  const backOff = lenSegs * row;
  for (let i = 0; i < uSegs; i++) {
    const t0 = backOff + i;
    const t1 = backOff + i + 1;
    const b0 = layerVerts + backOff + i;
    const b1 = layerVerts + backOff + i + 1;
    indices.push(t0, t1, b0);
    indices.push(t1, b1, b0);
  }
  for (let j = 0; j < lenSegs; j++) {
    const t0 = j * row;
    const t1 = (j + 1) * row;
    const b0 = layerVerts + t0;
    const b1 = layerVerts + t1;
    indices.push(t0, t1, b0);
    indices.push(t1, b1, b0);
  }
  for (let j = 0; j < lenSegs; j++) {
    const t0 = j * row + uSegs;
    const t1 = (j + 1) * row + uSegs;
    const b0 = layerVerts + t0;
    const b1 = layerVerts + t1;
    indices.push(t0, b0, t1);
    indices.push(t1, b0, b1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMantisLeafTexture(variant) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (variant === 'ghost') {
    // Rich warm espresso-bark core -> withered cinnamon -> translucent amber-ochre curled edges
    const hGrad = ctx.createLinearGradient(0, 0, size, 0);
    hGrad.addColorStop(0.0, '#b87e44');
    hGrad.addColorStop(0.14, '#7d4a26');
    hGrad.addColorStop(0.32, '#472816');
    hGrad.addColorStop(0.5, '#2c190f');
    hGrad.addColorStop(0.68, '#472816');
    hGrad.addColorStop(0.86, '#7d4a26');
    hGrad.addColorStop(1.0, '#b87e44');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle organic bark & autumn-leaf mottling
    let seed = 88421;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 120; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle =
        rand() > 0.45 ? 'rgba(184, 126, 68, 0.14)' : 'rgba(22, 11, 5, 0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y, 8 + rand() * 18, 12 + rand() * 26, (rand() - 0.5) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central leaf midrib & curved lateral venation
    ctx.strokeStyle = 'rgba(24, 12, 6, 0.58)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();

    ctx.lineWidth = 3;
    for (let y = 38; y < size; y += 52) {
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(size * 0.5, y);
        ctx.quadraticCurveTo(size * 0.5 + side * 120, y - 16, size * 0.5 + side * 248, y + 32);
        ctx.stroke();
      }
    }
  } else {
    // Opalescent orchid petal: luminous cream-ivory -> blush -> translucent rose-coral margins
    const hGrad = ctx.createLinearGradient(0, 0, size, 0);
    hGrad.addColorStop(0.0, '#e88eb1');
    hGrad.addColorStop(0.14, '#f7b8d0');
    hGrad.addColorStop(0.32, '#fde4ee');
    hGrad.addColorStop(0.5, '#fff5ec');
    hGrad.addColorStop(0.68, '#fde4ee');
    hGrad.addColorStop(0.86, '#f7b8d0');
    hGrad.addColorStop(1.0, '#e88eb1');
    ctx.fillStyle = hGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle delicate rose tergite arcs across abdomen
    ctx.strokeStyle = 'rgba(218, 120, 158, 0.42)';
    ctx.lineWidth = 5;
    for (let row = 68; row <= 440; row += 68) {
      ctx.beginPath();
      ctx.moveTo(36, row);
      ctx.quadraticCurveTo(size * 0.5, row + 20, size - 36, row);
      ctx.stroke();
    }

    // Soft pearl highlights along center ridge
    const cg = ctx.createLinearGradient(size * 0.36, 0, size * 0.64, 0);
    cg.addColorStop(0, 'rgba(255, 252, 246, 0)');
    cg.addColorStop(0.5, 'rgba(255, 252, 246, 0.28)');
    cg.addColorStop(1, 'rgba(255, 252, 246, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(size * 0.36, 0, size * 0.28, size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createMantisMaterials(variant) {
  const isGhost = variant === 'ghost';
  const leafTex = loadBugTexture(
    isGhost ? 'ghost-mantis-leaf.png' : 'orchid-mantis-petal.png',
    createMantisLeafTexture(variant)
  );
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: isGhost ? 0.0048 : 0.0042 } : {};

  const primaryMat = new THREE.MeshPhysicalMaterial({
    map: leafTex,
    ...bOpt,
    roughness: isGhost ? 0.74 : 0.64,
    metalness: 0.0,
    clearcoat: isGhost ? 0.04 : 0.08,
    clearcoatRoughness: isGhost ? 0.58 : 0.52,
    ...(isGhost ? {} : { sheen: 0.45, sheenColor: new THREE.Color(0xffe4ee), sheenRoughness: 0.68 }),
    envMapIntensity: isGhost ? 0.2 : 0.24,
    side: THREE.FrontSide
  });
  primaryMat.userData = { storybookStyled: true };
  primaryMat.customProgramCacheKey = () => `mantis-primary-${variant}-v1`;
  primaryMat.onBeforeCompile = (shader) => {
    const sssCol = isGhost ? 'vec3(0.56, 0.29, 0.09)' : 'vec3(0.68, 0.34, 0.48)';
    const patch = `
      {
        float edgeMask = smoothstep(0.18, 0.5, abs(vMapUv.x - 0.5));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.45 + 0.28, 0.22, 1.15);
        outgoingLight += ${sssCol} * edgeMask * litAmt * ${isGhost ? '0.24' : '0.20'};
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  primaryMat.needsUpdate = true;

  const coreMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x3b2315 : 0xfff3eb,
    ...bOpt,
    roughness: isGhost ? 0.74 : 0.64,
    metalness: 0.0,
    clearcoat: isGhost ? 0.04 : 0.08,
    clearcoatRoughness: isGhost ? 0.56 : 0.5,
    envMapIntensity: isGhost ? 0.2 : 0.24
  });
  const accentMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x804e2b : 0xf4b2cc,
    ...bOpt,
    roughness: isGhost ? 0.72 : 0.62,
    metalness: 0.0,
    clearcoat: isGhost ? 0.04 : 0.08,
    clearcoatRoughness: isGhost ? 0.56 : 0.5,
    envMapIntensity: isGhost ? 0.2 : 0.24,
    side: THREE.FrontSide
  });
  const legMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x452818 : 0xfce7ef,
    ...bOpt,
    roughness: isGhost ? 0.74 : 0.64,
    metalness: 0.0,
    clearcoat: isGhost ? 0.04 : 0.08,
    clearcoatRoughness: isGhost ? 0.56 : 0.5,
    envMapIntensity: isGhost ? 0.2 : 0.24
  });
  const jointMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x6f4325 : 0xe8a4be,
    roughness: isGhost ? 0.76 : 0.66,
    metalness: 0.0,
    clearcoat: isGhost ? 0.04 : 0.08,
    envMapIntensity: isGhost ? 0.2 : 0.24
  });
  const footMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x2c190f : 0xcf84a2,
    roughness: isGhost ? 0.74 : 0.64,
    metalness: 0.0,
    envMapIntensity: isGhost ? 0.2 : 0.24
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: isGhost ? 0x2b160a : 0xf2b5ce,
    roughness: 0.12,
    metalness: 0.0,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.65
  });
  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0503,
    roughness: 0.06,
    clearcoat: 1.0
  });

  [coreMat, accentMat, legMat, jointMat, footMat, eyeMat, pupilMat].forEach((m) => {
    m.userData = { storybookStyled: true };
  });

  return {
    leafTex,
    primaryMat,
    coreMat,
    accentMat,
    legMat,
    jointMat,
    footMat,
    eyeMat,
    pupilMat,
    dispose: () => {
      disposeOwnedTexture(leafTex);
      [primaryMat, coreMat, accentMat, legMat, jointMat, footMat, eyeMat, pupilMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Rounded heart-triangular mantis head with bulbous teardrop compound eyes,
 * adorable pseudopupil dots, sculpted mandibles, curved tapering antennae,
 * and Ghost's 3D crooked leaf crown / Orchid's opalescent vertex horn.
 */
export function buildSculptedMantisHead(variant, mats, geometriesToDispose) {
  const isGhost = variant === 'ghost';
  const headPivot = new THREE.Group();

  // Smooth rounded heart-triangular head shield
  const headGeo = new THREE.SphereGeometry(1, 20, 16);
  const hp = headGeo.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    let x = hp.getX(i);
    let y = hp.getY(i);
    let z = hp.getZ(i);
    // Taper gently toward chin (-Y), widen softly at upper brow (+Y)
    const widthScale = THREE.MathUtils.lerp(0.45, 1.08, (y + 1) * 0.5);
    x *= 0.052 * widthScale;
    y *= 0.044;
    z *= 0.032 * (0.85 + Math.max(0, y / 0.044) * 0.15);
    hp.setXYZ(i, x, y, z);
  }
  headGeo.computeVertexNormals();
  geometriesToDispose.push(headGeo);
  const headMesh = new THREE.Mesh(headGeo, mats.coreMat);
  headMesh.castShadow = true;
  headPivot.add(headMesh);

  // Subtle sculpted labrum / mandible chin tips
  const chinGeo = new THREE.SphereGeometry(0.011, 10, 8);
  chinGeo.scale(0.85, 1.1, 0.72);
  geometriesToDispose.push(chinGeo);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(chinGeo, mats.accentMat);
    m.position.set(side * 0.009, -0.04, 0.012);
    headPivot.add(m);
  }

  // Prominent bulbous teardrop compound eyes + tiny crisp dark pseudopupil dots
  const eyeGeo = new THREE.SphereGeometry(isGhost ? 0.024 : 0.029, 16, 12);
  const pupilGeo = new THREE.SphereGeometry(isGhost ? 0.0072 : 0.0085, 10, 8);
  geometriesToDispose.push(eyeGeo, pupilGeo);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.eyeMat);
    eye.scale.set(0.95, 1.24, 0.92);
    eye.position.set(side * (isGhost ? 0.045 : 0.052), 0.02, 0.01);
    eye.rotation.z = -side * 0.22;
    eye.castShadow = true;
    headPivot.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, mats.pupilMat);
    pupil.position.set(side * (isGhost ? 0.05 : 0.058), 0.024, isGhost ? 0.029 : 0.033);
    headPivot.add(pupil);
  }

  // 3D twisted crooked dead-leaf crown (Ghost) vs graceful curved vertex horn (Orchid)
  if (isGhost) {
    const crownGeo = buildSculptedLeafPlate({
      length: 0.145,
      widthAt: (v) =>
        v < 0.25
          ? THREE.MathUtils.lerp(0.056, 0.074, v / 0.25)
          : v < 0.65
            ? THREE.MathUtils.lerp(0.074, 0.05, (v - 0.25) / 0.4)
            : THREE.MathUtils.lerp(0.05, 0.016, (v - 0.65) / 0.35),
      thicknessAt: (v) => THREE.MathUtils.lerp(0.032, 0.015, v),
      cupAt: (v) => Math.sin(v * Math.PI) * 0.012,
      waveAt: (v, s) => Math.sin(v * Math.PI * 2.2) * 0.01 * s + Math.cos(v * Math.PI * 1.4) * 0.006,
      archY: (v) => Math.sin(v * Math.PI * 0.85) * 0.014,
      lenSegs: 14,
      uSegs: 10,
      edgeFloor: 0.32
    });
    // Orient crown upward (+Y) and tilted slightly back asymmetrically
    crownGeo.rotateX(Math.PI * 0.5);
    geometriesToDispose.push(crownGeo);
    const corona = new THREE.Mesh(crownGeo, mats.primaryMat);
    corona.position.set(0, 0.026, -0.004);
    corona.rotation.set(-0.26, 0.14, -0.15);
    corona.castShadow = true;
    headPivot.add(corona);
  } else {
    const hornGeo = buildCurvedTubeY(0.024, 0.015, 0.005, 0, -0.008, 10, 10);
    hornGeo.scale(1.0, 0.068, 1.0);
    hornGeo.translate(0, 0.034, 0);
    geometriesToDispose.push(hornGeo);
    const horn = new THREE.Mesh(hornGeo, mats.accentMat);
    horn.position.set(0, 0.032, 0.004);
    horn.rotation.x = -0.22;
    horn.castShadow = true;
    headPivot.add(horn);
  }

  // Gracefully curved whip-like tapering antennae
  const antGeo = buildCurvedTubeY(0.0036, 0.0022, 0.0009, 0.012, 0.008, 6, 12);
  antGeo.scale(1.0, 0.155, 1.0);
  antGeo.translate(0, 0.0775, 0);
  geometriesToDispose.push(antGeo);
  const antennae = [];
  for (const side of [-1, 1]) {
    const ant = new THREE.Mesh(antGeo, mats.jointMat);
    ant.scale.x = side;
    ant.position.set(side * 0.018, 0.024, 0.022);
    ant.rotation.set(0.68, side * 0.24, -side * 0.28);
    headPivot.add(ant);
    antennae.push({ side, ant });
  }

  return { headPivot, antennae };
}

/**
 * Solid organic mesothorax + metathorax chest core with 4 rounded coxal hip
 * sockets seated directly at the walking IKLeg attachment points, bridging
 * the prothorax and abdomen seamlessly with zero see-through body gaps.
 */
export function buildSculptedMantisChest(variant, mats, geometriesToDispose) {
  const isGhost = variant === 'ghost';
  const chestGroup = new THREE.Group();

  const xHip = isGhost ? 0.06 : 0.068;
  const yHip = isGhost ? 0.145 : 0.14;
  const zFront = isGhost ? 0.018 : 0.015;
  const zRear = -0.055;

  // Main solid sculpted rounded torso core spanning z = -0.082..+0.048
  const torsoGeo = new THREE.SphereGeometry(1, 20, 16);
  const tp = torsoGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i);
    const y = tp.getY(i);
    const z = tp.getZ(i);
    // Slightly fuller behind the front shoulders, gently flattened underside
    const wScale = 0.88 + 0.18 * (1 - z * z);
    const rx = (isGhost ? 0.056 : 0.064) * wScale;
    const ry = y >= 0 ? (isGhost ? 0.036 : 0.04) : (isGhost ? 0.028 : 0.032);
    const rz = 0.068;
    tp.setXYZ(i, x * rx, y * ry, z * rz);
  }
  torsoGeo.computeVertexNormals();
  geometriesToDispose.push(torsoGeo);
  const torsoMesh = new THREE.Mesh(torsoGeo, mats.coreMat);
  torsoMesh.position.set(0, yHip + 0.006, -0.016);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  chestGroup.add(torsoMesh);

  // Rounded rear petiole bridge hugging abdomenPivot seam
  const rearBridgeGeo = new THREE.SphereGeometry(isGhost ? 0.038 : 0.044, 14, 12);
  rearBridgeGeo.scale(1.18, 0.82, 1.05);
  geometriesToDispose.push(rearBridgeGeo);
  const rearBridge = new THREE.Mesh(rearBridgeGeo, mats.coreMat);
  rearBridge.position.set(0, yHip + 0.005, -0.058);
  rearBridge.castShadow = true;
  chestGroup.add(rearBridge);

  // Rounded front shoulder collar hugging prothorax base
  const frontBridgeGeo = new THREE.SphereGeometry(isGhost ? 0.032 : 0.036, 14, 12);
  frontBridgeGeo.scale(1.06, 0.92, 0.98);
  geometriesToDispose.push(frontBridgeGeo);
  const frontBridge = new THREE.Mesh(frontBridgeGeo, mats.coreMat);
  frontBridge.position.set(0, yHip + 0.008, 0.02);
  frontBridge.castShadow = true;
  chestGroup.add(frontBridge);

  // 4 rounded coxal hip socket bosses directly covering each walking IKLeg attachment
  const socketGeo = new THREE.SphereGeometry(isGhost ? 0.019 : 0.021, 12, 10);
  socketGeo.scale(1.18, 0.92, 0.96);
  geometriesToDispose.push(socketGeo);
  for (const zPos of [zFront, zRear]) {
    for (const side of [-1, 1]) {
      const socket = new THREE.Mesh(socketGeo, mats.jointMat);
      socket.position.set(side * (xHip - 0.008), yHip + 0.002, zPos);
      socket.castShadow = true;
      chestGroup.add(socket);
    }
  }

  return chestGroup;
}

/**
 * Tapered organic keeled prothorax with supracoxal dilation, smooth neck collar,
 * and sculpted 3D curled dead-leaf shield flanges (Ghost) or smooth curved opalescent cowl (Orchid).
 */
export function buildSculptedMantisThorax(variant, mats, geometriesToDispose) {
  const isGhost = variant === 'ghost';
  const thoraxPivot = new THREE.Group();

  const stemGeo = buildCurvedTubeY(0.026, 0.036, 0.026, 0, 0.008, 12, 12);
  stemGeo.scale(isGhost ? 1.04 : 1.18, isGhost ? 0.252 : 0.248, isGhost ? 0.98 : 1.1);
  stemGeo.translate(0, 0.125, 0);
  geometriesToDispose.push(stemGeo);
  const prothorax = new THREE.Mesh(stemGeo, mats.coreMat);
  prothorax.castShadow = true;
  prothorax.receiveShadow = true;
  thoraxPivot.add(prothorax);

  // Smooth rounded neck collar (cervix) bridging prothorax top into headPivot
  const neckGeo = new THREE.SphereGeometry(isGhost ? 0.026 : 0.029, 14, 10);
  neckGeo.scale(1.06, 0.92, 0.94);
  geometriesToDispose.push(neckGeo);
  const neckMesh = new THREE.Mesh(neckGeo, mats.jointMat);
  neckMesh.position.set(0, 0.248, 0.008);
  neckMesh.castShadow = true;
  thoraxPivot.add(neckMesh);

  // Rounded base socket where prothorax meets chest core
  const baseGeo = new THREE.SphereGeometry(isGhost ? 0.029 : 0.033, 12, 10);
  baseGeo.scale(1.08, 0.85, 1.0);
  geometriesToDispose.push(baseGeo);
  const baseMesh = new THREE.Mesh(baseGeo, mats.coreMat);
  baseMesh.position.set(0, 0.004, 0);
  thoraxPivot.add(baseMesh);

  if (isGhost) {
    // 3D thick-beveled wavy curled lateral dead-leaf shield flange
    const flangeGeo = buildSculptedLeafPlate({
      length: 0.228,
      widthAt: (v) =>
        0.048 +
        Math.sin(v * Math.PI) * 0.104 +
        Math.sin(v * Math.PI * 3.0) * 0.016,
      thicknessAt: () => 0.026,
      cupAt: (v) => 0.016 * Math.sin(v * Math.PI),
      waveAt: (v, s) => Math.sin(v * Math.PI * 2.5) * 0.008 * Math.abs(s),
      archY: () => 0,
      lenSegs: 16,
      uSegs: 12,
      edgeFloor: 0.3
    });
    flangeGeo.rotateX(Math.PI * 0.5);
    geometriesToDispose.push(flangeGeo);
    const flangeMesh = new THREE.Mesh(flangeGeo, mats.primaryMat);
    flangeMesh.position.set(0, 0.018, -0.004);
    flangeMesh.castShadow = true;
    flangeMesh.receiveShadow = true;
    thoraxPivot.add(flangeMesh);
  } else {
    // Smooth opalescent curved pronotum cowl framing the upper thorax
    const cowlGeo = buildSculptedLeafPlate({
      length: 0.168,
      widthAt: (v) => 0.046 + Math.sin(v * Math.PI) * 0.062,
      thicknessAt: () => 0.026,
      cupAt: (v) => -0.018 * Math.sin(v * Math.PI),
      archY: (v) => Math.sin(v * Math.PI) * 0.008,
      lenSegs: 12,
      uSegs: 10,
      edgeFloor: 0.3
    });
    cowlGeo.rotateX(Math.PI * 0.5);
    geometriesToDispose.push(cowlGeo);
    const cowlMesh = new THREE.Mesh(cowlGeo, mats.primaryMat);
    cowlMesh.position.set(0, 0.072, -0.006);
    cowlMesh.castShadow = true;
    thoraxPivot.add(cowlMesh);
  }

  return thoraxPivot;
}

/**
 * Segmented 3D scalloped withered-leaf abdomen (Ghost) with folded wing-pads & curled tip,
 * or plump opalescent arched petal-teardrop abdomen with 6 smooth beveled rings (Orchid).
 */
export function buildSculptedMantisAbdomen(variant, mats, geometriesToDispose) {
  const isGhost = variant === 'ghost';
  const abdomenPivot = new THREE.Group();

  const segCount = 6;
  const segZOffsets = isGhost
    ? [0.02, 0.072, 0.132, 0.194, 0.252, 0.304]
    : [0.02, 0.068, 0.122, 0.178, 0.23, 0.276];
  const segWidths = isGhost
    ? [0.11, 0.185, 0.242, 0.212, 0.15, 0.088]
    : [0.13, 0.218, 0.278, 0.272, 0.21, 0.128];
  const segLens = isGhost
    ? [0.072, 0.082, 0.088, 0.084, 0.076, 0.078]
    : [0.076, 0.086, 0.09, 0.088, 0.08, 0.076];

  // Solid continuous plump 3D abdomen core running full length inside the 6 plates
  // so no background slivers ever show between segments from side or low angles
  const coreLenSegs = 18;
  const coreRingSegs = 16;
  const cPos = [];
  const cUvs = [];
  const cIdx = [];
  const zStart = 0.015;
  const zEnd = isGhost ? -0.345 : -0.315;
  for (let j = 0; j <= coreLenSegs; j++) {
    const t = j / coreLenSegs; // 0 = front petiole inside chest, 1 = rear tip
    const z = THREE.MathUtils.lerp(zStart, zEnd, t);
    const env = Math.sin(t * Math.PI * 0.9 + 0.12);
    const rx = (isGhost ? 0.078 : 0.094) * (0.35 + 0.65 * env);
    const ry = (isGhost ? 0.036 : 0.052) * (0.38 + 0.62 * env);
    const yCenter = Math.sin(t * Math.PI) * (isGhost ? 0.01 : 0.018) + t * 0.022;
    for (let i = 0; i <= coreRingSegs; i++) {
      const u = i / coreRingSegs;
      const phi = u * Math.PI * 2;
      cPos.push(Math.sin(phi) * rx, yCenter + Math.cos(phi) * ry, z);
      cUvs.push(u, t);
    }
  }
  const cRow = coreRingSegs + 1;
  for (let j = 0; j < coreLenSegs; j++) {
    for (let i = 0; i < coreRingSegs; i++) {
      const a = j * cRow + i;
      const b = a + 1;
      const c = a + cRow;
      const d = c + 1;
      // z decreases with j -> (b-a)=(+X), (c-a)=(-Z) -> (+X) x (-Z) = +Y outward
      cIdx.push(a, b, c);
      cIdx.push(b, d, c);
    }
  }
  // Watertight front & back caps on abdomen core
  const cFront = cPos.length / 3;
  cPos.push(0, 0.002, zStart + 0.006);
  cUvs.push(0.5, 0);
  for (let i = 0; i < coreRingSegs; i++) cIdx.push(cFront, i + 1, i);
  const cBack = cPos.length / 3;
  const cBackOff = coreLenSegs * cRow;
  cPos.push(0, 0.026, zEnd - 0.005);
  cUvs.push(0.5, 1);
  for (let i = 0; i < coreRingSegs; i++) cIdx.push(cBack, cBackOff + i, cBackOff + i + 1);

  const coreGeo = new THREE.BufferGeometry();
  coreGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  coreGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
  coreGeo.setIndex(cIdx);
  coreGeo.computeVertexNormals();
  geometriesToDispose.push(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, mats.coreMat);
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  abdomenPivot.add(coreMesh);

  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const isTip = i === segCount - 1;
    const lobeGeo = buildSculptedLeafPlate({
      length: segLens[i],
      widthAt: (v) => {
        const sc = isGhost
          ? Math.sin(v * Math.PI * 0.88 + 0.14) * (1 + Math.sin(v * Math.PI * 2.0) * 0.1)
          : Math.sin(v * Math.PI * 0.88 + 0.16);
        return segWidths[i] * Math.max(0.24, sc);
      },
      thicknessAt: (v, edge) =>
        (isGhost ? 0.036 : 0.058 * Math.sin(t * Math.PI * 0.82 + 0.28)) *
        (1 - edge * 0.34) *
        (1 - v * 0.12),
      cupAt: (v) =>
        isGhost
          ? 0.024 * Math.sin(v * Math.PI)
          : -0.028 * Math.sin(v * Math.PI * 0.8) + 0.022 * Math.sin(t * Math.PI),
      waveAt: (v, s) => (isGhost ? Math.sin(v * Math.PI * 1.8 + i) * 0.008 * Math.abs(s) : 0),
      archY: (v) =>
        isTip
          ? v * (isGhost ? 0.036 : 0.024)
          : Math.sin(v * Math.PI) * (isGhost ? 0.008 : 0.016),
      lenSegs: 10,
      uSegs: 14,
      edgeFloor: 0.28
    });
    geometriesToDispose.push(lobeGeo);

    const mesh = new THREE.Mesh(lobeGeo, mats.primaryMat);
    mesh.position.set(0, Math.sin(t * Math.PI) * (isGhost ? 0.012 : 0.018) + t * 0.026, -segZOffsets[i]);
    mesh.rotation.x = isGhost ? 0.06 + t * 0.16 : 0.08 + t * 0.12;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    abdomenPivot.add(mesh);
  }

  // Thickened folded veined wing-pads flush atop Ghost Mantis dorsal ridge
  if (isGhost) {
    const wingGeo = buildSculptedLeafPlate({
      length: 0.228,
      widthAt: (v) => 0.054 * Math.sin(v * Math.PI * 0.85 + 0.2),
      thicknessAt: () => 0.018,
      cupAt: () => -0.012,
      lenSegs: 12,
      uSegs: 8,
      edgeFloor: 0.32
    });
    geometriesToDispose.push(wingGeo);
    for (const side of [-1, 1]) {
      const wp = new THREE.Mesh(wingGeo, mats.accentMat);
      wp.position.set(side * 0.019, 0.042, -0.018);
      wp.rotation.set(0.08, -side * 0.08, -side * 0.16);
      wp.castShadow = true;
      abdomenPivot.add(wp);
    }
  }

  return abdomenPivot;
}

/**
 * True distal-tip parent-child articulated mantis raptorial foreleg:
 *   armPivot (shoulder on prothorax)
 *     └─ coxaPivot (0,0,0) -> coxa built strictly y = 0 .. L_coxa (0.11)
 *          └─ femurPivot (0, L_coxa, 0) -> femur built strictly y = 0 .. L_femur (0.118)
 *               └─ tibiaPivot (0, L_femur, 0) -> tibia + claw built strictly y = 0 .. L_tibia (0.092)
 *
 * Every segment emerges cleanly from the exact distal end of the previous one
 * so the praying hands fold naturally without ever stabbing through the arms.
 */
export function buildSculptedRaptorialArm(variant, side, mats, geometriesToDispose) {
  const isGhost = variant === 'ghost';
  const L_COXA = 0.11;
  const L_FEMUR = 0.118;
  const L_TIBIA = 0.092;

  const armPivot = new THREE.Group();
  armPivot.position.set(side * 0.032, 0.205, 0.016);

  // 1. Coxa pivot + curved tapered coxa (strictly y = 0 .. L_COXA) + ball joints
  const coxaPivot = new THREE.Group();
  coxaPivot.rotation.set(2.12, side * 0.16, -side * 0.14);
  armPivot.add(coxaPivot);

  const shoulderGeo = new THREE.SphereGeometry(0.015, 10, 8);
  const elbowGeo = new THREE.SphereGeometry(0.014, 10, 8);
  const wristGeo = new THREE.SphereGeometry(0.011, 10, 8);
  geometriesToDispose.push(shoulderGeo, elbowGeo, wristGeo);

  const shoulderJoint = new THREE.Mesh(shoulderGeo, mats.jointMat);
  coxaPivot.add(shoulderJoint);

  const coxaGeo = buildCurvedTubeY(0.014, 0.012, 0.01, side * 0.004, 0.004, 8, 8);
  coxaGeo.scale(1, L_COXA, 1);
  coxaGeo.translate(0, L_COXA * 0.5, 0);
  geometriesToDispose.push(coxaGeo);
  const coxaMesh = new THREE.Mesh(coxaGeo, mats.coreMat);
  coxaMesh.castShadow = true;
  coxaPivot.add(coxaMesh);

  // 2. Femur pivot attached strictly at exact distal tip of coxa (0, L_COXA, 0)
  const femurPivot = new THREE.Group();
  femurPivot.position.set(0, L_COXA, 0);
  femurPivot.rotation.set(-1.78, 0, side * 0.08);
  coxaPivot.add(femurPivot);

  const elbowJoint = new THREE.Mesh(elbowGeo, mats.jointMat);
  femurPivot.add(elbowJoint);

  const femBody = buildCurvedTubeY(0.014, isGhost ? 0.022 : 0.024, 0.011, side * 0.002, 0.003, 8, 10);
  femBody.scale(0.84, L_FEMUR, 1.32);
  femBody.translate(0, L_FEMUR * 0.5, 0);
  const femParts = [normalizeForMerge(femBody)];
  // 5 delicate ventral gripping spines aligned along inner underside (-Z)
  for (let i = 0; i < 5; i++) {
    const sy = L_FEMUR * (0.28 + i * 0.145);
    const sp = new THREE.ConeGeometry(0.0036, 0.02 - i * 0.0012, 5);
    sp.rotateX(-Math.PI * 0.55);
    sp.translate(0, sy, -0.022);
    femParts.push(normalizeForMerge(sp));
  }
  const femurGeo = mergeGeometries(femParts, false);
  femParts.forEach((p) => p.dispose());
  geometriesToDispose.push(femurGeo);

  const femurMesh = new THREE.Mesh(femurGeo, mats.accentMat);
  femurMesh.castShadow = true;
  femurPivot.add(femurMesh);

  // 3. Tibia pivot attached strictly at exact distal tip of femur (0, L_FEMUR, 0)
  const tibiaPivot = new THREE.Group();
  tibiaPivot.position.set(0, L_FEMUR, 0);
  tibiaPivot.rotation.set(2.15, 0, 0);
  femurPivot.add(tibiaPivot);

  const wristJoint = new THREE.Mesh(wristGeo, mats.jointMat);
  tibiaPivot.add(wristJoint);

  const tibBody = buildCurvedTubeY(0.0085, 0.0062, 0.0018, 0, -0.004, 6, 8);
  tibBody.scale(1, L_TIBIA, 1);
  tibBody.translate(0, L_TIBIA * 0.5, 0);
  const tibParts = [normalizeForMerge(tibBody)];
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.ConeGeometry(0.0022, 0.011, 4);
    sp.rotateX(Math.PI * 0.45);
    sp.translate(0, L_TIBIA * (0.25 + i * 0.17), 0.008);
    tibParts.push(normalizeForMerge(sp));
  }
  const tibiaGeo = mergeGeometries(tibParts, false);
  tibParts.forEach((p) => p.dispose());
  geometriesToDispose.push(tibiaGeo);

  const tibiaMesh = new THREE.Mesh(tibiaGeo, mats.coreMat);
  tibiaMesh.castShadow = true;
  tibiaPivot.add(tibiaMesh);

  return { side, armPivot, coxaPivot, femurPivot, tibiaPivot };
}

/**
 * Curved tapered IKLeg segments with apical tibial spurs + true 3D cupped
 * leaf (Ghost) or orchid-petal (Orchid) femoral lobes.
 */
export function createMantisWalkingLegAssets(variant) {
  const isGhost = variant === 'ghost';
  const th = isGhost ? 0.0112 : 0.0122;

  const femurGeo = buildCurvedTubeY(th * 1.15, th * 1.38, th * 0.88, th * 0.72, 0, 8, 8);

  const tibParts = [normalizeForMerge(buildCurvedTubeY(th * 0.88, th * 0.64, th * 0.26, -th * 0.56, 0, 8, 8))];
  for (const s of [-1, 1]) {
    const spur = new THREE.ConeGeometry(th * 0.3, th * 1.8, 5);
    spur.rotateZ(s * 0.52);
    spur.rotateX(0.32);
    spur.translate(s * th * 0.34, 0.42, th * 0.2);
    tibParts.push(normalizeForMerge(spur));
  }
  const tibiaGeo = mergeGeometries(tibParts, false);
  tibParts.forEach((p) => p.dispose());

  const jointGeo = new THREE.SphereGeometry(th * 1.0, 8, 8);
  const footGeo = new THREE.ConeGeometry(th * 0.4, th * 1.65, 6);
  footGeo.rotateX(Math.PI);

  // Plush 3D cupped curved leaf (ghost) or orchid petal (orchid) femoral lobe along femur Y (-0.42..+0.42)
  const lobeGeo = buildSculptedLeafPlate({
    length: 0.84,
    widthAt: (v) =>
      isGhost
        ? 0.048 + Math.sin(v * Math.PI) * 0.094 + Math.sin(v * Math.PI * 3.0) * 0.022
        : 0.044 + Math.sin(v * Math.PI * 0.92 + 0.08) * 0.138,
    thicknessAt: () => (isGhost ? 0.026 : 0.03),
    cupAt: (v) => (isGhost ? 0.022 : -0.026) * Math.sin(v * Math.PI),
    waveAt: (v, s) => (isGhost ? Math.sin(v * Math.PI * 2.5) * 0.012 * Math.abs(s) : 0),
    lenSegs: 12,
    uSegs: 10,
    edgeFloor: 0.32
  });
  lobeGeo.rotateX(Math.PI * 0.5);
  lobeGeo.center();

  return { femurGeo, tibiaGeo, jointGeo, footGeo, lobeGeo };
}
