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

// Organic ground moss drifts framing a curved diagonal bare-dirt corridor
const MOSS_DRIFTS = [
  [-2.58, 0.08, 1.72, 0.092, 1.38, 1.1], // Broad left mossy mound sweeping up under hollow stump
  [-2.25, -1.48, 1.35, 0.095, 0.92, 2.7], // Back-left fern & stump terrace
  [2.75, 0.48, 1.38, 0.082, 1.28, 4.3], // Right & front-right moss apron around rock cluster
  [1.82, -1.62, 1.18, 0.085, 0.85, 6.1] // Back-right fern & rock terrace
];

function corridorCenterX(z) {
  return 0.08 - (z - 0.15) * 0.42;
}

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
 * Asymmetrical Golden-Ratio humus & moss-bank heightfield (1 unit ≈ 2.2 cm).
 * Rises higher on the damp left sanctuary & back wall, sloping down into an open dry center-right clearing.
 */
export function sampleBaseGroundY(x, z) {
  const backT = THREE.MathUtils.clamp((Z_FRONT - z) / (Z_FRONT - Z_BACK), 0, 1);
  const leftBias = THREE.MathUtils.clamp((-x + 1.4) / (TANK_HALF_W * 1.45), 0, 1);
  const slopeY = 0.82 + Math.pow(backT, 1.3) * (0.86 + leftBias * 0.26);
  const sideSwell = Math.pow(Math.min(1, Math.abs(x) / TANK_HALF_W), 2.2) * 0.2;
  const micro =
    Math.sin(x * 1.15) * 0.032 +
    Math.cos(z * 1.35) * 0.028 +
    Math.sin((x - z) * 1.75) * 0.016;

  // Gentle broad mossy mound under the back-left hollow stump
  const stumpMound =
    Math.exp(-(((x + 1.85) / 1.55) ** 2 + ((z + 0.55) / 1.35) ** 2)) * 0.22;
  // Subtler lower counterpoint rise beneath mid-right rock outcrop
  const rightCounterpoint =
    Math.exp(-(((x - 2.35) / 1.3) ** 2 + ((z + 0.55) / 1.2) ** 2)) * 0.1;

  return slopeY + sideSwell + micro + stumpMound + rightCounterpoint;
}

function sampleMossLiftAt(x, z) {
  let maxLift = 0;
  for (let i = 0; i < MOSS_DRIFTS.length; i++) {
    const [cx, cz, rx, thickness, rz, seed] = MOSS_DRIFTS[i];
    const dx = x - cx;
    const dz = z - cz;
    let radial;
    if (dx === 0 && dz === 0) {
      radial = 0;
    } else {
      const ang = Math.atan2(dz / rz, dx / rx);
      const contour =
        1 +
        0.22 * Math.sin(ang * 2 + seed) +
        0.16 * Math.cos(ang * 3 - seed * 1.4) +
        0.09 * Math.sin(ang * 5 + seed * 0.7);
      radial = Math.hypot(dx / rx, dz / rz) / contour;
    }
    if (radial >= 1) continue;
    const hEnv = Math.sin((1 - radial) * Math.PI * 0.5);
    const bump = Math.max(0, (valueNoise2D((x + seed) * 2.4, z * 2.4) - 0.4) * 0.032);
    const lift = Math.max(0, (thickness + bump) * hEnv);
    if (lift > maxLift) maxLift = lift;
  }
  return maxLift;
}

