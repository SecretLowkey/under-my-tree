// The world at Christmas: the Earth under tonight's real sun, every tree whose owner put it on the map
// glowing where it was planted (city level). Drawn from coastlines and noise; no satellite pictures.

import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CanvasTexture, LinearFilter, Mesh, PerspectiveCamera,
  Points, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';

const D2R = Math.PI / 180;
export const toVec = (lat: number, lon: number, r = 1) =>
  new Vector3(Math.cos(lat * D2R) * Math.sin(lon * D2R), Math.sin(lat * D2R), Math.cos(lat * D2R) * Math.cos(lon * D2R)).multiplyScalar(r);

/** where the sun is overhead right now */
function subsolar(date = new Date()) {
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const g = (357.529 + 0.98560028 * d) * D2R, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 0.00000036 * d) * D2R;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / D2R;
  const eqt = ((q - ra + 540) % 360) - 180;
  const utcH = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  return { lat: dec, lon: -(utcH - 12) * 15 - eqt };
}

const noise = /* glsl */ `
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1,0,0)), f.x), mix(h13(i + vec3(0,1,0)), h13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h13(i + vec3(0,0,1)), h13(i + vec3(1,0,1)), f.x), mix(h13(i + vec3(0,1,1)), h13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p, int oct){ float a = .5, s = 0.; for (int i = 0; i < 5; i++){ if (i >= oct) break; s += a * n3(p); p = p * 2.03 + 11.7; a *= .5; } return s; }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec4 toneOut(vec3 c, float a){ return vec4(pow(aces(c * 1.15), vec3(1. / 2.2)), a); }
`;

const earthVert = /* glsl */ `
varying vec3 vObj; varying vec3 vN; varying vec3 vPos;
void main(){
  vObj = normalize(position); vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.); vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const earthFrag = /* glsl */ `
