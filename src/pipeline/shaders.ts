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
in vec2 v_uv;
out vec4 fragColor;
void main() {
  fragColor = vec4(texture(u_plate, v_uv).rgb, 1.0);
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

void main() {
  vec2 suv = sourceUv(v_uv);
  if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) {
    fragColor = vec4(0.0);
    return;
  }
  if (u_radius <= 0) {
    fragColor = vec4(textureLod(u_matte, suv, 0.0).r, 0.0, 0.0, 1.0);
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
  a = smoothstep(0.08, 0.62, a);
  fragColor = vec4(a, 0.0, 0.0, 1.0);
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
in vec2 v_uv;
out vec4 fragColor;
void main() {
  float curr = texture(u_curr, v_uv).r;
  if (u_temporal < 0.5 || u_reset > 0.5) {
    fragColor = vec4(curr, 0.0, 0.0, 1.0);
    return;
  }
  float prev = texture(u_hist, v_uv).r;
  float spatial = abs(curr - texture(u_curr, v_uv + vec2(u_texel.x * 2.0, 0.0)).r);
  spatial = max(spatial, abs(curr - texture(u_curr, v_uv + vec2(0.0, u_texel.y * 2.0)).r));
  float moving = max(spatial, abs(curr - prev));
  float keep = smoothstep(0.02, 0.16, moving);
  float tau = mix(0.14, 0.02, keep);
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
  vec2 p = v_uv - u_shift;
  p.y = u_floorY + (p.y - u_floorY) / max(u_squash, 0.05);
  float a = 0.0;
  if (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) a = texture(u_alpha, p).r;
  float floorFade = smoothstep(0.55, 0.82, v_uv.y);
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
  float l = smoothstep(18.0, 32.0, lab.x) * (1.0 - smoothstep(80.0, 92.0, lab.x));
  float a = smoothstep(2.0, 8.0, lab.y) * (1.0 - smoothstep(26.0, 34.0, lab.y));
  float b = smoothstep(4.0, 12.0, lab.z) * (1.0 - smoothstep(32.0, 42.0, lab.z));
  return l * a * b;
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

  if (u_defringe > 0.5 && a > 0.02 && a < 0.55) {
    float lft = textureLod(u_alpha, v_uv + vec2(u_texel.x * 2.0, 0.0), 0.0).r;
    float rgt = textureLod(u_alpha, v_uv - vec2(u_texel.x * 2.0, 0.0), 0.0).r;
    float dn = textureLod(u_alpha, v_uv + vec2(0.0, u_texel.y * 2.0), 0.0).r;
    float up = textureLod(u_alpha, v_uv - vec2(0.0, u_texel.y * 2.0), 0.0).r;
    vec2 grad = vec2(lft - rgt, dn - up);
    float glen = length(grad);
    if (glen > 0.01) {
      vec2 inward = grad / glen;
      vec3 acc = vec3(0.0);
      float w = 0.0;
      for (int step = 1; step <= 3; step++) {
        vec2 screenOff = inward * u_texel * float(step) * 8.0;
        float aa = textureLod(u_alpha, v_uv + screenOff, 0.0).r;
        float ww = smoothstep(0.7, 0.94, aa);
        vec2 srcOff = screenOff / max(u_scale, 0.2);
        acc += srgbToLinear(textureLod(u_camera, clamp(suv + srcOff, vec2(0.0), vec2(1.0)), 0.0).rgb) * ww;
        w += ww;
      }
      if (w > 0.001) cam = mix(cam, acc / w, 1.0 - smoothstep(0.12, 0.5, a));
    }
  }

  if (u_colorStrength > 0.001) {
    vec3 lab = xyzToLab(rgbToXyz(max(cam, vec3(0.0))));
    vec3 transferred = lab * u_labScale + u_labShift;
    float s = u_colorStrength * mix(1.0, 0.35, skinMask(lab));
    lab = mix(lab, transferred, s);
    lab.x = clamp(lab.x, 0.0, 100.0);
    cam = max(xyzToRgb(labToXyz(lab)), vec3(0.0));
  }

  vec3 plate = srgbToLinear(texture(u_plate, v_uv).rgb);
  vec3 plateBlur = srgbToLinear(texture(u_plateBlur, v_uv).rgb);
  vec3 bg = mix(plate, plateBlur, clamp(u_defocus, 0.0, 1.0));

  if (u_shadowStrength > 0.001) {
    float sh = texture(u_shadow, v_uv).r * u_shadowStrength;
    float neigh = texture(u_alpha, v_uv + vec2(u_texel.x * 3.0, u_texel.y * 2.0)).r;
    neigh = max(neigh, texture(u_alpha, v_uv + vec2(-u_texel.x * 3.0, u_texel.y * 2.0)).r);
    neigh = max(neigh, texture(u_alpha, v_uv + vec2(0.0, u_texel.y * 5.0)).r);
    float contact = clamp(neigh - a, 0.0, 1.0) * u_contactStrength;
    bg *= 1.0 - clamp(sh + contact, 0.0, 0.72) * (1.0 - smoothstep(0.2, 0.85, a));
  }

  vec3 fg = cam;
  float rim = smoothstep(0.02, 0.32, a) * (1.0 - smoothstep(0.32, 0.9, a));
  float rimWide = smoothstep(0.0, 0.12, a) * (1.0 - smoothstep(0.12, 0.62, a));
  if (u_wrapStrength > 0.001) {
    vec3 screenCol = 1.0 - (1.0 - fg) * (1.0 - plateBlur);
    float wrapMask = clamp(rim * 0.7 + rimWide * 0.4, 0.0, 1.0);
    fg = mix(fg, screenCol, wrapMask * u_wrapStrength);
  }
  if (u_rimStrength > 0.001) {
    vec2 key = u_keyDir;
    float keyLen = length(key);
    vec2 keyN = keyLen > 0.001 ? key / keyLen : vec2(0.0, -1.0);
    vec2 fromCenter = v_uv - vec2(0.5);
    float facing = clamp(dot(normalize(fromCenter + 1e-4), keyN) * 0.5 + 0.5, 0.0, 1.0);
    fg += srgbToLinear(u_rimColor) * rim * facing * u_rimStrength;
  }

  vec3 outLin = fg * a + bg * (1.0 - a);
  vec3 outS = linearToSrgb(clamp(outLin, 0.0, 1.0));
  if (u_grainOn > 0.5) {
    float n = hash12(gl_FragCoord.xy + fract(u_time) * 17.0) - 0.5;
    float addFg = max(u_plateGrain - u_fgGrain, 0.0);
    float addBg = max(u_fgGrain - u_plateGrain, 0.0);
    outS += n * (addFg * a + addBg * (1.0 - a)) * 1.7;
  }
  if (u_matteView > 0.5) outS = vec3(a);
  fragColor = vec4(clamp(outS, 0.0, 1.0), 1.0);
}
`;
