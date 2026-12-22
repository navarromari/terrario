import * as THREE from 'three';
import { createBatch2Rig } from './arthropodRigsBatch2.js';

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vPerp = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

/**
 * Analytic closed-form 2-Bone Inverse Kinematics solver in 3D space.
 * Places the mid-joint (knee) along poleDirWorld so arthropod knees always bend
 * outward and upward rather than collapsing inward.
 */
export function solveTwoBoneIK(hipWorld, targetWorld, femurLen, tibiaLen, poleDirWorld) {
  _vDir.subVectors(targetWorld, hipWorld);
  const rawDist = _vDir.length();
  const maxReach = (femurLen + tibiaLen) * 0.985;
  const minReach = Math.abs(femurLen - tibiaLen) + 0.004;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist || minReach));

  if (rawDist > 1e-5) {
    _vDir.divideScalar(rawDist);
  } else {
    _vDir.set(0, -1, 0);
  }

  const clampedFoot = _vA.copy(hipWorld).addScaledVector(_vDir, dist);

  const cosAlpha = THREE.MathUtils.clamp(
    (femurLen * femurLen + dist * dist - tibiaLen * tibiaLen) / (2 * femurLen * dist),
    -1,
    1
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _vPerp.copy(poleDirWorld);
  const proj = _vPerp.dot(_vDir);
  _vPerp.addScaledVector(_vDir, -proj);
  if (_vPerp.lengthSq() < 1e-6) {
    _vPerp.set(0, 1, 0);
    _vPerp.addScaledVector(_vDir, -_vPerp.dot(_vDir));
  }
  _vPerp.normalize();

  const kneeWorld = _vB
    .copy(hipWorld)
    .addScaledVector(_vDir, cosAlpha * femurLen)
    .addScaledVector(_vPerp, sinAlpha * femurLen);

  return {
    knee: kneeWorld.clone(),
    foot: clampedFoot.clone()
  };
}

/**
 * Positions and rotates a unit-Y limb mesh cleanly between startWorld and endWorld.
 */
function orientSegment(mesh, startWorld, endWorld) {
  _vC.subVectors(endWorld, startWorld);
  const len = _vC.length();
  if (len < 1e-5) return;
  mesh.position.copy(startWorld).addScaledVector(_vC, 0.5);
  _vC.divideScalar(len);
  _quat.setFromUnitVectors(_up, _vC);
  mesh.quaternion.copy(_quat);
  mesh.scale.set(1, len, 1);
}

/**
 * Single articulated 2-bone IK leg with tapered organic segments, world-locked
 * stance foothold, and parabolic swing arc.
 */
export class IKLeg {
  constructor({
    hipLocal,
    restFootLocal,
    poleLocal,
    femurLen,
    tibiaLen,
    stepHeight,
    stepDuration,
    legMat,
    jointMat,
    footMat,
    thickness = 0.0085
  }) {
    this.hipLocal = hipLocal.clone();
    this.restFootLocal = restFootLocal.clone();
    this.poleLocal = poleLocal.clone().normalize();
    this.femurLen = femurLen;
    this.tibiaLen = tibiaLen;
    this.stepHeight = stepHeight;
    this.stepDuration = stepDuration;

    this.plantedPos = new THREE.Vector3();
    this.stepStartPos = new THREE.Vector3();
    this.stepTargetPos = new THREE.Vector3();
    this.currentFootPos = new THREE.Vector3();
    this.stepping = false;
    this.stepT = 1;

    this.group = new THREE.Group();
    // Tapered organic leg segments (bottom = start/hip, top = end/knee/foot along +Y)
    const femurGeo = new THREE.CylinderGeometry(thickness * 0.72, thickness * 1.15, 1, 8);
    const tibiaGeo = new THREE.CylinderGeometry(thickness * 0.34, thickness * 0.74, 1, 8);
    const jointGeo = new THREE.SphereGeometry(thickness * 0.85, 8, 8);
    const footGeo = new THREE.SphereGeometry(thickness * 0.55, 7, 7);

    this.femurMesh = new THREE.Mesh(femurGeo, legMat);
    this.tibiaMesh = new THREE.Mesh(tibiaGeo, legMat);
    this.hipJoint = new THREE.Mesh(jointGeo, jointMat);
    this.kneeJoint = new THREE.Mesh(jointGeo, jointMat);
    this.footTip = new THREE.Mesh(footGeo, footMat || jointMat);

    [this.femurMesh, this.tibiaMesh, this.hipJoint, this.kneeJoint, this.footTip].forEach((m) => {
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    });
  }

  computeIdealWorldFoot(parentObj, sampleGroundY, leadVecWorld) {
    parentObj.updateMatrix();
    const worldTarget = this.restFootLocal.clone().applyMatrix4(parentObj.matrix);
    if (leadVecWorld) {
      worldTarget.add(leadVecWorld);
    }
    const parentGroundY = sampleGroundY(parentObj.position.x, parentObj.position.z);
    const rawFootY = sampleGroundY(worldTarget.x, worldTarget.z);
    worldTarget.y = THREE.MathUtils.clamp(rawFootY, parentGroundY - 0.045, parentGroundY + 0.045);
    return worldTarget;
  }

  snapToRest(parentObj, sampleGroundY) {
    parentObj.updateMatrixWorld(true);
    const ideal = this.computeIdealWorldFoot(parentObj, sampleGroundY, null);
    this.plantedPos.copy(ideal);
    this.stepStartPos.copy(ideal);
    this.stepTargetPos.copy(ideal);
    this.currentFootPos.copy(ideal);
    this.stepping = false;
    this.stepT = 1;
    this.solveAndApply(parentObj);
  }

  startStep(targetWorld) {
    this.stepStartPos.copy(this.currentFootPos);
    this.stepTargetPos.copy(targetWorld);
    this.stepping = true;
    this.stepT = 0;
  }

  advance(dt, parentObj) {
    if (this.stepping) {
      this.stepT = Math.min(1, this.stepT + dt / this.stepDuration);
      const ease = this.stepT * this.stepT * (3 - 2 * this.stepT);
      this.currentFootPos.lerpVectors(this.stepStartPos, this.stepTargetPos, ease);
      this.currentFootPos.y += Math.sin(this.stepT * Math.PI) * this.stepHeight;
      if (this.stepT >= 1) {
        this.stepping = false;
        this.plantedPos.copy(this.stepTargetPos);
        this.currentFootPos.copy(this.stepTargetPos);
      }
    } else {
      this.currentFootPos.copy(this.plantedPos);
    }
    this.solveAndApply(parentObj);
  }

  solveAndApply(parentObj) {
    parentObj.updateMatrix();
    const hipWorld = this.hipLocal.clone().applyMatrix4(parentObj.matrix);
    const poleWorld = this.poleLocal
      .clone()
      .transformDirection(parentObj.matrix)
      .normalize();

    const { knee, foot } = solveTwoBoneIK(
      hipWorld,
      this.currentFootPos,
      this.femurLen,
      this.tibiaLen,
      poleWorld
    );

    this.hipJoint.position.copy(hipWorld);
    this.kneeJoint.position.copy(knee);
    this.footTip.position.copy(foot);
    orientSegment(this.femurMesh, hipWorld, knee);
    orientSegment(this.tibiaMesh, knee, foot);
  }
}

/* ============================================================================
 * 1. COMMON PILL WOODLOUSE (Armadillidium vulgare)
 *    - Sculpted shingled tergite geometry (smooth curved epimera rims, no boxes)
 *    - Cephalon (head) + 1 pair of bent 2-jointed antennae
 *    - 7 movable, overlapping convex Pereonites
 *    - 14 slender jointed IK legs (exactly 1 pair per pereonite)
 *    - 5 narrower overlapping Pleonites + blunt flush Pleotelson & Uropods
 *    - Distance/angle-constrained spine chain + Metachronal Wave Gait
 * ============================================================================ */

