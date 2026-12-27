import * as THREE from 'three';
import { SETTINGS } from './settings.js';

/**
 * v1.7.2 procedural water FX: a single lightweight water plane rendered with
 * a self-contained THREE.ShaderMaterial — zero extra render passes (no
 * Reflector / render targets) and zero onBeforeCompile string patching, so
 * there is no risk of a WebGL shader compile failure (the v1.7.0
 * MeshStandardMaterial patch broke `<project_vertex>` by removing the
 * `transformed` variable, which made the water plane disappear).
 *
 * v1.7.2: the old axis-aligned sine layers rendered as parallel "plastic"
 * stripes (sin(z) bands at night, near-invisible by day). The surface now
 * combines four intersecting diagonal wave octaves (unique angles,
 * frequencies and time speeds) shared by the vertex displacement, the
 * analytic normals and the fragment ripple shading, so the ocean breaks
 * into natural organic ripples:
 *  - day mode: rich cerulean/turquoise troughs against brighter sunlit
 *    crests, crisp golden-white sun sparkles, animated foam along both
 *    bridge edges,
 *  - night mode: subtle dark-navy ripples with gentle broken silver-blue
 *    moonlight glints along the Moon's path (no harsh white stripes),
 *  - native three.js fog blending (material.fog = true + fog chunks), so the
 *    water always melts into the horizon fog on theme swaps.
 */

// Shared directional octave bank: (dirX, dirZ, freq, speedMul, ampMul).
// Diagonal, non-parallel directions keep the ripple pattern organic.
const OCTaves = /* glsl */ `
const vec2 DIR_A = vec2(0.94, 0.34);
const vec2 DIR_B = vec2(-0.62, 0.78);
const vec2 DIR_C = vec2(0.28, -0.96);
const vec2 DIR_D = vec2(0.71, 0.71);
`;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uSpeed;
varying vec3 vWorldPos;
varying vec3 vWaveNormal;
#include <fog_pars_vertex>
${OCTaves}

// Four intersecting diagonal sine octaves -> organic animated swell.
float waveHeight(vec2 p) {
  float t = uTime * uSpeed;
  return sin(dot(p, DIR_A) * 0.462 + t * 1.1) * uAmp
       + sin(dot(p, DIR_B) * 0.726 - t * 0.9) * uAmp * 0.6
       + sin(dot(p, DIR_C) * 1.21 + t * 1.6) * uAmp * 0.35
       + sin(dot(p, DIR_D) * 1.98 - t * 2.1) * uAmp * 0.18;
}

