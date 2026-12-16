import type { RealismFeatures } from "./features.ts";
import { LOOK } from "./features.ts";
import type { Placement } from "./placement.ts";
import type { Matte } from "./segmenter.ts";
import { deskBand, horizonY } from "./framing.ts";
import type { SetVariant } from "./sets.ts";
import { BLUR_FRAG, COMPOSITE_FRAG, FG_FRAG, PLATE_FRAG, REFINE_FRAG, SHADOW_FRAG, TEMPORAL_FRAG, VERT } from "./shaders.ts";

export type CompositeFrame = {
  camera: ImageBitmap;
  features: RealismFeatures;
  placement: Placement;
  variant: SetVariant;
  labScale: [number, number, number];
  labShift: [number, number, number];
  defocus: number;
  grainFg: number;
  grainPlate: number;
  radius: number;
  shadowPasses: number;
  dt: number;
  showMatte: boolean;
  resetHistory: boolean;
  time: number;
  /** Soft portrait matte. Skip the hard contrast curve so hair stays. */
  softMatte: boolean;
  /** Edge time constant in seconds. Longer damps backlight shimmer. */
  edgeTau: number;
  /** Linear RGB multiplier shared by the plate and the desk. */
  grade: [number, number, number];
  exposure: number;
  keyLift: number;
  skinMix: number;
  colorStrength: number;
  /** Linear RGB of the window, already graded. A flat tint, not the plate image. */
  fill: [number, number, number];
  /** 1 draws the hands over the desk. 0 keeps the whole body behind it. */
  armReach: number;
  /** Far edge of the desk in screen space, y down. */
  deskEdge: number;
};

export type CompositeTiming = { cpuMs: number; gpuMs: number | null };

type Layer = {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
  single: boolean;
};

type Prog = { program: WebGLProgram; loc: Record<string, WebGLUniformLocation | null> };

const QUAD = new Float32Array([
  -1, -1, 0, 1,
  1, -1, 1, 1,
  -1, 1, 0, 0,
  -1, 1, 0, 0,
  1, -1, 1, 1,
  1, 1, 1, 0,
]);

export class WebGL2Compositor {
  readonly backend = "webgl2" as const;
  private grade: [number, number, number] = [1, 1, 1];
  private readonly gl: WebGL2RenderingContext;
  private readonly refine: Prog;
  private readonly temporal: Prog;
  private readonly shadow: Prog;
  private readonly blur: Prog;
  private readonly composite: Prog;
  private readonly plateProg: Prog;
  private readonly fgProg: Prog;
  private plateTex: WebGLTexture | null = null;
  private fgTex: WebGLTexture | null = null;
  private clearTex: WebGLTexture;
  private hasFg = false;
  private cameraTex: WebGLTexture | null = null;
  private camW = 0;
  private camH = 0;
  private matte: Layer | null = null;
  private refined: Layer | null = null;
  private smoothed: Layer | null = null;
  private history: Layer | null = null;
  private shadowA: Layer | null = null;
  private shadowB: Layer | null = null;
  private plateTmp: Layer | null = null;
  private plateBlur: Layer | null = null;
  private drawW = 0;
  private drawH = 0;
  private historyValid = false;
  private hasPlate = false;
  private deskEdge = 0.86;
  private deskNear = 0.91;
  private deskFace = 0.955;
  private horizon = 0.28;
  private keyDir: [number, number] = [0.2, -0.6];
  private wood: [number, number, number] = [0.42, 0.24, 0.11];
  private woodTex: WebGLTexture | null = null;
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private pendingQuery: WebGLQuery | null = null;
  private timerOpen = false;
  private lastGpuMs: number | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
    this.refine = this.link(REFINE_FRAG);
    this.temporal = this.link(TEMPORAL_FRAG);
    this.shadow = this.link(SHADOW_FRAG);
    this.blur = this.link(BLUR_FRAG);
    this.composite = this.link(COMPOSITE_FRAG);
    this.plateProg = this.link(PLATE_FRAG);
    this.fgProg = this.link(FG_FRAG);
    this.clearTex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.clearTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  uploadConfidence(pixels: Uint8Array, width: number, height: number): Matte {
    if (!this.matte || this.matte.w !== width || this.matte.h !== height) {
      if (this.matte) this.free(this.matte);
      this.matte = this.alloc(width, height, true);
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.matte.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    if (this.matte.single) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, pixels);
    } else {
      const rgba = new Uint8Array(width * height * 4);
      for (let i = 0; i < pixels.length; i++) {
        rgba[i * 4] = pixels[i] ?? 0;
        rgba[i * 4 + 3] = 255;
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    }
    return { kind: "webgl-texture", texture: this.matte.tex, width, height };
  }

