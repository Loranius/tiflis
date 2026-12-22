import { useEffect, useRef } from 'react';

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';

/* Two layers of warped noise read as folds of dark silk. The gold is capped at
   18% over the ground, so every text on it keeps 4.5:1. */
const FRAGMENT = `precision mediump float;
uniform vec2 r;uniform float t;
float h(vec2 p){p=fract(p*vec2(.1031,.103));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return n(p)*.6+n(p*2.1+7.)*.28+n(p*4.3+3.)*.12;}
void main(){
vec2 u=gl_FragCoord.xy/r.y*vec2(2.2,3.2);
vec2 w=vec2(fbm(u+t*.05),fbm(u+vec2(5.2,1.3)-t*.04));
float f=fbm(u+w*2.4+vec2(t*.03,0.));
float fold=pow(1.-abs(f*2.-1.),5.);
vec3 g=vec3(.086,.082,.078),a=vec3(.82,.706,.42);
gl_FragColor=vec4(mix(g,a,.18*clamp(fold*.85+f*f*.4,0.,1.)),1.);}`;

const FRAME_MS = 1000 / 30;

function weakDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.deviceMemory ?? 8) <= 2 || nav.connection?.saveData === true;
}

/**
 * Dark gold flowing slowly behind the login logo (owner's exception to the
 * No Loop Rule, this screen only). Raw WebGL at half resolution and 30 fps.
 * Under «reduce motion» or on a weak phone it draws one still frame; without
 * WebGL the CSS gradient under the canvas stays.
 */
export function GoldFlow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
    if (!canvas || !gl) return;

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const point = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(point);
    gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
    const size = gl.getUniformLocation(program, 'r');
    const time = gl.getUniformLocation(program, 't');

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let still = weakDevice();
    let frame = 0;
    let last = 0;
    let clock = 20;
    let slow = 0;

    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, clock);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const passed = now - last;
      if (passed < FRAME_MS - 2) return;
      last = now;
      // Too heavy for this phone (under ~15 fps for two seconds): freeze.
      slow = passed > 66 ? slow + 1 : 0;
      if (slow > 30) {
        still = true;
        cancelAnimationFrame(frame);
        return;
      }
      clock += Math.min(passed, 100) / 1000;
      draw();
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (still || motion.matches || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const resize = new ResizeObserver(() => {
      canvas.width = Math.max(1, Math.round(canvas.clientWidth / 2));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight / 2));
      draw();
    });
    const lost = () => {
      still = true;
      cancelAnimationFrame(frame);
      canvas.hidden = true;
    };

    resize.observe(canvas);
    canvas.addEventListener('webglcontextlost', lost);
    document.addEventListener('visibilitychange', run);
    motion.addEventListener('change', run);
    run();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      document.removeEventListener('visibilitychange', run);
      motion.removeEventListener('change', run);
    };
  }, []);

  return <div className="auth3-flow" aria-hidden="true"><canvas ref={ref} /></div>;
}
