import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, sprigTexture } from './textures';
import type { ThemeDef } from './themes';

/* ------------------------------------------------------------------ ground */

/** Sculpted snow mound with soft undulations, gentle near the tree so gifts sit flat. */
export function groundY(x: number, z: number) {
  const r = Math.hypot(x, z);
  const mound = 0.24 * Math.exp(-(r * r) / 10);
  const far = THREE.MathUtils.smoothstep(r, 2.6, 7);
  const und =
    0.16 * Math.sin(x * 0.42 + 1.3) * Math.cos(z * 0.37 - 0.4) +
    0.07 * Math.sin(x * 1.1 + z * 0.8) +
    0.05 * Math.cos(z * 1.4 - x * 0.5);
  return mound + und * far - 0.18 * THREE.MathUtils.smoothstep(r, 12, 26);
}

export const BASE_Y = groundY(0, 0);
const Y0 = BASE_Y + 0.62; // lowest skirt of foliage
const YTOP = BASE_Y + 5.0;
const RMAX = 1.95;
const TIERS = 11;

/** Outer silhouette radius at height y. */
export function silhouetteR(y: number) {
  const t = THREE.MathUtils.clamp((y - Y0) / (YTOP - Y0), 0, 1);
  return RMAX * Math.pow(1 - t, 1.08) + 0.1;
}

export type TreeBuild = {
  group: THREE.Group;
  anchors: THREE.Vector3[];
  update: (t: number) => void;
  setTheme: (th: ThemeDef) => void;
  lightPoints: THREE.Points;
  /** 0 = dark tree, 1 = fully lit. Bulbs come on one by one, the star last. */
  setPower: (p: number) => void;
  /** the loading screen: garland winds up the tree (0..1), then the star goes on top (0..1) */
  setDecor: (garland: number, star: number) => void;
};

type Bough = { o: THREE.Vector3; yaw: number; pitch: number; len: number; droop: number; tier: number };

/** Point and tangent along a bough's droop curve. */
function along(b: Bough, t: number, out = new THREE.Vector3(), tan?: THREE.Vector3) {
  const h = b.len * t * Math.cos(b.pitch);
  const v = b.len * t * Math.sin(b.pitch) - b.droop * b.len * t * t;
  out.set(Math.cos(b.yaw) * h, v, -Math.sin(b.yaw) * h).add(b.o);
  if (tan) {
    const dh = b.len * Math.cos(b.pitch);
    const dv = b.len * Math.sin(b.pitch) - 2 * b.droop * b.len * t;
    tan.set(Math.cos(b.yaw) * dh, dv, -Math.sin(b.yaw) * dh).normalize();
  }
  return out;
}

/** Sprig card: two crossed planes, base at origin, pointing +X. */
export function sprigCard() {
  const planeA = new THREE.PlaneGeometry(1, 0.5); planeA.translate(0.5, 0, 0); planeA.rotateX(-Math.PI / 2);
  const planeB = new THREE.PlaneGeometry(1, 0.34); planeB.translate(0.5, 0, 0);
  const card = mergeGeometries([planeA, planeB])!;
  planeA.dispose(); planeB.dispose();
  return card;
}
let _sprig: THREE.Texture | null = null;
export const sharedSprigTex = () => (_sprig ??= sprigTexture());

/** Orientation for a sprig pointing along dir, its flat card facing up. */
export function sprigQuat(dir: THREE.Vector3, roll: number, out = new THREE.Quaternion()) {
  const x = dir.clone().normalize();
  const y = new THREE.Vector3(0, 1, 0).addScaledVector(x, -x.y).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return out.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll));
}

