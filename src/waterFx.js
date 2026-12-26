import * as THREE from 'three';
import { SETTINGS } from './settings.js';

/**
 * v1.7.0 procedural water FX: a single lightweight water plane whose material
 * is a MeshStandardMaterial patched via onBeforeCompile — zero extra render
 * passes (no Reflector / render targets), so the 120 FPS budget is untouched.
 *
 * The patch adds:
 *  - dual-layer animated wave normals (uTime-driven, replaces the per-vertex
 *    CPU wave loop entirely),
 *  - turquoise shallow water + drifting foam lines along the bridge edges
 *    (abs(worldX) ~= bridgeHalfWidth),
 *  - day-mode golden-white sun glints and night-mode shimmering silver-blue
 *    moonlight aligned with the moon direction,
 *  - a crimson tint near the bridge at night (glowing-eyed horde reflection),
 *  - distance fog blending (matches scene.fog by hand in the fragment).
 */

const VERT_PARS = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uSpeed;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;

// Two sine wave layers -> analytic surface normal (cheap, no textures).
float waveHeight(vec2 p) {
  return sin(p.x * 0.15 + uTime * uSpeed) * uAmp
       + cos(p.y * 0.12 + uTime * uSpeed * 0.8) * uAmp;
}

vec3 waveNormal(vec2 p) {
  float dx = cos(p.x * 0.15 + uTime * uSpeed) * 0.15 * uAmp;
  float dz = -sin(p.y * 0.12 + uTime * uSpeed * 0.8) * 0.12 * uAmp;
  return normalize(vec3(-dx * 6.0, 1.0, -dz * 6.0));
}
`;

const VERT_MAIN = /* glsl */ `
vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
wp.y += waveHeight(wp.xz);
vWorldPos = wp;
vWaveNormal = waveNormal(wp.xz);
vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
gl_Position = projectionMatrix * mvPosition;
`;

const FRAG_PARS = /* glsl */ `
uniform float uTime;
uniform float uNight;      // 0 = day, 1 = night (lerped for smooth swaps)
uniform vec3 uShallow;     // turquoise shallow-water color
uniform vec3 uSunDir;      // normalized day sun direction
uniform vec3 uMoonDir;     // normalized night moon direction
uniform vec3 uSunGlint;    // golden-white sparkle color
uniform vec3 uMoonGlint;   // silver-blue moonlight color
uniform vec3 uCrimson;     // horde-eye reflection tint
uniform float uBridgeHalf; // bridge half width for foam lines
uniform vec3 uFogColor;    // scene fog color (CPU-synced on theme apply)
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
`;

const FRAG_COLOR = /* glsl */ `
vec3 N = normalize(vWaveNormal);
vec3 V = normalize(cameraPosition - vWorldPos);
float dist = length(cameraPosition - vWorldPos);

// --- Turquoise shallows near the bridge edges -----------------------------
float edge = abs(vWorldPos.x);
float shallow = smoothstep(uBridgeHalf + 9.0, uBridgeHalf + 1.0, edge);
diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, shallow * 0.75);

// --- Foam lines drifting along both bridge edges ---------------------------
float foamBand = smoothstep(1.6, 0.2, abs(edge - uBridgeHalf - 0.6));
float foamNoise = sin(vWorldPos.z * 1.7 - uTime * 2.2 + sin(vWorldPos.x * 3.1) * 2.0);
float foam = foamBand * smoothstep(0.35, 0.9, foamNoise) * (0.5 + 0.5 * sin(uTime * 1.5 + vWorldPos.z));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.97, 1.0), clamp(foam, 0.0, 1.0) * 0.55);

// --- Specular glint path (sun by day, moon by night) ------------------------
vec3 lightDir = normalize(mix(uSunDir, uMoonDir, uNight));
vec3 H = normalize(lightDir + V);
float spec = pow(max(dot(N, H), 0.0), 90.0);

// Sparkle cells: hashed grid twinkling over the wave surface.
vec2 cell = floor(vWorldPos.xz * 1.4 + vec2(uTime * 0.6, -uTime * 0.4));
float twinkle = hash21(cell);
float sparkle = step(0.82, twinkle) * (0.5 + 0.5 * sin(uTime * 6.0 + twinkle * 40.0));

// Reflection path: a broad shimmering streak toward the light's azimuth.
vec2 toLight = normalize(lightDir.xz + vec2(1e-4));
float pathAlign = pow(max(dot(normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-4)), toLight), 0.0), 6.0);
float shimmer = 0.55 + 0.45 * sin(vWorldPos.z * 0.9 + vWorldPos.x * 1.3 - uTime * 3.0);
vec3 glintCol = mix(uSunGlint, uMoonGlint, uNight);
float glintAmt = spec * (0.7 + 0.6 * sparkle) + pathAlign * shimmer * 0.28 * (0.4 + sparkle);
gl_FragColor.rgb += glintCol * glintAmt * mix(1.0, 0.85, uNight);

// --- Night: crimson horde-eye reflection tint near the bridge ---------------
float nearBridge = smoothstep(uBridgeHalf + 14.0, uBridgeHalf + 2.0, edge);
float pulse = 0.6 + 0.4 * sin(uTime * 2.4 + vWorldPos.z * 0.35);
gl_FragColor.rgb = mix(gl_FragColor.rgb, uCrimson, uNight * nearBridge * 0.22 * pulse);

// --- Distance fog blending (matches scene.fog) ------------------------------
float fogDist = smoothstep(uFogNear, uFogFar, dist);
gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, fogDist);
`;

/**
 * Patch a MeshStandardMaterial with the procedural water shader.
 * @param {THREE.MeshStandardMaterial} mat base water material
 * @param {object} u shared uniforms object (mutated on theme apply)
 */
export function patchWaterMaterial(mat, u) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', VERT_MAIN)
      // Waves displace in world space now — skip the native fog_vertex chunk
      // (fog is blended manually in the fragment against uFog*).
      .replace('#include <fog_vertex>', '');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${FRAG_COLOR}`
      )
      // Native fog would double-blend; our uFog* blend replaces it.
      .replace('#include <fog_fragment>', '');
  };
  // Distinct program cache key so the patched shader is never shared.
  mat.customProgramCacheKey = () => 'bcs-water-v170';
}

/** Build the shared uniform block for the water shader. */
export function makeWaterUniforms(bridgeHalfWidth) {
  const w = SETTINGS.water;
  return {
    uTime: { value: 0 },
    uAmp: { value: w.amplitude },
    uSpeed: { value: w.speed },
    uNight: { value: 0 },
    uShallow: { value: new THREE.Color(0x35d6c8) },
    uSunDir: { value: new THREE.Vector3(20, 35, 15).normalize() },
    uMoonDir: { value: new THREE.Vector3(-0.35, 0.16, -1).normalize() },
    uSunGlint: { value: new THREE.Color(0xfff3c4) },
    uMoonGlint: { value: new THREE.Color(0xbcd4ff) },
    uCrimson: { value: new THREE.Color(0x8f1620) },
    uBridgeHalf: { value: bridgeHalfWidth },
    uFogColor: { value: new THREE.Color(0xcfe9ff) },
    uFogNear: { value: 70 },
    uFogFar: { value: 260 },
  };
}