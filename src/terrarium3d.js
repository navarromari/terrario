import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createArthropodRig } from './arthropodRig.js';

export const TANK_HALF_W = 4.2;
export const TANK_H = 4.6;
export const Z_BACK = -2.6;
export const Z_FRONT = 2.4;

// Front corner vascular plants & back spiderwood base exclusions
const STATIC_EXCLUSIONS = [
  { x: -3.15, z: 2.02, r: 0.44 }, // Front-left Fittonia
  { x: 3.15, z: 2.02, r: 0.44 }, // Front-right Peperomia
  { x: -0.35, z: -1.55, r: 0.5 } // Back spiderwood anchor
];

const _rayOrigin = new THREE.Vector3();
const _rayDown = new THREE.Vector3(0, -1, 0);
const _tmpWorldNorm = new THREE.Vector3();
const _normalMat3 = new THREE.Matrix3();

function valueNoise2D(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const hash = (ix, iy) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

/**
 * Base organic humus & moss-bank heightfield (1 unit ≈ 2.2 cm in a spacious ~75 cm tank).
 */
export function sampleBaseGroundY(x, z) {
  const backT = THREE.MathUtils.clamp((Z_FRONT - z) / (Z_FRONT - Z_BACK), 0, 1);
  const slopeY = 0.85 + Math.pow(backT, 1.32) * 0.88;
  const sideSwell = Math.pow(Math.min(1, Math.abs(x) / TANK_HALF_W), 2.1) * 0.28;
  const micro =
    Math.sin(x * 1.15) * 0.038 +
    Math.cos(z * 1.35) * 0.032 +
    Math.sin((x - z) * 1.8) * 0.018;

  const leftBank =
    Math.exp(-(((x + 2.75) / 1.15) ** 2 + ((z - 0.65) / 0.95) ** 2)) * 0.14;
  const rightBank =
    Math.exp(-(((x - 2.75) / 1.15) ** 2 + ((z - 0.55) / 0.95) ** 2)) * 0.13;

  return slopeY + sideSwell + micro + leftBank + rightBank;
}

function createHumusTextures() {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dctx = diffCanvas.getContext('2d');
  const diffImg = dctx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');
  const bumpImg = bctx.createImageData(size, size);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const n1 = valueNoise2D(px * 0.032, py * 0.032);
      const n2 = valueNoise2D(px * 0.11 + 13.7, py * 0.11 + 6.9);
      const n3 = valueNoise2D(px * 0.34 + 29.1, py * 0.34 + 17.3);
      const val = THREE.MathUtils.clamp(n1 * 0.5 + n2 * 0.32 + n3 * 0.18 + (Math.random() - 0.5) * 0.07, 0, 1);

      const c = Math.round(166 + val * 84);
      const idx = (py * size + px) * 4;
      diffImg.data[idx] = Math.min(255, c);
      diffImg.data[idx + 1] = Math.min(255, c - 2);
      diffImg.data[idx + 2] = Math.min(255, c - 8);
      diffImg.data[idx + 3] = 255;

      const bVal = Math.round(68 + val * 175);
      bumpImg.data[idx] = bVal;
      bumpImg.data[idx + 1] = bVal;
      bumpImg.data[idx + 2] = bVal;
      bumpImg.data[idx + 3] = 255;
    }
  }
  dctx.putImageData(diffImg, 0, 0);
  bctx.putImageData(bumpImg, 0, 0);

  for (let i = 0; i < 420; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const sr = 0.8 + Math.random() * 2.0;
    dctx.fillStyle = i % 4 === 0 ? 'rgba(232, 214, 180, 0.24)' : 'rgba(62, 42, 24, 0.25)';
    dctx.beginPath();
    dctx.arc(sx, sy, sr, 0, Math.PI * 2);
    dctx.fill();
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  [map, bumpMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 4.5);
  });
  return { map, bumpMap };
}