uniform sampler2D uLand; uniform vec3 uSun; uniform vec3 uCam; uniform float uTime;
varying vec3 vObj; varying vec3 vN; varying vec3 vPos;
${noise}
#define PI 3.14159265
void main(){
  vec3 p = normalize(vObj);
  float lat = asin(clamp(p.y, -1., 1.)), lon = atan(p.x, p.z);
  vec4 L = texture2D(uLand, vec2((lon + PI) / (2. * PI), (lat + PI * .5) / PI)); // r land, g coast, b inland
  float latD = lat * 180. / PI, alat = abs(latD);
  vec3 N = normalize(vN), V = normalize(uCam - vPos), S = normalize(uSun);
  float n1 = fbm(p * 5., 4), n2 = fbm(p * 22. + 3., 3), n3v = fbm(p * 70., 2);

  // December: the north is under snow, the south is green and dry
  float arid = exp(-pow((alat - 24.) / 10., 2.)) * smoothstep(.25, .7, n1 + L.b * .45);
  vec3 forest = vec3(.07, .12, .06), grass = vec3(.2, .25, .11), desert = vec3(.55, .44, .3);
  vec3 land = mix(mix(grass, forest, smoothstep(.35, .65, n2)), desert, arid);
  land *= .82 + .3 * n3v;
  float snowLine = 42. + 10. * (n1 - .5) + 6. * L.g;            // lower inland, higher on the coasts
  float snow = smoothstep(snowLine, snowLine + 7., latD) + smoothstep(-62., -67., latD);
  snow = max(snow, smoothstep(.64, .74, n2) * step(30., latD) * .7);  // mountains
  land = mix(land, vec3(.86, .9, .96), clamp(snow, 0., 1.));
  vec3 sea = mix(vec3(.008, .028, .07), vec3(.03, .11, .15), smoothstep(0., .9, L.g) * (1. - L.r)) * (.9 + .2 * n2);
  float ice = smoothstep(74., 80., alat) * smoothstep(.3, .6, n1 + .2);
  sea = mix(sea, vec3(.7, .78, .86), ice);
  float isLand = smoothstep(.35, .65, L.r);
  vec3 alb = mix(sea, land, isLand);

  float ndl = dot(N, S);
  float day = smoothstep(-.08, .2, ndl);
  float wrap = max(0., (ndl + .12) / 1.12);
  vec3 sunCol = mix(vec3(1., .55, .3), vec3(1., .96, .9), smoothstep(0., .35, ndl));
  vec3 col = alb * sunCol * wrap * 2.4;
  // moonlight: the night side is never black, snow glows blue
  col += alb * vec3(.05, .075, .12) * (1. - day) * (1. + snow * 1.5);
  vec3 H = normalize(S + V);
  col += vec3(1., .9, .75) * pow(max(dot(N, H), 0.), 90.) * (1. - isLand) * day * .7;

  // town lights on the night side, warm like strings of bulbs
  float night = smoothstep(.06, -.18, ndl);
  vec2 g = vec2(lon * 180. / PI + 180., latD + 90.) * 2.6;
  vec2 cell = floor(g), f = fract(g) - .5;
  float metro = smoothstep(.5, .78, fbm(p * 9. + 17., 4));
  float region = smoothstep(.38, .62, fbm(p * 2.6 + 5., 3));
  float density = clamp(isLand * (1. - arid * .9) * region * (.15 + 1.1 * L.g + .25 * (1. - L.b)) * (.35 + 2.2 * metro), 0., 1.);
  float town = step(1. - density * .7, h12(cell)) * smoothstep(.32, 0., length(f));
  float twinkle = .8 + .2 * sin(uTime * 2. + h12(cell + 3.) * 40.);
  col += vec3(1., .62, .3) * (town * 1.2 + density * metro * .3) * night * 1.4 * twinkle;

  float limb = pow(1. - max(dot(N, V), 0.), 3.);
  col = mix(col, vec3(.3, .55, 1.) * (day * .9 + .08), limb * .55);
  gl_FragColor = toneOut(col, 1.);
}`;

const atmoVert = /* glsl */ `varying vec3 vPos; void main(){ vec4 wp = modelMatrix * vec4(position, 1.); vPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const atmoFrag = /* glsl */ `
uniform vec3 uSun; uniform vec3 uCam; varying vec3 vPos;
${noise}
void main(){
  vec3 dir = normalize(vPos - uCam);
  vec3 closest = uCam + dir * dot(-uCam, dir);
  float d = length(closest);
  float h = clamp((d - 1.) / .1, 0., 1.);
  float glow = pow(1. - h, 3.2) * step(1., d);
  float ndl = dot(normalize(closest), normalize(uSun));
  float day = smoothstep(-.3, .25, ndl);
  vec3 col = mix(vec3(.35, .55, 1.), vec3(1., .5, .25), smoothstep(.25, -.1, ndl) * smoothstep(-.35, -.05, ndl));
  gl_FragColor = toneOut(col * glow * (day * 1.5 + .12), glow * (day * .9 + .15));
}`;

const starVert = /* glsl */ `
attribute float aSize; attribute float aSeed; uniform float uTime; uniform float uPx; varying float vA;
void main(){ vA = .55 + .45 * sin(uTime * (.6 + aSeed) + aSeed * 40.); gl_PointSize = aSize * uPx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const starFrag = /* glsl */ `varying float vA; void main(){ float a = smoothstep(.5, 0., length(gl_PointCoord - .5)); gl_FragColor = vec4(vec3(.85, .9, 1.) * a * vA, a * vA); }`;

// one little lit tree per pin: a green cone with a gold tip and a halo, bigger with more gifts
const treeVert = /* glsl */ `
attribute float aSize; attribute float aSeed; attribute float aHot; attribute float aGive;
uniform float uTime; uniform float uPx; uniform vec3 uCam; uniform float uDist;
varying float vA; varying float vHot; varying float vSeed; varying float vGive;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.);
  float facing = dot(normalize(wp.xyz), normalize(uCam - wp.xyz));
  vA = smoothstep(-.02, .22, facing); vHot = aHot; vSeed = aSeed; vGive = aGive;
  vec4 mv = viewMatrix * wp;
  float zoom = clamp(3.1 / uDist, .8, 2.2);
  gl_PointSize = aSize * uPx * zoom * (1. + aHot * .5);
  gl_Position = projectionMatrix * mv;
}`;
const treeFrag = /* glsl */ `
uniform float uTime; varying float vA; varying float vHot; varying float vSeed; varying float vGive;
void main(){
  vec2 q = gl_PointCoord - .5; q.y = -q.y;            // y up
  float r = length(q);
  float beat = .5 + .5 * sin(uTime * 2.2 + vSeed * 20.);
  float halo = exp(-r * r * 9.) * (.45 + .25 * beat) + smoothstep(.5, .3, r) * smoothstep(.36 + beat * .1, .44 + beat * .1, r) * .35 * (1. - beat);
  // cone: wide at y = -.3, a point at y = .28
  float w = mix(.26, .0, clamp((q.y + .3) / .58, 0., 1.));
  float cone = smoothstep(.02, -.01, abs(q.x) - w) * step(-.3, q.y) * step(q.y, .28);
  float trunk = step(abs(q.x), .04) * step(-.38, q.y) * step(q.y, -.3);
  float tip = exp(-length(q - vec2(0., .3)) * length(q - vec2(0., .3)) * 900.);
  float bulbs = step(.86, fract(sin(dot(floor((q + .5) * 14.), vec2(12.9, 78.2)) + vSeed * 9.) * 43758.5)) * cone;
  float tw = .7 + .3 * sin(uTime * 3. + vSeed * 30.);
  vec3 col = vec3(1., .78, .4) * halo * (.7 + .3 * tw)
           + vec3(.1, .45, .22) * cone * 1.6
           + vec3(.35, .22, .12) * trunk
           + vec3(1., .5, .4) * bulbs * tw * 2.2
           + vec3(1., .9, .6) * tip * 3.;
  col += vec3(1., .85, .5) * vHot * halo * 1.4;
  // givers shine: a warm gold aura and rays from the star, stronger the more they've given
  float ang = atan(q.y - .3, q.x);
  float rays = pow(abs(cos(ang * 4. + uTime * .6)), 24.) * exp(-length(q - vec2(0., .3)) * 7.);
  col += vec3(1., .78, .35) * vGive * (halo * 1.3 + rays * 1.6 + tip * 2.);
  halo += vGive * rays * .6;
  float a = clamp(halo + cone + trunk + tip, 0., 1.) * vA;
  if (a < .01) discard;
  gl_FragColor = vec4(pow(col, vec3(1. / 1.6)) * vA, a);
}`;

export type Pin = { slug: string; lat: number; lon: number; gifts: number; given: number };
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Globe {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(36, 1, 0.01, 200);
  private uni = { uSun: { value: new Vector3(1, 0, 0) }, uCam: { value: new Vector3() }, uTime: { value: 0 }, uPx: { value: 1 }, uDist: { value: 3.1 } };
  private pins: Pin[] = [];
  private pinPos: Vector3[] = [];
  private treePts: Points | null = null;
  private hot = -1;
  events: { pick?: (slug: string | null, x: number, y: number) => void; hover?: (slug: string | null) => void } = {};
  ready: Promise<void>;

  private yaw = 0; private pitch = 25; private dist = 3.6;
  private vYaw = 0; private vPitch = 0; private idle = 0;
  private flight: { t: number; dur: number; from: [number, number, number]; to: [number, number, number] } | null = null;
  private pointers = new Map<number, Vector2>();
  private pinch0 = 0; private dist0 = 0; private dragged = 0;
  private raf = 0; private last = performance.now(); private disposed = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x03070c, 1);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.uni.uPx.value = this.renderer.getPixelRatio();
    this.ready = this.build();
    this.bind();
    this.resize();
    this.loop();
  }

  private async build() {
    const data: { rings: { h: number; r: number[] }[] } = await (await fetch('/globe.json')).json();
    const small = Math.min(innerWidth, innerHeight) < 700;
    const land = this.landTexture(data.rings, small ? 1024 : 2048);
    const segs = small ? 80 : 128;
    const u = this.uni;
    this.scene.add(new Mesh(new SphereGeometry(1, segs, segs / 2), new ShaderMaterial({ vertexShader: earthVert, fragmentShader: earthFrag, uniforms: { ...u, uLand: { value: land } } })));
    const atmo = new Mesh(new SphereGeometry(1.1, 64, 32), new ShaderMaterial({ vertexShader: atmoVert, fragmentShader: atmoFrag, uniforms: u, side: BackSide, transparent: true, depthWrite: false, blending: AdditiveBlending }));
    atmo.renderOrder = 3;
    this.scene.add(atmo);
    // stars
    const n = 1800, sp = new Float32Array(n * 3), ss = new Float32Array(n), sd = new Float32Array(n);
    let s = 7;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const v = new Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize().multiplyScalar(60);
      sp.set([v.x, v.y, v.z], i * 3); ss[i] = 0.6 + Math.pow(r(), 6) * 3.2; sd[i] = r();
    }
    const sg = new BufferGeometry();
    sg.setAttribute('position', new BufferAttribute(sp, 3)); sg.setAttribute('aSize', new BufferAttribute(ss, 1)); sg.setAttribute('aSeed', new BufferAttribute(sd, 1));
    this.scene.add(new Points(sg, new ShaderMaterial({ vertexShader: starVert, fragmentShader: starFrag, uniforms: u, transparent: true, depthWrite: false, blending: AdditiveBlending })));
    if (this.pins.length) this.setPins(this.pins);
  }

  private landTexture(rings: { h: number; r: number[] }[], W: number) {
    const H = W / 2;
    // the coastlines once, sharp; the soft copies are that one picture blurred in a single pass
    const base = document.createElement('canvas'); base.width = W; base.height = H;
    const g = base.getContext('2d')!;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    for (const { r: flat, h } of rings) {
      g.fillStyle = h ? '#000' : '#fff';
      let pts: [number, number][] = [];
      for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      const crosses = pts.some(([l], i) => i && Math.abs(l - pts[i - 1][0]) > 180);
      if (crosses) { const east = pts.filter(([l]) => l > 0).length > pts.length / 2; pts = pts.map(([l, p]) => [east ? (l < 0 ? l + 360 : l) : l > 0 ? l - 360 : l, p]); }
      for (const shift of crosses ? [0, 360, -360] : [0]) {
        g.beginPath();
        pts.forEach(([l, p], i) => { const x = ((l + shift + 180) / 360) * W, y = ((90 - p) / 180) * H; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        g.closePath(); g.fill();
      }
    }
    g.fillRect(0, H - H * 0.018, W, H); // Antarctica's open ring
    const read = (blur: number) => {
      // blur on a quarter-size copy: same look, a fraction of the work
      const q = blur ? 4 : 1, w = W / q, h = H / q;
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d')!;
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      if (blur) x.filter = `blur(${blur / q}px)`;
      x.drawImage(base, 0, 0, w, h);
      if (q === 1) return x.getImageData(0, 0, w, h).data;
      const up = document.createElement('canvas'); up.width = W; up.height = H;
      const y = up.getContext('2d')!;
      y.imageSmoothingQuality = 'high';
      y.drawImage(c, 0, 0, W, H);
      return y.getImageData(0, 0, W, H).data;
    };
    const sharp = read(0), near = read(W / 160), deep = read(W / 48);
    const out = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      out[i * 4] = sharp[i * 4];
      out[i * 4 + 1] = Math.abs(near[i * 4] - 128) < 127 ? 255 - Math.abs(near[i * 4] - 128) * 2 : 0;
      out[i * 4 + 2] = deep[i * 4];
      out[i * 4 + 3] = 255;
    }
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d')!.putImageData(new ImageData(out, W, H), 0, 0);
    // the canvas is drawn north-up; the shader reads v = 0 at the south pole
    const t = new CanvasTexture(c);
    t.flipY = true; t.generateMipmaps = false; t.minFilter = LinearFilter; t.magFilter = LinearFilter;
    return t;
  }

  setPins(pins: Pin[]) {
    this.pins = pins;
    this.pinPos = pins.map((p) => toVec(p.lat, p.lon, 1.004));
    if (this.treePts) { this.scene.remove(this.treePts); this.treePts.geometry.dispose(); }
    const n = pins.length, pos = new Float32Array(n * 3), size = new Float32Array(n), seed = new Float32Array(n), hot = new Float32Array(n), give = new Float32Array(n);
    pins.forEach((p, i) => {
      pos.set([this.pinPos[i].x, this.pinPos[i].y, this.pinPos[i].z], i * 3);
      size[i] = 30 + Math.min(18, Math.sqrt(p.gifts) * 4) + Math.min(22, Math.sqrt(p.given) * 9);
      give[i] = p.given > 0 ? Math.min(1, 0.45 + p.given * 0.12) : 0;
      let h = 0; for (const ch of p.slug) h = (h * 31 + ch.charCodeAt(0)) % 9973;
      seed[i] = h / 9973;
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('aSize', new BufferAttribute(size, 1));
    g.setAttribute('aSeed', new BufferAttribute(seed, 1)); g.setAttribute('aHot', new BufferAttribute(hot, 1)); g.setAttribute('aGive', new BufferAttribute(give, 1));
    this.treePts = new Points(g, new ShaderMaterial({ vertexShader: treeVert, fragmentShader: treeFrag, uniforms: this.uni, transparent: true, depthWrite: false }));
    this.treePts.renderOrder = 5;
    this.scene.add(this.treePts);
    this.hot = -1;
  }

  setHot(slug: string | null) {
    const i = slug ? this.pins.findIndex((p) => p.slug === slug) : -1;
    if (i === this.hot || !this.treePts) return;
    const a = this.treePts.geometry.getAttribute('aHot') as BufferAttribute;
    if (this.hot >= 0) a.setX(this.hot, 0);
    if (i >= 0) a.setX(i, 1);
    a.needsUpdate = true; this.hot = i;
  }

  /** turn so a place faces the camera */
  flyTo(lat: number, lon: number, dist = 2.85, dur = 2.2) {
    let yaw = lon; while (yaw - this.yaw > 180) yaw -= 360; while (yaw - this.yaw < -180) yaw += 360;
    this.flight = { t: 0, dur, from: [this.yaw, this.pitch, this.dist], to: [yaw, Math.max(-70, Math.min(70, lat)), dist] };
    this.idle = -6;
  }

  /** screen position of a pin, or null when it is on the far side */
  screenOf(slug: string) {
    const i = this.pins.findIndex((p) => p.slug === slug);
    if (i < 0) return null;
    const p = this.pinPos[i];
    if (p.dot(this.camera.position.clone().sub(p)) < 0) return null;
    const v = p.clone().project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  private pinAt(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    let best = -1, bd = 24 * 24;
    const cam = this.camera.position;
    this.pinPos.forEach((p, i) => {
      if (p.dot(cam.clone().sub(p)) < 0.02) return;
      const v = p.clone().project(this.camera);
      const dx = rect.left + ((v.x + 1) / 2) * rect.width - x, dy = rect.top + ((1 - v.y) / 2) * rect.height - y - 6;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  private bind() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
      this.pointers.set(e.pointerId, new Vector2(e.clientX, e.clientY));
      this.dragged = 0; this.flight = null; this.idle = -4;
      if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch0 = a.distanceTo(b); this.dist0 = this.dist; }
    });
    c.addEventListener('pointermove', (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === 'mouse') {
          const i = this.pinAt(e.clientX, e.clientY);
          c.style.cursor = i >= 0 ? 'pointer' : 'grab';
          this.events.hover?.(i >= 0 ? this.pins[i].slug : null);
        }
        return;
      }
      if (this.pointers.size === 2) {
        prev.set(e.clientX, e.clientY);
        const [a, b] = [...this.pointers.values()];
        this.dist = Math.max(1.45, Math.min(5, this.dist0 * (this.pinch0 / Math.max(1, a.distanceTo(b)))));
        this.dragged += 10;
        return;
      }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      prev.set(e.clientX, e.clientY);
      this.dragged += Math.abs(dx) + Math.abs(dy);
      const k = 0.16 * (this.dist - 1) / 2.3;
      this.vYaw = -dx * k; this.vPitch = dy * k;
      this.yaw += this.vYaw; this.pitch = Math.max(-75, Math.min(75, this.pitch + this.vPitch));
    });
    const up = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.dragged < 6 && this.pointers.size === 0) {
        const i = this.pinAt(e.clientX, e.clientY);
        this.events.pick?.(i >= 0 ? this.pins[i].slug : null, e.clientX, e.clientY);
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.flight = null; this.idle = -4; this.dist = Math.max(1.45, Math.min(5, this.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
    addEventListener('resize', this.resize);
  }

  private resize = () => {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep the whole globe in frame on a tall phone
    this.camera.fov = w / h < 0.8 ? 48 : 36;
    this.camera.updateProjectionMatrix();
  };

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.uni.uTime.value += dt;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const k = ease(f.t);
      this.yaw = f.from[0] + (f.to[0] - f.from[0]) * k;
      this.pitch = f.from[1] + (f.to[1] - f.from[1]) * k;
      this.dist = f.from[2] + (f.to[2] - f.from[2]) * k + Math.sin(k * Math.PI) * 0.5;
      if (f.t >= 1) this.flight = null;
    } else if (this.pointers.size === 0) {
      this.yaw += this.vYaw; this.pitch = Math.max(-75, Math.min(75, this.pitch + this.vPitch));
      this.vYaw *= 0.93; this.vPitch *= 0.93;
      this.idle += dt;
      if (this.idle > 0) this.yaw += dt * 3 * Math.min(1, this.idle / 3); // drift west to east when left alone
    }
    const sun = subsolar();
    this.uni.uSun.value.copy(toVec(sun.lat, sun.lon));
    this.camera.position.copy(toVec(this.pitch, this.yaw, this.dist));
    this.camera.lookAt(0, 0, 0);
    this.uni.uCam.value.copy(this.camera.position);
    this.uni.uDist.value = this.dist;
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.resize);
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as ShaderMaterial | undefined;
      if (mat) { (mat.uniforms?.uLand?.value as CanvasTexture | undefined)?.dispose(); mat.dispose(); }
    });
    this.renderer.dispose();
  }
}
