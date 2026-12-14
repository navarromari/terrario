import * as THREE from 'three';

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
class IKLeg {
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
    const worldTarget = this.restFootLocal.clone().applyMatrix4(parentObj.matrixWorld);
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
    const hipWorld = this.hipLocal.clone().applyMatrix4(parentObj.matrixWorld);
    const poleWorld = this.poleLocal
      .clone()
      .transformDirection(parentObj.matrixWorld)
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

function createIsopodCarapaceMaps() {
  const size = 256;

  // Glossy charcoal-black / deep graphite-slate carapace matching real Armadillidium vulgare
  // + thin cool silver-grey translucent rim along bottom scalloped edges & posterior lip
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#8c8992');
  grad.addColorStop(0.045, '#59565e');
  grad.addColorStop(0.085, '#3e3c42');
  grad.addColorStop(0.24, '#2f2d33');
  grad.addColorStop(0.5, '#222024');
  grad.addColorStop(0.76, '#2f2d33');
  grad.addColorStop(0.915, '#3e3c42');
  grad.addColorStop(0.955, '#59565e');
  grad.addColorStop(1.0, '#8c8992');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Dark AO crease under anterior overlap (v=1, top of canvas) + thin silver-grey posterior lip (v=0, bottom)
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, 'rgba(8, 8, 10, 0.72)');
  vGrad.addColorStop(0.24, 'rgba(0, 0, 0, 0)');
  vGrad.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
  vGrad.addColorStop(0.965, 'rgba(140, 137, 146, 0.35)');
  vGrad.addColorStop(1.0, 'rgba(155, 152, 162, 0.7)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle sparse pale cream-yellow dorsal flecks matching Russell Pfau's A. vulgare reference photo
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

  // Glossy chitin sheen on dorsal armor, softly diffused along the thin silver-grey rim
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');
  const rGrad = rctx.createLinearGradient(0, 0, size, 0);
  rGrad.addColorStop(0.0, '#9a9a9a');
  rGrad.addColorStop(0.07, '#585858');
  rGrad.addColorStop(0.5, '#464646');
  rGrad.addColorStop(0.93, '#585858');
  rGrad.addColorStop(1.0, '#9a9a9a');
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
function createShingledTergiteGeometry(width, height, length, flare = 0.024, opts = {}) {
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

function advanceWanderSteering(rig, dt, otherRigs, { yawRate, minAlign, defaultTargetFn }) {
  rig.waitTimer -= dt;

  let sepX = 0;
  let sepZ = 0;
  for (const other of otherRigs) {
    if (other === rig) continue;
    const oCurled = other.isCurled && other.isCurled();
    const oPos =
      oCurled && other.getBodyCenterWorldPos
        ? other.getBodyCenterWorldPos()
        : other.getHeadWorldPos();
    const ox = rig.pos.x - oPos.x;
    const oz = rig.pos.z - oPos.z;
    const d = Math.hypot(ox, oz);
    const radius = oCurled ? 0.65 : 0.85;
    const strength = oCurled ? 1.2 : 1.1;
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

  const dx = rig.targetX - rig.pos.x + sepX;
  const dz = rig.targetZ - rig.pos.z + sepZ;
  const dist = Math.hypot(dx, dz);

  if (dist > 0.07) {
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - rig.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    rig.yaw += diff * Math.min(1, dt * yawRate);
    const alignment = Math.max(minAlign, Math.cos(diff));
    const speed = 0.2 * alignment * Math.max(0.35, rig.speedFactor);
    const step = Math.min(dist, speed * dt);

    const nextX = rig.pos.x + Math.sin(rig.yaw) * step;
    const nextZ = rig.pos.z + Math.cos(rig.yaw) * step;
    const lookX = rig.pos.x + Math.sin(rig.yaw) * 0.32;
    const lookZ = rig.pos.z + Math.cos(rig.yaw) * 0.32;
    const pathClear =
      !rig.walkZone ||
      (rig.walkZone.isWalkable(nextX, nextZ) && rig.walkZone.isWalkable(lookX, lookZ));

    if (pathClear) {
      rig.pos.x = nextX;
      rig.pos.z = nextZ;
      rig.stuckTimer = 0;
      return true;
    }

    rig.stuckTimer = (rig.stuckTimer || 0) + dt;
    if (Math.abs(diff) <= 0.35 || rig.stuckTimer > 0.85) {
      const safe = rig.walkZone.pickSafeTarget(rig.pos.x, rig.pos.z);
      rig.targetX = safe.x;
      rig.targetZ = safe.z;
      rig.stuckTimer = 0;
      rig.waitTimer = 0.25;
    }
    return false;
  }

  rig.stuckTimer = 0;
  if (rig.waitTimer <= 0) {
    const nextTarget = rig.walkZone
      ? rig.walkZone.pickSafeTarget(rig.pos.x, rig.pos.z)
      : defaultTargetFn();
    rig.targetX = nextTarget.x;
    rig.targetZ = nextTarget.z;
    rig.waitTimer = 2.0 + Math.random() * 3.0;
  }
  return false;
}

export class ArmadillidiumRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    const { map, roughnessMap } = createIsopodCarapaceMaps();
    this.carapaceTex = map;
    this.carapaceRoughTex = roughnessMap;

    this.carapaceMat = new THREE.MeshPhysicalMaterial({
      map: this.carapaceTex,
      roughnessMap: this.carapaceRoughTex,
      roughness: 0.28,
      metalness: 0.03,
      clearcoat: 0.68,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.58,
      side: THREE.DoubleSide
    });
    this.rimMat = new THREE.MeshStandardMaterial({
      color: 0x6f6d75,
      roughness: 0.42
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: 0x454349,
      roughness: 0.44
    });
    this.jointMat = new THREE.MeshStandardMaterial({
      color: 0x36343a,
      roughness: 0.46
    });
    this.footMat = new THREE.MeshStandardMaterial({
      color: 0x252328,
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
    this.waitTimer = 1.0 + Math.random() * 2.0;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;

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
    this.ballOuterRadius = 0.205;

    this._buildBody();
    this._resetChainPose();
  }

  _buildBody() {
    // 0: Cephalon (rounded head shield nesting smoothly into Pereonite 1)
    const headGroup = new THREE.Group();
    headGroup.rotation.order = 'YXZ';
    const headGeo = createShingledTergiteGeometry(0.29, 0.125, 0.15, 0.014);
    this.geometriesToDispose.push(headGeo);
    const headDome = new THREE.Mesh(headGeo, this.carapaceMat);
    headDome.position.set(0, 0, -0.01);
    headDome.castShadow = true;
    headDome.receiveShadow = true;
    headGroup.add(headDome);

    // Rounded anterior brow cap
    const brow = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.carapaceMat
    );
    brow.scale.set(0.142, 0.115, 0.085);
    brow.position.set(0, 0.002, 0.042);
    brow.castShadow = true;
    headGroup.add(brow);

    // Glossy jet-black bead eyes
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 10, 10), this.eyeMat);
      eye.position.set(side * 0.122, 0.048, 0.072);
      headGroup.add(eye);
    }

    // 1 pair of slender bent 2-jointed antennae extending forward
    this.antennae = [];
    for (const side of [-1, 1]) {
      const basePivot = new THREE.Group();
      basePivot.position.set(side * 0.055, 0.022, 0.095);

      const scape = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0085, 0.075, 6),
        this.legMat
      );
      scape.rotation.x = Math.PI * 0.48;
      scape.rotation.z = -side * 0.34;
      scape.position.set(side * 0.014, 0.006, 0.036);
      scape.castShadow = true;
      basePivot.add(scape);