// Analytic gradient of waveHeight -> cheap per-vertex swell normal.
vec3 waveNormal(vec2 p) {
  float t = uTime * uSpeed;
  float dx = cos(dot(p, DIR_A) * 0.462 + t * 1.1) * 0.462 * uAmp
           + cos(dot(p, DIR_B) * 0.726 - t * 0.9) * 0.726 * uAmp * 0.6
           + cos(dot(p, DIR_C) * 1.21 + t * 1.6) * 1.21 * uAmp * 0.35
           + cos(dot(p, DIR_D) * 1.98 - t * 2.1) * 1.98 * uAmp * 0.18;
  float dz = cos(dot(p, DIR_A) * 0.462 + t * 1.1) * 0.34 * uAmp
           + cos(dot(p, DIR_B) * 0.726 - t * 0.9) * 0.78 * uAmp * 0.6
           - cos(dot(p, DIR_C) * 1.21 + t * 1.6) * 0.96 * uAmp * 0.35
           + cos(dot(p, DIR_D) * 1.98 - t * 2.1) * 0.71 * uAmp * 0.18;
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
uniform float uSpeed;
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
${OCTaves}

// v1.7.4: domain-warped, non-repeating ripple field. No floor()/cell hash —
// smooth ridged waves at non-orthogonal angles, warped by a low-frequency
// sine field, so crests are irregular and flowing (no grid, no pixel blocks).
float ripple(vec2 p) {
  vec2 q = p * 0.14;
  q += vec2(sin(q.y * 1.3 + uTime * 0.8), cos(q.x * 1.1 - uTime * 0.7)) * 0.55;
  float t = uTime * uSpeed;
  float w = 0.0;
  w += (1.0 - abs(sin(dot(q, vec2(cos(0.35), sin(0.35))) * 2.1 + t * 1.1))) * 0.45;
  w += (1.0 - abs(sin(dot(q, vec2(cos(1.15), sin(1.15))) * 3.4 - t * 0.9))) * 0.27;
  w += (1.0 - abs(sin(dot(q, vec2(cos(2.05), sin(2.05))) * 5.2 + t * 1.6))) * 0.16;
  w += (1.0 - abs(sin(dot(q, vec2(cos(2.85), sin(2.85))) * 8.1 - t * 2.1))) * 0.09;
  return w * 2.0 - 1.0; // ~[-1, 1]
}

void main() {
  vec3 N = normalize(vWaveNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float edge = abs(vWorldPos.x);
  float rip = ripple(vWorldPos.xz);            // ~[-1, 1]
  float rip01 = clamp(rip * 0.5 + 0.5, 0.0, 1.0);

  // --- Base color: turquoise day ocean vs midnight-navy night water --------
  // Day: rich cerulean troughs (rip low) against brighter sunlit crests.
  vec3 dayBase = mix(uDayDeep, uDayShallow, rip01 * 0.55 + 0.1);
  dayBase += vec3(0.06, 0.09, 0.10) * smoothstep(0.72, 1.0, rip01); // sunlit crest lift
  // Night: soft dark-navy ripples - subtle brightness modulation only.
  vec3 nightBase = uNightDeep * (0.86 + 0.28 * rip01);
  vec3 col = mix(dayBase, nightBase, uNight);

  // Turquoise shallows hugging the bridge sides (day only).
  float shallow = smoothstep(uBridgeHalf + 10.0, uBridgeHalf + 1.0, edge);
  col = mix(col, uDayShallow, shallow * 0.5 * (1.0 - uNight));

  // --- Bright white foam lines drifting along both bridge edges ------------
  float foamBand = smoothstep(1.8, 0.2, abs(edge - uBridgeHalf - 0.5));
  float foamNoise = sin(vWorldPos.z * 1.6 - uTime * 2.4 + sin(vWorldPos.x * 2.7) * 2.0)
                  + rip * 0.8; // ripple-modulated foam edge -> organic, animated
  float foam = foamBand * smoothstep(0.25, 0.85, foamNoise)
             * (0.6 + 0.4 * sin(uTime * 1.7 + vWorldPos.z * 0.8));
  col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0) * mix(0.85, 0.3, uNight));

  // --- Day: crisp golden-white sun sparkles on the wave crests --------------
  // Smooth elongated glints from the warped crest field — no cell hash.
  float sparkle = smoothstep(0.75, 0.98, rip01) * (0.6 + 0.4 * sin(uTime * 2.0 + rip * 5.0));
  vec3 sunDir = normalize(uSunDir);
  float sunSpec = pow(max(dot(N, normalize(sunDir + V)), 0.0), 120.0);
  col += uSunGlint * sunSpec * (0.7 + 0.5 * sparkle) * (1.0 - uNight);
  col += uSunGlint * sparkle * 0.22 * smoothstep(0.55, 0.95, rip01) * (1.0 - uNight);
  // v1.9.1: shimmering golden-white sun reflection path (mirror of the
  // moonlight path below): align toward the sun's XZ, break it with ripples.
  vec2 toSun = normalize(sunDir.xz + vec2(1e-4));
  vec2 fromCamSun = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-4));
  float sunAlign = pow(max(dot(fromCamSun, toSun), 0.0), 8.0);
  float sunShimmer = smoothstep(0.35, 0.9, rip01) * (0.6 + 0.4 * sin(uTime * 2.2 + rip * 6.0));
  col += uSunGlint * sunAlign * sunShimmer * 0.45 * (1.0 - uNight);

  // --- Night: gentle broken silver-blue moonlight glints along the path -----
  vec3 moonDir = normalize(uMoonDir);
  vec2 toMoon = normalize(moonDir.xz + vec2(1e-4));
  vec2 fromCam = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-4));
  float align = pow(max(dot(fromCam, toMoon), 0.0), 8.0);
  // Ripple-driven shimmer breaks the glints into natural speckles instead of
  // parallel stripes along the Moon's path.
  float shimmer = smoothstep(0.35, 0.9, rip01) * (0.6 + 0.4 * sin(uTime * 2.2 + rip * 6.0));
  float moonSpec = pow(max(dot(N, normalize(moonDir + V)), 0.0), 90.0);
  col += uMoonGlint * (align * shimmer * 0.32 + moonSpec * 0.36 * (0.5 + 0.5 * rip01)) * uNight;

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
      uSunDir: { value: new THREE.Vector3(-0.24, 0.13, -1).normalize() }, // v1.9.1: ahead-left, matches DaySky disc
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