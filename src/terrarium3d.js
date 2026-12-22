import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createArthropodRig, setRigDragPosition } from './arthropodRig.js';

const DEFAULT_SCENARIO = {
  id: 'woodland-pond',
  name: 'Woodland Spring Vivarium',
  aspect: 1.777778,
  camera: {
    fov: 34,
    y: 2.2,
    baseZ: 10.6,
    minDistance: 3.0,
    maxDistance: 12.2
  },
  floor: {
    frontZ: 2.02,
    backZ: -1.35,
    frontY: 0.78,
    backY: 1.72,
    halfWidth: 4.55,
    walkMinX: -4.15,
    walkMaxX: 4.15,
    walkMinZ: -1.16,
    walkMaxZ: 1.44,
    shadowOpacity: 0.34,
    shadowColor: '#26190d'
  },
  lighting: {
    hemiSky: '#fff7e2',
    hemiGround: '#6a7542',
    hemiIntensity: 0.88,
    sunColor: '#fff1d6',
    sunIntensity: 2.15,
    sunPos: [2.8, 7.6, 4.4],
    rimColor: '#f2fae8',
    rimIntensity: 0.95,
    rimPos: [-2.8, 4.4, -3.5],
    exposure: 1.08
  },
  layers: [],
  water: { cx: -3.28, cz: 1.44, rx: 1.66, rz: 0.72, shimmerOpacity: 0.42 },
  obstacles: [],
  walkablePolygon: [
    [-0.14, -0.70],
    [0.90, -0.70],
    [1.06, -0.45],
    [1.12, 0.04],
    [1.56, 0.34],
    [2.34, 0.48],
    [3.04, 0.56],
    [3.16, 0.74],
    [2.88, 1.06],
    [2.64, 1.50],
    [1.65, 1.58],
    [0.30, 1.58],
    [-0.65, 1.50],
    [-1.18, 1.38],
    [-1.44, 0.92],
    [-1.66, 0.64],
    [-1.38, 0.38],
    [-0.64, 0.26],
    [-0.24, -0.22]
  ],
  perchZones: [
    { id: 'left-stump', min: [-3.4, 1.3, -0.88], max: [-0.36, 3.85, -0.25] },
    { id: 'right-rock', min: [0.85, 1.38, -0.82], max: [3.51, 2.95, -0.22] },
    { id: 'center-driftwood', min: [-0.8, 2.58, -1.85], max: [1.99, 4.45, -1.25] }
  ],
  air: {
    minX: -4.05,
    maxX: 4.05,
    minZ: -1.45,
    maxZ: 1.75,
    maxY: 4.45,
    waypointMinY: 2.55,
    waypointMaxY: 4.15
  }
};

function pointInPolygon(x, z, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function nearestPolygonEdgeInfo(x, z, poly) {
  let bestD2 = Infinity;
  let bestPx = x;
  let bestPz = z;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const ax = poly[i][0];
    const az = poly[i][1];
    const bx = poly[(i + 1) % n][0];
    const bz = poly[(i + 1) % n][1];
    const abx = bx - ax;
    const abz = bz - az;
    const len2 = abx * abx + abz * abz;
    const t = len2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / len2));
    const px = ax + abx * t;
    const pz = az + abz * t;
    const dx = x - px;
    const dz = z - pz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestPx = px;
      bestPz = pz;
    }
  }
  const dist = Math.sqrt(bestD2);
  const inside = pointInPolygon(x, z, poly);
  let nx = 0;
  let nz = 0;
  if (dist > 1e-6) {
    // Winding-independent inward normal:
    // if inside, push away from closest edge; if outside, push back toward closest edge.
    const sign = inside ? 1 : -1;
    nx = ((x - bestPx) / dist) * sign;
    nz = ((z - bestPz) / dist) * sign;
  }
  return { inside, dist, px: bestPx, pz: bestPz, nx, nz };
}

function computePolygonBounds(poly) {
  if (!poly || !poly.length) {
    return { minX: -4.15, maxX: 4.15, minZ: -1.16, maxZ: 1.44 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const px = poly[i][0];
    const pz = poly[i][1];
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (pz < minZ) minZ = pz;
    if (pz > maxZ) maxZ = pz;
  }
  return { minX, maxX, minZ, maxZ };
}

function buildTerrariumEnvironmentMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const domeGeo = new THREE.SphereGeometry(10, 24, 16);
  const pos = domeGeo.attributes.position;
  const colors = [];
  const cTop = new THREE.Color(0xfff5dc);
  const cSky = new THREE.Color(0xe7e9d4);
  const cLeaf = new THREE.Color(0x5d8838);
  const cEarth = new THREE.Color(0x543a24);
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
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.9, 2.75, 2.2) })
  );
  sunDisc.position.set(2.8, 7.6, 4.2);
  envScene.add(sunDisc);

  const rt = pmrem.fromScene(envScene, 0.04);
  domeGeo.dispose();
  domeMat.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Google Flow–First 2.5D/3D Layered Stage Engine.
 * Loads a scenario manifest (`public/scenarios/<id>/scenario.json`) containing
 * full-canvas 16:9 Flow extracted PNG layers, projects them at true 3D depth so
 * articulated 3D bugs walk behind/in front of props, casts real soft directional
 * shadows onto an invisible sloped shadow-catcher floor, and adds live water
 * shimmer, wind sway, dust motes, butterfly perching, and cursor-locked dragging.
 */
export class TerrariumScene {
  constructor(container, { onSelectSpecimen, onMoveSpecimen, scenarioUrl = '/scenarios/woodland-pond/scenario.json' }) {
    this.container = container;
    this.onSelectSpecimen = onSelectSpecimen;
    this.onMoveSpecimen = onMoveSpecimen || null;
    this.scenarioUrl = scenarioUrl;

    this.scenario = JSON.parse(JSON.stringify(DEFAULT_SCENARIO));
    this.actors = new Map();
    this.selectedInstanceId = null;
    this.selectedFaceYaw = null;
    this.hoveredInstanceId = null;

    this.stageGroup = new THREE.Group();
    this.layerMeshes = [];
    this.swayMaterials = [];
    this.waterShaderMat = null;
    this.waterShimmerMesh = null;
    this.groundMesh = null;
    this.dropRingMesh = null;
    this.propProxyMeshes = [];
    this.airVolumes = [];
    this.perchableProps = [];
    this.obstacles = (this.scenario.obstacles || []).map((o) => ({ ...o }));
    this.walkablePolygon = Array.isArray(this.scenario.walkablePolygon)
      ? this.scenario.walkablePolygon.map(([x, z]) => [x, z])
      : [];
    this.walkBounds = computePolygonBounds(this.walkablePolygon);

    this.pressCandidate = null;
    this.pressHoldTimer = null;
    this.dragState = null;
    this.liftOffsets = new Map();
    this.fallingActors = new Map();

    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.defaultCameraPos = new THREE.Vector3();
    this.defaultTarget = new THREE.Vector3(0, this.scenario.camera.y, 0);
    this.cameraTween = null;
    this.isTabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.rafId = null;

    this.raycaster = new THREE.Raycaster();
    this.airRaycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.clock = new THREE.Clock();

    this.sampleGroundY = (x, z) => this._sampleScenarioGroundY(x, z);
    this._initZones();
    this._initScene();
    this._initLightingAndMotes();
    this._buildStageGeometry();
    this._initEvents();
    this._animate();

    this.loadScenario(this.scenarioUrl).catch((err) => {
      console.warn('Could not load Flow scenario manifest:', err);
    });
  }

