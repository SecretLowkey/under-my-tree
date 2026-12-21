import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { rng, paperGrainMap } from './textures';
import type { ThemeDef } from './themes';

export const STYLE_NAMES = [
  'Glass bauble', 'Ribbed brass', 'Teardrop finial', 'Frost star',
  'Ribboned box', 'Ivory parcel', 'Tall pine box', 'Kraft & twine',
];
export const isOrnament = (style: number) => style < 4;

export type GiftParts = {
  root: THREE.Group;   // placed at the anchor (ornament) or on the snow (box)
  pivot: THREE.Group;  // pendulum pivot for ornaments; identity for boxes
  body: THREE.Group;   // the thing that rattles, lifts and glows
  string?: THREE.Mesh;
  lid?: THREE.Object3D;
  bow?: THREE.Object3D;
  ribbons: THREE.Object3D[];
  glowMats: THREE.MeshStandardMaterial[];
  height: number;
};

let grain: THREE.Texture | null = null;
const wrapCache = new Map<string, THREE.CanvasTexture>();

/** Printed wrapping paper, painted in code: one look per box style, tinted to the mood. */
function wrapPaper(style: number, base: string, ink: string): THREE.CanvasTexture {
  const key = style + base + ink;
  const hit = wrapCache.get(key);
  if (hit) return hit;
  const S = 256, c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  const r = rng(style * 97 + 11);
  x.fillStyle = base; x.fillRect(0, 0, S, S);
  // soft mottling so the print never looks digital-flat
  for (let i = 0; i < 260; i++) {
    x.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.045)";
    const s = 6 + r() * 30; x.fillRect(r() * S, r() * S, s, s * 0.6);
  }
  x.fillStyle = ink; x.strokeStyle = ink;
  if (style === 4) {
    // classic: thin diagonal pinstripes with a fine second line
    x.globalAlpha = 0.5; x.lineWidth = 5;
    for (let i = -S; i < S * 2; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i - S, S); x.stroke(); }
    x.globalAlpha = 0.3; x.lineWidth = 1.5;
    for (let i = -S + 11; i < S * 2; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i - S, S); x.stroke(); }
  } else if (style === 5) {
    // ivory: scattered six-point snowflake stamps, slightly uneven like a print run
    x.lineWidth = 2.2; x.lineCap = "round";
    for (let i = 0; i < 14; i++) {
      const cx = (i % 4) * 64 + 32 + (Math.floor(i / 4) % 2) * 32 + (r() - 0.5) * 6, cy = Math.floor(i / 4) * 72 + 30 + (r() - 0.5) * 6;
      const R = 10 + r() * 3; x.globalAlpha = 0.45 + r() * 0.25;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, ex = cx + Math.cos(a) * R, ey = cy + Math.sin(a) * R;
        x.beginPath(); x.moveTo(cx, cy); x.lineTo(ex, ey); x.stroke();
        const mx = cx + Math.cos(a) * R * 0.6, my = cy + Math.sin(a) * R * 0.6;
        for (const s of [-1, 1]) { x.beginPath(); x.moveTo(mx, my); x.lineTo(mx + Math.cos(a + s * 0.8) * 4, my + Math.sin(a + s * 0.8) * 4); x.stroke(); }
      }
    }
  } else if (style === 6) {
    // pine: rows of tiny printed firs
    x.globalAlpha = 0.55;
    for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
      const cx = col * 44 + (row % 2) * 22 + 10, cy = row * 44 + 12;
      for (let t = 0; t < 3; t++) {
        x.beginPath(); x.moveTo(cx, cy + t * 7); x.lineTo(cx - 6 - t * 3, cy + 10 + t * 8); x.lineTo(cx + 6 + t * 3, cy + 10 + t * 8); x.closePath(); x.fill();
      }
      x.fillRect(cx - 1.5, cy + 34, 3, 5);
    }
  } else {
    // kraft: fibres + a faded rubber-stamped grid of dots
    for (let i = 0; i < 900; i++) {
      x.globalAlpha = 0.08 + r() * 0.1; x.lineWidth = 0.6 + r();
      const sx = r() * S, sy = r() * S, a = r() * Math.PI;
      x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * 9, sy + Math.sin(a) * 9); x.stroke();
    }
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      x.globalAlpha = 0.18 + r() * 0.25;
      x.beginPath(); x.arc(i * 32 + 16, j * 32 + 16, 3.2, 0, Math.PI * 2); x.fill();
    }
  }
  x.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  wrapCache.set(key, t);
  return t;
}
const mixHex = (a: string, b: string, k: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
const lathe = (pts: [number, number][], seg = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

function std(color: string | THREE.Color, o: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, metalness: 0, ...o });
  m.emissive = new THREE.Color('#ffcf8a');
  m.emissiveIntensity = 0;
  return m;
}

