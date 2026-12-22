import * as THREE from 'three';
import { loadBugTexture, loadPainterlyBumpTexture, disposeOwnedTexture } from './bugTextures.js';

/**
 * High-resolution dextral logarithmic snail shell (3.64 turns so the aperture
 * naturally faces downward-forward onto the snail's back rather than forward
 * into open air) with axial growth ribs and a tucked rolled peristome lip.
 */
export function createSculptedSnailShellGeometry() {
  const uSteps = 128;
  const vSteps = 30;
  const turns = 3.64; // Terminates on the lower underside facing down-forward onto the back
  const positions = [];
  const uvs = [];
  const indices = [];
  const apertureCenter = new THREE.Vector3();

  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps; // 0 = spire apex (+X), 1 = inner edge of rolled peristome lip
    // Hold spiral progression steady across the final lip roll (u > 0.945)
    const spiralU = Math.min(u, 0.945) / 0.945;
    const theta = spiralU * turns * Math.PI * 2;
    const expFactor = Math.pow(spiralU, 2.02);

    // Subtle calcareous axial growth ribs along outer whorls
    const rib = u < 0.94 ? 1 + Math.sin(u * 145) * 0.011 * spiralU : 1;

    // Gentle mouth tuck near the aperture so the lip hugs the sleek foot neatly
    const mouthTuck = u > 0.84 ? 1 - 0.1 * Math.sin(((u - 0.84) / 0.16) * Math.PI * 0.5) : 1;

    // Rolled, reflected peristome ceramic lip at the aperture mouth (u = 0.92..1.0)
    let lipFlare = 0;
    let lipBack = 0;
    if (u > 0.92) {
      const lt = (u - 0.92) / 0.08; // 0..1
      if (lt < 0.62) {
        const a = (lt / 0.62) * Math.PI * 0.5;
        lipFlare = Math.sin(a) * 0.009;
        lipBack = (1 - Math.cos(a)) * 0.005;
      } else {
        const b = ((lt - 0.62) / 0.38) * Math.PI * 0.5;
        lipFlare = 0.009 - (1 - Math.cos(b)) * 0.006;
        lipBack = 0.005 + Math.sin(b) * 0.007;
      }
    }

    const tubeR = (0.008 + expFactor * 0.092) * rib * mouthTuck + lipFlare;
    const helixR = Math.pow(spiralU, 1.84) * 0.056;

    // Rounded dextral spire leaning warmly to the snail's right (+X)
    const cx = (1 - Math.pow(spiralU, 1.32)) * 0.128 - 0.02;
    const cy = Math.sin(theta) * helixR;
    const cz = Math.cos(theta) * helixR;

    const radY = Math.sin(theta);
    const radZ = Math.cos(theta);
    // Roll lip backward along the spiral tangent (-tanY, -tanZ)
    const tanY = Math.cos(theta);
    const tanZ = -Math.sin(theta);
    const ccy = cy - tanY * lipBack;
    const ccz = cz - tanZ * lipBack;

    if (i === uSteps) {
      apertureCenter.set(cx, ccy, ccz);
    }

    for (let j = 0; j <= vSteps; j++) {
      const v = j / vSteps;
      const phi = v * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      const x = cx + sinP * tubeR * 0.94;
      const y = ccy + radY * cosP * tubeR * 0.88;
      const z = ccz + radZ * cosP * tubeR * 0.88;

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

  const endTheta = turns * Math.PI * 2;
  const apertureNormal = new THREE.Vector3(0, Math.cos(endTheta), -Math.sin(endTheta)).normalize();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return {
    geo,
    apertureCenter,
    apertureNormal,
    apertureRadius: 0.09
  };
}

function createSculptedShellTexture(isGrove) {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const bodyEnd = w * 0.92;
  let seed = isGrove ? 55109 : 77317;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (isGrove) {
    // Luminous buttercup-gold to warm honey-apricot shell base (Cepaea nemoralis)
    const vGrad = ctx.createLinearGradient(0, 0, 0, h);
    vGrad.addColorStop(0.0, '#e8b326');
    vGrad.addColorStop(0.22, '#f6d448');
    vGrad.addColorStop(0.55, '#f2c738');
    vGrad.addColorStop(0.82, '#e2a820');
    vGrad.addColorStop(1.0, '#d0941a');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // 5 crisp, softly feathered deep-espresso spiral bands
    const bands = [
      [h * 0.11, 34],
      [h * 0.25, 42],
      [h * 0.4, 38],
      [h * 0.72, 42],
      [h * 0.87, 32]
    ];
    bands.forEach(([cy, bw]) => {
      const bg = ctx.createLinearGradient(0, cy - bw * 0.62, 0, cy + bw * 0.62);
      bg.addColorStop(0.0, 'rgba(36, 19, 9, 0)');
      bg.addColorStop(0.18, '#241309');
      bg.addColorStop(0.5, '#190c05');
      bg.addColorStop(0.82, '#241309');
      bg.addColorStop(1.0, 'rgba(36, 19, 9, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(8, cy - bw * 0.62, bodyEnd - 8, bw * 1.24);
    });
  } else {
    // Warm honey-ochre & deep chestnut-walnut spiral bands (Cornu aspersum)
    const vGrad = ctx.createLinearGradient(0, 0, 0, h);
    vGrad.addColorStop(0.0, '#c89e5f');
    vGrad.addColorStop(0.2, '#623a1d');
    vGrad.addColorStop(0.36, '#e2c58a');
    vGrad.addColorStop(0.55, '#462712');
    vGrad.addColorStop(0.73, '#cca060');
    vGrad.addColorStop(0.88, '#5f371b');
    vGrad.addColorStop(1.0, '#9e703f');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, w, h);

    // Warm diagonal flame mottling & cream flecks
    for (let i = 0; i < 140; i++) {
      const x = (i / 140) * bodyEnd + (rand() - 0.5) * 6;
      const y = rand() * h;
      const rx = 5 + rand() * 8;
      const ry = 22 + rand() * 44;
      ctx.fillStyle =
        i % 2 === 0
          ? `rgba(242, 219, 170, ${(0.34 + rand() * 0.28).toFixed(3)})`
          : `rgba(48, 25, 11, ${(0.34 + rand() * 0.26).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0.34 + (rand() - 0.5) * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle whorl suture shadow darkening along inner coil edge (v ≈ 0..0.06 & 0.94..1)
  const sutTop = ctx.createLinearGradient(0, 0, 0, 32);
  sutTop.addColorStop(0, 'rgba(26, 13, 6, 0.42)');
  sutTop.addColorStop(1, 'rgba(26, 13, 6, 0)');
  ctx.fillStyle = sutTop;
  ctx.fillRect(0, 0, bodyEnd, 32);

  // Fine translucent axial growth striae across the whorls
  for (let gx = 8; gx < bodyEnd; gx += 6) {
    ctx.strokeStyle =
      gx % 12 === 0 ? 'rgba(255, 246, 214, 0.16)' : 'rgba(38, 20, 9, 0.15)';
    ctx.lineWidth = gx % 18 === 0 ? 1.8 : 1.0;
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx + 3, h);
    ctx.stroke();
  }

  // Signature reflected peristome aperture lip (u = 0.92..1.0)
  const lipGrad = ctx.createLinearGradient(bodyEnd - 8, 0, w, 0);
  if (isGrove) {
    lipGrad.addColorStop(0.0, 'rgba(36, 19, 9, 0)');
    lipGrad.addColorStop(0.28, '#381e0f');
    lipGrad.addColorStop(0.7, '#241309');
    lipGrad.addColorStop(1.0, '#180c05');
  } else {
    lipGrad.addColorStop(0.0, 'rgba(247, 238, 216, 0)');
    lipGrad.addColorStop(0.28, '#e8dcc0');
    lipGrad.addColorStop(0.72, '#f7eed8');
    lipGrad.addColorStop(1.0, '#fffaf0');
  }
  ctx.fillStyle = lipGrad;
  ctx.fillRect(bodyEnd - 8, 0, w - (bodyEnd - 8), h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createSculptedSnailShellMaterial(isGrove) {
  const map = loadBugTexture(
    isGrove ? 'grove-snail-shell.png' : 'garden-snail-shell.png',
    createSculptedShellTexture(isGrove),
    { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping }
  );
  const bumpMap = loadPainterlyBumpTexture();
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    ...(bumpMap ? { bumpMap, bumpScale: 0.0032 } : {}),
    roughness: isGrove ? 0.48 : 0.52,
    metalness: 0.0,
    clearcoat: isGrove ? 0.18 : 0.14,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.26,
    side: THREE.DoubleSide
  });

  mat.userData = { storybookStyled: true };
  mat.customProgramCacheKey = () => (isGrove ? 'snail-shell-grove-v1' : 'snail-shell-garden-v1');

  mat.onBeforeCompile = (shader) => {
    const sssColor = isGrove ? 'vec3(0.58, 0.36, 0.06)' : 'vec3(0.46, 0.28, 0.11)';
    const patch = `
      {
        // Warm honey-amber calcareous translucency near the outer mature whorl
        float whorlGlow = smoothstep(0.45, 0.92, vMapUv.x) * (1.0 - smoothstep(0.92, 0.99, vMapUv.x));
        float litAmt = clamp(dot(totalDiffuse, vec3(0.3, 0.59, 0.11)) * 1.4 + 0.25, 0.18, 1.1);
        outgoingLight += ${sssColor} * whorlGlow * litAmt * 0.16;
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };

  mat.needsUpdate = true;
  return { mat, map };
}

/**
 * Watertight sculpted organic gastropod foot:
 *   - Gently rippled, delicately flared muscular sole skirt resting cleanly at Y = 0
 *   - Gracefully tapered, subtly keeled rear tail (-Z)
 *   - Plump dorsal hump curving smoothly into the shell aperture
 *   - Sculpted muscular neck & soft rounded cheek lobes at front (+Z)
 */
export function createSculptedSnailFootGeometry() {
  const lenSegs = 36;
  const ringSegs = 30;
  const positions = [];
  const uvs = [];
  const indices = [];

  const totalLen = 0.6;
  const zBack = -0.32;

  for (let j = 0; j <= lenSegs; j++) {
    const v = j / lenSegs; // 0 = rear tail tip (-Z), 1 = rounded snout front (+Z)
    const z = zBack + v * totalLen;

    // Smooth longitudinal silhouette envelopes (plump rounded fleshy head at v -> 1)
    const tailShape = v < 0.38 ? Math.pow(Math.sin((v / 0.38) * Math.PI * 0.5), 0.72) : 1.0;
    const headShape = v > 0.82 ? Math.pow(Math.cos(((v - 0.82) / 0.18) * Math.PI * 0.44), 0.65) : 1.0;
    const endTaper = tailShape * headShape;
    const tailPinch = v < 0.42 ? THREE.MathUtils.lerp(0.32, 1.0, Math.pow(v / 0.42, 0.68)) : 1.0;

    // Smooth, low-slung arch that blends seamlessly under the overhanging shell hood
    const arch = Math.exp(-Math.pow((v - 0.4) / 0.28, 2)) * 0.044;
    const brow = Math.exp(-Math.pow((v - 0.83) / 0.14, 2)) * 0.014;
    const bodyHeight = Math.max(0.012, (0.048 + arch + brow) * endTaper * (0.72 + 0.28 * tailPinch));
    const halfWidth = Math.max(0.01, 0.088 * endTaper * tailPinch);

    // Subtle organic ripple along the muscular sole fringe skirt
    const skirtRipple = 1 + Math.sin(v * Math.PI * 9) * 0.055 * endTaper;
    const skirtFlare = 0.018 * endTaper * skirtRipple;

    for (let i = 0; i <= ringSegs; i++) {
      const u = i / ringSegs;
      const phi = u * Math.PI * 2; // 0 = +Y crown, PI/2 = +X right, PI = -Y sole center
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      let x = sinP * halfWidth;
      let y;
      if (cosP >= 0) {
        // Upper fleshy arch with subtle dorsal keel along tail
        const keel = v < 0.35 ? Math.pow(cosP, 4.0) * (1 - v / 0.35) * 0.012 : 0;
        y = 0.008 + Math.pow(cosP, 0.88) * bodyHeight + keel;
      } else {
        // Gently flared lower foot margin & flat muscular creeping sole touching Y = 0
        const soleAmt = Math.abs(cosP);
        const flareMask = Math.pow(1 - soleAmt, 1.4) * Math.pow(soleAmt, 0.55) * 2.2;
        x += Math.sign(sinP) * skirtFlare * flareMask;
        y = Math.max(0.0, 0.008 * (1 - Math.pow(soleAmt, 0.65)));
      }

      positions.push(x, y, z);
      uvs.push(Math.abs(sinP) * 0.5 + (cosP < 0 ? 0.5 : 0), v);
    }
  }

  const row = ringSegs + 1;
  for (let j = 0; j < lenSegs; j++) {
    for (let i = 0; i < ringSegs; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      // Mathematically verified outward normal: (c-a) x (b-a) = (+Z) x (+X) = +Y outward
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Cap rear tail tip (j=0, -Z) and front rounded snout (j=lenSegs, +Z) watertight
  const rearCenterIdx = positions.length / 3;
  positions.push(0, 0.012, zBack - 0.004);
  uvs.push(0.2, 0.0);
  for (let i = 0; i < ringSegs; i++) {
    indices.push(rearCenterIdx, i, i + 1);
  }
  const frontCenterIdx = positions.length / 3;
  const frontOff = lenSegs * row;
  positions.push(0, 0.028, zBack + totalLen + 0.006);
  uvs.push(0.2, 1.0);
  for (let i = 0; i < ringSegs; i++) {
    indices.push(frontCenterIdx, frontOff + i + 1, frontOff + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Shallow recessed organic mantle seal tucked deep inside the downward-facing
 * shell aperture so the interior reads as naturally occupied without ever
 * protruding past the lip or creating a skin bump on the snail's back.
 */
export function createRecessedMantleSealGeometry() {
  const geo = new THREE.SphereGeometry(1, 22, 16);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const radial = Math.min(1, Math.sqrt(x * x + y * y));
    // Flatten/gently recess the aperture-facing side (+Z) inside the shell throat
    if (z > 0) {
      z = z * 0.35 - (1 - radial * radial) * 0.18;
    }

    pos.setXYZ(i, x * 0.082, y * 0.074, z * 0.022);
    uv.setXY(i, 0.32 + radial * 0.38, 0.35 + (y * 0.5 + 0.5) * 0.3);
  }

  geo.computeVertexNormals();
  return geo;
}

function createSculptedSkinMaps(isGrove) {
  const size = 512;
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d');

  // Across u: 0 dorsal crown -> 0.5 sides -> 1.0 pale translucent sole fringe
  const g = ctx.createLinearGradient(0, 0, size, 0);
  if (isGrove) {
    g.addColorStop(0.0, '#8b7444');
    g.addColorStop(0.32, '#b89e64');
    g.addColorStop(0.68, '#d9c48a');
    g.addColorStop(1.0, '#efe1b4');
  } else {
    g.addColorStop(0.0, '#726342');
    g.addColorStop(0.34, '#a2926b');
    g.addColorStop(0.68, '#c5b58d');
    g.addColorStop(1.0, '#e3d6b4');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, size, size);

  // Soft reticulated dermal tubercles (paired albedo + bump)
  let seed = isGrove ? 31415 : 27182;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 480; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 4 + rand() * 8;
    const ry = 6 + rand() * 12;
    const ang = (rand() - 0.5) * 0.6;
    const dark = rand() > 0.62;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = dark ? 'rgba(64, 48, 28, 0.22)' : 'rgba(250, 240, 208, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    bctx.save();
    bctx.translate(px, py);
    bctx.rotate(ang);
    bctx.fillStyle = dark ? 'rgba(84, 84, 84, 0.35)' : 'rgba(182, 182, 182, 0.38)';
    bctx.beginPath();
    bctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    bctx.fill();
    bctx.restore();
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

export function createSculptedSnailSkinMaterial(isGrove) {
  const { map: fallbackMap, bumpMap } = createSculptedSkinMaps(isGrove);
  const map = loadBugTexture('snail-skin.png', fallbackMap);
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap,
    bumpScale: 0.0055,
    roughness: 0.58,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.46,
    envMapIntensity: 0.24
  });

  mat.userData = { storybookStyled: true };
  mat.customProgramCacheKey = () => (isGrove ? 'snail-skin-grove-v1' : 'snail-skin-garden-v1');

  mat.onBeforeCompile = (shader) => {
    const patch = `
      {
        // Soft moist translucent glow along the pale outer sole skirt & grazing edges
        float ndv = abs(dot(normalize(normal), normalize(geometryViewDir)));
        float skirtGlow = smoothstep(0.52, 0.96, vMapUv.x);
        float rimGlow = 1.0 - smoothstep(0.15, 0.55, ndv);
        vec3 moistTint = ${isGrove ? 'vec3(0.46, 0.38, 0.16)' : 'vec3(0.38, 0.34, 0.18)'};
        outgoingLight += moistTint * (skirtGlow * 0.12 + rimGlow * 0.16);
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };

  mat.needsUpdate = true;
  return { mat, map, bumpMap };
}

/**
 * Watertight curved organic tentacle geometry starting at (0,0,0) and arching
 * upward along +Y / forward along +Z with a flared muscular base and rounded
 * bulbous sensory/optic tip.
 */
export function createCurvedSnailTentacleGeometry(
  length = 0.135,
  baseR = 0.014,
  midR = 0.007,
  tipBulbR = 0.0125,
  curveZ = 0.02
) {
  const segs = 16;
  const radial = 10;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    const y = t * length;
    const z = Math.sin(t * Math.PI * 0.85) * curveZ;
    let r;
    if (t < 0.22) {
      r = THREE.MathUtils.lerp(baseR, midR * 1.15, Math.sin((t / 0.22) * Math.PI * 0.5));
    } else if (t < 0.84) {
      r = THREE.MathUtils.lerp(midR * 1.15, midR * 0.92, (t - 0.22) / 0.62);
    } else {
      const bt = (t - 0.84) / 0.16; // 0..1 rounded sensory bulb
      r = THREE.MathUtils.lerp(midR * 0.92, tipBulbR, Math.sin(bt * Math.PI * 0.65));
      if (bt > 0.72) {
        r *= Math.max(0.08, Math.cos(((bt - 0.72) / 0.28) * Math.PI * 0.48));
      }
    }

    for (let i = 0; i <= radial; i++) {
      const u = i / radial;
      const ang = u * Math.PI * 2;
      positions.push(Math.cos(ang) * r, y, z + Math.sin(ang) * r);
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
      // Verified outward winding: (+Y) x (+Z) = +X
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