  _sampleScenarioGroundY(x, z) {
    const fl = this.scenario.floor;
    const t = THREE.MathUtils.clamp((fl.frontZ - z) / (fl.frontZ - fl.backZ), 0, 1);
    const baseY = THREE.MathUtils.lerp(fl.frontY, fl.backY, t);
    const micro = Math.sin(x * 0.9) * 0.012 + Math.cos(z * 1.1) * 0.008;
    return baseY + micro;
  }

  _initZones() {
    this.walkZone = {
      clearanceScore: (x, z, pad = 0) => {
        const poly = this.walkablePolygon;
        let minClear;
        if (poly && poly.length >= 3) {
          const info = nearestPolygonEdgeInfo(x, z, poly);
          const signed = info.inside ? info.dist - pad : -(info.dist + pad);
          minClear = 1.0 + signed;
        } else {
          const fl = this.scenario.floor;
          const minX = fl.walkMinX + pad;
          const maxX = fl.walkMaxX - pad;
          const minZ = fl.walkMinZ + pad * 0.5;
          const maxZ = fl.walkMaxZ - pad * 0.5;
          minClear = Math.min(x - minX + 1.0, maxX - x + 1.0, z - minZ + 1.0, maxZ - z + 1.0);
          if (x < minX || x > maxX || z < minZ || z > maxZ) {
            const wallPen = Math.max(minX - x, x - maxX, minZ - z, z - maxZ, 0);
            minClear = Math.min(minClear, 1.0 - wallPen);
          }
        }
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          const ell = Math.hypot((x - o.cx) / (o.rx + pad), (z - o.cz) / (o.rz + pad));
          if (ell < minClear) minClear = ell;
        }
        return minClear;
      },
      isWalkable: (x, z, pad = 0) => {
        const poly = this.walkablePolygon;
        if (poly && poly.length >= 3) {
          const info = nearestPolygonEdgeInfo(x, z, poly);
          if (!info.inside || info.dist < pad) return false;
        } else {
          const fl = this.scenario.floor;
          if (
            x < fl.walkMinX + pad ||
            x > fl.walkMaxX - pad ||
            z < fl.walkMinZ + pad * 0.5 ||
            z > fl.walkMaxZ - pad * 0.5
          ) {
            return false;
          }
        }
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          if (Math.hypot((x - o.cx) / (o.rx + pad), (z - o.cz) / (o.rz + pad)) < 1.0) return false;
        }
        return true;
      },
      pickSafeTarget: (currX = 0, currZ = 0.85, pad = 0) => {
        const hasPoly = this.walkablePolygon && this.walkablePolygon.length >= 3;
        const fl = this.scenario.floor;
        const b = hasPoly
          ? this.walkBounds
          : { minX: fl.walkMinX, maxX: fl.walkMaxX, minZ: fl.walkMinZ, maxZ: fl.walkMaxZ };
        const loX = b.minX + pad;
        const hiX = b.maxX - pad;
        const loZ = b.minZ + (hasPoly ? pad : pad * 0.5);
        const hiZ = b.maxZ - (hasPoly ? pad : pad * 0.5);
        for (let attempt = 0; attempt < 72; attempt++) {
          const tx = THREE.MathUtils.lerp(loX, hiX, Math.random());
          const tz = THREE.MathUtils.lerp(loZ, hiZ, Math.random());
          if (!this.walkZone.isWalkable(tx, tz, pad)) continue;
          if (attempt < 36 && Math.hypot(tx - currX, tz - currZ) < 0.68) continue;
          let lineClear = true;
          for (const frac of [0.22, 0.48, 0.72, 0.9]) {
            const mx = THREE.MathUtils.lerp(currX, tx, frac);
            const mz = THREE.MathUtils.lerp(currZ, tz, frac);
            const stepPad = frac < 0.35 ? Math.max(0.08, pad * 0.65) : Math.max(0.1, pad * 0.85);
            if (!this.walkZone.isWalkable(mx, mz, stepPad)) {
              lineClear = false;
              break;
            }
          }
          if (lineClear) return { x: tx, z: tz };
        }
        return { x: 0.25, z: 0.95 };
      },
      waterRepulsion: (x, z) => {
        let rx = 0;
        let rz = 0;
        const poly = this.walkablePolygon;
        if (poly && poly.length >= 3) {
          const info = nearestPolygonEdgeInfo(x, z, poly);
          const margin = 0.38;
          if (!info.inside) {
            const push = Math.min(2.8, 0.9 + info.dist * 2.2);
            rx += info.nx * push;
            rz += info.nz * push;
          } else if (info.dist < margin) {
            const push = ((margin - info.dist) / margin) * 1.35;
            rx += info.nx * push;
            rz += info.nz * push;
          }
        } else {
          const fl = this.scenario.floor;
          if (x > fl.walkMaxX - 0.3) rx -= (x - (fl.walkMaxX - 0.3)) * 1.5;
          if (x < fl.walkMinX + 0.3) rx += (fl.walkMinX + 0.3 - x) * 1.5;
          if (z > fl.walkMaxZ - 0.22) rz -= (z - (fl.walkMaxZ - 0.22)) * 1.5;
          if (z < fl.walkMinZ + 0.22) rz += (fl.walkMinZ + 0.22 - z) * 1.5;
        }
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          const ox = x - o.cx;
          const oz = z - o.cz;
          const ell = Math.hypot(ox / (o.rx + 0.28), oz / (o.rz + 0.28));
          if (ell < 1.0) {
            const d = Math.hypot(ox, oz) || 0.01;
            const push = (1.0 - ell) * 1.1;
            rx += (ox / d) * push;
            rz += (oz / d) * push;
          }
        }
        return { x: rx, z: rz };
      },
      findNearestWalkable: (x, z, fallbackX = 0.25, fallbackZ = 0.95, pad = 0) => {
        if (this.walkZone.isWalkable(x, z, pad)) return { x, z };
        const poly = this.walkablePolygon;
        if (poly && poly.length >= 3) {
          const info = nearestPolygonEdgeInfo(x, z, poly);
          // Try projecting inward past the nearest polygon edge first
          for (const extra of [pad + 0.04, pad + 0.14, pad + 0.28, pad + 0.45]) {
            const px = info.px + info.nx * extra;
            const pz = info.pz + info.nz * extra;
            if (this.walkZone.isWalkable(px, pz, pad)) return { x: px, z: pz };
          }
          // Radial search around projected edge point
          const cx = info.px;
          const cz = info.pz;
          for (let r = 0.14; r <= 3.2; r += 0.14) {
            for (let i = 0; i < 24; i++) {
              const ang = (i / 24) * Math.PI * 2;
              const tx = cx + Math.cos(ang) * r;
              const tz = cz + Math.sin(ang) * r;
              if (this.walkZone.isWalkable(tx, tz, pad)) return { x: tx, z: tz };
            }
          }
          if (this.walkZone.isWalkable(fallbackX, fallbackZ, pad)) return { x: fallbackX, z: fallbackZ };
          return { x: 0.25, z: 0.95 };
        }
        const fl = this.scenario.floor;
        const minX = fl.walkMinX + pad;
        const maxX = fl.walkMaxX - pad;
        const minZ = fl.walkMinZ + pad * 0.5;
        const maxZ = fl.walkMaxZ - pad * 0.5;
        const cx = THREE.MathUtils.clamp(x, minX, maxX);
        const cz = THREE.MathUtils.clamp(z, minZ, maxZ);
        if (this.walkZone.isWalkable(cx, cz, pad)) return { x: cx, z: cz };
        for (let r = 0.16; r <= 2.8; r += 0.16) {
          for (let i = 0; i < 20; i++) {
            const ang = (i / 20) * Math.PI * 2;
            const tx = cx + Math.cos(ang) * r;
            const tz = cz + Math.sin(ang) * r;
            if (
              tx >= minX &&
              tx <= maxX &&
              tz >= minZ &&
              tz <= maxZ &&
              this.walkZone.isWalkable(tx, tz, pad)
            ) {
              return { x: tx, z: tz };
            }
          }
        }
        return { x: fallbackX, z: fallbackZ };
      }
    };

    const airNormalMat = new THREE.Matrix3();
    this.airZone = {
      isPointClear: (x, y, z, margin = 0.24) => {
        const air = this.scenario.air;
        if (x < air.minX || x > air.maxX || z < air.minZ || z > air.maxZ || y > air.maxY) return false;
        const floorY = this.sampleGroundY(x, z);
        if (y < floorY + 0.35) return false;
        for (let i = 0; i < this.airVolumes.length; i++) {
          const v = this.airVolumes[i];
          const m = margin + (v.pad || 0);
          if (
            x >= v.box.min.x - m &&
            x <= v.box.max.x + m &&
            y >= v.box.min.y - m &&
            y <= v.box.max.y + m &&
            z >= v.box.min.z - m &&
            z <= v.box.max.z + m
          ) {
            return false;
          }
        }
        return true;
      },
      avoidancePush: (pos, margin = 0.36) => {
        const air = this.scenario.air;
        let px = 0;
        let py = 0;
        let pz = 0;
        for (let i = 0; i < this.airVolumes.length; i++) {
          const v = this.airVolumes[i];
          const m = margin + (v.pad || 0);
          const minX = v.box.min.x - m;
          const maxX = v.box.max.x + m;
          const minY = v.box.min.y - m;
          const maxY = v.box.max.y + m;
          const minZ = v.box.min.z - m;
          const maxZ = v.box.max.z + m;
          if (
            pos.x > minX && pos.x < maxX &&
            pos.y > minY && pos.y < maxY &&
            pos.z > minZ && pos.z < maxZ
          ) {
            const dxMin = pos.x - minX;
            const dxMax = maxX - pos.x;
            const dyMax = maxY - pos.y;
            const dzMin = pos.z - minZ;
            const dzMax = maxZ - pos.z;
            const minXPen = Math.min(dxMin, dxMax);
            const minHoriz = Math.min(minXPen, dzMin, dzMax);
            if (dyMax * 0.72 <= minHoriz) {
              py += (dyMax / m) * 1.45;
            } else if (dzMax <= minXPen && dzMax <= dzMin) {
              pz += (dzMax / m) * 1.45;
            } else if (minXPen <= dzMin) {
              px += (dxMin < dxMax ? -1 : 1) * (minXPen / m) * 1.45;
            } else {
              pz += (pos.z < (minZ + maxZ) * 0.5 ? -0.6 : 1.0) * (Math.min(dzMin, dzMax) / m) * 1.4;
            }
          }
        }
        if (pos.x > air.maxX - 0.25) px -= (pos.x - (air.maxX - 0.25)) * 1.8;
        if (pos.x < air.minX + 0.25) px += (air.minX + 0.25 - pos.x) * 1.8;
        if (pos.z > air.maxZ - 0.18) pz -= (pos.z - (air.maxZ - 0.18)) * 1.8;
        if (pos.z < air.minZ + 0.18) pz += (air.minZ + 0.18 - pos.z) * 1.8;
        if (pos.y > air.maxY - 0.18) py -= (pos.y - (air.maxY - 0.18)) * 1.6;
        return new THREE.Vector3(px, py, pz);
      },
      resolveAirPosition: (pos, margin = 0.22) => {
        const air = this.scenario.air;
        pos.x = THREE.MathUtils.clamp(pos.x, air.minX, air.maxX);
        pos.z = THREE.MathUtils.clamp(pos.z, air.minZ, air.maxZ);
        const floorY = this.sampleGroundY(pos.x, pos.z);
        pos.y = THREE.MathUtils.clamp(pos.y, floorY + 0.38, air.maxY);
        for (let i = 0; i < this.airVolumes.length; i++) {
          const v = this.airVolumes[i];
          const m = margin + (v.pad || 0);
          const minX = v.box.min.x - m;
          const maxX = v.box.max.x + m;
          const minY = v.box.min.y - m;
          const maxY = v.box.max.y + m;
          const minZ = v.box.min.z - m;
          const maxZ = v.box.max.z + m;
          if (
            pos.x > minX && pos.x < maxX &&
            pos.y > minY && pos.y < maxY &&
            pos.z > minZ && pos.z < maxZ
          ) {
            const dx = pos.x - minX < maxX - pos.x ? -(pos.x - minX) : maxX - pos.x;
            const dz = pos.z - minZ < maxZ - pos.z ? -(pos.z - minZ) : maxZ - pos.z;
            const dy = maxY - pos.y;
            if (dy * 0.72 <= Math.min(Math.abs(dx), Math.abs(dz)) && maxY <= air.maxY) {
              pos.y = maxY;
            } else if (Math.abs(dx) < Math.abs(dz)) {
              pos.x += dx;
            } else {
              pos.z += dz;
            }
          }
        }
      },
      pickAirWaypoint: (currPos) => {
        const air = this.scenario.air;
        for (let attempt = 0; attempt < 40; attempt++) {
          const tx = THREE.MathUtils.lerp(air.minX + 0.25, air.maxX - 0.25, Math.random());
          const tz = THREE.MathUtils.lerp(air.minZ + 0.2, air.maxZ - 0.2, Math.random());
          const gy = this.sampleGroundY(tx, tz);
          const ty = THREE.MathUtils.clamp(
            Math.max(gy + 1.15, THREE.MathUtils.lerp(air.waypointMinY, air.waypointMaxY, Math.random())),
            air.waypointMinY,
            air.waypointMaxY
          );
          if (!this.airZone.isPointClear(tx, ty, tz, 0.28)) continue;
          if (currPos) {
            const m1x = THREE.MathUtils.lerp(currPos.x, tx, 0.35);
            const m1y = THREE.MathUtils.lerp(currPos.y, ty, 0.35);
            const m1z = THREE.MathUtils.lerp(currPos.z, tz, 0.35);
            const m2x = THREE.MathUtils.lerp(currPos.x, tx, 0.7);
            const m2y = THREE.MathUtils.lerp(currPos.y, ty, 0.7);
            const m2z = THREE.MathUtils.lerp(currPos.z, tz, 0.7);
            if (!this.airZone.isPointClear(m1x, m1y, m1z, 0.24) || !this.airZone.isPointClear(m2x, m2y, m2z, 0.24)) {
              continue;
            }
          }
          return new THREE.Vector3(tx, ty, tz);
        }
        return new THREE.Vector3(0, 3.25, 0.3);
      },
      pickPerchSpot: () => {
        if (this.perchableProps.length > 0 && Math.random() < 0.72) {
          const prop = this.perchableProps[Math.floor(Math.random() * this.perchableProps.length)];
          const w = prop.box.max.x - prop.box.min.x;
          const d = prop.box.max.z - prop.box.min.z;
          const rayOrigin = new THREE.Vector3();
          const rayDir = new THREE.Vector3(0, -1, 0);
          for (let attempt = 0; attempt < 20; attempt++) {
            const rx = prop.box.min.x + w * (0.2 + Math.random() * 0.6);
            const rz = prop.box.min.z + d * (0.2 + Math.random() * 0.6);
            rayOrigin.set(rx, prop.box.max.y + 0.5, rz);
            this.airRaycaster.set(rayOrigin, rayDir);
            const hits = this.airRaycaster.intersectObjects(prop.meshes, false);
            if (!hits.length) continue;
            const topHit = hits[0];
            if (topHit.face) {
              airNormalMat.getNormalMatrix(topHit.object.matrixWorld);
              const worldN = topHit.face.normal.clone().applyMatrix3(airNormalMat).normalize();
              if (worldN.y <= 0.5) continue;
            }
            return {
              pos: new THREE.Vector3(topHit.point.x, topHit.point.y + 0.04, topHit.point.z),
              isElevated: true,
              propId: prop.id
            };
          }
        }
        const safe = this.walkZone.pickSafeTarget();
        return {
          pos: new THREE.Vector3(safe.x, this.sampleGroundY(safe.x, safe.z) + 0.045, safe.z),
          isElevated: false,
          propId: 'ground'
        };
      }
    };
  }

  _computeCoverCameraZ(viewportAspect) {
    const cam = this.scenario.camera;
    const scenarioAspect = this.scenario.aspect || 16 / 9;
    const coverFactor = viewportAspect > scenarioAspect ? scenarioAspect / viewportAspect : 1.0;
    // Slight 0.985 inset trims ultra-thin outer glass frame lines cleanly edge-to-edge
    return cam.baseZ * coverFactor * 0.985;
  }

  _initScene() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / height;
    const cam = this.scenario.camera;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe6e0d0);
    this.scene.add(this.stageGroup);

    this.camera = new THREE.PerspectiveCamera(cam.fov, aspect, 0.08, 45);
    const camZ = this._computeCoverCameraZ(aspect);
    this.defaultCameraPos.set(0, cam.y, camZ);
    this.defaultTarget.set(0, cam.y, 0);
    this.camera.position.copy(this.defaultCameraPos);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.scenario.lighting.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.scene.environment = buildTerrariumEnvironmentMap(this.renderer);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enableRotate = false;
    this.controls.enablePan = false;
    this.controls.minDistance = cam.minDistance;
    this.controls.maxDistance = Math.max(cam.maxDistance, this.defaultCameraPos.distanceTo(this.defaultTarget) + 0.1);
    this.controls.addEventListener('start', () => {
      this.cameraTween = null;
    });
    this.controls.update();
  }

  _initLightingAndMotes() {
    const l = this.scenario.lighting;
    this.hemiLight = new THREE.HemisphereLight(l.hemiSky, l.hemiGround, l.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(l.sunColor, l.sunIntensity);
    this.sunLight.position.set(...l.sunPos);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far = 20;
    this.sunLight.shadow.camera.left = -5.6;
    this.sunLight.shadow.camera.right = 5.6;
    this.sunLight.shadow.camera.top = 5.2;
    this.sunLight.shadow.camera.bottom = -4.2;
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.015;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(l.rimColor, l.rimIntensity);
    this.rimLight.position.set(...l.rimPos);
    this.scene.add(this.rimLight);

    // Subtle sunlit floating dust motes across the vivarium air
    const moteCount = 46;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 8.6;
      motePositions[i * 3 + 1] = 1.45 + Math.random() * 2.95;
      motePositions[i * 3 + 2] = -1.6 + Math.random() * 3.1;
    }
    const moteCanvas = document.createElement('canvas');
    moteCanvas.width = 32;
    moteCanvas.height = 32;
    const moteCtx = moteCanvas.getContext('2d');
    const moteGrad = moteCtx.createRadialGradient(16, 16, 1, 16, 16, 16);
    moteGrad.addColorStop(0.0, 'rgba(255, 252, 238, 1.0)');
    moteGrad.addColorStop(0.45, 'rgba(255, 248, 224, 0.55)');
    moteGrad.addColorStop(1.0, 'rgba(255, 247, 220, 0.0)');
    moteCtx.fillStyle = moteGrad;
    moteCtx.fillRect(0, 0, 32, 32);
    const moteSpriteTex = new THREE.CanvasTexture(moteCanvas);
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    this.motes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        color: 0xfff7dc,
        map: moteSpriteTex,
        size: 0.056,
        alphaTest: 0.01,
        transparent: true,
        opacity: 0.48,
        depthWrite: false
      })
    );
    this.scene.add(this.motes);
  }

  _buildStageGeometry() {
    this._rebuildFloorAndDropRing();
    this._rebuildPerchProxies();
    this._rebuildWaterShimmer();
  }

  _rebuildFloorAndDropRing() {
    if (this.groundMesh) {
      this.stageGroup.remove(this.groundMesh);
      this.groundMesh.geometry.dispose();
      this.groundMesh.material.dispose();
    }
    if (this.dropRingMesh) {
      this.stageGroup.remove(this.dropRingMesh);
      this.dropRingMesh.geometry.dispose();
      this.dropRingMesh.material.dispose();
    }

    const fl = this.scenario.floor;
    const widthSpan = fl.halfWidth * 2;
    const depthSpan = fl.frontZ - fl.backZ;
    const zCenter = (fl.frontZ + fl.backZ) * 0.5;
    const groundGeo = new THREE.PlaneGeometry(widthSpan, depthSpan, 40, 28);
    groundGeo.rotateX(-Math.PI / 2);

    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const gx = pos.getX(i);
      const gz = pos.getZ(i) + zCenter;
      pos.setXYZ(i, gx, this._sampleScenarioGroundY(gx, gz), gz);
    }
    groundGeo.computeVertexNormals();

    this.groundMesh = new THREE.Mesh(
      groundGeo,
      new THREE.ShadowMaterial({
        color: fl.shadowColor || '#1b1209',
        opacity: fl.shadowOpacity ?? 0.34,
        depthWrite: false
      })
    );
    this.groundMesh.receiveShadow = true;
    this.groundMesh.renderOrder = 1;
    this.stageGroup.add(this.groundMesh);

    const ringGeo = new THREE.RingGeometry(0.18, 0.25, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.dropRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xeef7c2,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.dropRingMesh.visible = false;
    this.dropRingMesh.renderOrder = 5;
    this.stageGroup.add(this.dropRingMesh);
  }

  _rebuildPerchProxies() {
    this.propProxyMeshes.forEach((m) => {
      this.stageGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    });
    this.propProxyMeshes = [];
    this.airVolumes = [];
    this.perchableProps = [];

    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    (this.scenario.perchZones || []).forEach((zone) => {
      const minV = new THREE.Vector3(...zone.min);
      const maxV = new THREE.Vector3(...zone.max);
      const box = new THREE.Box3(minV, maxV);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), proxyMat.clone());
      mesh.position.copy(center);
      mesh.updateMatrixWorld(true);
      this.stageGroup.add(mesh);
      this.propProxyMeshes.push(mesh);

      this.airVolumes.push({ id: zone.id, box, pad: 0.1 });
      this.perchableProps.push({ id: zone.id, box, meshes: [mesh] });
    });
    proxyMat.dispose();
  }

  _rebuildWaterShimmer() {
    if (this.waterShimmerMesh) {
      this.stageGroup.remove(this.waterShimmerMesh);
      this.waterShimmerMesh.geometry.dispose();
      this.waterShimmerMesh.material.dispose();
      this.waterShimmerMesh = null;
    }
    const w = this.scenario.water;
    if (!w) return;

    const geo = new THREE.PlaneGeometry(w.rx * 2.15, w.rz * 2.15, 28, 22);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const wx = w.cx + pos.getX(i);
      const wz = w.cz + pos.getZ(i);
      pos.setXYZ(i, wx, this._sampleScenarioGroundY(wx, wz) + 0.014, wz);
    }

    this.waterShaderMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector2(w.cx, w.cz) },
        uRadii: { value: new THREE.Vector2(w.rx, w.rz) },
        uOpacity: { value: w.shimmerOpacity ?? 0.42 }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec2 uCenter;
        uniform vec2 uRadii;
        uniform float uOpacity;
        varying vec3 vWorldPos;

        void main() {
          vec2 d = (vWorldPos.xz - uCenter) / uRadii;
          float rad = length(d);
          if (rad > 1.0) discard;
          float edgeFade = smoothstep(1.0, 0.58, rad);

          float r1 = sin(vWorldPos.x * 7.8 + vWorldPos.z * 5.2 + uTime * 1.65);
          float r2 = cos(vWorldPos.z * 8.6 - vWorldPos.x * 5.8 - uTime * 1.35);
          float glint = pow(max(0.0, 0.5 + 0.5 * r1 * r2), 8.0);
          float caustic = smoothstep(0.55, 0.96, 0.5 + 0.5 * sin(vWorldPos.x * 10.2 - uTime * 1.05) * cos(vWorldPos.z * 9.4 + uTime * 0.9));

          vec3 col = mix(vec3(0.52, 0.88, 0.82), vec3(0.95, 1.0, 0.98), glint * 0.75 + caustic * 0.35);
          float alpha = (glint * 0.55 + caustic * 0.25) * edgeFade * uOpacity;
          gl_FragColor = vec4(col, alpha);
        }
      `
    });

    this.waterShimmerMesh = new THREE.Mesh(geo, this.waterShaderMat);
    this.waterShimmerMesh.renderOrder = 2;
    this.stageGroup.add(this.waterShimmerMesh);
  }

  async loadScenario(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
    const manifest = await res.json();

    this.scenario = { ...DEFAULT_SCENARIO, ...manifest };
    this.obstacles = (this.scenario.obstacles || []).map((o) => ({ ...o }));
    this.walkablePolygon = Array.isArray(this.scenario.walkablePolygon)
      ? this.scenario.walkablePolygon.map(([x, z]) => [x, z])
      : [];
    this.walkBounds = computePolygonBounds(this.walkablePolygon);
    this.defaultTarget.set(0, this.scenario.camera.y, 0);

    // Update lights to match scenario palette
    const l = this.scenario.lighting;
    if (l) {
      this.hemiLight.color.set(l.hemiSky);
      this.hemiLight.groundColor.set(l.hemiGround);
      this.hemiLight.intensity = l.hemiIntensity;
      this.sunLight.color.set(l.sunColor);
      this.sunLight.intensity = l.sunIntensity;
      this.sunLight.position.set(...l.sunPos);
      this.rimLight.color.set(l.rimColor);
      this.rimLight.intensity = l.rimIntensity;
      this.rimLight.position.set(...l.rimPos);
      this.renderer.toneMappingExposure = l.exposure ?? 1.02;
    }

    // Clear old Flow layer planes
    this.layerMeshes.forEach((m) => {
      this.stageGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    });
    this.layerMeshes = [];
    this.swayMaterials = [];

    this._buildStageGeometry();
    this._handleResize();

    const loader = new THREE.TextureLoader();
    const layers = this.scenario.layers || [];
    const loaded = await Promise.all(
      layers.map(
        (cfg) =>
          new Promise((resolve) => {
            loader.load(
              cfg.src,
              (tex) => {
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
                tex.minFilter = THREE.LinearMipmapLinearFilter;
                tex.magFilter = THREE.LinearFilter;
                resolve({ cfg, tex });
              },
              undefined,
              (err) => {
                console.warn(`Could not load scenario layer ${cfg.src}:`, err);
                resolve(null);
              }
            );
          })
      )
    );

    const cam = this.scenario.camera;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5));
    const aspect = this.scenario.aspect || 16 / 9;

    loaded.filter(Boolean).forEach(({ cfg, tex }) => {
      const dist = cam.baseZ - cfg.z;
      const planeH = 2 * dist * tanHalf;
      const planeW = planeH * aspect;
      const geo = new THREE.PlaneGeometry(planeW, planeH, cfg.sway ? 16 : 1, cfg.sway ? 12 : 1);

      if (cfg.opaque) {
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          toneMapped: false,
          transparent: false,
          depthWrite: true
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(0, cam.y, cfg.z);
        mesh.renderOrder = cfg.renderOrder ?? 0;
        this.stageGroup.add(mesh);
        this.layerMeshes.push(mesh);
        return;
      }

      const baseOrder = cfg.renderOrder ?? 3;
      if (cfg.sway) {
        const swayVert = `
          uniform float uTime;
          uniform float uAmp;
          uniform float uSpeed;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 p = position;
            float rootMask = smoothstep(0.22, 0.42, uv.y);
            p.x += sin(uTime * uSpeed + uv.x * 11.0) * uAmp * 12.0 * rootMask;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `;
        const coreMat = new THREE.ShaderMaterial({
          transparent: false,
          depthWrite: true,
          side: THREE.FrontSide,
          uniforms: {
            uMap: { value: tex },
            uTime: { value: 0 },
            uAmp: { value: cfg.swayAmp ?? 0.002 },
            uSpeed: { value: cfg.swaySpeed ?? 1.25 }
          },
          vertexShader: swayVert,
          fragmentShader: `
            uniform sampler2D uMap;
            varying vec2 vUv;
            void main() {
              vec4 texel = texture2D(uMap, vUv);
              if (texel.a < 0.90) discard;
              gl_FragColor = vec4(texel.rgb, 1.0);
              #include <colorspace_fragment>
            }
          `
        });
        const edgeMat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: true,
          side: THREE.FrontSide,
          uniforms: {
            uMap: { value: tex },
            uTime: { value: 0 },
            uAmp: { value: cfg.swayAmp ?? 0.002 },
            uSpeed: { value: cfg.swaySpeed ?? 1.25 }
          },
          vertexShader: swayVert,
          fragmentShader: `
            uniform sampler2D uMap;
            varying vec2 vUv;
            void main() {
              vec4 texel = texture2D(uMap, vUv);
              if (texel.a < 0.015) discard;
              gl_FragColor = vec4(texel.rgb, texel.a);
              #include <colorspace_fragment>
            }
          `
        });
        this.swayMaterials.push(coreMat, edgeMat);

        const coreMesh = new THREE.Mesh(geo, coreMat);
        coreMesh.position.set(0, cam.y, cfg.z);
        coreMesh.renderOrder = baseOrder;
        this.stageGroup.add(coreMesh);
        this.layerMeshes.push(coreMesh);

        const edgeMesh = new THREE.Mesh(geo.clone(), edgeMat);
        edgeMesh.position.set(0, cam.y, cfg.z + 0.0006);
        edgeMesh.renderOrder = baseOrder + 0.5;
        this.stageGroup.add(edgeMesh);
        this.layerMeshes.push(edgeMesh);
      } else {
        // Pass 1: Solid depth-writing occluder core for zero bug bleed-through
        const coreMat = new THREE.MeshBasicMaterial({
          map: tex,
          toneMapped: false,
          transparent: false,
          depthWrite: true,
          alphaTest: 0.90
        });
        const coreMesh = new THREE.Mesh(geo, coreMat);
        coreMesh.position.set(0, cam.y, cfg.z);
        coreMesh.renderOrder = baseOrder;
        this.stageGroup.add(coreMesh);
        this.layerMeshes.push(coreMesh);

        // Pass 2: Silky feathered anti-aliased edge overlay (depthTest keeps front bugs in front)
        const edgeMat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: true,
          side: THREE.FrontSide,
          uniforms: {
            uMap: { value: tex }
          },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            uniform sampler2D uMap;
            varying vec2 vUv;
            void main() {
              vec4 texel = texture2D(uMap, vUv);
              if (texel.a < 0.015) discard;
              gl_FragColor = vec4(texel.rgb, texel.a);
              #include <colorspace_fragment>
            }
          `
        });
        const edgeMesh = new THREE.Mesh(geo.clone(), edgeMat);
        edgeMesh.position.set(0, cam.y, cfg.z + 0.0006);
        edgeMesh.renderOrder = baseOrder + 0.5;
        this.stageGroup.add(edgeMesh);
        this.layerMeshes.push(edgeMesh);
      }
    });

    // Re-ground any specimens that spawned before the manifest finished loading
    this.actors.forEach((actor) => {
      if (actor.rig.isAerial) return;
      const pad = actor.rig.bodyClearance || 0.22;
      const clamped = this.walkZone.findNearestWalkable(actor.rig.pos.x, actor.rig.pos.z, 0.25, 0.95, pad);
      setRigDragPosition(actor.rig, clamped.x, clamped.z);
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
        if (this.rafId === null) this._animate();
      }
    });

    const dom = this.renderer.domElement;
    const clearHoldTimer = () => {
      if (this.pressHoldTimer !== null) {
        clearTimeout(this.pressHoldTimer);
        this.pressHoldTimer = null;
      }
    };

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      clearHoldTimer();
      this._updatePointerFromEvent(e);
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      const hit = this._pickSpecimen();
      if (hit) {
        this.pressCandidate = { actor: hit, pointerId: e.pointerId, startTime: performance.now() };
        this.pressHoldTimer = setTimeout(() => {
          this.pressHoldTimer = null;
          if (this.pressCandidate && !this.dragState) {
            this._beginDrag(this.pressCandidate.actor, this.pressCandidate.pointerId);
          }
        }, 180);
      } else {
        this.pressCandidate = null;
      }
    });

    dom.addEventListener('pointermove', (e) => {
      this._updatePointerFromEvent(e);
      if (this.dragState) {
        this._updateDrag();
        dom.style.cursor = 'grabbing';
        return;
      }
      if (this.pressCandidate) {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        if (Math.hypot(dx, dy) > 6) {
          clearHoldTimer();
          this._beginDrag(this.pressCandidate.actor, this.pressCandidate.pointerId);
          this._updateDrag();
          dom.style.cursor = 'grabbing';
        }
        return;
      }
      const hit = this._pickSpecimen();
      this.hoveredInstanceId = hit ? hit.instanceId : null;
      dom.style.cursor = hit ? 'grab' : 'default';
    });

    const handlePointerRelease = (e, isCancel = false) => {
      clearHoldTimer();
      this._updatePointerFromEvent(e);
      if (this.dragState) {
        this._endDrag();
        this.pressCandidate = null;
        return;
      }
      const hadCandidate = this.pressCandidate;
      this.pressCandidate = null;
      if (isCancel) return;

      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return;

      const hit = hadCandidate ? hadCandidate.actor : this._pickSpecimen();
      if (hit) this.selectSpecimen(hit.instanceId);
      else this.selectSpecimen(null);
    };

    dom.addEventListener('pointerup', (e) => handlePointerRelease(e, false));
    dom.addEventListener('pointercancel', (e) => handlePointerRelease(e, true));
    window.addEventListener('pointerup', (e) => {
      if (this.dragState) handlePointerRelease(e, false);
    });
  }

  _updatePointerFromEvent(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _beginDrag(actor, pointerId) {
    if (!actor) return;
    if (this.dragState) this._endDrag();
    this.fallingActors.delete(actor.instanceId);
    const dom = this.renderer.domElement;
    if (dom.setPointerCapture && pointerId !== undefined) {
      try {
        dom.setPointerCapture(pointerId);
      } catch {
        // Ignore synthetic pointer capture errors
      }
    }
    this.hoveredInstanceId = null;

    const rig = actor.rig;
    const anchor = rig.getBodyCenterWorldPos ? rig.getBodyCenterWorldPos() : rig.pos.clone();
    const baseG = this.sampleGroundY(rig.pos.x, rig.pos.z);
    const isAerial = Boolean(rig.isAerial);
    const grabLocalY = isAerial ? 0 : THREE.MathUtils.clamp(anchor.y - baseG, 0.04, 0.28);
    const fl = this.scenario.floor;
    const dragPlane = isAerial
      ? new THREE.Plane(new THREE.Vector3(0, 0, 1), -anchor.z)
      : new THREE.Plane(new THREE.Vector3(0, 1, 0), -anchor.y);

    this.dragState = {
      actor,
      pointerId,
      isAerial,
      dragPlane,
      grabLocalY,
      lastRayZ: THREE.MathUtils.clamp(rig.pos.z, fl.walkMinZ, fl.walkMaxZ),
      lastValidX: rig.pos.x,
      lastValidZ: rig.pos.z,
      lastValidY: rig.pos.y,
      targetLift: isAerial ? 0 : Math.max(0.05, this.liftOffsets.get(actor.instanceId) || 0.06),
      canDropHere: true
    };

    dom.style.cursor = 'grabbing';
    if (this.dropRingMesh) {
      const gy = this.sampleGroundY(rig.pos.x, rig.pos.z);
      this.dropRingMesh.position.set(rig.pos.x, gy + 0.02, rig.pos.z);
      this.dropRingMesh.material.color.setHex(0xeef7c2);
      this.dropRingMesh.visible = true;
    }
  }

  _updateDrag() {
    if (!this.dragState) return;
    const { actor, isAerial, dragPlane } = this.dragState;
    const rig = actor.rig;
    const fl = this.scenario.floor;
    const air = this.scenario.air;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    let canDropHere = true;

    if (isAerial) {
      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(dragPlane, hitPt)) {
        const nx = THREE.MathUtils.clamp(hitPt.x, air.minX, air.maxX);
        const nz = THREE.MathUtils.clamp(this.dragState.lastValidZ, air.minZ, air.maxZ);
        const floorY = this.sampleGroundY(nx, nz);
        const ny = THREE.MathUtils.clamp(hitPt.y, floorY + 0.45, air.maxY);
        canDropHere = Math.abs(nx - hitPt.x) <= 0.01 && Math.abs(ny - hitPt.y) <= 0.01;
        setRigDragPosition(rig, nx, nz, ny);
        this.dragState.lastValidX = rig.pos.x;
        this.dragState.lastValidY = rig.pos.y;
        this.dragState.lastValidZ = rig.pos.z;
      }
    } else {
      const targets = [];
      if (this.groundMesh) targets.push(this.groundMesh);
      if (this.propProxyMeshes.length) targets.push(...this.propProxyMeshes);
      const hits = targets.length ? this.raycaster.intersectObjects(targets, false) : [];
      let bestHit = null;
      for (let i = 0; i < hits.length; i++) {
        const pt = hits[i].point;
        if (Math.abs(pt.x) <= fl.halfWidth + 0.25 && pt.z >= fl.backZ - 0.65 && pt.z <= fl.frontZ + 0.35) {
          bestHit = hits[i];
          break;
        }
      }

      let handPt = null;
      if (bestHit) {
        handPt = bestHit.point.clone();
        const pullBack = bestHit.object !== this.groundMesh ? 0.22 : 0.08;
        handPt.addScaledVector(this.raycaster.ray.direction, -pullBack);
      } else {
        const airPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.dragState.lastRayZ);
        const airPt = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(airPlane, airPt)) {
          handPt = airPt;
        }
      }

      if (handPt) {
        const nx = THREE.MathUtils.clamp(handPt.x, fl.walkMinX, fl.walkMaxX);
        const nz = THREE.MathUtils.clamp(handPt.z, fl.walkMinZ, fl.walkMaxZ);
        const groundY = this.sampleGroundY(nx, nz);
        const handY = THREE.MathUtils.clamp(handPt.y, groundY + 0.05, air.maxY);
        this.dragState.lastRayZ = nz;

        const moveDx = nx - rig.pos.x;
        const moveDz = nz - rig.pos.z;
        if (Math.hypot(moveDx, moveDz) > 0.04 && !(rig.ballState && rig.ballState !== 'walk')) {
          const targetYaw = Math.atan2(moveDx, moveDz);
          let diff = targetYaw - rig.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          rig.yaw += diff * 0.25;
        }
        setRigDragPosition(rig, nx, nz);
        this.dragState.targetLift = Math.max(0.05, handY - groundY - this.dragState.grabLocalY);
        const dropPad = rig.bodyClearance || 0.22;
        canDropHere = this.walkZone.isWalkable(nx, nz, dropPad);
        if (canDropHere) {
          this.dragState.lastValidX = rig.pos.x;
          this.dragState.lastValidZ = rig.pos.z;
        }
      }
    }

    this.dragState.canDropHere = canDropHere;
    if (this.dropRingMesh) {
      const gy = this.sampleGroundY(rig.pos.x, rig.pos.z);
      this.dropRingMesh.position.set(rig.pos.x, gy + 0.02, rig.pos.z);
      this.dropRingMesh.material.color.setHex(canDropHere ? 0xeef7c2 : 0xf48b72);
    }
  }

  _endDrag() {
    if (!this.dragState) return;
    const { actor, pointerId, isAerial, lastValidX, lastValidZ } = this.dragState;
    const dom = this.renderer.domElement;
    if (dom.releasePointerCapture && pointerId !== undefined) {
      try {
        dom.releasePointerCapture(pointerId);
      } catch {
        // Ignore if already released
      }
    }
    if (this.dropRingMesh) this.dropRingMesh.visible = false;

    const rig = actor.rig;
    const instanceId = actor.instanceId;
    this.dragState = null;

    const hit = this._pickSpecimen();
    dom.style.cursor = hit ? 'grab' : 'default';

    if (isAerial) {
      if (this.onMoveSpecimen) {
        this.onMoveSpecimen(instanceId, { x: rig.pos.x, z: rig.pos.z, rotationY: rig.yaw || 0 });
      }
      return;
    }

    const startX = rig.pos.x;
    const startZ = rig.pos.z;
    const startLift = this.liftOffsets.get(instanceId) || 0;
    const pad = rig.bodyClearance || 0.22;
    const landing = this.walkZone.isWalkable(startX, startZ, pad)
      ? { x: startX, z: startZ }
      : this.walkZone.findNearestWalkable(startX, startZ, lastValidX, lastValidZ, pad);
    const horizDist = Math.hypot(landing.x - startX, landing.z - startZ);
    const startWorldY = this.sampleGroundY(startX, startZ) + startLift;
    const endWorldY = this.sampleGroundY(landing.x, landing.z);
    const duration = THREE.MathUtils.clamp(
      0.22 + horizDist * 0.3 + Math.max(0, startWorldY - endWorldY) * 0.14,
      0.22,
      0.68
    );

    this.fallingActors.set(instanceId, {
      actor,
      startX,
      startZ,
      endX: landing.x,
      endZ: landing.z,
      startWorldY,
      endWorldY,
      elapsed: 0,
      duration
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
    const camZ = this._computeCoverCameraZ(aspect);
    this.defaultCameraPos.set(0, this.scenario.camera.y, camZ);
    if (this.controls) {
      this.controls.maxDistance = Math.max(
        this.scenario.camera.maxDistance,
        this.defaultCameraPos.distanceTo(this.defaultTarget) + 0.1
      );
    }
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  selectSpecimen(instanceId) {
    this.selectedInstanceId = instanceId || null;

    if (this.selectedInstanceId) {
      const actor = this.actors.get(this.selectedInstanceId);
      if (actor) {
        const p = actor.rig.getBodyCenterWorldPos
          ? actor.rig.getBodyCenterWorldPos()
          : actor.rig.getHeadWorldPos();
        const width = this.container.clientWidth || window.innerWidth;
        const height = this.container.clientHeight || window.innerHeight;
        const focusDist = 3.55;
        let offsetX = 0;
        if (width > 760) {
          const halfH = focusDist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
          const halfW = halfH * (width / height);
          offsetX = halfW * 0.34;
        }
        const tx = THREE.MathUtils.clamp(p.x + offsetX, -3.6, 3.8);
        const ty = THREE.MathUtils.clamp(p.y + 0.16, 1.25, 3.6);
        const tz = THREE.MathUtils.clamp(p.z, -1.1, 1.85);
        const targetVec = new THREE.Vector3(tx, ty, tz);
        const rayDir = this.defaultCameraPos.clone().sub(targetVec);
        const totalLen = rayDir.length();
        const camPos = targetVec
          .clone()
          .add(rayDir.normalize().multiplyScalar(Math.min(focusDist, totalLen * 0.92)));
        camPos.y += 0.12;
        this.selectedFaceYaw = this.reducedMotion ? 0 : Math.atan2(camPos.x - p.x, camPos.z - p.z);
        if (!this.reducedMotion) {
          this.cameraTween = {
            pos: camPos,
            target: targetVec
          };
        }
      } else {
        this.selectedFaceYaw = null;
      }
    } else {
      this.selectedFaceYaw = null;
      if (!this.reducedMotion) {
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
        this.fallingActors.delete(id);
        this.liftOffsets.delete(id);
      }
    }

    for (const spec of specimens) {
      const meta = catalogById.get(spec.speciesId);
      if (!meta) continue;

      if (this.actors.has(spec.instanceId)) {
        this.actors.get(spec.instanceId).data = spec;
        continue;
      }

      let sx = Number(spec.x) || 0;
      let sz = Number(spec.z) || 0;
      if (!this.walkZone.isWalkable(sx, sz, 0.22)) {
        const safe = this.walkZone.findNearestWalkable(sx, sz, 0.25, 0.95, 0.22);
        sx = safe.x;
        sz = safe.z;
      }

      const rig = createArthropodRig(meta, {
        x: sx,
        z: sz,
        rotationY: Number(spec.rotationY) || 0,
        sampleGroundY: this.sampleGroundY,
        walkZone: this.walkZone,
        airZone: this.airZone,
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

    this.fallingActors.forEach((fall, id) => {
      fall.elapsed += dt;
      const t = Math.min(1, fall.elapsed / fall.duration);
      const hEase = 1 - Math.pow(1 - t, 2.2);
      const curX = THREE.MathUtils.lerp(fall.startX, fall.endX, hEase);
      const curZ = THREE.MathUtils.lerp(fall.startZ, fall.endZ, hEase);
      const vEase = Math.pow(t, 1.55);
      const groundHere = this.sampleGroundY(curX, curZ);
      const desiredWorldY = THREE.MathUtils.lerp(fall.startWorldY, fall.endWorldY, vEase);
      const liftHere = t >= 1 ? 0 : Math.max(0, desiredWorldY - groundHere);

      setRigDragPosition(fall.actor.rig, curX, curZ);
      this.liftOffsets.set(id, liftHere);
      fall.actor.root.position.y = liftHere;

      if (t >= 1) {
        this.fallingActors.delete(id);
        fall.actor.root.position.y = 0;
        if (this.onMoveSpecimen) {
          this.onMoveSpecimen(id, {
            x: fall.endX,
            z: fall.endZ,
            rotationY: fall.actor.rig.yaw || 0
          });
        }
      }
    });

    const dragAlpha = 1 - Math.exp(-28 * dt);
    const liftAlpha = 1 - Math.exp(-14 * dt);
    this.actors.forEach((actor) => {
      const isDragged = Boolean(this.dragState && this.dragState.actor === actor);
      const isFalling = this.fallingActors.has(actor.instanceId);
      const isSelected = actor.instanceId === this.selectedInstanceId;
      const isHovered = isDragged || isFalling ? false : actor.instanceId === this.hoveredInstanceId;
      actor.rig.update(
        dt,
        elapsed,
        isSelected || isDragged || isFalling,
        allRigs,
        isHovered,
        isSelected && !isDragged && !isFalling ? this.selectedFaceYaw : null
      );

      if (actor.rig.isAerial) {
        actor.root.position.y = 0;
        return;
      }
      if (isFalling) return;
      const targetLift = isDragged ? this.dragState.targetLift : 0;
      const currLift = this.liftOffsets.get(actor.instanceId) || 0;
      let nextLift = currLift + (targetLift - currLift) * (isDragged ? dragAlpha : liftAlpha);
      if (!isDragged && Math.abs(nextLift) < 0.002) nextLift = 0;
      this.liftOffsets.set(actor.instanceId, nextLift);
      actor.root.position.y = nextLift;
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
        this.motes.rotation.y = Math.sin(elapsed * 0.14) * 0.04;
        this.motes.position.y = Math.sin(elapsed * 0.52) * 0.035;
      }
      if (this.waterShaderMat) {
        this.waterShaderMat.uniforms.uTime.value = elapsed;
      }
      this.swayMaterials.forEach((m) => {
        m.uniforms.uTime.value = elapsed;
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
    this.renderer.render(this.scene, this.camera);
  }
}