function createIsopodCarapaceMaps(palette = 'vulgare') {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  if (palette === 'ducky-yellow') {
    grad.addColorStop(0.0, '#fff2b8');
    grad.addColorStop(0.08, '#ffd954');
    grad.addColorStop(0.3, '#f6c42d');
    grad.addColorStop(0.5, '#eab31f');
    grad.addColorStop(0.7, '#f6c42d');
    grad.addColorStop(0.92, '#ffd954');
    grad.addColorStop(1.0, '#fff2b8');
  } else if (palette === 'ducky-slate') {
    grad.addColorStop(0.0, '#ece4ce');
    grad.addColorStop(0.06, '#d6ceb8');
    grad.addColorStop(0.14, '#7d7f88');
    grad.addColorStop(0.5, '#5b5e67');
    grad.addColorStop(0.86, '#7d7f88');
    grad.addColorStop(0.94, '#d6ceb8');
    grad.addColorStop(1.0, '#ece4ce');
  } else {
    grad.addColorStop(0.0, '#8c8992');
    grad.addColorStop(0.045, '#59565e');
    grad.addColorStop(0.085, '#3e3c42');
    grad.addColorStop(0.24, '#2f2d33');
    grad.addColorStop(0.5, '#222024');
    grad.addColorStop(0.76, '#2f2d33');
    grad.addColorStop(0.915, '#3e3c42');
    grad.addColorStop(0.955, '#59565e');
    grad.addColorStop(1.0, '#8c8992');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, 'rgba(18, 14, 12, 0.45)');
  vGrad.addColorStop(0.24, 'rgba(0, 0, 0, 0)');
  vGrad.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
  vGrad.addColorStop(
    0.965,
    palette === 'ducky-yellow'
      ? 'rgba(255, 245, 196, 0.35)'
      : 'rgba(195, 190, 180, 0.32)'
  );
  vGrad.addColorStop(
    1.0,
    palette === 'ducky-yellow'
      ? 'rgba(255, 248, 212, 0.7)'
      : 'rgba(215, 210, 200, 0.58)'
  );
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  if (palette === 'vulgare') {
    for (let i = 0; i < 16; i++) {
      const sx = size * (0.38 + Math.random() * 0.24);
      const sy = 64 + Math.random() * (size - 102);
      const sr = 2.0 + Math.random() * 3.6;
      const g = ctx.createRadialGradient(sx, sy, 0.4, sx, sy, sr);
      g.addColorStop(0, 'rgba(220, 214, 152, 0.86)');
      g.addColorStop(0.65, 'rgba(205, 196, 134, 0.62)');
      g.addColorStop(1, 'rgba(205, 196, 134, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');
  const rGrad = rctx.createLinearGradient(0, 0, size, 0);
  if (palette === 'vulgare') {
    rGrad.addColorStop(0.0, '#9a9a9a');
    rGrad.addColorStop(0.07, '#585858');
    rGrad.addColorStop(0.5, '#464646');
    rGrad.addColorStop(0.93, '#585858');
    rGrad.addColorStop(1.0, '#9a9a9a');
  } else {
    // Slightly softer semi-matte satin finish on tropical Cubaris shell
    rGrad.addColorStop(0.0, '#b5b5b5');
    rGrad.addColorStop(0.1, '#848484');
    rGrad.addColorStop(0.5, '#747474');
    rGrad.addColorStop(0.9, '#848484');
    rGrad.addColorStop(1.0, '#b5b5b5');
  }
  rctx.fillStyle = rGrad;
  rctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  return { map, roughnessMap };
}

/**
 * Builds one smooth, organic, shingle-overlapping isopod tergite plate with
 * hanging scalloped petal-like lateral margins (epimera) and curved anterior tuck-under.
 */
export function createShingledTergiteGeometry(width, height, length, flare = 0.024, opts = {}) {
  const uSegs = 24;
  const vSegs = 10;
  const positions = [];
  const uvs = [];
  const indices = [];
  const frontSweep = opts.frontSweep || 0;

  for (let j = 0; j <= vSegs; j++) {
    const v = j / vSegs; // 0 = rear exposed rim (-Z), 1 = front tucked edge (+Z)
    const tuckScale = 1 - Math.pow(v, 1.8) * 0.14;
    const rearLipLift = (1 - v) * (1 - v) * 0.008;
    // Hanging scalloped lobe curve: dips slightly lower at mid-plate, curves up at front/rear corners
    const scallopDrop = Math.sin(v * Math.PI) * 0.02;

    for (let i = 0; i <= uSegs; i++) {
      const u = i / uSegs;
      const alpha = (u - 0.5) * Math.PI;
      const sinA = Math.sin(alpha);
      const cosA = Math.cos(alpha);

      const rimWeight = Math.pow(1 - cosA, 2.2);
      const zSweep = frontSweep * rimWeight * v;
      const z = (v - 0.5) * length + zSweep;
      const x = sinA * (width * 0.5) * tuckScale + Math.sign(sinA) * flare * rimWeight * tuckScale;
      const y =
        cosA * height * tuckScale +
        rearLipLift -
        Math.pow(v, 2.2) * 0.011 -
        scallopDrop * rimWeight;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const rowLen = uSegs + 1;
  for (let j = 0; j < vSegs; j++) {
    for (let i = 0; i < uSegs; i++) {
      const a = j * rowLen + i;
      const b = a + 1;
      const c = a + rowLen;
      const d = c + 1;
      // Winding (+Z) x (+X) = +Y outward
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

export function advanceWanderSteering(
  rig,
  dt,
  otherRigs,
  { yawRate, minAlign, defaultTargetFn, walkSpeed = 0.2 }
) {
  rig.isTurning = false;

  const pad = rig.bodyClearance || 0.18;
  const hasSegBody = Boolean(rig.nodes && rig.nodes.length);
  const isFootprintClear = (x, z, yaw) => {
    if (!rig.walkZone) return true;
    if (!rig.walkZone.isWalkable(x, z, pad)) return false;
    if (hasSegBody) {
      const bx = Math.sin(yaw);
      const bz = Math.cos(yaw);
      if (
        !rig.walkZone.isWalkable(x - bx * 0.34, z - bz * 0.34, 0.08) ||
        !rig.walkZone.isWalkable(x - bx * 0.58, z - bz * 0.58, 0.06)
      ) {
        return false;
      }
    }
    return true;
  };

  const toTargetX = rig.targetX - rig.pos.x;
  const toTargetZ = rig.targetZ - rig.pos.z;
  const targetDist = Math.hypot(toTargetX, toTargetZ);

  if (targetDist <= 0.12) {
    rig.waitTimer -= dt;
    rig.stuckTimer = 0;
    rig._progressTimer = 0;
    if (rig._lastCheckPos) {
      rig._lastCheckPos.x = rig.pos.x;
      rig._lastCheckPos.z = rig.pos.z;
    }
    if (rig.waitTimer <= 0) {
      const nextTarget = rig.walkZone
        ? rig.walkZone.pickSafeTarget(rig.pos.x, rig.pos.z, pad)
        : defaultTargetFn();
      rig.targetX = nextTarget.x;
      rig.targetZ = nextTarget.z;
      rig.waitTimer = 1.2 + Math.random() * 1.8;
    }
    return false;
  }

  let sepX = 0;
  let sepZ = 0;
  for (const other of otherRigs) {
    if (other === rig || other.isAerial) continue;
    const oCurled = other.isCurled && other.isCurled();
    const oPos =
      oCurled && other.getBodyCenterWorldPos
        ? other.getBodyCenterWorldPos()
        : other.getHeadWorldPos();
    if (Math.abs((oPos.y !== undefined ? oPos.y : rig.pos.y) - rig.pos.y) > 0.45) continue;
    const ox = rig.pos.x - oPos.x;
    const oz = rig.pos.z - oPos.z;
    const d = Math.hypot(ox, oz);
    const radius = oCurled ? 0.42 : 0.48;
    const strength = 0.65;
    if (d > 0.001 && d < radius) {
      const push = (radius - d) / radius;
      sepX += (ox / d) * push * strength;
      sepZ += (oz / d) * push * strength;
    }
  }

  if (rig.walkZone) {
    const wr = rig.walkZone.waterRepulsion(rig.pos.x, rig.pos.z);
    sepX += wr.x;
    sepZ += wr.z;
  }

  const sepMag = Math.hypot(sepX, sepZ);
  if (sepMag > 0.85) {
    sepX = (sepX / sepMag) * 0.85;
    sepZ = (sepZ / sepMag) * 0.85;
  }

  const dirX = toTargetX / targetDist + sepX;
  const dirZ = toTargetZ / targetDist + sepZ;
  const desiredYaw = Math.atan2(dirX, dirZ);
  let diff = desiredYaw - rig.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  rig.yaw += diff * Math.min(1, dt * yawRate);
  const alignment = Math.max(minAlign, Math.cos(diff));
  const speed = walkSpeed * alignment * Math.max(0.42, rig.speedFactor);
  const step = Math.min(targetDist, speed * dt);

  const nextX = rig.pos.x + Math.sin(rig.yaw) * step;
  const nextZ = rig.pos.z + Math.cos(rig.yaw) * step;
  const lookX = rig.pos.x + Math.sin(rig.yaw) * 0.2;
  const lookZ = rig.pos.z + Math.cos(rig.yaw) * 0.2;

  const hasClearance = rig.walkZone && rig.walkZone.clearanceScore;
  const currClear = hasClearance ? rig.walkZone.clearanceScore(rig.pos.x, rig.pos.z, pad) : 1.0;
  const nextClear = hasClearance ? rig.walkZone.clearanceScore(nextX, nextZ, pad) : 1.0;

  let moved = false;
  if (currClear < 1.0) {
    if (nextClear > currClear - 0.001) {
      rig.pos.x = nextX;
      rig.pos.z = nextZ;
      rig.stuckTimer = 0;
      moved = true;
    } else if (rig.walkZone && rig.walkZone.waterRepulsion) {
      const esc = rig.walkZone.waterRepulsion(rig.pos.x, rig.pos.z);
      if (Math.hypot(esc.x, esc.z) > 0.01) {
        const escYaw = Math.atan2(esc.x, esc.z);
        let escDiff = escYaw - rig.yaw;
        while (escDiff > Math.PI) escDiff -= Math.PI * 2;
        while (escDiff < -Math.PI) escDiff += Math.PI * 2;
        rig.yaw += escDiff * Math.min(1, dt * yawRate * 1.4);
      }
      rig.isTurning = true;
    }
  } else {
    const pathClear =
      !rig.walkZone ||
      (isFootprintClear(nextX, nextZ, rig.yaw) && rig.walkZone.isWalkable(lookX, lookZ, pad));
    if (pathClear) {
      rig.pos.x = nextX;
      rig.pos.z = nextZ;
      rig.stuckTimer = 0;
      moved = true;
    } else if (rig.walkZone) {
      const sideOffsets = diff >= 0 ? [0.45, -0.45] : [-0.45, 0.45];
      for (const offset of sideOffsets) {
        const candYaw = rig.yaw + offset;
        const cx = rig.pos.x + Math.sin(candYaw) * step;
        const cz = rig.pos.z + Math.cos(candYaw) * step;
        const clx = rig.pos.x + Math.sin(candYaw) * 0.2;
        const clz = rig.pos.z + Math.cos(candYaw) * 0.2;
        if (isFootprintClear(cx, cz, candYaw) && rig.walkZone.isWalkable(clx, clz, pad)) {
          rig.yaw += offset * Math.min(1, dt * yawRate * 1.3);
          rig.pos.x = cx;
          rig.pos.z = cz;
          rig.stuckTimer = 0;
          moved = true;
          break;
        }
      }
    }
  }

  if (!rig._lastCheckPos) {
    rig._lastCheckPos = { x: rig.pos.x, z: rig.pos.z };
    rig._progressTimer = 0;
  }
  rig._progressTimer += dt;
  if (rig._progressTimer >= 1.6) {
    const progressDist = Math.hypot(
      rig.pos.x - rig._lastCheckPos.x,
      rig.pos.z - rig._lastCheckPos.z
    );
    rig._lastCheckPos.x = rig.pos.x;
    rig._lastCheckPos.z = rig.pos.z;
    rig._progressTimer = 0;
    if (progressDist < 0.08) {
      const fresh = rig.walkZone
        ? rig.walkZone.pickSafeTarget(rig.pos.x, rig.pos.z, pad)
        : defaultTargetFn();
      rig.targetX = fresh.x;
      rig.targetZ = fresh.z;
      rig.stuckTimer = 0;
      rig.waitTimer = 0.2;
      return false;
    }
  }

  if (moved) return true;

  rig.yaw += diff * Math.min(1, dt * yawRate * 0.4);
  rig.isTurning = true;
  rig.stuckTimer = (rig.stuckTimer || 0) + dt;
  if (Math.abs(diff) <= 0.35 || rig.stuckTimer > 0.65) {
    const safe = rig.walkZone
      ? rig.walkZone.pickSafeTarget(rig.pos.x, rig.pos.z, pad)
      : defaultTargetFn();
    rig.targetX = safe.x;
    rig.targetZ = safe.z;
    rig.stuckTimer = 0;
    rig.waitTimer = 0.2;
  }
  return false;
}

export function turnTowardFaceYaw(rig, dt, faceYaw, rate = 4.2) {
  if (faceYaw === null || faceYaw === undefined) return false;
  let diff = faceYaw - rig.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) < 0.015) return false;
  rig.yaw += diff * Math.min(1, dt * rate);
  return true;
}

export function turnSegmentedChainTowardYaw(rig, dt, faceYaw, rate = 3.6) {
  if (faceYaw === null || faceYaw === undefined || !rig.nodes || rig.nodes.length < 5) {
    return false;
  }
  let diff = faceYaw - rig.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) < 0.015) return false;

  const stepYaw = diff * Math.min(1, dt * rate);
  const cosA = Math.cos(stepYaw);
  const sinA = Math.sin(stepYaw);
  const pivotX = rig.nodes[4].pos.x;
  const pivotZ = rig.nodes[4].pos.z;

  rig.nodes.forEach((node) => {
    const dx = node.pos.x - pivotX;
    const dz = node.pos.z - pivotZ;
    const nx = pivotX + dx * cosA + dz * sinA;
    const nz = pivotZ - dx * sinA + dz * cosA;
    node.pos.x = nx;
    node.pos.z = nz;
    node.pos.y = rig.sampleGroundY(nx, nz) + node.rideHeight;
    node.yaw += stepYaw;
  });

  rig.yaw += stepYaw;
  rig.pos.x = rig.nodes[0].pos.x;
  rig.pos.z = rig.nodes[0].pos.z;
  return true;
}

export function setRigDragPosition(rig, x, z, yOpt = null) {
  if (!rig) return;
  if (rig.isAerial) {
    const py = yOpt !== null && yOpt !== undefined ? yOpt : rig.pos.y;
    rig.pos.set(x, py, z);
    if (rig.airZone) rig.airZone.resolveAirPosition(rig.pos, 0.24);
    rig.mode = 'fly';
    rig.perchTarget = null;
    rig.modeTimer = 4.5;
    if (rig.flightTarget) rig.flightTarget.copy(rig.pos);
    if (rig._syncPose) rig._syncPose(0);
    return;
  }

  const gy = rig.sampleGroundY(x, z);
  const prevX = rig.pos.x;
  const prevZ = rig.pos.z;
  rig.pos.set(x, gy, z);
  rig.targetX = x;
  rig.targetZ = z;
  rig.waitTimer = 0.85;
  rig.stuckTimer = 0;
  rig._progressTimer = 0;
  if (rig._lastCheckPos) {
    rig._lastCheckPos.x = x;
    rig._lastCheckPos.z = z;
  }

  if (rig.nodes && rig.nodes.length) {
    if (rig.ballState && rig.ballState !== 'walk') {
      const dx = x - prevX;
      const dz = z - prevZ;
      rig.ballAnchorX = x;
      rig.ballAnchorZ = z;
      rig.nodes.forEach((node) => {
        node.pos.x += dx;
        node.pos.z += dz;
        node.pos.y = rig.sampleGroundY(node.pos.x, node.pos.z) + node.rideHeight;
      });
      if (rig._applyBallPose) rig._applyBallPose(0);
    } else if (rig._resetChainPose) {
      rig._resetChainPose();
    } else if (rig._resetPose) {
      rig._resetPose();
    }
    return;
  }

  if (rig.hopState) rig.hopState = null;
  if (rig._snapToGround) {
    rig._snapToGround();
  } else if (rig._syncGroundPose) {
    rig._syncGroundPose();
  } else if (rig.bodyGroup) {
    rig.bodyGroup.position.set(x, gy, z);
    rig.bodyGroup.updateMatrixWorld(true);
  }
}

export class ArmadillidiumRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId, variant = 'vulgare' }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.variant = variant;
    this.isDucky = variant === 'rubber-ducky';
    this.sizeScale = this.isDucky ? 0.88 : 1.0;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    const primaryMaps = createIsopodCarapaceMaps(this.isDucky ? 'ducky-slate' : 'vulgare');
    this.carapaceTex = primaryMaps.map;
    this.carapaceRoughTex = primaryMaps.roughnessMap;

    this.carapaceMat = new THREE.MeshPhysicalMaterial({
      map: this.carapaceTex,
      roughnessMap: this.carapaceRoughTex,
      roughness: this.isDucky ? 0.42 : 0.28,
      metalness: 0.03,
      clearcoat: this.isDucky ? 0.42 : 0.68,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.58,
      side: THREE.DoubleSide
    });

    if (this.isDucky) {
      const yellowMaps = createIsopodCarapaceMaps('ducky-yellow');
      this.duckyYellowTex = yellowMaps.map;
      this.duckyYellowRoughTex = yellowMaps.roughnessMap;
      this.headCarapaceMat = new THREE.MeshPhysicalMaterial({
        map: this.duckyYellowTex,
        roughnessMap: this.duckyYellowRoughTex,
        roughness: 0.4,
        metalness: 0.02,
        clearcoat: 0.42,
        clearcoatRoughness: 0.22,
        envMapIntensity: 0.58,
        side: THREE.DoubleSide
      });
    } else {
      this.headCarapaceMat = this.carapaceMat;
    }

    this.rimMat = new THREE.MeshStandardMaterial({
      color: this.isDucky ? 0xf2c63b : 0x6f6d75,
      roughness: 0.42
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: this.isDucky ? 0xd9c2a3 : 0x454349,
      roughness: 0.44
    });
    this.jointMat = new THREE.MeshStandardMaterial({
      color: this.isDucky ? 0xc7ae8e : 0x36343a,
      roughness: 0.46
    });
    this.footMat = new THREE.MeshStandardMaterial({
      color: this.isDucky ? 0xa3896b : 0x252328,
      roughness: 0.5
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b0908,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05
    });

    this.nodes = [];
    this.legs = [];
    this.legPairs = []; // 7 pairs (14 legs total)
    this.wavePhase = 0;
    this.geometriesToDispose = [];

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.35 + Math.random() * 0.85;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.24;

    // Conglobation ("ball mode") state machine
    this.ballState = 'walk'; // 'walk' | 'curl' | 'hold' | 'uncurl'
    this.ballBlend = 0; // 0 = flat walking, 1 = tightly curled sphere
    this.ballHoldTimer = 0;
    this.ballCooldown = 0;
    this.ballWobbleAge = 0;
    this.ballWobbleDir = 1;
    this.ballCenter = new THREE.Vector3();
    this.ballAnchorX = x;
    this.ballAnchorZ = z;
    this.ballYaw = this.yaw;
    this.ballOuterRadius = 0.205 * this.sizeScale;

    this._buildBody();
    this._resetChainPose();
  }

  _buildBody() {
    const s = this.sizeScale;
    // 0: Cephalon (rounded head shield nesting smoothly into Pereonite 1)
    const headGroup = new THREE.Group();
    headGroup.rotation.order = 'YXZ';
    const headGeo = createShingledTergiteGeometry(0.29 * s, 0.125 * s, 0.15 * s, 0.014 * s);
    this.geometriesToDispose.push(headGeo);
    const headDome = new THREE.Mesh(headGeo, this.headCarapaceMat);
    headDome.position.set(0, 0, -0.01 * s);
    headDome.castShadow = true;
    headDome.receiveShadow = true;
    headGroup.add(headDome);

    // Rounded anterior brow cap
    const brow = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.headCarapaceMat
    );
    brow.scale.set(0.142 * s, 0.115 * s, 0.085 * s);
    brow.position.set(0, 0.002 * s, 0.042 * s);
    brow.castShadow = true;
    headGroup.add(brow);

    // Glossy jet-black bead eyes
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023 * s, 10, 10), this.eyeMat);
      eye.position.set(side * 0.122 * s, 0.048 * s, 0.072 * s);
      headGroup.add(eye);
    }

    // 1 pair of slender bent 2-jointed antennae extending forward
    this.antennae = [];
    for (const side of [-1, 1]) {
      const basePivot = new THREE.Group();
      basePivot.position.set(side * 0.055 * s, 0.022 * s, 0.095 * s);

      const scape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055 * s, 0.0085 * s, 0.075 * s, 6),
        this.legMat
      );
      scape.rotation.x = Math.PI * 0.48;
      scape.rotation.z = -side * 0.34;
      scape.position.set(side * 0.014 * s, 0.006 * s, 0.036 * s);
      scape.castShadow = true;
      basePivot.add(scape);

      const flagellumPivot = new THREE.Group();
      flagellumPivot.position.set(side * 0.026 * s, 0.012 * s, 0.068 * s);
      const flagellum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0025 * s, 0.0055 * s, 0.115 * s, 6),
        this.footMat
      );
      flagellum.rotation.x = Math.PI * 0.56;
      flagellum.rotation.z = -side * 0.38;
      flagellum.position.set(side * 0.024 * s, -0.014 * s, 0.052 * s);
      flagellum.castShadow = true;
      flagellumPivot.add(flagellum);
      basePivot.add(flagellumPivot);

      headGroup.add(basePivot);
      this.antennae.push({ side, basePivot, flagellumPivot });
    }

    this.worldGroup.add(headGroup);
    this.nodes.push({
      mesh: headGroup,
      spacing: 0,
      rideHeight: 0.062 * s,
      domeHeight: 0.125 * s,
      pos: new THREE.Vector3(),
      yaw: this.yaw
    });

    // 1..7: EXACTLY 7 tightly shingled Pereonites, each with 1 pair of slender IK legs (14 legs)
    const pereoniteSpecs = [
      { w: 0.345 * s, h: 0.145 * s, l: 0.124 * s, flare: 0.026 * s, spacing: 0.064 * s, frontSweep: 0.032 * s },
      { w: 0.38 * s, h: 0.16 * s, l: 0.122 * s, flare: 0.028 * s, spacing: 0.066 * s },
      { w: 0.398 * s, h: 0.168 * s, l: 0.124 * s, flare: 0.03 * s, spacing: 0.068 * s },
      { w: 0.402 * s, h: 0.17 * s, l: 0.124 * s, flare: 0.03 * s, spacing: 0.068 * s },
      { w: 0.392 * s, h: 0.164 * s, l: 0.122 * s, flare: 0.028 * s, spacing: 0.066 * s },
      { w: 0.372 * s, h: 0.155 * s, l: 0.118 * s, flare: 0.026 * s, spacing: 0.064 * s },
      { w: 0.342 * s, h: 0.142 * s, l: 0.114 * s, flare: 0.024 * s, spacing: 0.062 * s }
    ];

    pereoniteSpecs.forEach((spec, idx) => {
      const geo = createShingledTergiteGeometry(spec.w, spec.h, spec.l, spec.flare, {
        frontSweep: spec.frontSweep || 0
      });
      this.geometriesToDispose.push(geo);
      const plateMat = this.isDucky && idx === 0 ? this.headCarapaceMat : this.carapaceMat;
      const plate = new THREE.Mesh(geo, plateMat);
      plate.rotation.order = 'YXZ';
      plate.castShadow = true;
      plate.receiveShadow = true;
      this.worldGroup.add(plate);

      this.nodes.push({
        mesh: plate,
        spacing: spec.spacing,
        rideHeight: 0.064 * s,
        domeHeight: spec.h,
        pos: new THREE.Vector3(),
        yaw: this.yaw
      });

      const pair = [];
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * (spec.w * 0.28), 0.012 * s, 0),
          restFootLocal: new THREE.Vector3(side * (spec.w * 0.49), -0.064 * s, 0.012 * s),
          poleLocal: new THREE.Vector3(side * 0.88, 0.72, 0.08),
          femurLen: 0.078 * s,
          tibiaLen: 0.088 * s,
          stepHeight: 0.034 * s,
          stepDuration: 0.15,
          legMat: this.legMat,
          jointMat: this.jointMat,
          footMat: this.footMat,
          thickness: 0.0085 * s
        });
        this.worldGroup.add(leg.group);
        this.legs.push(leg);
        pair.push(leg);
      }
      this.legPairs.push({ idx, pair, plate });
    });

    // 8..12: 5 narrower overlapping Pleonites tapering into blunt flush Pleotelson & Uropods
    const pleoniteSpecs = [
      { w: 0.308 * s, h: 0.125 * s, l: 0.088 * s, flare: 0.02 * s, spacing: 0.05 * s },
      { w: 0.272 * s, h: 0.11 * s, l: 0.082 * s, flare: 0.018 * s, spacing: 0.045 * s },
      { w: 0.232 * s, h: 0.095 * s, l: 0.075 * s, flare: 0.015 * s, spacing: 0.042 * s },
      { w: 0.19 * s, h: 0.08 * s, l: 0.07 * s, flare: 0.012 * s, spacing: 0.038 * s },
      { w: 0.146 * s, h: 0.062 * s, l: 0.072 * s, flare: 0.008 * s, spacing: 0.036 * s, isTelson: true }
    ];

    pleoniteSpecs.forEach((spec) => {
      const geo = createShingledTergiteGeometry(spec.w, spec.h, spec.l, spec.flare);
      this.geometriesToDispose.push(geo);
      const plateMat = spec.isTelson ? this.headCarapaceMat : this.carapaceMat;
      const plate = new THREE.Mesh(geo, plateMat);
      plate.rotation.order = 'YXZ';
      plate.castShadow = true;
      plate.receiveShadow = true;

      if (spec.isTelson) {
        // Rounded flush tail dome + broad square Armadillidiidae uropods (no protruding spike)
        const tailCap = new THREE.Mesh(
          new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
          this.headCarapaceMat
        );
        tailCap.scale.set(0.072 * s, 0.056 * s, 0.055 * s);
        tailCap.position.set(0, 0, -0.02 * s);
        tailCap.castShadow = true;
        plate.add(tailCap);

        const uropodGeo = new THREE.SphereGeometry(1, 10, 8);
        for (const side of [-1, 1]) {
          const u = new THREE.Mesh(uropodGeo, this.rimMat);
          u.scale.set(0.025 * s, 0.01 * s, 0.022 * s);
          u.position.set(side * 0.034 * s, 0.012 * s, -0.038 * s);
          plate.add(u);
        }
      }

      this.worldGroup.add(plate);
      this.nodes.push({
        mesh: plate,
        spacing: spec.spacing,
        rideHeight: 0.058 * s,
        domeHeight: spec.h,
        pos: new THREE.Vector3(),
        yaw: this.yaw
      });
    });

    // Dark matte inner core seals lateral poles when rolled into a sphere
    const ballCoreGeo = new THREE.SphereGeometry(0.142 * s, 16, 12);
    this.geometriesToDispose.push(ballCoreGeo);
    this.ballCore = new THREE.Mesh(
      ballCoreGeo,
      new THREE.MeshStandardMaterial({ color: 0x1d1b20, roughness: 0.72 })
    );
    this.ballCore.castShadow = true;
    this.ballCore.receiveShadow = true;
    this.ballCore.visible = false;
    this.worldGroup.add(this.ballCore);

    // Precompute sphere arc placement for each tergite plate during conglobation
    let totalLen = 0;
    const cumS = this.nodes.map((node) => {
      totalLen += node.spacing;
      return totalLen;
    });
    const sMid = totalLen * 0.48;
    const totalCurlArc = 5.42; // ~310 degrees wraps cephalon cleanly past pleotelson
    this.nodes.forEach((node, idx) => {
      node.sFromMid = sMid - cumS[idx];
      node.ballAngle = (node.sFromMid / totalLen) * totalCurlArc;
      node.ballRadius = Math.max(0.025, this.ballOuterRadius - node.domeHeight);
      node.flatPos = new THREE.Vector3();
      node.flatPitch = 0;
      node.flatYaw = this.yaw;
    });
  }

  _resetChainPose() {
    const backX = -Math.sin(this.yaw);
    const backZ = -Math.cos(this.yaw);
    let accum = 0;

    this.nodes.forEach((node, i) => {
      accum += node.spacing;
      const nx = this.pos.x + backX * accum;
      const nz = this.pos.z + backZ * accum;
      const rawNy = this.sampleGroundY(nx, nz) + node.rideHeight;
      const ny =
        i === 0
          ? rawNy
          : THREE.MathUtils.clamp(rawNy, this.nodes[i - 1].pos.y - 0.022, this.nodes[i - 1].pos.y + 0.022);
      node.pos.set(nx, ny, nz);
      node.yaw = this.yaw;
      node.mesh.position.copy(node.pos);
      node.mesh.rotation.set(0, this.yaw, 0);
      node.mesh.updateMatrixWorld(true);
      if (i >= 1 && i <= 7) {
        const pairInfo = this.legPairs[i - 1];
        pairInfo.pair.forEach((leg) => leg.snapToRest(node.mesh, this.sampleGroundY));
      }
    });
  }

  getHeadWorldPos() {
    return this.nodes[0].pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.ballState !== 'walk' ? this.ballCenter.clone() : this.nodes[4].pos.clone();
  }

  isCurled() {
    return this.ballState !== 'walk';
  }

  triggerBallMode(holdSeconds = 2.8, fromPos = null) {
    if (this.ballState === 'walk') {
      const midNode = this.nodes[4];
      let ax = midNode.pos.x;
      let az = midNode.pos.z;
      this.ballYaw = midNode.yaw;
      this.ballWobbleDir = 1;

      if (fromPos) {
        const awayX = ax - fromPos.x;
        const awayZ = az - fromPos.z;
        const d = Math.hypot(awayX, awayZ) || 0.01;
        const rx = ax + (awayX / d) * 0.05;
        const rz = az + (awayZ / d) * 0.05;
        if (!this.walkZone || this.walkZone.isWalkable(rx, rz)) {
          ax = rx;
          az = rz;
        }
        const fx = Math.sin(this.ballYaw);
        const fz = Math.cos(this.ballYaw);
        const forwardDot = (-awayX * fx + -awayZ * fz) / d;
        this.ballWobbleDir = forwardDot >= 0 ? -1 : 1;
      }

      this.ballAnchorX = ax;
      this.ballAnchorZ = az;
      this.nodes.forEach((node) => {
        node.flatPos.copy(node.pos);
        node.flatPitch = node.mesh.rotation.x;
        node.flatYaw = node.yaw;
      });
      this.ballState = 'curl';
      this.ballWobbleAge = 0;
      this.ballHoldTimer = holdSeconds;
    } else if (this.ballState === 'uncurl') {
      this.ballState = 'curl';
      this.ballHoldTimer = Math.max(this.ballHoldTimer, holdSeconds);
    } else {
      this.ballHoldTimer = Math.max(this.ballHoldTimer, holdSeconds);
    }
  }

  _applyBallPose(elapsed) {
    const t = this.ballBlend;
    const e = t * t * (3 - 2 * t);
    const wobble =
      Math.sin(this.ballWobbleAge * 13.5) *
      Math.exp(-this.ballWobbleAge * 4.2) *
      0.16 *
      this.ballWobbleDir *
      e;

    const fx = Math.sin(this.ballYaw);
    const fz = Math.cos(this.ballYaw);
    const rollShift = wobble * this.ballOuterRadius * 0.6;
    const cx = this.ballAnchorX + fx * rollShift;
    const cz = this.ballAnchorZ + fz * rollShift;
    const groundAtCenter = this.sampleGroundY(cx, cz);
    const midBallRadius = this.nodes[4].ballRadius;

    // First compute each node's smooth circular-arc -> sphere offset relative to mid node (index 4)
    const relOffsets = this.nodes.map((node) => {
      const ang = node.ballAngle * e + wobble;
      const absAng = Math.abs(ang);
      const sinc = absAng < 1e-4 ? 1 : Math.sin(ang) / ang;
      const coscAbs = absAng < 1e-4 ? absAng * 0.5 : (1 - Math.cos(ang)) / absAng;

      const arcFwd = node.sFromMid * sinc;
      const arcUp = -Math.abs(node.sFromMid) * coscAbs;
      const sphFwd = node.ballRadius * Math.sin(ang);
      const sphUp = node.ballRadius * Math.cos(ang) - midBallRadius;

      const fwd = THREE.MathUtils.lerp(arcFwd, sphFwd, e);
      const up = THREE.MathUtils.lerp(arcUp, sphUp, e);
      const bottomReach = up + Math.min(0, Math.cos(ang) * node.domeHeight);
      return { node, ang, fwd, up, bottomReach };
    });

    const minRelY = relOffsets.reduce((m, item) => Math.min(m, item.bottomReach), 0);
    const midYAtFull = groundAtCenter + this.ballOuterRadius - 0.014 + midBallRadius;
    const midYGrounded = groundAtCenter - minRelY + THREE.MathUtils.lerp(0.062, 0.008, e);
    const midY = THREE.MathUtils.lerp(midYGrounded, midYAtFull, e * e);
    const cy = midY - midBallRadius;
    this.ballCenter.set(cx, cy, cz);

    if (e > 0.34) {
      this.ballCore.visible = true;
      this.ballCore.position.copy(this.ballCenter);
      const coreScale = THREE.MathUtils.clamp((e - 0.34) / 0.56, 0.01, 1);
      this.ballCore.scale.setScalar(coreScale);
    } else {
      this.ballCore.visible = false;
    }

    relOffsets.forEach(({ node, ang, fwd, up }) => {
      const bx = cx + fx * fwd;
      const by = midY + up;
      const bz = cz + fz * fwd;

      node.pos.set(
        THREE.MathUtils.lerp(node.flatPos.x, bx, e),
        THREE.MathUtils.lerp(node.flatPos.y, by, e),
        THREE.MathUtils.lerp(node.flatPos.z, bz, e)
      );

      let yawDiff = this.ballYaw - node.flatYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const blendedYaw = node.flatYaw + yawDiff * e;
      const blendedPitch = THREE.MathUtils.lerp(node.flatPitch, ang, e);

      node.yaw = blendedYaw;
      node.mesh.position.copy(node.pos);
      node.mesh.rotation.set(blendedPitch, blendedYaw, 0);
      node.mesh.updateMatrixWorld(true);
    });

    const antHideScale = e > 0.52 ? Math.max(0.08, 1 - ((e - 0.52) / 0.36) * 0.92) : 1;
    const peekWiggle = this.ballState === 'uncurl' ? Math.sin(elapsed * 12) * 0.14 * (1 - e) : 0;
    this.antennae.forEach((a) => {
      a.basePivot.rotation.y = a.side * (0.2 * (1 - e)) + peekWiggle;
      a.basePivot.rotation.x = THREE.MathUtils.lerp(0.06, 1.45, e);
      a.flagellumPivot.rotation.x = THREE.MathUtils.lerp(0.24, 1.35, e);
      a.basePivot.scale.setScalar(antHideScale);
    });

    const legT = THREE.MathUtils.clamp(e / 0.78, 0, 1);
    const hideLegs = e > 0.78;
    this.legPairs.forEach((pairInfo, pairIndex) => {
      const node = this.nodes[pairIndex + 1];
      const tuckTarget = _vA.set(
        node.pos.x,
        Math.max(groundAtCenter + 0.005, node.pos.y - 0.055),
        node.pos.z
      );
      pairInfo.pair.forEach((leg) => {
        leg.group.visible = !hideLegs;
        if (!hideLegs) {
          leg.currentFootPos.lerpVectors(leg.plantedPos, tuckTarget, legT);
          leg.solveAndApply(node.mesh);
        }
      });
    });
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    if (isHovered) {
      this.triggerBallMode(0.45);
    }

    if (this.ballState !== 'walk') {
      this.ballWobbleAge += dt;
      if (this.ballState === 'curl') {
        this.ballBlend = Math.min(1, this.ballBlend + dt / 0.36);
        if (this.ballBlend >= 1) {
          this.ballState = 'hold';
        }
      } else if (this.ballState === 'hold') {
        if (!isHovered) {
          this.ballHoldTimer -= dt;
          if (this.ballHoldTimer <= 0) {
            this.ballState = 'uncurl';
          }
        }
      } else if (this.ballState === 'uncurl') {
        this.ballBlend = Math.max(0, this.ballBlend - dt / 0.42);
        if (this.ballBlend <= 0) {
          this.ballState = 'walk';
          this.ballCooldown = 2.2;
          this.ballCore.visible = false;
          this._applyBallPose(elapsed);
          this.pos.copy(this.nodes[0].pos);
          this.yaw = this.nodes[0].yaw;
          this.speedFactor = 0;
          this.antennae.forEach((a) => a.basePivot.scale.setScalar(1));
          this.legPairs.forEach((pairInfo, pairIndex) => {
            const node = this.nodes[pairIndex + 1];
            pairInfo.pair.forEach((leg) => {
              leg.group.visible = true;
              leg.snapToRest(node.mesh, this.sampleGroundY);
            });
          });
          if (this.walkZone) {
            const nextTarget = this.walkZone.pickSafeTarget(this.pos.x, this.pos.z);
            this.targetX = nextTarget.x;
            this.targetZ = nextTarget.z;
            this.waitTimer = 0.25;
          }
          return;
        }
      }

      this._applyBallPose(elapsed);
      return;
    }

    let moving = false;
    let turning = false;

    if (!isPaused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 3.2,
        minAlign: 0.32,
        walkSpeed: 0.22,
        defaultTargetFn: () => ({
          x: -1.35 + Math.random() * 2.5,
          z: -0.15 + Math.random() * 1.1
        })
      });
    } else if (!isHovered && faceYaw !== null) {
      turning = turnSegmentedChainTowardYaw(this, dt, faceYaw, 3.6);
    }

    const activeMove = moving || turning || Boolean(this.isTurning);
    const targetFactor = activeMove ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 6);

    // 1. Update Cephalon (head) node + subtle idle glance
    const headNode = this.nodes[0];
    const headGroundY = this.sampleGroundY(this.pos.x, this.pos.z);
    const idleGlance = moving ? 0 : Math.sin(elapsed * 1.1 + this.phaseOffset) * 0.08;
    const headYaw = this.yaw + idleGlance;
    headNode.pos.set(this.pos.x, headGroundY + headNode.rideHeight, this.pos.z);
    headNode.yaw = headYaw;

    const fwdX = Math.sin(headYaw) * 0.09;
    const fwdZ = Math.cos(headYaw) * 0.09;
    const headPitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.18
      ),
      -0.36,
      0.36
    );
    headNode.mesh.position.copy(headNode.pos);
    headNode.mesh.rotation.set(headPitch, headYaw, 0);
    headNode.mesh.updateMatrixWorld(true);

    const antFreq = moving ? 7.5 : 2.6;
    const antAmp = moving ? 0.2 : 0.09;
    this.antennae.forEach((a, idx) => {
      const ph = elapsed * antFreq + idx * 1.7 + this.phaseOffset;
      a.basePivot.rotation.y = a.side * (0.2 + Math.sin(ph) * antAmp);
      a.basePivot.rotation.x = 0.06 + Math.cos(ph * 1.3) * antAmp * 0.55;
      a.flagellumPivot.rotation.x = 0.24 + Math.sin(ph * 1.6) * antAmp * 0.65;
    });

    // 2. Follow-the-leader distance & angle-constrained spine chain (vertical step clamped to avoid splitting)
    const maxSegmentBend = 0.2;
    for (let i = 1; i < this.nodes.length; i++) {
      const prev = this.nodes[i - 1];
      const curr = this.nodes[i];

      const dx = curr.pos.x - prev.pos.x;
      const dz = curr.pos.z - prev.pos.z;
      let segBackYaw = Math.atan2(-dx, -dz);

      let bend = segBackYaw - prev.yaw;
      while (bend > Math.PI) bend -= Math.PI * 2;
      while (bend < -Math.PI) bend += Math.PI * 2;
      if (Math.abs(bend) > maxSegmentBend) {
        segBackYaw = prev.yaw + Math.sign(bend) * maxSegmentBend;
      }

      curr.yaw = segBackYaw;
      const nx = prev.pos.x - Math.sin(segBackYaw) * curr.spacing;
      const nz = prev.pos.z - Math.cos(segBackYaw) * curr.spacing;
      const rawNy = this.sampleGroundY(nx, nz) + curr.rideHeight;
      const ny = THREE.MathUtils.clamp(rawNy, prev.pos.y - 0.022, prev.pos.y + 0.022);
      curr.pos.set(nx, ny, nz);

      const sFwdX = Math.sin(segBackYaw) * 0.07;
      const sFwdZ = Math.cos(segBackYaw) * 0.07;
      const segPitch = THREE.MathUtils.clamp(
        Math.atan2(
          this.sampleGroundY(nx - sFwdX, nz - sFwdZ) - this.sampleGroundY(nx + sFwdX, nz + sFwdZ),
          0.14
        ),
        -0.36,
        0.36
      );
      const subtleRoll = moving ? Math.sin(this.wavePhase + i * 0.65) * 0.022 * this.speedFactor : 0;

      curr.mesh.position.copy(curr.pos);
      curr.mesh.rotation.set(segPitch, segBackYaw, subtleRoll);
      curr.mesh.updateMatrixWorld(true);
    }

    // 3. Metachronal Wave Gait across all 7 Pereonite leg pairs (14 IK legs)
    if (activeMove) {
      this.wavePhase += dt * 11.5 * Math.max(0.4, this.speedFactor);
    }

    const velLead = moving
      ? new THREE.Vector3(Math.sin(this.yaw) * 0.05, 0, Math.cos(this.yaw) * 0.05)
      : null;

    this.legPairs.forEach((pairInfo, pairIndex) => {
      const node = this.nodes[pairIndex + 1];
      pairInfo.pair.forEach((leg, sideIdx) => {
        const ideal = leg.computeIdealWorldFoot(node.mesh, this.sampleGroundY, velLead);
        const stretch = leg.plantedPos.distanceTo(ideal);

        const waveVal = Math.sin(this.wavePhase + (6 - pairIndex) * 0.88 + sideIdx * Math.PI * 0.6);
        if (!leg.stepping && ((activeMove && waveVal > 0.62 && stretch > 0.02) || stretch > 0.08)) {
          leg.startStep(ideal);
        }
        leg.advance(dt, node.mesh);
      });
    });
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.carapaceTex.dispose();
    this.carapaceRoughTex.dispose();
    if (this.duckyYellowTex) this.duckyYellowTex.dispose();
    if (this.duckyYellowRoughTex) this.duckyYellowRoughTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 2. SEVEN-SPOT LADYBUG (Coccinella septempunctata)
 *    - Head-first +Z alignment
 *    - Luminous sunlit orange-vermilion elytra with authentic 1-4-2 seven-spot layout
 *    - Smoothly nested black pronotum with crisp cream anterolateral corner patches
 *    - Black head with pale inner-eye forehead dots + 2 short clavate antennae
 *    - EXACTLY 6 slender black-brown thoracic IK legs (3 pairs)
 *    - Strict Alternating Tripod Gait (L0+R1+L2 vs R0+L1+R2)
 * ============================================================================ */

