/** Paints the sky, its glow and slow clouds with WebGL. Without WebGL the page keeps its plain gradient. */

import type { Rgb, Stops } from "../shared/sky.ts";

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

const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
const FRAGMENT = `precision highp float;uniform vec2 R,Q;uniform vec3 C[5];uniform float P[5];uniform vec3 G,L,B;uniform float I,H,T,W;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+17.1;a*=.5;}return s;}
void main(){vec2 p=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y);float v=p.y/R.y;vec3 c=C[0];
for(int i=1;i<5;i++)c=mix(c,C[i],smoothstep(P[i-1],P[i],v));
vec2 q=vec2(p.x/R.y*1.15+T,v*5.2);float a=f(q),b=f(q+vec2((Q.x-p.x)/R.y*.18,.32));
float m=smoothstep(.47,.78,a)*smoothstep(P[1],P[1]+(1.-P[1])*.45,v)*W;
c=mix(c,mix(B,L,smoothstep(-.12,.2,a-b+.06)),m*.72);
vec2 z=(p-Q)/R.y;float d=length(z);
float g=I*(.55*exp(-d*9.)+.42*exp(-d*3.4)*smoothstep(P[1]-.1,P[1]+.25,v))+H*exp(-abs(z.x)*1.7)*exp(-(1.-v)*5.5);
c=1.-(1.-c)*(1.-G*clamp(g,0.,1.));
c+=(h(p+fract(T))-.5)/160.;gl_FragColor=vec4(c,1.);}`;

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
    // There and back again, because the shader's sums lose their detail far from zero: after a month of drifting
    // one way the clouds on a TV would be a flat stripe.
    gl.uniform1f(at.T, Math.abs((this.drift % 600) - 300));
    gl.uniform1f(at.W, f.cloud);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
