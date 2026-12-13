import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createArthropodRig } from './arthropodRig.js';

export const TANK_HALF_W = 5.2;
export const TANK_H = 5.8;
export const Z_BACK = -4.4;
export const Z_FRONT = 2.6;
export const WATER_Y = 1.22;

const OBSTACLES = [
  { x: -3.65, z: -1.55, r: 0.72 }, // Left gnarled tree trunk
  { x: 3.55, z: -1.35, r: 0.75 }, // Right gnarled tree trunk
  { x: -3.35, z: 0.42, r: 0.62 }, // Left mossy stone hide
  { x: 2.35, z: 0.12, r: 0.68 } // Right mossy stone hide
];

/**
 * Shared bioactive terrain heightfield:
 * raised mossy woodland banks on left, right, and rear dipping smoothly
 * into a shallow rocky stream & central front-glass pond basin.
 */
export function sampleGroundY(x, z) {
  const u = (x + 0.18) / 2.35;
  const v = (z - 2.05) / 1.85;
  const pondDip = Math.exp(-(u * u + v * v) * 1.45) * 1.02;

  const su = (x - 0.35) / 0.72;
  const sv = (z + 0.35) / 1.35;
  const streamDip = Math.exp(-(su * su + sv * sv) * 1.8) * 0.24;

  const backRise = Math.max(0, (1.4 - z) / 5.8);
  const sideRise = Math.min(1, Math.abs(x) / 5.2);
  const undulation =
    Math.sin(x * 0.85) * 0.055 +
    Math.cos(z * 0.95) * 0.045 +
    Math.sin((x + z) * 1.6) * 0.025;

  const baseY = 1.5 + backRise * backRise * 1.05 + sideRise * sideRise * 0.22 + undulation;
  return Math.max(0.56, baseY - pondDip - streamDip);
}

/**
 * Terrestrial walk-zone constraint helper so placed insects & isopods stay
 * on dry mossy woodland banks inside the glass walls and never enter the pond.
 */
export const walkZone = {
  isWalkable(x, z) {
    if (Math.abs(x) > 4.65 || z < -1.2 || z > 2.15) return false;
    if (sampleGroundY(x, z) < WATER_Y + 0.15) return false;
    for (let i = 0; i < OBSTACLES.length; i++) {
      const ob = OBSTACLES[i];
      if (Math.hypot(x - ob.x, z - ob.z) < ob.r) return false;
    }
    return true;
  },

  pickSafeTarget(currX, currZ) {
    const onLeft = currX < 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      const tx = onLeft
        ? -4.45 + Math.random() * 2.1
        : 2.25 + Math.random() * 2.2;
      const tz = 0.35 + Math.random() * 1.7;
      if (this.isWalkable(tx, tz)) {
        return { x: tx, z: tz };
      }
    }
    return onLeft ? { x: -3.2, z: 1.5 } : { x: 3.2, z: 1.5 };
  },

  waterRepulsion(x, z) {
    let rx = 0;
    let rz = 0;
    const gy = sampleGroundY(x, z);
    if (gy < WATER_Y + 0.24) {
      const px = x + 0.18;
      const pz = z - 2.05;
      const dist = Math.hypot(px, pz) || 0.01;
      const strength = ((WATER_Y + 0.24 - gy) / 0.24) * 1.15;
      rx += (px / dist) * strength;
      rz += (pz / dist) * strength * 0.4;
    }
    for (let i = 0; i < OBSTACLES.length; i++) {
      const ob = OBSTACLES[i];
      const ox = x - ob.x;
      const oz = z - ob.z;
      const dist = Math.hypot(ox, oz) || 0.01;
      const pad = ob.r + 0.28;
      if (dist < pad) {
        const push = ((pad - dist) / pad) * 1.1;
        rx += (ox / dist) * push;
        rz += (oz / dist) * push;
      }
    }
    return { x: rx, z: rz };
  }
};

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

function createMossTerrainTextures() {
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
      const n1 = valueNoise2D(px * 0.04, py * 0.04);
      const n2 = valueNoise2D(px * 0.12 + 13.7, py * 0.12 + 5.9);
      const n3 = valueNoise2D(px * 0.34 + 27.1, py * 0.34 + 19.3);
      const val = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;

      // Soft warm neutral-mossy micro detail (blended with vertex colors on mesh)
      const r = Math.round(176 + val * 62);
      const g = Math.round(186 + val * 60);
      const b = Math.round(162 + val * 48);

      const idx = (py * size + px) * 4;
      diffImg.data[idx] = Math.min(255, r);
      diffImg.data[idx + 1] = Math.min(255, g);
      diffImg.data[idx + 2] = Math.min(255, b);
      diffImg.data[idx + 3] = 255;

      const bVal = Math.round(85 + val * 155);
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
    t.repeat.set(8, 6);
  });
  return { map, bumpMap };
}

