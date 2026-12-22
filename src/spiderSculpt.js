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
        : THREE.MathUtils.lerp(midR, tipR, Math.pow((t - 0.36) / 0.64, 0.92));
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

function createBoldAbdomenTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Rich velvety jet-black abdomen with subtle soft graphite sheen
  const g = ctx.createRadialGradient(size * 0.5, size * 0.42, 48, size * 0.5, size * 0.5, size * 0.55);
  g.addColorStop(0.0, '#302d33');
  g.addColorStop(0.65, '#1b191e');
  g.addColorStop(1.0, '#100e12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Crisp tufted ivory-white basal crescent band (near anterior +Z / top of canvas)
  ctx.strokeStyle = 'rgba(248, 246, 238, 0.94)';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, 178, 126, Math.PI * 1.16, Math.PI * 1.84);
  ctx.stroke();

  // Softly tufted central white triangular spot of Phidippus audax
  ctx.fillStyle = '#faf8f0';
  ctx.beginPath();
  ctx.moveTo(cx, 184);
  ctx.lineTo(cx - 56, 276);
  ctx.lineTo(cx + 56, 276);
  ctx.closePath();
  ctx.fill();

  // Paired rear lateral ivory spots
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 72, 344, 24, 30, side * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle fine plush hair stipple
  let seed = 104729;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(110, 108, 118, 0.08)' : 'rgba(8, 7, 10, 0.12)';
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 3 + rand() * 5, 8 + rand() * 14, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeacockFanMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Electric iridescent turquoise-blue outer abdominal fan with crisp white fringe
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 24, size * 0.5, size * 0.5, size * 0.49);
  grad.addColorStop(0.0, '#18e0d8');
  grad.addColorStop(0.62, '#0b9de0');
  grad.addColorStop(0.84, '#184480');
  grad.addColorStop(0.92, '#faf7ef');
  grad.addColorStop(1.0, '#f5efe2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Symmetrical fiery crimson peacock bands
  ctx.fillStyle = '#e83316';
  ctx.beginPath();
  ctx.ellipse(cx, 252, 46, 122, 0, 0, Math.PI * 2);
  ctx.fill();

  for (const side of [-1, 1]) {
    ctx.fillStyle = '#eb3818';
    ctx.beginPath();
    ctx.ellipse(cx + side * 116, 218, 34, 88, side * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(cx + side * 82, 366, 48, 26, -side * 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Deep velvety black paired eyespots with bright aqua rim glint
    ctx.fillStyle = '#0e0d12';
    ctx.beginPath();
    ctx.ellipse(cx + side * 68, 262, 30, 36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2de4dc';
    ctx.beginPath();
    ctx.ellipse(cx + side * 60, 250, 7, 9, -0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeacockProsomaMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#241914';
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Fiery orange-red & electric cyan dorsal cephalothorax stripes
  ctx.fillStyle = '#ee551c';
  ctx.fillRect(cx - 64, 24, 34, size - 48);
  ctx.fillRect(cx + 30, 24, 34, size - 48);
  ctx.fillStyle = '#4ad0e8';
  ctx.fillRect(cx - 18, 28, 36, size - 56);

  // Warm tan-copper outer cheeks
  const gL = ctx.createLinearGradient(0, 0, cx - 64, 0);
  gL.addColorStop(0, '#5a3d2a');
  gL.addColorStop(1, 'rgba(36, 25, 20, 0)');
  ctx.fillStyle = gL;
  ctx.fillRect(0, 0, cx - 64, size);
  const gR = ctx.createLinearGradient(size, 0, cx + 64, 0);
  gR.addColorStop(0, '#5a3d2a');
  gR.addColorStop(1, 'rgba(36, 25, 20, 0)');
  ctx.fillStyle = gR;
  ctx.fillRect(cx + 64, 0, size - (cx + 64), size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeacockFlapMap() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0.0, '#10a5e0');
  g.addColorStop(0.55, '#17c9d4');
  g.addColorStop(0.84, '#184682');
  g.addColorStop(0.92, '#faf7ef');
  g.addColorStop(1.0, '#f5efe2');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#e83416';
  ctx.beginPath();
  ctx.ellipse(size * 0.42, size * 0.5, 28, 72, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpiderMaterials(variant = 'bold') {
  const isPeacock = variant === 'peacock';
  const textures = [];

  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.002 } : {};

  if (!isPeacock) {
    const abdTex = loadBugTexture('bold-spider-abdomen.png', createBoldAbdomenTexture());
    const prosomaTex = loadBugTexture('bold-spider-prosoma.png', null);
    if (prosomaTex) textures.push(prosomaTex);
    textures.push(abdTex);

    const bodyBump = bumpMap ? { bumpMap, bumpScale: 0.0045 } : {};
    const prosomaBump = bumpMap ? { bumpMap, bumpScale: 0.005 } : {};
    const abdBump = bumpMap ? { bumpMap, bumpScale: 0.0055 } : {};

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x201d21,
      ...bodyBump,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.65,
      sheenColor: new THREE.Color(0x665e58),
      sheenRoughness: 0.72,
      envMapIntensity: 0.24
    });
    const prosomaMat = new THREE.MeshPhysicalMaterial({
      ...(prosomaTex ? { map: prosomaTex } : { color: 0x221f23 }),
      ...prosomaBump,
      roughness: 0.84,
      metalness: 0.0,
      sheen: 0.7,
      sheenColor: new THREE.Color(0x6d655e),
      sheenRoughness: 0.72,
      envMapIntensity: 0.24
    });
    const abdomenMat = new THREE.MeshPhysicalMaterial({
      map: abdTex,
      ...abdBump,
      roughness: 0.84,
      metalness: 0.0,
      sheen: 0.72,
      sheenColor: new THREE.Color(0x6d655e),
      sheenRoughness: 0.72,
      envMapIntensity: 0.24
    });
    const cheliceraMat = new THREE.MeshPhysicalMaterial({
      color: 0x18b56c,
      emissive: 0x052414,
      emissiveIntensity: 0.22,
      metalness: 0.65,
      roughness: 0.22,
      clearcoat: 0.7,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.55
    });
    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x060608,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 0.9
    });
    const legDarkMat = new THREE.MeshPhysicalMaterial({
      color: 0x232028,
      roughness: 0.62,
      sheen: 0.65,
      sheenColor: new THREE.Color(0x5a5662),
      sheenRoughness: 0.64
    });
    const bandMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2bcb2,
      roughness: 0.68,
      sheen: 0.8,
      sheenColor: new THREE.Color(0xedeae2),
      sheenRoughness: 0.6
    });
    const footMat = new THREE.MeshPhysicalMaterial({
      color: 0x161419,
      roughness: 0.56
    });

    const all = [bodyMat, prosomaMat, abdomenMat, cheliceraMat, eyeMat, legDarkMat, bandMat, footMat];
    all.forEach((m) => (m.userData = { storybookStyled: true }));

    return {
      bodyMat,
      prosomaMat,
      abdomenMat,
      cheliceraMat,
      eyeMat,
      legDarkMat,
      bandMat,
      footMat,
      textures,
      dispose: () => {
        textures.forEach((t) => disposeOwnedTexture(t));
        all.forEach((m) => m.dispose());
      }
    };
  }

  const fanTex = loadBugTexture('peacock-fan.png', createPeacockFanMap());
  const prosomaTex = loadBugTexture('peacock-prosoma.png', createPeacockProsomaMap());
  const flapTex = loadBugTexture('peacock-flap.png', createPeacockFlapMap());
  textures.push(fanTex, prosomaTex, flapTex);

  const pBump = bumpMap ? { bumpMap, bumpScale: 0.005 } : {};
  const fBump = bumpMap ? { bumpMap, bumpScale: 0.004 } : {};

  const prosomaMat = new THREE.MeshPhysicalMaterial({
    map: prosomaTex,
    ...pBump,
    roughness: 0.82,
    sheen: 0.8,
    sheenColor: new THREE.Color(0xdc9a76),
    sheenRoughness: 0.68,
    envMapIntensity: 0.24
  });
  const fanMat = new THREE.MeshPhysicalMaterial({
    map: fanTex,
    ...fBump,
    roughness: 0.56,
    metalness: 0.06,
    clearcoat: 0.16,
    clearcoatRoughness: 0.42,
    sheen: 0.6,
    sheenColor: new THREE.Color(0x4be8e8),
    sheenRoughness: 0.58,
    envMapIntensity: 0.26,
    side: THREE.FrontSide
  });
  fanMat.userData = { storybookStyled: true };
  fanMat.customProgramCacheKey = () => 'peacock-fan-irid-v1';
  fanMat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float ndv = abs(dot(normalize(normal), normalize(geometryViewDir)));
        float rim = 1.0 - smoothstep(0.18, 0.62, ndv);
        outgoingLight += vec3(0.12, 0.46, 0.58) * rim * 0.22;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };
  fanMat.needsUpdate = true;

  const fanFlapMat = new THREE.MeshPhysicalMaterial({
    map: flapTex,
    ...fBump,
    roughness: 0.56,
    metalness: 0.05,
    clearcoat: 0.14,
    clearcoatRoughness: 0.42,
    sheen: 0.65,
    sheenColor: new THREE.Color(0x52e8ec),
    envMapIntensity: 0.26,
    side: THREE.FrontSide
  });
  const fanBackMat = new THREE.MeshPhysicalMaterial({
    color: 0x2c221b,
    roughness: 0.72,
    sheen: 0.6,
    sheenColor: new THREE.Color(0x634d3d)
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x060608,
    roughness: 0.04,
    clearcoat: 1.0,
    envMapIntensity: 0.9
  });
  const legMat = new THREE.MeshPhysicalMaterial({
    color: 0x6b452d,
    roughness: 0.58,
    sheen: 0.6,
    sheenColor: new THREE.Color(0xa67c5c)
  });
  const bandMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0ba9b,
    roughness: 0.62,
    sheen: 0.65,
    sheenColor: new THREE.Color(0xf2e6d4)
  });
  const leg3Mat = new THREE.MeshPhysicalMaterial({
    color: 0x171419,
    roughness: 0.52,
    sheen: 0.75,
    sheenColor: new THREE.Color(0x4c4854)
  });
  const whiteTipMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbf8f0,
    roughness: 0.64,
    sheen: 0.9,
    sheenColor: new THREE.Color(0xffffff)
  });

  const all = [prosomaMat, fanMat, fanFlapMat, fanBackMat, eyeMat, legMat, bandMat, leg3Mat, whiteTipMat];
  all.forEach((m) => (m.userData = { storybookStyled: true }));

  return {
    prosomaMat,
    fanMat,
    fanFlapMat,
    fanBackMat,
    eyeMat,
    legMat,
    bandMat,
    leg3Mat,
    whiteTipMat,
    textures,
    dispose: () => {
      textures.forEach((t) => disposeOwnedTexture(t));
      all.forEach((m) => m.dispose());
    }
  };
}

