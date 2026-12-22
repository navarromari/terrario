import * as THREE from 'three';

const textureCache = new Map();
let loaderInstance = null;
let sharedBumpTex = undefined;

function getLoader() {
  if (!loaderInstance) {
    loaderInstance = new THREE.TextureLoader();
  }
  return loaderInstance;
}

/**
 * Loads a hand-painted Nano Banana UV albedo texture from `/textures/bugs/<filename>`
 * in the browser, cached and marked `userData.sharedBugTexture = true` so disposing
 * one specimen never disposes textures used by another specimen of the same species.
 * In headless Node (no `window`), returns `fallbackCanvasTexture`.
 */
export function loadBugTexture(
  filename,
  fallbackCanvasTexture = null,
  { wrapS = THREE.ClampToEdgeWrapping, wrapT = THREE.ClampToEdgeWrapping } = {}
) {
  if (typeof window === 'undefined') {
    return fallbackCanvasTexture;
  }

  const key = `${filename}:${wrapS}:${wrapT}`;
  if (textureCache.has(key)) {
    return textureCache.get(key);
  }

  const tex = getLoader().load(`/textures/bugs/${filename}`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.userData = { ...(tex.userData || {}), sharedBugTexture: true };
  textureCache.set(key, tex);

  // Dispose unused fallback immediately if one was provided
  if (fallbackCanvasTexture && typeof fallbackCanvasTexture.dispose === 'function') {
    fallbackCanvasTexture.dispose();
  }
  return tex;
}

/**
 * Shared tileable painterly gouache micro-bump map for subtle hand-painted tooth
 * on solid chitin heads, legs, chests, and antlers. Returns `null` in headless Node.
 */
export function loadPainterlyBumpTexture() {
  if (typeof window === 'undefined') {
    return null;
  }
  if (sharedBumpTex !== undefined) {
    return sharedBumpTex;
  }

  const tex = getLoader().load('/textures/bugs/gouache-bump.png');
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  tex.userData = { ...(tex.userData || {}), sharedBugTexture: true };
  sharedBumpTex = tex;
  return tex;
}

/**
 * Safe texture disposal helper that skips cached shared textures.
 */
export function disposeOwnedTexture(tex) {
  if (tex && !tex.userData?.sharedBugTexture && typeof tex.dispose === 'function') {
    tex.dispose();
  }
}