function createCrossSectionTextures(maxHeight, sampleProfileY) {
  const width = 1024;
  const height = 384;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bctx = bumpCanvas.getContext('2d');

  // Base dark soil gradient backdrop
  const soilGrad = ctx.createLinearGradient(0, 0, 0, height);
  soilGrad.addColorStop(0, '#44301f');
  soilGrad.addColorStop(0.6, '#382517');
  soilGrad.addColorStop(1, '#26180f');
  ctx.fillStyle = soilGrad;
  ctx.fillRect(0, 0, width, height);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, width, height);

  const worldYToPy = (wy) => height * (1 - wy / maxHeight);

  // Paint stratigraphic bands column by column aligned to the profile height
  for (let px = 0; px < width; px++) {
    const t = px / (width - 1);
    const groundY = sampleProfileY(t);
    const n = valueNoise2D(px * 0.035, 3.2);
    const n2 = valueNoise2D(px * 0.09 + 4.1, 8.7);

    // 1. Bottom drainage pebbles height & 2. Charcoal divider band
    const pebbleTop = Math.min(groundY - 0.14, 0.34 + n * 0.08 + (groundY < WATER_Y ? -0.1 : 0.03));
    const charcoalTop = Math.min(groundY - 0.09, pebbleTop + 0.13 + n2 * 0.04);
    const mossRimBottom = Math.max(charcoalTop + 0.04, groundY - 0.055);

    const pyTop = Math.max(0, Math.floor(worldYToPy(groundY)));
    const pyMossBottom = Math.floor(worldYToPy(mossRimBottom));
    const pyCharcoalTop = Math.floor(worldYToPy(charcoalTop));
    const pyPebbleTop = Math.floor(worldYToPy(pebbleTop));

    // Forest soil middle stratum
    ctx.fillStyle = groundY < WATER_Y ? '#4d3623' : '#422c1b';
    ctx.fillRect(px, pyTop, 2, height - pyTop);

    // Charcoal & mesh separation stratum
    ctx.fillStyle = '#202224';
    ctx.fillRect(px, pyCharcoalTop, 2, Math.max(1, pyPebbleTop - pyCharcoalTop));

    // Bottom drainage backdrop
    ctx.fillStyle = '#1b1714';
    ctx.fillRect(px, pyPebbleTop, 2, height - pyPebbleTop);

    // Velvety mossy peat top rim
    ctx.fillStyle = groundY < WATER_Y ? '#5b4b38' : '#355923';
    ctx.fillRect(px, pyTop, 2, Math.max(2, pyMossBottom - pyTop));
  }

  // Paint individual rounded river pebbles in the bottom drainage layer
  for (let i = 0; i < 650; i++) {
    const px = Math.random() * width;
    const t = px / width;
    const groundY = sampleProfileY(t);
    const pebbleTop = Math.min(groundY - 0.14, 0.34 + valueNoise2D(px * 0.035, 3.2) * 0.08);
    const wy = 0.04 + Math.random() * Math.max(0.06, pebbleTop - 0.05);
    const py = worldYToPy(wy);
    const rx = 5 + Math.random() * 9;
    const ry = 3.5 + Math.random() * 5.5;
    const tone = 42 + Math.floor(Math.random() * 68);
    const warm = Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${tone + warm}, ${tone + Math.floor(warm * 0.55)}, ${tone - 4})`;
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, (Math.random() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 240, 215, 0.16)';
    ctx.beginPath();
    ctx.ellipse(px - rx * 0.22, py - ry * 0.25, rx * 0.45, ry * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();

    bctx.fillStyle = `rgb(${150 + Math.floor(Math.random() * 80)}, 180, 180)`;
    bctx.beginPath();
    bctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    bctx.fill();
  }

  // Paint charcoal chips in the divider stratum
  for (let i = 0; i < 520; i++) {
    const px = Math.random() * width;
    const t = px / width;
    const groundY = sampleProfileY(t);
    const pebbleTop = Math.min(groundY - 0.14, 0.34 + valueNoise2D(px * 0.035, 3.2) * 0.08);
    const charcoalTop = Math.min(groundY - 0.09, pebbleTop + 0.14);
    const wy = pebbleTop + Math.random() * Math.max(0.04, charcoalTop - pebbleTop);
    const py = worldYToPy(wy);
    const r = 2.5 + Math.random() * 4.5;
    const c = 28 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgb(${c}, ${c + 2}, ${c + 5})`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Paint organic humus granules & small stones inside the forest soil layer
  for (let i = 0; i < 900; i++) {
    const px = Math.random() * width;
    const t = px / width;
    const groundY = sampleProfileY(t);
    const pebbleTop = Math.min(groundY - 0.14, 0.34);
    const charcoalTop = Math.min(groundY - 0.09, pebbleTop + 0.14);
    if (groundY - 0.05 <= charcoalTop) continue;
    const wy = charcoalTop + Math.random() * (groundY - 0.05 - charcoalTop);
    const py = worldYToPy(wy);
    const r = 1.2 + Math.random() * 3.8;
    ctx.fillStyle =
      i % 9 === 0
        ? 'rgba(135, 118, 96, 0.72)'
        : i % 2 === 0
          ? 'rgba(30, 18, 10, 0.42)'
          : 'rgba(105, 74, 46, 0.38)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Delicate pale branching plant roots pressed against the glass beneath left & right banks
  const rootClusters = [0.09, 0.16, 0.23, 0.78, 0.86, 0.93];
  ctx.strokeStyle = 'rgba(222, 205, 168, 0.78)';
  ctx.lineCap = 'round';
  rootClusters.forEach((rt, idx) => {
    const startPx = rt * width;
    const groundY = sampleProfileY(rt);
    const startPy = worldYToPy(groundY - 0.04);
    const drawBranch = (x0, y0, angle, len, thick, depth) => {
      if (depth <= 0) return;
      const x1 = x0 + Math.sin(angle) * len;
      const y1 = y0 + Math.cos(angle) * len;
      ctx.lineWidth = thick;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(
        (x0 + x1) * 0.5 + (Math.random() - 0.5) * 12,
        (y0 + y1) * 0.5,
        x1,
        y1
      );
      ctx.stroke();
      drawBranch(x1, y1, angle - 0.35 - Math.random() * 0.25, len * 0.68, thick * 0.68, depth - 1);
      drawBranch(x1, y1, angle + 0.32 + Math.random() * 0.25, len * 0.65, thick * 0.65, depth - 1);
    };
    drawBranch(startPx, startPy, ((idx % 2) - 0.5) * 0.28, 34, 2.6, 3);
  });

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

function createCondensationTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Atmospheric misty green-teal glass gradient + delicate condensation droplets
  const mist = ctx.createLinearGradient(0, 0, size, size);
  mist.addColorStop(0, 'rgba(195, 226, 212, 0.42)');
  mist.addColorStop(0.5, 'rgba(130, 174, 156, 0.24)');
  mist.addColorStop(1, 'rgba(92, 132, 118, 0.28)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size * 0.85;
    const r = 1.1 + Math.random() * 3.0;
    const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0.2, x, y, r);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.65, 'rgba(210, 240, 236, 0.28)');
    g.addColorStop(1, 'rgba(210, 240, 236, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (1.1 + Math.random() * 0.45), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBackdropForestTexture() {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const sky = ctx.createRadialGradient(width * 0.5, height * 0.12, 30, width * 0.5, height * 0.28, width * 0.65);
  sky.addColorStop(0, '#f4f8e2');
  sky.addColorStop(0.28, '#cfe3c2');
  sky.addColorStop(0.62, '#78a17c');
  sky.addColorStop(1, '#31523d');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Soft misty radial bokeh foliage patches on left & right wings (zero hard ovals)
  for (let i = 0; i < 48; i++) {
    const sideBias = i % 2 === 0 ? Math.random() * 0.36 : 0.64 + Math.random() * 0.36;
    const fx = i < 36 ? sideBias * width : Math.random() * width;
    const fy = height * (0.22 + Math.random() * 0.72);
    const r = 45 + Math.random() * 110;
    const g = ctx.createRadialGradient(fx, fy, r * 0.1, fx, fy, r);
    const green = 78 + (i % 3) * 24;
    g.addColorStop(0, `rgba(${Math.round(green * 0.55)}, ${green + 28}, ${Math.round(green * 0.65)}, 0.34)`);
    g.addColorStop(0.65, `rgba(${Math.round(green * 0.55)}, ${green + 20}, ${Math.round(green * 0.65)}, 0.14)`);
    g.addColorStop(1, 'rgba(60, 96, 68, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Diagonal volumetric canopy glow wash
  const rays = ctx.createLinearGradient(width * 0.42, 0, width * 0.62, height);
  rays.addColorStop(0, 'rgba(255, 253, 232, 0.34)');
  rays.addColorStop(0.55, 'rgba(235, 248, 218, 0.12)');
  rays.addColorStop(1, 'rgba(200, 230, 195, 0)');
  ctx.fillStyle = rays;
  ctx.fillRect(0, 0, width, height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSunbeamTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Horizontal bell-curve glow fading softly to 0 on all 4 edges
  const gradX = ctx.createLinearGradient(0, 0, size, 0);
  gradX.addColorStop(0, 'rgba(255, 253, 236, 0)');
  gradX.addColorStop(0.32, 'rgba(255, 253, 236, 0.35)');
  gradX.addColorStop(0.5, 'rgba(255, 253, 236, 0.9)');
  gradX.addColorStop(0.68, 'rgba(255, 253, 236, 0.35)');
  gradX.addColorStop(1, 'rgba(255, 253, 236, 0)');
  ctx.fillStyle = gradX;
  ctx.fillRect(0, 0, size, size);

  ctx.globalCompositeOperation = 'destination-in';
  const gradY = ctx.createLinearGradient(0, 0, 0, size);
  gradY.addColorStop(0, 'rgba(255, 255, 255, 0)');
  gradY.addColorStop(0.18, 'rgba(255, 255, 255, 1)');
  gradY.addColorStop(0.7, 'rgba(255, 255, 255, 0.45)');
  gradY.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gradY;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWaterRippleTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#386f67';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 75; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rx = 18 + Math.random() * 44;
    const ry = 3 + Math.random() * 7;
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(218, 248, 240, 0.24)' : 'rgba(22, 62, 56, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2);
  return tex;
}

function createWaterfallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Tapered soft horizontal water stream fading cleanly at edges (never a hard block)
  const base = ctx.createLinearGradient(0, 0, 128, 0);
  base.addColorStop(0, 'rgba(180, 232, 226, 0)');
  base.addColorStop(0.22, 'rgba(205, 242, 238, 0.45)');
  base.addColorStop(0.5, 'rgba(248, 254, 253, 0.85)');
  base.addColorStop(0.78, 'rgba(205, 242, 238, 0.45)');
  base.addColorStop(1, 'rgba(180, 232, 226, 0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 256);

  for (let i = 0; i < 65; i++) {
    const sx = 24 + Math.random() * 80;
    const sy = Math.random() * 256;
    const len = 18 + Math.random() * 52;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = 1.2 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (Math.random() - 0.5) * 4, sy + len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createBarkTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#5c4430';
  ctx.fillRect(0, 0, size, size);

  // TubeGeometry maps U along curve length and V around circumference,
  // so longitudinal bark furrows run along U (horizontal in canvas)
  for (let i = 0; i < 120; i++) {
    const y = Math.random() * size;
    const h = 2 + Math.random() * 6;
    ctx.fillStyle = i % 3 === 0 ? '#39281b' : i % 3 === 1 ? '#785a3f' : '#4c3624';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(size * 0.5, y + (Math.random() - 0.5) * 14, size, y);
    ctx.lineTo(size, y + h);
    ctx.quadraticCurveTo(size * 0.5, y + h + (Math.random() - 0.5) * 14, 0, y + h);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.2, 2.4);
  return tex;
}

function createFittoniaLeafTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3f7c34';
  ctx.fillRect(0, 0, size, size);

  // Delicate blush-pink vein reticulation matching Fittonia (nerve plant)
  ctx.strokeStyle = '#f2a7b5';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 6);
  ctx.lineTo(size * 0.5, size - 6);
  ctx.stroke();

  ctx.lineWidth = 2.6;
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

function createCurvedLeafGeometry(length = 0.52, width = 0.22) {
  const segsL = 7;
  const segsW = 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segsL; j++) {
    const t = j / segsL;
    const z = t * length;
    const archY = Math.sin(t * Math.PI * 0.78) * (length * 0.2) - t * t * (length * 0.08);
    const profileW = Math.sin(Math.pow(t, 0.72) * Math.PI) * width;

    for (let i = 0; i <= segsW; i++) {
      const s = i / segsW - 0.5;
      const x = s * 2 * profileW;
      const vFold = Math.abs(s) * (width * 0.18) * (1 - t * 0.5);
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

  const domeGeo = new THREE.SphereGeometry(12, 24, 16);
  const pos = domeGeo.attributes.position;
  const colors = [];
  const cTop = new THREE.Color(0xf4fae0);
  const cSky = new THREE.Color(0xbce0c4);
  const cLeaf = new THREE.Color(0x3a6f36);
  const cEarth = new THREE.Color(0x282118);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 12;
    if (ny > 0.35) {
      tmp.lerpColors(cSky, cTop, (ny - 0.35) / 0.65);
    } else if (ny > 0.0) {
      tmp.lerpColors(cLeaf, cSky, ny / 0.35);
    } else {
      tmp.lerpColors(cEarth, cLeaf, Math.max(0, (ny + 0.45) / 0.45));
    }
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(1.8, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.75, 2.35) })
  );
  sunDisc.position.set(1.2, 8.2, 2.5);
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

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.clock = new THREE.Clock();

    this._initScene();
    this._initLightingAndMist();
    this._initTerrainAndCrossSection();
    this._initWaterAndWaterfall();
    this._initGlassEnclosure();
    this._initHardscapeAndFlora();
    this._initEvents();
    this._animate();
  }

  _computeFrontCameraDistance(aspect) {
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(38 * 0.5));
    const vertDist = (TANK_H * 0.505) / tanHalfFov;
    const horizDist = (TANK_HALF_W * 1.015) / (tanHalfFov * Math.max(0.65, aspect));
    return Math.max(vertDist, horizDist);
  }

  _initScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / height;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1310);
    this.scene.fog = new THREE.FogExp2(0x1f3525, 0.012);

    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 60);
    const dist = this._computeFrontCameraDistance(aspect);
    this.camera.position.set(0, 2.9, Z_FRONT + dist);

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
    this.controls.target.set(0, 2.86, 0.3);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = Math.max(12.2, dist + 3.2);
    this.controls.minPolarAngle = Math.PI * 0.36;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.minAzimuthAngle = -0.32;
    this.controls.maxAzimuthAngle = 0.32;
    this.controls.update();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bokehPass = new BokehPass(this.scene, this.camera, {
      focus: Z_FRONT + dist - 0.3,
      aperture: 0.0004,
      maxblur: 0.0025
    });
    this.composer.addPass(this.bokehPass);
    this.composer.addPass(new OutputPass());
  }

  _initLightingAndMist() {
    const hemi = new THREE.HemisphereLight(0xdff6da, 0x223018, 0.54);
    this.scene.add(hemi);

    // Primary overhead rainforest sunlight
    const sun = new THREE.DirectionalLight(0xfff6dc, 3.0);
    sun.position.set(1.4, 8.6, 3.6);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 1.0;
    sun.shadow.camera.far = 18;
    sun.shadow.camera.left = -6.2;
    sun.shadow.camera.right = 6.2;
    sun.shadow.camera.top = 6.0;
    sun.shadow.camera.bottom = -6.0;
    sun.shadow.bias = -0.00025;
    sun.shadow.normalBias = 0.018;
    this.scene.add(sun);

    // Misty backlit canopy rim
    const rim = new THREE.DirectionalLight(0xe4ffd2, 0.95);
    rim.position.set(0.0, 5.0, -5.8);
    this.scene.add(rim);

    // Gentle front glass fill so the substrate cross-section & pond bed read clearly
    const frontFill = new THREE.DirectionalLight(0xeaf5ff, 0.42);
    frontFill.position.set(0.0, 2.2, 8.5);
    this.scene.add(frontFill);

    // Soft feathered sunbeam shafts streaming from upper canopy (no hard edges)
    const beamTex = createSunbeamTexture();
    const rayMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    [
      { x: -0.65, y: 3.6, z: -2.1, w: 2.2, h: 5.2, rz: -0.22 },
      { x: 0.15, y: 3.7, z: -2.4, w: 2.8, h: 5.4, rz: -0.06 },
      { x: 1.0, y: 3.55, z: -2.0, w: 2.1, h: 5.0, rz: 0.16 }
    ].forEach((r) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.h), rayMat);
      m.position.set(r.x, r.y, r.z);
      m.rotation.z = r.rz;
      this.scene.add(m);
    });
  }

  _initTerrainAndCrossSection() {
    const { map: groundTex, bumpMap: groundBump } = createMossTerrainTextures();

    // 1. Continuous terrain top mesh spanning interior tank footprint
    const widthSpan = TANK_HALF_W * 2 - 0.04;
    const depthSpan = Z_FRONT - Z_BACK - 0.04;
    const groundGeo = new THREE.PlaneGeometry(widthSpan, depthSpan, 120, 84);
    groundGeo.rotateX(-Math.PI / 2);

    const pos = groundGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cDryMoss = new THREE.Color(0x477e28);
    const cRichMoss = new THREE.Color(0x2d5e1c);
    const cShore = new THREE.Color(0x3b4834);
    const cBed = new THREE.Color(0x635746);
    const tmpColor = new THREE.Color();
    const zCenter = (Z_FRONT + Z_BACK) * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const gx = pos.getX(i);
      const gz = pos.getZ(i) + zCenter;
      const gy = sampleGroundY(gx, gz);
      pos.setXYZ(i, gx, gy, gz);

      const n = valueNoise2D(gx * 2.1 + 10, gz * 2.1 + 10);
      if (gy < WATER_Y - 0.08) {
        tmpColor.copy(cBed).lerp(cShore, 0.25 + n * 0.2);
      } else if (gy < WATER_Y + 0.1) {
        tmpColor.copy(cShore).lerp(cRichMoss, (gy - (WATER_Y - 0.08)) / 0.18);
      } else {
        tmpColor.copy(cRichMoss).lerp(cDryMoss, n);
      }
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({
      map: groundTex,
      bumpMap: groundBump,
      bumpScale: 0.06,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // 2. Front-glass bioactive substrate cross-section wall at Z = 2.575
    const MAX_CUTAWAY_H = 2.6;
    const cols = 120;
    const frontCutGeo = this._buildProfileStripGeometry(
      cols,
      MAX_CUTAWAY_H,
      (t) => {
        const x = THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t);
        return { x, y: sampleGroundY(x, Z_FRONT - 0.025), z: Z_FRONT - 0.025 };
      },
      false
    );
    const { map: frontCutTex, bumpMap: frontCutBump } = createCrossSectionTextures(
      MAX_CUTAWAY_H,
      (t) => sampleGroundY(THREE.MathUtils.lerp(-TANK_HALF_W + 0.02, TANK_HALF_W - 0.02, t), Z_FRONT - 0.025)
    );
    const cutMat = new THREE.MeshStandardMaterial({
      map: frontCutTex,
      bumpMap: frontCutBump,
      bumpScale: 0.045,
      roughness: 0.9,
      metalness: 0.03
    });
    const frontCutMesh = new THREE.Mesh(frontCutGeo, cutMat);
    frontCutMesh.receiveShadow = true;
    this.scene.add(frontCutMesh);

    // 3. Left and Right glass side-wall substrate cross-sections
    const leftSideGeo = this._buildProfileStripGeometry(
      64,
      MAX_CUTAWAY_H,
      (t) => {
        const z = THREE.MathUtils.lerp(Z_BACK + 0.02, Z_FRONT - 0.02, t);
        return { x: -TANK_HALF_W + 0.02, y: sampleGroundY(-TANK_HALF_W + 0.02, z), z };
      },
      true
    );
    const leftSideTex = createCrossSectionTextures(MAX_CUTAWAY_H, (t) =>
      sampleGroundY(-TANK_HALF_W + 0.02, THREE.MathUtils.lerp(Z_BACK + 0.02, Z_FRONT - 0.02, t))
    );
    const leftSideMesh = new THREE.Mesh(
      leftSideGeo,
      new THREE.MeshStandardMaterial({
        map: leftSideTex.map,
        bumpMap: leftSideTex.bumpMap,
        bumpScale: 0.04,
        roughness: 0.92,
        side: THREE.DoubleSide
      })
    );
    this.scene.add(leftSideMesh);

    const rightSideGeo = this._buildProfileStripGeometry(
      64,
      MAX_CUTAWAY_H,
      (t) => {
        const z = THREE.MathUtils.lerp(Z_FRONT - 0.02, Z_BACK + 0.02, t);
        return { x: TANK_HALF_W - 0.02, y: sampleGroundY(TANK_HALF_W - 0.02, z), z };
      },
      true
    );
    const rightSideTex = createCrossSectionTextures(MAX_CUTAWAY_H, (t) =>
      sampleGroundY(TANK_HALF_W - 0.02, THREE.MathUtils.lerp(Z_FRONT - 0.02, Z_BACK + 0.02, t))
    );
    const rightSideMesh = new THREE.Mesh(
      rightSideGeo,
      new THREE.MeshStandardMaterial({
        map: rightSideTex.map,
        bumpMap: rightSideTex.bumpMap,
        bumpScale: 0.04,
        roughness: 0.92,
        side: THREE.DoubleSide
      })
    );
    this.scene.add(rightSideMesh);
  }

  _buildProfileStripGeometry(cols, maxHeight, pointAtT, flipWinding) {
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= cols; i++) {
      const t = i / cols;
      const p = pointAtT(t);
      const vTop = THREE.MathUtils.clamp(p.y / maxHeight, 0.02, 1);

      // Bottom edge at tank floor y = 0.02, top edge flush with sampleGroundY
      positions.push(p.x, 0.02, p.z);
      uvs.push(t, 0.02 / maxHeight);

      positions.push(p.x, p.y, p.z);
      uvs.push(t, vTop);
    }

    for (let i = 0; i < cols; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (!flipWinding) {
        indices.push(a, c, b);
        indices.push(b, c, d);
      } else {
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

  _initWaterAndWaterfall() {
    // 1. River pebbles scattered inside the pond basin (NO aquatic animals)
    const pebbleGeo = new THREE.DodecahedronGeometry(0.075, 1);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.04
    });
    const pondPebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, 115);
    const dummy = new THREE.Object3D();
    const tone = new THREE.Color();
    let placed = 0;
    for (let attempt = 0; attempt < 500 && placed < 115; attempt++) {
      const px = -2.35 + Math.random() * 4.35;
      const pz = 0.25 + Math.random() * 2.25;
      const gy = sampleGroundY(px, pz);
      if (gy >= WATER_Y - 0.05) continue;

      dummy.position.set(px, gy + 0.015, pz);
      dummy.rotation.set(Math.random() * 0.4, Math.random() * Math.PI * 2, Math.random() * 0.4);
      const s = 0.55 + Math.random() * 1.1;
      dummy.scale.set(s * 1.25, s * 0.52, s);
      dummy.updateMatrix();
      pondPebbles.setMatrixAt(placed, dummy.matrix);

      const shade = 0.28 + Math.random() * 0.34;
      tone.setRGB(shade * 1.05, shade * 0.96, shade * 0.84);
      pondPebbles.setColorAt(placed, tone);
      placed++;
    }
    pondPebbles.count = placed;
    pondPebbles.receiveShadow = true;
    this.scene.add(pondPebbles);

    // 3 small underwater aquatic plant rosettes (plants ONLY, zero creatures)
    const aquaLeafGeo = createCurvedLeafGeometry(0.32, 0.075);
    const aquaMat = new THREE.MeshStandardMaterial({
      color: 0x3b8a36,
      emissive: 0x103310,
      emissiveIntensity: 0.45,
      roughness: 0.38,
      side: THREE.DoubleSide
    });
    [
      [-1.05, 1.88, 0.9],
      [-0.08, 1.45, 1.05],
      [0.62, 1.92, 0.85]
    ].forEach(([ax, az, sc]) => {
      const group = new THREE.Group();
      const gy = sampleGroundY(ax, az);
      group.position.set(ax, gy, az);
      for (let i = 0; i < 6; i++) {
        const blade = new THREE.Mesh(aquaLeafGeo, aquaMat);
        blade.rotation.y = (i * Math.PI * 2) / 6;
        blade.rotation.x = -0.85;
        blade.scale.setScalar(sc);
        group.add(blade);
      }
      this.scene.add(group);
      this.swayPlants.push({ group, phase: ax * 2.1, amp: 0.025 });
    });

    // 2. Reflective shallow pond water plane
    this.waterTex = createWaterRippleTexture();
    const waterGeo = new THREE.PlaneGeometry(5.1, 2.95, 28, 18);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x73c4b7,
      map: this.waterTex,
      roughness: 0.14,
      metalness: 0.05,
      transmission: 0.48,
      transparent: true,
      opacity: 0.72,
      ior: 1.33,
      reflectivity: 0.72,
      envMapIntensity: 1.25
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.set(-0.18, WATER_Y, 1.1);
    this.scene.add(this.waterMesh);

    // 3. Front-glass underwater cutaway pane (visible slice between pond bed and WATER_Y)
    const waterCols = 80;
    const wPos = [];
    const wIdx = [];
    for (let i = 0; i <= waterCols; i++) {
      const t = i / waterCols;
      const wx = THREE.MathUtils.lerp(-2.75, 2.35, t);
      const bedY = sampleGroundY(wx, Z_FRONT - 0.022);
      const bottomY = Math.min(bedY, WATER_Y);
      wPos.push(wx, bottomY, Z_FRONT - 0.02);
      wPos.push(wx, WATER_Y, Z_FRONT - 0.02);
    }
    for (let i = 0; i < waterCols; i++) {
      const a = i * 2;
      wIdx.push(a, a + 2, a + 1);
      wIdx.push(a + 1, a + 2, a + 3);
    }
    const frontWaterGeo = new THREE.BufferGeometry();
    frontWaterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
    frontWaterGeo.setIndex(wIdx);
    frontWaterGeo.computeVertexNormals();
    const frontWaterPane = new THREE.Mesh(
      frontWaterGeo,
      new THREE.MeshBasicMaterial({
        color: 0x66b8ad,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.scene.add(frontWaterPane);

    // Crisp bright meniscus line spanning the pond surface at front glass
    const meniscus = new THREE.Mesh(
      new THREE.BoxGeometry(3.25, 0.014, 0.016),
      new THREE.MeshBasicMaterial({ color: 0xe4fcf6, transparent: true, opacity: 0.58 })
    );
    meniscus.position.set(-0.2, WATER_Y, Z_FRONT - 0.016);
    this.scene.add(meniscus);

    // 4. Two-tier miniature rocky waterfall in mid-center
    const wfRockMat = new THREE.MeshStandardMaterial({ color: 0x525753, roughness: 0.76 });
    [
      [0.35, -1.25, 0.42, 1.35, 0.75, 1.0],
      [-0.12, -1.05, 0.34, 1.15, 0.82, 0.9],
      [0.82, -0.95, 0.36, 1.2, 0.78, 0.95],
      [0.35, -0.45, 0.36, 1.4, 0.68, 0.9],
      [-0.25, -0.25, 0.3, 1.1, 0.7, 0.9],
      [0.9, -0.2, 0.32, 1.15, 0.65, 0.95]
    ].forEach(([rx, rz, r, sx, sy, sz], idx) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), wfRockMat);
      const gy = sampleGroundY(rx, rz);
      rock.scale.set(sx, sy, sz);
      rock.position.set(rx, gy + r * sy * 0.45, rz);
      rock.rotation.y = idx * 1.1;
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.scene.add(rock);
    });

    this.waterfallTex = createWaterfallTexture();
    const cascadeMat = new THREE.MeshBasicMaterial({
      map: this.waterfallTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    const upperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.35, 2.22, -1.3),
      new THREE.Vector3(0.34, 1.98, -0.96),
      new THREE.Vector3(0.33, 1.66, -0.68)
    ]);
    const lowerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.33, 1.68, -0.68),
      new THREE.Vector3(0.3, 1.44, -0.22),
      new THREE.Vector3(0.28, WATER_Y - 0.01, 0.16)
    ]);
    [upperCurve, lowerCurve].forEach((curve, idx) => {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(idx === 0 ? 0.48 : 0.62, curve.getLength() + 0.06, 6, 12),
        cascadeMat
      );
      const pts = curve.getPoints(12);
      const posAttr = plane.geometry.attributes.position;
      for (let row = 0; row <= 12; row++) {
        const pt = pts[row];
        for (let col = 0; col <= 6; col++) {
          const idxV = row * 7 + col;
          const uOff = (col / 6 - 0.5) * (idx === 0 ? 0.44 : 0.6);
          posAttr.setXYZ(idxV, pt.x + uOff, pt.y, pt.z);
        }
      }
      plane.geometry.computeVertexNormals();
      this.scene.add(plane);
    });

    this.splashFoam = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.42, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf4fffd,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.splashFoam.rotation.x = -Math.PI / 2;
    this.splashFoam.position.set(0.26, WATER_Y + 0.012, 0.18);
    this.scene.add(this.splashFoam);
  }

  _initGlassEnclosure() {
    // 1. Misty backlit forest back glass panel
    const backTex = createBackdropForestTexture();
    const backPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK_HALF_W * 2, TANK_H),
      new THREE.MeshBasicMaterial({ map: backTex })
    );
    backPanel.position.set(0, TANK_H * 0.5, Z_BACK);
    this.scene.add(backPanel);

    // 2. Left & right receding glass side walls with condensation droplets
    const condTex = createCondensationTexture();
    const sideGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xaee3d8,
      map: condTex,
      transparent: true,
      opacity: 0.24,
      roughness: 0.18,
      reflectivity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const depth = Z_FRONT - Z_BACK;
    const zMid = (Z_FRONT + Z_BACK) * 0.5;

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, TANK_H), sideGlassMat);
    leftWall.position.set(-TANK_HALF_W, TANK_H * 0.5, zMid);
    leftWall.rotation.y = Math.PI / 2;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, TANK_H), sideGlassMat);
    rightWall.position.set(TANK_HALF_W, TANK_H * 0.5, zMid);
    rightWall.rotation.y = -Math.PI / 2;
    this.scene.add(rightWall);

    // 3. Subtle top glass canopy reflection shimmer
    const topGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(TANK_HALF_W * 2, depth),
      new THREE.MeshBasicMaterial({
        color: 0xdff4e8,
        transparent: true,
        opacity: 0.055,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    topGlass.rotation.x = Math.PI / 2;
    topGlass.position.set(0, TANK_H - 0.01, zMid);
    this.scene.add(topGlass);

    // 4. Sea-green beveled rimless glass edge bars framing the rectangular tank
    const edgeMat = new THREE.MeshBasicMaterial({
      color: 0xa7e3d5,
      transparent: true,
      opacity: 0.72
    });
    const highlightMat = new THREE.MeshBasicMaterial({
      color: 0xe2fcf6,
      transparent: true,
      opacity: 0.45
    });
    const barThick = 0.045;
    const wFull = TANK_HALF_W * 2 + barThick;
    const hFull = TANK_H + barThick;

    const addBar = (sx, sy, sz, px, py, pz, mat = edgeMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      m.position.set(px, py, pz);
      this.scene.add(m);
    };

    // Front glass perimeter
    addBar(wFull, barThick, barThick, 0, TANK_H, Z_FRONT, highlightMat);
    addBar(wFull, barThick, barThick, 0, 0.015, Z_FRONT, edgeMat);
    addBar(barThick, hFull, barThick, -TANK_HALF_W, TANK_H * 0.5, Z_FRONT, edgeMat);
    addBar(barThick, hFull, barThick, TANK_HALF_W, TANK_H * 0.5, Z_FRONT, edgeMat);

    // Back glass corner joints & horizontal edge
    addBar(wFull, 0.03, 0.03, 0, TANK_H, Z_BACK, highlightMat);
    addBar(0.03, hFull, 0.03, -TANK_HALF_W, TANK_H * 0.5, Z_BACK, highlightMat);
    addBar(0.03, hFull, 0.03, TANK_HALF_W, TANK_H * 0.5, Z_BACK, highlightMat);

    // Receding top & bottom corner edges
    addBar(0.035, 0.035, depth, -TANK_HALF_W, TANK_H, zMid, highlightMat);
    addBar(0.035, 0.035, depth, TANK_HALF_W, TANK_H, zMid, highlightMat);
    addBar(0.035, 0.035, depth, -TANK_HALF_W, 0.015, zMid, edgeMat);
    addBar(0.035, 0.035, depth, TANK_HALF_W, 0.015, zMid, edgeMat);
  }

  _initHardscapeAndFlora() {
    const barkTex = createBarkTexture();
    const barkMat = new THREE.MeshStandardMaterial({
      map: barkTex,
      roughness: 0.9,
      metalness: 0.02
    });
    const mossCapMat = new THREE.MeshStandardMaterial({
      color: 0x5c9b2e,
      emissive: 0x18380a,
      emissiveIntensity: 0.38,
      roughness: 0.85
    });
    const darkMossMat = new THREE.MeshStandardMaterial({
      color: 0x3b7620,
      emissive: 0x102806,
      emissiveIntensity: 0.35,
      roughness: 0.88
    });

    // 1. Arched mossy driftwood bridge spanning over the waterfall stream
    const bridgeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.15, 1.62, -0.45),
      new THREE.Vector3(-0.75, 2.2, -0.68),
      new THREE.Vector3(0.55, 2.52, -0.75),
      new THREE.Vector3(1.65, 2.15, -0.7),
      new THREE.Vector3(2.65, 1.68, -0.62)
    ]);
    const bridgeMesh = new THREE.Mesh(
      new THREE.TubeGeometry(bridgeCurve, 28, 0.21, 10, false),
      barkMat
    );
    bridgeMesh.castShadow = true;
    bridgeMesh.receiveShadow = true;
    this.scene.add(bridgeMesh);

    // Gnarled side stubs & moss cushions on the arched driftwood
    [0.14, 0.28, 0.42, 0.56, 0.72, 0.86].forEach((t, idx) => {
      const pt = bridgeCurve.getPoint(t);
      const cushion = new THREE.Mesh(
        new THREE.SphereGeometry(0.16 + (idx % 2) * 0.05, 10, 8),
        idx % 2 === 0 ? mossCapMat : darkMossMat
      );
      cushion.scale.set(1.4, 0.55, 1.0);
      cushion.position.set(pt.x, pt.y + 0.15, pt.z);
      cushion.castShadow = true;
      this.scene.add(cushion);
    });

    const snags = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.05, 2.42, -0.72),
        new THREE.Vector3(-0.35, 2.86, -0.82),
        new THREE.Vector3(-0.68, 3.12, -0.9)
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.02, 2.42, -0.74),
        new THREE.Vector3(1.38, 2.88, -0.85),
        new THREE.Vector3(1.65, 3.08, -0.95)
      ])
    ];
    snags.forEach((sc) => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(sc, 10, 0.09, 7, false), barkMat);
      m.castShadow = true;
      this.scene.add(m);
    });

    // 2. Left & Right gnarled mossy tree trunks rising to top frame
    const buildTreeTrunk = (curves, rootPositions) => {
      curves.forEach(({ pts, r }) => {
        const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
        const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, r, 10, false), barkMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);

        // Lush moss cushions along upper trunk/limb surfaces
        for (let k = 0; k < 5; k++) {
          const t = 0.18 + k * 0.16;
          const pt = curve.getPoint(t);
          const puff = new THREE.Mesh(
            new THREE.DodecahedronGeometry(r * 0.85, 1),
            k % 2 === 0 ? mossCapMat : darkMossMat
          );
          puff.scale.set(1.25, 0.68, 1.1);
          puff.position.set(pt.x, pt.y + r * 0.55, pt.z);
          this.scene.add(puff);
        }
      });

      rootPositions.forEach(([rx, rz, len, rotY]) => {
        const gy = sampleGroundY(rx, rz);
        const rootCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(rx, gy + 0.35, rz),
          new THREE.Vector3(rx + Math.sin(rotY) * len * 0.5, gy + 0.1, rz + Math.cos(rotY) * len * 0.5),
          new THREE.Vector3(rx + Math.sin(rotY) * len, sampleGroundY(rx + Math.sin(rotY) * len, rz + Math.cos(rotY) * len) - 0.05, rz + Math.cos(rotY) * len)
        ]);
        const root = new THREE.Mesh(new THREE.TubeGeometry(rootCurve, 10, 0.13, 8, false), barkMat);
        root.castShadow = true;
        this.scene.add(root);
      });
    };

    buildTreeTrunk(
      [
        {
          r: 0.34,
          pts: [
            [-3.75, 1.45, -1.6],
            [-3.45, 2.8, -1.5],
            [-3.0, 4.35, -1.42],
            [-3.22, 6.08, -1.38]
          ]
        },
        {
          r: 0.17,
          pts: [
            [-3.18, 3.65, -1.45],
            [-2.25, 4.45, -1.32],
            [-1.35, 5.05, -1.25]
          ]
        },
        {
          r: 0.13,
          pts: [
            [-3.55, 2.95, -1.52],
            [-4.25, 3.75, -1.45],
            [-4.75, 4.6, -1.4]
          ]
        }
      ],
      [
        [-3.75, -1.6, 0.85, 0.4],
        [-3.75, -1.6, 0.9, 1.35],
        [-3.75, -1.6, 0.78, -0.7]
      ]
    );

    buildTreeTrunk(
      [
        {
          r: 0.38,
          pts: [
            [3.6, 1.55, -1.35],
            [3.42, 3.1, -1.32],
            [3.3, 4.65, -1.25],
            [3.38, 6.08, -1.22]
          ]
        },
        {
          r: 0.18,
          pts: [
            [3.35, 3.9, -1.3],
            [2.25, 4.42, -1.28],
            [1.15, 4.92, -1.26]
          ]
        }
      ],
      [
        [3.6, -1.35, 0.92, -0.5],
        [3.6, -1.35, 0.85, -1.4],
        [3.6, -1.35, 0.8, 0.65]
      ]
    );

    // Hanging moss garlands draping from upper branches
    [
      [-2.35, 4.32, -1.3],
      [-1.88, 4.68, -1.26],
      [1.82, 4.55, -1.26],
      [2.45, 4.22, -1.3]
    ].forEach(([hx, hy, hz], idx) => {
      for (let d = 0; d < 4; d++) {
        const drape = new THREE.Mesh(
          new THREE.ConeGeometry(0.055, 0.45 + (d % 2) * 0.25, 5),
          idx % 2 === 0 ? mossCapMat : darkMossMat
        );
        drape.rotation.x = Math.PI;
        drape.position.set(hx + (d - 1.5) * 0.11, hy - 0.24, hz);
        this.scene.add(drape);
      }
    });

    // 3. Mossy stone hides / caves + shoreline boulders
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x626863, roughness: 0.8 });
    const caveDarkMat = new THREE.MeshBasicMaterial({ color: 0x101310 });
    const buildStoneHide = (cx, cz, scale = 1.0, yaw = 0) => {
      const g = new THREE.Group();
      const gy = sampleGroundY(cx, cz);
      g.position.set(cx, gy, cz);
      g.rotation.y = yaw;
      g.scale.setScalar(scale);

      const leftPillar = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 1), rockMat);
      leftPillar.scale.set(0.85, 0.72, 0.95);
      leftPillar.position.set(-0.28, 0.16, 0);
      leftPillar.castShadow = true;
      leftPillar.receiveShadow = true;

      const rightPillar = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 1), rockMat);
      rightPillar.scale.set(0.85, 0.7, 0.95);
      rightPillar.position.set(0.28, 0.15, 0);
      rightPillar.castShadow = true;
      rightPillar.receiveShadow = true;

      const capSlab = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 1), rockMat);
      capSlab.scale.set(1.38, 0.34, 1.02);
      capSlab.position.set(0, 0.36, -0.02);
      capSlab.castShadow = true;
      capSlab.receiveShadow = true;

      const mossTop = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 1), mossCapMat);
      mossTop.scale.set(1.35, 0.22, 0.92);
      mossTop.position.set(-0.04, 0.47, 0);

      const shadowMouth = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), caveDarkMat);
      shadowMouth.scale.set(1.1, 0.72, 0.75);
      shadowMouth.position.set(0, 0.13, 0.04);

      g.add(leftPillar, rightPillar, capSlab, mossTop, shadowMouth);
      this.scene.add(g);
    };

    buildStoneHide(-3.35, 0.42, 0.95, 0.24);
    buildStoneHide(2.35, 0.12, 1.08, -0.28);

    // Shoreline mossy stones framing the pond edge
    [
      [-1.78, 1.38, 0.22],
      [-1.22, 0.78, 0.24],
      [-0.75, 0.42, 0.21],
      [1.22, 0.46, 0.25],
      [1.72, 1.15, 0.24],
      [1.92, 1.65, 0.2]
    ].forEach(([sx, sz, sr], idx) => {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(sr, 1), rockMat);
      const gy = sampleGroundY(sx, sz);
      rock.scale.set(1.35, 0.62, 1.0);
      rock.position.set(sx, gy + sr * 0.22, sz);
      rock.rotation.y = idx * 1.3;
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.scene.add(rock);

      const moss = new THREE.Mesh(new THREE.SphereGeometry(sr * 0.75, 8, 6), darkMossMat);
      moss.scale.set(1.15, 0.34, 0.88);
      moss.position.set(sx, gy + sr * 0.48, sz);
      this.scene.add(moss);
    });

    // 4. Lush botanical flora: Ferns, Broad tropical foliage, Fittonia, Ivy, Mushrooms
    const foliageMats = [
      new THREE.MeshStandardMaterial({
        color: 0x3b8f28,
        emissive: 0x12380b,
        emissiveIntensity: 0.48,
        roughness: 0.38,
        side: THREE.DoubleSide
      }),
      new THREE.MeshStandardMaterial({
        color: 0x56ab34,
        emissive: 0x1a470e,
        emissiveIntensity: 0.48,
        roughness: 0.34,
        side: THREE.DoubleSide
      }),
      new THREE.MeshStandardMaterial({
        color: 0x297221,
        emissive: 0x0d2d09,
        emissiveIntensity: 0.46,
        roughness: 0.42,
        side: THREE.DoubleSide
      })
    ];

    const broadLeafGeo = createCurvedLeafGeometry(0.54, 0.24);
    const pinnaGeo = createCurvedLeafGeometry(0.24, 0.055);
    const smallLeafGeo = createCurvedLeafGeometry(0.26, 0.13);

    const buildFernCluster = (fx, fz, scale = 1.0, frondCount = 6) => {
      const cluster = new THREE.Group();
      const gy = sampleGroundY(fx, fz);
      cluster.position.set(fx, gy - 0.02, fz);

      for (let f = 0; f < frondCount; f++) {
        const frond = new THREE.Group();
        frond.rotation.y = (f * Math.PI * 2) / frondCount + (f % 2) * 0.2;
        frond.rotation.x = -0.38 - (f % 3) * 0.14;

        const mat = foliageMats[f % foliageMats.length];
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.016, 1.35 * scale, 5),
          mat
        );
        stem.rotation.x = Math.PI * 0.5;
        stem.position.z = 0.67 * scale;
        frond.add(stem);

        for (let p = 0; p < 7; p++) {
          const t = (p + 1) / 8;
          const pScale = scale * (1.05 - Math.abs(t - 0.38) * 0.9);
          for (const side of [-1, 1]) {
            const leaflet = new THREE.Mesh(pinnaGeo, mat);
            leaflet.position.set(side * 0.012, 0, t * 1.28 * scale);
            leaflet.rotation.y = side * 1.08;
            leaflet.scale.setScalar(Math.max(0.35, pScale));
            leaflet.castShadow = true;
            frond.add(leaflet);
          }
        }
        cluster.add(frond);
      }

      this.scene.add(cluster);
      this.swayPlants.push({ group: cluster, phase: fx * 1.3 + fz, amp: 0.024 });
    };

    buildFernCluster(-1.82, -1.75, 1.15, 7);
    buildFernCluster(-4.15, -0.55, 0.95, 6);
    buildFernCluster(4.15, -0.35, 1.12, 7);
    buildFernCluster(1.25, -2.15, 1.05, 6);

    const buildBroadCluster = (bx, bz, scale = 1.0, count = 6) => {
      const cluster = new THREE.Group();
      const gy = sampleGroundY(bx, bz);
      cluster.position.set(bx, gy - 0.02, bz);
      const mat = foliageMats[Math.abs(Math.round(bx)) % foliageMats.length];

      for (let i = 0; i < count; i++) {
        const stemH = (0.28 + (i % 3) * 0.14) * scale;
        const yaw = (i * Math.PI * 2) / count + bx * 0.4;
        const leafGroup = new THREE.Group();
        leafGroup.rotation.y = yaw;

        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.016, stemH, 5), mat);
        stem.position.set(0, stemH * 0.48, 0.06);
        stem.rotation.x = 0.28;
        leafGroup.add(stem);

        const leaf = new THREE.Mesh(broadLeafGeo, mat);
        leaf.position.set(0, stemH * 0.9, 0.12);
        leaf.rotation.x = -0.15;
        leaf.scale.setScalar(scale * (0.78 + (i % 2) * 0.22));
        leaf.castShadow = true;
        leaf.receiveShadow = true;
        leafGroup.add(leaf);
        cluster.add(leafGroup);
      }

      this.scene.add(cluster);
      this.swayPlants.push({ group: cluster, phase: bx * 0.9 + bz, amp: 0.018 });
    };

    buildBroadCluster(-4.28, 0.95, 1.12, 7);
    buildBroadCluster(-4.18, 1.88, 0.72, 5);
    buildBroadCluster(4.18, 1.85, 0.76, 5);
    buildBroadCluster(-2.55, -0.75, 0.82, 5);

    // Pink-veined Nerve Plants (Fittonia) with subtle warm foliage emissive lift
    const fittoniaTex = createFittoniaLeafTexture();
    const fittoniaMat = new THREE.MeshStandardMaterial({
      map: fittoniaTex,
      emissive: 0x1a3816,
      emissiveIntensity: 0.55,
      roughness: 0.42,
      side: THREE.DoubleSide
    });
    const buildFittonia = (fx, fz, sc = 1.0) => {
      const g = new THREE.Group();
      const gy = sampleGroundY(fx, fz);
      g.position.set(fx, gy, fz);
      for (let i = 0; i < 9; i++) {
        const leaf = new THREE.Mesh(smallLeafGeo, fittoniaMat);
        leaf.rotation.y = (i * Math.PI * 2) / 9;
        leaf.rotation.x = -0.35 - (i % 2) * 0.18;
        leaf.position.y = 0.08 + (i % 3) * 0.04;
        leaf.scale.setScalar(sc * (0.85 + (i % 2) * 0.2));
        leaf.castShadow = true;
        g.add(leaf);
      }
      this.scene.add(g);
    };
    buildFittonia(-2.1, 0.65, 1.08);
    buildFittonia(4.42, 1.05, 0.95);

    // Climbing ivy leaves along the right tree trunk
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const ivy = new THREE.Mesh(smallLeafGeo, foliageMats[i % 2]);
      const angle = i * 1.45;
      ivy.position.set(
        3.5 + Math.sin(angle) * 0.38,
        1.95 + t * 3.55,
        -1.3 + Math.cos(angle) * 0.34
      );
      ivy.rotation.y = angle;
      ivy.rotation.x = 0.35;
      ivy.scale.setScalar(0.85);
      ivy.castShadow = true;
      this.scene.add(ivy);
    }

    // Woodland mushroom clusters (flora/fungi only)
    const stemMat = new THREE.MeshStandardMaterial({ color: 0xefe3cb, roughness: 0.7 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xb97c46, roughness: 0.55 });
    const addMushroom = (mx, mz, h, r, tiltZ = 0) => {
      const mGroup = new THREE.Group();
      const gy = sampleGroundY(mx, mz);
      mGroup.position.set(mx, gy, mz);
      mGroup.rotation.z = tiltZ;

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.24, r * 0.32, h, 8), stemMat);
      stem.position.y = h * 0.5;
      stem.castShadow = true;

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        capMat
      );
      cap.scale.set(1.1, 0.68, 1.1);
      cap.position.y = h * 0.96;
      cap.castShadow = true;

      mGroup.add(stem, cap);
      this.scene.add(mGroup);
    };

    addMushroom(2.58, 0.94, 0.2, 0.11, 0.08);
    addMushroom(2.74, 1.02, 0.14, 0.078, -0.1);
    addMushroom(2.44, 1.06, 0.11, 0.065, 0.05);
    addMushroom(-2.55, 1.18, 0.13, 0.072, -0.06);
    addMushroom(-2.68, 1.12, 0.09, 0.052, 0.12);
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
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    const dist = this._computeFrontCameraDistance(aspect);
    this.controls.maxDistance = Math.max(12.2, dist + 3.2);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }

  setDofEnabled(enabled) {
    this.dofEnabled = Boolean(enabled);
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
      if (!walkZone.isWalkable(sx, sz)) {
        const fallback = sx < 0 ? { x: -3.15, z: 1.55 } : { x: 3.15, z: 1.52 };
        sx = fallback.x;
        sz = fallback.z;
      }

      const rig = createArthropodRig(meta, {
        x: sx,
        z: sz,
        rotationY: Number(spec.rotationY) || 0,
        sampleGroundY,
        walkZone,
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
    this.actors.forEach((actor) => allRigs.push(actor.rig));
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

    if (this.waterTex) {
      this.waterTex.offset.x = Math.sin(elapsed * 0.2) * 0.04;
      this.waterTex.offset.y += dt * 0.035;
    }
    if (this.waterfallTex) {
      this.waterfallTex.offset.y -= dt * 1.45;
    }
    if (this.splashFoam) {
      const pulse = 0.85 + Math.sin(elapsed * 4.5) * 0.15;
      this.splashFoam.scale.setScalar(pulse);
    }
    this.swayPlants.forEach((p) => {
      p.group.rotation.z = Math.sin(elapsed * 1.2 + p.phase) * p.amp;
    });

    this._updateActors(dt, elapsed);
    this.controls.update();

    if (this.dofEnabled) {
      const focusDist = this.camera.position.distanceTo(this.controls.target);
      this.bokehPass.uniforms['focus'].value = focusDist;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