/**
 * Sculpted boxy-rounded Salticidae prosoma with flat ocular deck, sloped rear drop,
 * subtle orbital eye rims around all 8 glossy eyes, curved 2-segment fuzzy pedipalps,
 * and twin sculpted tapered iridescent-emerald chelicerae (for 'bold').
 */
export function buildSculptedSalticidProsoma(variant, mats, disposables) {
  const isPeacock = variant === 'peacock';
  const prosomaGroup = new THREE.Group();
  const sx = isPeacock ? 0.104 : 0.12;
  const sy = isPeacock ? 0.08 : 0.092;
  const sz = isPeacock ? 0.112 : 0.128;

  const pGeo = new THREE.SphereGeometry(1, 24, 18);
  const pos = pGeo.attributes.position;
  const uv = pGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Classic jumping-spider boxy flat-topped front ocular deck + gentle rear slope
    const boxBoost = y > 0 && z > -0.2 ? 1.08 : 1.0;
    const flatTop = y > 0.62 ? 0.62 + (y - 0.62) * 0.42 : y;
    const rearSlope = z < -0.15 && y > 0 ? y * (1 - (-z - 0.15) * 0.25) : flatTop;
    const flatBottom = y < 0 ? rearSlope * 0.68 : rearSlope;

    x *= sx * boxBoost;
    y = flatBottom * sy;
    z *= sz * (y > 0 && z > 0 ? 1.04 : 1.0);
    pos.setXYZ(i, x, y, z);

    const vy = vyPos(pos, i);
    const push = vy >= 0 ? 1.0 : 1.0 + Math.min(0.14, (-vy / sy) * 0.22);
    const u = THREE.MathUtils.clamp(0.5 + (x / (sx * 1.15)) * 0.46 * push, 0.02, 0.98);
    const v = THREE.MathUtils.clamp(0.5 + (z / sz) * 0.46 * push, 0.02, 0.98);
    uv.setXY(i, u, v);
  }
  pGeo.computeVertexNormals();
  disposables.push(pGeo);
  const pMesh = new THREE.Mesh(pGeo, mats.prosomaMat || mats.bodyMat);
  pMesh.castShadow = true;
  pMesh.receiveShadow = true;
  prosomaGroup.add(pMesh);

  // 8 glossy Salticidae eyes seated cleanly in subtle orbital rims
  const eyeSpecs = isPeacock
    ? [
        { x: 0.032, y: 0.02, z: 0.098, r: 0.029 },
        { x: 0.068, y: 0.022, z: 0.084, r: 0.017 },
        { x: 0.062, y: 0.042, z: 0.042, r: 0.01 },
        { x: 0.076, y: 0.044, z: -0.006, r: 0.014 }
      ]
    : [
        { x: 0.036, y: 0.024, z: 0.116, r: 0.034 },
        { x: 0.078, y: 0.026, z: 0.1, r: 0.019 },
        { x: 0.07, y: 0.046, z: 0.048, r: 0.011 },
        { x: 0.086, y: 0.048, z: -0.008, r: 0.016 }
      ];
  eyeSpecs.forEach((e) => {
    const eyeGeo = new THREE.SphereGeometry(e.r, 14, 12);
    const rimGeo = new THREE.TorusGeometry(e.r * 1.02, e.r * 0.14, 7, 16);
    disposables.push(eyeGeo, rimGeo);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, mats.eyeMat);
      eye.position.set(side * e.x, e.y, e.z);
      prosomaGroup.add(eye);

      const rim = new THREE.Mesh(rimGeo, isPeacock ? mats.prosomaMat : mats.bodyMat);
      rim.position.set(side * e.x, e.y, e.z - e.r * 0.18);
      rim.rotation.y = side * (e.z < 0.05 ? 1.2 : 0.25);
      prosomaGroup.add(rim);
    }
  });

  // Jewel-like tapered iridescent emerald-green chelicerae for Bold Jumping Spider
  if (!isPeacock) {
    const chelGeo = new THREE.SphereGeometry(1, 14, 12);
    const cp = chelGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      const z = cp.getZ(i);
      const taper = y < 0 ? 1 + y * 0.25 : 1 - y * 0.1;
      cp.setXYZ(i, x * 0.026 * taper, y * 0.042, z * 0.025 * taper);
    }
    chelGeo.computeVertexNormals();
    disposables.push(chelGeo);
    for (const side of [-1, 1]) {
      const chel = new THREE.Mesh(chelGeo, mats.cheliceraMat);
      chel.position.set(side * 0.026, -0.022, 0.114);
      chel.rotation.z = side * 0.08;
      chel.castShadow = true;
      prosomaGroup.add(chel);
    }
  }

  // Plump curved 2-segment fuzzy pedipalps
  const palpBaseGeo = buildCurvedTubeY(0.011, 0.013, 0.012, 0.005, 0.004, 8, 6);
  palpBaseGeo.scale(1, 0.036, 1);
  const palpTipGeo = new THREE.SphereGeometry(isPeacock ? 0.015 : 0.017, 10, 8);
  palpTipGeo.scale(0.95, 1.35, 0.92);
  disposables.push(palpBaseGeo, palpTipGeo);

  const pedipalps = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * (isPeacock ? 0.048 : 0.056), isPeacock ? -0.014 : -0.018, isPeacock ? 0.094 : 0.106);

    const pMat = isPeacock ? mats.whiteTipMat : mats.bandMat;
    const base = new THREE.Mesh(palpBaseGeo, pMat);
    base.position.set(0, -0.01, 0.01);
    base.rotation.set(0.62, 0, side * 0.34);
    pivot.add(base);

    const tip = new THREE.Mesh(palpTipGeo, pMat);
    tip.position.set(side * 0.008, -0.022, 0.022);
    tip.rotation.set(0.55, 0, side * 0.25);
    pivot.add(tip);

    prosomaGroup.add(pivot);
    pedipalps.push({ side, pivot });
  }

  return { prosomaGroup, pedipalps };
}

