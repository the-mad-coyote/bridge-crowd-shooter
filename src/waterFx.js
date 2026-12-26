import * as THREE from 'three';
import { SETTINGS } from './settings.js';

/**
 * v1.7.1 procedural water FX: a single lightweight water plane rendered with
 * a self-contained THREE.ShaderMaterial — zero extra render passes (no
 * Reflector / render targets) and zero onBeforeCompile string patching, so
 * there is no risk of a WebGL shader compile failure (the v1.7.0
 * MeshStandardMaterial patch broke `<project_vertex>` by removing the
 * `transformed` variable, which made the water plane disappear).
 *
 * The shader adds:
 *  - three-layer animated wave displacement + analytic normals (uTime),
 *  - day mode: turquoise-blue ocean (#1a8fb8 -> #29b6d8), bright white foam
 *    lines along both bridge edges, golden-white sun sparkles on the crests,
 *  - night mode: deep midnight-navy water (#061024), a shimmering silver-blue
 *    moonlight reflection path toward the moon's azimuth, a subtle crimson
 *    glint near the bridge,
 *  - native three.js fog blending (material.fog = true + fog chunks), so the
 *    water always melts into the horizon fog on theme swaps.
 */

const VERT = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uSpeed;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
#include <fog_pars_vertex>

// Three sine wave layers -> cheap animated swell (no textures).
float waveHeight(vec2 p) {
  return sin(p.x * 0.15 + uTime * uSpeed) * uAmp
       + cos(p.y * 0.12 + uTime * uSpeed * 0.8) * uAmp
       + sin((p.x + p.y) * 0.07 - uTime * uSpeed * 0.6) * uAmp * 0.5;
}

vec3 waveNormal(vec2 p) {
  float t = uTime * uSpeed;
  float dx = cos(p.x * 0.15 + t) * 0.15 * uAmp
           - sin((p.x + p.y) * 0.07 - t * 0.6) * 0.07 * uAmp * 0.5;
  float dz = -sin(p.y * 0.12 + t * 0.8) * 0.12 * uAmp
           - sin((p.x + p.y) * 0.07 - t * 0.6) * 0.07 * uAmp * 0.5;
  return normalize(vec3(-dx * 6.0, 1.0, -dz * 6.0));
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += waveHeight(wp.xz);
  vWorldPos = wp.xyz;
  vWaveNormal = waveNormal(wp.xz);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uNight;       // 0 = day, 1 = night
uniform float uBridgeHalf;  // bridge half width for the foam lines
uniform vec3 uDayDeep;      // deep ocean blue
uniform vec3 uDayShallow;   // turquoise shallow water
uniform vec3 uNightDeep;    // midnight-navy night water
uniform vec3 uSunDir;       // normalized day sun direction
uniform vec3 uMoonDir;      // normalized night moon direction
uniform vec3 uSunGlint;     // golden-white sparkle color
uniform vec3 uMoonGlint;    // silver-blue moonlight color
uniform vec3 uCrimson;      // horde-eye reflection tint
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
#include <fog_pars_fragment>

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 N = normalize(vWaveNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float edge = abs(vWorldPos.x);

  // --- Base color: turquoise day ocean vs midnight-navy night water --------
  float crest = clamp(vWorldPos.y * 2.2 + 0.5, 0.0, 1.0);
  vec3 dayBase = mix(uDayDeep, uDayShallow, crest * 0.65 + 0.15);
  vec3 col = mix(dayBase, uNightDeep, uNight);

  // Turquoise shallows hugging the bridge sides (day only).
  float shallow = smoothstep(uBridgeHalf + 10.0, uBridgeHalf + 1.0, edge);
  col = mix(col, uDayShallow, shallow * 0.5 * (1.0 - uNight));

  // --- Bright white foam lines drifting along both bridge edges ------------
  float foamBand = smoothstep(1.8, 0.2, abs(edge - uBridgeHalf - 0.5));
  float foamNoise = sin(vWorldPos.z * 1.6 - uTime * 2.4 + sin(vWorldPos.x * 2.7) * 2.0);
  float foam = foamBand * smoothstep(0.25, 0.85, foamNoise)
             * (0.6 + 0.4 * sin(uTime * 1.7 + vWorldPos.z * 0.8));
  col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0) * mix(0.8, 0.35, uNight));

  // --- Day: golden-white sun sparkles on the wave crests -------------------
  vec2 cell = floor(vWorldPos.xz * 1.5 + vec2(uTime * 0.7, -uTime * 0.5));
  float tw = hash21(cell);
  float sparkle = step(0.8, tw) * (0.5 + 0.5 * sin(uTime * 6.0 + tw * 40.0));
  vec3 sunDir = normalize(uSunDir);
  float sunSpec = pow(max(dot(N, normalize(sunDir + V)), 0.0), 120.0);
  col += uSunGlint * sunSpec * (0.9 + 0.8 * sparkle) * (1.0 - uNight);
  col += uSunGlint * sparkle * 0.3 * smoothstep(0.25, 0.7, crest) * (1.0 - uNight);

  // --- Night: shimmering silver-blue moonlight path toward the moon ---------
  vec3 moonDir = normalize(uMoonDir);
  vec2 toMoon = normalize(moonDir.xz + vec2(1e-4));
  vec2 fromCam = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-4));
  float align = pow(max(dot(fromCam, toMoon), 0.0), 8.0);
  float shimmer = 0.55 + 0.45 * sin(vWorldPos.z * 0.8 + vWorldPos.x * 1.2 - uTime * 3.0);
  float moonSpec = pow(max(dot(N, normalize(moonDir + V)), 0.0), 90.0);
  col += uMoonGlint * (align * shimmer * 0.55 + moonSpec * 0.8) * uNight;

  // --- Night: subtle crimson glint near the bridge (horde eyes) -------------
  float nearBridge = smoothstep(uBridgeHalf + 14.0, uBridgeHalf + 2.0, edge);
  float pulse = 0.6 + 0.4 * sin(uTime * 2.4 + vWorldPos.z * 0.35);
  col = mix(col, uCrimson, uNight * nearBridge * 0.2 * pulse);

  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`;

/**
 * Build the shared uniform block (merged with three's fog uniforms so the
 * native fog chunks compile) for the water shader.
 * @param {number} bridgeHalfWidth half the bridge deck width (foam lines)
 */
export function makeWaterUniforms(bridgeHalfWidth) {
  const w = SETTINGS.water;
  return THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uAmp: { value: w.amplitude },
      uSpeed: { value: w.speed },
      uNight: { value: 0 },
      uBridgeHalf: { value: bridgeHalfWidth },
      uDayDeep: { value: new THREE.Color(0x1a8fb8) },
      uDayShallow: { value: new THREE.Color(0x29b6d8) },
      uNightDeep: { value: new THREE.Color(0x061024) },
      uSunDir: { value: new THREE.Vector3(20, 35, 15).normalize() },
      uMoonDir: { value: new THREE.Vector3(-0.35, 0.16, -1).normalize() },
      uSunGlint: { value: new THREE.Color(0xfff3c4) },
      uMoonGlint: { value: new THREE.Color(0xbcd4ff) },
      uCrimson: { value: new THREE.Color(0x8f1620) },
    },
  ]);
}

/**
 * Create the self-contained water ShaderMaterial (opaque, double-sided,
 * fog-aware). Mutate the returned uniforms (uTime / uNight) per frame or on
 * theme swaps.
 * @param {object} uniforms from makeWaterUniforms
 * @returns {THREE.ShaderMaterial}
 */
export function makeWaterMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
    side: THREE.DoubleSide,
    transparent: false,
  });
}