      const flagellumPivot = new THREE.Group();
      flagellumPivot.position.set(side * 0.026, 0.012, 0.068);
      const flagellum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0025, 0.0055, 0.115, 6),
        this.footMat
      );
      flagellum.rotation.x = Math.PI * 0.56;
      flagellum.rotation.z = -side * 0.38;
      flagellum.position.set(side * 0.024, -0.014, 0.052);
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
      rideHeight: 0.062,
      domeHeight: 0.125,
      pos: new THREE.Vector3(),
      yaw: this.yaw
    });

    // 1..7: EXACTLY 7 tightly shingled Pereonites, each with 1 pair of slender IK legs (14 legs)
    const pereoniteSpecs = [
      { w: 0.345, h: 0.145, l: 0.124, flare: 0.026, spacing: 0.064, frontSweep: 0.032 },
      { w: 0.38, h: 0.16, l: 0.122, flare: 0.028, spacing: 0.066 },
      { w: 0.398, h: 0.168, l: 0.124, flare: 0.03, spacing: 0.068 },
      { w: 0.402, h: 0.17, l: 0.124, flare: 0.03, spacing: 0.068 },
      { w: 0.392, h: 0.164, l: 0.122, flare: 0.028, spacing: 0.066 },
      { w: 0.372, h: 0.155, l: 0.118, flare: 0.026, spacing: 0.064 },
      { w: 0.342, h: 0.142, l: 0.114, flare: 0.024, spacing: 0.062 }
    ];

    pereoniteSpecs.forEach((spec, idx) => {
      const geo = createShingledTergiteGeometry(spec.w, spec.h, spec.l, spec.flare, {
        frontSweep: spec.frontSweep || 0
      });
      this.geometriesToDispose.push(geo);
      const plate = new THREE.Mesh(geo, this.carapaceMat);
      plate.rotation.order = 'YXZ';
      plate.castShadow = true;
      plate.receiveShadow = true;
      this.worldGroup.add(plate);

      this.nodes.push({
        mesh: plate,
        spacing: spec.spacing,
        rideHeight: 0.064,
        domeHeight: spec.h,
        pos: new THREE.Vector3(),
        yaw: this.yaw
      });

      const pair = [];
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * (spec.w * 0.28), 0.012, 0),
          restFootLocal: new THREE.Vector3(side * (spec.w * 0.49), -0.064, 0.012),
          poleLocal: new THREE.Vector3(side * 0.88, 0.72, 0.08),
          femurLen: 0.078,
          tibiaLen: 0.088,
          stepHeight: 0.034,
          stepDuration: 0.15,
          legMat: this.legMat,
          jointMat: this.jointMat,
          footMat: this.footMat,
          thickness: 0.0085
        });
        this.worldGroup.add(leg.group);
        this.legs.push(leg);
        pair.push(leg);
      }
      this.legPairs.push({ idx, pair, plate });
    });

    // 8..12: 5 narrower overlapping Pleonites tapering into blunt flush Pleotelson & Uropods
    const pleoniteSpecs = [
      { w: 0.308, h: 0.125, l: 0.088, flare: 0.02, spacing: 0.05 },
      { w: 0.272, h: 0.11, l: 0.082, flare: 0.018, spacing: 0.045 },
      { w: 0.232, h: 0.095, l: 0.075, flare: 0.015, spacing: 0.042 },
      { w: 0.19, h: 0.08, l: 0.07, flare: 0.012, spacing: 0.038 },
      { w: 0.146, h: 0.062, l: 0.072, flare: 0.008, spacing: 0.036, isTelson: true }
    ];

    pleoniteSpecs.forEach((spec) => {
      const geo = createShingledTergiteGeometry(spec.w, spec.h, spec.l, spec.flare);
      this.geometriesToDispose.push(geo);
      const plate = new THREE.Mesh(geo, this.carapaceMat);
      plate.rotation.order = 'YXZ';
      plate.castShadow = true;
      plate.receiveShadow = true;

      if (spec.isTelson) {
        // Rounded flush tail dome + broad square Armadillidiidae uropods (no protruding spike)
        const tailCap = new THREE.Mesh(
          new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
          this.carapaceMat
        );
        tailCap.scale.set(0.072, 0.056, 0.055);
        tailCap.position.set(0, 0, -0.02);
        tailCap.castShadow = true;
        plate.add(tailCap);

        const uropodGeo = new THREE.SphereGeometry(1, 10, 8);
        for (const side of [-1, 1]) {
          const u = new THREE.Mesh(uropodGeo, this.rimMat);
          u.scale.set(0.025, 0.01, 0.022);
          u.position.set(side * 0.034, 0.012, -0.038);
          plate.add(u);
        }
      }

      this.worldGroup.add(plate);
      this.nodes.push({
        mesh: plate,
        spacing: spec.spacing,
        rideHeight: 0.058,
        domeHeight: spec.h,
        pos: new THREE.Vector3(),
        yaw: this.yaw
      });
    });

    // Dark matte inner core seals lateral poles when rolled into a sphere
    const ballCoreGeo = new THREE.SphereGeometry(0.142, 16, 12);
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

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false) {
    if (isHovered && !isPaused) {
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
        if (!isPaused && !isHovered) {
          this.ballHoldTimer -= dt;
          if (this.ballHoldTimer <= 0) {
            this.ballState = 'uncurl';
          }
        }
      } else if (this.ballState === 'uncurl') {
        if (!isPaused) {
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
      }

      this._applyBallPose(elapsed);
      return;
    }

    let moving = false;

    if (!isPaused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 2.8,
        minAlign: 0.25,
        defaultTargetFn: () => ({
          x: -1.35 + Math.random() * 2.5,
          z: -0.15 + Math.random() * 1.1
        })
      });
    }

    const targetFactor = moving ? 1 : 0;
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
    if (moving) {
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
        if (!leg.stepping && ((moving && waveVal > 0.62 && stretch > 0.02) || stretch > 0.08)) {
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

function createPlanarTopDomeGeometry(radiusX, heightY, radiusZ) {
  const geo = new THREE.SphereGeometry(1, 36, 22, 0, Math.PI * 2, 0, Math.PI * 0.52);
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
      envMapIntensity: 0.95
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
    this.waitTimer = 1.4 + Math.random() * 2.5;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;

    this.activeTripod = 0;
    this.tripodCooldown = 0;
    this.legs = [];

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Cute compact oval convex 7-spot elytra dome facing strictly +Z
    const elytraGeo = createPlanarTopDomeGeometry(0.225, 0.168, 0.25);
    const elytra = new THREE.Mesh(elytraGeo, this.elytraMat);
    elytra.position.set(0, 0.064, -0.035);
    elytra.castShadow = true;
    elytra.receiveShadow = true;
    this.bodyGroup.add(elytra);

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

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false) {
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
    }

    const targetFactor = moving ? 1 : 0;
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
  }
}

export function createArthropodRig(speciesMeta, opts) {
  if (speciesMeta.rigType === 'coccinella-septempunctata' || speciesMeta.fallbackArchetype === 'ladybug') {
    return new CoccinellaRig(opts);
  }
  return new ArmadillidiumRig(opts);
}