function vyPos(pos, i) {
  return pos.getY(i);
}

/**
 * Solid ventral sternum + rounded pedicel waist collar bridging prosoma
 * cleanly into abdomen + 8 rounded coxal hip socket bosses directly covering
 * every walking IKLeg hip coordinate.
 */
export function buildSculptedSpiderSternum(hipSpecs, variant, mats, disposables) {
  const isPeacock = variant === 'peacock';
  const group = new THREE.Group();
  const baseMat = isPeacock ? mats.legMat : mats.bodyMat;
  const socketMat = isPeacock ? mats.bandMat : mats.legDarkMat;

  const sternumGeo = new THREE.SphereGeometry(1, 18, 12);
  sternumGeo.scale(isPeacock ? 0.088 : 0.104, 0.044, isPeacock ? 0.092 : 0.106);
  disposables.push(sternumGeo);
  const sternum = new THREE.Mesh(sternumGeo, baseMat);
  sternum.position.set(0, isPeacock ? 0.072 : 0.08, isPeacock ? 0.032 : 0.042);
  sternum.castShadow = true;
  group.add(sternum);

  // Smooth pedicel waist collar bridging prosoma -> abdomen
  const waistGeo = new THREE.SphereGeometry(isPeacock ? 0.036 : 0.042, 12, 10);
  waistGeo.scale(1.12, 0.85, 1.3);
  disposables.push(waistGeo);
  const waist = new THREE.Mesh(waistGeo, baseMat);
  waist.position.set(0, isPeacock ? 0.094 : 0.104, isPeacock ? -0.046 : -0.052);
  waist.castShadow = true;
  group.add(waist);

  const socketGeo = new THREE.SphereGeometry(isPeacock ? 0.017 : 0.019, 10, 8);
  socketGeo.scale(1.15, 0.9, 0.95);
  disposables.push(socketGeo);
  hipSpecs.forEach((ps) => {
    for (const side of [-1, 1]) {
      const s = new THREE.Mesh(socketGeo, socketMat);
      s.position.set(side * (ps.xHip - 0.008), isPeacock ? 0.078 : 0.088, ps.zHip);
      s.castShadow = true;
      group.add(s);
    }
  });

  return group;
}