function createSubstrateCrossSectionTextures(
  minHeight,
  maxHeight,
  sampleProfileY,
  rootNormalizedXs = []
) {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bctx = bumpCanvas.getContext('2d');

  const soilGrad = ctx.createLinearGradient(0, 0, 0, height);
  soilGrad.addColorStop(0, '#553a23');
  soilGrad.addColorStop(0.5, '#412b19');
  soilGrad.addColorStop(1, '#2b1b10');
  ctx.fillStyle = soilGrad;
  ctx.fillRect(0, 0, width, height);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, width, height);

  const worldYToPy = (wy) => height * (1 - (wy - minHeight) / (maxHeight - minHeight));

  for (let px = 0; px < width; px++) {
    const t = px / (width - 1);
    const groundY = sampleProfileY(t);
    const n = valueNoise2D(px * 0.04, 2.7);
    const n2 = valueNoise2D(px * 0.09 + 5.2, 8.1);

    const drainageTop = 0.24 + n * 0.035;
    const charcoalTop = drainageTop + 0.105 + n2 * 0.025;
    const topRimBottom = Math.max(charcoalTop + 0.06, groundY - 0.05);

    const pyTop = Math.max(0, Math.floor(worldYToPy(groundY)));
    const pyRimBottom = Math.floor(worldYToPy(topRimBottom));
    const pyCharcoalTop = Math.floor(worldYToPy(charcoalTop));
    const pyDrainageTop = Math.floor(worldYToPy(drainageTop));

    ctx.fillStyle = '#472f1b';
    ctx.fillRect(px, pyTop, 2, height - pyTop);

    ctx.fillStyle = '#1f2124';
    ctx.fillRect(px, pyCharcoalTop, 2, Math.max(1, pyDrainageTop - pyCharcoalTop));

    ctx.fillStyle = '#1b1613';
    ctx.fillRect(px, pyDrainageTop, 2, height - pyDrainageTop);

    const nearEdge = t < 0.24 || t > 0.76;
    ctx.fillStyle = nearEdge ? '#456e25' : '#573a22';
    ctx.fillRect(px, pyTop, 2, Math.max(2, pyRimBottom - pyTop));
  }

  for (let i = 0; i < 1250; i++) {
    const px = Math.random() * width;
    const wy = minHeight + 0.02 + Math.random() * (0.24 - (minHeight + 0.02));
    const py = worldYToPy(wy);
    const rx = 5.5 + Math.random() * 8.5;
    const ry = 3.8 + Math.random() * 5.6;
    const base = 54 + Math.floor(Math.random() * 68);
    const terracotta = i % 3 === 0 ? 32 : 14;
    ctx.fillStyle = `rgb(${base + terracotta}, ${base + Math.floor(terracotta * 0.45)}, ${base - 6})`;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, (Math.random() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 240, 218, 0.18)';
    ctx.beginPath();
    ctx.ellipse(px - rx * 0.22, py - ry * 0.24, rx * 0.42, ry * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = `rgb(${150 + Math.floor(Math.random() * 85)}, 180, 180)`;
    bctx.beginPath();
    bctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    bctx.fill();
  }

  for (let i = 0; i < 540; i++) {
    const px = Math.random() * width;
    const wy = 0.24 + Math.random() * 0.105;
    const py = worldYToPy(wy);
    const r = 2.4 + Math.random() * 4.0;
    const c = 26 + Math.floor(Math.random() * 42);
    ctx.fillStyle = `rgb(${c}, ${c + 2}, ${c + 5})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 840; i++) {
    const px = Math.random() * width;
    const t = px / width;
    const groundY = sampleProfileY(t);
    const minY = 0.35;
    if (groundY - 0.04 <= minY) continue;
    const wy = minY + Math.random() * (groundY - 0.04 - minY);
    const py = worldYToPy(wy);
    const r = 1.2 + Math.random() * 3.4;
    ctx.fillStyle =
      i % 14 === 0
        ? 'rgba(218, 212, 198, 0.55)'
        : i % 3 === 0
          ? 'rgba(130, 88, 52, 0.45)'
          : 'rgba(30, 18, 10, 0.42)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pale branching plant roots STRICTLY beneath front-left Fittonia and front-right Peperomia
  ctx.strokeStyle = 'rgba(226, 208, 168, 0.86)';
  ctx.lineCap = 'round';
  rootNormalizedXs.forEach((rt, idx) => {
    const startPx = rt * width;
    const groundY = sampleProfileY(rt);
    const startPy = worldYToPy(groundY - 0.03);
    const drawBranch = (x0, y0, angle, len, thick, depth) => {
      if (depth <= 0) return;
      const x1 = x0 + Math.sin(angle) * len;
      const y1 = y0 + Math.cos(angle) * len;
      ctx.lineWidth = thick;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(
        (x0 + x1) * 0.5 + (Math.random() - 0.5) * 10,
        (y0 + y1) * 0.5,
        x1,
        y1
      );
      ctx.stroke();
      drawBranch(x1, y1, angle - 0.36 - Math.random() * 0.22, len * 0.68, thick * 0.68, depth - 1);
      drawBranch(x1, y1, angle + 0.34 + Math.random() * 0.22, len * 0.66, thick * 0.66, depth - 1);
    };
    drawBranch(startPx, startPy, idx === 0 ? 0.1 : -0.1, 32, 2.6, 3);
    drawBranch(startPx - 8, startPy + 4, -0.45, 22, 1.8, 2);
    drawBranch(startPx + 8, startPy + 4, 0.45, 22, 1.8, 2);
  });

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

function createStudioBackdropTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const rad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.14,
    24,
    size * 0.5,
    size * 0.48,
    size * 0.78
  );
  rad.addColorStop(0, '#fbf8ea');
  rad.addColorStop(0.36, '#ebe7d3');
  rad.addColorStop(0.75, '#d8decb');
  rad.addColorStop(1, '#c3cfbd');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSideGlassMistTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, 'rgba(232, 245, 238, 0.34)');
  grad.addColorStop(0.55, 'rgba(182, 218, 206, 0.18)');
  grad.addColorStop(1, 'rgba(155, 198, 185, 0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size * 0.85;
    const r = 1.0 + Math.random() * 2.8;
    const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0.2, x, y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.65, 'rgba(218, 242, 234, 0.28)');
    g.addColorStop(1, 'rgba(218, 242, 234, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (1.1 + Math.random() * 0.35), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMossFiberNoiseTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / size;
    const y = Math.floor(i / size) / size;
    const nFine = Math.sin(x * 137.5 + y * 293.1) * 43758.5453;
    const hash = nFine - Math.floor(nFine);
    const tuft = valueNoise2D(x * 48, y * 48);
    const strand = Math.min(255, Math.floor((hash * 0.65 + tuft * 0.35) * 255));
    const idx = i * 4;
    data[idx] = strand;
    data[idx + 1] = strand;
    data[idx + 2] = strand;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createMossPillowGeometry(rx, ry, rz, seed = 0) {
  const geo = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const lobe = 1 + 0.14 * Math.sin(vx * 3.8 + seed) * Math.cos(vz * 3.5 - seed);
    const bump = (valueNoise2D(vx * 5 + seed, vz * 5 + 3) - 0.5) * 0.18;
    pos.setXYZ(i, vx * rx * lobe, Math.max(0, (vy + bump * 0.42) * ry), vz * rz * lobe);
  }
  geo.computeVertexNormals();
  return geo;
}

function createOakLeafTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#8e5126');
  grad.addColorStop(0.55, '#b66e34');
  grad.addColorStop(1, '#723f1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(228, 184, 124, 0.58)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 4);
  ctx.lineTo(size * 0.5, size - 4);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  for (let i = 1; i <= 4; i++) {
    const y = (i / 5) * size;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.lineTo(14, y - 14);
    ctx.moveTo(size * 0.5, y);
    ctx.lineTo(size - 14, y - 14);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFittoniaLeafTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#488d3a';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#ffb5c4';
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 6);
  ctx.lineTo(size * 0.5, size - 6);
  ctx.stroke();

  ctx.lineWidth = 3.0;
  for (let i = 1; i <= 5; i++) {
    const y = (i / 6) * size;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.25, y - 8, 12, y - 14);
    ctx.moveTo(size * 0.5, y);
    ctx.quadraticCurveTo(size * 0.75, y - 8, size - 12, y - 14);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeperomiaLeafTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a7a34';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(218, 240, 200, 0.85)';
  ctx.lineWidth = 8;
  [-26, -12, 12, 26].forEach((ox) => {
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size - 6);
    ctx.quadraticCurveTo(size * 0.5 + ox * 1.45, size * 0.5, size * 0.5 + ox * 0.4, 8);
    ctx.stroke();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurledOakLeafGeometry(length = 0.38, width = 0.17) {
  const segsL = 12;
  const segsW = 4;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segsL; j++) {
    const t = j / segsL;
    const z = t * length;
    const baseEnv = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const oakLobe = 0.42 + 0.58 * Math.abs(Math.sin(t * Math.PI * 3.4));
    const halfW = baseEnv * oakLobe * width;
    const archY = Math.sin(t * Math.PI) * 0.022 + t * t * 0.015;

    for (let i = 0; i <= segsW; i++) {
      const s = i / segsW - 0.5;
      const x = s * 2 * halfW;
      const cupCurl = s * s * 0.044 + Math.sin(t * 9) * 0.004 * Math.abs(s);
      positions.push(x, archY + cupCurl, z);
      uvs.push(i / segsW, t);
    }
  }

  const row = segsW + 1;
  for (let j = 0; j < segsL; j++) {
    for (let i = 0; i < segsW; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedLeafGeometry(length = 0.32, width = 0.16) {
  const segsL = 7;
  const segsW = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segsL; j++) {
    const t = j / segsL;
    const z = t * length;
    const archY = Math.sin(t * Math.PI * 0.78) * (length * 0.2) - t * t * (length * 0.07);
    const profileW = Math.sin(Math.pow(t, 0.72) * Math.PI) * width;

    for (let i = 0; i <= segsW; i++) {
      const s = i / segsW - 0.5;
      const x = s * 2 * profileW;
      const vFold = Math.abs(s) * (width * 0.16) * (1 - t * 0.5);
      positions.push(x, archY + vFold, z);
      uvs.push(i / segsW, t);
    }
  }

  const row = segsW + 1;
  for (let j = 0; j < segsL; j++) {
    for (let i = 0; i < segsW; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildTerrariumEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(10, 24, 16);
  const pos = domeGeo.attributes.position;
  const colors = [];
  const cTop = new THREE.Color(0xfff5dc);
  const cSky = new THREE.Color(0xe7e9d4);
  const cLeaf = new THREE.Color(0x528238);
  const cEarth = new THREE.Color(0x472f1c);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 10;
    if (ny > 0.35) {
      tmp.lerpColors(cSky, cTop, (ny - 0.35) / 0.65);
    } else if (ny > 0.0) {
      tmp.lerpColors(cLeaf, cSky, ny / 0.35);
    } else {
      tmp.lerpColors(cEarth, cLeaf, Math.max(0, (ny + 0.4) / 0.4));
    }
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(1.5, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.85, 2.35) })
  );
  sunDisc.position.set(2.8, 7.2, 3.6);
  envScene.add(sunDisc);

  const rt = pmrem.fromScene(envScene, 0.04);
  domeGeo.dispose();
  domeMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

export class TerrariumScene {
  constructor(container, { onSelectSpecimen }) {
    this.container = container;
    this.onSelectSpecimen = onSelectSpecimen;

    this.actors = new Map();
    this.selectedInstanceId = null;
    this.hoveredInstanceId = null;
    this.dofEnabled = true;
    this.swayPlants = [];
    this.climbableEntries = [];

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.clock = new THREE.Clock();

    this.bugPositionsUniform = Array.from(
      { length: 12 },
      () => new THREE.Vector3(999, 999, 999)
    );

    // Bind ground & walk-zone helpers so rigs climb onto 3D cork bark & slate shelves smoothly
    this.sampleGroundY = (x, z) => this._sampleSurfaceY(x, z);
    this.walkZone = {
      isWalkable: (x, z, currY) => {
        if (Math.abs(x) > 3.55 || z < -1.65 || z > 1.98) return false;
        for (let i = 0; i < STATIC_EXCLUSIONS.length; i++) {
          const ex = STATIC_EXCLUSIONS[i];
          if (Math.hypot(x - ex.x, z - ex.z) < ex.r) return false;
        }
        if (currY !== undefined) {
          const nextY = this._sampleSurfaceY(x, z);
          if (Math.abs(nextY - currY) > 0.18) return false;
        }
        return true;
      },
      pickSafeTarget: () => {
        for (let attempt = 0; attempt < 26; attempt++) {
          const tx = -3.1 + Math.random() * 6.2;
          const tz = -1.35 + Math.random() * 3.1;
          if (this.walkZone.isWalkable(tx, tz)) {
            return { x: tx, z: tz };
          }
        }
        return { x: 0, z: 0.65 };
      },
      waterRepulsion: (x, z) => {
        let rx = 0;
        let rz = 0;
        for (let i = 0; i < STATIC_EXCLUSIONS.length; i++) {
          const ex = STATIC_EXCLUSIONS[i];
          const ox = x - ex.x;
          const oz = z - ex.z;
          const dist = Math.hypot(ox, oz) || 0.01;
          const pad = ex.r + 0.25;
          if (dist < pad) {
            const push = ((pad - dist) / pad) * 1.1;
            rx += (ox / dist) * push;
            rz += (oz / dist) * push;
          }
        }
        if (x > 3.2) rx -= (x - 3.2) * 1.5;
        if (x < -3.2) rx += (-3.2 - x) * 1.5;
        if (z > 1.75) rz -= (z - 1.75) * 1.5;
        if (z < -1.4) rz += (-1.4 - z) * 1.5;
        return { x: rx, z: rz };
      }
    };

    this._initScene();
    this._initLightingAndAtmosphere();
    this._initTerrainAndCrossSection();
    this._initGlassEnclosure();
    this._initShellMossAndInteractiveFoliage();
    this._loadTripoProps();
    this._initEvents();
    this._animate();
  }

  _sampleSurfaceY(x, z) {
    let bestY = sampleBaseGroundY(x, z);
    if (!this.climbableEntries.length) return bestY;

    for (let i = 0; i < this.climbableEntries.length; i++) {
      const entry = this.climbableEntries[i];
      if (x < entry.minX || x > entry.maxX || z < entry.minZ || z > entry.maxZ) continue;
      _rayOrigin.set(x, bestY + 3.2, z);
      this.raycaster.set(_rayOrigin, _rayDown);
      const hits = this.raycaster.intersectObject(entry.mesh, true);
      for (let h = 0; h < hits.length; h++) {
        const hit = hits[h];
        if (hit.point.y <= bestY || !hit.face) continue;
        _normalMat3.getNormalMatrix(hit.object.matrixWorld);
        _tmpWorldNorm.copy(hit.face.normal).applyMatrix3(_normalMat3).normalize();
        if (_tmpWorldNorm.y > 0.48) {
          bestY = hit.point.y;
          break;
        }
      }
    }
    return bestY;
  }

  _computeTightCameraDistance(aspect) {
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(34 * 0.5));
    const vertDist = (TANK_H * 0.465) / tanHalf;
    const narrowMin = aspect < 1.3 ? (TANK_HALF_W * 0.85) / (tanHalf * aspect) : 0;
    return Math.max(vertDist, narrowMin);
  }

  _initScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / height;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe6e2d0);
    this.scene.fog = new THREE.FogExp2(0xdedcc9, 0.011);

    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.08, 45);
    const dist = this._computeTightCameraDistance(aspect);
    this.camera.position.set(0, 2.38, Z_FRONT + dist);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.container.appendChild(this.renderer.domElement);

    this.scene.environment = buildTerrariumEnvironmentMap(this.renderer);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2.08, 0.0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 10.8;
    this.controls.minPolarAngle = Math.PI * 0.34;
    this.controls.maxPolarAngle = Math.PI * 0.505;
    this.controls.minAzimuthAngle = -0.26;
    this.controls.maxAzimuthAngle = 0.26;
    this.controls.update();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    // GTAO contact ambient occlusion grounding rocks, moss crevices, leaf litter & bug legs
    this.gtaoPass = new GTAOPass(this.scene, this.camera, width, height);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.85;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.42,
      distanceExponent: 1.8,
      thickness: 1.2,
      samples: 12
    });
    this.composer.addPass(this.gtaoPass);

    // Subtle warm sunlit bloom
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.13,
      0.45,
      0.92
    );
    this.composer.addPass(this.bloomPass);

    this.bokehPass = new BokehPass(this.scene, this.camera, {
      focus: Z_FRONT + dist - 0.3,
      aperture: 0.00028,
      maxblur: 0.0018
    });
    this.bokehPass.enabled = this.dofEnabled;
    this.composer.addPass(this.bokehPass);
    this.composer.addPass(new OutputPass());
  }

  _initLightingAndAtmosphere() {
    const hemi = new THREE.HemisphereLight(0xf6f3df, 0x3b2d1f, 0.48);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d2, 3.05);
    sun.position.set(2.8, 7.2, 3.6);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 16;
    sun.shadow.camera.left = -4.6;
    sun.shadow.camera.right = 4.6;
    sun.shadow.camera.top = 4.6;
    sun.shadow.camera.bottom = -4.6;
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.015;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xfff6dc, 0.85);
    rim.position.set(-2.2, 4.0, -3.8);
    this.scene.add(rim);

    const frontFill = new THREE.DirectionalLight(0xf4f7f2, 0.42);
    frontFill.position.set(0, 1.6, 7.2);
    this.scene.add(frontFill);

    // Subtle drifting dust/spore motes inside the sunlit terrarium air
    const moteCount = 32;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 6.8;
      motePos[i * 3 + 1] = 1.6 + Math.random() * 2.4;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 3.8;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.motes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        color: 0xfff8dc,
        size: 0.032,
        transparent: true,
        opacity: 0.46,
        depthWrite: false
      })
    );
    this.scene.add(this.motes);
  }

  _initTerrainAndCrossSection() {
    const { map, bumpMap } = createHumusTextures();
    const widthSpan = TANK_HALF_W * 2 - 0.04;
    const depthSpan = Z_FRONT - Z_BACK - 0.04;
    const groundGeo = new THREE.PlaneGeometry(widthSpan, depthSpan, 116, 86);
    groundGeo.rotateX(-Math.PI / 2);

    const pos = groundGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cHumusDark = new THREE.Color(0x4b321e);
    const cHumusWarm = new THREE.Color(0x64442a);
    const cMossRich = new THREE.Color(0x4c7d2b);
    const cMossBright = new THREE.Color(0x6da139);
    const tmpColor = new THREE.Color();
    const zCenter = (Z_FRONT + Z_BACK) * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const gx = pos.getX(i);
      const gz = pos.getZ(i) + zCenter;
      const gy = sampleBaseGroundY(gx, gz);
      pos.setXYZ(i, gx, gy, gz);

      const n = valueNoise2D(gx * 1.7 + 7.2, gz * 1.7 + 4.1);
      const mossMask = THREE.MathUtils.clamp(
        (Math.abs(gx) - 1.95) / 1.3 + (-0.35 - gz) / 1.85 + (n - 0.45) * 0.85,
        0,
        1
      );
      tmpColor
        .copy(cHumusDark)
        .lerp(cHumusWarm, n)
        .lerp(cMossRich.clone().lerp(cMossBright, n), mossMask * 0.92);

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.055,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // Front & Side Substrate Cutaways extending cleanly below viewport bottom with roots strictly beneath Fittonia & Peperomia
    const MIN_CUTAWAY_Y = -0.85;
    const MAX_CUTAWAY_H = 1.95;
    const widthNorm = (wx) => (wx + TANK_HALF_W - 0.02) / widthSpan;
    const frontCutGeo = this._buildProfileStripGeometry(100, MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) => {
      const x = THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t);
      return { x, y: sampleBaseGroundY(x, Z_FRONT - 0.02), z: Z_FRONT - 0.02 };
    });
    const frontTex = createSubstrateCrossSectionTextures(
      MIN_CUTAWAY_Y,
      MAX_CUTAWAY_H,
      (t) => sampleBaseGroundY(THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t), Z_FRONT - 0.02),
      [widthNorm(-3.15), widthNorm(3.15)]
    );
    const frontCutMesh = new THREE.Mesh(
      frontCutGeo,
      new THREE.MeshStandardMaterial({
        map: frontTex.map,
        bumpMap: frontTex.bumpMap,
        bumpScale: 0.04,
        roughness: 0.9
      })
    );
    frontCutMesh.receiveShadow = true;
    this.scene.add(frontCutMesh);

    const leftCutGeo = this._buildProfileStripGeometry(56, MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) => {
      const z = THREE.MathUtils.lerp(Z_BACK + 0.02, Z_FRONT - 0.02, t);
      return { x: -TANK_HALF_W + 0.02, y: sampleBaseGroundY(-TANK_HALF_W + 0.02, z), z };
    });
    const leftTex = createSubstrateCrossSectionTextures(MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) =>
      sampleBaseGroundY(-TANK_HALF_W + 0.02, THREE.MathUtils.lerp(Z_BACK + 0.02, Z_FRONT - 0.02, t))
    );
    this.scene.add(
      new THREE.Mesh(
        leftCutGeo,
        new THREE.MeshStandardMaterial({
          map: leftTex.map,
          bumpMap: leftTex.bumpMap,
          bumpScale: 0.035,
          roughness: 0.92,
          side: THREE.DoubleSide
        })
      )
    );

    const rightCutGeo = this._buildProfileStripGeometry(56, MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) => {
      const z = THREE.MathUtils.lerp(Z_FRONT - 0.02, Z_BACK + 0.02, t);
      return { x: TANK_HALF_W - 0.02, y: sampleBaseGroundY(TANK_HALF_W - 0.02, z), z };
    });
    const rightTex = createSubstrateCrossSectionTextures(MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) =>
      sampleBaseGroundY(TANK_HALF_W - 0.02, THREE.MathUtils.lerp(Z_FRONT - 0.02, Z_BACK + 0.02, t))
    );
    this.scene.add(
      new THREE.Mesh(
        rightCutGeo,
        new THREE.MeshStandardMaterial({
          map: rightTex.map,
          bumpMap: rightTex.bumpMap,
          bumpScale: 0.035,
          roughness: 0.92,
          side: THREE.DoubleSide
        })
      )
    );
  }

  _buildProfileStripGeometry(cols, minHeight, maxHeight, pointAtT) {
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= cols; i++) {
      const t = i / cols;
      const p = pointAtT(t);
      const vTop = THREE.MathUtils.clamp((p.y - minHeight) / (maxHeight - minHeight), 0.02, 1);

      positions.push(p.x, minHeight, p.z);
      uvs.push(t, 0);

      positions.push(p.x, p.y, p.z);
      uvs.push(t, vTop);
    }

    for (let i = 0; i < cols; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  _initGlassEnclosure() {
    const backTex = createStudioBackdropTexture();
    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK_HALF_W * 2, TANK_H + 1.5),
      new THREE.MeshBasicMaterial({ map: backTex })
    );
    backWall.position.set(0, (TANK_H + 1.5) * 0.5, Z_BACK - 0.02);
    this.scene.add(backWall);

    const sideMistTex = createSideGlassMistTexture();
    const sideGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbde2d7,
      map: sideMistTex,
      transparent: true,
      opacity: 0.24,
      roughness: 0.16,
      reflectivity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const depth = Z_FRONT - Z_BACK;
    const zMid = (Z_FRONT + Z_BACK) * 0.5;
    const rimTopY = TANK_H - 0.14;

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, rimTopY), sideGlassMat);
    leftWall.position.set(-TANK_HALF_W, rimTopY * 0.5, zMid);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, rimTopY), sideGlassMat);
    rightWall.position.set(TANK_HALF_W, rimTopY * 0.5, zMid);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    const backGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK_HALF_W * 2, rimTopY),
      new THREE.MeshBasicMaterial({
        color: 0xd4ece4,
        transparent: true,
        opacity: 0.12,
        depthWrite: false
      })
    );
    backGlass.position.set(0, rimTopY * 0.5, Z_BACK);
    this.scene.add(backGlass);

    // Crisp open-top sea-green glass rim bevels (NO glass top lid)
    const rimMat = new THREE.MeshBasicMaterial({ color: 0x7bc2b2, transparent: true, opacity: 0.86 });
    const rimHiMat = new THREE.MeshBasicMaterial({ color: 0xdff8f1, transparent: true, opacity: 0.78 });
    const addRim = (sx, sy, sz, px, py, pz, mat = rimMat) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      bar.position.set(px, py, pz);
      this.scene.add(bar);
    };
    addRim(TANK_HALF_W * 2 + 0.03, 0.034, 0.034, 0, rimTopY, Z_BACK, rimMat);
    addRim(TANK_HALF_W * 2 + 0.03, 0.014, 0.014, 0, rimTopY + 0.018, Z_BACK, rimHiMat);
    addRim(0.034, 0.034, depth, -TANK_HALF_W, rimTopY, zMid, rimMat);
    addRim(0.034, 0.034, depth, TANK_HALF_W, rimTopY, zMid, rimMat);
    addRim(0.024, rimTopY, 0.024, -TANK_HALF_W, rimTopY * 0.5, Z_BACK, rimMat);
    addRim(0.024, rimTopY, 0.024, TANK_HALF_W, rimTopY * 0.5, Z_BACK, rimMat);
  }

  _initShellMossAndInteractiveFoliage() {
    // 1. 12-Layer Shell-Textured Velvety Cushion Moss Mounds
    const fiberTex = createMossFiberNoiseTexture();
    const mossBaseMat = new THREE.MeshStandardMaterial({
      color: 0x3b691d,
      roughness: 0.94
    });

    const shellCount = 12;
    const shellShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uNoiseTex: { value: fiberTex },
        uShellHeight: { value: 0.085 },
        uSunDir: { value: new THREE.Vector3(2.8, 7.2, 3.6).normalize() },
        uBaseColor: { value: new THREE.Color(0x284b15) },
        uTipColor: { value: new THREE.Color(0x80ca3d) }
      },
      vertexShader: `
        attribute float aShellIndex;
        uniform float uShellHeight;
        varying vec2 vUv;
        varying vec3 vWorldNorm;
        varying float vShell;

        void main() {
          vUv = uv;
          vShell = aShellIndex;
          vec3 displaced = position + normal * (uShellHeight * aShellIndex);
          vWorldNorm = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(displaced, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uNoiseTex;
        uniform vec3 uSunDir;
        uniform vec3 uBaseColor;
        uniform vec3 uTipColor;
        varying vec2 vUv;
        varying vec3 vWorldNorm;
        varying float vShell;

        void main() {
          float n = texture2D(uNoiseTex, vUv * 3.8).r;
          // Taper moss strand tips as shells rise outward
          if (n < vShell * 0.88 + 0.08) discard;
          float diff = max(0.32, dot(normalize(vWorldNorm), uSunDir) * 0.65 + 0.45);
          float ao = 0.48 + 0.52 * vShell;
          vec3 col = mix(uBaseColor, uTipColor, pow(vShell, 0.85)) * diff * ao;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const mossPillows = [
      [-2.85, 0.92, 0.72, 0.2, 0.56, 1.1],
      [-3.25, 0.15, 0.62, 0.19, 0.52, 2.3],
      [-1.78, 1.32, 0.42, 0.13, 0.34, 3.1],
      [2.85, 0.85, 0.7, 0.19, 0.54, 4.4],
      [3.25, 0.1, 0.6, 0.18, 0.5, 5.2],
      [1.82, 1.28, 0.4, 0.12, 0.32, 6.0],
      [-1.05, -1.65, 0.68, 0.18, 0.5, 7.2],
      [1.08, -1.62, 0.7, 0.19, 0.52, 8.4]
    ];

    const dummy = new THREE.Object3D();
    mossPillows.forEach(([mx, mz, rx, ry, rz, seed]) => {
      const moundGeo = createMossPillowGeometry(rx, ry, rz, seed);
      const baseY = sampleBaseGroundY(mx, mz) - 0.04;

      // Solid base core participates in GTAO & PCFSoftShadowMap cleanly
      const baseMesh = new THREE.Mesh(moundGeo, mossBaseMat);
      baseMesh.position.set(mx, baseY, mz);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      this.scene.add(baseMesh);

      // 11 velvety normal-offset shell layers in 1 InstancedMesh draw call
      const shellGeo = moundGeo.clone();
      const shellIdxAttr = new Float32Array(shellCount - 1);
      for (let s = 1; s < shellCount; s++) {
        shellIdxAttr[s - 1] = s / (shellCount - 1);
      }
      shellGeo.setAttribute('aShellIndex', new THREE.InstancedBufferAttribute(shellIdxAttr, 1));
      const shellInst = new THREE.InstancedMesh(shellGeo, shellShaderMat, shellCount - 1);
      shellInst.position.set(mx, baseY, mz);
      dummy.position.set(0, 0, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      for (let s = 0; s < shellCount - 1; s++) {
        shellInst.setMatrixAt(s, dummy.matrix);
      }
      this.scene.add(shellInst);
    });

    // 2. Interactive Bug-Bending Moss & Clover Blades (THREE.InstancedMesh + GLSL)
    const bladeCount = 780;
    const bladeGeo = new THREE.PlaneGeometry(0.036, 0.18, 1, 4);
    bladeGeo.translate(0, 0.09, 0);
    // Taper top vertices gently to a soft sprout point
    const bPos = bladeGeo.attributes.position;
    for (let i = 0; i < bPos.count; i++) {
      const t = THREE.MathUtils.clamp(bPos.getY(i) / 0.18, 0, 1);
      bPos.setX(i, bPos.getX(i) * (1 - Math.pow(t, 1.3)));
    }
    bladeGeo.computeVertexNormals();

    this.bladeShaderMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uBugPositions: { value: this.bugPositionsUniform },
        uBugCount: { value: 0 },
        uBladeBase: { value: new THREE.Color(0x285412) },
        uBladeTip: { value: new THREE.Color(0x7ac434) }
      },
      vertexShader: `
        uniform float uTime;
        uniform vec3 uBugPositions[12];
        uniform int uBugCount;
        varying float vH;

        void main() {
          vH = clamp(position.y / 0.18, 0.0, 1.0);
          vec4 worldPos = instanceMatrix * vec4(position, 1.0);

          // Gentle ambient vivarium air circulation sway
          float sway = sin(uTime * 1.9 + worldPos.x * 2.3 + worldPos.z * 1.7) * 0.025;
          worldPos.x += sway * vH * vH;

          // Physical outward push & flatten away from any walking bug
          for (int i = 0; i < 12; i++) {
            if (i >= uBugCount) break;
            vec3 b = uBugPositions[i];
            float d = distance(worldPos.xz, b.xz);
            if (d < 0.56) {
              float f = 1.0 - (d / 0.56);
              vec2 dir = normalize(worldPos.xz - b.xz + vec2(0.0001, 0.0001));
              worldPos.xz += dir * f * 0.24 * vH * vH;
              worldPos.y -= f * 0.065 * vH;
            }
          }
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uBladeBase;
        uniform vec3 uBladeTip;
        varying float vH;
        void main() {
          vec3 col = mix(uBladeBase, uBladeTip, vH);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });

    const blades = new THREE.InstancedMesh(bladeGeo, this.bladeShaderMat, bladeCount);
    let placedBlades = 0;
    for (let attempt = 0; attempt < 2200 && placedBlades < bladeCount; attempt++) {
      const bx = (Math.random() - 0.5) * 7.8;
      const bz = -2.2 + Math.random() * 4.3;
      // Keep interactive blades clustered cleanly around moss banks & back corners (clear central humus)
      const edgeWeight = Math.abs(bx) / 3.9 + Math.max(0, -bz) / 2.4;
      if (edgeWeight < 0.68) continue;

      const by = sampleBaseGroundY(bx, bz);
      dummy.position.set(bx, by - 0.015, bz);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.28,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.28
      );
      dummy.scale.set(0.85 + Math.random() * 0.55, 0.65 + Math.random() * 0.85, 1);
      dummy.updateMatrix();
      blades.setMatrixAt(placedBlades++, dummy.matrix);
    }
    blades.count = placedBlades;
    this.scene.add(blades);

    // 3. Dried Curled Oak Leaf Litter + River Pebbles + Miniature Flora
    const oakLeafGeo = createCurledOakLeafGeometry(0.4, 0.18);
    const oakLeafMat = new THREE.MeshStandardMaterial({
      map: createOakLeafTexture(),
      emissive: 0x261205,
      emissiveIntensity: 0.32,
      roughness: 0.72,
      side: THREE.DoubleSide
    });
    [
      [-0.65, 1.15, 0.65, 0.95],
      [0.52, 1.25, -1.2, 0.88],
      [-1.18, 0.22, 2.25, 0.92],
      [0.95, -0.15, 0.42, 1.0],
      [-1.42, 1.52, -0.5, 0.85],
      [1.35, 1.48, 1.85, 0.86],
      [0.12, -0.68, -2.4, 0.94],
      [-2.18, 1.68, 0.3, 0.8],
      [2.12, 1.62, -0.8, 0.82],
      [0.18, 0.52, 1.15, 0.78],
      [-0.25, 0.08, -0.45, 0.86],
      [0.85, 0.82, 2.1, 0.82]
    ].forEach(([lx, lz, yaw, sc], idx) => {
      const leaf = new THREE.Mesh(oakLeafGeo, oakLeafMat);
      leaf.position.set(lx, sampleBaseGroundY(lx, lz) + 0.008, lz);
      leaf.rotation.y = yaw;
      leaf.rotation.x = (idx % 2 === 0 ? 1 : -1) * 0.05;
      leaf.scale.setScalar(sc);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      this.scene.add(leaf);
    });

    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x998974, roughness: 0.55 });
    [
      [-0.85, 1.55, 0.08],
      [1.05, 1.12, 0.068],
      [-0.22, 0.22, 0.06],
      [1.45, 0.32, 0.075],
      [-1.72, 0.55, 0.07],
      [0.55, 1.68, 0.058]
    ].forEach(([px, pz, pr], idx) => {
      const pMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), pebbleMat);
      pMesh.scale.set(1.25, 0.52, 0.95);
      pMesh.position.set(px, sampleBaseGroundY(px, pz) + pr * 0.22, pz);
      pMesh.rotation.y = idx * 1.2;
      pMesh.castShadow = true;
      pMesh.receiveShadow = true;
      this.scene.add(pMesh);
    });

    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x3b8e29,
      emissive: 0x11330a,
      emissiveIntensity: 0.48,
      roughness: 0.36,
      side: THREE.DoubleSide
    });
    const limeFernMat = new THREE.MeshStandardMaterial({
      color: 0x58ab34,
      emissive: 0x18420c,
      emissiveIntensity: 0.46,
      roughness: 0.34,
      side: THREE.DoubleSide
    });
    const fittoniaMat = new THREE.MeshStandardMaterial({
      map: createFittoniaLeafTexture(),
      emissive: 0x336226,
      emissiveIntensity: 0.85,
      roughness: 0.36,
      side: THREE.DoubleSide
    });
    const peperomiaMat = new THREE.MeshStandardMaterial({
      map: createPeperomiaLeafTexture(),
      emissive: 0x265422,
      emissiveIntensity: 0.82,
      roughness: 0.28,
      side: THREE.DoubleSide
    });

    const fittoniaLeafGeo = createCurvedLeafGeometry(0.35, 0.19);
    const pepLeafGeo = createCurvedLeafGeometry(0.33, 0.21);
    const pinnaGeo = createCurvedLeafGeometry(0.24, 0.056);
    const maidenLeafGeo = createCurvedLeafGeometry(0.12, 0.075);

    const buildRosette = (px, pz, leafGeo, mat, count, scale = 1) => {
      const g = new THREE.Group();
      g.position.set(px, sampleBaseGroundY(px, pz) - 0.01, pz);
      for (let i = 0; i < count; i++) {
        const tier = i % 3;
        const leaf = new THREE.Mesh(leafGeo, mat);
        leaf.rotation.y = (i * Math.PI * 2) / count + tier * 0.2;
        leaf.rotation.x = -0.32 - tier * 0.16;
        leaf.position.y = 0.06 + tier * 0.058;
        leaf.scale.setScalar(scale * (0.82 + (i % 2) * 0.22));
        leaf.castShadow = true;
        leaf.receiveShadow = true;
        g.add(leaf);
      }
      this.scene.add(g);
      this.swayPlants.push({ group: g, phase: px * 1.4, amp: 0.018 });
    };

    buildRosette(-3.15, 2.02, fittoniaLeafGeo, fittoniaMat, 9, 1.2);
    buildRosette(3.15, 2.02, pepLeafGeo, peperomiaMat, 9, 1.2);

    const buildMiniFern = (fx, fz, scale = 1, frondCount = 7) => {
      const cluster = new THREE.Group();
      cluster.position.set(fx, sampleBaseGroundY(fx, fz) - 0.02, fz);

      for (let f = 0; f < frondCount; f++) {
        const frond = new THREE.Group();
        frond.rotation.y = (f * Math.PI * 2) / frondCount + (f % 2) * 0.22;
        frond.rotation.x = -0.7 - (f % 3) * 0.18;

        const mat = f % 2 === 0 ? foliageMat : limeFernMat;
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.015, 1.38 * scale, 5),
          mat
        );
        stem.rotation.x = Math.PI * 0.5;
        stem.position.z = 0.69 * scale;
        frond.add(stem);

        for (let p = 0; p < 8; p++) {
          const t = (p + 1) / 9;
          const pScale = scale * (1.02 - Math.abs(t - 0.36) * 0.85);
          for (const side of [-1, 1]) {
            const leaflet = new THREE.Mesh(pinnaGeo, mat);
            leaflet.position.set(side * 0.014, 0, t * 1.3 * scale);
            leaflet.rotation.y = side * 1.05;
            leaflet.scale.setScalar(Math.max(0.35, pScale));
            leaflet.castShadow = true;
            frond.add(leaflet);
          }
        }
        cluster.add(frond);
      }

      this.scene.add(cluster);
      this.swayPlants.push({ group: cluster, phase: fx + fz, amp: 0.022 });
    };

    buildMiniFern(-3.05, -1.85, 1.15, 7);
    buildMiniFern(3.0, -1.8, 1.18, 8);

    // Delicate Maidenhair Fern (Adiantum) behind center-left
    const maidenGroup = new THREE.Group();
    maidenGroup.position.set(-1.35, sampleBaseGroundY(-1.35, -1.82) - 0.02, -1.82);
    const wiryMat = new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.65 });
    for (let s = 0; s < 7; s++) {
      const stalk = new THREE.Group();
      stalk.rotation.y = (s * Math.PI * 2) / 7 + 0.3;
      stalk.rotation.x = -0.62 - (s % 2) * 0.22;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 1.05, 5), wiryMat);
      stem.rotation.x = Math.PI * 0.5;
      stem.position.z = 0.52;
      stalk.add(stem);
      for (let k = 0; k < 6; k++) {
        const z = 0.36 + k * 0.13;
        for (const side of [-1, 1]) {
          const fan = new THREE.Mesh(maidenLeafGeo, limeFernMat);
          fan.position.set(side * 0.032, 0.01, z);
          fan.rotation.y = side * 0.82;
          fan.castShadow = true;
          stalk.add(fan);
        }
      }
      maidenGroup.add(stalk);
    }
    this.scene.add(maidenGroup);
    this.swayPlants.push({ group: maidenGroup, phase: 2.4, amp: 0.025 });
  }

  _loadTripoProps() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    const specs = [
      {
        url: '/props/cork-hide.glb',
        x: -2.15,
        z: -0.6,
        targetWidth: 1.78,
        scaleYMul: 0.92,
        rotX: 0,
        rotY: -0.82, // Angle hollow cork arch toward center-front clearing
        rotZ: 0,
        sinkY: 0.08,
        climbable: true
      },
      {
        url: '/props/slate-shelter.glb',
        x: 2.15,
        z: -0.68,
        targetWidth: 2.05,
        scaleYMul: 0.62, // Flatten into stepped horizontal climbable slate slabs
        rotX: 0,
        rotY: -1.15,
        rotZ: 0,
        sinkY: 0.14,
        climbable: true
      },
      {
        url: '/props/spiderwood-branch.glb',
        x: -0.25,
        z: -1.72,
        targetWidth: 1.9,
        scaleYMul: 0.88,
        rotX: 0.15,
        rotY: 2.35, // Hide flat cut base behind twigs so branches arch naturally
        rotZ: -0.32,
        sinkY: 0.12,
        climbable: false
      }
    ];

    specs.forEach((cfg) => {
      loader.load(
        cfg.url,
        (gltf) => {
          const root = gltf.scene;
          const rawBox = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          rawBox.getSize(size);

          const maxHoriz = Math.max(size.x, size.z) || 1;
          const scale = cfg.targetWidth / maxHoriz;
          root.scale.set(scale, scale * (cfg.scaleYMul || 1), scale);
          root.rotation.set(cfg.rotX || 0, cfg.rotY || 0, cfg.rotZ || 0);
          root.updateMatrixWorld(true);

          const scaledBox = new THREE.Box3().setFromObject(root);
          const sCenter = new THREE.Vector3();
          scaledBox.getCenter(sCenter);

          const groundY = sampleBaseGroundY(cfg.x, cfg.z);
          root.position.set(
            cfg.x - sCenter.x,
            groundY - scaledBox.min.y - cfg.sinkY,
            cfg.z - sCenter.z
          );

          root.traverse((child) => {
            if (!child.isMesh) return;
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material) {
              child.material.envMapIntensity = 0.75;
              child.material.roughness = Math.max(0.55, child.material.roughness ?? 0.75);
            }
          });

          root.updateMatrixWorld(true);
          this.scene.add(root);

          if (cfg.climbable) {
            const worldBox = new THREE.Box3().setFromObject(root);
            this.climbableEntries.push({
              mesh: root,
              minX: worldBox.min.x,
              maxX: worldBox.max.x,
              minZ: worldBox.min.z,
              maxZ: worldBox.max.z
            });
          }
        },
        undefined,
        (err) => {
          console.warn(`Could not load diorama prop ${cfg.url}:`, err);
        }
      );
    });
  }

  _initEvents() {
    window.addEventListener('resize', () => this._handleResize());

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    dom.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const hit = this._pickSpecimen();
      this.hoveredInstanceId = hit ? hit.instanceId : null;
      dom.style.cursor = hit ? 'pointer' : 'grab';
    });

    dom.addEventListener('pointerup', (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return;

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const hit = this._pickSpecimen();
      if (hit) {
        this.selectSpecimen(hit.instanceId);
      } else {
        this.selectSpecimen(null);
      }
    });
  }

  _pickSpecimen() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const roots = [];
    this.actors.forEach((actor) => roots.push(actor.root));
    const hits = this.raycaster.intersectObjects(roots, true);
    if (!hits.length) return null;
    let obj = hits[0].object;
    while (obj && !obj.userData.instanceId) {
      obj = obj.parent;
    }
    return obj ? this.actors.get(obj.userData.instanceId) : null;
  }

  _handleResize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  setDofEnabled(enabled) {
    this.dofEnabled = Boolean(enabled);
    if (this.bokehPass) {
      this.bokehPass.enabled = this.dofEnabled;
    }
  }

  selectSpecimen(instanceId) {
    this.selectedInstanceId = instanceId || null;
    if (this.onSelectSpecimen) {
      this.onSelectSpecimen(this.selectedInstanceId);
    }
  }

  async syncSpecimens(specimens, catalogById) {
    const keepIds = new Set(specimens.map((s) => s.instanceId));

    for (const [id, actor] of this.actors.entries()) {
      if (!keepIds.has(id)) {
        actor.rig.dispose(this.scene);
        this.actors.delete(id);
      }
    }

    for (const spec of specimens) {
      const meta = catalogById.get(spec.speciesId);
      if (!meta) continue;

      if (this.actors.has(spec.instanceId)) {
        const existing = this.actors.get(spec.instanceId);
        existing.data = spec;
        continue;
      }

      let sx = Number(spec.x) || 0;
      let sz = Number(spec.z) || 0;
      if (!this.walkZone.isWalkable(sx, sz)) {
        const fallback = sx < 0 ? { x: -1.25, z: 0.72 } : { x: 1.25, z: 0.65 };
        sx = fallback.x;
        sz = fallback.z;
      }

      const rig = createArthropodRig(meta, {
        x: sx,
        z: sz,
        rotationY: Number(spec.rotationY) || 0,
        sampleGroundY: this.sampleGroundY,
        walkZone: this.walkZone,
        instanceId: spec.instanceId
      });

      rig.worldGroup.traverse((o) => {
        o.userData.instanceId = spec.instanceId;
      });
      this.scene.add(rig.worldGroup);

      this.actors.set(spec.instanceId, {
        instanceId: spec.instanceId,
        data: spec,
        meta,
        root: rig.worldGroup,
        rig
      });
    }
  }

  _updateActors(dt, elapsed) {
    const allRigs = [];
    let bugIdx = 0;
    this.actors.forEach((actor) => {
      allRigs.push(actor.rig);
      if (bugIdx < 12) {
        const p = actor.rig.getHeadWorldPos();
        this.bugPositionsUniform[bugIdx++].copy(p);
      }
    });
    if (this.bladeShaderMat) {
      this.bladeShaderMat.uniforms.uBugCount.value = bugIdx;
      this.bladeShaderMat.uniforms.uTime.value = elapsed;
    }

    this.actors.forEach((actor) => {
      const isPaused =
        actor.instanceId === this.selectedInstanceId ||
        actor.instanceId === this.hoveredInstanceId;
      actor.rig.update(dt, elapsed, isPaused, allRigs);
    });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    if (this.motes) {
      this.motes.rotation.y = Math.sin(elapsed * 0.14) * 0.05;
      this.motes.position.y = Math.sin(elapsed * 0.55) * 0.03;
    }
    this.swayPlants.forEach((p) => {
      p.group.rotation.z = Math.sin(elapsed * 1.15 + p.phase) * p.amp;
    });

    this._updateActors(dt, elapsed);
    this.controls.update();

    const focusDist = this.camera.position.distanceTo(this.controls.target);
    this.bokehPass.uniforms['focus'].value = focusDist;
    this.composer.render();
  }
}