function drawSoftSpot(ctx, x, y, rx, ry, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const g = ctx.createRadialGradient(0, 0, Math.min(rx, ry) * 0.72, 0, 0, Math.max(rx, ry));
  g.addColorStop(0, 'rgba(20, 14, 12, 1)');
  g.addColorStop(0.84, 'rgba(24, 17, 14, 0.96)');
  g.addColorStop(1, 'rgba(35, 20, 12, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function createLadybugElytraTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Glossy scarlet-vermilion red elytra matching Thomas Shahan's Coccinella septempunctata photo
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.44, 22, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, '#e83d0d');
  grad.addColorStop(0.36, '#d42b06');
  grad.addColorStop(0.74, '#b81e04');
  grad.addColorStop(1.0, '#851203');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;

  // Fine central elytral suture seam
  ctx.strokeStyle = 'rgba(24, 14, 12, 0.88)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx, 16);
  ctx.lineTo(cx, size - 16);
  ctx.stroke();

  // Scutellum (small black triangle at front top of suture)
  ctx.fillStyle = '#141110';
  ctx.beginPath();
  ctx.moveTo(cx - 22, 32);
  ctx.lineTo(cx + 22, 32);
  ctx.lineTo(cx, 72);
  ctx.closePath();
  ctx.fill();

  // Crisp ivory-white triangular flashes flanking the scutellum
  ctx.fillStyle = 'rgba(250, 244, 224, 0.96)';
  ctx.beginPath();
  ctx.ellipse(cx - 25, 50, 12.5, 6, -0.35, 0, Math.PI * 2);
  ctx.ellipse(cx + 25, 50, 12.5, 6, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Authentic 1-4-2 Seven-Spot Layout with organic soft-feathered edges
  const spots = [
    [0, 108, 32, 27, 0], // Spot 1 (shared central scutellar spot)
    [-90, 232, 35, 31, -0.2], // Spot 2 (mid-inner left)
    [90, 232, 35, 31, 0.2], // Spot 3 (mid-inner right)
    [-178, 256, 27, 31, -0.4], // Spot 4 (mid-outer left)
    [178, 256, 27, 31, 0.4], // Spot 5 (mid-outer right)
    [-94, 368, 31, 28, 0.18], // Spot 6 (posterior left)
    [94, 368, 31, 28, -0.18] // Spot 7 (posterior right)
  ];

  spots.forEach(([ox, y, rx, ry, rot]) => {
    drawSoftSpot(ctx, cx + ox, y, rx, ry, rot);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlanarTopDomeGeometry(
  radiusX,
  heightY,
  radiusZ,
  phiStart = 0,
  phiLength = Math.PI * 2,
  widthSegments = 36
) {
  const geo = new THREE.SphereGeometry(
    1,
    widthSegments,
    22,
    phiStart,
    phiLength,
    0,
    Math.PI * 0.52
  );
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);

    pos.setXYZ(i, vx * radiusX, vy * heightY, vz * radiusZ);
    const u = 0.5 + vx * 0.46;
    const v = 0.5 + vz * 0.46;
    uv.setXY(i, u, v);
  }
  geo.computeVertexNormals();
  return geo;
}

function createPronotumTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181412';
  ctx.fillRect(0, 0, size, size);

  // Two crisp soft-edged pale cream-white anterolateral corner patches
  [
    [38, 68, -0.35],
    [size - 38, 68, 0.35]
  ].forEach(([px, py, rot]) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(0, 0, 12, 0, 0, 32);
    g.addColorStop(0, '#faf4e0');
    g.addColorStop(0.85, '#f4ebd0');
    g.addColorStop(1, 'rgba(24, 20, 18, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, 34, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CoccinellaRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.elytraTex = createLadybugElytraTexture();
    this.pronotumTex = createPronotumTexture();

    this.elytraMat = new THREE.MeshPhysicalMaterial({
      map: this.elytraTex,
      roughness: 0.11,
      metalness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.95,
      side: THREE.DoubleSide
    });
    this.wingMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2c20,
      roughness: 0.25,
      metalness: 0.05,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide
    });
    this.pronotumMat = new THREE.MeshPhysicalMaterial({
      map: this.pronotumTex,
      roughness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      envMapIntensity: 0.9
    });
    this.blackMat = new THREE.MeshPhysicalMaterial({
      color: 0x171312,
      roughness: 0.28,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2
    });
    this.paleSpotMat = new THREE.MeshStandardMaterial({
      color: 0xfaf4e0,
      roughness: 0.36
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: 0x18171a,
      roughness: 0.32
    });
    this.footMat = new THREE.MeshStandardMaterial({
      color: 0x121114,
      roughness: 0.38
    });
    this.antennaMat = new THREE.MeshStandardMaterial({
      color: 0x5c3c28,
      roughness: 0.36
    });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.5 + Math.random() * 1.0;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.18;

    this.activeTripod = 0;
    this.tripodCooldown = 0;
    this.legs = [];
    this.wingOpenBlend = 0;
    this.geometriesToDispose = [];

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Subtle dark glossy dorsal abdomen dome beneath the hinged elytra
    const innerAbdGeo = new THREE.SphereGeometry(1, 16, 10);
    this.geometriesToDispose.push(innerAbdGeo);
    const innerAbd = new THREE.Mesh(innerAbdGeo, this.blackMat);
    innerAbd.scale.set(0.175, 0.105, 0.215);
    innerAbd.position.set(0, 0.088, -0.04);
    innerAbd.castShadow = true;
    innerAbd.receiveShadow = true;
    this.bodyGroup.add(innerAbd);

    // Delicate smoky-amber translucent hindwing ovals tucked under the elytra
    const wingGeo = new THREE.CircleGeometry(1, 14);
    this.geometriesToDispose.push(wingGeo);
    this.hindWings = [];
    for (const side of [-1, 1]) {
      const wPivot = new THREE.Group();
      wPivot.rotation.order = 'YXZ';
      wPivot.position.set(side * 0.025, 0.148, 0.105);
      wPivot.visible = false;

      const wingMesh = new THREE.Mesh(wingGeo, this.wingMat);
      wingMesh.rotation.x = -Math.PI / 2;
      wingMesh.scale.set(0.095, 0.185, 1);
      wingMesh.position.set(side * 0.045, 0, -0.155);
      wPivot.add(wingMesh);

      this.bodyGroup.add(wPivot);
      this.hindWings.push({ side, pivot: wPivot });
    }

    // Hinged left & right 7-spot elytra dome halves facing strictly +Z
    const leftElytronGeo = createPlanarTopDomeGeometry(0.225, 0.168, 0.25, -Math.PI * 0.5, Math.PI, 20);
    const rightElytronGeo = createPlanarTopDomeGeometry(0.225, 0.168, 0.25, Math.PI * 0.5, Math.PI, 20);
    this.geometriesToDispose.push(leftElytronGeo, rightElytronGeo);

    this.elytraHalves = [];
    for (const [side, geo] of [
      [-1, leftElytronGeo],
      [1, rightElytronGeo]
    ]) {
      const ePivot = new THREE.Group();
      ePivot.rotation.order = 'YXZ';
      ePivot.position.set(0, 0.14, 0.14);

      const halfMesh = new THREE.Mesh(geo, this.elytraMat);
      halfMesh.position.set(0, -0.076, -0.175);
      halfMesh.castShadow = true;
      halfMesh.receiveShadow = true;
      ePivot.add(halfMesh);

      this.bodyGroup.add(ePivot);
      this.elytraHalves.push({ side, pivot: ePivot });
    }

    // Dark ventral thorax/abdomen plate
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), this.blackMat);
    belly.scale.set(0.19, 0.04, 0.22);
    belly.position.set(0, 0.064, -0.025);
    belly.castShadow = true;
    this.bodyGroup.add(belly);

    // Snugly nested Pronotum & Head assembly at front (+Z)
    this.pronotumGroup = new THREE.Group();
    this.pronotumGroup.position.set(0, 0.08, 0.15);
    this.bodyGroup.add(this.pronotumGroup);

    const pronotumGeo = createPlanarTopDomeGeometry(0.158, 0.108, 0.105);
    const pronotum = new THREE.Mesh(pronotumGeo, this.pronotumMat);
    pronotum.position.set(0, -0.015, 0.018);
    pronotum.castShadow = true;
    pronotum.receiveShadow = true;
    this.pronotumGroup.add(pronotum);

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, -0.003, 0.09);
    this.pronotumGroup.add(this.headGroup);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.066, 14, 10), this.blackMat);
    headMesh.scale.set(1.22, 0.78, 0.85);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // 2 small pale forehead dots near inner eye margins
    for (const side of [-1, 1]) {
      const fSpot = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), this.paleSpotMat);
      fSpot.position.set(side * 0.032, 0.028, 0.04);
      fSpot.scale.set(1, 0.5, 1);
      this.headGroup.add(fSpot);
    }

    // 1 pair of short clubbed (clavate) dark brown-black antennae
    this.antennae = [];
    for (const side of [-1, 1]) {
      const antPivot = new THREE.Group();
      antPivot.position.set(side * 0.045, 0.002, 0.042);

      const stalk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.0055, 0.046, 6),
        this.antennaMat
      );
      stalk.rotation.x = Math.PI * 0.48;
      stalk.rotation.z = -side * 0.55;
      stalk.position.set(side * 0.015, 0.004, 0.018);
      antPivot.add(stalk);

      const club = new THREE.Mesh(new THREE.SphereGeometry(0.0095, 8, 8), this.antennaMat);
      club.scale.set(1, 0.8, 1.35);
      club.position.set(side * 0.03, 0.008, 0.037);
      antPivot.add(club);

      this.headGroup.add(antPivot);
      this.antennae.push({ side, pivot: antPivot });
    }

    // EXACTLY 6 slender dark thoracic legs (Prothoracic, Mesothoracic, Metathoracic x L/R)
    const legPairs = [
      { zHip: 0.105, zRest: 0.175, xHip: 0.105, xRest: 0.245, poleZ: 0.45 },
      { zHip: 0.005, zRest: 0.015, xHip: 0.12, xRest: 0.28, poleZ: 0.05 },
      { zHip: -0.09, zRest: -0.17, xHip: 0.105, xRest: 0.25, poleZ: -0.45 }
    ];

    legPairs.forEach((pair) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * pair.xHip, 0.068, pair.zHip),
          restFootLocal: new THREE.Vector3(side * pair.xRest, -0.025, pair.zRest),
          poleLocal: new THREE.Vector3(side * 0.85, 0.88, pair.poleZ),
          femurLen: 0.11,
          tibiaLen: 0.122,
          stepHeight: 0.046,
          stepDuration: 0.15,
          legMat: this.legMat,
          jointMat: this.legMat,
          footMat: this.footMat,
          thickness: 0.0085
        });
        this.worldGroup.add(leg.group);
        this.legs.push(leg);
      }
    });
  }

  _snapToGround() {
    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.bodyGroup.updateMatrixWorld(true);
    this.legs.forEach((leg) => leg.snapToRest(this.bodyGroup, this.sampleGroundY));
  }

  getHeadWorldPos() {
    return this.pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.pos.clone();
  }

  isCurled() {
    return false;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    const paused = isPaused || isHovered;
    let moving = false;

    if (!paused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 4.2,
        minAlign: 0,
        defaultTargetFn: () => ({
          x: -1.1 + Math.random() * 2.5,
          z: -0.15 + Math.random() * 1.1
        })
      });
    } else if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 4.4);
    }

    const targetFactor = moving || Boolean(this.isTurning) ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 6);

    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    const fwdX = Math.sin(this.yaw) * 0.14;
    const fwdZ = Math.cos(this.yaw) * 0.14;
    const slopePitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.28
      ),
      -0.36,
      0.36
    );
    const anyStepping = this.legs.some((l) => l.stepping);
    const gaitRoll = anyStepping ? (this.activeTripod === 0 ? 0.03 : -0.03) : 0;
    const idleHeave = Math.sin(elapsed * 2.4 + this.phaseOffset) * 0.0025;

    this.bodyGroup.position.set(this.pos.x, gy + idleHeave, this.pos.z);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.rotation.z += (gaitRoll - this.bodyGroup.rotation.z) * Math.min(1, dt * 10);
    this.bodyGroup.updateMatrixWorld(true);

    const headSearch = moving
      ? Math.sin(elapsed * 5 + this.phaseOffset) * 0.05
      : Math.sin(elapsed * 1.4 + this.phaseOffset) * 0.15;
    this.pronotumGroup.rotation.y = headSearch * 0.55;
    this.headGroup.rotation.y = headSearch * 0.7;
    this.headGroup.rotation.x = Math.sin(elapsed * 2.1 + this.phaseOffset) * 0.06;

    this.antennae.forEach((a, idx) => {
      const f = moving ? 10 : 4;
      a.pivot.rotation.y = a.side * (0.1 + Math.sin(elapsed * f + idx * 1.5) * 0.15);
      a.pivot.rotation.x = Math.cos(elapsed * f * 1.2 + idx) * 0.11;
    });

    const wingTarget = isHovered ? 1 : 0;
    const wingRate = isHovered ? 7.5 : 5.5;
    this.wingOpenBlend += (wingTarget - this.wingOpenBlend) * Math.min(1, dt * wingRate);
    const wb = this.wingOpenBlend;
    const w = wb * wb * (3 - 2 * wb);
    const flutter = Math.sin(elapsed * 34 + this.phaseOffset) * 0.045 * w;

    this.elytraHalves.forEach((h) => {
      h.pivot.rotation.y = -h.side * 0.34 * w;
      h.pivot.rotation.x = 0.28 * w + flutter;
      h.pivot.rotation.z = h.side * 0.16 * w;
    });
    this.hindWings.forEach((hw, idx) => {
      hw.pivot.visible = w > 0.06;
      if (hw.pivot.visible) {
        hw.pivot.rotation.y = -hw.side * (0.18 + 0.42 * w);
        hw.pivot.rotation.x = 0.14 * w + Math.sin(elapsed * 52 + idx * 1.4) * 0.12 * w;
        hw.pivot.scale.setScalar(0.55 + 0.45 * w);
      }
    });

    const tripods = [
      [0, 3, 4],
      [1, 2, 5]
    ];
    const velLead = moving
      ? new THREE.Vector3(Math.sin(this.yaw) * 0.072, 0, Math.cos(this.yaw) * 0.072)
      : null;

    this.tripodCooldown -= dt;
    const currentGroup = tripods[this.activeTripod];
    const currentGroupStepping = currentGroup.some((idx) => this.legs[idx].stepping);

    if (!currentGroupStepping && this.tripodCooldown <= 0) {
      const nextTripod = 1 - this.activeTripod;
      const candidateIndices = tripods[nextTripod];
      let maxStretch = 0;
      const idealTargets = new Map();

      candidateIndices.forEach((idx) => {
        const leg = this.legs[idx];
        const ideal = leg.computeIdealWorldFoot(this.bodyGroup, this.sampleGroundY, velLead);
        idealTargets.set(idx, ideal);
        const d = leg.plantedPos.distanceTo(ideal);
        if (d > maxStretch) maxStretch = d;
      });

      if (maxStretch > 0.03) {
        this.activeTripod = nextTripod;
        this.tripodCooldown = 0.05;
        candidateIndices.forEach((idx) => {
          this.legs[idx].startStep(idealTargets.get(idx));
        });
      }
    }

    this.legs.forEach((leg) => leg.advance(dt, this.bodyGroup));
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.elytraTex.dispose();
    this.pronotumTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 3. GARDEN SNAIL (Cornu aspersum)
 *    - Muscular gliding foot (0 legs) with gentle pedal-wave undulation
 *    - Dextral logarithmic spiral shell (~4 whorls) with chestnut & cream bands
 *    - 2 tall upper eyestalks (hover-retractable) + 2 lower oral feelers
 * ============================================================================ */

function createSnailShellTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Warm golden-ochre to chestnut-walnut spiral bands
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, '#b88f54');
  vGrad.addColorStop(0.2, '#6e4422');
  vGrad.addColorStop(0.36, '#d9be88');
  vGrad.addColorStop(0.55, '#4a2c16');
  vGrad.addColorStop(0.74, '#c49b5f');
  vGrad.addColorStop(0.9, '#6e4422');
  vGrad.addColorStop(1.0, '#8d6238');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Diagonal cream-ochre flame mottling & walnut zigzags across u = 0 .. 0.94
  const bodyEnd = w * 0.94;
  for (let i = 0; i < 82; i++) {
    const x = (i / 82) * bodyEnd + (Math.random() - 0.5) * 5;
    const y = Math.random() * h;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(235, 212, 164, 0.56)' : 'rgba(54, 30, 14, 0.52)';
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + Math.random() * 6, 14 + Math.random() * 28, 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle fine vertical axial growth lines across spiral surface
  ctx.strokeStyle = 'rgba(42, 24, 12, 0.2)';
  ctx.lineWidth = 1.5;
  for (let gx = 8; gx < bodyEnd; gx += 7) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx + 2, h);
    ctx.stroke();
  }

  // Reflected ivory-cream adult peristome lip along the aperture mouth (u = 0.94 .. 1.0)
  const lipGrad = ctx.createLinearGradient(bodyEnd - 6, 0, w, 0);
  lipGrad.addColorStop(0.0, 'rgba(243, 234, 210, 0)');
  lipGrad.addColorStop(0.32, '#f3ead2');
  lipGrad.addColorStop(1.0, '#fff9ea');
  ctx.fillStyle = lipGrad;
  ctx.fillRect(bodyEnd - 6, 0, w - (bodyEnd - 6), h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createSnailSkinTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0.0, '#cec09b');
  g.addColorStop(0.2, '#a3936b');
  g.addColorStop(0.5, '#7e704c');
  g.addColorStop(0.8, '#a3936b');
  g.addColorStop(1.0, '#cec09b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Soft pebbled gastropod skin tubercles
  for (let i = 0; i < 180; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const r = 2 + Math.random() * 4.5;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(232, 222, 192, 0.35)' : 'rgba(72, 62, 40, 0.28)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGroveSnailShellTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Sunny buttercup-yellow semi-glossy base
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, '#f2cf38');
  vGrad.addColorStop(0.45, '#f6d84c');
  vGrad.addColorStop(0.8, '#e8bc28');
  vGrad.addColorStop(1.0, '#d8a61d');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  const bodyEnd = w * 0.94;
  // Crisp dark chocolate-brown spiral bands across visible upper & mid whorls (Cepaea nemoralis)
  const bands = [
    [h * 0.08, 22],
    [h * 0.24, 28],
    [h * 0.4, 24],
    [h * 0.72, 26],
    [h * 0.88, 20]
  ];
  ctx.fillStyle = '#24140a';
  bands.forEach(([cy, bw]) => {
    ctx.fillRect(10, cy - bw * 0.5, bodyEnd - 10, bw);
  });

  // Subtle pale sheen highlights & fine growth striae
  ctx.strokeStyle = 'rgba(255, 250, 224, 0.22)';
  ctx.lineWidth = 1.4;
  for (let gx = 10; gx < bodyEnd; gx += 8) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx + 1.5, h);
    ctx.stroke();
  }

  // Signature dark espresso-brown aperture lip (peristome) at u = 0.94 .. 1.0
  const lipGrad = ctx.createLinearGradient(bodyEnd - 5, 0, w, 0);
  lipGrad.addColorStop(0.0, 'rgba(43, 26, 16, 0)');
  lipGrad.addColorStop(0.3, '#3b2213');
  lipGrad.addColorStop(1.0, '#231309');
  ctx.fillStyle = lipGrad;
  ctx.fillRect(bodyEnd - 5, 0, w - (bodyEnd - 5), h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createGroveSnailSkinTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, size, 0);
  g.addColorStop(0.0, '#dfca8a');
  g.addColorStop(0.25, '#bfa560');
  g.addColorStop(0.5, '#968247');
  g.addColorStop(0.75, '#bfa560');
  g.addColorStop(1.0, '#dfca8a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 160; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const r = 2 + Math.random() * 4;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(246, 232, 184, 0.34)' : 'rgba(92, 76, 38, 0.24)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSnailShellGeometry() {
  const uSteps = 96;
  const vSteps = 22;
  const turns = 3.75; // Ends at theta = 7.5*PI (-PI/2): aperture at bottom, facing strictly +Z forward
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps; // 0 = spire apex (+X), 1 = mature aperture lip (+Z)
    const theta = u * turns * Math.PI * 2;
    const expFactor = Math.pow(u, 2.05);
    const lipFlare = u > 0.94 ? Math.sin(((u - 0.94) / 0.06) * Math.PI * 0.5) * 0.011 : 0;
    const tubeR = 0.008 + expFactor * 0.098 + lipFlare;
    const helixR = Math.pow(u, 1.85) * 0.056;

    // Compact rounded dextral spire to the snail's right (+X)
    const cx = (1 - Math.pow(u, 1.35)) * 0.138 - 0.024;
    const cy = Math.sin(theta) * helixR;
    const cz = Math.cos(theta) * helixR;

    const radY = Math.sin(theta);
    const radZ = Math.cos(theta);

    for (let j = 0; j <= vSteps; j++) {
      const v = j / vSteps;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const x = cx + sinP * tubeR * 1.12;
      const y = cy + radY * cosP * tubeR * 0.98;
      const z = cz + radZ * cosP * tubeR * 0.98;

      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const row = vSteps + 1;
  for (let i = 0; i < uSteps; i++) {
    for (let j = 0; j < vSteps; j++) {
      const a = i * row + j;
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
  return {
    geo,
    apertureCenter: new THREE.Vector3(-0.024, -0.056, 0),
    apertureRadius: 0.108
  };
}

export class CornuRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId, variant = 'cornu-aspersum' }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.variant = variant;
    this.isGrove = variant === 'cepaea-nemoralis';
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.shellTex = this.isGrove ? createGroveSnailShellTexture() : createSnailShellTexture();
    this.skinTex = this.isGrove ? createGroveSnailSkinTexture() : createSnailSkinTexture();
    this.geometriesToDispose = [];

    this.shellMat = new THREE.MeshPhysicalMaterial({
      map: this.shellTex,
      roughness: this.isGrove ? 0.18 : 0.24,
      clearcoat: this.isGrove ? 0.88 : 0.78,
      clearcoatRoughness: this.isGrove ? 0.12 : 0.16,
      envMapIntensity: 0.72,
      side: THREE.DoubleSide
    });
    this.skinMat = new THREE.MeshPhysicalMaterial({
      map: this.skinTex,
      roughness: 0.36,
      clearcoat: 0.48,
      clearcoatRoughness: 0.22
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x110e0c,
      roughness: 0.08,
      clearcoat: 1.0
    });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.5 + Math.random() * 1.0;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.18;
    this.retractBlend = 0; // 0 = extended, 1 = cozy shell recoil on hover
    this.retractHoldTimer = 0;

    this._buildBody();
    this._syncGroundPose();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Sculpted plump elongated muscular gliding foot touching Y = 0 cleanly
    const footGeo = new THREE.SphereGeometry(1, 24, 16);
    const fp = footGeo.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const vx = fp.getX(i);
      const vy = fp.getY(i);
      const vz = fp.getZ(i);
      // Taper tail behind (-Z), gently flare sole skirt flat on bottom
      const tailTaper = vz < 0 ? 1 - Math.abs(vz) * 0.42 : 1 - vz * 0.18;
      const sx = vx * 0.102 * tailTaper;
      const sy =
        vy > 0
          ? vy * 0.08 * (1 + Math.max(0, 0.25 - Math.abs(vz + 0.12)) * 0.4)
          : Math.max(-0.002, vy * 0.012);
      const sz = vz * 0.305;
      fp.setXYZ(i, sx, sy, sz);
    }
    footGeo.computeVertexNormals();
    this.geometriesToDispose.push(footGeo);

    this.footMesh = new THREE.Mesh(footGeo, this.skinMat);
    this.footMesh.position.set(0, 0.002, -0.02);
    this.footMesh.castShadow = true;
    this.footMesh.receiveShadow = true;
    this.bodyGroup.add(this.footMesh);

    // Plump globular dextral coiled shell seated flush over the muscular foot
    const { geo: shellGeo, apertureCenter } = createSnailShellGeometry();
    this.geometriesToDispose.push(shellGeo);
    this.shellGroup = new THREE.Group();
    this.shellGroup.position.set(0.014, 0.168, -0.068);
    this.shellGroup.rotation.set(-0.24, -0.22, -0.2);
    this.shellGroup.scale.setScalar(1.22);
    const shellMesh = new THREE.Mesh(shellGeo, this.shellMat);
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    this.shellGroup.add(shellMesh);

    // Dark shadowed inner collar plug fills the aperture throat seamlessly
    const plugGeo = new THREE.SphereGeometry(0.088, 14, 10);
    this.geometriesToDispose.push(plugGeo);
    const plugMesh = new THREE.Mesh(
      plugGeo,
      new THREE.MeshStandardMaterial({ color: this.isGrove ? 0x3a2a1a : 0x4d4330, roughness: 0.65 })
    );
    plugMesh.position.set(apertureCenter.x, apertureCenter.y, apertureCenter.z - 0.035);
    plugMesh.scale.set(0.95, 0.92, 1.05);
    this.shellGroup.add(plugMesh);

    this.bodyGroup.add(this.shellGroup);

    // Head cluster + 2 upper eyestalk tentacles + 2 lower oral feelers
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 0.056, 0.215);
    this.bodyGroup.add(this.headPivot);

    this.upperTentacles = [];
    this.lowerFeelers = [];
    for (const side of [-1, 1]) {
      // Upper eyestalk (ommatophore)
      const stalkPivot = new THREE.Group();
      stalkPivot.position.set(side * 0.03, 0.016, 0.036);
      const stalkGeo = new THREE.CylinderGeometry(0.006, 0.0105, 0.128, 8);
      stalkGeo.translate(0, 0.064, 0);
      this.geometriesToDispose.push(stalkGeo);
      const stalkMesh = new THREE.Mesh(stalkGeo, this.skinMat);
      stalkMesh.rotation.x = 0.68;
      stalkMesh.rotation.z = -side * 0.36;
      stalkMesh.castShadow = true;

      const tipEye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), this.eyeMat);
      tipEye.position.set(0, 0.128, 0);
      stalkMesh.add(tipEye);

      stalkPivot.add(stalkMesh);
      this.headPivot.add(stalkPivot);
      this.upperTentacles.push({ side, stalkPivot, stalkMesh });

      // Lower short sensory feeler
      const feelerPivot = new THREE.Group();
      feelerPivot.position.set(side * 0.025, -0.014, 0.05);
      const feelerGeo = new THREE.CylinderGeometry(0.004, 0.007, 0.055, 6);
      feelerGeo.translate(0, 0.027, 0);
      this.geometriesToDispose.push(feelerGeo);
      const feelerMesh = new THREE.Mesh(feelerGeo, this.skinMat);
      feelerMesh.rotation.x = 1.24;
      feelerMesh.rotation.z = -side * 0.42;
      feelerPivot.add(feelerMesh);
      this.headPivot.add(feelerPivot);
      this.lowerFeelers.push({ side, feelerPivot });
    }
  }

  _syncGroundPose() {
    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.bodyGroup.updateMatrixWorld(true);
  }

  getHeadWorldPos() {
    return this.pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.pos.clone();
  }

  isCurled() {
    return this.retractBlend > 0.6;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    if (isHovered) {
      this.retractHoldTimer = 0.45;
    } else {
      this.retractHoldTimer = Math.max(0, this.retractHoldTimer - dt);
    }
    const wantRetract = isHovered || this.retractHoldTimer > 0;

    let moving = false;
    if (!isPaused && !wantRetract && this.retractBlend < 0.25) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 1.8,
        minAlign: 0.15,
        walkSpeed: 0.085,
        defaultTargetFn: () => ({
          x: -1.35 + Math.random() * 2.5,
          z: -0.25 + Math.random() * 1.3
        })
      });
    } else if (isPaused && !wantRetract && this.retractBlend < 0.25 && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 3.2);
    }

    const targetFactor = moving || Boolean(this.isTurning) ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 5);

    const retractTarget = wantRetract ? 1 : 0;
    const retractRate = wantRetract ? 3.4 : 1.7;
    this.retractBlend += (retractTarget - this.retractBlend) * Math.min(1, dt * retractRate);
    const rb = this.retractBlend;
    const r = rb * rb * (3 - 2 * rb);
    const t1 = THREE.MathUtils.clamp(r / 0.52, 0, 1);
    const t2 = THREE.MathUtils.clamp((r - 0.16) / 0.84, 0, 1);

    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    const fwdX = Math.sin(this.yaw) * 0.16;
    const fwdZ = Math.cos(this.yaw) * 0.16;
    const slopePitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.32
      ),
      -0.36,
      0.36
    );

    const pedalWave = moving ? Math.sin(elapsed * 4.8 + this.phaseOffset) * 0.032 * this.speedFactor : 0;
    this.footMesh.position.set(
      0,
      THREE.MathUtils.lerp(0.002, 0.028, t2),
      THREE.MathUtils.lerp(-0.02, -0.075, t2)
    );
    this.footMesh.scale.set(
      THREE.MathUtils.lerp(1 - pedalWave * 0.4, 0.48, t2),
      THREE.MathUtils.lerp(1 + pedalWave * 0.35, 0.65, t2),
      THREE.MathUtils.lerp(1 + pedalWave, 0.22, t2)
    );

    this.shellGroup.position.y = THREE.MathUtils.lerp(0.168, 0.142, t2);
    this.shellGroup.rotation.x =
      THREE.MathUtils.lerp(-0.24, -0.06, t2) +
      (moving ? Math.sin(elapsed * 4.8 + this.phaseOffset) * 0.025 * (1 - r) : 0);
    this.shellGroup.rotation.z = THREE.MathUtils.lerp(-0.2, -0.14, t2);

    const headPull = THREE.MathUtils.clamp(r / 0.72, 0, 1);
    this.headPivot.position.set(
      0,
      THREE.MathUtils.lerp(0.056, 0.044, headPull),
      THREE.MathUtils.lerp(0.215, -0.025, headPull)
    );
    this.headPivot.visible = r < 0.72;

    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 6);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.updateMatrixWorld(true);

    const ext = 1 - t1;
    this.upperTentacles.forEach((t, idx) => {
      const sway = Math.sin(elapsed * 1.9 + idx * 1.4 + this.phaseOffset) * 0.08 * ext;
      t.stalkPivot.scale.setScalar(0.03 + ext * 0.97);
      t.stalkMesh.rotation.x = THREE.MathUtils.lerp(1.38, 0.68, ext) + sway;
      t.stalkMesh.rotation.z = -t.side * (0.36 + sway * 0.5);
    });
    this.lowerFeelers.forEach((f, idx) => {
      f.feelerPivot.scale.setScalar(0.03 + ext * 0.97);
      f.feelerPivot.rotation.y =
        f.side * 0.1 + Math.sin(elapsed * 3.1 + idx * 1.9 + this.phaseOffset) * 0.14 * ext;
    });
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.shellTex.dispose();
    this.skinTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 4. BOLD JUMPING SPIDER (Phidippus audax)
 *    - Velvety black boxy cephalothorax + 8 glossy eyes (2 giant front AME)
 *    - Iridescent metallic emerald-green chelicerae + fuzzy pale-tipped pedipalps
 *    - Banded black-and-ash 8 jointed IK legs (4 pairs), alternating tetrapod gait
 *    - White-spotted black abdomen + alert head swivels & periodic walkable hops
 * ============================================================================ */

function createPhidippusAbdomenTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Rich velvety jet-black abdomen
  const g = ctx.createRadialGradient(size * 0.5, size * 0.4, 24, size * 0.5, size * 0.5, size * 0.55);
  g.addColorStop(0.0, '#2a282c');
  g.addColorStop(0.65, '#19171a');
  g.addColorStop(1.0, '#100e11');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Crisp white/ivory front basal crescent band (near v=0 / anterior)
  ctx.strokeStyle = 'rgba(246, 244, 236, 0.92)';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, 88, 62, Math.PI * 1.16, Math.PI * 1.84);
  ctx.stroke();

  // Iconic large central white triangular spot of Phidippus audax
  ctx.fillStyle = '#faf8f0';
  ctx.beginPath();
  ctx.moveTo(cx, 92);
  ctx.lineTo(cx - 26, 136);
  ctx.lineTo(cx + 26, 136);
  ctx.closePath();
  ctx.fill();

  // Two crisp white rear lateral dots
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 34, 168, 11, 14, side * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PhidippusRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.abdomenTex = createPhidippusAbdomenTexture();
    this.geometriesToDispose = [];

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1c1a1e,
      roughness: 0.72
    });
    this.abdomenMat = new THREE.MeshStandardMaterial({
      map: this.abdomenTex,
      roughness: 0.74
    });
    this.cheliceraMat = new THREE.MeshPhysicalMaterial({
      color: 0x1bd47a,
      emissive: 0x062e1a,
      emissiveIntensity: 0.35,
      metalness: 0.78,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x070606,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04
    });
    this.legDarkMat = new THREE.MeshStandardMaterial({
      color: 0x1f1d22,
      roughness: 0.56
    });
    this.bandMat = new THREE.MeshStandardMaterial({
      color: 0xa29d98,
      roughness: 0.58
    });
    this.footMat = new THREE.MeshStandardMaterial({
      color: 0x151417,
      roughness: 0.5
    });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.45 + Math.random() * 0.9;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.18;

    this.activeTetrapod = 0;
    this.gaitCooldown = 0;
    this.legs = [];

    this.hopState = null; // { startPos, endPos, elapsed, duration, arcHeight }
    this.hopCooldown = 5.0 + Math.random() * 4.5;
    this.alertBlend = 0;

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Prosoma (wide boxy jumping-spider cephalothorax facing +Z)
    this.prosomaGroup = new THREE.Group();
    this.prosomaGroup.position.set(0, 0.105, 0.055);
    this.bodyGroup.add(this.prosomaGroup);

    const prosomaGeo = new THREE.SphereGeometry(1, 20, 14);
    this.geometriesToDispose.push(prosomaGeo);
    const prosomaMesh = new THREE.Mesh(prosomaGeo, this.bodyMat);
    prosomaMesh.scale.set(0.118, 0.088, 0.125);
    prosomaMesh.castShadow = true;
    prosomaMesh.receiveShadow = true;
    this.prosomaGroup.add(prosomaMesh);

    // 8 authentic Salticidae eyes (2 large front AME, 2 flanking ALE, 4 upper-side PME/PLE)
    const eyeSpecs = [
      { x: 0.036, y: 0.022, z: 0.115, r: 0.032 }, // Huge principal AME telephoto eyes
      { x: 0.076, y: 0.024, z: 0.098, r: 0.018 }, // ALE
      { x: 0.068, y: 0.044, z: 0.048, r: 0.01 }, // PME
      { x: 0.084, y: 0.046, z: -0.008, r: 0.015 } // PLE
    ];
    eyeSpecs.forEach((es) => {
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(es.r, 12, 12), this.eyeMat);
        eye.position.set(side * es.x, es.y, es.z);
        this.prosomaGroup.add(eye);
      }
    });

    // Iridescent emerald-green chelicerae + fuzzy pale-tipped pedipalps
    this.pedipalps = [];
    for (const side of [-1, 1]) {
      const chel = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), this.cheliceraMat);
      chel.scale.set(0.024, 0.038, 0.024);
      chel.position.set(side * 0.026, -0.022, 0.112);
      chel.castShadow = true;
      this.prosomaGroup.add(chel);

      const palpPivot = new THREE.Group();
      palpPivot.position.set(side * 0.056, -0.018, 0.105);
      const palpMesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.012, 0.034, 4, 8),
        this.bandMat
      );
      palpMesh.rotation.x = 0.65;
      palpMesh.rotation.z = side * 0.35;
      palpMesh.position.set(0, -0.015, 0.016);
      palpPivot.add(palpMesh);
      this.prosomaGroup.add(palpPivot);
      this.pedipalps.push({ side, pivot: palpPivot });
    }

    // Plump white-spotted abdomen behind cephalothorax
    this.abdomenGroup = new THREE.Group();
    this.abdomenGroup.position.set(0, 0.115, -0.165);
    this.bodyGroup.add(this.abdomenGroup);

    const abdGeo = new THREE.SphereGeometry(1, 22, 16);
    const abdPos = abdGeo.attributes.position;
    const abdUv = abdGeo.attributes.uv;
    for (let i = 0; i < abdPos.count; i++) {
      const vx = abdPos.getX(i);
      const vy = abdPos.getY(i);
      const vz = abdPos.getZ(i);
      if (vy >= 0) {
        abdUv.setXY(i, 0.5 + vx * 0.46, 0.5 + vz * 0.46);
      } else {
        abdUv.setXY(i, 0.04, 0.04);
      }
    }
    abdUv.needsUpdate = true;
    this.geometriesToDispose.push(abdGeo);
    const abdMesh = new THREE.Mesh(abdGeo, this.abdomenMat);
    abdMesh.scale.set(0.145, 0.115, 0.165);
    abdMesh.castShadow = true;
    abdMesh.receiveShadow = true;
    this.abdomenGroup.add(abdMesh);

    // EXACTLY 8 jointed IK legs (Pairs I..IV x Left/Right) with pale ash bands
    const pairSpecs = [
      { zHip: 0.115, zRest: 0.24, xHip: 0.088, xRest: 0.245, poleZ: 0.62, lenMul: 1.15, thick: 0.011 },
      { zHip: 0.068, zRest: 0.115, xHip: 0.105, xRest: 0.285, poleZ: 0.22, lenMul: 1.0, thick: 0.0095 },
      { zHip: 0.02, zRest: -0.025, xHip: 0.102, xRest: 0.275, poleZ: -0.2, lenMul: 0.98, thick: 0.009 },
      { zHip: -0.028, zRest: -0.17, xHip: 0.088, xRest: 0.255, poleZ: -0.62, lenMul: 1.08, thick: 0.0095 }
    ];

    pairSpecs.forEach((ps) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * ps.xHip, 0.088, ps.zHip),
          restFootLocal: new THREE.Vector3(side * ps.xRest, -0.02, ps.zRest),
          poleLocal: new THREE.Vector3(side * 0.86, 0.92, ps.poleZ),
          femurLen: 0.125 * ps.lenMul,
          tibiaLen: 0.145 * ps.lenMul,
          stepHeight: 0.052,
          stepDuration: 0.115,
          legMat: this.legDarkMat,
          jointMat: this.bandMat,
          footMat: this.footMat,
          thickness: ps.thick
        });
        this.worldGroup.add(leg.group);
        this.legs.push(leg);
      }
    });
  }

  _snapToGround() {
    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.bodyGroup.updateMatrixWorld(true);
    this.legs.forEach((leg) => leg.snapToRest(this.bodyGroup, this.sampleGroundY));
  }

  getHeadWorldPos() {
    return this.pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.pos.clone();
  }

  isCurled() {
    return false;
  }

  _tryStartHop(hopDist = 0.34, allowInPlace = false, inPlaceOnly = false) {
    if (!inPlaceOnly && this.walkZone) {
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const midX = this.pos.x + fx * hopDist * 0.5;
      const midZ = this.pos.z + fz * hopDist * 0.5;
      const endX = this.pos.x + fx * hopDist;
      const endZ = this.pos.z + fz * hopDist;
      if (this.walkZone.isWalkable(midX, midZ) && this.walkZone.isWalkable(endX, endZ)) {
        this.hopState = {
          startPos: this.pos.clone(),
          endPos: new THREE.Vector3(endX, this.sampleGroundY(endX, endZ), endZ),
          elapsed: 0,
          duration: 0.32,
          arcHeight: 0.16
        };
        return true;
      }
    }
    if (allowInPlace) {
      this.hopState = {
        startPos: this.pos.clone(),
        endPos: this.pos.clone(),
        elapsed: 0,
        duration: 0.3,
        arcHeight: 0.15
      };
      return true;
    }
    return false;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    const paused = isPaused || isHovered;
    let moving = false;

    const alertTarget = isHovered ? 1 : 0;
    const alertRate = isHovered ? 6.5 : 4.0;
    this.alertBlend += (alertTarget - this.alertBlend) * Math.min(1, dt * alertRate);
    const ab = this.alertBlend;
    const a = ab * ab * (3 - 2 * ab);

    if (this.hopState) {
      this.hopState.elapsed += dt;
      const u = Math.min(1, this.hopState.elapsed / this.hopState.duration);
      this.pos.lerpVectors(this.hopState.startPos, this.hopState.endPos, u);
      const arcY = Math.sin(u * Math.PI) * (this.hopState.arcHeight || 0.16);
      const groundY = this.sampleGroundY(this.pos.x, this.pos.z);

      this.bodyGroup.position.set(this.pos.x, groundY + arcY, this.pos.z);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(-0.24, 0.18, u);
      this.bodyGroup.rotation.y = this.yaw;
      this.bodyGroup.updateMatrixWorld(true);

      this.legs.forEach((leg) => {
        const tuck = leg.restFootLocal
          .clone()
          .multiplyScalar(0.68)
          .add(new THREE.Vector3(0, 0.03, 0))
          .applyMatrix4(this.bodyGroup.matrix);
        leg.plantedPos.copy(tuck);
        leg.currentFootPos.copy(tuck);
        leg.stepping = false;
        leg.solveAndApply(this.bodyGroup);
      });

      if (u >= 1) {
        this.hopState = null;
        this.hopCooldown = 5.5 + Math.random() * 5.0;
        this._snapToGround();
      }
      return;
    }

    if (!paused) {
      this.hopCooldown -= dt;
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 5.5,
        minAlign: 0,
        walkSpeed: 0.25,
        defaultTargetFn: () => ({
          x: -1.35 + Math.random() * 2.5,
          z: -0.2 + Math.random() * 1.2
        })
      });
      if (moving && this.hopCooldown <= 0 && Math.hypot(this.targetX - this.pos.x, this.targetZ - this.pos.z) > 0.48) {
        if (this._tryStartHop()) return;
        this.hopCooldown = 2.0;
      }
    } else if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 5.0);
    }

    const activeMove = moving || Boolean(this.isTurning);
    const targetFactor = activeMove ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 8);

    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    const fwdX = Math.sin(this.yaw) * 0.14;
    const fwdZ = Math.cos(this.yaw) * 0.14;
    const slopePitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.28
      ),
      -0.36,
      0.36
    );

    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 10);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.updateMatrixWorld(true);

    // Alert Salticidae head scan / curious upward peek & pedipalp wave
    const peekAngle = moving
      ? Math.sin(elapsed * 7 + this.phaseOffset) * 0.04
      : Math.sin(elapsed * 1.8 + this.phaseOffset) * 0.22;
    this.prosomaGroup.rotation.x = THREE.MathUtils.lerp(0, -0.22, a);
    this.prosomaGroup.rotation.y = peekAngle * (1 - a * 0.45);
    const palpFreq = 6.5 + 6.0 * a;
    const palpAmp = 0.15 + 0.14 * a;
    this.pedipalps.forEach((p, idx) => {
      p.pivot.rotation.x = Math.sin(elapsed * palpFreq + idx * 1.6 + this.phaseOffset) * palpAmp;
    });

    const tetrapods = [
      [0, 3, 4, 7],
      [1, 2, 5, 6]
    ];
    const velLead = moving
      ? new THREE.Vector3(Math.sin(this.yaw) * 0.068, 0, Math.cos(this.yaw) * 0.068)
      : null;

    this.gaitCooldown -= dt;
    const activeGroup = tetrapods[this.activeTetrapod];
    const activeStepping = activeGroup.some((idx) => this.legs[idx].stepping);

    if (!activeStepping && this.gaitCooldown <= 0) {
      const nextGroup = 1 - this.activeTetrapod;
      const cand = tetrapods[nextGroup];
      let maxStretch = 0;
      const ideals = new Map();

      cand.forEach((idx) => {
        const leg = this.legs[idx];
        const ideal = leg.computeIdealWorldFoot(this.bodyGroup, this.sampleGroundY, velLead);
        ideals.set(idx, ideal);
        const d = leg.plantedPos.distanceTo(ideal);
        if (d > maxStretch) maxStretch = d;
      });

      if (maxStretch > (activeMove ? 0.024 : 0.036)) {
        this.activeTetrapod = nextGroup;
        this.gaitCooldown = 0.035;
        cand.forEach((idx) => this.legs[idx].startStep(ideals.get(idx)));
      }
    }

    this.legs.forEach((leg) => leg.advance(dt, this.bodyGroup));

    if (a > 0.005) {
      this.bodyGroup.updateMatrix();
      [0, 1].forEach((idx) => {
        const leg = this.legs[idx];
        const side = idx === 0 ? -1 : 1;
        const raisedWorld = new THREE.Vector3(
          side * 0.21,
          0.24 + Math.sin(elapsed * 9.5 + idx * 1.3) * 0.035,
          0.27
        ).applyMatrix4(this.bodyGroup.matrix);
        leg.currentFootPos.lerpVectors(leg.plantedPos, raisedWorld, a);
        leg.solveAndApply(this.bodyGroup);
      });
    }
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.abdomenTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 5. ORCHID MANTIS (Hymenopus coronatus)
 *    - EXACTLY 6 thoracic legs: 2 folded raptorial forelegs + 4 petal-lobed walking IK legs
 *    - Pearlescent blush-pink & cream teardrop abdomen + upright prothorax
 *    - Triangular crowned head with bulbous compound eyes + fine antennae
 *    - Characteristic rhythmic flower-mimic leaf-sway oscillation
 * ============================================================================ */

function createOrchidMantisTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#f3aac7');
  grad.addColorStop(0.18, '#fad3e2');
  grad.addColorStop(0.5, '#fff7f3');
  grad.addColorStop(0.82, '#fad3e2');
  grad.addColorStop(1.0, '#f3aac7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle dorsal pink tergite margin bands across abdomen
  ctx.strokeStyle = 'rgba(218, 128, 162, 0.45)';
  ctx.lineWidth = 4;
  for (let row = 44; row <= 212; row += 34) {
    ctx.beginPath();
    ctx.moveTo(28, row);
    ctx.quadraticCurveTo(size * 0.5, row + 12, size - 28, row);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPetalLobeGeometry() {
  // Flattened orchid-petal femoral lobe aligned from y=-0.42..+0.42 along femur Y axis
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.42);
  shape.quadraticCurveTo(0.068, -0.1, 0.056, 0.25);
  shape.quadraticCurveTo(0.02, 0.43, 0, 0.44);
  shape.quadraticCurveTo(-0.016, 0.34, -0.01, -0.42);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelSize: 0.003,
    bevelThickness: 0.003,
    bevelSegments: 2
  });
  geo.center();
  return geo;
}

export class HymenopusRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.abdomenTex = createOrchidMantisTexture();
    this.geometriesToDispose = [];

    this.creamMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff6ef,
      roughness: 0.34,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24
    });
    this.petalMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7bfd4,
      roughness: 0.32,
      clearcoat: 0.38,
      clearcoatRoughness: 0.26,
      side: THREE.DoubleSide
    });
    this.abdomenMat = new THREE.MeshPhysicalMaterial({
      map: this.abdomenTex,
      roughness: 0.34,
      clearcoat: 0.4,
      clearcoatRoughness: 0.24
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0xf0b5cb,
      roughness: 0.14,
      clearcoat: 0.9
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: 0xfbe9ee,
      roughness: 0.38
    });
    this.jointMat = new THREE.MeshStandardMaterial({
      color: 0xe6a8be,
      roughness: 0.4
    });
    this.footMat = new THREE.MeshStandardMaterial({
      color: 0xcf8ca4,
      roughness: 0.45
    });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.5 + Math.random() * 1.0;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.18;

    this.activeDiag = 0;
    this.gaitCooldown = 0;
    this.legs = []; // 4 walking IK legs (plus 2 raptorial forelegs = 6 thoracic legs)
    this.displayBlend = 0;

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Broad pearlescent orchid-pink & cream teardrop abdomen tilted smoothly upward-back
    this.abdomenPivot = new THREE.Group();
    this.abdomenPivot.position.set(0, 0.145, -0.025);
    this.abdomenPivot.rotation.x = -0.34;
    this.bodyGroup.add(this.abdomenPivot);

    const abdGeo = new THREE.SphereGeometry(1, 20, 14);
    this.geometriesToDispose.push(abdGeo);
    const abdMesh = new THREE.Mesh(abdGeo, this.abdomenMat);
    abdMesh.scale.set(0.145, 0.082, 0.195);
    abdMesh.position.set(0, 0.02, -0.145);
    abdMesh.castShadow = true;
    abdMesh.receiveShadow = true;
    this.abdomenPivot.add(abdMesh);

    // Upright graceful prothorax rising forward-up toward the triangular crowned head
    this.thoraxPivot = new THREE.Group();
    this.thoraxPivot.position.set(0, 0.145, 0.015);
    this.thoraxPivot.rotation.x = 0.66;
    this.bodyGroup.add(this.thoraxPivot);

    const prothorax = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.032, 0.21, 6, 10),
      this.creamMat
    );
    prothorax.position.set(0, 0.12, 0);
    prothorax.castShadow = true;
    this.thoraxPivot.add(prothorax);

    // Triangular mantis head with bulbous orchid-pink eyes, conical horn & fine antennae
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 0.255, 0.01);
    this.headPivot.rotation.x = -0.6;
    this.thoraxPivot.add(this.headPivot);

    const headCore = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.088, 3), this.creamMat);
    headCore.rotation.z = Math.PI;
    headCore.rotation.y = Math.PI;
    headCore.scale.set(1.25, 0.92, 0.72);
    headCore.castShadow = true;
    this.headPivot.add(headCore);

    // Conical vertex crown between compound eyes
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.042, 6), this.petalMat);
    crown.position.set(0, 0.048, 0.005);
    this.headPivot.add(crown);

    this.antennae = [];
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 10), this.eyeMat);
      eye.scale.set(1.05, 1.25, 0.95);
      eye.position.set(side * 0.055, 0.022, 0.014);
      this.headPivot.add(eye);

      const ant = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0022, 0.004, 0.135, 6),
        this.jointMat
      );
      ant.rotation.x = 0.75;
      ant.rotation.z = -side * 0.38;
      ant.position.set(side * 0.035, 0.072, 0.042);
      this.headPivot.add(ant);
      this.antennae.push({ side, ant });
    }

    // 1 pair of folded raptorial forelegs (2 thoracic legs held prayer-style)
    this.forelegs = [];
    for (const side of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.032, 0.205, 0.018);

      const coxa = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.11, 4, 8), this.creamMat);
      coxa.rotation.x = 2.35;
      coxa.rotation.z = -side * 0.18;
      coxa.position.set(side * 0.015, -0.055, 0.048);
      armPivot.add(coxa);

      const femur = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.115, 4, 8), this.petalMat);
      femur.rotation.x = 0.65;
      femur.position.set(side * 0.022, -0.068, 0.125);
      femur.castShadow = true;
      armPivot.add(femur);

      const tibia = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.095, 4, 6), this.creamMat);
      tibia.rotation.x = 2.45;
      tibia.position.set(side * 0.02, -0.075, 0.135);
      armPivot.add(tibia);

      this.thoraxPivot.add(armPivot);
      this.forelegs.push({ side, armPivot });
    }

    // 2 pairs of walking IK legs (4 thoracic legs) adorned with orchid-petal femoral lobes
    const petalGeo = createPetalLobeGeometry();
    this.geometriesToDispose.push(petalGeo);

    const walkingPairs = [
      { zHip: 0.015, zRest: 0.145, xHip: 0.068, xRest: 0.245, poleZ: 0.35 },
      { zHip: -0.055, zRest: -0.21, xHip: 0.068, xRest: 0.255, poleZ: -0.45 }
    ];

    walkingPairs.forEach((wp) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * wp.xHip, 0.14, wp.zHip),
          restFootLocal: new THREE.Vector3(side * wp.xRest, -0.025, wp.zRest),
          poleLocal: new THREE.Vector3(side * 0.9, 0.92, wp.poleZ),
          femurLen: 0.155,
          tibiaLen: 0.175,
          stepHeight: 0.05,
          stepDuration: 0.18,
          legMat: this.legMat,
          jointMat: this.jointMat,
          footMat: this.footMat,
          thickness: 0.0085
        });

        // Broad petal lobe anchored along the femur segment
        const petalLobe = new THREE.Mesh(petalGeo, this.petalMat);
        petalLobe.scale.set(side * 1.1, 1.0, 1.0);
        petalLobe.rotation.y = side * 0.35;
        petalLobe.castShadow = true;
        leg.femurMesh.add(petalLobe);

        this.worldGroup.add(leg.group);
        this.legs.push(leg);
      }
    });
  }

  _snapToGround() {
    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    this.bodyGroup.position.set(this.pos.x, gy, this.pos.z);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.bodyGroup.updateMatrixWorld(true);
    this.legs.forEach((leg) => leg.snapToRest(this.bodyGroup, this.sampleGroundY));
  }

  getHeadWorldPos() {
    return this.pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.pos.clone();
  }

  isCurled() {
    return false;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    const paused = isPaused || isHovered;
    let moving = false;

    if (!paused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 2.8,
        minAlign: 0.22,
        walkSpeed: 0.155,
        defaultTargetFn: () => ({
          x: -1.35 + Math.random() * 2.5,
          z: -0.2 + Math.random() * 1.2
        })
      });
    } else if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 3.8);
    }

    const activeMove = moving || Boolean(this.isTurning);
    const targetFactor = activeMove ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 6);

    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    const fwdX = Math.sin(this.yaw) * 0.15;
    const fwdZ = Math.cos(this.yaw) * 0.15;
    const slopePitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.3
      ),
      -0.36,
      0.36
    );

    const displayTarget = isHovered ? 1 : 0;
    const displayRate = isHovered ? 4.5 : 2.5;
    this.displayBlend += (displayTarget - this.displayBlend) * Math.min(1, dt * displayRate);
    const db = this.displayBlend;
    const d = db * db * (3 - 2 * db);

    // Rhythmic leaf-mimic side-to-side sway (accentuated during hover display)
    const swayPhase = elapsed * 2.25 + this.phaseOffset;
    const swayOffset = Math.sin(swayPhase) * THREE.MathUtils.lerp(0.022, 0.036, d);
    const swayRoll = Math.sin(swayPhase) * THREE.MathUtils.lerp(0.055, 0.095, d);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.bodyGroup.position.set(this.pos.x + rightX * swayOffset, gy, this.pos.z + rightZ * swayOffset);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.rotation.z = swayRoll;
    this.bodyGroup.updateMatrixWorld(true);

    // Upright prothorax rear, level head tracking, high pink abdomen & spread raptorial display
    this.thoraxPivot.rotation.x = THREE.MathUtils.lerp(0.66, 0.34, d);
    this.headPivot.rotation.x = THREE.MathUtils.lerp(-0.6, -0.32, d);
    this.headPivot.rotation.y = Math.sin(elapsed * 1.4 + this.phaseOffset) * 0.24;
    this.abdomenPivot.rotation.x = THREE.MathUtils.lerp(-0.34, -0.56, d);
    this.forelegs.forEach((f, idx) => {
      f.armPivot.rotation.y = f.side * 0.58 * d;
      f.armPivot.rotation.z = -f.side * 0.38 * d;
      f.armPivot.rotation.x = -0.32 * d + Math.sin(elapsed * 2.6 + idx * 0.5 + this.phaseOffset) * 0.07;
    });

    // Diagonal 4-leg alternating stepping: [L0, R1] vs [R0, L1]
    const diags = [
      [0, 3],
      [1, 2]
    ];
    const velLead = moving
      ? new THREE.Vector3(Math.sin(this.yaw) * 0.062, 0, Math.cos(this.yaw) * 0.062)
      : null;

    this.gaitCooldown -= dt;
    const activeGroup = diags[this.activeDiag];
    const activeStepping = activeGroup.some((idx) => this.legs[idx].stepping);

    if (!activeStepping && this.gaitCooldown <= 0) {
      const nextDiag = 1 - this.activeDiag;
      const cand = diags[nextDiag];
      let maxStretch = 0;
      const ideals = new Map();

      cand.forEach((idx) => {
        const leg = this.legs[idx];
        const ideal = leg.computeIdealWorldFoot(this.bodyGroup, this.sampleGroundY, velLead);
        ideals.set(idx, ideal);
        const d = leg.plantedPos.distanceTo(ideal);
        if (d > maxStretch) maxStretch = d;
      });

      if (maxStretch > (activeMove ? 0.024 : 0.042)) {
        this.activeDiag = nextDiag;
        this.gaitCooldown = 0.06;
        cand.forEach((idx) => this.legs[idx].startStep(ideals.get(idx)));
      }
    }

    this.legs.forEach((leg) => leg.advance(dt, this.bodyGroup));
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.abdomenTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

export function createArthropodRig(speciesMeta, opts) {
  const rigType = speciesMeta.rigType || '';
  const archetype = speciesMeta.fallbackArchetype || '';

  const batch2Rig = createBatch2Rig(rigType, opts);
  if (batch2Rig) {
    return batch2Rig;
  }
  if (rigType === 'cepaea-nemoralis') {
    return new CornuRig({ ...opts, variant: 'cepaea-nemoralis' });
  }
  if (rigType === 'coccinella-septempunctata' || archetype === 'ladybug') {
    return new CoccinellaRig(opts);
  }
  if (rigType === 'cubaris-rubber-ducky') {
    return new ArmadillidiumRig({ ...opts, variant: 'rubber-ducky' });
  }
  if (rigType === 'cornu-aspersum' || archetype === 'snail') {
    return new CornuRig(opts);
  }
  if (rigType === 'phidippus-audax' || archetype === 'spider') {
    return new PhidippusRig(opts);
  }
  if (rigType === 'hymenopus-coronatus' || archetype === 'mantis') {
    return new HymenopusRig(opts);
  }
  return new ArmadillidiumRig(opts);
}