/**
 * Plump sculpted ovoid-teardrop velvety abdomen for Bold Jumping Spider
 * with twin tiny sculpted rear spinnerets.
 */
export function buildSculptedBoldAbdomen(mats, disposables) {
  const abdomenGroup = new THREE.Group();

  const abdGeo = new THREE.SphereGeometry(1, 26, 20);
  const pos = abdGeo.attributes.position;
  const uv = abdGeo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Slightly fuller front/mid shoulders, gently tapered rounded rear spinneret end
    const taper = z < 0 ? 1 + z * 0.16 : 1 - z * 0.06;
    const vx = x * 0.148 * taper;
    const vy = y * (y >= 0 ? 0.12 : 0.102) * taper;
    const vz = z * 0.172;
    pos.setXYZ(i, vx, vy, vz);
    const push = y >= 0 ? 1.0 : 1.0 + Math.min(0.14, -y * 0.22);
    const u = THREE.MathUtils.clamp(0.5 + x * 0.46 * push, 0.02, 0.98);
    const v = THREE.MathUtils.clamp(0.5 + z * 0.46 * push, 0.02, 0.98);
    uv.setXY(i, u, v);
  }
  abdGeo.computeVertexNormals();
  disposables.push(abdGeo);
  const abdMesh = new THREE.Mesh(abdGeo, mats.abdomenMat);
  abdMesh.castShadow = true;
  abdMesh.receiveShadow = true;
  abdomenGroup.add(abdMesh);

  // Twin tiny velvety spinneret nubs at rear
  const spinGeo = new THREE.ConeGeometry(0.011, 0.032, 7);
  spinGeo.rotateX(-Math.PI * 0.55);
  disposables.push(spinGeo);
  for (const side of [-1, 1]) {
    const sp = new THREE.Mesh(spinGeo, mats.bodyMat);
    sp.position.set(side * 0.018, -0.02, -0.168);
    sp.rotation.y = side * 0.16;
    abdomenGroup.add(sp);
  }

  return abdomenGroup;
}

