import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { THEMES, type ThemeDef, type ThemeId } from './themes';
import { buildTree, groundY, BOX_SLOTS, BASE_Y, sprigCard, sprigQuat, sharedSprigTex, type TreeBuild } from './tree';
import { buildGift, disposeGift, isOrnament, type GiftParts } from './gifts';
import { haloTexture, rng } from './textures';
import { buildSnowman, buildCandyCanes, type Character } from './characters';

export type GiftInfo = { id: number; style: number; slot: number; locked: boolean; readable: boolean; opened?: boolean };

type GiftObj = {
  info: GiftInfo;
  parts: GiftParts;
  anchor: THREE.Vector3;
  /** loading screen: when (clock time) this gift pops onto the tree */
  popAt?: number;
  // pendulum
  ax: number; az: number; vx: number; vz: number; phase: number;
  // hover + rattle + drop
  hover: number;
  rattleT: number; rattleAmp: number;
  drop?: { t: number; from: THREE.Vector3; vy: number; landed: boolean; squash: number };
  busy: boolean;
};

type Events = {
  onHover?: (id: number | null) => void;
  onTap?: (id: number | null) => void;
  onLand?: (id: number, kind: 'ornament' | 'box') => void;
};

const ease = {
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

/** Photographic finish, applied in display space: what a real night lens and sensor would add. */
const LensShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // lateral chromatic fringe, only toward the frame edges
      vec2 off = c * r2 * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + off).b;
      // grade: cool the shadows toward night teal, keep highlights tungsten-warm
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.86, 1.0, 1.08) + vec3(0.0, 0.006, 0.012), 1.0 - smoothstep(0.0, 0.35, l));
      col = mix(col, col * vec3(1.05, 1.0, 0.92), smoothstep(0.45, 1.0, l) * 0.6);
      // natural lens falloff
      col *= 1.0 - smoothstep(0.16, 0.7, r2) * 0.3;
      // sensor grain: finer and stronger in the shadows, like a real high-ISO night shot
      vec2 px = floor(vUv * uRes / 1.5);
      float g = h(px + fract(uTime * 7.31) * 97.0) + h(px * 1.7 + fract(uTime * 3.17) * 61.0) - 1.0;
      col += g * mix(0.05, 0.016, smoothstep(0.0, 0.5, l));
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  theme: ThemeDef;
  events: Events = {};

  private clock = new THREE.Clock();
  private tree!: TreeBuild;
  private halo = haloTexture();
  private gifts = new Map<number, GiftObj>();
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private hoverId: number | null = null;
  private pointerInside = false;
  private down = { x: 0, y: 0, t: 0 };
  private idleSince = 0;
  private camTween: { t: number; dur: number; fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3 } | null = null;
  private raf = 0;
  private disposed = false;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private lens!: ShaderPass;
  private lift = 0.13;
  private offY = 0;
  private offYTarget = 0;
  private powerT = 1;
  private returnAt = 0; // ease back to the whole tree after admiring a new gift
  private perf = { acc: 0, n: 0, maxPr: Math.min(window.devicePixelRatio, 2) };
  /** Phones: how far to lift the tree up the screen (fraction of height). */
  setLift(f: number) { if (f !== this.lift) { this.lift = f; this.resize(); } }
  private lowPower = window.innerWidth < 700 || (navigator.hardwareConcurrency ?? 8) <= 4;

  // shared uniforms
  private skyU = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
    uMoonC: { value: new THREE.Color() }, uMoonSky: { value: new THREE.Vector3(-0.62, 0.17, -0.77).normalize() },
    uAurora: { value: 0 }, uStars: { value: 1 }, uTime: { value: 0 },
  };
  private snowU = {
    uBase: { value: new THREE.Color() }, uShadow: { value: new THREE.Color() }, uGlint: { value: new THREE.Color() },
    uMoonDir: { value: new THREE.Vector3(-0.45, 0.62, 0.35).normalize() }, uMoonCol: { value: new THREE.Color() },
    uLightCol: { value: new THREE.Color() }, uWarm: { value: 1 }, uHearth: { value: 0 },
    uFogCol: { value: new THREE.Color() }, uFogDensity: { value: 0.045 }, uTime: { value: 0 },
    // soft contact shadows under boxes (x, z, radius, strength) and the long moon shadow of the tree
    uOcc: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
    uTreeShadow: { value: new THREE.Vector2(0.45, -0.35).normalize().multiplyScalar(4.6) },
  };
  private fallU = { uTime: { value: 0 }, uMap: { value: this.halo }, uScale: { value: 1 } };
  private moon = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private hearth = new THREE.PointLight('#ff8a3c', 0, 30, 1.2);
  private forest!: THREE.InstancedMesh;
  private characters: Character[] = [];
  private motes!: { pts: THREE.Points; pos: Float32Array; vel: Float32Array; life: Float32Array; i: number };
  private confetti!: { mesh: THREE.InstancedMesh; pos: Float32Array; vel: Float32Array; rot: Float32Array; spin: Float32Array; life: Float32Array; i: number };

  constructor(public canvas: HTMLCanvasElement, themeId: ThemeId) {
    this.theme = THEMES[themeId] ?? THEMES.classic;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.55;
    this.controls.maxPolarAngle = 1.53;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 20;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.6;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.28;
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; this.camTween = null; this.returnAt = 0; });
    this.controls.addEventListener('end', () => { this.idleSince = this.clock.elapsedTime; });

    this.scene.fog = new THREE.FogExp2(this.theme.fog, 0.045);
    this.buildSky();
    this.buildGround();
    this.buildForest();
    this.buildSnowfall();
    this.buildParticles();
    this.tree = buildTree(this.theme, this.halo, this.lowPower ? 'low' : 'high');
    this.scene.add(this.tree.group);
    // a snowman keeping watch beside the tree, and candy canes along the edge of the clearing
    const snowman = buildSnowman(3.3, 1.0, -0.6);
    this.characters.push(snowman);
    this.scene.add(snowman.group);
    this.scene.add(buildCandyCanes([[-3.3, 1.5, 1.0], [-3.75, 0.7, 0.8], [-3.0, -2.2, 0.9], [2.4, -2.9, 1.1], [-4.0, 1.9, 0.75]]));
    this.scene.add(this.moon, this.hemi, this.hearth);
    this.moon.position.set(-6, 9, 5);
    this.hearth.position.set(7, 1.6, 6);
    this.applyTheme(this.theme);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.05, 0.6, 0.7);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);

    this.resize();
    this.frameDefault(true);
    this.bindPointer();
    window.addEventListener('resize', this.resize);
    this.loop();
  }

  /* ================================================================ environment */

  private buildSky() {
    const geo = new THREE.SphereGeometry(90, 48, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uHorizon, uHaze, uMoonC; uniform vec3 uMoonSky; uniform float uAurora, uStars, uTime; varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec3 d = normalize(vDir);
          float y = clamp(d.y, -0.2, 1.0);
          vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.62, y));
          // warm ember haze hugging the horizon, strongest behind the tree
          float az = atan(d.x, d.z);
          float hz = exp(-abs(y - 0.02) * 9.0) * (0.75 + 0.25 * cos(az + 3.14159));
          c = mix(c, uHaze, clamp(hz, 0.0, 1.0) * 0.85);
          // the moon: a bright disc with faint maria, a wide halo that lifts the whole sky around it
          float md = dot(d, uMoonSky);
          float ang = acos(clamp(md, -1.0, 1.0));
          c += uMoonC * (exp(-ang * 2.2) * 0.22 + exp(-ang * 9.0) * 0.35 + exp(-ang * 40.0) * 0.5);
          float disc = smoothstep(0.036, 0.031, ang);
          vec3 mt = cross(uMoonSky, vec3(0.0, 1.0, 0.0)); vec3 mb = cross(mt, uMoonSky);
          vec2 mp = vec2(dot(d, normalize(mt)), dot(d, normalize(mb))) * 60.0;
          float maria = n(mp * 1.3 + 4.0) * 0.6 + n(mp * 3.1) * 0.4;
          c = mix(c, uMoonC * (1.9 - 0.55 * smoothstep(0.45, 0.75, maria)), disc);
          // stars (fewer near the moon)
          vec2 sp = vec2(az * 60.0, y * 120.0);
          float s = step(0.996, h(floor(sp))) * smoothstep(0.08, 0.5, y);
          float tw = 0.6 + 0.4 * sin(uTime * 1.5 + h(floor(sp)) * 40.0);
          c += vec3(0.9, 0.93, 1.0) * s * tw * 0.55 * uStars * smoothstep(0.1, 0.5, ang);
          // aurora ribbons (Frosted North)
          if (uAurora > 0.0) {
            float band = 0.0;
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float yy = 0.28 + fi * 0.09 + 0.06 * sin(az * 2.0 + uTime * 0.05 + fi);
              float w = n(vec2(az * 6.0 + fi * 3.0, uTime * 0.08 + fi));
              band += exp(-pow((y - yy) * 14.0, 2.0)) * (0.4 + 0.6 * w) * smoothstep(-0.9, 0.6, sin(az * 1.3 + fi));
            }
            vec3 ac = mix(vec3(0.25, 0.85, 0.62), vec3(0.35, 0.62, 0.95), smoothstep(0.25, 0.5, y));
            c += ac * band * 0.22 * uAurora;
          }
          // subtle dither against banding
          c += (h(gl_FragCoord.xy) - 0.5) / 255.0;
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    this.scene.add(sky);
  }

  private buildGround() {
    const geo = new THREE.PlaneGeometry(80, 80, 180, 180);
    geo.rotateX(-Math.PI / 2);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, groundY(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
      uniforms: this.snowU,
      vertexShader: /* glsl */ `
        varying vec3 vW; varying vec3 vN; varying float vDepth;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          vec4 mv = viewMatrix * w; vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uBase, uShadow, uGlint, uMoonCol, uLightCol, uFogCol; uniform vec3 uMoonDir;
        uniform float uWarm, uHearth, uFogDensity, uTime;
        uniform vec4 uOcc[24]; uniform vec2 uTreeShadow;
        varying vec3 vW; varying vec3 vN; varying float vDepth;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec3 n = normalize(vN);
          // wind-sculpted micro relief
          float r1 = n2(vW.xz * 1.7) * 0.6 + n2(vW.xz * 4.3) * 0.3 + n2(vW.xz * 11.0) * 0.1;
          // long wind ripples (sastrugi), broken up so they never read as stripes
          float rip = sin(dot(vW.xz, vec2(2.1, 1.5)) + n2(vW.xz * 0.6) * 5.0) * 0.5 + 0.5;
          r1 += rip * 0.22 * smoothstep(1.5, 4.0, length(vW.xz));
          n = normalize(n + vec3(dFdx(r1), 0.0, dFdy(r1)) * 2.2);
          float diff = clamp(dot(n, uMoonDir), 0.0, 1.0);
          // moon shadow of the tree: a tapered capsule thrown away from the moon
          vec2 ba = uTreeShadow; float hh = clamp(dot(vW.xz, ba) / dot(ba, ba), 0.0, 1.0);
          float trad = mix(1.8, 0.12, pow(hh, 0.9));
          float ts = (1.0 - smoothstep(trad * 0.45, trad * 1.3, length(vW.xz - ba * hh))) * smoothstep(0.0, 0.1, hh);
          ts *= 0.75 + 0.25 * n2(vW.xz * 2.5); // light leaking through the boughs
          // contact occlusion from every box sitting in the snow
          float occ = 1.0;
          for (int i = 0; i < 24; i++) {
            vec4 o = uOcc[i];
            if (o.z <= 0.0) continue;
            float dd = length(vW.xz - o.xy) / o.z;
            occ *= 1.0 - o.w * (0.7 * exp(-dd * dd * 1.4) + 0.3 * exp(-dd * dd * 6.0));
          }
          vec3 col = mix(uShadow, uBase, 0.2 + 0.8 * diff * (1.0 - 0.8 * ts)) * uMoonCol * 0.5 * (1.0 - 0.4 * ts);
          col *= mix(0.9, 1.06, r1);
          // warm pool of light from the tree
          float d = length(vW.xz);
          float pool = uWarm / (1.0 + d * d * 0.42);
          col += uLightCol * pool * 0.62 * mix(0.85, 1.1, r1);
          col *= occ;
          // contact shade around the trunk
          col *= mix(0.55, 1.0, smoothstep(0.15, 1.3, d));
          // hearth glow from off-camera (Cozy Cabin)
          col += vec3(1.0, 0.45, 0.16) * uHearth * 0.25 * smoothstep(14.0, 2.0, length(vW.xz - vec2(7.0, 6.0)));
          // moonlit micro-glints: each cell owns a random facet; it flashes when it mirrors the moon toward you
          vec3 V = normalize(cameraPosition - vW);
          vec3 cell = floor(vW * 38.0);
          float rnd = h3(cell);
          vec3 fn = normalize(vec3(h3(cell + 1.3) - 0.5, 1.2, h3(cell + 7.1) - 0.5));
          vec3 H = normalize(uMoonDir + V);
          float spec = pow(max(dot(fn, H), 0.0), 220.0) * step(0.86, rnd);
          vec3 lv = normalize(vec3(0.0, 2.2, 0.0) - vW); // the tree's lights also make it sparkle
          float spec2 = pow(max(dot(fn, normalize(lv + V)), 0.0), 260.0) * step(0.9, rnd) * pool * 2.0;
          float fade = smoothstep(26.0, 4.0, vDepth);
          col += (uGlint * uMoonCol * spec * 3.2 * (1.0 - ts) + uLightCol * spec2 * 3.0) * fade * occ;
          float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
          col = mix(col, uFogCol, clamp(fog, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const ground = new THREE.Mesh(geo, mat);
    ground.name = 'snow';
    this.scene.add(ground);
  }

  private buildForest() {
    // distant firs built from the same needle sprigs as the hero tree: one instanced draw call
    const r = rng(99);
    const trees = this.lowPower ? 46 : 80;
    const perTree = this.lowPower ? 26 : 38;
    const mats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < trees; i++) {
      const a = r() * Math.PI * 2;
      const rad = 13 + Math.pow(r(), 0.7) * 30;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      const H = 4 + r() * 7, R = H * (0.26 + r() * 0.08);
      const y0 = groundY(x, z) - 0.1;
      for (let k = 0; k < perTree; k++) {
        const f = k / perTree;
        const yy = y0 + H * 0.12 + f * H * 0.86;
        const rr = R * Math.pow(1 - f, 1.05) * (0.85 + r() * 0.3);
        const ang = k * 2.39996 + r() * 0.4;
        d.set(Math.cos(ang), -0.35 - r() * 0.25, Math.sin(ang)).normalize();
        p.set(x, yy, z);
        sprigQuat(d, (r() - 0.5) * 0.6, q);
        const sz = Math.max(0.5, rr * 1.35);
        s.set(sz, sz * 1.6, sz * 1.4);
        mats.push(new THREE.Matrix4().compose(p.clone(), q.clone(), s.clone()));
      }
    }
    const mat = new THREE.MeshLambertMaterial({ map: sharedSprigTex(), alphaTest: 0.4, side: THREE.DoubleSide, color: '#2c4434' });
    this.forest = new THREE.InstancedMesh(sprigCard(), mat, mats.length);
    mats.forEach((m, i) => this.forest.setMatrixAt(i, m));
    this.forest.frustumCulled = false;
    this.scene.add(this.forest);
  }

  private buildSnowfall() {
    const N = window.innerWidth < 700 ? 1100 : 1800;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    const r = rng(5);
    for (let i = 0; i < N; i++) {
      const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 16;
      pos[i * 3] = Math.cos(a) * rad; pos[i * 3 + 1] = r() * 12; pos[i * 3 + 2] = Math.sin(a) * rad;
      seed[i] = r();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.fallU, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime; uniform float uScale; varying float vA; varying float vNear;
        void main(){
          vec3 p = position;
          float sp = 0.35 + aSeed * 0.45;
          p.y = mod(p.y - uTime * sp, 12.0) - 0.5;
          p.x += sin(uTime * 0.6 + aSeed * 30.0) * 0.35 + uTime * 0.05;
          p.z += cos(uTime * 0.5 + aSeed * 21.0) * 0.3;
          p.x = mod(p.x + 16.0, 32.0) - 16.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float z = -mv.z;
          vNear = 1.0 - smoothstep(2.0, 6.5, z);           // inside the focus plane: defocused
          float coc = 1.0 + vNear * 1.8;                     // circle of confusion grows near the lens
          gl_PointSize = min((0.6 + aSeed * 1.2) * uScale * (22.0 / z) * coc, 46.0 * uScale);
          vA = smoothstep(40.0, 4.0, z) * smoothstep(0.35, 1.2, z) * (0.55 + aSeed * 0.45) * mix(1.0, 0.16, vNear);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; varying float vA; varying float vNear;
        void main(){
          float sharp = texture2D(uMap, gl_PointCoord).a;
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float disc = (1.0 - smoothstep(0.78, 1.0, r)) * (0.75 + 0.25 * smoothstep(0.4, 0.95, r)); // lens bokeh: brighter rim
          float a = mix(sharp, disc, vNear);
          gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), a * vA);
        }`,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  private buildParticles() {
    // golden snow motes (drop bursts)
    const M = 260;
    const pos = new Float32Array(M * 3).fill(-999), vel = new Float32Array(M * 3), life = new Float32Array(M);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.halo }, uColor: { value: new THREE.Color('#ffd28a') }, uScale: this.fallU.uScale },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `attribute float aLife; uniform float uScale; varying float vL;
        void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = uScale * (40.0 * (0.4 + aLife)) / -mv.z; }`,
      fragmentShader: /* glsl */ `uniform sampler2D uMap; uniform vec3 uColor; varying float vL;
        void main(){ vec4 t = texture2D(uMap, gl_PointCoord); gl_FragColor = vec4(uColor * 1.6 * t.a * vL, t.a * vL); }`,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.motes = { pts, pos, vel, life, i: 0 };

    // paper confetti (unwrap)
    const C = 220;
    const cg = new THREE.PlaneGeometry(0.045, 0.024);
    const cm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0.6, roughness: 0.35 });
    const mesh = new THREE.InstancedMesh(cg, cm, C);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const palette = ['#d6ad5a', '#f6f1e7', '#9e2424', '#c79a46', '#ffe3a8'].map((c) => new THREE.Color(c));
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < C; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, palette[i % palette.length]); }
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.confetti = { mesh, pos: new Float32Array(C * 3), vel: new Float32Array(C * 3), rot: new Float32Array(C * 3), spin: new Float32Array(C * 3), life: new Float32Array(C), i: 0 };
  }

  private buildEnv(th: ThemeDef) {
    // a tiny night studio: graded sky + warm points, so glass and brass reflect the scene's mood
    const env = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(10, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { a: { value: new THREE.Color(th.sky.zenith).multiplyScalar(3) }, b: { value: new THREE.Color(th.sky.haze).multiplyScalar(3.5) }, c: { value: new THREE.Color(th.snow.base).multiplyScalar(0.5) } },
        vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 a,b,c; varying vec3 vP; void main(){ vec3 col = vP.y > 0.0 ? mix(b, a, smoothstep(0.0,0.6,vP.y)) : mix(b, c, smoothstep(0.0,-0.4,vP.y)); gl_FragColor = vec4(col,1.0); }`,
      }),
    );
    env.add(sky);
    const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(th.lights.color).multiplyScalar(10) });
    const r = rng(3);
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.25 + r() * 0.3, 8, 6), warm);
      const a = r() * Math.PI * 2;
      s.position.set(Math.cos(a) * 6, -1 + r() * 5, Math.sin(a) * 6);
      env.add(s);
    }
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(th.moon.color).multiplyScalar(6) }));
    moon.position.set(-5, 6, 4);
    env.add(moon);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(env, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    env.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).geometry.dispose(); } });
  }

  /* ================================================================ theme */

  applyTheme(th: ThemeDef) {
    this.theme = th;
    this.skyU.uZenith.value.set(th.sky.zenith);
    this.skyU.uHorizon.value.set(th.sky.horizon);
    this.skyU.uHaze.value.set(th.sky.haze);
    this.skyU.uMoonC.value.set(th.moon.color);
    this.skyU.uAurora.value = th.sky.aurora;
    this.skyU.uStars.value = th.sky.stars;
    (this.scene.fog as THREE.FogExp2).color.set(th.fog);
    this.snowU.uBase.value.set(th.snow.base);
    this.snowU.uShadow.value.set(th.snow.shadow);
    this.snowU.uGlint.value.set(th.snow.glint);
    this.snowU.uMoonCol.value.set(th.moon.color);
    this.snowU.uLightCol.value.set(th.lights.color);
    this.snowU.uWarm.value = 0.55 + th.lights.warmth * 0.45;
    this.snowU.uHearth.value = th.hearth;
    this.snowU.uFogCol.value.set(th.fog);
    this.moon.color.set(th.moon.color);
    this.moon.intensity = th.moon.intensity;
    this.hemi.color.set(th.hemi.sky);
    this.hemi.groundColor.set(th.hemi.ground);
    this.hemi.intensity = th.hemi.intensity;
    this.hearth.intensity = th.hearth * 26;
    (this.forest.material as THREE.MeshLambertMaterial).color.set(th.needles.mid).multiplyScalar(1.4);
    (this.motes.pts.material as THREE.ShaderMaterial).uniforms.uColor.value.set(th.lights.color);
    this.tree.setTheme(th);
    this.buildEnv(th);
  }

  setTheme(id: ThemeId) {
    const th = THEMES[id] ?? THEMES.classic;
    if (th === this.theme) return;
    this.applyTheme(th);
    // rebuild gifts in the new palette, keeping their state
    const infos = [...this.gifts.values()].map((g) => g.info);
    this.clearGifts();
    infos.forEach((i) => this.addGift(i));
  }

  /* ================================================================ gifts */

  private placeOf(info: GiftInfo) {
    if (isOrnament(info.style)) {
      return { pos: this.tree.anchors[info.slot % this.tree.anchors.length].clone(), yaw: 0 };
    }
    const s = BOX_SLOTS[info.slot % BOX_SLOTS.length];
    return { pos: new THREE.Vector3(s.x, groundY(s.x, s.z) - 0.025, s.z), yaw: s.yaw };
  }

  addGift(info: GiftInfo, animate = false) {
    if (this.gifts.has(info.id)) { this.gifts.get(info.id)!.info = info; return; }
    const parts = buildGift(info.style, this.theme, info.id);
    const { pos, yaw } = this.placeOf(info);
    parts.root.position.copy(pos);
    parts.root.rotation.y = isOrnament(info.style) ? Math.atan2(pos.x, pos.z) : yaw;
    parts.root.traverse((o) => { o.userData.giftId = info.id; });
    this.scene.add(parts.root);
    const g: GiftObj = {
      info, parts, anchor: pos.clone(),
      ax: 0, az: 0, vx: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.4, phase: Math.random() * 10,
      hover: 0, rattleT: 99, rattleAmp: 0, busy: false,
    };
    if (animate) {
      const from = isOrnament(info.style)
        ? pos.clone().add(new THREE.Vector3(pos.x, 0, pos.z).normalize().multiplyScalar(2.4)).add(new THREE.Vector3(0, 1.6, 0))
        : pos.clone().add(new THREE.Vector3(0, 2.6, 0));
      g.drop = { t: 0, from, vy: 0, landed: false, squash: 0 };
      parts.root.position.copy(from);
      this.frame(pos, isOrnament(info.style) ? 3.6 : 4.4);
    }
    if (this.decor && !animate) {
      // while the tree is being decorated, every gift waits its turn: ornaments first, then boxes
      const t = this.clock.elapsedTime, d = this.decor;
      const startAt = d.start + d.dur * (isOrnament(info.style) ? 0.22 : 0.42);
      g.popAt = Math.max(startAt, (isOrnament(info.style) ? d.nextOrn : d.nextBox), t + 0.05);
      if (isOrnament(info.style)) d.nextOrn = g.popAt + 0.16; else d.nextBox = g.popAt + 0.22;
      parts.root.scale.setScalar(0.0001);
    }
    this.gifts.set(info.id, g);
  }

  removeGift(id: number) {
    const g = this.gifts.get(id);
    if (!g) return;
    this.scene.remove(g.parts.root);
    disposeGift(g.parts);
    this.gifts.delete(id);
    if (this.hoverId === id) { this.hoverId = null; this.events.onHover?.(null); }
  }

  clearGifts() { [...this.gifts.keys()].forEach((id) => this.removeGift(id)); }

  syncGifts(list: GiftInfo[]) {
    const ids = new Set(list.map((g) => g.id));
    for (const id of [...this.gifts.keys()]) if (!ids.has(id)) this.removeGift(id);
    list.forEach((g) => this.addGift(g));
  }

  setGiftInfo(id: number, patch: Partial<GiftInfo>) {
    const g = this.gifts.get(id);
    if (g) g.info = { ...g.info, ...patch };
  }

  /** Physical rattle: a damped spring kick on the gift's body. */
  rattle(id: number) {
    const g = this.gifts.get(id);
    if (!g) return;
    g.rattleT = 0;
    g.rattleAmp = 1;
    if (isOrnament(g.info.style)) { g.vx += 2.2 * (Math.random() < 0.5 ? -1 : 1); g.vz += 1.4; }
  }

  /** Ribbon pull → bow flies → lid pops → confetti. Resolves when the card should appear. */
  unwrap(id: number): Promise<void> {
    const g = this.gifts.get(id);
    if (!g) return Promise.resolve();
    g.busy = true;
    const p = g.parts;
    const t0 = this.clock.elapsedTime;
    const center = new THREE.Vector3();
    p.body.getWorldPosition(center);
    if (isOrnament(g.info.style)) center.y -= p.height / 2; else center.y += p.height * 0.6;
    this.frame(center, isOrnament(g.info.style) ? 3.0 : 3.6, 0.9);
    let burst = false;
    return new Promise((resolve) => {
      const step = () => {
        if (this.disposed) return resolve();
        const t = this.clock.elapsedTime - t0;
        if (t < 0.5) {
          const s = Math.sin(t * 46) * 0.07 * (t / 0.5);
          p.body.rotation.z = s; p.body.rotation.x = s * 0.6;
        } else {
          p.body.rotation.set(0, p.body.rotation.y, 0);
        }
        p.glowMats.forEach((m) => { m.emissiveIntensity = Math.min(1.4, t * 1.4); });
        if (p.lid) {
          const k = THREE.MathUtils.clamp((t - 0.45) / 0.45, 0, 1);
          p.ribbons.forEach((rb, i) => { rb.scale.y = rb.scale.x = Math.max(0.0001, 1 - ease.outCubic(THREE.MathUtils.clamp(k * 1.4 - i * 0.12, 0, 1))); });
          if (p.bow) {
            const kb = THREE.MathUtils.clamp((t - 0.5) / 0.6, 0, 1);
            p.bow.position.y = p.bow.userData.y0 + ease.outCubic(kb) * 0.9;
            p.bow.rotation.z = kb * 3.2;
            p.bow.scale.setScalar(Math.max(0.0001, 1 - kb));
          }
          const kl = THREE.MathUtils.clamp((t - 0.85) / 0.5, 0, 1);
          p.lid.position.y = p.lid.userData.y0 + ease.outBack(kl) * 0.45;
          p.lid.rotation.x = -ease.outCubic(kl) * 0.9;
          p.lid.position.z = ease.outCubic(kl) * -0.25;
        } else {
          const k = THREE.MathUtils.clamp((t - 0.4) / 0.8, 0, 1);
          p.body.rotation.y = ease.inOutCubic(k) * Math.PI * 4;
          p.body.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.35);
        }
        if (!burst && t > 0.9) {
          burst = true;
          this.burstConfetti(center, 160);
          this.burstMotes(center, 60);
        }
        if (t < 1.45) requestAnimationFrame(step);
        else resolve();
      };
      step();
    });
  }

  /** Reset a gift after its card has been read; it stays slightly aglow as "opened". */
  restore(id: number) {
    const g = this.gifts.get(id);
    if (!g) return;
    const p = g.parts;
    g.busy = false;
    g.info.opened = true;
    p.ribbons.forEach((rb) => rb.scale.set(1, 1, 1));
    if (p.bow) { p.bow.position.y = p.bow.userData.y0; p.bow.rotation.z = 0; p.bow.scale.setScalar(1); }
    if (p.lid) { p.lid.position.set(0, p.lid.userData.y0, 0); p.lid.rotation.set(0, 0, 0); }
    p.body.rotation.set(0, 0, 0);
    p.body.scale.setScalar(1);
  }

  /* ================================================================ particles */

  burstMotes(at: THREE.Vector3, n = 40) {
    const m = this.motes;
    for (let k = 0; k < n; k++) {
      const i = m.i++ % m.life.length;
      m.pos[i * 3] = at.x; m.pos[i * 3 + 1] = at.y; m.pos[i * 3 + 2] = at.z;
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, sp = 0.6 + Math.random() * 1.6;
      const s = Math.sqrt(1 - u * u);
      m.vel[i * 3] = Math.cos(a) * s * sp; m.vel[i * 3 + 1] = Math.abs(u) * sp + 0.4; m.vel[i * 3 + 2] = Math.sin(a) * s * sp;
      m.life[i] = 1;
    }
  }

  burstConfetti(at: THREE.Vector3, n = 120) {
    const c = this.confetti;
    for (let k = 0; k < n; k++) {
      const i = c.i++ % c.life.length;
      c.pos[i * 3] = at.x; c.pos[i * 3 + 1] = at.y; c.pos[i * 3 + 2] = at.z;
      const a = Math.random() * Math.PI * 2, sp = 0.8 + Math.random() * 2.2;
      c.vel[i * 3] = Math.cos(a) * sp; c.vel[i * 3 + 1] = 2.2 + Math.random() * 2.8; c.vel[i * 3 + 2] = Math.sin(a) * sp;
      for (let j = 0; j < 3; j++) { c.rot[i * 3 + j] = Math.random() * 6; c.spin[i * 3 + j] = (Math.random() - 0.5) * 18; }
      c.life[i] = 1;
    }
  }

  private stepParticles(dt: number) {
    const m = this.motes;
    for (let i = 0; i < m.life.length; i++) {
      if (m.life[i] <= 0) continue;
      m.life[i] -= dt * 0.7;
      m.vel[i * 3 + 1] -= dt * 0.6;
      for (let j = 0; j < 3; j++) { m.vel[i * 3 + j] *= 1 - dt * 1.4; m.pos[i * 3 + j] += m.vel[i * 3 + j] * dt; }
      if (m.life[i] <= 0) { m.life[i] = 0; m.pos[i * 3 + 1] = -999; }
    }
    (m.pts.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (m.pts.geometry.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;

    const c = this.confetti;
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    let any = false;
    for (let i = 0; i < c.life.length; i++) {
      if (c.life[i] <= 0) continue;
      any = true;
      c.life[i] -= dt * 0.38;
      c.vel[i * 3 + 1] -= dt * 4.2;
      for (let j = 0; j < 3; j++) { c.vel[i * 3 + j] *= 1 - dt * (j === 1 ? 1.6 : 2.2); c.pos[i * 3 + j] += c.vel[i * 3 + j] * dt; c.rot[i * 3 + j] += c.spin[i * 3 + j] * dt; }
      const gy = groundY(c.pos[i * 3], c.pos[i * 3 + 2]) + 0.01;
      if (c.pos[i * 3 + 1] < gy) { c.pos[i * 3 + 1] = gy; c.vel[i * 3] *= 0.5; c.vel[i * 3 + 2] *= 0.5; c.spin.fill(0, i * 3, i * 3 + 3); }
      // flutter
      c.pos[i * 3] += Math.sin(c.rot[i * 3] * 1.3) * dt * 0.3;
      const sc = c.life[i] > 0 ? Math.min(1, c.life[i] * 3) : 0;
      mat.compose(p.set(c.pos[i * 3], c.pos[i * 3 + 1], c.pos[i * 3 + 2]), q.setFromEuler(e.set(c.rot[i * 3], c.rot[i * 3 + 1], c.rot[i * 3 + 2])), s.setScalar(sc));
      c.mesh.setMatrixAt(i, mat);
    }
    if (any) c.mesh.instanceMatrix.needsUpdate = true;
  }

  /* ================================================================ camera */

  private applyOffset() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    if (Math.abs(this.offY) < 0.5) this.camera.clearViewOffset(); else this.camera.setViewOffset(w, h, 0, this.offY, w, h);
    this.camera.updateProjectionMatrix();
  }

  /*
   * The loading screen is the clearing itself: the bare tree turns slowly while the garland winds up it,
   * ornaments pop on one by one, the boxes land, the bulbs switch on and the star goes on top. Then settle()
   * glides into the page. Resolves when the tree is fully dressed.
   */
  private decor: { start: number; dur: number; nextOrn: number; nextBox: number; yaw0: number; done: () => void } | null = null;
  playDecorate(dur = 3.6) {
    const t = this.clock.elapsedTime;
    const { target } = this.defaultView();
    this.camTween = null;
    this.controls.autoRotate = false;
    this.controls.target.copy(target);
    this.powerT = 2;              // the loop leaves the bulbs alone; decorating drives them
    this.tree.setPower(0);
    this.tree.setDecor(0, 0);
    this.offYTarget = 0;
    this.decorDone = false;
    return new Promise<void>((done) => {
      this.decor = { start: t, dur, nextOrn: 0, nextBox: 0, yaw0: 0.55, done };
      // gifts already on the tree get re-queued
      const infos = [...this.gifts.values()].map((g) => g.info);
      this.clearGifts();
      infos.forEach((i) => this.addGift(i));
      this.stepDecor();
    });
  }

  private stepDecor() {
    const d = this.decor;
    if (!d) return;
    const t = this.clock.elapsedTime, k = Math.min(1, (t - d.start) / d.dur);
    const seg = (a: number, b: number) => THREE.MathUtils.clamp((k - a) / (b - a), 0, 1);
    this.tree.setDecor(ease.inOutCubic(seg(0, 0.38)), seg(0.86, 1));
    this.tree.setPower(ease.inOutCubic(seg(0.5, 0.92)));
    // a slow half-turn around the tree, a little closer than the page view, the whole tree in frame
    const { dist, target } = this.defaultView();
    const yaw = d.yaw0 - ease.outCubic(k) * 0.9;
    const r = dist * 0.92;
    this.camera.position.set(Math.sin(yaw) * r, target.y + dist * 0.16 - k * dist * 0.04, Math.cos(yaw) * r);
    this.controls.target.copy(target);
    this.offYTarget = 0;
    if (k >= 1 && !this.decorDone) { this.decorDone = true; d.done(); }
  }
  private decorDone = false;

  /** after the loading screen: ease into the normal view, gifts arriving from now on just appear */
  settle(dur = 1.6) {
    if (this.decor) {
      // anything still waiting pops now
      const t = this.clock.elapsedTime;
      let i = 0;
      for (const g of this.gifts.values()) if (g.popAt != null && g.popAt > t) g.popAt = t + 0.05 + 0.08 * i++;
    }
    this.decor = null;
    this.tree.setDecor(1, 1);
    this.tree.setPower(1);
    this.powerT = 1;
    this.resize();                 // restores the page's lift
    const [pos, target] = this.defaultPose();
    this.tweenCamera(pos, target, dur);
    this.idleSince = this.clock.elapsedTime + dur;
  }

  /** Opening shot: start up among the falling snow by the star, lights off, and crane down into the clearing while they switch on. */
  playIntro(dur = 4.2) {
    const [pos, target] = this.defaultPose();
    const { dist } = this.defaultView();
    const dir = pos.clone().sub(target).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const from = target.clone().addScaledVector(dir, dist * 0.55).addScaledVector(side, dist * 0.45).add(new THREE.Vector3(0, 3.6, 0));
    const fromTarget = new THREE.Vector3(0, BASE_Y + 5.2, 0);
    this.camera.position.copy(from);
    this.controls.target.copy(fromTarget);
    this.controls.update();
    this.powerT = -0.35;          // a short beat of darkness before the first bulb
    this.tree.setPower(0);
    this.tweenCamera(pos, target, dur);
    this.idleSince = this.clock.elapsedTime + dur;
  }

  private defaultPose(): [THREE.Vector3, THREE.Vector3] {
    const { dist, target } = this.defaultView();
    const dir = this.camera.position.clone().sub(this.controls.target).setY(0);
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    dir.normalize();
    return [target.clone().addScaledVector(dir, dist * 0.97).add(new THREE.Vector3(0, dist * 0.22, 0)), target];
  }

  private defaultView() {
    const aspect = this.camera.aspect;
    const dist = aspect < 0.62 ? 17.5 : aspect < 0.9 ? 13 : 9.6;
    const target = new THREE.Vector3(0, BASE_Y + (aspect < 0.9 ? 2.15 : 2.45), 0);
    return { dist, target };
  }

  frameDefault(instant = false) {
    const { dist, target } = this.defaultView();
    const dir = this.camera.position.clone().sub(this.controls.target).setY(0);
    if (dir.lengthSq() < 0.01 || instant) dir.set(0, 0, 1);
    dir.normalize();
    const pos = target.clone().addScaledVector(dir, dist * 0.97).add(new THREE.Vector3(0, dist * 0.22, 0));
    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else this.tweenCamera(pos, target, 1.3);
  }

  /** Smoothly bring a point into frame from its outward side. */
  frame(point: THREE.Vector3, dist = 4, dur = 1.2) {
    const out = new THREE.Vector3(point.x, 0, point.z);
    if (out.lengthSq() < 0.01) out.copy(this.camera.position).setY(0);
    out.normalize();
    const target = point.clone().lerp(new THREE.Vector3(0, point.y, 0), 0.25);
    const pos = point.clone().addScaledVector(out, dist).add(new THREE.Vector3(0, dist * 0.28, 0));
    pos.y = Math.max(pos.y, groundY(pos.x, pos.z) + 0.6);
    this.tweenCamera(pos, target, dur);
  }

  private tweenCamera(pos: THREE.Vector3, target: THREE.Vector3, dur: number) {
    this.controls.autoRotate = false;
    this.idleSince = this.clock.elapsedTime + dur + 4;
    this.camTween = { t: 0, dur, fromPos: this.camera.position.clone(), toPos: pos, fromTarget: this.controls.target.clone(), toTarget: target };
  }

  /* ================================================================ pointer */

  private bindPointer() {
    const el = this.canvas;
    const setPtr = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { setPtr(e); this.pointerInside = true; } });
    el.addEventListener('pointerleave', () => { this.pointerInside = false; });
    el.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    el.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
      if (moved > 8 || performance.now() - this.down.t > 700) return;
      setPtr(e);
      const id = this.pick();
      if (e.pointerType !== 'mouse') { this.hoverId = id; this.events.onHover?.(id); }
      this.events.onTap?.(id);
    });
  }

  private pick(): number | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const roots = [...this.gifts.values()].map((g) => g.parts.root);
    const hits = this.raycaster.intersectObjects(roots, true);
    for (const h of hits) {
      const id = h.object.userData.giftId;
      if (typeof id === 'number') return id;
    }
    // generous touch target: nearest gift to the ray within a small screen radius
    let best: number | null = null, bd = 0.05;
    const v = new THREE.Vector3();
    for (const g of this.gifts.values()) {
      g.parts.body.getWorldPosition(v);
      v.project(this.camera);
      const d = Math.hypot(v.x - this.pointer.x, (v.y - this.pointer.y) * 0.75);
      if (d < bd) { bd = d; best = g.info.id; }
    }
    return best;
  }

  /** Screen position (CSS px) of a gift's tag point, or null if behind the camera. */
  screenOf(id: number): { x: number; y: number } | null {
    const g = this.gifts.get(id);
    if (!g) return null;
    const v = new THREE.Vector3();
    g.parts.body.getWorldPosition(v);
    v.y += isOrnament(g.info.style) ? 0.05 : g.parts.height + 0.05;
    v.project(this.camera);
    if (v.z > 1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top };
  }

  /* ================================================================ loop */

  private resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // phones: lift the tree into the top half so the controls never cover it
    this.offYTarget = w / h < 0.9 && !this.decor ? h * this.lift : 0;
    this.applyOffset();
    const pr = this.renderer.getPixelRatio();
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.bloom.resolution.set((w * pr) / (this.lowPower ? 2 : 1), (h * pr) / (this.lowPower ? 2 : 1));
    }
    this.fallU.uScale.value = (h * pr) / 900;
    this.lens?.uniforms.uRes.value.set(w * pr, h * pr);
    const lm = this.tree?.lightPoints.material as THREE.ShaderMaterial | undefined;
    if (lm) lm.uniforms.uScale.value = (h * pr) / 900;
  };

  private paused = false;
  setPaused(p: boolean) { this.paused = p; }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused) { this.clock.getDelta(); return; }
    const rawDt = this.clock.getDelta();
    this.adapt(rawDt);
    const dt = Math.min(rawDt, 1 / 20);
    const t = this.clock.elapsedTime;
    this.skyU.uTime.value = t;
    this.snowU.uTime.value = t;
    this.fallU.uTime.value = t;
    this.lens.uniforms.uTime.value = t;
    this.tree.update(t);
    for (const ch of this.characters) ch.update(t);
    this.stepDecor();
    for (const g of this.gifts.values()) {
      if (g.popAt == null) continue;
      const p = THREE.MathUtils.clamp((t - g.popAt) / 0.45, 0, 1);
      const s = p <= 0 ? 0.0001 : 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2);
      g.parts.root.scale.setScalar(Math.max(0.0001, s));
      if (p >= 1) { g.parts.root.scale.setScalar(1); g.popAt = undefined; }
    }
    if (this.powerT < 1) { this.powerT = Math.min(1, this.powerT + dt / 2.6); this.tree.setPower(ease.inOutCubic(Math.max(0, this.powerT))); }
    if (Math.abs(this.offY - this.offYTarget) > 0.5) { this.offY += (this.offYTarget - this.offY) * Math.min(1, dt * 3.2); this.applyOffset(); }
    else if (this.offY !== this.offYTarget) { this.offY = this.offYTarget; this.applyOffset(); }

    if (this.returnAt && t > this.returnAt && !this.camTween) { this.returnAt = 0; this.frameDefault(); }
    if (this.camTween) {
      const ct = this.camTween;
      ct.t += dt;
      const k = ease.inOutCubic(Math.min(1, ct.t / ct.dur));
      this.camera.position.lerpVectors(ct.fromPos, ct.toPos, k);
      this.controls.target.lerpVectors(ct.fromTarget, ct.toTarget, k);
      if (ct.t >= ct.dur) this.camTween = null;
    } else if (!this.controls.autoRotate && t - this.idleSince > 6 && this.idleSince > 0) {
      this.controls.autoRotate = true;
    }
    this.controls.update();

    // hover
    if (this.pointerInside && !this.camTween) {
      const id = this.pick();
      if (id !== this.hoverId) { this.hoverId = id; this.events.onHover?.(id); this.canvas.style.cursor = id != null ? 'pointer' : 'grab'; }
    }

    for (const g of this.gifts.values()) this.stepGift(g, dt, t);
    this.updateOccluders();
    this.stepParticles(dt);
    this.composer.render(dt);
  };

  private occP = new THREE.Vector3();
  private updateOccluders() {
    const occ = this.snowU.uOcc.value;
    let i = 0;
    for (const g of this.gifts.values()) {
      if (i >= occ.length) break;
      const foot = g.parts.root.userData.foot as number | undefined;
      if (!foot || !g.parts.root.visible) continue;
      g.parts.body.getWorldPosition(this.occP);
      const lift = Math.max(0, this.occP.y - groundY(this.occP.x, this.occP.z)); // softens while it drops in
      const k = Math.exp(-lift * 2.5);
      // the tree lights throw each box shadow outward, away from the trunk
      const d = Math.hypot(this.occP.x, this.occP.z) || 1;
      const push = foot * 0.35;
      occ[i++].set(this.occP.x + (this.occP.x / d) * push, this.occP.z + (this.occP.z / d) * push, foot * (1.55 + lift * 0.6), 0.8 * k);
    }
    for (; i < occ.length; i++) occ[i].set(0, 0, 0, 0);
  }

  /** Adaptive resolution: if frames run slow for ~2s, step the pixel ratio down (never below 1). */
  private adapt(dt: number) {
    if (dt > 0.5 || document.hidden) return; // tab switches, stalls
    this.perf.acc += dt; this.perf.n++;
    if (this.perf.acc < 2) return;
    const avg = this.perf.acc / this.perf.n;
    this.perf.acc = 0; this.perf.n = 0;
    const pr = this.renderer.getPixelRatio();
    if (avg > 1 / 40 && pr > 1) {
      this.renderer.setPixelRatio(Math.max(1, +(pr - 0.25).toFixed(2)));
      this.resize();
    } else if (avg < 1 / 58 && pr < this.perf.maxPr) {
      this.renderer.setPixelRatio(Math.min(this.perf.maxPr, +(pr + 0.25).toFixed(2)));
      this.resize();
    }
  }

  private stepGift(g: GiftObj, dt: number, t: number) {
    const p = g.parts;
    const orn = isOrnament(g.info.style);
    // drop-in
    if (g.drop) {
      const d = g.drop;
      d.t += dt;
      if (orn) {
        const k = Math.min(1, d.t / 1.05);
        p.root.position.lerpVectors(d.from, g.anchor, ease.outBack(k));
        p.root.position.y += Math.sin(k * Math.PI) * 0.5;
        if (k >= 1) { g.drop = undefined; g.vx = 2.6; g.vz = -1.2; this.burstMotes(g.anchor.clone().add(new THREE.Vector3(0, -0.15, 0)), 46); this.events.onLand?.(g.info.id, 'ornament'); this.returnAt = t + 3.2; }
      } else {
        d.vy -= 13 * dt;
        p.root.position.y += d.vy * dt;
        p.root.position.x = g.anchor.x; p.root.position.z = g.anchor.z;
        if (p.root.position.y <= g.anchor.y) {
          p.root.position.y = g.anchor.y;
          if (!d.landed) { d.landed = true; this.burstMotes(g.anchor.clone().add(new THREE.Vector3(0, 0.1, 0)), 50); this.events.onLand?.(g.info.id, 'box'); this.returnAt = t + 3.2; }
          d.squash = Math.min(0.35, Math.abs(d.vy) * 0.05);
          d.vy = -d.vy * 0.28;
          if (Math.abs(d.vy) < 0.4) { g.drop = undefined; p.root.position.y = g.anchor.y; }
        }
        if (d.squash > 0) d.squash = Math.max(0, d.squash - dt * 1.6);
        p.body.scale.set(1 + d.squash * 0.5, 1 - d.squash, 1 + d.squash * 0.5);
      }
    } else if (!g.busy && !orn) {
      p.body.scale.lerp(new THREE.Vector3(1, 1, 1), 0.2);
    }

    // hover lift + warm rim glow
    const target = this.hoverId === g.info.id ? 1 : 0;
    g.hover += (target - g.hover) * Math.min(1, dt * 10);
    if (!g.busy) {
      const opened = g.info.opened ? 0.18 : 0;
      const ready = !g.info.locked && g.info.readable && !g.info.opened ? 0.12 + 0.1 * Math.sin(t * 2.4 + g.phase) : 0;
      p.glowMats.forEach((m) => { m.emissiveIntensity = g.hover * 0.45 + ready + opened; });
      if (orn) p.body.scale.setScalar(1 + g.hover * 0.1);
      else p.body.position.y = g.hover * 0.07;
    }

    // pendulum sway for ornaments + rattle
    g.rattleT += dt;
    const rat = g.rattleAmp * Math.exp(-g.rattleT * 6) * Math.sin(g.rattleT * 42);
    if (orn) {
      const wind = Math.sin(t * 0.8 + g.phase) * 0.35 + Math.sin(t * 1.9 + g.phase * 2) * 0.15;
      const K = 16, C = 1.3;
      g.vx += (-K * g.ax - C * g.vx + wind) * dt;
      g.vz += (-K * g.az - C * g.vz + wind * 0.4) * dt;
      g.ax += g.vx * dt; g.az += g.vz * dt;
      p.pivot.rotation.set(g.ax * 0.5, 0, g.az * 0.5);
      if (!g.busy) p.body.rotation.y = rat * 0.6 + Math.sin(t * 0.5 + g.phase) * 0.25;
    } else if (!g.busy) {
      p.body.rotation.z = rat * 0.14;
      p.body.rotation.x = rat * 0.07;
      p.body.position.y += Math.max(0, rat) * 0.05;
    }
  }

  /* ================================================================ export helpers */

  /** Render a high-res frame of the scene from the current camera into a canvas. */
  snapshot(w: number, h: number): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const pr = this.renderer.getPixelRatio();
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const aspect = this.camera.aspect;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const vo = this.camera.view?.enabled ? { ...this.camera.view } : null;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const ls = this.tree.lightPoints.material as THREE.ShaderMaterial;
    const prevL = ls.uniforms.uScale.value, prevF = this.fallU.uScale.value;
    ls.uniforms.uScale.value = h / 900; this.fallU.uScale.value = h / 900;
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
    this.composer.render(0);
    out.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0, w, h);
    ls.uniforms.uScale.value = prevL; this.fallU.uScale.value = prevF;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(size.x, size.y, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    this.camera.aspect = aspect;
    if (vo) this.camera.setViewOffset(vo.fullWidth, vo.fullHeight, vo.offsetX, vo.offsetY, vo.width, vo.height);
    this.camera.updateProjectionMatrix();
    return out;
  }

  /** Little portraits of the 8 gifts in the current mood, for the picker. */
  thumbnails(size = 160): HTMLCanvasElement[] {
    const scene = new THREE.Scene();
    scene.environment = this.scene.environment;
    scene.environmentIntensity = 0.9;
    const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(2, 3, 4);
    const rim = new THREE.PointLight(this.theme.lights.color, 6, 6); rim.position.set(-1.5, 1, -1);
    scene.add(key, rim, new THREE.AmbientLight('#ffffff', 0.35));
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const px = new Uint8Array(size * size * 4);
    const out: HTMLCanvasElement[] = [];
    for (let s = 0; s < 8; s++) {
      const parts = buildGift(s, this.theme, 7 + s);
      const orn = isOrnament(s);
      const box = new THREE.Box3().setFromObject(parts.root);
      const ctr = box.getCenter(new THREE.Vector3());
      const sz = box.getSize(new THREE.Vector3()).length();
      parts.root.position.sub(ctr);
      parts.root.rotation.y = orn ? 0 : -0.55;
      scene.add(parts.root);
      cam.position.set(0, orn ? 0.05 : sz * 0.55, sz * (orn ? 1.55 : 1.45));
      cam.lookAt(0, 0, 0);
      parts.glowMats.forEach((m) => (m.emissiveIntensity = 0));
      const prevTone = this.renderer.toneMapping;
      this.renderer.setRenderTarget(rt);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear();
      this.renderer.render(scene, cam);
      this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      this.renderer.setRenderTarget(null);
      this.renderer.toneMapping = prevTone;
      const c = document.createElement('canvas'); c.width = c.height = size;
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      ctx.putImageData(img, 0, 0);
      out.push(c);
      scene.remove(parts.root);
      disposeGift(parts);
    }
    rt.dispose();
    this.renderer.setClearColor(0x000000, 1);
    return out;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.controls.dispose();
    this.clearGifts();
    this.renderer.dispose();
    this.pmrem.dispose();
    this.envRT?.dispose();
  }
}


export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
