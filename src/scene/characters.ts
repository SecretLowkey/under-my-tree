import * as THREE from 'three';
import { groundY } from './tree';
import { rng } from './textures';

/* Christmas characters and props for the clearing, all modelled in code. */

const stripeCache = new Map<string, THREE.CanvasTexture>();
/** Diagonal stripes for scarves and candy canes. */
function stripes(a: string, b: string, n = 6, diag = 0.6) {
  const key = a + b + n + diag;
  const hit = stripeCache.get(key);
  if (hit) return hit;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = a; x.fillRect(0, 0, S, S);
  x.fillStyle = b;
  const w = S / n;
  for (let i = -n; i < n * 2; i += 2) {
    x.beginPath();
    x.moveTo(i * w, 0); x.lineTo(i * w + w, 0);
    x.lineTo(i * w + w - S * diag, S); x.lineTo(i * w - S * diag, S);
    x.fill();
  }
  // knit / sugar texture
  for (let i = 0; i < 900; i++) {
    x.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    x.fillRect(Math.random() * S, Math.random() * S, 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  stripeCache.set(key, t);
  return t;
}

/** A lumpy hand-packed snowball: a sphere pushed in and out by low-frequency noise. */
function snowball(R: number, seed: number) {
  const g = new THREE.SphereGeometry(R, 40, 28);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const r = rng(seed);
  const k = [r() * 6, r() * 6, r() * 6];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const bump =
      0.035 * Math.sin(n.x * 4 + k[0]) * Math.cos(n.y * 5 + k[1]) +
      0.02 * Math.sin(n.z * 9 + n.x * 7 + k[2]) +
      0.008 * Math.sin(n.y * 23 + n.z * 19);
    v.multiplyScalar(1 + bump);
    if (v.y < -R * 0.75) v.y = -R * 0.75 + (v.y + R * 0.75) * 0.25; // packed flat where it sits
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export type Character = { group: THREE.Group; update(t: number): void };

export function buildSnowman(x: number, z: number, facing: number): Character {
  const group = new THREE.Group();
  const y0 = groundY(x, z);
  group.position.set(x, y0 - 0.04, z);
  group.rotation.y = facing;

  const snow = new THREE.MeshPhysicalMaterial({ color: '#f2f6f8', roughness: 0.85, sheen: 0.6, sheenColor: new THREE.Color('#dfefff'), sheenRoughness: 0.5 });
  const coal = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6, metalness: 0.1 });
  const carrot = new THREE.MeshStandardMaterial({ color: '#e0661c', roughness: 0.55 });
  const twig = new THREE.MeshStandardMaterial({ color: '#3b2717', roughness: 0.95 });
  const hatMat = new THREE.MeshStandardMaterial({ color: '#111214', roughness: 0.55 });
  const band = new THREE.MeshStandardMaterial({ color: '#b3171d', roughness: 0.5 });
  const scarfTex = stripes('#b3171d', '#f3efe6', 5, 0);
  const scarf = new THREE.MeshStandardMaterial({ map: scarfTex, roughness: 0.9 });

  const base = new THREE.Mesh(snowball(0.52, 1), snow); base.position.y = 0.42; group.add(base);
  const mid = new THREE.Mesh(snowball(0.37, 2), snow); mid.position.y = 1.08; group.add(mid);
  const head = new THREE.Group(); head.position.y = 1.58; group.add(head);
  head.add(new THREE.Mesh(snowball(0.27, 3), snow));

  // coal eyes and smile
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), coal);
    e.position.set(s * 0.09, 0.07, 0.245); head.add(e);
  }
  for (let i = 0; i < 5; i++) {
    const a = -0.6 + (i / 4) * 1.2;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), coal);
    m.position.set(Math.sin(a) * 0.13, -0.08 - Math.cos(a) * 0.035, 0.235 - Math.abs(a) * 0.04); head.add(m);
  }
  // carrot nose
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.24, 12), carrot);
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 0, 0.36); nose.rotation.z = 0.1; head.add(nose);
  // top hat
  const hat = new THREE.Group(); hat.position.set(0.02, 0.2, -0.01); hat.rotation.z = -0.14; head.add(hat);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.025, 32), hatMat); hat.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.3, 32), hatMat); crown.position.y = 0.16; hat.add(crown);
  const hb = new THREE.Mesh(new THREE.CylinderGeometry(0.183, 0.183, 0.06, 32), band); hb.position.y = 0.05; hat.add(hb);
  const holly = new THREE.Group(); holly.position.set(0.12, 0.08, 0.11); hat.add(holly);
  const leaf = new THREE.MeshStandardMaterial({ color: '#1f5a2c', roughness: 0.45, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 6), leaf);
    l.scale.set(1, 0.18, 0.45); l.position.x = s * 0.045; l.rotation.z = s * 0.4; holly.add(l);
  }
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshStandardMaterial({ color: '#c4141b', roughness: 0.3 }));
    b.position.set((i - 1) * 0.02, 0.015, 0.02 + (i % 2) * 0.01); holly.add(b);
  }
  // buttons
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), coal);
    b.position.set(0, 1.25 - i * 0.16, 0.35 - Math.abs(i - 1) * 0.02); group.add(b);
  }
  // scarf: a knitted ring plus a hanging tail that sways in the wind
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.065, 12, 32), scarf);
  ring.rotation.x = Math.PI / 2; ring.position.y = 1.36; ring.scale.set(1, 1, 0.9); group.add(ring);
  const tailPivot = new THREE.Group(); tailPivot.position.set(0.14, 1.34, 0.2); group.add(tailPivot);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.035, 1, 6, 1), scarf);
  tail.position.y = -0.18; tailPivot.add(tail);
  // twig arms: one resting, one that waves
  const arm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.3, 1.14, 0);
    const a = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, 0.62, 6), twig);
    a.position.y = 0.3; pivot.add(a);
    for (const f of [0.42, 0.55]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.16, 5), twig);
      fork.position.set(side * 0.03, f, 0); fork.rotation.z = side * -0.7 + (f - 0.5); pivot.add(fork);
    }
    pivot.rotation.z = side * -1.0;
    group.add(pivot);
    return pivot;
  };
  const left = arm(-1), right = arm(1);

  group.traverse((o) => { o.userData.character = 'snowman'; });

  return {
    group,
    update(t: number) {
      head.rotation.z = Math.sin(t * 0.9) * 0.06;
      head.rotation.y = Math.sin(t * 0.37) * 0.18;
      tailPivot.rotation.x = 0.15 + Math.sin(t * 1.7) * 0.12;
      tailPivot.rotation.z = Math.sin(t * 1.1 + 1) * 0.1;
      left.rotation.z = 1.0 + Math.sin(t * 0.8) * 0.04;
      // every ~7s the right arm waves hello three times
      const cyc = t % 7;
      const wave = cyc < 1.8 ? Math.sin((cyc / 1.8) * Math.PI) : 0;
      right.rotation.z = -1.0 + wave * 1.5 + Math.sin(t * 14) * 0.25 * wave;
    },
  };
}

/** Candy canes pushed into the snow around the clearing. */
export function buildCandyCanes(spots: [number, number, number][]): THREE.Group {
  const group = new THREE.Group();
  const tex = stripes('#f7f3ec', '#c8141c', 7, 0.35);
  const mat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });
  spots.forEach(([x, z, s], i) => {
    const H = 0.7 * s, R = 0.13 * s;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 10; k++) pts.push(new THREE.Vector3(0, (k / 10) * H, 0));
    for (let k = 1; k <= 14; k++) {
      const a = (k / 14) * Math.PI;
      pts.push(new THREE.Vector3(R - Math.cos(a) * R, H + Math.sin(a) * R, 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 64, 0.03 * s, 12, false);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 9 * s, uv.getY(k));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, groundY(x, z) - 0.12, z);
    m.rotation.set((i % 2 ? 1 : -1) * 0.12, i * 1.7, (i % 3 - 1) * 0.1);
    group.add(m);
  });
  return group;
}