/**
 * Watertight thick-beveled 3D sculpted Peacock abdominal fan + twin foldable
 * 3D thick-beveled iridescent lateral flaps (never paper-thin CircleGeometry!).
 */
export function buildSculptedPeacockFan(mats, disposables) {
  const fanPivot = new THREE.Group();
  fanPivot.rotation.order = 'YXZ';

  // Solid thick-beveled 3D fan body centered around (0, -0.008, -0.115)
  const fanGeo = new THREE.SphereGeometry(1, 28, 20);
  const fp = fanGeo.attributes.position;
  const fuv = fanGeo.attributes.uv;
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i);
    const y = fp.getY(i);
    const z = fp.getZ(i);
    // Slightly fuller cushioned upper iridescent display plate, softly rounded dark underside
    const vy = y >= 0 ? Math.pow(y, 0.72) * 0.056 : y * 0.036;
    fp.setXYZ(i, x * 0.122, vy, z * 0.138);
    if (y >= -0.08) {
      fuv.setXY(i, 0.5 + x * 0.46, 0.5 + z * 0.46);
    } else {
      fuv.setXY(i, 0.02, 0.02);
    }
  }
  fanGeo.computeVertexNormals();
  disposables.push(fanGeo);
  const mainFan = new THREE.Mesh(fanGeo, mats.fanMat);
  mainFan.position.set(0, -0.008, -0.115);
  mainFan.castShadow = true;
  mainFan.receiveShadow = true;
  fanPivot.add(mainFan);

  // Twin watertight 3D thick-beveled foldable lateral flaps (no 2D planes!)
  const fanFlaps = [];
  for (const side of [-1, 1]) {
    const fPivot = new THREE.Group();
    fPivot.position.set(side * 0.102, 0.006, -0.115);

    const flapGeo = new THREE.SphereGeometry(1, 18, 12);
    const lp = flapGeo.attributes.position;
    const luv = flapGeo.attributes.uv;
    for (let i = 0; i < lp.count; i++) {
      const x = lp.getX(i); // -1..1
      const y = lp.getY(i);
      const z = lp.getZ(i);
      // Shift X so x=0 is at the hinge root and flap extends strictly outward (side * 0..0.082)
      const extT = (x * side + 1) * 0.5;
      const vx = side * extT * 0.084;
      const vy = y * 0.014 * (0.45 + 0.55 * (1 - extT * 0.4));
      const vz = z * 0.108 * (0.72 + 0.28 * Math.sin(extT * Math.PI * 0.85));
      lp.setXYZ(i, vx, vy, vz);
      luv.setXY(i, extT, 0.5 + z * 0.46);
    }
    flapGeo.computeVertexNormals();
    disposables.push(flapGeo);

    const flapMesh = new THREE.Mesh(flapGeo, mats.fanFlapMat);
    flapMesh.castShadow = true;
    fPivot.visible = false;
    fPivot.add(flapMesh);
    fanPivot.add(fPivot);
    fanFlaps.push({ side, pivot: fPivot, mesh: flapMesh });
  }

  return { fanPivot, fanFlaps };
}