  setPlate(bitmap: ImageBitmap): void {
    const gl = this.gl;
    if (!this.plateTex) this.plateTex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.plateTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    this.hasPlate = true;
    this.reblurPlate();
  }

  setWood(bitmap: ImageBitmap): void {
    const gl = this.gl;
    if (!this.woodTex) this.woodTex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.woodTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  }

  setForeground(bitmap: ImageBitmap | null): void {
    const gl = this.gl;
    if (!bitmap) {
      this.hasFg = false;
      return;
    }
    if (!this.fgTex) this.fgTex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.fgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    this.hasFg = true;
  }

  setGrade(grade: [number, number, number]): void {
    this.grade = grade;
  }

  setDeskFrame(variant: SetVariant, deskFar: number): void {
    const band = deskBand(deskFar);
    this.deskEdge = deskFar;
    this.deskNear = band.near;
    this.deskFace = band.face;
    this.horizon = horizonY(variant.pitchDeg, variant.fovDeg);
    this.keyDir = variant.keyDir;
    this.wood = variant.wood;
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    if (width === this.drawW && height === this.drawH && this.refined) return;
    this.drawW = width;
    this.drawH = height;
    this.canvas.width = width;
    this.canvas.height = height;
    this.historyValid = false;
    this.refined = this.replace(this.refined, width, height, true);
    this.smoothed = this.replace(this.smoothed, width, height, true);
    this.history = this.replace(this.history, width, height, true);
    const sw = Math.max(2, width >> 1);
    const sh = Math.max(2, height >> 1);
    this.shadowA = this.replace(this.shadowA, sw, sh, true);
    this.shadowB = this.replace(this.shadowB, sw, sh, true);
    this.plateTmp = this.replace(this.plateTmp, width, height, false);
    this.plateBlur = this.replace(this.plateBlur, width, height, false);
    if (this.hasPlate) this.reblurPlate();
  }