export function buildTree(theme: ThemeDef, halo: THREE.Texture, quality: 'high' | 'low' = 'high'): TreeBuild {
  const group = new THREE.Group();
  const r = rng(20261225);

  /* ---------------- skeleton: tiers of drooping boughs spiralling up the trunk */
  const boughs: Bough[] = [];
  for (let i = 0; i < TIERS; i++) {
    const f = i / TIERS;
    const yTip = Y0 + (YTOP - Y0 - 0.25) * Math.pow(f, 0.95);
    const tierR = silhouetteR(yTip) * (0.98 + r() * 0.06);
    const n = Math.round(5 + 11 * (1 - f));
    const off = r() * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      const len = tierR * (0.9 + r() * 0.18);
      const droop = 0.18 + r() * 0.12 + (1 - f) * 0.06;
      const attachY = yTip + droop * len + len * 0.12 + 0.05;
      boughs.push({
        o: new THREE.Vector3(0, attachY + (r() - 0.5) * 0.06, 0),
        yaw: off + (j / n) * Math.PI * 2 + (r() - 0.5) * 0.4,
        pitch: 0.12 + r() * 0.06,
        len, droop, tier: i,
      });
    }
  }

  const card = sprigCard();

  type Sprig = { p: THREE.Vector3; dir: THREE.Vector3; size: number; t: number; inner: boolean; snow: number; tip: boolean };
  const sprigs: Sprig[] = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3();
  const density = quality === 'high' ? 1 : 0.62;
  for (const b of boughs) {
    const steps = Math.max(3, Math.round((b.len / 0.11) * density));
    for (let k = 1; k <= steps; k++) {
      const t = 0.18 + (k / steps) * 0.82;
      along(b, t, P, T);
      const size = (0.26 + 0.3 * Math.min(1, b.len / 1.4)) * (0.85 + r() * 0.3) * (1.05 - t * 0.3);
      for (const side of [-1, 1]) {
        const spread = (0.55 + r() * 0.5) * side;
        const d = T.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
        d.y -= 0.12 + r() * 0.2; // sprigs hang a little
        sprigs.push({ p: P.clone(), dir: d.normalize(), size, t, inner: false, snow: 0, tip: false });
      }
    }
    // leading tip sprig, a touch upturned, often snow-dusted
    along(b, 0.97, P, T);
    T.y += 0.08;
    sprigs.push({ p: P.clone(), dir: T.clone().normalize(), size: 0.34 + r() * 0.12, t: 1, inner: false, snow: r() < 0.55 ? 0.35 + r() * 0.35 : 0, tip: true });
  }
  // inner fill so you never see through to the sky
  const fill = Math.round(700 * density);
  for (let i = 0; i < fill; i++) {
    const y = Y0 + 0.05 + r() * (YTOP - Y0 - 0.3);
    const a = r() * Math.PI * 2;
    const rad = silhouetteR(y) * (0.25 + r() * 0.5);
    const p = new THREE.Vector3(Math.cos(a) * rad, y, -Math.sin(a) * rad);
    const d = new THREE.Vector3(Math.cos(a), -0.25 - r() * 0.2, -Math.sin(a)).normalize();
    sprigs.push({ p, dir: d, size: 0.5 + r() * 0.3, t: 0.3, inner: true, snow: 0, tip: false });
  }
  // leader
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    sprigs.push({ p: new THREE.Vector3(0, YTOP - 0.35, 0), dir: new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize(), size: 0.42, t: 1, inner: false, snow: 0.2, tip: true });
  }
  // snow on the upper faces of outer sprigs in the top two-thirds
  for (const s of sprigs) {
    if (!s.inner && !s.tip && s.t > 0.55 && r() < 0.28) s.snow = 0.18 + r() * 0.3;
  }

  const sprigTex = sharedSprigTex();
  const windU = { value: 0 };
  const foliageMat = new THREE.MeshStandardMaterial({
    map: sprigTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  foliageMat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;\nvarying float vTip;')
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
         // soft volumetric shading: bend card normals toward the outward direction of the crown
         vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
         vec3 radial = vec3(ip.x, 0.0, ip.z);
         vec3 outN = normalize(radial + vec3(0.0, 0.45 + 0.25 * length(radial), 0.0) + vec3(0.0, 0.0001, 0.0));
         vec3 cardN = normalize(mat3(instanceMatrix) * objectNormal);
         transformedNormal = normalize(normalMatrix * normalize(mix(outN, cardN, 0.22)));`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
         float h = length(mvPosition.xz);
         float ph = mvPosition.y * 1.3 + mvPosition.x * 0.7 + mvPosition.z * 0.4;
         float reach = position.x * (0.4 + h * 0.6);
         mvPosition.x += (sin(uWind * 1.1 + ph) * 0.6 + sin(uWind * 2.7 + ph * 1.9) * 0.2) * reach * 0.035;
         mvPosition.z += cos(uWind * 0.9 + ph) * reach * 0.028;
         mvPosition.y += sin(uWind * 1.7 + ph * 2.0) * reach * 0.015;
         vTip = position.x;
         mvPosition = modelViewMatrix * mvPosition;
         gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTip;')
      // card normals are synthetic: don't flip them on back faces
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // self-shadow toward the twig base, lighter new growth at the tip
         diffuseColor.rgb *= mix(0.42, 1.08, smoothstep(0.0, 0.95, vTip));`,
      );
  };

  const foliage = new THREE.InstancedMesh(card, foliageMat, sprigs.length);
  foliage.name = 'foliage';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  const xAxis = new THREE.Vector3(), yAxis = new THREE.Vector3(), zAxis = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  sprigs.forEach((s, i) => {
    xAxis.copy(s.dir);
    zAxis.copy(up).addScaledVector(xAxis, -up.dot(xAxis)).normalize(); // up, orthogonal to the sprig
    yAxis.crossVectors(zAxis, xAxis).normalize();
    m.makeBasis(xAxis, zAxis, yAxis.negate());
    q.setFromRotationMatrix(m);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (r() - 0.5) * 0.7));
    sc.set(s.size, s.size, s.size * (0.8 + r() * 0.4));
    foliage.setMatrixAt(i, m.compose(s.p, q, sc));
  });
  foliage.frustumCulled = false;
  group.add(foliage);

  // trunk + a dark heart so deep gaps read as shadow, not sky
  const barkTex = barkTexture();
  const bark = new THREE.MeshStandardMaterial({ color: '#8a6a52', map: barkTex, bumpMap: barkTex, bumpScale: 2.2, roughness: 0.96 });
  const TH = YTOP - BASE_Y;
  const tg = new THREE.CylinderGeometry(0.05, 0.17, TH, 18, 24, true);
  {
    // root flare into the snow + a trunk that is never perfectly round
    const p = tg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const f = (y + TH / 2) / TH; // 0 at the snow, 1 at the top
      const a = Math.atan2(z, x);
      const flare = 1 + 0.75 * Math.exp(-f * 22) * (0.75 + 0.25 * Math.sin(a * 5 + 1.3));
      const wob = 1 + 0.06 * Math.sin(a * 3 + f * 9) + 0.04 * Math.sin(a * 7 - f * 15);
      p.setX(i, x * flare * wob); p.setZ(i, z * flare * wob);
    }
    tg.computeVertexNormals();
    const uv = tg.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 6);
  }
  const trunk = new THREE.Mesh(tg, bark);
  trunk.position.y = BASE_Y + TH / 2 - 0.04;
  group.add(trunk);
  // dark heart: open-ended and tucked up inside the boughs, so it deepens gaps without showing a base plate
  const heart = new THREE.Mesh(
    new THREE.ConeGeometry(RMAX * 0.34, YTOP - Y0 - 0.6, 14, 1, true),
    new THREE.MeshBasicMaterial({ color: '#030805' }),
  );
  heart.position.y = Y0 + (YTOP - Y0) / 2 + 0.15;
  group.add(heart);

  /* ---------------- fairy lights on the outer sprigs */
  const LIGHTS = quality === 'high' ? 260 : 190;
  const lp: number[] = [], lphase: number[] = [], lsize: number[] = [], lpick: number[] = [];
  const outer = sprigs.filter((s) => !s.inner && s.t > 0.45);
  let guard = 0;
  while (lp.length / 3 < LIGHTS && guard++ < 40000) {
    const s = outer[Math.floor(r() * outer.length)];
    const p = s.p.clone().addScaledVector(s.dir, s.size * (0.3 + r() * 0.5));
    if (Math.hypot(p.x, p.z) < silhouetteR(p.y) * 0.7) continue;
    p.y += 0.02;
    let ok = true;
    for (let k = 0; k < lp.length; k += 3) {
      const dx = lp[k] - p.x, dy = lp[k + 1] - p.y, dz = lp[k + 2] - p.z;
      if (dx * dx + dy * dy + dz * dz < 0.06) { ok = false; break; }
    }
    if (!ok) continue;
    lp.push(p.x, p.y, p.z);
    lphase.push(r() * 100);
    lsize.push(0.95 + r() * 0.55);
    lpick.push(r());
  }
  const lcol = new Float32Array(lp.length);
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lightGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(lphase, 1));
  lightGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(lsize, 1));
  const lcolAttr = new THREE.BufferAttribute(lcol, 3);
  lightGeo.setAttribute('aColor', lcolAttr);
  const lightU = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(theme.lights.color) },
    uMap: { value: halo },
    uScale: { value: 1 },
    uWind: windU,
    uPower: { value: 1 },
  };
  const lightMat = new THREE.ShaderMaterial({
    uniforms: lightU,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aPhase; attribute float aSize; attribute vec3 aColor;
      uniform float uTime; uniform float uScale; uniform float uWind; uniform float uPower;
      varying float vB; varying vec3 vCol;
      void main(){
        vec3 p = position;
        float ph = p.y * 1.3 + p.x * 0.7 + p.z * 0.4;
        float reach = 0.3 * (0.4 + length(p.xz) * 0.6);
        p.x += (sin(uWind * 1.1 + ph) * 0.6 + sin(uWind * 2.7 + ph * 1.9) * 0.2) * reach * 0.035;
        p.z += cos(uWind * 0.9 + ph) * reach * 0.028;
        float tw = 0.6 + 0.28 * sin(uTime * (0.6 + fract(aPhase) * 0.9) + aPhase)
                       + 0.12 * sin(uTime * 3.1 + aPhase * 3.1);
        // a slow chase spiralling up the tree, like a real light controller
        float spiral = atan(position.z, position.x) * 0.5 + position.y * 1.6;
        float chase = smoothstep(0.75, 1.0, sin(spiral - uTime * 2.2));
        float order = fract(aPhase * 0.6180339) * 0.8;          // each bulb's turn to switch on
        float on = smoothstep(order, order + 0.08, uPower);
        float pop = 1.0 + 0.8 * smoothstep(order, order + 0.03, uPower) * (1.0 - smoothstep(order + 0.03, order + 0.14, uPower));
        vB = (tw + chase * 0.9) * on * pop;
        vCol = aColor;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale * (0.55 + 0.3 * tw) * (340.0 / -mv.z) * pop;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform sampler2D uMap; varying float vB; varying vec3 vCol;
      void main(){
        float a = texture2D(uMap, gl_PointCoord).a;
        float core = smoothstep(0.55, 1.0, a);
        vec3 c = mix(vCol * 3.4, mix(vCol, vec3(1.0), 0.55) * 4.6, core);
        gl_FragColor = vec4(c * a * vB, a * vB);
      }`,
  });
  const lightPoints = new THREE.Points(lightGeo, lightMat);
  lightPoints.name = 'fairy-lights';
  lightPoints.frustumCulled = false;
  group.add(lightPoints);

  /* ---------------- beaded garland swagging round the tree */
  const BEADS = quality === 'high' ? 900 : 560;
  const beadGeo = new THREE.SphereGeometry(0.026, 10, 8);
  const beadMat = new THREE.MeshPhysicalMaterial({ roughness: 0.18, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.1 });
  const beads = new THREE.InstancedMesh(beadGeo, beadMat, BEADS);
  const beadT: number[] = [];
  {
    const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1);
    const turns = 4.6, yA = Y0 + 0.35, yB = YTOP - 0.55;
    const swags = 7; // dips between "pins" on every turn
    for (let i = 0; i < BEADS; i++) {
      const t = i / (BEADS - 1);
      const a = t * turns * Math.PI * 2;
      const yy = yA + (yB - yA) * t;
      const dip = Math.pow(Math.abs(Math.sin(a * swags * 0.5)), 0.7); // 0 at a pin, 1 mid-swag
      const y = yy - dip * 0.17;
      const rad = silhouetteR(y) * (0.97 - dip * 0.05) + 0.03;
      m4.compose(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad), q0, sc);
      beads.setMatrixAt(i, m4);
      beadT.push(i);
    }
  }
  beads.frustumCulled = false;
  group.add(beads);

  /* ---------------- star topper */
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 === 0 ? 0.24 : 0.1;
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  const starGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.018, bevelSegments: 3 });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({ color: theme.metal, metalness: 0.9, roughness: 0.25, emissive: new THREE.Color(theme.lights.color), emissiveIntensity: 1.6 });
  const star = new THREE.Mesh(starGeo, starMat);
  star.position.set(0, YTOP + 0.2, 0);
  group.add(star);
  const starHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, color: theme.lights.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
  starHalo.scale.setScalar(1.3);
  starHalo.position.copy(star.position);
  group.add(starHalo);

  /* ---------------- warm light from inside the tree */
  const glow = new THREE.PointLight(theme.lights.color, 4, 8, 1.3);
  glow.position.set(0, BASE_Y + 2.2, 0);
  group.add(glow);
  const glowLow = new THREE.PointLight(theme.lights.color, 3, 5, 1.5);
  glowLow.position.set(0, BASE_Y + 0.8, 0.9);
  group.add(glowLow);

  /* ---------------- ornament anchors: just under bough tips, farthest-point ordered */
  const candidates = boughs
    .filter((b) => b.tier <= 9 && b.len > 0.28)
    .map((b) => {
      const p = along(b, 1.0);
      const out = new THREE.Vector3(p.x, 0, p.z).normalize();
      return p.addScaledVector(out, 0.1).add(new THREE.Vector3(0, -0.06, 0));
    });
  const anchors: THREE.Vector3[] = [];
  const score0 = (p: THREE.Vector3) => p.z - Math.abs(p.y - (BASE_Y + 2.4)) * 0.7;
  const first = candidates.reduce((a, b) => (score0(b) > score0(a) ? b : a));
  anchors.push(first);
  const remaining = candidates.filter((p) => p !== first);
  while (anchors.length < 60 && remaining.length) {
    let bi = 0, bd = -1;
    for (let i = 0; i < remaining.length; i++) {
      let md = Infinity;
      for (const a of anchors) md = Math.min(md, a.distanceToSquared(remaining[i]));
      const s = md * (1 + 0.45 * Math.max(0, remaining[i].z / RMAX));
      if (s > bd) { bd = s; bi = i; }
    }
    anchors.push(remaining.splice(bi, 1)[0]);
  }

  /* ---------------- theme: per-sprig tint, snow dusting */
  const cDeep = new THREE.Color(), cMid = new THREE.Color(), cTip = new THREE.Color(), cSnow = new THREE.Color(), c = new THREE.Color();
  const jit = sprigs.map(() => r());
  function setTheme(th: ThemeDef) {
    cDeep.set(th.needles.deep); cMid.set(th.needles.mid); cTip.set(th.needles.tip); cSnow.set(th.snow.base);
    // texture is already green; tint toward the mood relative to a neutral mid-green
    const ref = new THREE.Color('#5a8a5e');
    sprigs.forEach((s, i) => {
      c.copy(s.inner ? cDeep : cMid).lerp(cTip, s.inner ? 0 : THREE.MathUtils.smoothstep(s.t, 0.5, 1.0) * 0.7);
      c.r /= ref.r * 0.55; c.g /= ref.g * 0.55; c.b /= ref.b * 0.55;
      const j = jit[i] - 0.5;
      c.offsetHSL(j * 0.02, j * 0.08, j * 0.06);
      if (s.inner) c.multiplyScalar(0.55);
      if (s.snow > 0) c.lerp(cSnow.clone().multiplyScalar(2.2), s.snow);
      foliage.setColorAt(i, c);
    });
    if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;
    lightU.uColor.value.set(th.lights.color);
    const bc = th.lights.bulbs.map((h) => new THREE.Color(h));
    for (let i = 0; i < lpick.length; i++) {
      const col = bc[Math.floor(lpick[i] * bc.length) % bc.length];
      lcol[i * 3] = col.r; lcol[i * 3 + 1] = col.g; lcol[i * 3 + 2] = col.b;
    }
    lcolAttr.needsUpdate = true;
    const ga = new THREE.Color(th.garland[0]), gb = new THREE.Color(th.garland[1]);
    beadT.forEach((i) => beads.setColorAt(i, i % 3 === 2 ? gb : ga));
    if (beads.instanceColor) beads.instanceColor.needsUpdate = true;
    starMat.color.set(th.metal);
    starMat.emissive.set(th.lights.color);
    (starHalo.material as THREE.SpriteMaterial).color.set(th.lights.color);
    glow.color.set(th.lights.color);
    glowLow.color.set(th.lights.color);
    glow.intensity = 3 + th.lights.warmth * 1.4;
    glowBase = 5.5 + th.lights.warmth * 2.2;
    setPower(power);
  }
  let power = 1, glowBase = 6, starIn = 1;
  function setDecor(garland: number, s: number) {
    beads.count = Math.round(THREE.MathUtils.clamp(garland, 0, 1) * BEADS);
    starIn = THREE.MathUtils.clamp(s, 0, 1);
    // drops onto the top with a little overshoot
    const k = starIn < 1 ? 1 + 2.7 * Math.pow(starIn - 1, 3) + 1.7 * Math.pow(starIn - 1, 2) : 1;
    star.scale.setScalar(Math.max(0.0001, k));
    star.visible = starIn > 0;
    setPower(power);
  }
  function setPower(p: number) {
    power = p;
    lightU.uPower.value = p;
    const star = THREE.MathUtils.smoothstep(p, 0.82, 1) * starIn;
    starMat.emissiveIntensity = 0.08 + 2.1 * star;
    (starHalo.material as THREE.SpriteMaterial).opacity = 0.7 * star;
    glow.intensity = glowBase * (0.15 + 0.85 * p);
    glowLow.intensity = 5 * (0.15 + 0.85 * p);
  }
  setTheme(theme);

  function update(t: number) {
    windU.value = t;
    lightU.uTime.value = t;
    star.rotation.y = Math.sin(t * 0.4) * 0.35;
    starHalo.scale.setScalar(1.25 + Math.sin(t * 1.3) * 0.06 + Math.sin(t * 3.1) * 0.025);
  }

  return { group, anchors, update, setTheme, lightPoints, setPower, setDecor };
}

/* ------------------------------------------------------------------ gift box slots */

/** 24 spots in the snow around the trunk, front-facing inner ones first. */
export const BOX_SLOTS: { x: number; z: number; yaw: number }[] = (() => {
  const r = rng(1225);
  const rings = [
    { n: 7, rad: 1.3, start: 0.12 },
    { n: 9, rad: 2.0, start: 0.3 },
    { n: 8, rad: 2.65, start: 0.05 },
  ];
  const all: { x: number; z: number; yaw: number; score: number }[] = [];
  rings.forEach((ring, ri) => {
    for (let i = 0; i < ring.n; i++) {
      const a = ring.start + (i / ring.n) * Math.PI * 2 + (r() - 0.5) * 0.25;
      const rad = ring.rad + (r() - 0.5) * 0.22;
      const x = Math.sin(a) * rad, z = Math.cos(a) * rad;
      all.push({ x, z, yaw: (r() - 0.5) * 0.9, score: z / rad - ri * 0.7 + r() * 0.15 });
    }
  });
  return all.sort((a, b) => b.score - a.score).map(({ x, z, yaw }) => ({ x, z, yaw }));
})();

/** Pine bark painted in code: vertical plates split by dark furrows, with lichen-grey highlights. */
function barkTexture() {
  const W = 128, H = 512, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  let s = 41;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  x.fillStyle = '#5a4030'; x.fillRect(0, 0, W, H);
  // plates
  for (let i = 0; i < 70; i++) {
    const px = r() * W, py = r() * H, pw = 10 + r() * 18, ph = 30 + r() * 70;
    const l = 70 + r() * 40;
    x.fillStyle = 'rgb(' + l + ',' + Math.round(l * 0.74) + ',' + Math.round(l * 0.56) + ')';
    x.beginPath(); x.ellipse(px, py, pw / 2, ph / 2, (r() - 0.5) * 0.15, 0, Math.PI * 2); x.fill();
    if (px < pw) { x.beginPath(); x.ellipse(px + W, py, pw / 2, ph / 2, 0, 0, Math.PI * 2); x.fill(); }
  }
  // furrows
  x.strokeStyle = 'rgba(18,10,6,0.85)';
  for (let i = 0; i < 16; i++) {
    let fx = (i / 16) * W + r() * 6;
    x.lineWidth = 1.5 + r() * 2.5;
    x.beginPath(); x.moveTo(fx, 0);
    for (let y = 0; y <= H; y += 16) { fx += (r() - 0.5) * 5; x.lineTo(fx, y); }
    x.stroke();
  }
  // lichen and frost flecks
  for (let i = 0; i < 260; i++) {
    x.fillStyle = r() < 0.5 ? 'rgba(160,165,150,0.12)' : 'rgba(10,6,4,0.25)';
    x.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
