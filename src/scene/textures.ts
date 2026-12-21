import * as THREE from 'three';

/** Deterministic PRNG so every tree grows the same way on every device. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Soft radial halo used for fairy-light bloom sprites and the star. */
export function haloTexture() {
  const [c, g] = canvas(128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.22)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.05)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Needle normal map: thousands of short angled strokes in a height field, converted to normals.
 * Mapped along each bough so the foliage reads as needles rather than smooth plastic.
 */
export function needleNormalMap() {
  const S = 256;
  const [c, g] = canvas(S);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  const r = rng(7);
  g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = r() * S, y = r() * S;
    const len = 6 + r() * 12;
    const side = r() < 0.5 ? -1 : 1;
    const a = Math.PI / 2 + side * (0.55 + r() * 0.35);
    const v = 150 + r() * 105;
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 0.8 + r() * 1.4;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
      g.stroke();
    }
  }
  const src = g.getImageData(0, 0, S, S).data;
  const out = g.createImageData(S, S);
  const h = (x: number, y: number) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * 2.2;
    const dy = (h(x, y + 1) - h(x, y - 1)) * 2.2;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize();
    const i = (y * S + x) * 4;
    out.data[i] = (n.x * 0.5 + 0.5) * 255;
    out.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
    out.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
    out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 3);
  return t;
}

/**
 * A fir sprig painted in code: a woody twig with hundreds of needles fanning forward on both
 * sides, lighter new growth at the tip. Used as an alpha-tested card, instanced thousands of times.
 * Drawn in neutral greens; the theme tints it through instance colours.
 */
export function sprigTexture() {
  const W = 512, H = 256;
  const [c, g] = canvas(W, H);
  const r = rng(42);
  g.clearRect(0, 0, W, H);
  const cy = H / 2;
  // stem runs from x=8 (base) to x=W-10 (tip), slight curve
  const stemY = (x: number) => cy + Math.sin((x / W) * Math.PI) * 6;
  g.lineCap = 'round';
  // side twigs
  const twigs: [number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const x = 60 + i * 58 + r() * 20;
    const side = i % 2 ? 1 : -1;
    twigs.push([x, side, 0.55 + r() * 0.35]);
  }
  const needleRow = (x0: number, y0: number, dirA: number, len: number, count: number, scale: number) => {
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const x = x0 + Math.cos(dirA) * len * t;
      const y = y0 + Math.sin(dirA) * len * t;
      for (const side of [-1, 1]) {
        const a = dirA + side * (0.9 + r() * 0.35) - 0.35 * side * t;
        const nl = (16 + r() * 16) * scale * (1 - t * 0.45);
        const light = 0.55 + r() * 0.35 + t * 0.25;
        const tip = t > 0.75;
        const R = Math.round((tip ? 120 : 70) * light), G = Math.round((tip ? 170 : 125) * light), B = Math.round((tip ? 95 : 80) * light);
        g.strokeStyle = `rgba(${R},${G},${B},1)`;
        g.lineWidth = 2.1 * scale;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * nl * 0.5, y + Math.sin(a) * nl * 0.5 + 1, x + Math.cos(a) * nl, y + Math.sin(a) * nl);
        g.stroke();
        // highlight ridge on each needle
        g.strokeStyle = `rgba(${R + 50},${G + 55},${B + 30},0.55)`;
        g.lineWidth = 0.7 * scale;
        g.stroke();
      }
    }
  };
  // twigs first so main needles cover their bases
  for (const [x, side, k] of twigs) {
    const a = side * (0.62 + r() * 0.2);
    const len = (W - x) * 0.55 * k + 40;
    g.strokeStyle = '#4a3523';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(x, stemY(x)); g.lineTo(x + Math.cos(a) * len, stemY(x) + Math.sin(a) * len * 0.75); g.stroke();
    needleRow(x, stemY(x), a * 0.75, len, Math.floor(len / 4.2), 0.85);
  }
  g.strokeStyle = '#3d2b1c';
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(6, stemY(6));
  for (let x = 6; x <= W - 12; x += 8) g.lineTo(x, stemY(x));
  g.stroke();
  needleRow(10, cy, 0.01, W - 26, 120, 1.15);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

/** Fine kraft/fabric grain for wrapping paper so boxes don't look like flat plastic. */
export function paperGrainMap() {
  const S = 128;
  const [c, g] = canvas(S);
  const img = g.createImageData(S, S);
  const r = rng(11);
  for (let i = 0; i < S * S; i++) {
    const v = 128 + (r() - 0.5) * 40 + Math.sin(i * 0.37) * 4;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