/** Build one of the 8 gifts. seed varies proportions so a pile of boxes never looks cloned. */
export function buildGift(style: number, theme: ThemeDef, seed: number): GiftParts {
  const r = rng(seed * 7919 + style * 31 + 3);
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  const body = new THREE.Group();
  root.add(pivot);
  pivot.add(body);
  const glowMats: THREE.MeshStandardMaterial[] = [];
  const ribbons: THREE.Object3D[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, parent: THREE.Object3D = body) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = false;
    parent.add(m);
    glowMats.push(mat);
    return m;
  };

  if (isOrnament(style)) {
    const pal = theme.ornaments;
    const color = pal[(style + Math.floor(r() * pal.length)) % pal.length];
    const metal = std(theme.metal, { metalness: 0.95, roughness: 0.28 });
    const L = 0.1 + r() * 0.08; // hanging thread length
    const thread = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0035, 0.0035, L, 4),
      new THREE.MeshBasicMaterial({ color: '#d9c49a', transparent: true, opacity: 0.8 }),
    );
    thread.position.y = -L / 2;
    pivot.add(thread);
    body.position.y = -L;

    // brass cap + loop shared by all ornaments
    const cap = add(new THREE.CylinderGeometry(0.022, 0.028, 0.035, 14), metal);
    cap.position.y = -0.018;
    const loop = add(new THREE.TorusGeometry(0.013, 0.003, 6, 16), metal);
    loop.position.y = 0.004;

    let h = 0.24;
    if (style === 0) {
      // glass bauble: clearcoat glass sphere with a slightly darker band
      const R = 0.105 + r() * 0.02;
      const glass = std(color, { roughness: 0.06, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.35, iridescenceIOR: 1.4, iridescenceThicknessRange: [180, 420] });
      const s = add(new THREE.SphereGeometry(R, 36, 24), glass);
      s.position.y = -0.035 - R;
      const band = add(new THREE.TorusGeometry(R * 1.002, 0.006, 6, 40), std(theme.metal, { metalness: 0.9, roughness: 0.3 }));
      band.rotation.x = Math.PI / 2;
      band.position.y = s.position.y;
      h = 0.035 + R * 2;
    } else if (style === 1) {
      // ribbed brass: lathed profile with fluted ribs
      const pts: [number, number][] = [];
      const H = 0.22;
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const w = Math.sin(Math.PI * Math.pow(t, 0.85)) * 0.1 * (1 + 0.06 * Math.sin(t * Math.PI * 9));
        pts.push([Math.max(0.002, w), -t * H]);
      }
      const g = lathe(pts, 48);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        const a = Math.atan2(z, x);
        const k = 1 + 0.07 * Math.max(0, Math.cos(a * 12));
        p.setX(i, x * k); p.setZ(i, z * k);
      }
      g.computeVertexNormals();
      const m = add(g, std(r() < 0.5 ? theme.metal : color, { metalness: 0.92, roughness: 0.24 }));
      m.position.y = -0.03;
      h = 0.03 + H;
    } else if (style === 2) {
      // teardrop finial: glossy elongated drop ending in a fine spike
      const pts: [number, number][] = [];
      const H = 0.32;
      for (let i = 0; i <= 32; i++) {
        const t = i / 32;
        const bulb = Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.25)), 0.9) * 0.085;
        const w = t < 0.8 ? bulb : 0.085 * Math.pow(1 - (t - 0.8) / 0.2, 2.2) * 0.35;
        pts.push([Math.max(0.0015, w), -t * H]);
      }
      const m = add(lathe(pts, 32), std(color, { roughness: 0.12, metalness: 0.45, clearcoat: 1, clearcoatRoughness: 0.08 }));
      m.position.y = -0.03;
      const ring = add(new THREE.TorusGeometry(0.07, 0.006, 6, 32), std(theme.metal, { metalness: 0.9, roughness: 0.3 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.03 - H * 0.42;
      h = 0.03 + H;
    } else {
      // frost star: beveled six-point star with a pearl center
      const shape = new THREE.Shape();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + Math.PI / 2;
        const rr = i % 2 === 0 ? 0.13 : 0.055;
        const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
        if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
      }
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 3 });
      g.center();
      const m = add(g, std(theme.id === 'frost' ? '#dfe8ee' : theme.metal, { metalness: 0.9, roughness: 0.22, clearcoat: 0.6 }));
      m.position.y = -0.035 - 0.13;
      const pearl = add(new THREE.SphereGeometry(0.03, 20, 14), std('#f4efe4', { roughness: 0.25, sheen: 1, sheenColor: new THREE.Color('#ffffff') }));
      pearl.position.set(0, m.position.y, 0.022);
      h = 0.035 + 0.26;
    }
    return { root, pivot, body, string: thread, ribbons, glowMats, height: h };
  }

  /* ------------------------------ wrapped boxes */
  grain ??= paperGrainMap();
  const [paperCol, ribbonCol] = theme.boxes[style - 4];
  const dims: [number, number, number][] = [
    [0.42, 0.3, 0.42], // classic ribboned
    [0.5, 0.2, 0.36],  // flat ivory parcel
    [0.3, 0.5, 0.3],   // tall pine box
    [0.38, 0.28, 0.32], // kraft & twine
  ];
  let [w, h, d] = dims[style - 4];
  const k = 0.88 + r() * 0.26;
  w *= k; d *= 0.9 + r() * 0.2; h *= 0.9 + r() * 0.2;

  const inkCol = style === 7 ? mixHex(paperCol, '#2a1a0e', 0.55) : style === 5 ? mixHex(paperCol, ribbonCol, 0.75) : mixHex(paperCol, ribbonCol, 0.55);
  const print = wrapPaper(style, paperCol, inkCol).clone();
  print.needsUpdate = true;
  print.repeat.set(Math.max(1, w / 0.2), Math.max(1, h / 0.2));
  const paper = std('#ffffff', { map: print, roughness: style === 7 ? 0.95 : 0.55, metalness: 0, roughnessMap: grain, bumpMap: grain, bumpScale: 0.6, sheen: style === 5 ? 0.6 : 0.2, sheenColor: new THREE.Color('#ffffff') });
  const ribbonMat = std(ribbonCol, style === 7
    ? { roughness: 0.95, metalness: 0 }
    : { roughness: 0.32, metalness: 0.15, sheen: 1, sheenColor: new THREE.Color(ribbonCol), clearcoat: 0.4 });

  const lidH = Math.min(0.07, h * 0.22);
  const base = add(new RoundedBoxGeometry(w, h - lidH * 0.5, d, 3, 0.012), paper);
  base.position.y = (h - lidH * 0.5) / 2;
  const lid = new THREE.Group();
  body.add(lid);
  const lidMesh = add(new RoundedBoxGeometry(w * 1.035, lidH, d * 1.035, 3, 0.012), paper, lid);
  lid.position.y = h - lidH / 2;
  lidMesh.position.y = 0;

  // ribbons: two crossing bands around the body + across the lid
  const rw = style === 7 ? 0.012 : 0.04 + r() * 0.012;
  const rt = 0.006;
  const band = (alongX: boolean) => {
    const grp = new THREE.Group();
    // vertical faces
    const sideA = add(new THREE.BoxGeometry(alongX ? rt : rw, h - lidH * 0.5, alongX ? rw : rt), ribbonMat, grp);
    const sideB = sideA.clone();
    if (alongX) { sideA.position.set(w / 2 + rt / 2, (h - lidH * 0.5) / 2, 0); sideB.position.set(-w / 2 - rt / 2, (h - lidH * 0.5) / 2, 0); }
    else { sideA.position.set(0, (h - lidH * 0.5) / 2, d / 2 + rt / 2); sideB.position.set(0, (h - lidH * 0.5) / 2, -d / 2 - rt / 2); }
    grp.add(sideB);
    body.add(grp);
    // lid strap
    const top = add(new THREE.BoxGeometry(alongX ? w * 1.05 : rw, lidH + 0.008, alongX ? rw : d * 1.05), ribbonMat, lid);
    top.position.y = 0;
    ribbons.push(grp, top);
  };
  band(true);
  band(false);

  // bow: two loops, a knot and two tails
  const bow = new THREE.Group();
  bow.position.y = lidH / 2 + 0.006;
  lid.add(bow);
  const loopR = style === 7 ? 0.04 : 0.055 + r() * 0.02;
  const loopGeo = new THREE.TorusGeometry(loopR, style === 7 ? 0.005 : 0.0085, 6, 28);
  for (const s of [-1, 1]) {
    const loop = add(loopGeo, ribbonMat, bow);
    // torus ring lies in XY: stretch it into a petal, lean it outward, flatten the ribbon
    // flat satin loops: tube stretched along z into ribbon width, flopped outward
    loop.scale.set(1.25, 0.62, style === 7 ? 1 : 3.4);
    loop.position.set(s * loopR * 1.05, loopR * 0.42, 0);
    loop.rotation.set(0.12 * s, 0, -s * 0.62);
  }
  const knot = add(new THREE.SphereGeometry(style === 7 ? 0.012 : 0.022, 12, 8), ribbonMat, bow);
  knot.scale.set(1.2, 0.8, 1);
  knot.position.y = 0.012;
  for (const s of [-1, 1]) {
    const tail = add(new THREE.BoxGeometry(style === 7 ? 0.008 : 0.028, 0.004, 0.11), ribbonMat, bow);
    tail.position.set(s * 0.025, 0.004, 0.045 * s);
    tail.rotation.y = s * 0.6 + 0.3;
  }
  bow.rotation.y = r() * Math.PI;
  root.userData.foot = Math.max(w, d) * 0.62;
  lid.userData.y0 = lid.position.y;
  bow.userData.y0 = bow.position.y;

  return { root, pivot, body, lid, bow, ribbons, glowMats, height: h + 0.08 };
}

export function disposeGift(p: GiftParts) {
  p.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
    }
  });
}
