import * as THREE from 'three';
import {
  IKLeg,
  createShingledTergiteGeometry,
  createPlanarTopDomeGeometry,
  advanceWanderSteering,
  turnTowardFaceYaw,
  turnSegmentedChainTowardYaw
} from './arthropodRig.js';

const FLYING_AIRSPACE = {
  minX: -3.85,
  maxX: 3.85,
  minZ: -1.75,
  maxZ: 1.75,
  minY: 2.3,
  maxY: 3.9,
  minClearance: 1.05
};

function createLeafPlaceholderDisposeList(list, geo) {
  list.push(geo);
  return geo;
}

/* ============================================================================
 * 1. MONARCH BUTTERFLY (Danaus plexippus)
 *    - Stained-glass reddish-orange wings with crisp black tubular veins,
 *      double rows of white marginal spots, & male hindwing androconial pouch
 *    - 4 functional walking legs (Nymphalidae brush-footed) + coiled proboscis
 *    - Authentic lazy-flap + swept-back glide flight, ground perching & basking hover
 * ============================================================================ */

function createMonarchForewingTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Deep velvety black base for wide borders and bold veins
  ctx.fillStyle = '#141110';
  ctx.fillRect(0, 0, size, size);

  // Vivid saturated Monarch tangerine-orange dorsal field
  const grad = ctx.createLinearGradient(0, size * 0.85, size * 0.9, size * 0.12);
  grad.addColorStop(0.0, '#bd3a04');
  grad.addColorStop(0.55, '#e25608');
  grad.addColorStop(0.9, '#f2740e');
  grad.addColorStop(1.0, '#f5921d');

  // Forewing interior orange cells separated by thick crisp black veins
  // Canvas space: x=0 is root/thorax, x=512 is wingtip; y=0 is costal leading edge (+Z), y=512 is trailing edge (-Z)
  const cells = [
    // Discal cell
    [
      [34, 108],
      [252, 134],
      [256, 206],
      [38, 178]
    ],
    // Subapical pale orange-amber spots
    [
      [284, 106],
      [374, 88],
      [392, 118],
      [294, 138]
    ],
    [
      [286, 152],
      [392, 132],
      [406, 166],
      [292, 186]
    ],
    [
      [278, 202],
      [396, 188],
      [402, 232],
      [274, 238]
    ],
    // Large median orange cells radiating outward
    [
      [266, 250],
      [402, 248],
      [396, 304],
      [252, 290]
    ],
    [
      [182, 224],
      [386, 314],
      [372, 374],
      [152, 294]
    ],
    [
      [76, 210],
      [362, 384],
      [346, 444],
      [56, 344]
    ],
    // Posterior inner cell
    [
      [34, 216],
      [320, 446],
      [226, 466],
      [32, 392]
    ]
  ];

  ctx.fillStyle = grad;
  cells.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  });

  // Lighter amber highlights near outer apical spots
  ctx.fillStyle = '#fbc774';
  [
    [408, 112, 16, 10, -0.3],
    [422, 150, 17, 10, -0.2],
    [430, 194, 15, 10, -0.1]
  ].forEach(([cx, cy, rx, ry, rot]) => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  });

  // Double row of crisp white marginal spots along black outer & costal margins
  ctx.fillStyle = '#faf7f0';
  const outerSpots = [
    [452, 146, 6.5],
    [462, 184, 7.0],
    [458, 224, 7.2],
    [448, 266, 7.4],
    [438, 310, 7.4],
    [426, 354, 7.2],
    [414, 396, 6.8],
    [398, 434, 6.4],
    // Inner submarginal row
    [434, 164, 5.5],
    [440, 206, 6.0],
    [434, 248, 6.2],
    [424, 290, 6.2],
    [414, 334, 6.0],
    [402, 376, 5.8],
    [388, 416, 5.4],
    // Anterior costal white dots
    [296, 66, 6.2],
    [336, 60, 6.5],
    [376, 62, 6.2]
  ];
  outerSpots.forEach(([cx, cy, r]) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMonarchHindwingTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#141110';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(80, 220, 24, 220, 256, 320);
  grad.addColorStop(0.0, '#c64306');
  grad.addColorStop(0.6, '#e55c0a');
  grad.addColorStop(1.0, '#f07814');

  // Radiating orange wedges separated cleanly by dark wing veins
  const sectors = [
    [
      [40, 120],
      [270, 56],
      [340, 108],
      [96, 178]
    ],
    [
      [76, 192],
      [352, 122],
      [392, 186],
      [154, 232]
    ],
    [
      [148, 246],
      [398, 202],
      [404, 266],
      [172, 286]
    ],
    [
      [148, 298],
      [398, 282],
      [378, 344],
      [126, 336]
    ],
    [
      [96, 346],
      [366, 358],
      [320, 412],
      [76, 386]
    ],
    [
      [44, 386],
      [296, 420],
      [226, 456],
      [34, 420]
    ],
    // Discal cell
    [
      [48, 198],
      [192, 182],
      [212, 256],
      [62, 294]
    ]
  ];

  ctx.fillStyle = grad;
  sectors.forEach((poly) => {
    ctx.beginPath();
    poly.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  });

  // Male androconial scent pouch on hindwing Cu2 vein
  ctx.fillStyle = '#120f0e';
  ctx.beginPath();
  ctx.ellipse(244, 322, 18, 12, 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Double row of crisp white spots along curved outer hindwing border
  ctx.fillStyle = '#faf7f0';
  for (let i = 0; i < 11; i++) {
    const a = -0.82 + (i / 10) * 1.95;
    const x1 = 152 + Math.cos(a) * 288;
    const y1 = 250 + Math.sin(a) * 212;
    ctx.beginPath();
    ctx.arc(x1, y1, 6.4, 0, Math.PI * 2);
    ctx.fill();

    const x2 = 152 + Math.cos(a + 0.06) * 268;
    const y2 = 250 + Math.sin(a + 0.06) * 195;
    ctx.beginPath();
    ctx.arc(x2, y2, 5.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMonarchBodyTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181515';
  ctx.fillRect(0, 0, size, size);

  // Authentic crisp white polka-dot pattern on black monarch thorax & abdomen
  ctx.fillStyle = '#faf6ee';
  const spots = [
    [52, 48, 8],
    [104, 44, 9],
    [156, 44, 9],
    [206, 52, 8],
    [42, 92, 7.5],
    [88, 96, 8],
    [168, 96, 8],
    [214, 92, 7.5],
    [60, 148, 7],
    [196, 148, 7],
    [56, 198, 6.5],
    [200, 198, 6.5]
  ];
  spots.forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWingMeshGeometry(side, contourPoints, spanX, zMin, zMax) {
  const shape = new THREE.Shape();
  contourPoints.forEach(([x, z], idx) => {
    const px = x * side;
    if (idx === 0) shape.moveTo(px, z);
    else shape.lineTo(px, z);
  });
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 18);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const zSpan = Math.max(0.01, zMax - zMin);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, x, 0, z);
    // Map wing root -> outer margin across u (0..1), posterior -> anterior leading edge across v (0..1)
    const u = THREE.MathUtils.clamp(Math.abs(x) / spanX, 0.01, 0.99);
    const v = THREE.MathUtils.clamp((z - zMin) / zSpan, 0.01, 0.99);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export class DanausRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, airZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.airZone = airZone || null;
    this.instanceId = instanceId;
    this.isAerial = true;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.forewingTex = createMonarchForewingTexture();
    this.hindwingTex = createMonarchHindwingTexture();
    this.bodyTex = createMonarchBodyTexture();
    this.geometriesToDispose = [];

    this.forewingMat = new THREE.MeshStandardMaterial({
      map: this.forewingTex,
      roughness: 0.66,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    this.hindwingMat = new THREE.MeshStandardMaterial({
      map: this.hindwingTex,
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    this.bodyMat = new THREE.MeshStandardMaterial({
      map: this.bodyTex,
      roughness: 0.72
    });
    this.darkMat = new THREE.MeshStandardMaterial({
      color: 0x161314,
      roughness: 0.62
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x090707,
      roughness: 0.06,
      clearcoat: 1.0
    });

    const groundY = sampleGroundY(x, z);
    const spawnY = THREE.MathUtils.clamp(
      Math.max(groundY + 1.35, 2.55),
      FLYING_AIRSPACE.minY,
      FLYING_AIRSPACE.maxY
    );
    this.pos = new THREE.Vector3(x, spawnY, z);
    if (this.airZone) {
      this.airZone.resolveAirPosition(this.pos, 0.24);
    }
    this.yaw = rotationY || 0;
    this.mode = 'fly'; // 'fly' | 'approach' | 'landing' | 'perch'
    this.modeTimer = 7.0 + Math.random() * 5.0;
    this.approachTimer = 0;
    this.perchTarget = null;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.wingAngle = 0.25;
    this.baskBlend = 0;

    this._buildBody();
    this.flightTarget = this._pickFlightWaypoint();
    this._syncPose(0);
  }

  _pickFlightWaypoint() {
    if (this.airZone) {
      return this.airZone.pickAirWaypoint(this.pos);
    }
    const tx = THREE.MathUtils.lerp(FLYING_AIRSPACE.minX, FLYING_AIRSPACE.maxX, Math.random());
    const tz = THREE.MathUtils.lerp(FLYING_AIRSPACE.minZ, FLYING_AIRSPACE.maxZ, Math.random());
    const gy = this.sampleGroundY(tx, tz);
    const randY = THREE.MathUtils.lerp(FLYING_AIRSPACE.minY, FLYING_AIRSPACE.maxY, Math.random());
    const ty = THREE.MathUtils.clamp(
      Math.max(gy + FLYING_AIRSPACE.minClearance, randY),
      FLYING_AIRSPACE.minY,
      FLYING_AIRSPACE.maxY
    );
    return new THREE.Vector3(tx, ty, tz);
  }

  _pickPerchTarget() {
    if (this.airZone) {
      return this.airZone.pickPerchSpot();
    }
    const safe = this.walkZone
      ? this.walkZone.pickSafeTarget(this.pos.x, this.pos.z)
      : { x: -1.4 + Math.random() * 2.8, z: -0.35 + Math.random() * 1.3 };
    return {
      pos: new THREE.Vector3(safe.x, this.sampleGroundY(safe.x, safe.z) + 0.045, safe.z),
      isElevated: false,
      propId: 'ground'
    };
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Fuzzy spotted monarch thorax
    const thoraxGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(1, 16, 12)
    );
    const thorax = new THREE.Mesh(thoraxGeo, this.bodyMat);
    thorax.scale.set(0.036, 0.04, 0.072);
    thorax.position.set(0, 0, 0.015);
    thorax.castShadow = true;
    this.bodyGroup.add(thorax);

    // Tapered segmented abdomen trailing behind (-Z)
    const abdGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(1, 16, 12)
    );
    const abd = new THREE.Mesh(abdGeo, this.bodyMat);
    abd.scale.set(0.025, 0.027, 0.145);
    abd.position.set(0, -0.008, -0.14);
    abd.rotation.x = 0.08;
    abd.castShadow = true;
    this.bodyGroup.add(abd);

    // Compact dark head with glossy eyes, coiled proboscis & curved clubbed antennae
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.006, 0.095);
    this.bodyGroup.add(headGroup);

    const headMesh = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.024, 12, 10)),
      this.bodyMat
    );
    headGroup.add(headMesh);

    // Coiled watch-spring proboscis beneath head
    const proboscis = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.TorusGeometry(0.012, 0.0025, 6, 14)),
      this.darkMat
    );
    proboscis.rotation.y = Math.PI * 0.5;
    proboscis.position.set(0, -0.018, 0.016);
    headGroup.add(proboscis);

    this.antennae = [];
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.013, 10, 8)),
        this.eyeMat
      );
      eye.position.set(side * 0.019, 0.004, 0.01);
      headGroup.add(eye);

      const antPivot = new THREE.Group();
      antPivot.position.set(side * 0.009, 0.012, 0.012);
      const stalk = new THREE.Mesh(
        createLeafPlaceholderDisposeList(
          this.geometriesToDispose,
          new THREE.CylinderGeometry(0.002, 0.0028, 0.125, 6)
        ),
        this.darkMat
      );
      stalk.rotation.x = 0.66;
      stalk.rotation.z = -side * 0.36;
      stalk.position.set(side * 0.022, 0.048, 0.036);
      antPivot.add(stalk);

      const club = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.0052, 8, 6)),
        this.darkMat
      );
      club.scale.set(0.9, 0.9, 1.7);
      club.position.set(side * 0.044, 0.096, 0.072);
      antPivot.add(club);

      headGroup.add(antPivot);
      this.antennae.push({ side, pivot: antPivot });
    }

    // 4 functional slender walking legs (Nymphalidae: Pairs II & III)
    this.legs = [];
    [
      { z: 0.025, x: 0.022, spreadZ: 0.04 },
      { z: -0.015, x: 0.024, spreadZ: -0.055 }
    ].forEach((spec) => {
      for (const side of [-1, 1]) {
        const legPivot = new THREE.Group();
        legPivot.position.set(side * spec.x, -0.022, spec.z);
        const legMesh = new THREE.Mesh(
          createLeafPlaceholderDisposeList(
            this.geometriesToDispose,
            new THREE.CylinderGeometry(0.002, 0.0032, 0.075, 5)
          ),
          this.darkMat
        );
        legMesh.position.set(side * 0.012, -0.034, spec.spreadZ * 0.3);
        legMesh.rotation.z = side * 0.35;
        legMesh.rotation.x = spec.spreadZ * 2.2;
        legPivot.add(legMesh);
        this.bodyGroup.add(legPivot);
        this.legs.push({ side, pivot: legPivot });
      }
    });

    // Sculpted Left & Right Forewings and Hindwings hinged cleanly at thorax
    const foreContour = [
      [0.015, 0.06],
      [0.14, 0.145],
      [0.29, 0.19],
      [0.41, 0.178],
      [0.435, 0.125],
      [0.39, 0.035],
      [0.33, -0.055],
      [0.21, -0.09],
      [0.02, -0.035]
    ];
    const hindContour = [
      [0.015, 0.025],
      [0.16, 0.048],
      [0.285, 0.0],
      [0.31, -0.105],
      [0.255, -0.205],
      [0.155, -0.24],
      [0.055, -0.205],
      [0.015, -0.11]
    ];

    this.foreWingPivots = [];
    this.hindWingPivots = [];
    for (const side of [-1, 1]) {
      const fGeo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        createWingMeshGeometry(side, foreContour, 0.44, -0.09, 0.19)
      );
      const hGeo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        createWingMeshGeometry(side, hindContour, 0.315, -0.24, 0.05)
      );

      const fPivot = new THREE.Group();
      fPivot.rotation.order = 'ZYX';
      fPivot.position.set(side * 0.022, 0.028, 0.035);
      const fMesh = new THREE.Mesh(fGeo, this.forewingMat);
      fMesh.castShadow = true;
      fPivot.add(fMesh);
      this.bodyGroup.add(fPivot);
      this.foreWingPivots.push({ side, pivot: fPivot });

      const hPivot = new THREE.Group();
      hPivot.rotation.order = 'ZYX';
      hPivot.position.set(side * 0.02, 0.021, -0.008);
      const hMesh = new THREE.Mesh(hGeo, this.hindwingMat);
      hMesh.castShadow = true;
      hPivot.add(hMesh);
      this.bodyGroup.add(hPivot);
      this.hindWingPivots.push({ side, pivot: hPivot });
    }
  }

  _syncPose(wingAngle = 0.25) {
    this.bodyGroup.position.copy(this.pos);
    this.bodyGroup.rotation.set(0, this.yaw, 0);
    this.foreWingPivots.forEach((w) => {
      w.pivot.rotation.z = w.side * wingAngle;
    });
    this.hindWingPivots.forEach((w) => {
      w.pivot.rotation.z = w.side * (wingAngle * 0.92);
    });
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

  update(dt, elapsed, isPaused, _otherRigs = [], isHovered = false, faceYaw = null) {
    const baskTarget = isHovered ? 1 : 0;
    this.baskBlend += (baskTarget - this.baskBlend) * Math.min(1, dt * 6);
    const bb = this.baskBlend;
    const b = bb * bb * (3 - 2 * bb);

    if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 4.0);
    }

    if (!isPaused && !isHovered) {
      this.modeTimer -= dt;
      if (this.mode === 'fly') {
        const push = this.airZone ? this.airZone.avoidancePush(this.pos, 0.36) : null;
        const steerX = this.flightTarget.x - this.pos.x + (push ? push.x * 1.6 : 0);
        const steerZ = this.flightTarget.z - this.pos.z + (push ? push.z * 1.6 : 0);
        const distH = Math.hypot(this.flightTarget.x - this.pos.x, this.flightTarget.z - this.pos.z);

        if (this.modeTimer <= 0) {
          this.perchTarget = this._pickPerchTarget();
          this.mode = 'approach';
          this.approachTimer = 5.0;
          this.flightTarget.set(
            this.perchTarget.pos.x,
            Math.min(3.65, this.perchTarget.pos.y + 0.52),
            this.perchTarget.pos.z
          );
        } else if (distH < 0.24) {
          this.flightTarget = this._pickFlightWaypoint();
        } else {
          if (Math.hypot(steerX, steerZ) > 0.02) {
            const desiredYaw = Math.atan2(steerX, steerZ);
            let diff = desiredYaw - this.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            this.yaw += diff * Math.min(1, dt * 3.4);
          }

          const speed = 0.58;
          const step = Math.min(distH, speed * dt);
          this.pos.x += Math.sin(this.yaw) * step;
          this.pos.z += Math.cos(this.yaw) * step;

          const gy = this.sampleGroundY(this.pos.x, this.pos.z);
          const minAlt = Math.max(gy + FLYING_AIRSPACE.minClearance, FLYING_AIRSPACE.minY);
          const pushY = push ? push.y * 0.55 : 0;
          const targetY = THREE.MathUtils.clamp(this.flightTarget.y + pushY, minAlt, FLYING_AIRSPACE.maxY);
          this.pos.y += (targetY - this.pos.y) * Math.min(1, dt * 2.6);
          if (this.airZone) {
            this.airZone.resolveAirPosition(this.pos, 0.22);
          }
        }
      } else if (this.mode === 'approach') {
        this.approachTimer -= dt;
        const approachY = Math.min(3.65, this.perchTarget.pos.y + 0.52);
        const push = this.airZone ? this.airZone.avoidancePush(this.pos, 0.32) : null;
        const dx = this.perchTarget.pos.x - this.pos.x;
        const dz = this.perchTarget.pos.z - this.pos.z;
        const distH = Math.hypot(dx, dz);
        const steerX = dx + (push ? push.x * 1.1 : 0);
        const steerZ = dz + (push ? push.z * 1.1 : 0);

        if (Math.hypot(steerX, steerZ) > 0.02) {
          const desiredYaw = Math.atan2(steerX, steerZ);
          let diff = desiredYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.yaw += diff * Math.min(1, dt * 3.8);
        }

        const speed = 0.54;
        const step = Math.min(distH, speed * dt);
        this.pos.x += Math.sin(this.yaw) * step;
        this.pos.z += Math.cos(this.yaw) * step;
        this.pos.y += (approachY + (push ? push.y * 0.4 : 0) - this.pos.y) * Math.min(1, dt * 3.0);
        if (this.airZone) {
          this.airZone.resolveAirPosition(this.pos, 0.2);
        }

        if (distH < 0.24 && Math.abs(this.pos.y - approachY) < 0.24) {
          this.mode = 'landing';
        } else if (this.approachTimer <= 0) {
          this.mode = 'fly';
          this.modeTimer = 7.0 + Math.random() * 5.0;
          this.flightTarget = this._pickFlightWaypoint();
        }
      } else if (this.mode === 'landing') {
        const dx = this.perchTarget.pos.x - this.pos.x;
        const dz = this.perchTarget.pos.z - this.pos.z;
        if (Math.hypot(dx, dz) > 0.04) {
          const desiredYaw = Math.atan2(dx, dz);
          let diff = desiredYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.yaw += diff * Math.min(1, dt * 4.2);
        }
        this.pos.x += (this.perchTarget.pos.x - this.pos.x) * Math.min(1, dt * 4.5);
        this.pos.z += (this.perchTarget.pos.z - this.pos.z) * Math.min(1, dt * 4.5);
        this.pos.y += (this.perchTarget.pos.y - this.pos.y) * Math.min(1, dt * 3.4);

        if (this.pos.distanceTo(this.perchTarget.pos) < 0.035) {
          this.pos.copy(this.perchTarget.pos);
          this.mode = 'perch';
          this.modeTimer = 3.8 + Math.random() * 2.2;
        }
      } else {
        if (this.perchTarget) {
          this.pos.copy(this.perchTarget.pos);
        }
        if (this.modeTimer <= 0) {
          this.mode = 'fly';
          this.modeTimer = 7.0 + Math.random() * 5.0;
          const liftedStart = this.pos.clone();
          liftedStart.y = Math.min(3.5, liftedStart.y + 0.45);
          this.flightTarget = this.airZone
            ? this.airZone.pickAirWaypoint(liftedStart)
            : this._pickFlightWaypoint();
        }
      }
    }

    // Authentic monarch lazy-flap + brief gliding pauses when airborne; slow sun-basking when perched/hovered
    const airborne = this.mode === 'fly' || this.mode === 'approach' || this.mode === 'landing';
    const glideEnvelope = Math.sin(elapsed * 0.9 + this.phaseOffset);
    const flapTarget = airborne
      ? glideEnvelope > 0.65
        ? 0.24 // swept-back soaring glide
        : 0.22 + Math.sin(elapsed * 10.5 + this.phaseOffset) * 0.68
      : 0.48 + Math.sin(elapsed * 1.45 + this.phaseOffset) * 0.42;

    const hoverFlap = 0.14 + Math.sin(elapsed * 2.2 + this.phaseOffset) * 0.08;
    const finalFlap = THREE.MathUtils.lerp(flapTarget, hoverFlap, b);
    this.wingAngle += (finalFlap - this.wingAngle) * Math.min(1, dt * 12);

    const bob =
      airborne && !isPaused && !isHovered
        ? Math.sin(elapsed * 10.5 + this.phaseOffset - 0.5) * 0.028
        : 0;
    const pitch = airborne ? -0.14 + Math.sin(elapsed * 5 + this.phaseOffset) * 0.05 : -0.18;

    this.bodyGroup.position.set(this.pos.x, this.pos.y + bob, this.pos.z);
    this.bodyGroup.rotation.x += (pitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.updateMatrixWorld(true);

    // Subtle swept-back soaring posture in flight, wide open fan when basking
    const sweepY = airborne && glideEnvelope > 0.65 && !isHovered ? -0.16 : 0;
    this.foreWingPivots.forEach((w) => {
      w.pivot.rotation.z = w.side * this.wingAngle;
      w.pivot.rotation.y = w.side * sweepY;
    });
    this.hindWingPivots.forEach((w) => {
      w.pivot.rotation.z = w.side * (this.wingAngle * 0.9);
      w.pivot.rotation.y = w.side * sweepY * 0.6;
    });

    // Legs tuck neatly in flight, extend when perched
    const legTuck = airborne ? 0.85 : 0.15;
    this.legs.forEach((l) => {
      l.pivot.rotation.x += (legTuck - l.pivot.rotation.x) * Math.min(1, dt * 6);
    });
    this.antennae.forEach((a, idx) => {
      a.pivot.rotation.y = a.side * (0.05 + Math.sin(elapsed * 3.2 + idx) * 0.06);
    });
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.forewingTex.dispose();
    this.hindwingTex.dispose();
    this.bodyTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 2. DAIRY COW ISOPOD (Porcellio laevis "Dairy Cow")
 *    - Porcelain-white glossy carapace with bold asymmetrical black cow spots
 *    - Prominent spear-like rear uropods + 7 pereonites + 14 cream IK legs
 *    - Energetic scurry + authentic Porcellio hunker-flatten on hover (no ball curl)
 * ============================================================================ */

function createDairyCowCarapaceMaps(variantIdx = 0) {
  const size = 256;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = canvasForDairy(diffCanvas, size, variantIdx);
  void ctx;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');
  rctx.fillStyle = '#555555';
  rctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  return { map, roughnessMap };
}

function canvasForDairy(diffCanvas, size, variantIdx) {
  const ctx = diffCanvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#fbf8ef');
  grad.addColorStop(0.15, '#f6f3ea');
  grad.addColorStop(0.5, '#efece2');
  grad.addColorStop(0.85, '#f6f3ea');
  grad.addColorStop(1.0, '#fbf8ef');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Each tergite plate is ~3.2x wider (u/X) than long (v/Y), so vertical radii are 3.2x wider!
  const patchSets = [
    [
      [62, 118, 28, 92, 0.08],
      [82, 148, 22, 68, -0.06],
      [194, 96, 26, 84, -0.05]
    ],
    [
      [134, 128, 34, 98, 0.05],
      [46, 152, 22, 70, 0.08],
      [210, 142, 24, 72, -0.08]
    ],
    [
      [96, 98, 26, 82, -0.07],
      [176, 154, 32, 94, 0.06]
    ]
  ];
  const patches = patchSets[variantIdx % patchSets.length];
  ctx.fillStyle = '#18171c';
  patches.forEach(([x, y, rx, ry, rot]) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
  return ctx;
}

export class PorcellioRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    // Distinct spotted plate maps so segments look authentically variegated
    this.plateMaps = [0, 1, 2].map((idx) => createDairyCowCarapaceMaps(idx));
    this.plateMats = this.plateMaps.map(
      (maps) =>
        new THREE.MeshPhysicalMaterial({
          map: maps.map,
          roughnessMap: maps.roughnessMap,
          roughness: 0.24,
          metalness: 0.02,
          clearcoat: 0.72,
          clearcoatRoughness: 0.18,
          side: THREE.DoubleSide
        })
    );
    this.legMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d0, roughness: 0.44 });
    this.jointMat = new THREE.MeshStandardMaterial({ color: 0xd5ccb6, roughness: 0.48 });
    this.footMat = new THREE.MeshStandardMaterial({ color: 0xbab09a, roughness: 0.52 });
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0909, roughness: 0.06, clearcoat: 1.0 });

    this.nodes = [];
    this.legs = [];
    this.legPairs = [];
    this.geometriesToDispose = [];
    this.wavePhase = 0;

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.25 + Math.random() * 0.75;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.24;
    this.hunkerBlend = 0;

    this._buildBody();
    this._resetPose();
  }

  _buildBody() {
    const headPivot = new THREE.Group();
    headPivot.rotation.order = 'YXZ';
    const headGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      createShingledTergiteGeometry(0.27, 0.105, 0.14, 0.016)
    );
    const headPlate = new THREE.Mesh(headGeo, this.plateMats[0]);
    headPlate.position.set(0, 0, -0.01);
    headPlate.castShadow = true;
    headPlate.receiveShadow = true;
    headPivot.add(headPlate);

    // Rounded anterior brow cap sealing the front cephalon cleanly
    const browGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)
    );
    const browCap = new THREE.Mesh(browGeo, this.plateMats[0]);
    browCap.scale.set(0.132, 0.095, 0.082);
    browCap.position.set(0, 0.002, 0.036);
    browCap.castShadow = true;
    browCap.receiveShadow = true;
    headPivot.add(browCap);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.02, 8, 8)),
        this.eyeMat
      );
      eye.position.set(side * 0.108, 0.042, 0.058);
      headPivot.add(eye);
    }

    const socketGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(0.0095, 7, 7)
    );
    const elbowGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(0.0065, 6, 6)
    );
    const seg1Geo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.CylinderGeometry(0.0052, 0.0085, 0.08, 6)
    );
    seg1Geo.translate(0, 0.04, 0);
    const seg2Geo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.CylinderGeometry(0.0024, 0.0052, 0.11, 6)
    );
    seg2Geo.translate(0, 0.055, 0);

    this.antennae = [];
    for (const side of [-1, 1]) {
      const basePivot = new THREE.Group();
      basePivot.position.set(side * 0.05, 0.022, 0.072);

      const socket = new THREE.Mesh(socketGeo, this.legMat);
      basePivot.add(socket);

      const seg1 = new THREE.Mesh(seg1Geo, this.legMat);
      seg1.rotation.order = 'YXZ';
      seg1.rotation.x = Math.PI * 0.44;
      seg1.rotation.y = side * 0.36;
      seg1.castShadow = true;
      basePivot.add(seg1);

      const elbowPos = new THREE.Vector3(0, 0.08, 0).applyEuler(seg1.rotation);
      const flagPivot = new THREE.Group();
      flagPivot.position.copy(elbowPos);

      const elbowBead = new THREE.Mesh(elbowGeo, this.legMat);
      flagPivot.add(elbowBead);

      const seg2 = new THREE.Mesh(seg2Geo, this.footMat);
      seg2.rotation.order = 'YXZ';
      seg2.rotation.x = Math.PI * 0.56;
      seg2.rotation.y = side * 0.44;
      seg2.castShadow = true;
      flagPivot.add(seg2);

      basePivot.add(flagPivot);
      headPivot.add(basePivot);
      this.antennae.push({ side, basePivot, flagellumPivot: flagPivot });
    }

    this.worldGroup.add(headPivot);
    this.nodes.push({ mesh: headPivot, spacing: 0, rideHeight: 0.058, pos: new THREE.Vector3(), yaw: this.yaw });

    const pereonSpecs = [
      { w: 0.335, h: 0.125, l: 0.124, flare: 0.032, spacing: 0.066, frontSweep: 0.03 },
      { w: 0.375, h: 0.138, l: 0.124, flare: 0.036, spacing: 0.068 },
      { w: 0.395, h: 0.144, l: 0.124, flare: 0.038, spacing: 0.07 },
      { w: 0.398, h: 0.146, l: 0.124, flare: 0.038, spacing: 0.07 },
      { w: 0.386, h: 0.14, l: 0.122, flare: 0.036, spacing: 0.068 },
      { w: 0.36, h: 0.132, l: 0.118, flare: 0.032, spacing: 0.064 },
      { w: 0.326, h: 0.122, l: 0.114, flare: 0.028, spacing: 0.062 }
    ];

    pereonSpecs.forEach((p, idx) => {
      const geo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        createShingledTergiteGeometry(p.w, p.h, p.l, p.flare, { frontSweep: p.frontSweep || 0 })
      );
      const mesh = new THREE.Mesh(geo, this.plateMats[(idx + 1) % 3]);
      mesh.rotation.order = 'YXZ';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.worldGroup.add(mesh);
      this.nodes.push({ mesh, spacing: p.spacing, rideHeight: 0.06, pos: new THREE.Vector3(), yaw: this.yaw });

      const pair = [];
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * (p.w * 0.28), 0.01, 0),
          restFootLocal: new THREE.Vector3(side * (p.w * 0.5), -0.06, 0.012),
          poleLocal: new THREE.Vector3(side * 0.88, 0.72, 0.08),
          femurLen: 0.08,
          tibiaLen: 0.09,
          stepHeight: 0.032,
          stepDuration: 0.13,
          legMat: this.legMat,
          jointMat: this.jointMat,
          footMat: this.footMat,
          thickness: 0.008
        });
        this.worldGroup.add(leg.group);
        this.legs.push(leg);
        pair.push(leg);
      }
      this.legPairs.push({ idx, pair });
    });

    // 5 narrower pleonites + prominent twin spear-like rear uropods
    const pleonSpecs = [
      { w: 0.268, h: 0.102, l: 0.084, flare: 0.022, spacing: 0.048 },
      { w: 0.236, h: 0.092, l: 0.078, flare: 0.02, spacing: 0.044 },
      { w: 0.202, h: 0.08, l: 0.072, flare: 0.018, spacing: 0.04 },
      { w: 0.166, h: 0.068, l: 0.066, flare: 0.014, spacing: 0.036 },
      { w: 0.128, h: 0.052, l: 0.07, flare: 0.01, spacing: 0.036, isTelson: true }
    ];

    pleonSpecs.forEach((p, idx) => {
      const geo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        createShingledTergiteGeometry(p.w, p.h, p.l, p.flare)
      );
      const mesh = new THREE.Mesh(geo, this.plateMats[(idx + 2) % 3]);
      mesh.rotation.order = 'YXZ';
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      if (p.isTelson) {
        const uGeo = createLeafPlaceholderDisposeList(
          this.geometriesToDispose,
          new THREE.ConeGeometry(0.013, 0.082, 7)
        );
        for (const side of [-1, 1]) {
          const uropod = new THREE.Mesh(uGeo, this.legMat);
          uropod.rotation.x = -Math.PI * 0.52;
          uropod.rotation.z = side * 0.24;
          uropod.position.set(side * 0.038, 0.008, -0.062);
          uropod.castShadow = true;
          mesh.add(uropod);
        }
      }

      this.worldGroup.add(mesh);
      this.nodes.push({ mesh, spacing: p.spacing, rideHeight: 0.054, pos: new THREE.Vector3(), yaw: this.yaw });
    });
  }

  _resetPose() {
    const bx = -Math.sin(this.yaw);
    const bz = -Math.cos(this.yaw);
    let cum = 0;
    this.nodes.forEach((node, idx) => {
      cum += node.spacing;
      const sx = this.pos.x + bx * cum;
      const sz = this.pos.z + bz * cum;
      node.pos.set(sx, this.sampleGroundY(sx, sz) + node.rideHeight, sz);
      node.yaw = this.yaw;
      node.mesh.position.copy(node.pos);
      node.mesh.rotation.set(0, this.yaw, 0);
      node.mesh.updateMatrixWorld(true);
      if (idx >= 1 && idx <= 7) {
        this.legPairs[idx - 1].pair.forEach((leg) => leg.snapToRest(node.mesh, this.sampleGroundY));
      }
    });
  }

  getHeadWorldPos() {
    return this.nodes[0].pos.clone();
  }

  getBodyCenterWorldPos() {
    return this.nodes[4].pos.clone();
  }

  isCurled() {
    return false;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    const paused = isPaused || isHovered;
    let moving = false;
    let turning = false;

    const hunkerTarget = isHovered ? 1 : 0;
    this.hunkerBlend += (hunkerTarget - this.hunkerBlend) * Math.min(1, dt * (isHovered ? 8 : 5));
    const hb = this.hunkerBlend;
    const hSmooth = hb * hb * (3 - 2 * hb);
    const dropY = 0.022 * hSmooth;

    if (!paused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 3.6,
        minAlign: 0.32,
        walkSpeed: 0.28,
        defaultTargetFn: () => ({ x: -1.35 + Math.random() * 2.5, z: -0.15 + Math.random() * 1.1 })
      });
    } else if (isPaused && !isHovered && faceYaw !== null) {
      turning = turnSegmentedChainTowardYaw(this, dt, faceYaw, 3.8);
    }

    const activeMove = moving || turning || Boolean(this.isTurning);
    const targetFactor = activeMove ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 7);

    const head = this.nodes[0];
    const gy = this.sampleGroundY(this.pos.x, this.pos.z);
    const idleSweep = moving ? 0 : Math.sin(elapsed * 1.3 + this.phaseOffset) * 0.08 * (1 - hSmooth);
    const headYaw = this.yaw + idleSweep;
    head.pos.set(this.pos.x, gy + head.rideHeight - dropY, this.pos.z);
    head.yaw = headYaw;
    head.mesh.position.copy(head.pos);
    head.mesh.rotation.set(0, headYaw, 0);
    head.mesh.updateMatrixWorld(true);

    const antFreq = isHovered ? 14 : moving ? 8.5 : 2.8;
    const antAmp = isHovered ? 0.26 : moving ? 0.2 : 0.09;
    this.antennae.forEach((a, idx) => {
      const ph = elapsed * antFreq + idx * 1.7 + this.phaseOffset;
      a.basePivot.rotation.y = a.side * (0.22 + Math.sin(ph) * antAmp);
      a.basePivot.rotation.x = 0.08 + Math.cos(ph * 1.3) * antAmp * 0.55;
      a.flagellumPivot.rotation.x = 0.24 + Math.sin(ph * 1.6) * antAmp * 0.65;
    });

    const maxTurn = 0.2;
    for (let i = 1; i < this.nodes.length; i++) {
      const prev = this.nodes[i - 1];
      const curr = this.nodes[i];
      const dx = curr.pos.x - prev.pos.x;
      const dz = curr.pos.z - prev.pos.z;
      let segYaw = Math.atan2(-dx, -dz);
      let dYaw = segYaw - prev.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      if (Math.abs(dYaw) > maxTurn) segYaw = prev.yaw + Math.sign(dYaw) * maxTurn;
      curr.yaw = segYaw;

      const nx = prev.pos.x - Math.sin(segYaw) * curr.spacing;
      const nz = prev.pos.z - Math.cos(segYaw) * curr.spacing;
      const ng = this.sampleGroundY(nx, nz) + curr.rideHeight - dropY;
      curr.pos.set(nx, THREE.MathUtils.clamp(ng, prev.pos.y - 0.022, prev.pos.y + 0.022), nz);

      const waveRoll = moving ? Math.sin(this.wavePhase + i * 0.65) * 0.022 * this.speedFactor : 0;
      curr.mesh.position.copy(curr.pos);
      curr.mesh.rotation.set(0, segYaw, waveRoll);
      curr.mesh.updateMatrixWorld(true);
    }

    if (activeMove) this.wavePhase += dt * 13.0 * Math.max(0.4, this.speedFactor);
    const velLead = moving ? new THREE.Vector3(Math.sin(this.yaw) * 0.055, 0, Math.cos(this.yaw) * 0.055) : null;

    this.legPairs.forEach((lp, pIdx) => {
      const node = this.nodes[pIdx + 1];
      lp.pair.forEach((leg, sideIdx) => {
        const ideal = leg.computeIdealWorldFoot(node.mesh, this.sampleGroundY, velLead);
        const dist = leg.plantedPos.distanceTo(ideal);
        const waveTrig = Math.sin(this.wavePhase + (6 - pIdx) * 0.88 + sideIdx * Math.PI * 0.6);
        if (!leg.stepping && ((activeMove && waveTrig > 0.6 && dist > 0.02) || dist > 0.08)) {
          leg.startStep(ideal);
        }
        leg.advance(dt, node.mesh);
      });
    });
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.plateMaps.forEach((m) => {
      m.map.dispose();
      m.roughnessMap.dispose();
    });
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 3. EUROPEAN STAG BEETLE (Lucanus cervus — male)
 *    - Glossy mahogany-chestnut elytra + dark brown-black pronotum & shielded head
 *    - Large curved maroon antler mandibles with forked tips & inner teeth
 *    - Elbowed lamellate antennae + 6 dark burgundy IK legs
 *    - Hover: classic anterior threat posture rearing up & spreading antlers wide!
 * ============================================================================ */

function createStagElytraTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.45, 16, size * 0.5, size * 0.5, size * 0.52);
  grad.addColorStop(0.0, '#722312');
  grad.addColorStop(0.55, '#591a0d');
  grad.addColorStop(1.0, '#360f07');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Crisp central suture seam
  ctx.strokeStyle = 'rgba(20, 8, 5, 0.9)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 10);
  ctx.lineTo(size * 0.5, size - 10);
  ctx.stroke();

  // Dark scutellum triangle
  ctx.fillStyle = '#1d120f';
  ctx.beginPath();
  ctx.moveTo(size * 0.5 - 16, 22);
  ctx.lineTo(size * 0.5 + 16, 22);
  ctx.lineTo(size * 0.5, 48);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LucanusRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.elytraTex = createStagElytraTexture();
    this.geometriesToDispose = [];

    this.elytraMat = new THREE.MeshPhysicalMaterial({
      map: this.elytraTex,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.85
    });
    this.thoraxMat = new THREE.MeshPhysicalMaterial({
      color: 0x201513,
      roughness: 0.34,
      clearcoat: 0.45,
      clearcoatRoughness: 0.24
    });
    this.antlerMat = new THREE.MeshPhysicalMaterial({
      color: 0x6b1d12,
      roughness: 0.2,
      clearcoat: 0.78,
      clearcoatRoughness: 0.15
    });
    this.legMat = new THREE.MeshStandardMaterial({ color: 0x2c1410, roughness: 0.38 });
    this.footMat = new THREE.MeshStandardMaterial({ color: 0x1a0c09, roughness: 0.44 });
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x090707, roughness: 0.05, clearcoat: 1.0 });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.45 + Math.random() * 0.9;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.24;
    this.activeTripod = 0;
    this.tripodCooldown = 0;
    this.legs = [];
    this.threatBlend = 0;

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Elongated mahogany chestnut elytra abdomen dome facing +Z
    const elytraGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      createPlanarTopDomeGeometry(0.175, 0.13, 0.285)
    );
    const elytra = new THREE.Mesh(elytraGeo, this.elytraMat);
    elytra.position.set(0, 0.075, -0.09);
    elytra.castShadow = true;
    elytra.receiveShadow = true;
    this.bodyGroup.add(elytra);

    const belly = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(1, 14, 10)),
      this.thoraxMat
    );
    belly.scale.set(0.15, 0.045, 0.25);
    belly.position.set(0, 0.072, -0.085);
    belly.castShadow = true;
    this.bodyGroup.add(belly);

    // Broad dark brown-black pronotum shield hinged at waist (+Z)
    this.pronotumGroup = new THREE.Group();
    this.pronotumGroup.position.set(0, 0.095, 0.14);
    this.bodyGroup.add(this.pronotumGroup);

    const pronotum = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(1, 18, 12)),
      this.thoraxMat
    );
    pronotum.scale.set(0.175, 0.082, 0.105);
    pronotum.position.set(0, 0.005, 0.06);
    pronotum.castShadow = true;
    this.pronotumGroup.add(pronotum);

    // Shielded rectangular male stag head
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.006, 0.145);
    this.pronotumGroup.add(this.headGroup);

    const headMesh = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(1, 16, 10)),
      this.thoraxMat
    );
    headMesh.scale.set(0.142, 0.066, 0.078);
    headMesh.position.set(0, 0.005, 0.032);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Glossy eyes + elbowed lamellate antennae
    this.antennae = [];
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.017, 8, 8)),
        this.eyeMat
      );
      eye.position.set(side * 0.12, 0.004, 0.045);
      this.headGroup.add(eye);

      const antPivot = new THREE.Group();
      antPivot.position.set(side * 0.092, -0.008, 0.068);
      const scape = new THREE.Mesh(
        createLeafPlaceholderDisposeList(
          this.geometriesToDispose,
          new THREE.CylinderGeometry(0.004, 0.005, 0.065, 6)
        ),
        this.legMat
      );
      scape.rotation.z = -side * 1.15;
      scape.rotation.x = 0.35;
      scape.position.set(side * 0.028, 0, 0.015);
      antPivot.add(scape);

      const funicle = new THREE.Mesh(
        createLeafPlaceholderDisposeList(
          this.geometriesToDispose,
          new THREE.CylinderGeometry(0.0035, 0.004, 0.055, 6)
        ),
        this.legMat
      );
      funicle.rotation.x = Math.PI * 0.48;
      funicle.position.set(side * 0.055, 0.004, 0.048);
      antPivot.add(funicle);

      // 4 tiny comb-like lamellae plates at tip
      const clubGeo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        new THREE.BoxGeometry(0.016, 0.004, 0.007)
      );
      for (let k = 0; k < 4; k++) {
        const blade = new THREE.Mesh(clubGeo, this.antlerMat);
        blade.position.set(side * (0.064 + (side > 0 ? k : -k) * 0.001), 0.006, 0.068 + k * 0.007);
        antPivot.add(blade);
      }
      this.headGroup.add(antPivot);
      this.antennae.push({ side, pivot: antPivot });
    }

    // Iconic Male Antler Mandibles with graceful curve, inner median tooth & forked apex
    this.mandibles = [];
    for (const side of [-1, 1]) {
      const mPivot = new THREE.Group();
      mPivot.position.set(side * 0.068, -0.004, 0.082);

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.042, 0.008, 0.085),
        new THREE.Vector3(side * 0.058, 0.022, 0.175),
        new THREE.Vector3(side * 0.018, 0.03, 0.255)
      ]);
      const mainGeo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        new THREE.TubeGeometry(curve, 14, 0.016, 8, false)
      );
      const mainBeam = new THREE.Mesh(mainGeo, this.antlerMat);
      mainBeam.castShadow = true;
      mPivot.add(mainBeam);

      // Forked upper & inner tips
      const forkGeo = createLeafPlaceholderDisposeList(
        this.geometriesToDispose,
        new THREE.ConeGeometry(0.011, 0.055, 7)
      );
      const upperTip = new THREE.Mesh(forkGeo, this.antlerMat);
      upperTip.rotation.x = 0.85;
      upperTip.rotation.z = side * 0.45;
      upperTip.position.set(side * 0.008, 0.042, 0.268);
      mPivot.add(upperTip);

      // Prominent inner median wrestling tooth
      const tooth = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.ConeGeometry(0.009, 0.036, 7)),
        this.antlerMat
      );
      tooth.rotation.z = side * Math.PI * 0.48;
      tooth.rotation.y = side * 0.2;
      tooth.position.set(side * 0.032, 0.022, 0.165);
      mPivot.add(tooth);

      this.headGroup.add(mPivot);
      this.mandibles.push({ side, pivot: mPivot });
    }

    // EXACTLY 6 sturdy dark burgundy thoracic IK legs
    const legSpecs = [
      { zHip: 0.145, zRest: 0.26, xHip: 0.115, xRest: 0.285, poleZ: 0.45 },
      { zHip: 0.005, zRest: 0.01, xHip: 0.12, xRest: 0.305, poleZ: 0.02 },
      { zHip: -0.14, zRest: -0.27, xHip: 0.11, xRest: 0.285, poleZ: -0.48 }
    ];
    legSpecs.forEach((ps) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * ps.xHip, 0.072, ps.zHip),
          restFootLocal: new THREE.Vector3(side * ps.xRest, -0.025, ps.zRest),
          poleLocal: new THREE.Vector3(side * 0.85, 0.9, ps.poleZ),
          femurLen: 0.135,
          tibiaLen: 0.155,
          stepHeight: 0.052,
          stepDuration: 0.16,
          legMat: this.legMat,
          jointMat: this.legMat,
          footMat: this.footMat,
          thickness: 0.0105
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

    const threatTarget = isHovered ? 1 : 0;
    this.threatBlend += (threatTarget - this.threatBlend) * Math.min(1, dt * (isHovered ? 6.5 : 4.2));
    const tb = this.threatBlend;
    const t = tb * tb * (3 - 2 * tb);

    if (!paused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 2.8,
        minAlign: 0.1,
        walkSpeed: 0.145,
        defaultTargetFn: () => ({ x: -1.25 + Math.random() * 2.4, z: -0.2 + Math.random() * 1.1 })
      });
    } else if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 3.8);
    }

    const activeMove = moving || Boolean(this.isTurning);
    const targetFactor = activeMove ? 1 : 0;
    this.speedFactor += (targetFactor - this.speedFactor) * Math.min(1, dt * 6);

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
    const bodyRearPitch = THREE.MathUtils.lerp(slopePitch, slopePitch - 0.14, t);

    this.bodyGroup.position.set(this.pos.x, gy + t * 0.014, this.pos.z);
    this.bodyGroup.rotation.x += (bodyRearPitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.updateMatrixWorld(true);

    // Classic Stag Beetle threat stance: rear pronotum & head upward, spread antler mandibles wide!
    const idleLook = moving ? 0 : Math.sin(elapsed * 1.3 + this.phaseOffset) * 0.08 * (1 - t * 0.6);
    this.pronotumGroup.rotation.x = THREE.MathUtils.lerp(0, -0.24, t);
    this.pronotumGroup.rotation.y = idleLook * 0.6;
    this.headGroup.rotation.x = THREE.MathUtils.lerp(0, -0.18, t);
    this.headGroup.rotation.y = idleLook * 0.5;

    const mandQuiver = Math.sin(elapsed * 18 + this.phaseOffset) * 0.03 * t;
    this.mandibles.forEach((m) => {
      m.pivot.rotation.y = m.side * (0.04 + 0.42 * t + mandQuiver);
    });
    this.antennae.forEach((a, idx) => {
      const f = isHovered ? 9 : moving ? 6 : 2.5;
      a.pivot.rotation.y = a.side * (0.14 * t + Math.sin(elapsed * f + idx * 1.4) * (0.06 + 0.08 * t));
    });

    const tripods = [
      [0, 3, 4],
      [1, 2, 5]
    ];
    const velLead = moving ? new THREE.Vector3(Math.sin(this.yaw) * 0.07, 0, Math.cos(this.yaw) * 0.07) : null;
    this.tripodCooldown -= dt;
    const curGroup = tripods[this.activeTripod];
    if (!curGroup.some((idx) => this.legs[idx].stepping) && this.tripodCooldown <= 0) {
      const next = 1 - this.activeTripod;
      const cand = tripods[next];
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
        this.activeTripod = next;
        this.tripodCooldown = 0.06;
        cand.forEach((idx) => this.legs[idx].startStep(ideals.get(idx)));
      }
    }
    this.legs.forEach((leg) => leg.advance(dt, this.bodyGroup));
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.elytraTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 4. GHOST MANTIS (Phyllocrania paradoxa)
 *    - Tall asymmetrical leaf-crown (corona) + ruffled prothorax leaf shields
 *    - Jagged dried-leaf abdomen in rich umber, espresso & withered cinnamon
 *    - 2 serrated raptorial forelegs + 4 dark leaf-lobed walking IK legs
 *    - Hypnotic double-harmonic wind-tremble sway & dramatic display on hover
 * ============================================================================ */

function createGhostMantisTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, '#4a2e1d');
  grad.addColorStop(0.35, '#6e452a');
  grad.addColorStop(0.7, '#3b2416');
  grad.addColorStop(1.0, '#593621');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Dried leaf venation & dark bark mottling
  ctx.strokeStyle = 'rgba(28, 16, 9, 0.45)';
  ctx.lineWidth = 3;
  for (let y = 24; y < size; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(size * 0.5, y - 14, size, y + 8);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PhyllocraniaRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.leafTex = createGhostMantisTexture();
    this.geometriesToDispose = [];

    this.leafMat = new THREE.MeshStandardMaterial({
      map: this.leafTex,
      roughness: 0.72,
      side: THREE.DoubleSide
    });
    this.darkBarkMat = new THREE.MeshStandardMaterial({
      color: 0x331f14,
      roughness: 0.7
    });
    this.tanLeafMat = new THREE.MeshStandardMaterial({
      color: 0x7b5234,
      roughness: 0.68,
      side: THREE.DoubleSide
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x26150c,
      roughness: 0.14,
      clearcoat: 0.9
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
    this.activeDiag = 0;
    this.gaitCooldown = 0;
    this.legs = [];
    this.displayBlend = 0;

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Jagged withered-leaf flattened abdomen
    this.abdomenPivot = new THREE.Group();
    this.abdomenPivot.position.set(0, 0.15, -0.02);
    this.abdomenPivot.rotation.x = -0.28;
    this.bodyGroup.add(this.abdomenPivot);

    const abdShape = new THREE.Shape();
    abdShape.moveTo(0, 0.02);
    abdShape.lineTo(0.085, -0.06);
    abdShape.lineTo(0.115, -0.14);
    abdShape.lineTo(0.088, -0.23);
    abdShape.lineTo(0.055, -0.32);
    abdShape.lineTo(0, -0.37);
    abdShape.lineTo(-0.055, -0.32);
    abdShape.lineTo(-0.088, -0.23);
    abdShape.lineTo(-0.115, -0.14);
    abdShape.lineTo(-0.085, -0.06);
    abdShape.closePath();

    const abdGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.ExtrudeGeometry(abdShape, { depth: 0.032, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01 })
    );
    abdGeo.rotateX(Math.PI * 0.5);
    const abdMesh = new THREE.Mesh(abdGeo, this.leafMat);
    abdMesh.position.set(0, 0.015, 0);
    abdMesh.castShadow = true;
    this.abdomenPivot.add(abdMesh);

    // Upright prothorax with ruffled lateral dead-leaf shield flanges
    this.thoraxPivot = new THREE.Group();
    this.thoraxPivot.position.set(0, 0.148, 0.015);
    this.thoraxPivot.rotation.x = 0.58;
    this.bodyGroup.add(this.thoraxPivot);

    const prothorax = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.CapsuleGeometry(0.022, 0.22, 5, 8)),
      this.darkBarkMat
    );
    prothorax.position.set(0, 0.125, 0);
    prothorax.castShadow = true;
    this.thoraxPivot.add(prothorax);

    // Flared leaf flange collar along prothorax sides
    const flangeShape = new THREE.Shape();
    flangeShape.moveTo(0, 0.02);
    flangeShape.lineTo(0.068, 0.065);
    flangeShape.lineTo(0.052, 0.14);
    flangeShape.lineTo(0.072, 0.19);
    flangeShape.lineTo(0, 0.22);
    flangeShape.lineTo(-0.072, 0.19);
    flangeShape.lineTo(-0.052, 0.14);
    flangeShape.lineTo(-0.068, 0.065);
    flangeShape.closePath();
    const flangeGeo = createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.ShapeGeometry(flangeShape));
    const flangeMesh = new THREE.Mesh(flangeGeo, this.tanLeafMat);
    flangeMesh.position.set(0, 0.015, -0.005);
    flangeMesh.castShadow = true;
    this.thoraxPivot.add(flangeMesh);

    // Iconic asymmetrical crooked leaf-crown head (corona)
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, 0.255, 0.01);
    this.headPivot.rotation.x = -0.52;
    this.thoraxPivot.add(this.headPivot);

    const headCore = new THREE.Mesh(
      createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.ConeGeometry(0.044, 0.078, 3)),
      this.darkBarkMat
    );
    headCore.rotation.z = Math.PI;
    headCore.rotation.y = Math.PI;
    headCore.scale.set(1.2, 0.9, 0.72);
    this.headPivot.add(headCore);

    // Tall crooked asymmetrical crown above head
    const crownShape = new THREE.Shape();
    crownShape.moveTo(-0.022, 0);
    crownShape.lineTo(-0.036, 0.055);
    crownShape.lineTo(-0.012, 0.125);
    crownShape.lineTo(0.014, 0.145);
    crownShape.lineTo(0.032, 0.095);
    crownShape.lineTo(0.022, 0);
    crownShape.closePath();
    const crownGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.ExtrudeGeometry(crownShape, { depth: 0.012, bevelEnabled: false })
    );
    const corona = new THREE.Mesh(crownGeo, this.tanLeafMat);
    corona.position.set(0, 0.025, -0.006);
    corona.rotation.z = -0.14;
    corona.castShadow = true;
    this.headPivot.add(corona);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(0.022, 10, 8)),
        this.eyeMat
      );
      eye.scale.set(1.0, 1.3, 0.9);
      eye.position.set(side * 0.042, 0.018, 0.012);
      this.headPivot.add(eye);

      const ant = new THREE.Mesh(
        createLeafPlaceholderDisposeList(
          this.geometriesToDispose,
          new THREE.CylinderGeometry(0.002, 0.0035, 0.145, 5)
        ),
        this.tanLeafMat
      );
      ant.rotation.x = 0.72;
      ant.rotation.z = -side * 0.36;
      ant.position.set(side * 0.028, 0.068, 0.042);
      this.headPivot.add(ant);
    }

    // 2 Serrated raptorial forelegs
    this.forelegs = [];
    for (const side of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 0.028, 0.2, 0.016);
      const coxa = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.CapsuleGeometry(0.01, 0.105, 4, 8)),
        this.darkBarkMat
      );
      coxa.rotation.x = 2.35;
      coxa.rotation.z = -side * 0.16;
      coxa.position.set(side * 0.014, -0.052, 0.046);
      armPivot.add(coxa);

      const femur = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.CapsuleGeometry(0.016, 0.115, 4, 8)),
        this.tanLeafMat
      );
      femur.rotation.x = 0.65;
      femur.position.set(side * 0.02, -0.065, 0.12);
      femur.castShadow = true;
      armPivot.add(femur);

      const tibia = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.CapsuleGeometry(0.007, 0.092, 4, 6)),
        this.darkBarkMat
      );
      tibia.rotation.x = 2.45;
      tibia.position.set(side * 0.018, -0.072, 0.13);
      armPivot.add(tibia);

      this.thoraxPivot.add(armPivot);
      this.forelegs.push({ side, armPivot });
    }

    // 4 walking IK legs adorned with ragged dark dried-leaf lobes
    const lobeShape = new THREE.Shape();
    lobeShape.moveTo(0, -0.42);
    lobeShape.lineTo(0.042, -0.18);
    lobeShape.lineTo(0.026, 0.04);
    lobeShape.lineTo(0.048, 0.25);
    lobeShape.lineTo(0, 0.44);
    lobeShape.lineTo(-0.022, 0.12);
    lobeShape.closePath();
    const lobeGeo = createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.ShapeGeometry(lobeShape));

    [
      { zHip: 0.018, zRest: 0.15, xHip: 0.06, xRest: 0.235, poleZ: 0.35 },
      { zHip: -0.055, zRest: -0.21, xHip: 0.06, xRest: 0.245, poleZ: -0.45 }
    ].forEach((wp) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * wp.xHip, 0.145, wp.zHip),
          restFootLocal: new THREE.Vector3(side * wp.xRest, -0.025, wp.zRest),
          poleLocal: new THREE.Vector3(side * 0.9, 0.92, wp.poleZ),
          femurLen: 0.155,
          tibiaLen: 0.175,
          stepHeight: 0.05,
          stepDuration: 0.19,
          legMat: this.darkBarkMat,
          jointMat: this.tanLeafMat,
          footMat: this.darkBarkMat,
          thickness: 0.0075
        });
        const lobe = new THREE.Mesh(lobeGeo, this.tanLeafMat);
        lobe.scale.set(side, 1, 1);
        lobe.rotation.y = side * 0.4;
        leg.femurMesh.add(lobe);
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

    const dispTarget = isHovered ? 1 : 0;
    this.displayBlend += (dispTarget - this.displayBlend) * Math.min(1, dt * (isHovered ? 4.5 : 2.6));
    const db = this.displayBlend;
    const d = db * db * (3 - 2 * db);

    if (!paused) {
      moving = advanceWanderSteering(this, dt, otherRigs, {
        yawRate: 2.8,
        minAlign: 0.22,
        walkSpeed: 0.155,
        defaultTargetFn: () => ({ x: -1.3 + Math.random() * 2.5, z: -0.2 + Math.random() * 1.1 })
      });
    } else if (isPaused && faceYaw !== null) {
      turnTowardFaceYaw(this, dt, faceYaw, 3.6);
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

    // Double-harmonic dead-leaf-in-the-wind trembling rock
    const windSway =
      Math.sin(elapsed * 2.1 + this.phaseOffset) + 0.35 * Math.sin(elapsed * 3.8 + this.phaseOffset * 1.3);
    const swayOffset = windSway * THREE.MathUtils.lerp(0.024, 0.036, d);
    const swayRoll = windSway * THREE.MathUtils.lerp(0.068, 0.105, d);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.bodyGroup.position.set(this.pos.x + rightX * swayOffset, gy, this.pos.z + rightZ * swayOffset);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 8);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.rotation.z = swayRoll;
    this.bodyGroup.updateMatrixWorld(true);

    this.thoraxPivot.rotation.x = THREE.MathUtils.lerp(0.58, 0.28, d);
    this.headPivot.rotation.x = THREE.MathUtils.lerp(-0.52, -0.26, d);
    this.headPivot.rotation.y = Math.sin(elapsed * 1.3 + this.phaseOffset) * 0.24;
    this.headPivot.rotation.z = Math.sin(elapsed * 0.9 + this.phaseOffset) * 0.14 * d;
    this.abdomenPivot.rotation.x = THREE.MathUtils.lerp(-0.28, -0.5, d);
    this.forelegs.forEach((f, idx) => {
      f.armPivot.rotation.y = f.side * 0.62 * d;
      f.armPivot.rotation.z = -f.side * 0.36 * d;
      f.armPivot.rotation.x = -0.34 * d + Math.sin(elapsed * 2.5 + idx * 0.5 + this.phaseOffset) * 0.06;
    });

    const diags = [
      [0, 3],
      [1, 2]
    ];
    const velLead = moving ? new THREE.Vector3(Math.sin(this.yaw) * 0.06, 0, Math.cos(this.yaw) * 0.06) : null;
    this.gaitCooldown -= dt;
    const activeGroup = diags[this.activeDiag];
    if (!activeGroup.some((idx) => this.legs[idx].stepping) && this.gaitCooldown <= 0) {
      const nextDiag = 1 - this.activeDiag;
      const cand = diags[nextDiag];
      let maxStretch = 0;
      const ideals = new Map();
      cand.forEach((idx) => {
        const leg = this.legs[idx];
        const ideal = leg.computeIdealWorldFoot(this.bodyGroup, this.sampleGroundY, velLead);
        ideals.set(idx, ideal);
        const dist = leg.plantedPos.distanceTo(ideal);
        if (dist > maxStretch) maxStretch = dist;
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
    this.leafTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

/* ============================================================================
 * 5. PEACOCK SPIDER (Maratus volans — male)
 *    - Fiery orange & turquoise striped cephalothorax with 8 glossy eyes
 *    - Foldable abdominal lateral flaps painted in iridescent blue, crimson,
 *      black spots & snow-white border fringe
 *    - 8 jointed IK legs: Pair III elongated black with white semaphore tips!
 *    - Hover: flips abdominal fan STRAIGHT UPWARD, unfurls side flaps, shimmies
 *      and waves elongated white-tipped Pair III legs in iconic courtship dance!
 * ============================================================================ */

function createPeacockFanTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Electric iridescent turquoise-blue outer abdominal fan
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.52, 24, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0.0, '#10d6d2');
  grad.addColorStop(0.65, '#0896d6');
  grad.addColorStop(0.88, '#174278');
  grad.addColorStop(0.95, '#faf7ef');
  grad.addColorStop(1.0, '#faf7ef');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  // Symmetrical crimson-red peacock fan bands & paired black eyespots
  ctx.fillStyle = '#e02d12';
  ctx.beginPath();
  ctx.ellipse(cx, 250, 42, 118, 0, 0, Math.PI * 2);
  ctx.fill();

  for (const side of [-1, 1]) {
    ctx.fillStyle = '#e63315';
    ctx.beginPath();
    ctx.ellipse(cx + side * 110, 215, 32, 84, side * 0.32, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(cx + side * 78, 360, 44, 24, -side * 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Deep velvety black paired eyespots with bright cyan glint
    ctx.fillStyle = '#0e0d10';
    ctx.beginPath();
    ctx.ellipse(cx + side * 66, 260, 28, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPeacockProsomaTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#221814';
  ctx.fillRect(0, 0, size, size);

  // Dorsal orange-red and pale silver-blue cephalothorax stripes
  const cx = size * 0.5;
  ctx.fillStyle = '#e34c18';
  ctx.fillRect(cx - 28, 12, 16, size - 24);
  ctx.fillRect(cx + 12, 12, 16, size - 24);
  ctx.fillStyle = '#53b8d6';
  ctx.fillRect(cx - 6, 16, 12, size - 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MaratusRig {
  constructor({ x, z, rotationY, sampleGroundY, walkZone, instanceId }) {
    this.sampleGroundY = sampleGroundY;
    this.walkZone = walkZone || null;
    this.instanceId = instanceId;
    this.worldGroup = new THREE.Group();
    this.root = this.worldGroup;

    this.fanTex = createPeacockFanTexture();
    this.prosomaTex = createPeacockProsomaTexture();
    this.geometriesToDispose = [];

    this.prosomaMat = new THREE.MeshStandardMaterial({ map: this.prosomaTex, roughness: 0.68 });
    this.fanMat = new THREE.MeshPhysicalMaterial({
      map: this.fanTex,
      roughness: 0.32,
      metalness: 0.12,
      clearcoat: 0.5,
      side: THREE.DoubleSide
    });
    this.fanFlapMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ca8db,
      emissive: 0x06253b,
      emissiveIntensity: 0.25,
      roughness: 0.28,
      metalness: 0.18,
      side: THREE.DoubleSide
    });
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x060606, roughness: 0.04, clearcoat: 1.0 });
    this.legMat = new THREE.MeshStandardMaterial({ color: 0x5c3c28, roughness: 0.56 });
    this.bandMat = new THREE.MeshStandardMaterial({ color: 0xc2ab8e, roughness: 0.56 });
    this.leg3Mat = new THREE.MeshStandardMaterial({ color: 0x161418, roughness: 0.5 });
    this.whiteTipMat = new THREE.MeshStandardMaterial({ color: 0xfbf8f0, roughness: 0.35 });

    this.pos = new THREE.Vector3(x, sampleGroundY(x, z), z);
    this.yaw = rotationY || 0;
    this.targetX = x;
    this.targetZ = z;
    this.waitTimer = 0.4 + Math.random() * 0.8;
    this.stuckTimer = 0;
    this.phaseOffset = Math.random() * Math.PI * 2;
    this.speedFactor = 0;
    this.bodyClearance = 0.18;
    this.activeTetrapod = 0;
    this.gaitCooldown = 0;
    this.legs = [];
    this.hopState = null;
    this.hopCooldown = 5.5 + Math.random() * 4.5;
    this.danceBlend = 0;

    this._buildBody();
    this._snapToGround();
  }

  _buildBody() {
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.rotation.order = 'YXZ';
    this.worldGroup.add(this.bodyGroup);

    // Compact striped prosoma facing strictly +Z
    this.prosomaGroup = new THREE.Group();
    this.prosomaGroup.position.set(0, 0.095, 0.045);
    this.bodyGroup.add(this.prosomaGroup);

    const prosomaGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.SphereGeometry(1, 18, 12)
    );
    const pPos = prosomaGeo.attributes.position;
    const pUv = prosomaGeo.attributes.uv;
    for (let i = 0; i < pPos.count; i++) {
      const vx = pPos.getX(i);
      const vy = pPos.getY(i);
      const vz = pPos.getZ(i);
      if (vy >= 0) {
        pUv.setXY(i, 0.5 + vx * 0.46, 0.5 + vz * 0.46);
      } else {
        pUv.setXY(i, 0.04, 0.04);
      }
    }
    pUv.needsUpdate = true;
    const pMesh = new THREE.Mesh(prosomaGeo, this.prosomaMat);
    pMesh.scale.set(0.102, 0.078, 0.11);
    pMesh.castShadow = true;
    this.prosomaGroup.add(pMesh);

    [
      { x: 0.032, y: 0.02, z: 0.098, r: 0.028 },
      { x: 0.068, y: 0.022, z: 0.084, r: 0.016 },
      { x: 0.06, y: 0.04, z: 0.04, r: 0.009 },
      { x: 0.075, y: 0.042, z: -0.006, r: 0.013 }
    ].forEach((e) => {
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(
          createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.SphereGeometry(e.r, 10, 10)),
          this.eyeMat
        );
        eye.position.set(side * e.x, e.y, e.z);
        this.prosomaGroup.add(eye);
      }
    });

    this.pedipalps = [];
    for (const side of [-1, 1]) {
      const palp = new THREE.Group();
      palp.position.set(side * 0.048, -0.014, 0.092);
      const mesh = new THREE.Mesh(
        createLeafPlaceholderDisposeList(this.geometriesToDispose, new THREE.CapsuleGeometry(0.011, 0.028, 4, 8)),
        this.whiteTipMat
      );
      mesh.rotation.x = 0.65;
      mesh.rotation.z = side * 0.35;
      mesh.position.set(0, -0.012, 0.014);
      palp.add(mesh);
      this.prosomaGroup.add(palp);
      this.pedipalps.push({ side, pivot: palp });
    }

    // Articulated Peacock Fan Abdomen hinged at rear of cephalothorax (-Z)
    this.fanPivot = new THREE.Group();
    this.fanPivot.rotation.order = 'YXZ';
    this.fanPivot.position.set(0, 0.105, -0.055);
    this.bodyGroup.add(this.fanPivot);

    const fanGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      createPlanarTopDomeGeometry(0.118, 0.082, 0.135)
    );
    const mainFan = new THREE.Mesh(fanGeo, this.fanMat);
    mainFan.position.set(0, -0.018, -0.115);
    mainFan.castShadow = true;
    mainFan.receiveShadow = true;
    this.fanPivot.add(mainFan);

    // Foldable lateral iridescent blue abdominal flaps on left (-X) and right (+X) flanks
    const flapGeo = createLeafPlaceholderDisposeList(
      this.geometriesToDispose,
      new THREE.CircleGeometry(1, 14, -Math.PI * 0.5, Math.PI)
    );
    this.fanFlaps = [];
    for (const side of [-1, 1]) {
      const fPivot = new THREE.Group();
      fPivot.position.set(side * 0.102, 0.002, -0.115);
      const flapMesh = new THREE.Mesh(flapGeo, this.fanFlapMat);
      flapMesh.rotation.x = -Math.PI * 0.5;
      if (side < 0) flapMesh.rotation.z = Math.PI;
      flapMesh.scale.set(0.072, 0.11, 1);
      fPivot.visible = false;
      fPivot.add(flapMesh);
      this.fanPivot.add(fPivot);
      this.fanFlaps.push({ side, pivot: fPivot, mesh: flapMesh });
    }

    // EXACTLY 8 jointed IK legs: Pair III (index 2 -> legs[4], legs[5]) elongated, jet-black, white-tipped!
    const pairSpecs = [
      { zHip: 0.095, zRest: 0.2, xHip: 0.076, xRest: 0.21, poleZ: 0.62, lenMul: 0.95, thick: 0.0085, isL3: false },
      { zHip: 0.055, zRest: 0.095, xHip: 0.088, xRest: 0.235, poleZ: 0.22, lenMul: 0.92, thick: 0.008, isL3: false },
      { zHip: 0.012, zRest: -0.015, xHip: 0.088, xRest: 0.285, poleZ: -0.05, lenMul: 1.48, thick: 0.01, isL3: true },
      { zHip: -0.032, zRest: -0.155, xHip: 0.078, xRest: 0.22, poleZ: -0.62, lenMul: 1.0, thick: 0.0085, isL3: false }
    ];

    pairSpecs.forEach((ps) => {
      for (const side of [-1, 1]) {
        const leg = new IKLeg({
          hipLocal: new THREE.Vector3(side * ps.xHip, 0.078, ps.zHip),
          restFootLocal: new THREE.Vector3(side * ps.xRest, -0.018, ps.zRest),
          poleLocal: new THREE.Vector3(side * 0.86, 0.92, ps.poleZ),
          femurLen: 0.115 * ps.lenMul,
          tibiaLen: 0.132 * ps.lenMul,
          stepHeight: 0.048,
          stepDuration: 0.115,
          legMat: ps.isL3 ? this.leg3Mat : this.legMat,
          jointMat: ps.isL3 ? this.leg3Mat : this.bandMat,
          footMat: ps.isL3 ? this.whiteTipMat : this.bandMat,
          thickness: ps.thick
        });
        if (ps.isL3) leg.footTip.scale.setScalar(1.9);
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

  _tryStartHop() {
    if (!this.walkZone) return false;
    const hopDist = 0.28;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const endX = this.pos.x + fx * hopDist;
    const endZ = this.pos.z + fz * hopDist;
    if (!this.walkZone.isWalkable(this.pos.x + fx * hopDist * 0.5, this.pos.z + fz * hopDist * 0.5)) return false;
    if (!this.walkZone.isWalkable(endX, endZ)) return false;
    this.hopState = {
      startPos: this.pos.clone(),
      endPos: new THREE.Vector3(endX, this.sampleGroundY(endX, endZ), endZ),
      elapsed: 0,
      duration: 0.28
    };
    return true;
  }

  update(dt, elapsed, isPaused, otherRigs = [], isHovered = false, faceYaw = null) {
    const paused = isPaused || isHovered;
    let moving = false;

    const danceTarget = isHovered ? 1 : 0;
    this.danceBlend += (danceTarget - this.danceBlend) * Math.min(1, dt * (isHovered ? 6.5 : 4.2));
    const db = this.danceBlend;
    const d = db * db * (3 - 2 * db);

    if (this.hopState) {
      this.hopState.elapsed += dt;
      const u = Math.min(1, this.hopState.elapsed / this.hopState.duration);
      this.pos.lerpVectors(this.hopState.startPos, this.hopState.endPos, u);
      const groundY = this.sampleGroundY(this.pos.x, this.pos.z);
      this.bodyGroup.position.set(this.pos.x, groundY + Math.sin(u * Math.PI) * 0.13, this.pos.z);
      this.bodyGroup.rotation.x = THREE.MathUtils.lerp(-0.22, 0.16, u);
      this.bodyGroup.rotation.y = this.yaw;
      this.bodyGroup.updateMatrixWorld(true);
      this.legs.forEach((leg) => {
        const tuck = leg.restFootLocal.clone().multiplyScalar(0.68).add(new THREE.Vector3(0, 0.03, 0)).applyMatrix4(this.bodyGroup.matrix);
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
        walkSpeed: 0.22,
        defaultTargetFn: () => ({ x: -1.3 + Math.random() * 2.4, z: -0.2 + Math.random() * 1.1 })
      });
      if (moving && this.hopCooldown <= 0 && Math.hypot(this.targetX - this.pos.x, this.targetZ - this.pos.z) > 0.45) {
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
    const fwdX = Math.sin(this.yaw) * 0.13;
    const fwdZ = Math.cos(this.yaw) * 0.13;
    const slopePitch = THREE.MathUtils.clamp(
      Math.atan2(
        this.sampleGroundY(this.pos.x - fwdX, this.pos.z - fwdZ) -
          this.sampleGroundY(this.pos.x + fwdX, this.pos.z + fwdZ),
        0.26
      ),
      -0.36,
      0.36
    );
    const sidestep = d > 0.1 ? Math.sin(elapsed * 5.2 + this.phaseOffset) * 0.028 * d : 0;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.bodyGroup.position.set(this.pos.x + rightX * sidestep, gy, this.pos.z + rightZ * sidestep);
    this.bodyGroup.rotation.x += (slopePitch - this.bodyGroup.rotation.x) * Math.min(1, dt * 10);
    this.bodyGroup.rotation.y = this.yaw;
    this.bodyGroup.updateMatrixWorld(true);

    // Peacock Courtship Fan Dance: raise fan vertical (+X tilts -Z tail straight up & dorsal face forward!), unfurl side flaps, shimmy!
    this.fanPivot.rotation.x = THREE.MathUtils.lerp(0, Math.PI * 0.46, d);
    this.fanPivot.rotation.z = Math.sin(elapsed * 18 + this.phaseOffset) * 0.16 * d;
    this.fanFlaps.forEach((f) => {
      f.pivot.visible = d > 0.08;
      if (f.pivot.visible) {
        f.pivot.rotation.z = f.side * THREE.MathUtils.lerp(-1.2, 0.08, d);
        f.mesh.scale.set(0.01 + 0.068 * d, 0.11, 1);
      }
    });

    this.prosomaGroup.rotation.y = moving
      ? Math.sin(elapsed * 7 + this.phaseOffset) * 0.04
      : Math.sin(elapsed * 1.8 + this.phaseOffset) * 0.18 * (1 - d * 0.6);
    this.pedipalps.forEach((p, idx) => {
      p.pivot.rotation.x = Math.sin(elapsed * (6.5 + 6 * d) + idx * 1.6) * (0.14 + 0.12 * d);
    });

    const tetrapods = [
      [0, 3, 4, 7],
      [1, 2, 5, 6]
    ];
    const velLead = moving ? new THREE.Vector3(Math.sin(this.yaw) * 0.06, 0, Math.cos(this.yaw) * 0.06) : null;
    this.gaitCooldown -= dt;
    const activeGroup = tetrapods[this.activeTetrapod];
    if (!activeGroup.some((idx) => this.legs[idx].stepping) && this.gaitCooldown <= 0) {
      const next = 1 - this.activeTetrapod;
      const cand = tetrapods[next];
      let maxStretch = 0;
      const ideals = new Map();
      cand.forEach((idx) => {
        const leg = this.legs[idx];
        const ideal = leg.computeIdealWorldFoot(this.bodyGroup, this.sampleGroundY, velLead);
        ideals.set(idx, ideal);
        const dist = leg.plantedPos.distanceTo(ideal);
        if (dist > maxStretch) maxStretch = dist;
      });
      if (maxStretch > (activeMove ? 0.024 : 0.034)) {
        this.activeTetrapod = next;
        this.gaitCooldown = 0.035;
        cand.forEach((idx) => this.legs[idx].startStep(ideals.get(idx)));
      }
    }
    this.legs.forEach((leg) => leg.advance(dt, this.bodyGroup));

    // Raise & rhythmically semaphore elongated black/white-tipped Pair III legs (indices 4 & 5) during courtship dance!
    if (d > 0.005) {
      this.bodyGroup.updateMatrix();
      [4, 5].forEach((idx) => {
        const leg = this.legs[idx];
        const side = idx === 4 ? -1 : 1;
        const semaphoreX = side * (0.24 + Math.sin(elapsed * 8.5 + idx * Math.PI) * 0.065);
        const semaphoreY = 0.36 + Math.sin(elapsed * 11 + idx * Math.PI) * 0.055;
        const raisedWorld = new THREE.Vector3(semaphoreX, semaphoreY, 0.02).applyMatrix4(
          this.bodyGroup.matrix
        );
        leg.currentFootPos.lerpVectors(leg.plantedPos, raisedWorld, d);
        leg.solveAndApply(this.bodyGroup);
      });
    }
  }

  dispose(scene) {
    scene.remove(this.worldGroup);
    this.fanTex.dispose();
    this.prosomaTex.dispose();
    this.geometriesToDispose.forEach((g) => g.dispose());
  }
}

export function createBatch2Rig(rigType, opts) {
  if (rigType === 'danaus-plexippus') {
    return new DanausRig(opts);
  }
  if (rigType === 'porcellio-laevis') {
    return new PorcellioRig(opts);
  }
  if (rigType === 'lucanus-cervus') {
    return new LucanusRig(opts);
  }
  if (rigType === 'phyllocrania-paradoxa') {
    return new PhyllocraniaRig(opts);
  }
  if (rigType === 'maratus-volans') {
    return new MaratusRig(opts);
  }
  return null;
}
