import {
  MAX_STARS,
  NEWTON_FRAGMENT_SHADER,
  NEWTON_VERTEX_SHADER,
  canvasDpr,
  newtonHoldUniforms,
  starsToComplex,
} from './newtonFractal';

export interface NewtonFractalDrawInput {
  stars: readonly { x: number; y: number }[];
  width: number;
  height: number;
  holdProgress: number;
  inversion: number;
  stillnessPaused: boolean;
  timeSec: number;
  gold: readonly [number, number, number];
  goldHi: readonly [number, number, number];
  blueDeep: readonly [number, number, number];
  blueMid: readonly [number, number, number];
  blueHi: readonly [number, number, number];
}

export interface NewtonFractalRenderer {
  draw(input: NewtonFractalDrawInput): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
  readonly fallback: boolean;
}

interface GpuState {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
  buffer: WebGLBuffer;
  aPos: number;
  loc: {
    stars: WebGLUniformLocation | null;
    count: WebGLUniformLocation | null;
    hold: WebGLUniformLocation | null;
    inversion: WebGLUniformLocation | null;
    stillness: WebGLUniformLocation | null;
    time: WebGLUniformLocation | null;
    aspect: WebGLUniformLocation | null;
    relax: WebGLUniformLocation | null;
    gold: WebGLUniformLocation | null;
    goldHi: WebGLUniformLocation | null;
    blueDeep: WebGLUniformLocation | null;
    blueMid: WebGLUniformLocation | null;
    blueHi: WebGLUniformLocation | null;
  };
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function sizeCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): number {
  const scale = canvasDpr(dpr);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  return scale;
}

function drawFallback(ctx: CanvasRenderingContext2D, input: NewtonFractalDrawInput): void {
  ctx.clearRect(0, 0, input.width, input.height);
  if (input.holdProgress <= 0.001 || input.stars.length === 0) return;
  const uniforms = newtonHoldUniforms(input.holdProgress, input.inversion, input.stillnessPaused);
  const rgb = input.inversion > 0.5 ? input.blueMid : input.gold;
  ctx.save();
  for (const star of input.stars) {
    const radius = 10 + uniforms.holdProgress * 28;
    const gradient = ctx.createRadialGradient(star.x, star.y, 0, star.x, star.y, radius);
    gradient.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${0.28 * uniforms.ridgeGain})`);
    gradient.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(star.x, star.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function createFallbackRenderer(canvas: HTMLCanvasElement): NewtonFractalRenderer {
  const ctx = canvas.getContext('2d');
  return {
    fallback: true,
    resize(width, height, dpr) {
      const scale = sizeCanvas(canvas, width, height, dpr);
      ctx?.setTransform(scale, 0, 0, scale, 0, 0);
    },
    draw(input) {
      if (ctx) drawFallback(ctx, input);
    },
    dispose() {
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

function initGpu(gl: WebGLRenderingContext): GpuState | null {
  const vs = compile(gl, gl.VERTEX_SHADER, NEWTON_VERTEX_SHADER);
  const fs = compile(gl, gl.FRAGMENT_SHADER, NEWTON_FRAGMENT_SHADER);
  const program = vs && fs ? gl.createProgram() : null;
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return {
    program,
    vs,
    fs,
    buffer,
    aPos: gl.getAttribLocation(program, 'aPos'),
    loc: {
      stars: gl.getUniformLocation(program, 'uStars'),
      count: gl.getUniformLocation(program, 'uStarCount'),
      hold: gl.getUniformLocation(program, 'uHoldProgress'),
      inversion: gl.getUniformLocation(program, 'uInversion'),
      stillness: gl.getUniformLocation(program, 'uStillness'),
      time: gl.getUniformLocation(program, 'uTime'),
      aspect: gl.getUniformLocation(program, 'uAspect'),
      relax: gl.getUniformLocation(program, 'uRelax'),
      gold: gl.getUniformLocation(program, 'uGold'),
      goldHi: gl.getUniformLocation(program, 'uGoldHi'),
      blueDeep: gl.getUniformLocation(program, 'uBlueDeep'),
      blueMid: gl.getUniformLocation(program, 'uBlueMid'),
      blueHi: gl.getUniformLocation(program, 'uBlueHi'),
    },
  };
}

function releaseGpu(gl: WebGLRenderingContext, gpu: GpuState | null): void {
  if (!gpu) return;
  gl.deleteProgram(gpu.program);
  gl.deleteShader(gpu.vs);
  gl.deleteShader(gpu.fs);
  gl.deleteBuffer(gpu.buffer);
}

export function createNewtonFractalRenderer(canvas: HTMLCanvasElement): NewtonFractalRenderer {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
  });

  if (!gl) return createFallbackRenderer(canvas);

  let gpu = initGpu(gl);
  if (!gpu) return createFallbackRenderer(canvas);

  let lost = false;
  const starBuf = new Float32Array(MAX_STARS * 2);

  const onLost = (ev: Event) => {
    ev.preventDefault();
    lost = true;
    gpu = null;
  };
  const onRestored = () => {
    gpu = initGpu(gl);
    lost = gpu === null;
    if (gpu) gl.viewport(0, 0, canvas.width, canvas.height);
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    fallback: false,
    resize(width, height, dpr) {
      sizeCanvas(canvas, width, height, dpr);
      if (!lost) gl.viewport(0, 0, canvas.width, canvas.height);
    },
    draw(input) {
      if (lost || !gpu) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (input.holdProgress <= 0.001) return;
      const uniforms = newtonHoldUniforms(input.holdProgress, input.inversion, input.stillnessPaused);
      const roots = starsToComplex(input.stars, input.width, input.height);
      starBuf.fill(0);
      for (let i = 0; i < roots.length; i++) {
        starBuf[i * 2] = roots[i].re;
        starBuf[i * 2 + 1] = roots[i].im;
      }
      gl.useProgram(gpu.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpu.buffer);
      gl.enableVertexAttribArray(gpu.aPos);
      gl.vertexAttribPointer(gpu.aPos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2fv(gpu.loc.stars, starBuf);
      gl.uniform1i(gpu.loc.count, roots.length);
      gl.uniform1f(gpu.loc.hold, uniforms.holdProgress);
      gl.uniform1f(gpu.loc.inversion, uniforms.inversion);
      gl.uniform1f(gpu.loc.stillness, uniforms.stillnessDamp);
      gl.uniform1f(gpu.loc.time, input.timeSec);
      gl.uniform1f(gpu.loc.aspect, input.width / Math.max(1, input.height));
      const relax = 0.95 + 0.1 * (0.5 + 0.5 * Math.sin(input.timeSec * 0.35)) * uniforms.holdProgress;
      gl.uniform1f(gpu.loc.relax, relax);
      gl.uniform3f(gpu.loc.gold, input.gold[0] / 255, input.gold[1] / 255, input.gold[2] / 255);
      gl.uniform3f(gpu.loc.goldHi, input.goldHi[0] / 255, input.goldHi[1] / 255, input.goldHi[2] / 255);
      gl.uniform3f(gpu.loc.blueDeep, input.blueDeep[0] / 255, input.blueDeep[1] / 255, input.blueDeep[2] / 255);
      gl.uniform3f(gpu.loc.blueMid, input.blueMid[0] / 255, input.blueMid[1] / 255, input.blueMid[2] / 255);
      gl.uniform3f(gpu.loc.blueHi, input.blueHi[0] / 255, input.blueHi[1] / 255, input.blueHi[2] / 255);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      releaseGpu(gl, gpu);
      gpu = null;
      const lose = gl.getExtension('WEBGL_lose_context');
      lose?.loseContext();
    },
  };
}
