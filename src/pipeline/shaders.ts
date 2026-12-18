export const VERT = `#version 300 es
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const PLATE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_plate;
uniform vec3 u_grade;
in vec2 v_uv;
out vec4 fragColor;
vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
void main() {
  vec3 lin = srgbToLinear(texture(u_plate, v_uv).rgb) * u_grade;
  fragColor = vec4(linearToSrgb(clamp(lin, 0.0, 1.0)), 1.0);
}
`;

export const FG_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_woodTex;
uniform sampler2D u_plate;
uniform vec3 u_grade;
uniform vec2 u_keyDir;
uniform float u_deskEdge;
uniform float u_deskNear;
uniform float u_deskFace;
uniform float u_horizon;
in vec2 v_uv;
out vec4 fragColor;
vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
float luma3(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
vec3 deskWood(sampler2D woodTex, sampler2D plateTex, vec2 uv, vec2 keyDir, float deskEdge, float deskNear, float deskFace, vec3 grade) {
  float faceMix = smoothstep(deskNear - 0.008, deskNear + 0.016, uv.y);
  float faceT = clamp((uv.y - deskNear) / max(deskFace - deskNear, 0.001), 0.0, 1.0);
  float topT = clamp((uv.y - deskEdge) / max(deskNear - deskEdge, 0.001), 0.0, 1.0);
  float grainX = clamp(uv.x, 0.0, 1.0);
  vec2 uvTop = vec2(0.12 + grainX * 0.16 + topT * 0.015, 0.04 + grainX * 0.92);
  vec2 uvFace = vec2(0.12 + grainX * 0.16 + faceT * 0.03, 0.04 + grainX * 0.92);
  vec3 lin = srgbToLinear(texture(woodTex, mix(uvTop, uvFace, faceMix)).rgb);
  float y = max(luma3(lin), 0.02);
  lin = mix(vec3(y), lin, 0.42);
  vec3 ref = vec3(0.0);
  for (int i = 0; i <= 8; i++) {
    float x = (float(i) + 0.5) / 9.0;
    ref += srgbToLinear(texture(plateTex, vec2(x, clamp(deskEdge - 0.06, 0.05, 0.94))).rgb);
  }
  ref /= 9.0;
  float refY = max(luma3(ref), 0.04);
  vec3 illum = clamp(ref / refY, vec3(0.88), vec3(1.16));
  lin *= mix(vec3(1.0), illum, 0.75);
  float room = clamp(refY, 0.0, 0.55);
  lin *= mix(0.72, 1.9, room / 0.55);
  float keyLen = length(keyDir);
  vec2 keyN = keyLen > 0.001 ? keyDir / keyLen : vec2(0.15, -0.4);
  float lit = clamp(0.5 + (uv.x - 0.5) * keyN.x * 0.85, 0.0, 1.0);
  lin *= mix(0.84, 1.12, lit);
  float fall = mix(0.96, 0.8, faceT);
  lin *= mix(1.0, fall, faceMix);
  float lip = smoothstep(deskNear - 0.014, deskNear - 0.004, uv.y) * (1.0 - smoothstep(deskNear - 0.004, deskNear + 0.012, uv.y));
  lin += vec3(0.025) * lip * mix(0.75, 1.0, lit);
  return lin * grade;
}
void main() {
  if (v_uv.y < u_deskEdge || v_uv.y > u_deskFace || u_deskEdge > 1.0) {
    fragColor = vec4(0.0);
    return;
  }
  vec3 lin = deskWood(u_woodTex, u_plate, v_uv, u_keyDir, u_deskEdge, u_deskNear, u_deskFace, u_grade);
  fragColor = vec4(linearToSrgb(clamp(lin, 0.0, 1.0)), 1.0);
}
`;

export const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_dir;
uniform float u_alphaOnly;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  vec4 acc = texture(u_src, v_uv) * 0.227027;
  acc += texture(u_src, v_uv + u_dir) * 0.1945946;
  acc += texture(u_src, v_uv - u_dir) * 0.1945946;
  acc += texture(u_src, v_uv + u_dir * 2.0) * 0.1216216;
  acc += texture(u_src, v_uv - u_dir * 2.0) * 0.1216216;
  acc += texture(u_src, v_uv + u_dir * 3.0) * 0.054054;
  acc += texture(u_src, v_uv - u_dir * 3.0) * 0.054054;
  acc += texture(u_src, v_uv + u_dir * 4.0) * 0.016216;
  acc += texture(u_src, v_uv - u_dir * 4.0) * 0.016216;
  if (u_alphaOnly > 0.5) fragColor = vec4(acc.r, 0.0, 0.0, 1.0);
  else fragColor = vec4(acc.rgb, 1.0);
}
`;

export const REFINE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_camera;
uniform sampler2D u_matte;
uniform vec2 u_camTexel;
uniform vec2 u_matteTexel;
uniform vec2 u_anchor;
uniform vec2 u_target;
uniform float u_scale;
uniform float u_perspective;
uniform float u_cameraMatch;
uniform int u_radius;
uniform float u_soft;
in vec2 v_uv;
out vec4 fragColor;

vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}

