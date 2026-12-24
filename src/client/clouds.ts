/** Paints the sky, its glow and slow clouds with WebGL. Without WebGL the page keeps its plain gradient. */

import type { Rgb, Stops } from "../shared/sky.ts";
import { dice } from "./town.ts";

export interface SkyFrame {
  stops: Stops;
  /** Where each stop sits, 0 at the top and 1 at the horizon. */
  at: number[];
  /** The sun, in CSS pixels. */
  x: number;
  y: number;
  glow: Rgb;
  /** Brightness of the sun's glow, of the band along the horizon, and of the clouds. */
  sun: number;
  horizon: number;
  cloud: number;
  lit: Rgb;
  shade: Rgb;
}

/** How many cells the clouds' grid has each way before it repeats. */
const CELLS = 256;

/**
 * The chance the clouds are made of: a number on every corner of a grid, blended in between. For each cell, its four
 * corners. The shader must look these up and never work them out itself. Graphics chips round differently, some even
 * between one cell and the next, and then the two cells don't meet and a straight edge drifts across the sky.
 */
export function corners(): Uint8Array {
  // These numbers put some clouds over every screen as the page opens. Others can leave a wide one almost bare.
  const roll = dice(1164), at = Uint8Array.from({ length: CELLS * CELLS }, () => Math.floor(roll() * 256));
  const cells = new Uint8Array(CELLS * CELLS * 4);
  for (let y = 0, i = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const right = (x + 1) % CELLS, below = ((y + 1) % CELLS) * CELLS;
      for (const corner of [y * CELLS + x, y * CELLS + right, below + x, below + right]) cells[i++] = at[corner]!;
    }
  }
  return cells;
}

const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAGMENT = `precision highp float;uniform vec2 R,Q;uniform vec3 C[5];uniform float P[5];uniform vec3 G,L,B;uniform float I,H,T,W;uniform sampler2D N;
vec4 h(vec2 i){return texture2D(N,fract((i+.5)/${CELLS}.));}
float n(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);vec4 c=h(i);return mix(mix(c.r,c.g,f.x),mix(c.b,c.a,f.x),f.y);}
float f(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+17.1;a*=.5;}return s;}
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);float v=p.y/R.y;vec3 c=C[0];
for(int i=1;i<5;i++)c=mix(c,C[i],smoothstep(P[i-1],P[i],v));
vec2 q=vec2(p.x/R.y*1.15+T,v*5.2);float a=f(q),b=f(q+vec2((Q.x-p.x)/R.y*.18,.32));
vec2 z=(p-Q)/R.y;float d=length(z);
float m=smoothstep(.47,.78,a)*smoothstep(P[1],P[1]+(1.-P[1])*.45,v)*W*mix(1.,smoothstep(.03,.3,d),min(1.,I*2.));
c=mix(c,mix(B,L,smoothstep(-.12,.2,a-b+.06)),m*.72);
float g=I*(.3*exp(-d*9.)+.36*exp(-d*3.4)*smoothstep(P[1]-.1,P[1]+.25,v))+H*exp(-abs(z.x)*1.7)*exp(-(1.-v)*5.5);
c=1.-(1.-c)*(1.-G*clamp(g,0.,1.));
c+=(h(floor(p)).r-.5)/160.;gl_FragColor=vec4(c,1.);}`;

const NAMES = ["R", "Q", "C", "P", "G", "L", "B", "I", "H", "T", "W"] as const;

export class Clouds {
  private gl: WebGLRenderingContext | null = null;
  private at = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  private size = [0, 0];
  private drift = 3.7;
  /** What was painted last, to paint again when a lost context comes back. */
  private last: [f: SkyFrame, width: number, height: number] | null = null;

  private canvas: HTMLCanvasElement;
  /** The most pixels to paint across. */
  private widest: number;

  constructor(canvas: HTMLCanvasElement, widest: number) {
    this.canvas = canvas;
    this.widest = widest;
    // A TV can lose its graphics memory after days of running. The gradient behind takes over until it is back.
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.gl = null;
      canvas.style.visibility = "hidden";
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.start();
      if (this.last) this.paint(...this.last);
    });
    this.start();
  }

  private start(): void {
    this.size = [0, 0];
    try {
      const gl = this.canvas.getContext("webgl", { alpha: false, antialias: false });
      if (!gl) throw new Error("no WebGL");
      const program = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(type)!;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "the sky shader did not link");
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(program, "a");
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CELLS, CELLS, 0, gl.RGBA, gl.UNSIGNED_BYTE, corners());
      // The numbers as they are: the shader does the blending.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      for (const name of NAMES) this.at[name] = gl.getUniformLocation(program, name);
      this.gl = gl;
      this.canvas.style.visibility = "";
    } catch {
      this.gl = null;
      this.canvas.style.visibility = "hidden";
    }
  }

  move(seconds: number): void {
    this.drift += seconds * 0.006;
  }

  paint(f: SkyFrame, width: number, height: number): void {
    this.last = [f, width, height];
    const { gl, at } = this;
    if (!gl || !height) return;
    const k = Math.min(1, this.widest / width), w = Math.max(2, Math.round(width * k)), h = Math.max(2, Math.round(height * k));
    if (this.size[0] !== w || this.size[1] !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.size = [w, h];
      gl.viewport(0, 0, w, h);
    }
    const unit = (c: Rgb): number[] => c.map((v) => v / 255);
    const flat: number[] = [];
    for (const c of f.stops) flat.push(...unit(c));
    gl.uniform2f(at.R, w, h);
    gl.uniform2f(at.Q, f.x * k, f.y * k);
    gl.uniform3fv(at.C, flat);
    gl.uniform1fv(at.P, f.at);
    gl.uniform3fv(at.G, unit(f.glow));
    gl.uniform3fv(at.L, unit(f.lit));
    gl.uniform3fv(at.B, unit(f.shade));
    gl.uniform1f(at.I, f.sun);
    gl.uniform1f(at.H, f.horizon);
    // There and back again, because the shader's sums lose their detail far from zero, and a TV drifts for months.
    gl.uniform1f(at.T, Math.abs((this.drift % 600) - 300));
    gl.uniform1f(at.W, f.cloud);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
