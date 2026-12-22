import * as THREE from 'three';
import { loadBugTexture, loadPainterlyBumpTexture, disposeOwnedTexture } from './bugTextures.js';

/**
 * Watertight tapered organic tube swept along any 3D CatmullRomCurve3 with closed caps.
 */
function buildTaperedCurveTube(curve, segs, radial, radiusFn) {
  const frames = curve.computeFrenetFrames(segs, false);
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const p = curve.getPointAt(t);
    const N = frames.normals[j];
    const B = frames.binormals[j];
    const r = Math.max(0.0008, radiusFn(t));

    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const ang = u * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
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

function createMonarchForewingMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Velvety black border & vein frame
  ctx.fillStyle = '#141110';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createLinearGradient(0, size * 0.85, size * 0.9, size * 0.12);
  grad.addColorStop(0.0, '#bd3a04');
  grad.addColorStop(0.55, '#e85b08');
  grad.addColorStop(0.88, '#f67f12');
  grad.addColorStop(1.0, '#fa9d24');

  const cells = [
    [[34, 108], [252, 134], [256, 206], [38, 178]],
    [[284, 106], [374, 88], [392, 118], [294, 138]],
    [[286, 152], [392, 132], [406, 166], [292, 186]],
    [[278, 202], [396, 188], [402, 232], [274, 238]],
    [[266, 250], [402, 248], [396, 304], [252, 290]],
    [[182, 224], [386, 314], [372, 374], [152, 294]],
    [[76, 210], [362, 384], [346, 444], [56, 344]],
    [[34, 216], [320, 446], [226, 466], [32, 392]]
  ];

  ctx.fillStyle = grad;
  cells.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  });

  // Warm apical amber spots
  ctx.fillStyle = '#fdd07e';
  [
    [408, 112, 17, 10.5, -0.3],
    [422, 150, 18, 10.5, -0.2],
    [430, 194, 16, 10, -0.1]
  ].forEach(([cx, cy, rx, ry, rot]) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  });

  // Double row of crisp white marginal spots
  ctx.fillStyle = '#faf7f0';
  [
    [452, 146, 6.8], [462, 184, 7.2], [458, 224, 7.4], [448, 266, 7.6],
    [438, 310, 7.5], [426, 354, 7.3], [414, 396, 7.0], [398, 434, 6.6],
    [434, 164, 5.6], [440, 206, 6.2], [434, 248, 6.3], [424, 290, 6.3],
    [414, 334, 6.1], [402, 376, 5.9], [388, 416, 5.5],
    [296, 66, 6.4], [336, 60, 6.7], [376, 62, 6.4]
  ].forEach(([cx, cy, r]) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMonarchHindwingMap() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#141110';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(80, 220, 24, 220, 256, 320);
  grad.addColorStop(0.0, '#c64306');
  grad.addColorStop(0.6, '#ea620a');
  grad.addColorStop(1.0, '#f58418');

  const sectors = [
    [[40, 120], [270, 56], [340, 108], [96, 178]],
    [[76, 192], [352, 122], [392, 186], [154, 232]],
    [[148, 246], [398, 202], [404, 266], [172, 286]],
    [[148, 298], [398, 282], [378, 344], [126, 336]],
    [[96, 346], [366, 358], [320, 412], [76, 386]],
    [[44, 386], [296, 420], [226, 456], [34, 420]],
    [[48, 198], [192, 182], [212, 256], [62, 294]]
  ];

  ctx.fillStyle = grad;
  sectors.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  });

  // Male androconial scent pouch
  ctx.fillStyle = '#120f0e';
  ctx.beginPath();
  ctx.ellipse(244, 322, 18, 12, 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Double row of white marginal dots along outer curved border
  ctx.fillStyle = '#faf7f0';
  for (let i = 0; i < 11; i++) {
    const a = -0.82 + (i / 10) * 1.95;
    ctx.beginPath();
    ctx.arc(152 + Math.cos(a) * 288, 250 + Math.sin(a) * 212, 6.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(152 + Math.cos(a + 0.06) * 268, 250 + Math.sin(a + 0.06) * 195, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMonarchBodyMap() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1a1616';
  ctx.fillRect(0, 0, size, size);

  // Crisp polka dots on velvety monarch thorax & abdomen
  ctx.fillStyle = '#faf6ee';
  [
    [52, 48, 8], [104, 44, 9], [156, 44, 9], [206, 52, 8],
    [42, 92, 7.5], [88, 96, 8], [168, 96, 8], [214, 92, 7.5],
    [60, 148, 7], [196, 148, 7], [56, 198, 6.5], [200, 198, 6.5]
  ].forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMonarchMaterials() {
  const forewingTex = loadBugTexture('monarch-forewing.png', createMonarchForewingMap());
  const hindwingTex = loadBugTexture('monarch-hindwing.png', createMonarchHindwingMap());
  const bodyTex = createMonarchBodyMap();
  const bumpMap = loadPainterlyBumpTexture();
  const bOpt = bumpMap ? { bumpMap, bumpScale: 0.003 } : {};

  const makeWingMat = (map, key) => {
    const mat = new THREE.MeshPhysicalMaterial({
      map,
      ...bOpt,
      roughness: 0.76,
      metalness: 0.0,
      sheen: 0.55,
      sheenColor: new THREE.Color(0xffbd68),
      sheenRoughness: 0.68,
      envMapIntensity: 0.2,
      side: THREE.FrontSide
    });
    mat.userData = { storybookStyled: true };
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      const patch = `
        {
          // Subtle sunlit warm orange-gold stained-glass translucency
          float orangeMask = smoothstep(0.18, 0.55, diffuseColor.r - diffuseColor.b);
          float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.45 + 0.34, 0.28, 1.2);
          outgoingLight += vec3(0.56, 0.24, 0.04) * orangeMask * litAmt * 0.2;
        }
        #include <opaque_fragment>
      `;
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
    };
    mat.needsUpdate = true;
    return mat;
  };

  const forewingMat = makeWingMat(forewingTex, 'monarch-forewing-v1');
  const hindwingMat = makeWingMat(hindwingTex, 'monarch-hindwing-v1');

  const bodyMat = new THREE.MeshPhysicalMaterial({
    map: bodyTex,
    roughness: 0.8,
    metalness: 0.0,
    sheen: 0.75,
    sheenColor: new THREE.Color(0x524b4a),
    sheenRoughness: 0.66,
    envMapIntensity: 0.22
  });
  const darkMat = new THREE.MeshPhysicalMaterial({
    color: 0x181414,
    roughness: 0.62,
    clearcoat: 0.08,
    envMapIntensity: 0.22
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x090707,
    roughness: 0.05,
    clearcoat: 1.0,
    envMapIntensity: 0.85
  });

  [bodyMat, darkMat, eyeMat].forEach((m) => (m.userData = { storybookStyled: true }));

  const textures = [forewingTex, hindwingTex, bodyTex];
  return {
    forewingTex,
    hindwingTex,
    bodyTex,
    forewingMat,
    hindwingMat,
    bodyMat,
    darkMat,
    eyeMat,
    dispose: () => {
      textures.forEach((t) => disposeOwnedTexture(t));
      [forewingMat, hindwingMat, bodyMat, darkMat, eyeMat].forEach((m) => m.dispose());
    }
  };
}

/**
 * Watertight thin-beveled 3D sculpted Monarch wing mesh with natural aerodynamic
 * camber, gentle scalloped outer margin, and real leading-edge costal thickness
 * tapering cleanly to cushioned outer edges.
 *
 * UVs:
 *   u: 0 (wing root at thorax) -> 1 (outer tip)
 *   v: 0 (trailing posterior margin) -> 1 (leading costal margin, +Z)
 */
export function createSculptedButterflyWingGeometry(side, isForewing = true) {
  const uSegs = 20;
  const vSegs = 16;
  const spanX = isForewing ? 0.44 : 0.315;
  const zMin = isForewing ? -0.095 : -0.245;
  const zMax = isForewing ? 0.195 : 0.052;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Smooth organic leading (+Z) and trailing (-Z) edge profiles as a function of span u (0..1)
  const sampleBounds = (u) => {
    if (isForewing) {
      const lead =
        u < 0.65
          ? THREE.MathUtils.lerp(0.06, 0.19, Math.sin((u / 0.65) * Math.PI * 0.5))
          : THREE.MathUtils.lerp(0.19, 0.125, Math.pow((u - 0.65) / 0.35, 1.3));
      const trail =
        u < 0.52
          ? THREE.MathUtils.lerp(-0.036, -0.092, Math.sin((u / 0.52) * Math.PI * 0.5))
          : THREE.MathUtils.lerp(-0.092, 0.115, Math.pow((u - 0.52) / 0.48, 1.65));
      return [trail, lead];
    }
    const lead =
      u < 0.55
        ? THREE.MathUtils.lerp(0.025, 0.048, Math.sin((u / 0.55) * Math.PI * 0.5))
        : THREE.MathUtils.lerp(0.048, -0.085, Math.pow((u - 0.55) / 0.45, 1.45));
    const trail =
      u < 0.48
        ? THREE.MathUtils.lerp(-0.115, -0.242, Math.sin((u / 0.48) * Math.PI * 0.5))
        : THREE.MathUtils.lerp(-0.242, -0.09, Math.pow((u - 0.48) / 0.52, 1.25));
    return [trail, lead];
  };

  const evalPt = (u, v, isTop) => {
    const [zBack, zFront] = sampleBounds(u);
    // Gentle organic scalloped margin along outer tip (u -> 1)
    const scallop = u > 0.72 ? Math.sin(v * Math.PI * 6) * 0.008 * ((u - 0.72) / 0.28) : 0;
    const x = side * (0.015 + u * (spanX - 0.015) + scallop);
    const z = THREE.MathUtils.lerp(zBack, zFront, v);

    // Subtle natural aerodynamic camber arch across chord & slight upward sweep along span
    const camber = Math.sin(v * Math.PI) * 0.012 * (0.4 + 0.6 * Math.sin(u * Math.PI)) + Math.pow(u, 1.5) * 0.014;

    // Leading-edge costal vein thickness tapering gracefully to cushioned outer edges
    const leadBoost = Math.pow(v, 2.2) * (1 - u * 0.55) * 0.007;
    const thick = Math.max(0.0042, 0.0052 * (1 - u * 0.32) + leadBoost);

    const y = camber + (isTop ? thick * 0.5 : -thick * 0.5);

    const uvU = THREE.MathUtils.clamp(Math.abs(x) / spanX, 0.01, 0.99);
    const uvV = THREE.MathUtils.clamp((z - zMin) / Math.max(0.01, zMax - zMin), 0.01, 0.99);
    return [x, y, z, uvU, uvV];
  };

  const row = uSegs + 1;
  const layerVerts = row * (vSegs + 1);
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, true);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }
  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs;
    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const [x, y, z, uu, uv] = evalPt(u, v, false);
      positions.push(x, y, z);
      uvs.push(uu, uv);
    }
  }

  // Top face winding: side=+1 -> (b-a)=(+X), (c-a)=(+Z) -> (c-a) x (b-a) = +Y outward
  // side=-1 -> (b-a)=(-X), (c-a)=(+Z) -> (b-a) x (c-a) = +Y outward
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * row + i;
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
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = layerVerts + j * row + i;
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

  // Stitch all 4 perimeter edges watertight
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
  const rootO = range(vSegs + 1, (j) => j * row);
  const tipO = range(vSegs + 1, (j) => j * row + uSegs);
  const trO = range(uSegs + 1, (i) => i);
  const ldO = range(uSegs + 1, (i) => vSegs * row + i);
  stitch(rootO, rootO.map((x) => x + layerVerts), side < 0);
  stitch(tipO, tipO.map((x) => x + layerVerts), side > 0);
  stitch(trO, trO.map((x) => x + layerVerts), side > 0);
  stitch(ldO, ldO.map((x) => x + layerVerts), side < 0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Full sculpted Monarch Butterfly body assembly matching DanausRig.update()'s
 * exact pivot contract: { bodyGroup, foreWingPivots, hindWingPivots, antennae, legs }.
 */
export function buildSculptedMonarchBody(mats, disposables) {
  const bodyGroup = new THREE.Group();
  bodyGroup.rotation.order = 'YXZ';

  // Plump sculpted velvety thorax with subtle rounded shoulder tegulae
  const thoraxGeo = new THREE.SphereGeometry(1, 20, 14);
  thoraxGeo.scale(0.039, 0.044, 0.075);
  disposables.push(thoraxGeo);
  const thorax = new THREE.Mesh(thoraxGeo, mats.bodyMat);
  thorax.position.set(0, 0, 0.015);
  thorax.castShadow = true;
  bodyGroup.add(thorax);

  const tegulaGeo = new THREE.SphereGeometry(0.022, 10, 8);
  tegulaGeo.scale(0.68, 0.72, 1.45);
  disposables.push(tegulaGeo);
  for (const side of [-1, 1]) {
    const teg = new THREE.Mesh(tegulaGeo, mats.darkMat);
    teg.position.set(side * 0.028, 0.024, 0.028);
    bodyGroup.add(teg);
  }

  // Segmented gently curved tapering velvety abdomen (-Z)
  const abdSegs = 6;
  const abdSegGeo = new THREE.SphereGeometry(1, 14, 10);
  disposables.push(abdSegGeo);
  for (let i = 0; i < abdSegs; i++) {
    const t = i / (abdSegs - 1);
    const seg = new THREE.Mesh(abdSegGeo, mats.bodyMat);
    const r = THREE.MathUtils.lerp(0.026, 0.013, t * t) * (0.9 + Math.sin(t * Math.PI) * 0.22);
    seg.scale.set(r, r * 1.08, 0.042);
    seg.position.set(0, -0.004 - Math.sin(t * Math.PI * 0.85) * 0.014, -0.045 - i * 0.042);
    seg.rotation.x = 0.06 + t * 0.12;
    seg.castShadow = true;
    bodyGroup.add(seg);
  }

  // Rounded dark head + glossy eyes + true 3D coiled logarithmic watch-spring proboscis
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.006, 0.095);
  bodyGroup.add(headGroup);

  const headGeo = new THREE.SphereGeometry(0.026, 16, 12);
  disposables.push(headGeo);
  headGroup.add(new THREE.Mesh(headGeo, mats.bodyMat));

  // Coiled watch-spring logarithmic spiral proboscis beneath head
  const probPts = [];
  for (let i = 0; i <= 18; i++) {
    const u = i / 18;
    const ang = u * Math.PI * 3.1;
    const r = THREE.MathUtils.lerp(0.018, 0.004, u);
    probPts.push(new THREE.Vector3(0, -0.022 + Math.cos(ang) * r * 0.85, 0.016 + Math.sin(ang) * r));
  }
  const probGeo = buildTaperedCurveTube(new THREE.CatmullRomCurve3(probPts), 22, 6, (t) =>
    THREE.MathUtils.lerp(0.0032, 0.001, t)
  );
  disposables.push(probGeo);
  headGroup.add(new THREE.Mesh(probGeo, mats.darkMat));

  const eyeGeo = new THREE.SphereGeometry(0.0145, 12, 10);
  disposables.push(eyeGeo);
  const antennae = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, mats.eyeMat);
    eye.position.set(side * 0.02, 0.004, 0.01);
    headGroup.add(eye);

    const antPivot = new THREE.Group();
    antPivot.position.set(side * 0.009, 0.012, 0.012);
    const antCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.018, 0.036, 0.028),
      new THREE.Vector3(side * 0.036, 0.072, 0.056),
      new THREE.Vector3(side * 0.048, 0.098, 0.078)
    ]);
    const antGeo = buildTaperedCurveTube(antCurve, 14, 7, (t) =>
      t < 0.78 ? THREE.MathUtils.lerp(0.0034, 0.0024, t / 0.78) : THREE.MathUtils.lerp(0.0024, 0.0068, Math.sin(((t - 0.78) / 0.22) * Math.PI * 0.72))
    );
    disposables.push(antGeo);
    const antMesh = new THREE.Mesh(antGeo, mats.darkMat);
    antMesh.castShadow = true;
    antPivot.add(antMesh);
    headGroup.add(antPivot);
    antennae.push({ side, pivot: antPivot });
  }

  // 4 articulated two-segment curved brush-footed walking legs (Pairs II & III)
  const legs = [];
  [
    { z: 0.028, x: 0.024, spreadZ: 0.044 },
    { z: -0.014, x: 0.026, spreadZ: -0.056 }
  ].forEach((spec) => {
    for (const side of [-1, 1]) {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * spec.x, -0.022, spec.z);
      const legCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.022, -0.026, spec.spreadZ * 0.25),
        new THREE.Vector3(side * 0.03, -0.068, spec.spreadZ * 0.75)
      ]);
      const legGeo = buildTaperedCurveTube(legCurve, 10, 6, (t) => THREE.MathUtils.lerp(0.0042, 0.002, t));
      disposables.push(legGeo);
      const legMesh = new THREE.Mesh(legGeo, mats.darkMat);
      legPivot.add(legMesh);
      bodyGroup.add(legPivot);
      legs.push({ side, pivot: legPivot });
    }
  });

  // Watertight thin-beveled 3D sculpted Forewings & Hindwings hinged at thorax
  const foreWingPivots = [];
  const hindWingPivots = [];
  for (const side of [-1, 1]) {
    const fGeo = createSculptedButterflyWingGeometry(side, true);
    const hGeo = createSculptedButterflyWingGeometry(side, false);
    disposables.push(fGeo, hGeo);

    const fPivot = new THREE.Group();
    fPivot.rotation.order = 'ZYX';
    fPivot.position.set(side * 0.022, 0.028, 0.035);
    const fMesh = new THREE.Mesh(fGeo, mats.forewingMat);
    fMesh.castShadow = true;
    fPivot.add(fMesh);
    bodyGroup.add(fPivot);
    foreWingPivots.push({ side, pivot: fPivot });

    const hPivot = new THREE.Group();
    hPivot.rotation.order = 'ZYX';
    hPivot.position.set(side * 0.02, 0.021, -0.008);
    const hMesh = new THREE.Mesh(hGeo, mats.hindwingMat);
    hMesh.castShadow = true;
    hPivot.add(hMesh);
    bodyGroup.add(hPivot);
    hindWingPivots.push({ side, pivot: hPivot });
  }

  return { bodyGroup, foreWingPivots, hindWingPivots, antennae, legs };
}