vec2 sourceUv(vec2 uv) {
  if (u_cameraMatch < 0.5) return uv;
  float p = 1.0 + u_perspective * (uv.y - 0.5);
  return vec2(
    (uv.x - u_target.x) / (u_scale * p) + u_anchor.x,
    (uv.y - u_target.y) / u_scale + u_anchor.y
  );
}

float shapeAlpha(float a) {
  if (u_soft > 0.5) {
    // Feather the silhouette, then force the core opaque so the plate cannot
    // show through the face or the torso.
    float feather = smoothstep(0.06, 0.42, a);
    float core = smoothstep(0.42, 0.7, a);
    return mix(feather, 1.0, core);
  }
  // confidentCoreAlpha() in mask.ts. Ghosts under 0.30 are empty and a body
  // pixel at 0.55 or above is opaque. Between those, keep whichever is more
  // opaque: the 0.28–0.62 smoothstep, or the previous feather. A lit face
  // that already held must not turn into holes.
  if (a < 0.30) return 0.0;
  if (a >= 0.55) return 1.0;
  float t = clamp((a - 0.28) / (0.62 - 0.28), 0.0, 1.0);
  float curve = t * t * (3.0 - 2.0 * t);
  float feather = smoothstep(0.08, 0.62, a);
  return max(curve, feather);
}

void main() {
  vec2 suv = sourceUv(v_uv);
  if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) {
    fragColor = vec4(0.0);
    return;
  }
  if (u_radius <= 0) {
    fragColor = vec4(shapeAlpha(textureLod(u_matte, suv, 0.0).r), 0.0, 0.0, 1.0);
    return;
  }
  vec3 center = srgbToLinear(textureLod(u_camera, suv, 0.0).rgb);
  float centerL = dot(center, vec3(0.2126, 0.7152, 0.0722));
  float sumW = 0.0;
  float sumA = 0.0;
  float sigmaS = 1.15 + float(u_radius) * 0.35;
  float sigmaR = 0.07;
  for (int y = -4; y <= 4; y++) {
    for (int x = -4; x <= 4; x++) {
      int ax = x < 0 ? -x : x;
      int ay = y < 0 ? -y : y;
      if (ax > u_radius || ay > u_radius) continue;
      vec2 q = suv + vec2(float(x), float(y)) * u_matteTexel;
      float a = textureLod(u_matte, q, 0.0).r;
      float l = dot(srgbToLinear(textureLod(u_camera, q, 0.0).rgb), vec3(0.2126, 0.7152, 0.0722));
      float dl = l - centerL;
      float ws = exp(-float(x * x + y * y) / (2.0 * sigmaS * sigmaS));
      float wr = exp(-(dl * dl) / (2.0 * sigmaR * sigmaR));
      float w = ws * wr;
      sumW += w;
      sumA += a * w;
    }
  }
  float a = sumA / max(sumW, 1e-4);
  fragColor = vec4(shapeAlpha(a), 0.0, 0.0, 1.0);
}
`;

export const TEMPORAL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_curr;
uniform sampler2D u_hist;
uniform vec2 u_texel;
uniform float u_dt;
uniform float u_temporal;
uniform float u_reset;
uniform float u_edgeTau;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  float curr = texture(u_curr, v_uv).r;
  if (u_temporal < 0.5 || u_reset > 0.5) {
    fragColor = vec4(curr, 0.0, 0.0, 1.0);
    return;
  }
  float prev = texture(u_hist, v_uv).r;
  // A pixel the current matte calls background is not kept from an older frame.
  // temporalAlpha() in temporal.ts is the same rule.
  if (curr < 0.18 && prev > curr + 0.2) {
    fragColor = vec4(curr, 0.0, 0.0, 1.0);
    return;
  }
  // The face and torso stay opaque. Temporal smoothing is for the feather.
  if (curr > 0.9 && prev > 0.82) {
    fragColor = vec4(1.0, 0.0, 0.0, 1.0);
    return;
  }
  float spatial = abs(curr - texture(u_curr, v_uv + vec2(u_texel.x * 2.0, 0.0)).r);
  spatial = max(spatial, abs(curr - texture(u_curr, v_uv + vec2(0.0, u_texel.y * 2.0)).r));
  float moving = max(spatial, abs(curr - prev));
  float keep = smoothstep(0.02, 0.16, moving);
  float tau = mix(0.14, clamp(u_edgeTau, 0.008, 0.2), keep);
  float k = 1.0 - exp(-max(u_dt, 0.0) / tau);
  fragColor = vec4(mix(prev, curr, k), 0.0, 0.0, 1.0);
}
`;