export function sampleWalkableGroundY(x, z) {
  return sampleBaseGroundY(x, z) + sampleMossLiftAt(x, z);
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
      const val = THREE.MathUtils.clamp(
        n1 * 0.5 + n2 * 0.32 + n3 * 0.18 + (Math.random() - 0.5) * 0.08,
        0,
        1
      );
      // Darker damp peat depressions + warm soil highlights for richer macro relief
      const c = Math.round(142 + Math.pow(val, 1.15) * 106);
      const idx = (py * size + px) * 4;
      diffImg.data[idx] = Math.min(255, c);
      diffImg.data[idx + 1] = Math.min(255, c - 4);
      diffImg.data[idx + 2] = Math.min(255, c - 12);
      diffImg.data[idx + 3] = 255;

      const bVal = Math.round(52 + val * 195);
      bumpImg.data[idx] = bVal;
      bumpImg.data[idx + 1] = bVal;
      bumpImg.data[idx + 2] = bVal;
      bumpImg.data[idx + 3] = 255;
    }
  }
  dctx.putImageData(diffImg, 0, 0);
  bctx.putImageData(bumpImg, 0, 0);

  // Perlite/mineral grains & crumbled dark bark-chip specks
  for (let i = 0; i < 620; i++) {
    const sx = Math.random() * size;
    const sy = Math.random() * size;
    const sr = 0.7 + Math.random() * 2.1;
    if (i % 7 === 0) {
      dctx.fillStyle = 'rgba(238, 228, 204, 0.32)';
    } else if (i % 2 === 0) {
      dctx.fillStyle = 'rgba(38, 22, 12, 0.42)';
    } else {
      dctx.fillStyle = 'rgba(72, 48, 28, 0.3)';
    }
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

function createJewelOrchidTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Deep velvety forest-emerald leaf base so gold lightning veins stand out crisply
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 8, size * 0.5, size * 0.5, size * 0.65);
  grad.addColorStop(0, '#225432');
  grad.addColorStop(1, '#142f1e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Luminous golden-copper reticulated veins characteristic of Macodes petola
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 6);
  ctx.lineTo(size * 0.5, size - 6);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 214, 118, 0.96)';
  ctx.lineWidth = 2.6;
  [-32, -16, 16, 32].forEach((ox) => {
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size - 6);
    ctx.bezierCurveTo(
      size * 0.5 + ox * 1.4,
      size * 0.68,
      size * 0.5 + ox * 1.25,
      size * 0.32,
      size * 0.5 + ox * 0.3,
      8
    );
    ctx.stroke();
  });

  ctx.strokeStyle = 'rgba(255, 224, 146, 0.75)';
  ctx.lineWidth = 1.6;
  for (let y = 20; y < size - 16; y += 18) {
    ctx.beginPath();
    ctx.moveTo(18, y);
    ctx.quadraticCurveTo(size * 0.5, y - 6, size - 18, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSunbeamTexture() {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, 'rgba(255, 246, 212, 0.85)');
  vGrad.addColorStop(0.45, 'rgba(255, 244, 206, 0.36)');
  vGrad.addColorStop(1, 'rgba(255, 244, 206, 0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const hMask = ctx.createLinearGradient(0, 0, w, 0);
  hMask.addColorStop(0, 'rgba(0, 0, 0, 1)');
  hMask.addColorStop(0.28, 'rgba(0, 0, 0, 0)');
  hMask.addColorStop(0.72, 'rgba(0, 0, 0, 0)');
  hMask.addColorStop(1, 'rgba(0, 0, 0, 1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = hMask;
  ctx.fillRect(0, 0, w, h);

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

/**
 * Domain-warped organic moss drift conforming continuously to the terrain slope beneath it.
 */
function createOrganicMossCarpetGeometry(cx, cz, rx, thickness, rz, seed = 0) {
  const segsR = 10;
  const segsT = 28;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let ir = 0; ir <= segsR; ir++) {
    const radial = ir / segsR;
    for (let it = 0; it <= segsT; it++) {
      const ang = (it / segsT) * Math.PI * 2;
      const contour =
        1 +
        0.22 * Math.sin(ang * 2 + seed) +
        0.16 * Math.cos(ang * 3 - seed * 1.4) +
        0.09 * Math.sin(ang * 5 + seed * 0.7);
      const lx = Math.cos(ang) * rx * contour * radial;
      const lz = Math.sin(ang) * rz * contour * radial;
      const wx = THREE.MathUtils.clamp(cx + lx, -TANK_HALF_W + 0.08, TANK_HALF_W - 0.08);
      const wz = THREE.MathUtils.clamp(cz + lz, Z_BACK + 0.08, Z_FRONT - 0.08);
      const groundY = sampleBaseGroundY(wx, wz);

      const hEnv = Math.sin((1 - radial) * Math.PI * 0.5);
      const bump = Math.max(0, (valueNoise2D((wx + seed) * 2.4, wz * 2.4) - 0.4) * 0.032);
      const featherEdge = radial > 0.88 ? -0.025 * ((radial - 0.88) / 0.12) : 0;
      const wy = groundY + (thickness + bump) * hEnv + featherEdge;

      positions.push(wx, wy, wz);
      uvs.push(wx * 0.7 + 3.0, wz * 0.7 + 3.0);
    }
  }

  const row = segsT + 1;
  for (let ir = 0; ir < segsR; ir++) {
    for (let it = 0; it < segsT; it++) {
      const a = ir * row + it;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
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

function createCorkBarkTextures() {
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
      const nx = px * 0.045;
      const ny = py * 0.016;
      const warp = valueNoise2D(nx * 0.8, ny * 0.9) * 1.8;
      const fissure = Math.abs(Math.sin((nx + warp) * 1.45));
      const fine = valueNoise2D(px * 0.14 + 7.1, py * 0.08 + 3.4);
      const ridge = THREE.MathUtils.clamp(Math.pow(fissure, 0.55) * 0.72 + fine * 0.28, 0, 1);

      const lichen = valueNoise2D(px * 0.032 + 19.3, py * 0.032 + 11.7);
      let r = 38 + ridge * 68;
      let g = 25 + ridge * 46;
      let b = 17 + ridge * 30;
      if (lichen > 0.72 && ridge > 0.55) {
        const lMix = (lichen - 0.72) * 2.2;
        r = THREE.MathUtils.lerp(r, 82, lMix);
        g = THREE.MathUtils.lerp(g, 92, lMix);
        b = THREE.MathUtils.lerp(b, 64, lMix);
      }

      const idx = (py * size + px) * 4;
      diffImg.data[idx] = Math.min(255, Math.round(r));
      diffImg.data[idx + 1] = Math.min(255, Math.round(g));
      diffImg.data[idx + 2] = Math.min(255, Math.round(b));
      diffImg.data[idx + 3] = 255;

      const bVal = Math.min(255, Math.round(28 + ridge * 218));
      bumpImg.data[idx] = bVal;
      bumpImg.data[idx + 1] = bVal;
      bumpImg.data[idx + 2] = bVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  dctx.putImageData(diffImg, 0, 0);
  bctx.putImageData(bumpImg, 0, 0);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  [map, bumpMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.4, 1.4);
  });
  return { map, bumpMap };
}

function createPeperomiaProstrataTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#33612e';
  ctx.fillRect(0, 0, size, size);

  // Characteristic carapace-like pale lime markings of String of Turtles
  ctx.strokeStyle = 'rgba(206, 232, 168, 0.86)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.5, size * 0.3, size * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 5;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(size * 0.5 + Math.cos(a) * size * 0.16, size * 0.5 + Math.sin(a) * size * 0.18);
    ctx.lineTo(size * 0.5 + Math.cos(a) * size * 0.45, size * 0.5 + Math.sin(a) * size * 0.46);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeartFernLeafGeometry(size = 0.24) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-size * 0.52, -size * 0.18, -size * 0.85, size * 0.34, 0, size * 0.96);
  shape.bezierCurveTo(size * 0.85, size * 0.34, size * 0.52, -size * 0.18, 0, 0);
  const geo = new THREE.ShapeGeometry(shape, 7);
  geo.rotateX(Math.PI * 0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    const fold = Math.abs(px) * 0.16 - pz * pz * 0.25;
    pos.setY(i, fold);
  }
  geo.computeVertexNormals();
  return geo;
}

function createMagnoliaLeafGeometry(length = 0.44, width = 0.2) {
  const segsL = 10;
  const segsW = 4;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segsL; j++) {
    const t = j / segsL;
    const z = t * length;
    const halfW = Math.sin(Math.pow(t, 0.78) * Math.PI) * width;
    const archY = Math.sin(t * Math.PI) * 0.026 + t * t * 0.012;
    for (let i = 0; i <= segsW; i++) {
      const s = i / segsW - 0.5;
      const x = s * 2 * halfW;
      const curl = s * s * 0.052;
      positions.push(x, archY + curl, z);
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
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.defaultCameraPos = new THREE.Vector3();
    this.defaultTarget = new THREE.Vector3(0, 2.08, 0.0);
    this.cameraTween = null;
    this.isTabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.rafId = null;

    // Tight elliptical obstacle colliders on the floor (refined automatically on Tripo GLB load)
    this.obstacles = [
      { id: 'fittonia', cx: -3.05, cz: 1.98, rx: 0.52, rz: 0.48 },
      { id: 'peperomia', cx: 2.95, cz: 1.98, rx: 0.52, rz: 0.48 },
      { id: 'cork-arch', cx: -1.62, cz: -0.68, rx: 1.22, rz: 1.08 },
      { id: 'rock-grotto', cx: 1.94, cz: -0.61, rx: 0.94, rz: 0.9 },
      { id: 'center-driftwood', cx: -0.18, cz: -1.35, rx: 0.92, rz: 0.62 }
    ];

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.clock = new THREE.Clock();

    this.bugPositionsUniform = Array.from(
      { length: 12 },
      () => new THREE.Vector3(999, 999, 999)
    );

    // Unified floor heightfield (humus + moss drifts); keep bugs flat & grounded without steep prop climbing
    this.sampleGroundY = (x, z) => sampleWalkableGroundY(x, z);
    this.walkZone = {
      isWalkable: (x, z) => {
        if (Math.abs(x) > 3.35 || z < -1.15 || z > 1.82) return false;
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          if (Math.hypot((x - o.cx) / o.rx, (z - o.cz) / o.rz) < 1.0) return false;
        }
        return true;
      },
      pickSafeTarget: (currX = 0, currZ = 0.65) => {
        for (let attempt = 0; attempt < 36; attempt++) {
          const tx = -3.05 + Math.random() * 6.1;
          const tz = -0.95 + Math.random() * 2.6;
          if (!this.walkZone.isWalkable(tx, tz)) continue;
          const mid1X = THREE.MathUtils.lerp(currX, tx, 0.35);
          const mid1Z = THREE.MathUtils.lerp(currZ, tz, 0.35);
          const mid2X = THREE.MathUtils.lerp(currX, tx, 0.7);
          const mid2Z = THREE.MathUtils.lerp(currZ, tz, 0.7);
          if (this.walkZone.isWalkable(mid1X, mid1Z) && this.walkZone.isWalkable(mid2X, mid2Z)) {
            return { x: tx, z: tz };
          }
        }
        return { x: 0, z: 0.65 };
      },
      waterRepulsion: (x, z) => {
        let rx = 0;
        let rz = 0;
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          const ox = x - o.cx;
          const oz = z - o.cz;
          const ell = Math.hypot(ox / (o.rx + 0.36), oz / (o.rz + 0.36));
          if (ell < 1.0) {
            const d = Math.hypot(ox, oz) || 0.01;
            const push = (1.0 - ell) * 1.35;
            rx += (ox / d) * push;
            rz += (oz / d) * push;
          }
        }
        if (x > 3.05) rx -= (x - 3.05) * 1.6;
        if (x < -3.05) rx += (-3.05 - x) * 1.6;
        if (z > 1.58) rz -= (z - 1.58) * 1.6;
        if (z < -0.92) rz += (-0.92 - z) * 1.6;
        return { x: rx, z: rz };
      }
    };

    this._initScene();
    this._initLightingAndAtmosphere();
    this._initTerrainAndCrossSection();
    this._initGlassEnclosure();
    this._initBioactiveBackWall();
    this._initShellMossAndInteractiveFoliage();
    this._loadTripoProps();
    this._initEvents();
    this._animate();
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
    this.defaultCameraPos.set(0, 2.38, Z_FRONT + dist);
    this.camera.position.copy(this.defaultCameraPos);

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
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 10.8;
    this.controls.minPolarAngle = Math.PI * 0.34;
    this.controls.maxPolarAngle = Math.PI * 0.505;
    this.controls.minAzimuthAngle = -0.26;
    this.controls.maxAzimuthAngle = 0.26;
    this.controls.addEventListener('start', () => {
      this.cameraTween = null;
    });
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
    const hemi = new THREE.HemisphereLight(0xf6f3df, 0x3b2d1f, 0.36);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d2, 2.35);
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

    // Wide overhead LED grow-light spotlight focusing dramatic radiance onto the clearing & cork rim
    const growSpot = new THREE.SpotLight(0xfff4da, 20, 14, Math.PI * 0.36, 0.75, 1.35);
    growSpot.position.set(-0.35, 6.2, 0.85);
    growSpot.target.position.set(-0.45, 1.15, 0.05);
    this.scene.add(growSpot);
    this.scene.add(growSpot.target);

    const rim = new THREE.DirectionalLight(0xfff6dc, 0.85);
    rim.position.set(-2.2, 4.0, -3.8);
    this.scene.add(rim);

    const frontFill = new THREE.DirectionalLight(0xf4f7f2, 0.38);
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
      const distFromPath = Math.abs(gx - corridorCenterX(gz));
      const mossMask = THREE.MathUtils.clamp(
        (distFromPath - 1.05) / 1.1 + (n - 0.48) * 0.65,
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
      bumpScale: 0.085,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // Front & Side Substrate Cutaways extending cleanly below viewport bottom with roots strictly beneath Fittonia & Peperomia
    const MIN_CUTAWAY_Y = -0.85;
    const MAX_CUTAWAY_H = 2.35;
    const widthNorm = (wx) => (wx + TANK_HALF_W - 0.02) / widthSpan;
    const frontCutGeo = this._buildProfileStripGeometry(100, MIN_CUTAWAY_Y, MAX_CUTAWAY_H, (t) => {
      const x = THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t);
      return { x, y: sampleBaseGroundY(x, Z_FRONT - 0.02), z: Z_FRONT - 0.02 };
    });
    const frontTex = createSubstrateCrossSectionTextures(
      MIN_CUTAWAY_Y,
      MAX_CUTAWAY_H,
      (t) => sampleBaseGroundY(THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t), Z_FRONT - 0.02),
      [widthNorm(-3.05), widthNorm(2.95)]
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

  _createMossShellMaterial(fiberTex, shellHeight) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uNoiseTex: { value: fiberTex },
        uShellHeight: { value: shellHeight },
        uSunDir: { value: new THREE.Vector3(2.8, 7.2, 3.6).normalize() },
        uBaseColor: { value: new THREE.Color(0x274a15) },
        uTipColor: { value: new THREE.Color(0x7dc83b) }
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
          float n = texture2D(uNoiseTex, vUv * 3.7).r;
          if (n < vShell * 0.88 + 0.08) discard;
          float diff = max(0.32, dot(normalize(vWorldNorm), uSunDir) * 0.65 + 0.45);
          float ao = 0.48 + 0.52 * vShell;
          vec3 col = mix(uBaseColor, uTipColor, pow(clamp(vShell, 0.0, 1.0), 0.85)) * diff * ao;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
  }

  _addShellMossPatch(geo, baseMat, shellMat, shellCount, px, py, pz) {
    const base = new THREE.Mesh(geo, baseMat);
    base.position.set(px, py, pz);
    base.castShadow = true;
    base.receiveShadow = true;
    this.scene.add(base);

    const sGeo = geo.clone();
    const idxArr = new Float32Array(shellCount - 1);
    for (let k = 1; k < shellCount; k++) idxArr[k - 1] = k / (shellCount - 1);
    sGeo.setAttribute('aShellIndex', new THREE.InstancedBufferAttribute(idxArr, 1));
    const shells = new THREE.InstancedMesh(sGeo, shellMat, shellCount - 1);
    shells.position.set(px, py, pz);
    const dummy = new THREE.Object3D();
    dummy.updateMatrix();
    for (let k = 0; k < shellCount - 1; k++) shells.setMatrixAt(k, dummy.matrix);
    this.scene.add(shells);
  }

  _initBioactiveBackWall() {
    const { map: corkMap, bumpMap: corkBump } = createCorkBarkTextures();
    const corkMat = new THREE.MeshStandardMaterial({
      map: corkMap,
      bumpMap: corkBump,
      bumpScale: 0.13,
      roughness: 0.9,
      metalness: 0.02
    });

    const wallW = TANK_HALF_W * 2 - 0.08;
    const baseBotY = 0.72;
    const topProfileY = (wx) => {
      const leftFrac = THREE.MathUtils.clamp((TANK_HALF_W - wx) / (TANK_HALF_W * 2), 0, 1);
      const asym = 3.05 + Math.pow(leftFrac, 0.9) * 0.8; // ~3.85 left down to ~3.05 right (open rim visible above)
      const scallop =
        Math.sin(wx * 1.65 + 0.8) * 0.13 +
        Math.cos(wx * 3.4 - 0.4) * 0.06 +
        (valueNoise2D(wx * 2.1 + 4.3, 1.9) - 0.5) * 0.11;
      return Math.min(TANK_H - 0.46, asym + scallop);
    };

    const wallZAt = (wx, wy, vtHint = 0.5) => {
      const crevice =
        Math.abs(Math.sin(wx * 2.25 + wy * 0.85)) * 0.16 +
        valueNoise2D(wx * 2.8 + 11.2, wy * 1.9 + 5.7) * 0.14;
      const edgeSwell = vtHint > 0.15 && vtHint < 0.88 ? 0.07 : 0.01;
      return Z_BACK + 0.08 + crevice * 0.78 + edgeSwell;
    };

    // 1. Sculpted Back Cork-Bark Wall
    const wallGeo = new THREE.PlaneGeometry(wallW, 3.2, 86, 36);
    const pos = wallGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const vt = THREE.MathUtils.clamp((pos.getY(i) + 1.6) / 3.2, 0, 1);
      const topY = topProfileY(wx);
      const wy = THREE.MathUtils.lerp(baseBotY, topY, vt);
      const wz = wallZAt(wx, wy, vt);
      pos.setXYZ(i, wx, wy, wz);
    }
    wallGeo.computeVertexNormals();
    const backBarkWall = new THREE.Mesh(wallGeo, corkMat);
    backBarkWall.castShadow = true;
    backBarkWall.receiveShadow = true;
    this.scene.add(backBarkWall);

    // 2. Left Wraparound Cork-Bark Wall (z: Z_BACK + 0.04 .. +1.55, stepping ~3.85 down to ~1.42)
    const leftZStart = Z_BACK + 0.04;
    const leftZEnd = 1.55;
    const leftSpan = leftZEnd - leftZStart;
    const leftTopY = (wz) => {
      const backFrac = THREE.MathUtils.clamp((leftZEnd - wz) / leftSpan, 0, 1);
      const stepDown = 1.42 + Math.pow(backFrac, 0.86) * (topProfileY(-TANK_HALF_W + 0.06) - 1.42);
      const notch = Math.sin(wz * 2.2 + 0.5) * 0.085 + (valueNoise2D(wz * 2.4, 3.1) - 0.5) * 0.09;
      return Math.min(TANK_H - 0.48, stepDown + notch);
    };
    const leftWallXAt = (wy, wz, vtHint = 0.5) => {
      const crevice =
        Math.abs(Math.sin(wz * 2.4 + wy * 0.9)) * 0.14 +
        valueNoise2D(wz * 2.7 + 5.1, wy * 2.0 + 9.2) * 0.12;
      const swell = vtHint > 0.15 && vtHint < 0.88 ? 0.06 : 0.01;
      return -TANK_HALF_W + 0.06 + crevice * 0.72 + swell;
    };
    const leftWallGeo = new THREE.PlaneGeometry(leftSpan, 3.2, 44, 28);
    leftWallGeo.rotateY(Math.PI / 2); // Normals point strictly +X into tank
    const lwPos = leftWallGeo.attributes.position;
    for (let i = 0; i < lwPos.count; i++) {
      const zt = THREE.MathUtils.clamp((lwPos.getZ(i) + leftSpan * 0.5) / leftSpan, 0, 1);
      const vt = THREE.MathUtils.clamp((lwPos.getY(i) + 1.6) / 3.2, 0, 1);
      const wz = THREE.MathUtils.lerp(leftZStart, leftZEnd, zt);
      const wy = THREE.MathUtils.lerp(baseBotY, leftTopY(wz), vt);
      const wx = leftWallXAt(wy, wz, vt);
      lwPos.setXYZ(i, wx, wy, wz);
    }
    leftWallGeo.computeVertexNormals();
    const leftBarkWall = new THREE.Mesh(leftWallGeo, corkMat);
    leftBarkWall.castShadow = true;
    leftBarkWall.receiveShadow = true;
    this.scene.add(leftBarkWall);

    // 3. Right Wraparound Cork-Bark Wall (z: Z_BACK + 0.04 .. +0.98, stepping ~3.05 down to ~1.58)
    const rightZStart = Z_BACK + 0.04;
    const rightZEnd = 0.98;
    const rightSpan = rightZEnd - rightZStart;
    const rightTopY = (wz) => {
      const backFrac = THREE.MathUtils.clamp((rightZEnd - wz) / rightSpan, 0, 1);
      const stepDown = 1.58 + Math.pow(backFrac, 0.85) * (topProfileY(TANK_HALF_W - 0.06) - 1.58);
      const notch = Math.cos(wz * 2.1 - 0.4) * 0.075 + (valueNoise2D(wz * 2.3 + 8.1, 6.2) - 0.5) * 0.08;
      return Math.min(TANK_H - 0.52, stepDown + notch);
    };
    const rightWallXAt = (wy, wz, vtHint = 0.5) => {
      const crevice =
        Math.abs(Math.sin(wz * 2.3 + wy * 0.9)) * 0.13 +
        valueNoise2D(wz * 2.6 + 14.3, wy * 2.0 + 2.7) * 0.11;
      const swell = vtHint > 0.15 && vtHint < 0.88 ? 0.06 : 0.01;
      return TANK_HALF_W - 0.06 - (crevice * 0.7 + swell);
    };
    const rightWallGeo = new THREE.PlaneGeometry(rightSpan, 3.2, 38, 28);
    rightWallGeo.rotateY(-Math.PI / 2); // Normals point strictly -X into tank
    const rwPos = rightWallGeo.attributes.position;
    for (let i = 0; i < rwPos.count; i++) {
      const zt = THREE.MathUtils.clamp((rwPos.getZ(i) + rightSpan * 0.5) / rightSpan, 0, 1);
      const vt = THREE.MathUtils.clamp((rwPos.getY(i) + 1.6) / 3.2, 0, 1);
      const wz = THREE.MathUtils.lerp(rightZStart, rightZEnd, zt);
      const wy = THREE.MathUtils.lerp(baseBotY, rightTopY(wz), vt);
      const wx = rightWallXAt(wy, wz, vt);
      rwPos.setXYZ(i, wx, wy, wz);
    }
    rightWallGeo.computeVertexNormals();
    const rightBarkWall = new THREE.Mesh(rightWallGeo, corkMat);
    rightBarkWall.castShadow = true;
    rightBarkWall.receiveShadow = true;
    this.scene.add(rightBarkWall);

    // Irregular, jagged moss crevice clusters tucked flush along the cork walls' natural vertical ridges
    this.fiberNoiseTex = createMossFiberNoiseTexture();
    const wallMossBaseMat = new THREE.MeshStandardMaterial({ color: 0x295216, roughness: 0.94 });
    const wallMossShellMat = this._createMossShellMaterial(this.fiberNoiseTex, 0.045);
    const wallShellCount = 8;

    const addWallCreviceCluster = (side, cx, cy, cz, rx, ry, rz, seed) => {
      // Cluster 2-3 asymmetrical ragged micro-clumps vertically along one bark fissure
      for (let sub = 0; sub < 3; sub++) {
        const subSeed = seed + sub * 2.7;
        const offY = (sub - 1) * ry * 0.56;
        const offShift = Math.sin(subSeed * 1.9) * 0.085;
        const subScale = 0.65 + ((sub + 1) % 2) * 0.35;
        const geo = new THREE.SphereGeometry(1, 14, 12);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const vx = p.getX(i);
          const vy = p.getY(i);
          const vz = p.getZ(i);
          const n = valueNoise2D(vx * 4.5 + subSeed, vy * 5.0 + vz * 3.1 + subSeed);
          const n2 = Math.sin(vy * 6.5 + subSeed) * Math.cos(vx * 5.5 - subSeed);
          const rag = THREE.MathUtils.clamp(0.45 + n * 0.85 + n2 * 0.25, 0.25, 1.35);
          if (side === 'back') {
            const wx = cx + offShift + vx * rx * subScale * rag;
            const wy = cy + offY + vy * ry * 0.52 * subScale * (0.7 + n * 0.5);
            const wz = wallZAt(wx, wy) + Math.max(0, vz) * rz * rag - 0.012;
            p.setXYZ(i, wx, wy, wz);
          } else if (side === 'left') {
            const wy = cy + offY + vy * ry * 0.52 * subScale * (0.7 + n * 0.5);
            const wz = cz + offShift + vz * rz * subScale * rag;
            const wx = leftWallXAt(wy, wz) + Math.max(0, vx) * rx * rag - 0.012;
            p.setXYZ(i, wx, wy, wz);
          } else {
            const wy = cy + offY + vy * ry * 0.52 * subScale * (0.7 + n * 0.5);
            const wz = cz + offShift + vz * rz * subScale * rag;
            const wx = rightWallXAt(wy, wz) - Math.max(0, -vx) * rx * rag + 0.012;
            p.setXYZ(i, wx, wy, wz);
          }
        }
        geo.computeVertexNormals();
        this._addShellMossPatch(geo, wallMossBaseMat, wallMossShellMat, wallShellCount, 0, 0, 0);
      }
    };

    // Organic fissured moss streaks tucked deeply into cork valleys (zero oval pods)
    addWallCreviceCluster('back', -3.05, 2.75, Z_BACK, 0.14, 0.34, 0.045, 1.3);
    addWallCreviceCluster('back', -2.18, 2.94, Z_BACK, 0.16, 0.32, 0.042, 2.4);
    addWallCreviceCluster('back', -0.92, 2.4, Z_BACK, 0.13, 0.28, 0.04, 3.1);
    addWallCreviceCluster('back', 0.15, 2.52, Z_BACK, 0.16, 0.38, 0.045, 4.2);
    addWallCreviceCluster('back', 1.24, 2.36, Z_BACK, 0.12, 0.3, 0.04, 5.4);
    addWallCreviceCluster('back', 2.42, 2.24, Z_BACK, 0.15, 0.34, 0.044, 6.1);
    addWallCreviceCluster('left', -TANK_HALF_W, 2.22, -1.35, 0.045, 0.32, 0.14, 8.2);
    addWallCreviceCluster('left', -TANK_HALF_W, 1.85, -0.18, 0.042, 0.28, 0.13, 9.1);
    addWallCreviceCluster('right', TANK_HALF_W, 2.14, -1.45, 0.044, 0.3, 0.14, 10.4);
    addWallCreviceCluster('right', TANK_HALF_W, 1.74, -0.32, 0.04, 0.26, 0.12, 11.7);

    // Compact creeping Ficus pumila var. quercifolia sprigs nestled neatly inside vertical cork crevices
    const vineStemMat = new THREE.MeshStandardMaterial({ color: 0x3a4a24, roughness: 0.72 });
    const ficusLeafMat = new THREE.MeshStandardMaterial({
      color: 0x3b7826,
      emissive: 0x0f2b08,
      emissiveIntensity: 0.42,
      roughness: 0.38,
      side: THREE.DoubleSide
    });
    const ficusLeafGeo = createCurledOakLeafGeometry(0.1, 0.062);

    [
      [
        [-2.22, 2.45],
        [-2.14, 2.86],
        [-2.08, 3.24]
      ],
      [
        [0.12, 2.02],
        [0.18, 2.46],
        [0.24, 2.88]
      ],
      [
        [2.38, 1.82],
        [2.44, 2.22],
        [2.48, 2.58]
      ]
    ].forEach((pts, vIdx) => {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(([vx, vy]) => new THREE.Vector3(vx, vy, wallZAt(vx, vy) + 0.014))
      );
      const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.01, 5, false), vineStemMat);
      stem.castShadow = true;
      this.scene.add(stem);

      for (let s = 0; s < 10; s++) {
        const pt = curve.getPoint(s / 9);
        const leaf = new THREE.Mesh(ficusLeafGeo, ficusLeafMat);
        const side = s % 2 === 0 ? 1 : -1;
        const lx = pt.x + side * 0.032;
        const ly = pt.y + (Math.random() - 0.5) * 0.025;
        leaf.position.set(lx, ly, wallZAt(lx, ly) + 0.022);
        leaf.rotation.set(0.18 + vIdx * 0.06, side * 0.65, (Math.random() - 0.5) * 0.45);
        leaf.scale.setScalar(0.82 + (s % 3) * 0.14);
        leaf.castShadow = true;
        this.scene.add(leaf);
      }
    });

    // One compact vertical creeping sprig on the left cork wall
    const leftVineCurve = new THREE.CatmullRomCurve3(
      [
        [-1.38, 1.72],
        [-1.34, 2.18],
        [-1.3, 2.62]
      ].map(([vz, vy]) => new THREE.Vector3(leftWallXAt(vy, vz) + 0.02, vy, vz))
    );
    const leftVineStem = new THREE.Mesh(new THREE.TubeGeometry(leftVineCurve, 12, 0.01, 5, false), vineStemMat);
    leftVineStem.castShadow = true;
    this.scene.add(leftVineStem);
    for (let s = 0; s < 9; s++) {
      const pt = leftVineCurve.getPoint(s / 8);
      const leaf = new THREE.Mesh(ficusLeafGeo, ficusLeafMat);
      const side = s % 2 === 0 ? 1 : -1;
      const ly = pt.y + (Math.random() - 0.5) * 0.03;
      const lz = pt.z + side * 0.03;
      leaf.position.set(leftWallXAt(ly, lz) + 0.03, ly, lz);
      leaf.rotation.set((Math.random() - 0.5) * 0.35, Math.PI * 0.5 + side * 0.35, 0.25);
      leaf.scale.setScalar(0.84 + (s % 3) * 0.14);
      leaf.castShadow = true;
      this.scene.add(leaf);
    }
  }

  _initShellMossAndInteractiveFoliage() {
    // 1. 12-Layer Shell-Textured Continuous Organic Moss Drifts (Unified Walkable Heightfield)
    const fiberTex = this.fiberNoiseTex || createMossFiberNoiseTexture();
    const mossBaseMat = new THREE.MeshStandardMaterial({
      color: 0x3b691d,
      roughness: 0.94
    });

    const shellCount = 12;
    const shellShaderMat = this._createMossShellMaterial(fiberTex, 0.068);

    MOSS_DRIFTS.forEach(([mx, mz, rx, thickness, rz, seed]) => {
      const driftGeo = createOrganicMossCarpetGeometry(mx, mz, rx, thickness, rz, seed);
      this._addShellMossPatch(driftGeo, mossBaseMat, shellShaderMat, shellCount, 0, 0, 0);
    });

    const dummy = new THREE.Object3D();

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
    for (let attempt = 0; attempt < 2600 && placedBlades < bladeCount; attempt++) {
      const bx = (Math.random() - 0.5) * 7.8;
      const bz = -2.2 + Math.random() * 4.3;
      // Keep grass tufts clustered over moss mounds & corners, clearing the curved bare-dirt corridor and hardscape
      const distFromPath = Math.abs(bx - corridorCenterX(bz));
      if (distFromPath < 1.02 && bz > -1.35) continue;
      if (Math.hypot(bx + 1.62, bz + 0.68) < 0.92 || Math.hypot(bx - 1.72, bz + 0.45) < 0.96) continue;

      const by = sampleWalkableGroundY(bx, bz);
      dummy.position.set(bx, by - 0.01, bz);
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

    // 3. Curated Orange/Russet Oak Leaf Litter + Twigs/Pebbles along Curved Diagonal Dirt Corridor
    const oakLeafGeo = createCurledOakLeafGeometry(0.4, 0.175);
    const oakTex = createOakLeafTexture();
    const leafMats = [
      new THREE.MeshStandardMaterial({
        map: oakTex,
        color: 0xe69f5c,
        emissive: 0x331605,
        emissiveIntensity: 0.28,
        roughness: 0.72,
        side: THREE.DoubleSide
      }),
      new THREE.MeshStandardMaterial({
        map: oakTex,
        color: 0xc26e38,
        emissive: 0x260f04,
        emissiveIntensity: 0.24,
        roughness: 0.78,
        side: THREE.DoubleSide
      })
    ];
    [
      [-0.92, 1.58, 0.55, 0.94, 0],
      [-0.45, 1.48, -1.1, 0.86, 1],
      [-0.78, 1.08, 2.2, 0.9, 0],
      [-0.12, 1.35, 0.4, 0.82, 1],
      [-0.52, 0.78, -0.65, 0.88, 0],
      [0.12, 0.72, 1.75, 0.85, 1],
      [-0.36, 0.42, -2.1, 0.92, 0],
      [0.24, 0.28, 0.95, 0.84, 1],
      [-0.08, 0.06, -0.35, 0.86, 0],
      [0.42, -0.08, 2.15, 0.82, 1],
      [-0.28, -0.25, 1.35, 0.88, 0],
      [0.58, -0.35, -1.45, 0.8, 1],
      [0.18, -0.58, 0.65, 0.86, 0],
      [0.72, -0.72, -0.5, 0.78, 1],
      [-1.18, 1.42, 0.85, 0.84, 0],
      [-1.52, 1.25, -1.8, 0.8, 1],
      [0.62, 0.58, 1.2, 0.78, 0],
      [0.95, 1.15, -0.95, 0.76, 1]
    ].forEach(([lx, lz, yaw, sc, matIdx], idx) => {
      const leaf = new THREE.Mesh(oakLeafGeo, leafMats[matIdx]);
      leaf.position.set(lx, sampleWalkableGroundY(lx, lz) + 0.008 + (idx % 2) * 0.004, lz);
      leaf.rotation.y = yaw;
      leaf.rotation.x = (idx % 2 === 0 ? 1 : -1) * 0.05;
      leaf.scale.setScalar(sc);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      this.scene.add(leaf);
    });

    // 6 subtle fallen twigs tucked along foreground corridor edge
    const twigGeo = new THREE.CylinderGeometry(0.008, 0.012, 0.34, 5);
    twigGeo.rotateZ(Math.PI * 0.5);
    const twigMat = new THREE.MeshStandardMaterial({ color: 0x5c3e24, roughness: 0.9 });
    [
      [-1.25, 1.62, 0.24],
      [-1.08, 1.54, -0.18],
      [-0.38, 0.95, 0.62],
      [0.25, 0.45, -0.45],
      [0.55, -0.15, 0.85],
      [-0.78, 0.18, -0.95]
    ].forEach(([tx, tz, yaw]) => {
      const twig = new THREE.Mesh(twigGeo, twigMat);
      twig.position.set(tx, sampleWalkableGroundY(tx, tz) + 0.008, tz);
      twig.rotation.y = yaw;
      twig.castShadow = true;
      this.scene.add(twig);
    });

    // Radiating Weathered Rocks & Pebbles around the Mid-Right Rock Outcrop + Subtle Foreground Path Pebbles
    const rockAccentMat = new THREE.MeshStandardMaterial({ color: 0x7b7867, roughness: 0.72 });
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x998974, roughness: 0.58 });
    [
      [0.86, 0.12, 0.16],
      [1.14, 0.32, 0.13],
      [2.48, 0.22, 0.19],
      [0.65, -0.28, 0.14],
      [1.55, 0.44, 0.11]
    ].forEach(([rx, rz, rr], idx) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rr, 1), rockAccentMat);
      rock.scale.set(1.32, 0.62, 1.05);
      rock.position.set(rx, sampleWalkableGroundY(rx, rz) + rr * 0.18, rz);
      rock.rotation.set((idx % 2) * 0.14, idx * 1.1, 0.08);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.scene.add(rock);
    });
    [
      [-0.72, 0.88, 0.075],
      [0.28, 1.18, 0.064],
      [-0.18, 0.22, 0.058],
      [0.62, 0.72, 0.068],
      [2.28, 1.25, 0.072],
      [-1.58, 1.32, 0.065]
    ].forEach(([px, pz, pr], idx) => {
      const pMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(pr, 1), pebbleMat);
      pMesh.scale.set(1.25, 0.5, 0.95);
      pMesh.position.set(px, sampleWalkableGroundY(px, pz) + pr * 0.2, pz);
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
    const heartFernMat = new THREE.MeshStandardMaterial({
      color: 0x266323,
      emissive: 0x0a2408,
      emissiveIntensity: 0.42,
      roughness: 0.26,
      side: THREE.DoubleSide
    });
    const lemonFernMat = new THREE.MeshStandardMaterial({
      color: 0x62af31,
      emissive: 0x163c09,
      emissiveIntensity: 0.44,
      roughness: 0.36,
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
    const buttonPinnaGeo = createCurvedLeafGeometry(0.115, 0.068);
    const heartLeafGeo = createHeartFernLeafGeometry(0.24);

    const buildRosette = (px, pz, leafGeo, mat, count, scale = 1, yOffset = -0.01) => {
      const g = new THREE.Group();
      g.position.set(px, sampleWalkableGroundY(px, pz) + yOffset, pz);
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

    // Low broad-leaf plants strictly in front corners above cutaway roots + right-rear understory rosette
    buildRosette(-3.05, 1.98, fittoniaLeafGeo, fittoniaMat, 11, 1.22);
    buildRosette(2.95, 1.98, pepLeafGeo, peperomiaMat, 11, 1.22);
    buildRosette(3.18, -0.95, pepLeafGeo, heartFernMat, 7, 0.98);

    // Gracefully Arching Vivarium Ferns framing back corners behind the hollow stump and rock cluster
    const buildBackFern = (fx, fz, scale = 1, frondCount = 9) => {
      const cluster = new THREE.Group();
      cluster.position.set(fx, sampleWalkableGroundY(fx, fz) - 0.02, fz);

      for (let f = 0; f < frondCount; f++) {
        const frond = new THREE.Group();
        frond.rotation.y = (f * Math.PI * 2) / frondCount + (f % 2) * 0.24;
        const elevPitch = -0.68 - (f % 3) * 0.18;
        frond.rotation.x = elevPitch;

        const mat = f % 2 === 0 ? lemonFernMat : foliageMat;
        const archCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0.12 * scale, 0.52 * scale),
          new THREE.Vector3(0, 0.04 * scale, 1.06 * scale)
        ]);
        const stem = new THREE.Mesh(
          new THREE.TubeGeometry(archCurve, 10, 0.011 * scale, 5, false),
          mat
        );
        frond.add(stem);

        for (let p = 0; p < 11; p++) {
          const t = (p + 1) / 12;
          const pt = archCurve.getPoint(t);
          const pScale = scale * (1.05 - Math.abs(t - 0.42) * 0.78);
          for (const side of [-1, 1]) {
            const leaflet = new THREE.Mesh(buttonPinnaGeo, mat);
            leaflet.position.set(pt.x + side * 0.014, pt.y, pt.z);
            leaflet.rotation.y = side * (1.12 - t * 0.25);
            leaflet.rotation.x = -0.15 * t;
            leaflet.scale.setScalar(Math.max(0.32, pScale));
            leaflet.castShadow = true;
            frond.add(leaflet);
          }
        }
        cluster.add(frond);
      }
      this.scene.add(cluster);
      this.swayPlants.push({ group: cluster, phase: fx + fz, amp: 0.018 });
    };

    // Back-left framing ferns behind stump
    buildBackFern(-2.78, -1.78, 1.52, 9);
    buildBackFern(-3.18, -1.05, 0.92, 7);
    buildBackFern(-0.68, -1.32, 0.62, 6);
    // Back-right framing fern behind rock cluster
    buildBackFern(2.82, -1.62, 1.46, 9);
  }

  _loadTripoProps() {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    // Clean Two-Focal-Group Composition matching reference (single driftwood limb + single bromeliad in V-joint)
    const specs = [
      {
        url: '/props/gnarled-cork-arch.glb',
        x: -1.62,
        z: -0.68,
        targetWidth: 2.08,
        scaleYMul: 0.96,
        rotX: 0,
        rotY: -0.38, // Turned ~22 deg inward toward center-right so dark hollow cave catches light
        rotZ: 0,
        sinkY: 0.14,
        groundObstacleId: 'cork-arch'
      },
      {
        url: '/props/mossy-sandstone-grotto.glb',
        x: 1.72,
        z: -0.45,
        targetWidth: 2.18,
        scaleYMul: 0.84,
        rotX: 0,
        rotY: -0.52,
        rotZ: 0,
        sinkY: 0.26, // Sunk deeply flush into terrain so zero gap shows beneath base
        groundObstacleId: 'rock-grotto',
        obstacleOffsetX: 0.22,
        obstacleOffsetZ: -0.16,
        obstacleScale: 0.34,
        obstaclePad: 0.2
      },
      {
        url: '/props/draped-driftwood-root.glb',
        x: -0.18,
        z: -1.35,
        targetWidth: 2.38,
        scaleYMul: 0.88,
        rotX: 0.08,
        rotY: 0.88, // Single clean driftwood limb sweeping diagonally upward toward upper-center
        rotZ: -0.24,
        sinkY: 0.14,
        groundObstacleId: 'center-driftwood'
      },
      {
        // Single bromeliad nestled prominently inside the V-joint where driftwood meets top-right shoulder of the stump
        url: '/props/bromeliad-epiphyte-cluster.glb',
        x: -0.92,
        z: -0.78,
        anchorY: 2.34,
        targetWidth: 0.88,
        scaleYMul: 1.0,
        rotX: 0.12,
        rotY: 0.38,
        rotZ: -0.22,
        sinkY: 0.06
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

          const baseY = cfg.anchorY !== undefined ? cfg.anchorY : sampleWalkableGroundY(cfg.x, cfg.z);
          root.position.set(
            cfg.x - sCenter.x,
            baseY - scaledBox.min.y - cfg.sinkY,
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

          if (cfg.groundObstacleId) {
            const worldBox = new THREE.Box3().setFromObject(root);
            const sizeW = new THREE.Vector3();
            const centerW = new THREE.Vector3();
            worldBox.getSize(sizeW);
            worldBox.getCenter(centerW);
            const scaleFactor = cfg.obstacleScale || 0.5;
            const pad = cfg.obstaclePad !== undefined ? cfg.obstaclePad : 0.34;
            const entry = {
              id: cfg.groundObstacleId,
              cx: centerW.x + (cfg.obstacleOffsetX || 0),
              cz: centerW.z + (cfg.obstacleOffsetZ || 0),
              rx: sizeW.x * scaleFactor + pad,
              rz: sizeW.z * scaleFactor + pad
            };
            const idx = this.obstacles.findIndex((o) => o.id === cfg.groundObstacleId);
            if (idx >= 0) this.obstacles[idx] = entry;
            else this.obstacles.push(entry);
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
    document.addEventListener('visibilitychange', () => {
      this.isTabHidden = document.hidden;
      if (this.isTabHidden) {
        if (this.rafId !== null) {
          cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
      } else {
        this.clock.getDelta();
        if (this.rafId === null) {
          this._animate();
        }
      }
    });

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
    const aspect = width / height;
    const dist = this._computeTightCameraDistance(aspect);
    this.defaultCameraPos.set(0, 2.38, Z_FRONT + dist);
    this.camera.aspect = aspect;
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

    if (!this.reducedMotion) {
      if (this.selectedInstanceId) {
        const actor = this.actors.get(this.selectedInstanceId);
        if (actor) {
          const p = actor.rig.getBodyCenterWorldPos
            ? actor.rig.getBodyCenterWorldPos()
            : actor.rig.getHeadWorldPos();
          const width = this.container.clientWidth || window.innerWidth;
          const height = this.container.clientHeight || window.innerHeight;
          const focusDist = 3.15;
          let offsetX = 0;
          if (width > 760) {
            const halfH = focusDist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
            const halfW = halfH * (width / height);
            offsetX = halfW * 0.36;
          }
          const tx = THREE.MathUtils.clamp(p.x + offsetX, -2.6, 2.8);
          const ty = THREE.MathUtils.clamp(p.y + 0.16, 1.0, 2.0);
          const tz = THREE.MathUtils.clamp(p.z, -1.0, 1.8);
          this.cameraTween = {
            pos: new THREE.Vector3(tx, ty + 0.88, tz + focusDist),
            target: new THREE.Vector3(tx, ty, tz)
          };
        }
      } else {
        this.cameraTween = {
          pos: this.defaultCameraPos.clone(),
          target: this.defaultTarget.clone()
        };
      }
    }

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
        const fallback = sx < 0 ? { x: -0.22, z: 1.05 } : { x: 1.05, z: 0.05 };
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
        const p = actor.rig.getBodyCenterWorldPos
          ? actor.rig.getBodyCenterWorldPos()
          : actor.rig.getHeadWorldPos();
        this.bugPositionsUniform[bugIdx++].copy(p);
      }
    });
    if (this.bladeShaderMat) {
      this.bladeShaderMat.uniforms.uBugCount.value = bugIdx;
      this.bladeShaderMat.uniforms.uTime.value = elapsed;
    }

    this.actors.forEach((actor) => {
      const isSelected = actor.instanceId === this.selectedInstanceId;
      const isHovered = actor.instanceId === this.hoveredInstanceId;
      actor.rig.update(dt, elapsed, isSelected, allRigs, isHovered);
    });
  }

  _animate() {
    if (!this.isTabHidden) {
      this.rafId = requestAnimationFrame(() => this._animate());
    } else {
      this.rafId = null;
    }
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    if (!this.reducedMotion) {
      if (this.motes) {
        this.motes.rotation.y = Math.sin(elapsed * 0.14) * 0.05;
        this.motes.position.y = Math.sin(elapsed * 0.55) * 0.03;
      }
      this.swayPlants.forEach((p) => {
        p.group.rotation.z = Math.sin(elapsed * 1.15 + p.phase) * p.amp;
      });
    }

    if (this.cameraTween) {
      const alpha = 1 - Math.exp(-5.5 * dt);
      this.camera.position.lerp(this.cameraTween.pos, alpha);
      this.controls.target.lerp(this.cameraTween.target, alpha);
      if (
        this.camera.position.distanceTo(this.cameraTween.pos) < 0.015 &&
        this.controls.target.distanceTo(this.cameraTween.target) < 0.015
      ) {
        this.camera.position.copy(this.cameraTween.pos);
        this.controls.target.copy(this.cameraTween.target);
        this.cameraTween = null;
      }
    }

    this._updateActors(dt, elapsed);
    this.controls.update();

    const focusDist = this.camera.position.distanceTo(this.controls.target);
    this.bokehPass.uniforms['focus'].value = focusDist;
    this.composer.render();
  }
}