  drawPlate(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.drawW, this.drawH);
    gl.clearColor(0.07, 0.06, 0.05, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.hasPlate || !this.plateTex) return;
    gl.useProgram(this.plateProg.program);
    this.bind(0, this.plateTex);
    gl.uniform1i(this.plateProg.loc.u_plate ?? null, 0);
    gl.uniform3f(this.plateProg.loc.u_grade ?? null, this.grade[0], this.grade[1], this.grade[2]);
    this.attrib(this.plateProg.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (this.deskEdge < 1) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.fgProg.program);
      this.bind(0, this.woodTex ?? this.clearTex);
      this.bind(1, this.plateTex);
      gl.uniform1i(this.fgProg.loc.u_woodTex ?? null, 0);
      gl.uniform1i(this.fgProg.loc.u_plate ?? null, 1);
      gl.uniform3f(this.fgProg.loc.u_grade ?? null, this.grade[0], this.grade[1], this.grade[2]);
      gl.uniform3f(this.fgProg.loc.u_wood ?? null, this.wood[0], this.wood[1], this.wood[2]);
      gl.uniform2f(this.fgProg.loc.u_keyDir ?? null, this.keyDir[0], this.keyDir[1]);
      gl.uniform1f(this.fgProg.loc.u_deskEdge ?? null, this.deskEdge);
      gl.uniform1f(this.fgProg.loc.u_deskNear ?? null, this.deskNear);
      gl.uniform1f(this.fgProg.loc.u_deskFace ?? null, this.deskFace);
      gl.uniform1f(this.fgProg.loc.u_horizon ?? null, this.horizon);
      this.attrib(this.fgProg.program);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.BLEND);
    }
  }

  render(frame: CompositeFrame): CompositeTiming {
    const cpuStart = performance.now();
    this.pollTimer();
    this.uploadCamera(frame.camera);
    if (!this.refined || !this.smoothed || !this.history || !this.shadowA || !this.shadowB || !this.matte || !this.plateTex || !this.plateBlur || !this.cameraTex) {
      return { cpuMs: performance.now() - cpuStart, gpuMs: this.lastGpuMs };
    }
    const reset = frame.resetHistory || !this.historyValid;
    this.passRefine(frame);
    this.passTemporal(frame, reset);
    this.passShadow(frame);
    this.passComposite(frame);
    this.copyHistory();
    this.historyValid = true;
    this.endTimer();
    return { cpuMs: performance.now() - cpuStart, gpuMs: this.lastGpuMs };
  }

  private passRefine(frame: CompositeFrame): void {
    const gl = this.gl;
    const prog = this.refine;
    gl.useProgram(prog.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.refined!.fbo);
    gl.viewport(0, 0, this.drawW, this.drawH);
    this.bind(0, this.cameraTex!);
    this.bind(1, this.matte!.tex);
    gl.uniform1i(prog.loc.u_camera ?? null, 0);
    gl.uniform1i(prog.loc.u_matte ?? null, 1);
    gl.uniform2f(prog.loc.u_camTexel ?? null, 1 / this.camW, 1 / this.camH);
    gl.uniform2f(prog.loc.u_matteTexel ?? null, 1 / this.matte!.w, 1 / this.matte!.h);
    this.placementUniforms(prog, frame);
    gl.uniform1i(prog.loc.u_radius ?? null, frame.features.guided ? frame.radius : 0);
    gl.uniform1f(prog.loc.u_soft ?? null, frame.softMatte ? 1 : 0);
    this.attrib(prog.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private passTemporal(frame: CompositeFrame, reset: boolean): void {
    const gl = this.gl;
    const prog = this.temporal;
    gl.useProgram(prog.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smoothed!.fbo);
    gl.viewport(0, 0, this.drawW, this.drawH);
    this.bind(0, this.refined!.tex);
    this.bind(1, this.history!.tex);
    gl.uniform1i(prog.loc.u_curr ?? null, 0);
    gl.uniform1i(prog.loc.u_hist ?? null, 1);
    gl.uniform2f(prog.loc.u_texel ?? null, 1 / this.drawW, 1 / this.drawH);
    gl.uniform1f(prog.loc.u_dt ?? null, frame.dt);
    gl.uniform1f(prog.loc.u_temporal ?? null, frame.features.temporal ? 1 : 0);
    gl.uniform1f(prog.loc.u_edgeTau ?? null, frame.edgeTau);
    gl.uniform1f(prog.loc.u_reset ?? null, reset ? 1 : 0);
    this.attrib(prog.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private passShadow(frame: CompositeFrame): void {
    const gl = this.gl;
    const prog = this.shadow;
    const sw = this.shadowA!.w;
    const sh = this.shadowA!.h;
    gl.useProgram(prog.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowA!.fbo);
    gl.viewport(0, 0, sw, sh);
    this.bind(0, this.smoothed!.tex);
    gl.uniform1i(prog.loc.u_alpha ?? null, 0);
    gl.uniform2f(prog.loc.u_shift ?? null, frame.variant.shadowShift[0], frame.variant.shadowShift[1]);
    gl.uniform1f(prog.loc.u_floorY ?? null, frame.variant.floorY);
    gl.uniform1f(prog.loc.u_squash ?? null, frame.variant.squash);
    this.attrib(prog.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const passes = Math.max(1, frame.shadowPasses);
    let src = this.shadowA!;
    let dst = this.shadowB!;
    for (let i = 0; i < passes; i++) {
      this.blurPass(src.tex, dst, true, true);
      this.blurPass(dst.tex, src, false, true);
    }
  }

  private passComposite(frame: CompositeFrame): void {
    const gl = this.gl;
    this.beginTimer();
    const prog = this.composite;
    gl.useProgram(prog.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.drawW, this.drawH);
    this.bind(0, this.cameraTex!);
    this.bind(1, this.smoothed!.tex);
    this.bind(2, this.plateTex!);
    this.bind(3, this.plateBlur!.tex);
    this.bind(4, this.shadowA!.tex);
    this.bind(5, this.woodTex ?? this.clearTex);
    gl.uniform1i(prog.loc.u_camera ?? null, 0);
    gl.uniform1i(prog.loc.u_alpha ?? null, 1);
    gl.uniform1i(prog.loc.u_plate ?? null, 2);
    gl.uniform1i(prog.loc.u_plateBlur ?? null, 3);
    gl.uniform1i(prog.loc.u_shadow ?? null, 4);
    gl.uniform1i(prog.loc.u_woodTex ?? null, 5);
    this.placementUniforms(prog, frame);
    gl.uniform2f(prog.loc.u_texel ?? null, 1 / this.drawW, 1 / this.drawH);
    gl.uniform2f(prog.loc.u_camTexel ?? null, 1 / this.camW, 1 / this.camH);
    gl.uniform2f(prog.loc.u_keyDir ?? null, frame.variant.keyDir[0], frame.variant.keyDir[1]);
    gl.uniform3f(prog.loc.u_rimColor ?? null, frame.variant.rimSrgb[0], frame.variant.rimSrgb[1], frame.variant.rimSrgb[2]);
    gl.uniform3f(prog.loc.u_labScale ?? null, frame.labScale[0], frame.labScale[1], frame.labScale[2]);
    gl.uniform3f(prog.loc.u_labShift ?? null, frame.labShift[0], frame.labShift[1], frame.labShift[2]);
    const on = frame.features;
    this.grade = frame.grade;
    gl.uniform1f(prog.loc.u_defringe ?? null, on.defringe ? 1 : 0);
    gl.uniform1f(prog.loc.u_colorStrength ?? null, on.color ? frame.colorStrength : 0);
    gl.uniform3f(prog.loc.u_grade ?? null, frame.grade[0], frame.grade[1], frame.grade[2]);
    gl.uniform1f(prog.loc.u_exposure ?? null, frame.exposure);
    gl.uniform1f(prog.loc.u_keyLift ?? null, on.rim || on.color ? frame.keyLift : 0);
    gl.uniform3f(prog.loc.u_fill ?? null, frame.fill[0], frame.fill[1], frame.fill[2]);
    gl.uniform1f(prog.loc.u_deskNear ?? null, this.deskNear);
    gl.uniform1f(prog.loc.u_deskFace ?? null, this.deskFace);
    gl.uniform1f(prog.loc.u_horizon ?? null, this.horizon);
    gl.uniform3f(prog.loc.u_wood ?? null, this.wood[0], this.wood[1], this.wood[2]);
    gl.uniform1f(prog.loc.u_armReach ?? null, frame.armReach);
    gl.uniform1f(prog.loc.u_skinMix ?? null, frame.skinMix);
    gl.uniform1f(prog.loc.u_wrapStrength ?? null, on.wrap ? LOOK.wrapStrength : 0);
    gl.uniform1f(prog.loc.u_rimStrength ?? null, on.rim ? LOOK.rimStrength : 0);
    gl.uniform1f(prog.loc.u_shadowStrength ?? null, on.shadow ? LOOK.shadowStrength : 0);
    gl.uniform1f(prog.loc.u_contactStrength ?? null, on.shadow ? LOOK.contactStrength : 0);
    gl.uniform1f(prog.loc.u_defocus ?? null, on.defocus ? frame.defocus : 0);
    gl.uniform1f(prog.loc.u_fgGrain ?? null, frame.grainFg);
    gl.uniform1f(prog.loc.u_plateGrain ?? null, frame.grainPlate);
    gl.uniform1f(prog.loc.u_grainOn ?? null, on.grain ? 1 : 0);
    gl.uniform1f(prog.loc.u_matteView ?? null, frame.showMatte ? 1 : 0);
    gl.uniform1f(prog.loc.u_time ?? null, frame.time);
    gl.uniform1f(prog.loc.u_furniture ?? null, frame.features.furniture && this.hasFg ? 1 : 0);
    gl.uniform1f(prog.loc.u_deskEdge ?? null, frame.deskEdge);
    this.attrib(prog.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private placementUniforms(prog: Prog, frame: CompositeFrame): void {
    const gl = this.gl;
    const p = frame.placement;
    gl.uniform2f(prog.loc.u_anchor ?? null, p.anchorX, p.anchorY);
    gl.uniform2f(prog.loc.u_target ?? null, p.targetX, p.targetY);
    gl.uniform1f(prog.loc.u_scale ?? null, p.scale);
    gl.uniform1f(prog.loc.u_perspective ?? null, p.perspective);
    gl.uniform1f(prog.loc.u_cameraMatch ?? null, frame.features.camera ? 1 : 0);
  }

  private reblurPlate(): void {
    if (!this.plateTex || !this.plateTmp || !this.plateBlur) return;
    this.blurPass(this.plateTex, this.plateTmp, true, false);
    this.blurPass(this.plateTmp.tex, this.plateBlur, false, false);
    for (let i = 0; i < 2; i++) {
      this.blurPass(this.plateBlur.tex, this.plateTmp, true, false);
      this.blurPass(this.plateTmp.tex, this.plateBlur, false, false);
    }
  }

  private blurPass(src: WebGLTexture, dst: Layer, horizontal: boolean, alphaOnly: boolean): void {
    const gl = this.gl;
    const tex = src;
    const prog = this.blur;
    gl.useProgram(prog.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    this.bind(0, tex);
    gl.uniform1i(prog.loc.u_src ?? null, 0);
    const tx = 1 / dst.w;
    const ty = 1 / dst.h;
    gl.uniform2f(prog.loc.u_dir ?? null, horizontal ? tx : 0, horizontal ? 0 : ty);
    gl.uniform1f(prog.loc.u_alphaOnly ?? null, alphaOnly ? 1 : 0);
    this.attrib(prog.program);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private copyHistory(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.smoothed!.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.history!.fbo);
    gl.blitFramebuffer(0, 0, this.drawW, this.drawH, 0, 0, this.drawW, this.drawH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private uploadCamera(bitmap: ImageBitmap): void {
    const gl = this.gl;
    if (!this.cameraTex) this.cameraTex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.cameraTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    this.camW = bitmap.width;
    this.camH = bitmap.height;
  }

  private beginTimer(): void {
    const gl = this.gl;
    if (!this.timer || this.pendingQuery) return;
    const query = gl.createQuery();
    if (!query) return;
    this.pendingQuery = query;
    this.timerOpen = true;
    gl.beginQuery(this.timer.TIME_ELAPSED_EXT, query);
  }

  private endTimer(): void {
    if (!this.timer || !this.timerOpen) return;
    this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this.timerOpen = false;
  }

  private pollTimer(): void {
    const gl = this.gl;
    const query = this.pendingQuery;
    if (!this.timer || !query) return;
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    const disjoint = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
    if (!disjoint) {
      const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
      this.lastGpuMs = ns / 1e6;
    }
    gl.deleteQuery(query);
    this.pendingQuery = null;
  }

  private bind(unit: number, tex: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  private attrib(program: WebGLProgram): void {
    const gl = this.gl;
    const pos = gl.getAttribLocation(program, "a_pos");
    const uv = gl.getAttribLocation(program, "a_uv");
    gl.enableVertexAttribArray(pos);
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 16, 8);
  }

  private link(frag: string): Prog {
    const gl = this.gl;
    const vs = this.shader(gl.VERTEX_SHADER, VERT);
    const fs = this.shader(gl.FRAGMENT_SHADER, frag);
    const program = gl.createProgram();
    if (!program) throw new Error("Could not create a WebGL program");
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, "a_pos");
    gl.bindAttribLocation(program, 1, "a_uv");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Shader link failed");
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    const loc: Record<string, WebGLUniformLocation | null> = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const name = info.name.replace(/\[0\]$/, "");
      loc[name] = gl.getUniformLocation(program, info.name);
    }
    return { program, loc };
  }

  private shader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error("Could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || "Shader compile failed";
      gl.deleteShader(shader);
      throw new Error(log);
    }
    return shader;
  }

  private emptyTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error("Could not create a texture");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private alloc(w: number, h: number, single: boolean): Layer {
    const gl = this.gl;
    const tex = this.emptyTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internal = single ? gl.R8 : gl.RGBA8;
    const format = single ? gl.RED : gl.RGBA;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer();
    if (!fbo) throw new Error("Could not create a framebuffer");
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok && single) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      return this.alloc(w, h, false);
    }
    if (!ok) throw new Error("Framebuffer incomplete");
    return { tex, fbo, w, h, single };
  }

  private replace(prev: Layer | null, w: number, h: number, single: boolean): Layer {
    if (prev) this.free(prev);
    return this.alloc(w, h, single);
  }

  private free(layer: Layer): void {
    this.gl.deleteTexture(layer.tex);
    this.gl.deleteFramebuffer(layer.fbo);
  }
}