export const SHADOW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_alpha;
uniform vec2 u_shift;
uniform float u_floorY;
uniform float u_squash;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  // This buffer is sampled after an odd number of framebuffer writes, which
  // flips it against the plate. Build the floor shadow on the opposite row.
  vec2 scene = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 p = scene - u_shift;
  p.y = u_floorY + (p.y - u_floorY) / max(u_squash, 0.05);
  float a = 0.0;
  if (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) a = texture(u_alpha, p).r;
  float floorFade = smoothstep(0.55, 0.82, scene.y);
  fragColor = vec4(a * floorFade, 0.0, 0.0, 1.0);
}
`;

export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_camera;
uniform sampler2D u_alpha;
uniform sampler2D u_plate;
uniform sampler2D u_plateBlur;
uniform sampler2D u_shadow;
uniform sampler2D u_woodTex;
uniform vec2 u_anchor;
uniform vec2 u_target;
uniform vec2 u_texel;
uniform vec2 u_camTexel;
uniform vec2 u_keyDir;
uniform vec3 u_rimColor;
uniform vec3 u_labScale;
uniform vec3 u_labShift;
uniform float u_scale;
uniform float u_perspective;
uniform float u_cameraMatch;
uniform float u_defringe;
uniform float u_colorStrength;
uniform float u_wrapStrength;
uniform float u_rimStrength;
uniform float u_shadowStrength;
uniform float u_contactStrength;
uniform float u_defocus;
uniform float u_fgGrain;
uniform float u_plateGrain;
uniform float u_grainOn;
uniform float u_matteView;
uniform float u_time;
uniform float u_furniture;
uniform float u_deskEdge;
uniform float u_deskNear;
uniform float u_deskFace;
uniform float u_horizon;
uniform float u_armReach;
uniform vec3 u_grade;
uniform vec3 u_fill;
uniform float u_exposure;
uniform float u_keyLift;
uniform float u_skinMix;
in vec2 v_uv;
out vec4 fragColor;

vec3 srgbToLinear(vec3 c) {
  vec3 lo = c / 12.92;
  vec3 hi = pow((c + 0.055) / 1.055, vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), c));
}
vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}
float luma3(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
vec3 deskWood(sampler2D woodTex, sampler2D plateTex, vec2 uv, vec2 keyDir, float deskEdge, float deskNear, float deskFace, vec3 grade) {
  float faceMix = smoothstep(deskNear - 0.008, deskNear + 0.016, uv.y);
  float faceT = clamp((uv.y - deskNear) / max(deskFace - deskNear, 0.001), 0.0, 1.0);
  float topT = clamp((uv.y - deskEdge) / max(deskNear - deskEdge, 0.001), 0.0, 1.0);
  float grainX = clamp(uv.x, 0.0, 1.0);
  vec2 uvTop = vec2(0.12 + grainX * 0.16 + topT * 0.015, 0.04 + grainX * 0.92);
  vec2 uvFace = vec2(0.12 + grainX * 0.16 + faceT * 0.03, 0.04 + grainX * 0.92);
  vec3 lin = srgbToLinear(texture(woodTex, mix(uvTop, uvFace, faceMix)).rgb);
  float y = max(luma3(lin), 0.02);
  lin = mix(vec3(y), lin, 0.42);
  vec3 ref = vec3(0.0);
  for (int i = 0; i <= 8; i++) {
    float x = (float(i) + 0.5) / 9.0;
    ref += srgbToLinear(texture(plateTex, vec2(x, clamp(deskEdge - 0.06, 0.05, 0.94))).rgb);
  }
  ref /= 9.0;
  float refY = max(luma3(ref), 0.04);
  vec3 illum = clamp(ref / refY, vec3(0.88), vec3(1.16));
  lin *= mix(vec3(1.0), illum, 0.75);
  float room = clamp(refY, 0.0, 0.55);
  lin *= mix(0.72, 1.9, room / 0.55);
  float keyLen = length(keyDir);
  vec2 keyN = keyLen > 0.001 ? keyDir / keyLen : vec2(0.15, -0.4);
  float lit = clamp(0.5 + (uv.x - 0.5) * keyN.x * 0.85, 0.0, 1.0);
  lin *= mix(0.84, 1.12, lit);
  float fall = mix(0.96, 0.8, faceT);
  lin *= mix(1.0, fall, faceMix);
  float lip = smoothstep(deskNear - 0.014, deskNear - 0.004, uv.y) * (1.0 - smoothstep(deskNear - 0.004, deskNear + 0.012, uv.y));
  lin += vec3(0.025) * lip * mix(0.75, 1.0, lit);
  return lin * grade;
}
vec3 decontaminateEdge(vec3 edge, vec3 interior, vec3 plate, float wrapStrength, float alpha) {
  float inY = luma3(interior);
  float plateY = luma3(plate);
  float edgeY = luma3(edge);
  float wrap = min(max(wrapStrength, 0.0), 0.08) * clamp(plateY, 0.0, 1.0);
  float cap = inY * 1.02 + wrap;
  // Feather pixels keep their light. Copying a dark interior onto partial
  // alpha is the black contour. decontaminateEdge() in edge.ts is the same rule.
  float y = (alpha < 0.72 || edgeY <= cap) ? edgeY : mix(edgeY, cap, 0.45);
  vec3 chroma = (interior - vec3(inY)) * 0.92;
  return max(vec3(y) + chroma, vec3(0.0));
}
vec3 rgbToXyz(vec3 c) {
  return mat3(
    0.4124564, 0.2126729, 0.0193339,
    0.3575761, 0.7151522, 0.1191920,
    0.1804375, 0.0721750, 0.9503041
  ) * c;
}
vec3 xyzToRgb(vec3 c) {
  return mat3(
    3.2404542, -0.9692660, 0.0556434,
    -1.5371385, 1.8760108, -0.2040259,
    -0.4985314, 0.0415560, 1.0572252
  ) * c;
}
vec3 xyzToLab(vec3 xyz) {
  vec3 n = xyz / vec3(0.95047, 1.0, 1.08883);
  vec3 f = mix(7.787037 * n + (16.0 / 116.0), pow(max(n, vec3(0.0)), vec3(1.0 / 3.0)), step(vec3(0.008856), n));
  return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
}
vec3 labToXyz(vec3 lab) {
  float fy = (lab.x + 16.0) / 116.0;
  float fx = fy + lab.y / 500.0;
  float fz = fy - lab.z / 200.0;
  vec3 f = vec3(fx, fy, fz);
  vec3 f3 = f * f * f;
  vec3 n = mix(f3, (f - 16.0 / 116.0) / 7.787037, step(f3, vec3(0.008856)));
  return n * vec3(0.95047, 1.0, 1.08883);
}
float skinMask(vec3 lab) {
  float l = smoothstep(10.0, 24.0, lab.x) * (1.0 - smoothstep(80.0, 92.0, lab.x));
  float a = smoothstep(1.5, 6.0, lab.y) * (1.0 - smoothstep(26.0, 34.0, lab.y));
  float b = smoothstep(2.0, 8.0, lab.z) * (1.0 - smoothstep(32.0, 42.0, lab.z));
  float mask = l * a * b;
  // Dim skin is still skin. isSkinLab() in lab.ts uses the same lower floor,
  // otherwise a night plate pulls a dark face blue.
  float dim = (1.0 - smoothstep(8.0, 28.0, lab.x)) * step(8.0, lab.x);
  float dimChroma = smoothstep(1.5, 5.0, lab.y) * smoothstep(2.0, 6.0, lab.z);
  return max(mask, dim * dimChroma);
}
vec2 neighborDir(int k) {
  if (k == 0) return vec2(1.0, 0.0);
  if (k == 1) return vec2(0.70710678, 0.70710678);
  if (k == 2) return vec2(0.0, 1.0);
  if (k == 3) return vec2(-0.70710678, 0.70710678);
  if (k == 4) return vec2(-1.0, 0.0);
  if (k == 5) return vec2(-0.70710678, -0.70710678);
  if (k == 6) return vec2(0.0, -1.0);
  return vec2(0.70710678, -0.70710678);
}
vec3 bleedInterior(vec2 uv, vec2 suv, vec3 edge, float alpha) {
  // bleedEdge() in edge.ts. Semi-transparent fringe copies the nearest opaque
  // interior sample within 2–4px. The alpha feather is what blends to the plate.
  if (alpha <= 0.05 || alpha >= 0.92) return edge;
  vec3 bestC = edge;
  float bestA = 0.0;
  bool found = false;
  for (int ring = 0; ring < 2; ring++) {
    if (found) break;
    float dist = ring == 0 ? 2.0 : 4.0;
    for (int k = 0; k < 8; k++) {
      vec2 off = neighborDir(k) * u_texel * dist;
      float aa = texture(u_alpha, uv + off).r;
      if (aa < 0.72 || aa <= bestA) continue;
      vec2 srcOff = off / max(u_scale, 0.2);
      vec2 sampleUv = clamp(suv + srcOff, vec2(0.0), vec2(1.0));
      bestC = srgbToLinear(texture(u_camera, sampleUv).rgb);
      bestA = aa;
      found = true;
    }
  }
  if (!found) return edge;
  float w = 1.0 - smoothstep(0.62, 0.92, alpha);
  return mix(edge, bestC, w);
}
vec2 sourceUv(vec2 uv) {
  if (u_cameraMatch < 0.5) return uv;
  float p = 1.0 + u_perspective * (uv.y - 0.5);
  return vec2(
    (uv.x - u_target.x) / (u_scale * p) + u_anchor.x,
    (uv.y - u_target.y) / u_scale + u_anchor.y
  );
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 suv = sourceUv(v_uv);
  float a = texture(u_alpha, v_uv).r;
  bool inside = suv.x >= 0.0 && suv.y >= 0.0 && suv.x <= 1.0 && suv.y <= 1.0;
  if (!inside) a = 0.0;
  vec3 cam = inside ? srgbToLinear(texture(u_camera, suv).rgb) : vec3(0.0);
  if (u_defringe > 0.5) cam = bleedInterior(v_uv, suv, cam, a);

  // Spill is the backlit rim: the edge is brighter than the hair or the coat inside it.
  float spill = 0.0;
  if (u_defringe > 0.5 && a > 0.012 && a < 0.9) {
    float lft = textureLod(u_alpha, v_uv + vec2(u_texel.x * 2.0, 0.0), 0.0).r;
    float rgt = textureLod(u_alpha, v_uv - vec2(u_texel.x * 2.0, 0.0), 0.0).r;
    float dn = textureLod(u_alpha, v_uv + vec2(0.0, u_texel.y * 2.0), 0.0).r;
    float up = textureLod(u_alpha, v_uv - vec2(0.0, u_texel.y * 2.0), 0.0).r;
    vec2 grad = vec2(lft - rgt, dn - up);
    float glen = length(grad);
    vec3 interior = cam;
    if (glen > 0.008) {
      vec2 inward = grad / glen;
      vec3 acc = vec3(0.0);
      float wsum = 0.0;
      for (int step = 1; step <= 4; step++) {
        vec2 screenOff = inward * u_texel * float(step) * 7.0;
        float aa = textureLod(u_alpha, v_uv + screenOff, 0.0).r;
        float ww = smoothstep(0.62, 0.92, aa);
        vec2 srcOff = screenOff / max(u_scale, 0.2);
        acc += srgbToLinear(textureLod(u_camera, clamp(suv + srcOff, vec2(0.0), vec2(1.0)), 0.0).rgb) * ww;
        wsum += ww;
      }
      if (wsum > 0.001) interior = acc / wsum;
    }
    float camY = dot(cam, vec3(0.2126, 0.7152, 0.0722));
    float inY = dot(interior, vec3(0.2126, 0.7152, 0.0722));
    spill = smoothstep(0.045, 0.2, camY - inY);
    float mid = smoothstep(0.14, 0.4, a) * (1.0 - smoothstep(0.55, 0.82, a));
    // Do not pull a fringe back toward a brighter neighbour. That is the white halo.
    if (inY <= camY + 0.02) cam = mix(cam, interior, mid * (1.0 - spill));
  }

  cam *= max(u_exposure, 0.0);
  if (u_colorStrength > 0.001) {
    vec3 lab = xyzToLab(rgbToXyz(max(cam, vec3(0.0))));
    vec3 original = lab;
    vec3 transferred = lab * u_labScale + u_labShift;
    // TRANSFER_STRENGTH_MAX in lab.ts. Skin floors match guardSkin.
    float strength = min(u_colorStrength, 0.45);
    float s = strength * mix(1.0, clamp(u_skinMix, 0.0, 1.0), skinMask(lab));
    lab = mix(lab, transferred, s);
    float skin = skinMask(original);
    if (skin > 0.35) {
      lab.x = clamp(lab.x, original.x - 8.0, original.x + 10.0);
      float c0 = length(original.yz);
      float c1 = length(lab.yz);
      if (c0 > 1.0 && c1 < c0 * 0.72) lab.yz *= (c0 * 0.72) / max(c1, 1e-3);
      if (original.z > 6.0) lab.z = max(lab.z, 4.0);
      if (original.y > 4.0) lab.y = max(lab.y, 2.0);
      // guardSkin() pulls low-luminance skin back off a cool plate. b is yellow.
      if (original.x < 40.0 && original.z > 2.0 && lab.z < original.z) {
        float shade = clamp((40.0 - original.x) / 28.0, 0.0, 1.0);
        float keep = 1.0 - shade * 0.8;
        lab.z = mix(original.z, lab.z, keep);
      }
      if (original.x < 32.0 && lab.y < original.y) {
        float shade = clamp((32.0 - original.x) / 24.0, 0.0, 1.0);
        float keep = 1.0 - shade * 0.55;
        lab.y = mix(original.y, lab.y, keep);
      }
    }
    lab.x = clamp(lab.x, 0.0, 100.0);
    cam = max(xyzToRgb(labToXyz(lab)), vec3(0.0));
  }

  vec3 plate = srgbToLinear(texture(u_plate, v_uv).rgb) * u_grade;
  vec3 plateBlur = srgbToLinear(texture(u_plateBlur, v_uv).rgb) * u_grade;
  vec3 bg = mix(plate, plateBlur, clamp(u_defocus, 0.0, 1.0));

  // One photographic span. The illuminant is a single average, then a key
  // gradient that depends only on x, so the subject cannot cut a vertical seam.
  float deskHere = step(u_deskEdge, v_uv.y) * step(v_uv.y, u_deskFace);
  vec3 deskRgb = deskWood(u_woodTex, u_plate, v_uv, u_keyDir, u_deskEdge, u_deskNear, u_deskFace, u_grade);
  float deskA = (u_furniture > 0.5 && u_deskEdge < 1.0) ? deskHere : 0.0;
  if (deskA > 0.5 && u_contactStrength > 0.001) {
    float edge = u_deskEdge;
    float acc = 0.0;
    float ws = 0.0;
    for (int i = -16; i <= 16; i++) {
      float o = float(i) * 0.02;
      float w = exp(-o * o / (2.0 * 0.11 * 0.11));
      acc += texture(u_alpha, vec2(clamp(v_uv.x + o, 0.0, 1.0), edge - 0.02)).r * w;
      ws += w;
    }
    float body = acc / max(ws, 1e-4);
    float presence = smoothstep(0.08, 0.55, body);
    float alongDesk = clamp((v_uv.y - edge) / 0.22, 0.0, 1.0);
    float shade = presence * exp(-alongDesk * 1.8) * 0.28;
    deskRgb *= 1.0 - shade;
  }

  if (u_shadowStrength > 0.001 && deskA < 0.04) {
    float sh = texture(u_shadow, v_uv).r * u_shadowStrength;
    bg *= 1.0 - clamp(sh, 0.0, 0.45) * (1.0 - smoothstep(0.2, 0.85, a));
  }

  // Edge band: the feather, and opaque pixels a short walk from the silhouette.
  // decontaminateEdge() matches edge.ts. Interior chroma, luma capped by a wrap
  // that scales with the plate behind the edge. The plate is not mixed into the
  // hair, which is what painted the light fringe.
  float band = 0.0;
  vec3 interior = cam;
  if (a > 0.015) {
    float near = a;
    for (int i = 1; i <= 4; i++) {
      vec2 t = u_texel * (float(i) * 4.0);
      near = min(near, texture(u_alpha, v_uv + vec2(t.x, 0.0)).r);
      near = min(near, texture(u_alpha, v_uv - vec2(t.x, 0.0)).r);
      near = min(near, texture(u_alpha, v_uv + vec2(0.0, t.y)).r);
      near = min(near, texture(u_alpha, v_uv - vec2(0.0, t.y)).r);
    }
    band = 1.0 - smoothstep(0.25, 0.9, near);
  }
  if (u_defringe > 0.5 && band > 0.02) {
    float lft = texture(u_alpha, v_uv + vec2(u_texel.x * 4.0, 0.0)).r;
    float rgt = texture(u_alpha, v_uv - vec2(u_texel.x * 4.0, 0.0)).r;
    float dn = texture(u_alpha, v_uv + vec2(0.0, u_texel.y * 4.0)).r;
    float up = texture(u_alpha, v_uv - vec2(0.0, u_texel.y * 4.0)).r;
    vec2 grad = vec2(lft - rgt, dn - up);
    float glen = length(grad);
    if (glen > 0.004) {
      vec2 inward = grad / glen;
      vec3 best = cam;
      float bestScore = 10.0;
      float bestA = 0.0;
      for (int step = 2; step <= 6; step++) {
        vec2 screenOff = inward * u_texel * float(step) * 6.0;
        float aa = texture(u_alpha, v_uv + screenOff).r;
        if (aa < 0.72) continue;
        vec2 srcOff = screenOff / max(u_scale, 0.2);
        vec3 s = srgbToLinear(texture(u_camera, clamp(suv + srcOff, vec2(0.0), vec2(1.0))).rgb);
        float ss = max(s.r, max(s.g, s.b)) - min(s.r, min(s.g, s.b));
        if (ss < bestScore) {
          bestScore = ss;
          best = s;
          bestA = aa;
        }
      }
      if (bestA > 0.0) interior = best;
    }
    interior *= max(u_exposure, 0.0);
    float plateYb = luma3(bg);
    float inY = luma3(interior);
    float camY = luma3(cam);
    float edgeSat = max(cam.r, max(cam.g, cam.b)) - min(cam.r, min(cam.g, cam.b));
    float inSat = max(interior.r, max(interior.g, interior.b)) - min(interior.r, min(interior.g, interior.b));
    float spillSat = smoothstep(0.015, 0.06, edgeSat - inSat);
    float wrapCap = min(max(u_wrapStrength, 0.0), 0.08) * clamp(plateYb, 0.0, 1.0);
    float hot = smoothstep(0.02, 0.08, camY - (inY * 1.02 + wrapCap));
    float kill = clamp(band * max(spillSat, hot), 0.0, 1.0);
    cam = mix(cam, decontaminateEdge(cam, interior, bg, u_wrapStrength, a), kill);
  }

  vec3 fg = cam;
  float plateY = luma3(bg);
  float rimMask = smoothstep(0.04, 0.28, a) * (1.0 - smoothstep(0.45, 0.9, a));
  if (u_wrapStrength > 0.001 && band > 0.02) {
    float wrapAmt = min(max(u_wrapStrength, 0.0), 0.08) * clamp(plateY, 0.0, 1.0);
    vec3 screenCol = 1.0 - (1.0 - fg) * (1.0 - plateBlur);
    fg = mix(fg, screenCol, rimMask * smoothstep(0.45, 0.9, band) * wrapAmt);
  }
  if (u_keyLift > 0.001) {
    // A flat daylight tint. Adding the plate here stamps the mullions onto the face.
    float fillY = max(luma3(u_fill), 0.04);
    vec3 tint = clamp(u_fill / fillY, vec3(0.9), vec3(1.12));
    float amt = clamp(u_keyLift, 0.0, 0.8) * smoothstep(0.78, 0.96, a);
    fg *= mix(vec3(1.0), tint, amt);
  }
  if (u_rimStrength > 0.001 && band > 0.02) {
    vec2 rimKey = u_keyDir;
    float rimKeyLen = length(rimKey);
    vec2 rimKeyN = rimKeyLen > 0.001 ? rimKey / rimKeyLen : vec2(0.0, -1.0);
    vec2 fromCenter = v_uv - vec2(0.5);
    float facing = clamp(dot(normalize(fromCenter + 1e-4), rimKeyN) * 0.5 + 0.5, 0.0, 1.0);
    float fgY = luma3(fg);
    float strength = min(max(u_rimStrength, 0.0), 0.05);
    float behind = clamp(plateY, 0.0, 0.55);
    float headroom = clamp(plateY - fgY, 0.0, 0.25);
    float rimAmt = strength * behind * headroom;
    fg += srgbToLinear(u_rimColor) * rimMask * facing * rimAmt * band;
  }

  // Premultiplied composite. The feather is a soft ramp so a 1px alpha step
  // does not draw a dark line. Matte view still shows the raw alpha.
  float aSoft = mix(a, smoothstep(0.02, 0.65, a), 0.65);
  vec3 outLin = fg * aSoft + bg * (1.0 - aSoft);
  // One desk across the whole width. Hands that rest on it cover the wood;
  // everywhere else the wood is the same colour, including under the torso.
  float centerArms = smoothstep(0.18, 0.32, v_uv.x) * (1.0 - smoothstep(0.68, 0.82, v_uv.x));
  float hands = u_armReach * centerArms * smoothstep(0.6, 0.88, a) * deskA;
  vec3 covered = mix(outLin, deskRgb, deskA);
  vec3 resting = mix(deskRgb, fg, smoothstep(0.5, 0.86, a));
  outLin = mix(covered, resting, hands);
  vec3 outS = linearToSrgb(clamp(outLin, 0.0, 1.0));
  if (u_grainOn > 0.5) {
    float n = hash12(gl_FragCoord.xy + fract(u_time) * 17.0) - 0.5;
    float addFg = max(u_plateGrain - u_fgGrain, 0.0);
    float addBg = max(u_fgGrain - u_plateGrain, 0.0);
    float person = a * (1.0 - deskA);
    outS += n * (addFg * person + addBg * (1.0 - person)) * 0.85;
  }
  if (u_matteView > 0.5) outS = vec3(a);
  fragColor = vec4(clamp(outS, 0.0, 1.0), 1.0);
}
`;