/**
 * Curved fuzzy tapered arachnid IKLeg assets aligned along Y = -0.5..+0.5.
 * When `isSemaphore` is true (Peacock Pair III), builds a plush black fringed
 * semaphore leg with an enlarged velvety snow-white paddle-brush foot tip!
 */
export function createSpiderWalkingLegAssets(thickness = 0.01, { isSemaphore = false } = {}) {
  const femurParts = [
    normalizeForMerge(buildCurvedTubeY(thickness * 1.15, thickness * 1.46, thickness * 0.94, thickness * 0.65, 0, 8, 8))
  ];
  const tibParts = [
    normalizeForMerge(buildCurvedTubeY(thickness * 0.9, thickness * 0.72, thickness * 0.28, -thickness * 0.52, 0, 8, 8))
  ];

  // Subtle soft organic bristle tufts along leg flanks
  const bristleCount = isSemaphore ? 4 : 2;
  for (let i = 0; i < bristleCount; i++) {
    const ty = -0.26 + (i / Math.max(1, bristleCount - 1)) * 0.52;
    for (const s of [-1, 1]) {
      const tuft = new THREE.ConeGeometry(thickness * 0.34, thickness * (isSemaphore ? 2.4 : 1.55), 5);
      tuft.rotateZ(s * 1.15);
      tuft.translate(s * thickness * 0.85, ty, 0);
      tibParts.push(normalizeForMerge(tuft));
      tuft.dispose();
    }
  }

  const femurGeo = mergeGeometries(femurParts, false);
  femurParts.forEach((p) => p.dispose());
  const tibiaGeo = mergeGeometries(tibParts, false);
  tibParts.forEach((p) => p.dispose());

  const jointGeo = new THREE.SphereGeometry(thickness * 1.0, 8, 8);
  let footGeo;
  if (isSemaphore) {
    // Plush enlarged velvety white paddle-brush semaphore tip
    footGeo = new THREE.SphereGeometry(thickness * 1.85, 10, 8);
    footGeo.scale(1.0, 1.55, 0.85);
  } else {
    footGeo = new THREE.ConeGeometry(thickness * 0.42, thickness * 1.6, 6);
    footGeo.rotateX(Math.PI);
  }

  return { femurGeo, tibiaGeo, jointGeo, footGeo };
}
