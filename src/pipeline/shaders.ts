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
void main() {
  if (v_uv.y < u_deskEdge || v_uv.y > u_deskFace || u_deskEdge > 1.0) {
    fragColor = vec4(0.0);
    return;
  }
  float along = clamp((v_uv.y - u_deskEdge) / max(u_deskFace - u_deskEdge, 0.001), 0.0, 1.0);
  vec3 photo = texture(u_woodTex, vec2(along * 0.35, v_uv.x * 0.8 + 0.1)).rgb;
  vec3 lin = srgbToLinear(photo);
  float luma = max(dot(lin, vec3(0.2126, 0.7152, 0.0722)), 0.04);
  lin = mix(vec3(luma), lin, 0.32);
  lin *= 0.2 / luma;
  vec3 ref = srgbToLinear(texture(u_plate, vec2(v_uv.x, clamp(u_deskEdge - 0.05, 0.02, 0.98))).rgb);
  float ry = max(dot(ref, vec3(0.2126, 0.7152, 0.0722)), 0.05);
  vec3 bal = clamp(ref / ry, vec3(0.84), vec3(1.16));
  lin *= mix(vec3(1.0), bal, 0.7);
  vec2 key = u_keyDir;
  float keyLen = length(key);
  vec2 keyN = keyLen > 0.001 ? key / keyLen : vec2(0.15, -0.4);
  float lit = clamp(0.5 + dot(vec2(v_uv.x - 0.5, 0.0), keyN) * 0.35, 0.0, 1.0);
  lin *= mix(0.86, 1.08, lit);
  if (v_uv.y > u_deskNear) lin *= 0.86;
  float lip = smoothstep(u_deskNear - 0.012, u_deskNear - 0.002, v_uv.y) * (1.0 - smoothstep(u_deskNear - 0.002, u_deskNear + 0.008, v_uv.y));
  lin += vec3(0.055) * lip;
  lin *= u_grade;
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
  return smoothstep(0.08, 0.62, a);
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
uniform vec3 u_wood;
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
    cam = mix(cam, interior, mid * (1.0 - spill));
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
    }
    lab.x = clamp(lab.x, 0.0, 100.0);
    cam = max(xyzToRgb(labToXyz(lab)), vec3(0.0));
  }

  vec3 plate = srgbToLinear(texture(u_plate, v_uv).rgb) * u_grade;
  vec3 plateBlur = srgbToLinear(texture(u_plateBlur, v_uv).rgb) * u_grade;
  vec3 bg = mix(plate, plateBlur, clamp(u_defocus, 0.0, 1.0));

  // Photographic wood, one span across the frame so the repeat never crosses the picture.
  // Grain in the file runs vertically; sampling y from screen x turns it along the desk.
  float deskAlong = clamp((v_uv.y - u_deskEdge) / max(u_deskFace - u_deskEdge, 0.001), 0.0, 1.0);
  vec3 deskPhoto = texture(u_woodTex, vec2(deskAlong * 0.35, v_uv.x * 0.8 + 0.1)).rgb;
  vec3 deskRgb = srgbToLinear(deskPhoto);
  float deskLuma = max(dot(deskRgb, vec3(0.2126, 0.7152, 0.0722)), 0.04);
  deskRgb = mix(vec3(deskLuma), deskRgb, 0.32);
  deskRgb *= 0.2 / deskLuma;
  vec3 deskRef = srgbToLinear(texture(u_plate, vec2(v_uv.x, clamp(u_deskEdge - 0.05, 0.02, 0.98))).rgb);
  float deskRefY = max(dot(deskRef, vec3(0.2126, 0.7152, 0.0722)), 0.05);
  vec3 deskBal = clamp(deskRef / deskRefY, vec3(0.84), vec3(1.16));
  deskRgb *= mix(vec3(1.0), deskBal, 0.7);
  vec2 deskKey = u_keyDir;
  float deskKeyLen = length(deskKey);
  vec2 deskKeyN = deskKeyLen > 0.001 ? deskKey / deskKeyLen : vec2(0.15, -0.4);
  float deskLit = clamp(0.5 + dot(vec2(v_uv.x - 0.5, 0.0), deskKeyN) * 0.35, 0.0, 1.0);
  deskRgb *= mix(0.86, 1.08, deskLit);
  float onTop = step(u_deskEdge, v_uv.y) * step(v_uv.y, u_deskNear);
  float onFace = step(u_deskNear, v_uv.y) * step(v_uv.y, u_deskFace);
  if (onFace > 0.5) deskRgb *= 0.86;
  float lip = smoothstep(u_deskNear - 0.012, u_deskNear - 0.002, v_uv.y) * (1.0 - smoothstep(u_deskNear - 0.002, u_deskNear + 0.008, v_uv.y));
  deskRgb += vec3(0.055) * lip * onTop;
  deskRgb *= u_grade;
  float deskA = (u_furniture > 0.5 && u_deskEdge < 1.0) ? max(onTop, onFace) : 0.0;

  if (u_shadowStrength > 0.001 && deskA < 0.04) {
    float sh = texture(u_shadow, v_uv).r * u_shadowStrength;
    bg *= 1.0 - clamp(sh, 0.0, 0.45) * (1.0 - smoothstep(0.2, 0.85, a));
  }
  if (deskA > 0.001 && u_contactStrength > 0.001) {
    float edge = u_deskEdge;
    float acc = 0.0;
    float ws = 0.0;
    for (int i = -8; i <= 8; i++) {
      float w = exp(-float(i * i) * 0.08);
      acc += texture(u_alpha, vec2(v_uv.x + float(i) * 0.02, edge - 0.014)).r * w;
      ws += w;
    }
    float body = acc / max(ws, 1e-4);
    float feather = smoothstep(0.2, 0.75, body);
    float alongDesk = clamp((v_uv.y - edge) / 0.18, 0.0, 1.0);
    float shade = feather * exp(-alongDesk * 2.4) * min(u_contactStrength, 0.22);
    deskRgb *= 1.0 - shade;
  }

  // The outer fringe and a backlit rim take the plate, so the old room does not ride the hair.
  if (u_defringe > 0.5) {
    float outer = 1.0 - smoothstep(0.04, 0.34, a);
    float spillMix = spill * (1.0 - smoothstep(0.32, 0.85, a));
    float edgeY = dot(cam, vec3(0.2126, 0.7152, 0.0722));
    float plateY = dot(bg, vec3(0.2126, 0.7152, 0.0722));
    // A soft edge whose colour is not the plate's is still the old room, bright or dark.
    float offPlate = smoothstep(0.05, 0.18, abs(edgeY - plateY));
    // Only the outer feather. A wide band here paints the window through the face.
    float softEdge = 1.0 - smoothstep(0.1, 0.4, a);
    // A backlit rim is brighter than the glass. Replace it where a neighbour is
    // already background, which keeps the solid face.
    float edgeN = texture(u_alpha, v_uv + vec2(0.0, -u_texel.y * 4.0)).r;
    edgeN = min(edgeN, texture(u_alpha, v_uv + vec2(u_texel.x * 4.0, 0.0)).r);
    edgeN = min(edgeN, texture(u_alpha, v_uv + vec2(-u_texel.x * 4.0, 0.0)).r);
    edgeN = min(edgeN, texture(u_alpha, v_uv + vec2(0.0, u_texel.y * 4.0)).r);
    float onRim = 1.0 - smoothstep(0.12, 0.6, edgeN);
    float hot = smoothstep(0.12, 0.32, edgeY - plateY) * onRim;
    cam = mix(cam, bg, clamp(max(outer * 0.55, max(offPlate * softEdge * 0.35, hot * 0.25)), 0.0, 0.55));
  }

  vec3 fg = cam;
  float rim = smoothstep(0.02, 0.32, a) * (1.0 - smoothstep(0.32, 0.9, a));
  float rimWide = smoothstep(0.0, 0.12, a) * (1.0 - smoothstep(0.12, 0.62, a));
  if (u_wrapStrength > 0.001) {
    vec3 screenCol = 1.0 - (1.0 - fg) * (1.0 - plateBlur);
    float wrapMask = clamp(rim * 0.4, 0.0, 1.0) * smoothstep(0.35, 0.7, a);
    float behind = clamp(dot(bg, vec3(0.2126, 0.7152, 0.0722)), 0.0, 0.45);
    fg = mix(fg, screenCol, wrapMask * min(u_wrapStrength, 0.08) * behind);
  }
  if (u_keyLift > 0.001) {
    // A flat daylight tint. Adding the plate here stamps the mullions onto the face.
    float fillY = max(dot(u_fill, vec3(0.2126, 0.7152, 0.0722)), 0.04);
    vec3 tint = clamp(u_fill / fillY, vec3(0.9), vec3(1.12));
    float amt = clamp(u_keyLift, 0.0, 0.8) * smoothstep(0.78, 0.96, a);
    fg *= mix(vec3(1.0), tint, amt);
  }
  if (u_rimStrength > 0.001) {
    vec2 rimKey = u_keyDir;
    float rimKeyLen = length(rimKey);
    vec2 rimKeyN = rimKeyLen > 0.001 ? rimKey / rimKeyLen : vec2(0.0, -1.0);
    vec2 fromCenter = v_uv - vec2(0.5);
    float facing = clamp(dot(normalize(fromCenter + 1e-4), rimKeyN) * 0.5 + 0.5, 0.0, 1.0);
    float fgY = dot(fg, vec3(0.2126, 0.7152, 0.0722));
    float bgY = dot(bg, vec3(0.2126, 0.7152, 0.0722));
    float notHot = 1.0 - smoothstep(0.02, 0.14, fgY - bgY);
    float behindRim = clamp(bgY, 0.0, 0.35);
    fg += srgbToLinear(u_rimColor) * rim * facing * min(u_rimStrength, 0.08) * behindRim * smoothstep(0.4, 0.75, a) * notHot;
  }
  // A feather pixel keeps its luminance and loses the old room's chroma.
  if (a > 0.02 && a < 0.7) {
    float peel = 1.0 - smoothstep(0.12, 0.62, a);
    float yKeep = dot(fg, vec3(0.2126, 0.7152, 0.0722));
    fg = mix(fg, vec3(yKeep), peel * 0.85);
  }

  vec3 outLin = fg * a + bg * (1.0 - a);
  // One desk across the whole width. The person stays behind it, so the
  // shading does not change at the silhouette.
  outLin = mix(outLin, deskRgb, deskA);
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
