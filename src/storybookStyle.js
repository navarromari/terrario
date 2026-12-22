import * as THREE from 'three';

const SATIN_SPECIES = new Set([
  'coccinella-septempunctata',
  'lucanus-cervus',
  'cornu-aspersum',
  'cepaea-nemoralis',
  'maratus-volans'
]);

const INK_COLOR_LINEAR = new THREE.Vector3(0.022, 0.011, 0.005);

let cachedBrushTex = null;
let cachedOutlineMat = null;

/**
 * Adds subtle warm hand-painted gouache brush dabs, organic stippling, and
 * optional delicate warm-umber ink edge lines to procedural CanvasTextures.
 */
export function paintGouacheGrain(
  ctx,
  size,
  {
    dabs = 95,
    speckles = 120,
    alpha = 0.07,
    edgeInkBottom = false,
    edgeInkTop = false,
    inkAlpha = 0.55,
    inkWidth = 4
  } = {}
) {
  ctx.save();

  // Deterministic pseudo-random generator so each texture renders stably
  let seed = 1337 ^ Math.round(size * 31 + dabs * 17 + speckles * 7);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Soft warm highlight and umber shadow gouache brush strokes
  for (let i = 0; i < dabs; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = size * (0.04 + rand() * 0.09);
    const h = size * (0.012 + rand() * 0.028);
    const ang = (rand() - 0.5) * 0.7;
    const warmLight = rand() > 0.48;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = warmLight
      ? `rgba(255, 240, 206, ${(alpha * (0.55 + rand() * 0.75)).toFixed(3)})`
      : `rgba(54, 34, 18, ${(alpha * (0.55 + rand() * 0.85)).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Fine pigment stipple / paper tooth
  for (let i = 0; i < speckles; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.7 + rand() * 1.9;
    const warm = rand() > 0.5;
    ctx.fillStyle = warm
      ? `rgba(248, 228, 186, ${(alpha * 0.75).toFixed(3)})`
      : `rgba(42, 26, 14, ${(alpha * 0.85).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Optional delicate warm-umber ink seam along exposed plate lips
  if (edgeInkBottom) {
    const g = ctx.createLinearGradient(0, size - inkWidth * 2.2, 0, size);
    g.addColorStop(0.0, 'rgba(34, 21, 12, 0)');
    g.addColorStop(0.65, `rgba(34, 21, 12, ${(inkAlpha * 0.55).toFixed(3)})`);
    g.addColorStop(1.0, `rgba(34, 21, 12, ${inkAlpha.toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, size - inkWidth * 2.2, size, inkWidth * 2.2);
  }
  if (edgeInkTop) {
    const g = ctx.createLinearGradient(0, 0, 0, inkWidth * 2.2);
    g.addColorStop(0.0, `rgba(34, 21, 12, ${inkAlpha.toFixed(3)})`);
    g.addColorStop(0.35, `rgba(34, 21, 12, ${(inkAlpha * 0.55).toFixed(3)})`);
    g.addColorStop(1.0, 'rgba(34, 21, 12, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, inkWidth * 2.2);
  }

  ctx.restore();
}

/**
 * Generates and caches a tileable 256x256 procedural gouache brushstroke height
 * map used as a gentle bumpMap so light breaks across shells like painted brush
 * tooth instead of smooth plastic. Works on any custom BufferGeometry (no tangents needed).
 */
export function getStorybookBrushTextures() {
  if (cachedBrushTex) return cachedBrushTex;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  let seed = 42071;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Draw wrapped strokes so tiling is seamless
  for (let i = 0; i < 260; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 10 + rand() * 26;
    const ry = 2.5 + rand() * 6.5;
    const ang = (rand() - 0.5) * 0.9;
    const shade = Math.round(92 + rand() * 76);
    const alpha = (0.16 + rand() * 0.16).toFixed(3);
    const fill = `rgba(${shade}, ${shade}, ${shade}, ${alpha})`;

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = x + ox;
        const py = y + oy;
        if (px < -rx * 2 || px > size + rx * 2 || py < -rx * 2 || py > size + rx * 2) continue;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // Fine mineral paper grain
  for (let i = 0; i < 480; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = Math.round(108 + rand() * 44);
    ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.14)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const bumpMap = new THREE.CanvasTexture(canvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.needsUpdate = true;

  cachedBrushTex = { bumpMap };
  return cachedBrushTex;
}

function getSharedOutlineMaterial() {
  if (cachedOutlineMat) return cachedOutlineMat;

  cachedOutlineMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    uniforms: {
      uThickness: { value: 0.0048 },
      uInkColor: { value: INK_COLOR_LINEAR.clone() }
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 viewNormal = normalize(normalMatrix * normal);
        float distScale = clamp(-mvPosition.z * 0.095, 0.65, 1.35);
        mvPosition.xyz += viewNormal * (uThickness * distScale);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uInkColor;
      void main() {
        gl_FragColor = vec4(uInkColor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  return cachedOutlineMat;
}

function isLikelyEyeMaterial(mat, opts = {}) {
  if (opts.isEye) return true;
  if (!mat || mat.map) return false;
  if (!mat.color) return false;
  const sum = mat.color.r + mat.color.g + mat.color.b;
  const rough = typeof mat.roughness === 'number' ? mat.roughness : 1;
  return sum < 0.25 && rough <= 0.14;
}

/**
 * Converts a MeshStandardMaterial / MeshPhysicalMaterial into a cohesive
 * warm matte-gouache storybook material with painterly shading, warm-umber
 * shadows, brushstroke bump tooth, and grazing warm-umber silhouette ink.
 */
export function stylizeStorybookMaterial(mat, opts = {}) {
  if (!mat || mat.userData?.storybookStyled) return mat;
  if (!mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial) return mat;

  mat.userData = mat.userData || {};
  mat.userData.storybookStyled = true;

  if (isLikelyEyeMaterial(mat, opts)) {
    mat.color.setHex(0x19120e);
    mat.roughness = 0.14;
    if ('clearcoat' in mat) {
      mat.clearcoat = 0.65;
      mat.clearcoatRoughness = 0.16;
    }
    mat.envMapIntensity = 0.45;
    mat.needsUpdate = true;
    return mat;
  }

  const isSatin = Boolean(opts.satin);
  const isDoubleSided = mat.side === THREE.DoubleSide;

  if ('clearcoat' in mat) {
    mat.clearcoat = 0;
    mat.clearcoatRoughness = 1;
  }
  if (typeof mat.metalness === 'number') {
    mat.metalness = Math.min(mat.metalness, 0.04);
  }
  mat.envMapIntensity = isSatin ? 0.28 : 0.18;

  const baseRough = typeof mat.roughness === 'number' ? mat.roughness : 0.72;
  mat.roughness = isSatin
    ? THREE.MathUtils.clamp(Math.max(baseRough, 0.56), 0.56, 0.78)
    : THREE.MathUtils.clamp(Math.max(baseRough, 0.74), 0.74, 0.92);

  if (!mat.bumpMap && !mat.normalMap) {
    const { bumpMap } = getStorybookBrushTextures();
    mat.bumpMap = bumpMap;
    mat.bumpScale = opts.bumpScale ?? (isSatin ? 0.0055 : 0.0085);
  }

  const cacheKey = `storybook-gouache-v1-${isDoubleSided ? 'ds' : 'cs'}-${isSatin ? 'sat' : 'mat'}`;
  mat.customProgramCacheKey = () => cacheKey;

  const rimStrength = isDoubleSided ? 0.14 : 0.08;
  const edgeLo = isDoubleSided ? 0.12 : 0.16;
  const edgeHi = isDoubleSided ? 0.36 : 0.4;
  const specScale = isSatin ? 0.42 : 0.22;

  mat.onBeforeCompile = (shader) => {
    const patch = `
      {
        float sbLitLuma = dot(totalDiffuse, vec3(0.299, 0.587, 0.114));
        float sbBaseLuma = max(0.03, dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)));
        float sbShade = clamp(sbLitLuma / sbBaseLuma, 0.0, 1.8);
        float sbBand = 0.26
          + smoothstep(0.16, 0.44, sbShade) * 0.38
          + smoothstep(0.56, 0.88, sbShade) * 0.38;
        float sbPaint = mix(sbShade, sbBand, 0.42);
        vec3 sbWarmTint = mix(
          diffuseColor.rgb * vec3(0.36, 0.24, 0.16),
          diffuseColor.rgb * vec3(1.03, 1.00, 0.94),
          smoothstep(0.15, 0.85, sbShade)
        );
        vec3 sbDiff = mix(totalDiffuse, sbWarmTint * max(sbPaint, 0.22), 0.58);
        outgoingLight = sbDiff + totalSpecular * ${specScale.toFixed(2)} + totalEmissiveRadiance;

        float sbNdv = abs(dot(normalize(normal), normalize(geometryViewDir)));
        float sbRim = 1.0 - smoothstep(${edgeLo.toFixed(2)}, ${edgeHi.toFixed(2)}, sbNdv);
        outgoingLight = mix(outgoingLight, vec3(0.022, 0.011, 0.005), sbRim * ${rimStrength.toFixed(2)});
      }
      #include <opaque_fragment>
    `;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', patch);
  };

  mat.needsUpdate = true;
  return mat;
}

/**
 * Checks whether a closed mesh is bulky enough for an inverted-hull ink outline
 * (skips tiny legs, joints, antennae, and feelers so they stay crisp).
 */
function shouldAttachHullOutline(mesh) {
  if (!mesh || !mesh.geometry || mesh.userData?.isStorybookOutline) return false;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!mat) return false;
  if (mat.side === THREE.DoubleSide) return false;
  if (mat.transparent) return false;
  if (isLikelyEyeMaterial(mat)) return false;

  if (!mesh.geometry.boundingBox) {
    mesh.geometry.computeBoundingBox();
  }
  const bb = mesh.geometry.boundingBox;
  if (!bb) return false;

  const size = new THREE.Vector3();
  bb.getSize(size);
  const sx = size.x * Math.abs(mesh.scale.x || 1);
  const sy = size.y * Math.abs(mesh.scale.y || 1);
  const sz = size.z * Math.abs(mesh.scale.z || 1);
  const bigAxes = (sx >= 0.024 ? 1 : 0) + (sy >= 0.024 ? 1 : 0) + (sz >= 0.024 ? 1 : 0);
  return bigAxes >= 2;
}

/**
 * Applies Layer 1 storybook gouache shading and view-space warm-umber ink
 * outlines across an entire articulated rig without altering its hierarchy,
 * IK solvers, raycasting, shadows, or disposal lifecycle.
 */
export function applyStorybookStyleToRig(rig, speciesMeta = {}) {
  if (!rig || !rig.worldGroup) return rig;

  const rigType = speciesMeta.rigType || '';
  const speciesSatin = SATIN_SPECIES.has(rigType);
  const meshes = [];
  rig.worldGroup.traverse((obj) => {
    if (obj.isMesh && !obj.userData?.isStorybookOutline) {
      meshes.push(obj);
    }
  });

  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const isShellOrElytra =
      speciesSatin &&
      mats.some(
        (m) =>
          m === rig.elytraMat ||
          m === rig.shellMat ||
          m === rig.pronotumMat ||
          m === rig.thoraxMat ||
          m === rig.fanMat ||
          m === rig.fanFlapMat
      );

    mats.forEach((m) => {
      stylizeStorybookMaterial(m, { satin: isShellOrElytra });
    });
  }

  return rig;
}
