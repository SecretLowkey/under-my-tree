/** Stationery drawn in code: cotton-rag paper and a pressed wax seal. No image files. */

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Cream archival paper: mottled pulp, long fibres, tiny inclusions, faint laid lines. */
export function drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number, seed = 1) {
  const r = rand(seed);
  ctx.fillStyle = '#f3ecdf';
  ctx.fillRect(0, 0, w, h);
  // pulp mottling: big soft blotches
  for (let i = 0; i < 36; i++) {
    const x = r() * w, y = r() * h, rad = 60 + r() * 260;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.5;
    g.addColorStop(0, dark ? 'rgba(170,140,95,0.03)' : 'rgba(255,252,244,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // per-pixel tooth
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 9;
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9;
  }
  ctx.putImageData(img, 0, 0);
  // laid lines
  ctx.strokeStyle = 'rgba(140,110,70,0.035)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 7) { ctx.beginPath(); ctx.moveTo(0, y + r()); ctx.lineTo(w, y + r()); ctx.stroke(); }
  // fibres
  ctx.lineCap = 'round';
  for (let i = 0; i < (w * h) / 2600; i++) {
    const x = r() * w, y = r() * h, len = 6 + r() * 26, a = r() * Math.PI * 2;
    ctx.strokeStyle = r() < 0.75 ? `rgba(168,132,84,${0.08 + r() * 0.14})` : `rgba(90,80,70,${0.08 + r() * 0.12})`;
    ctx.lineWidth = 0.4 + r() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.6) * len * 0.5, y + Math.sin(a + 0.6) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  // inclusions
  for (let i = 0; i < (w * h) / 9000; i++) {
    ctx.fillStyle = r() < 0.6 ? 'rgba(150,110,60,0.35)' : 'rgba(60,50,45,0.3)';
    ctx.beginPath(); ctx.arc(r() * w, r() * h, 0.4 + r() * 1.1, 0, Math.PI * 2); ctx.fill();
  }
  // scanned-edge vignette
  const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.78);
  vg.addColorStop(0, 'rgba(120,90,50,0)'); vg.addColorStop(1, 'rgba(120,90,50,0.17)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
}

/** A crimson wax seal with a lumpy poured edge, embossed ring and a little fir. */
export function drawSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, seed = 7) {
  const r = rand(seed);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.2);
  // poured outline
  const pts: [number, number][] = [];
  const N = 90;
  const bumps = Array.from({ length: 7 }, () => [r() * Math.PI * 2, 0.05 + r() * 0.1, 2 + Math.floor(r() * 3)] as const);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let k = 1;
    for (const [ph, amp, f] of bumps) k += Math.sin(a * f + ph) * amp * 0.35;
    k += (r() - 0.5) * 0.012;
    pts.push([Math.cos(a) * R * k, Math.sin(a) * R * k]);
  }
  const outline = () => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const [nx, ny] = pts[(i + 1) % N];
      const mx = (x + nx) / 2, my = (y + ny) / 2;
      if (i === 0) ctx.moveTo(mx, my); else ctx.quadraticCurveTo(x, y, mx, my);
    });
    ctx.closePath();
  };
  // drop shadow on the paper
  ctx.shadowColor = 'rgba(70,15,12,0.45)'; ctx.shadowBlur = R * 0.18; ctx.shadowOffsetY = R * 0.06;
  outline();
  ctx.fillStyle = '#8a1d1f';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  // body shading: lit from upper left
  ctx.save();
  outline(); ctx.clip();
  let g = ctx.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R * 1.15);
  g.addColorStop(0, '#c13a34'); g.addColorStop(0.45, '#9e2424'); g.addColorStop(1, '#5a1112');
  ctx.fillStyle = g; ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
  // raised rim: a lighter ring inside the edge
  ctx.lineWidth = R * 0.16;
  ctx.strokeStyle = 'rgba(255,170,150,0.12)';
  ctx.beginPath(); ctx.arc(-R * 0.02, -R * 0.03, R * 0.8, 0, Math.PI * 2); ctx.stroke();
  // pressed well
  ctx.beginPath(); ctx.arc(0, 0, R * 0.66, 0, Math.PI * 2);
  g = ctx.createRadialGradient(R * 0.2, R * 0.25, R * 0.05, 0, 0, R * 0.7);
  g.addColorStop(0, '#a52a27'); g.addColorStop(1, '#6e1517');
  ctx.fillStyle = g; ctx.fill();
  // well edge: dark upper-left, bright lower-right (it's pressed in)
  ctx.lineWidth = R * 0.035;
  ctx.strokeStyle = 'rgba(40,5,5,0.55)';
  ctx.beginPath(); ctx.arc(0, 0, R * 0.66, Math.PI * 0.85, Math.PI * 1.85); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,160,140,0.35)';
  ctx.beginPath(); ctx.arc(0, 0, R * 0.66, Math.PI * 1.85, Math.PI * 2.85); ctx.stroke();
  // engraved ring
  ctx.lineWidth = R * 0.02;
  ctx.strokeStyle = 'rgba(255,150,130,0.3)';
  ctx.beginPath(); ctx.arc(R * 0.008, R * 0.008, R * 0.55, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(45,6,6,0.45)';
  ctx.beginPath(); ctx.arc(-R * 0.008, -R * 0.008, R * 0.55, 0, Math.PI * 2); ctx.stroke();
  // embossed fir: draw twice offset for relief
  const fir = (dx: number, dy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    const s = R * 0.42;
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const top = -s * 0.85 + t * s * 0.36, bot = top + s * 0.5, half = s * (0.16 + t * 0.11);
      ctx.moveTo(dx, dy + top); ctx.lineTo(dx + half, dy + bot); ctx.lineTo(dx - half, dy + bot); ctx.closePath();
    }
    ctx.rect(dx - s * 0.05, dy + s * 0.58, s * 0.1, s * 0.2);
    // star
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2, rr = i % 2 ? s * 0.05 : s * 0.12;
      const x = dx + Math.cos(a) * rr, y = dy - s * 1.0 + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.fill();
  };
  fir(R * 0.018, R * 0.018, 'rgba(40,4,4,0.55)');
  fir(-R * 0.012, -R * 0.012, 'rgba(255,170,150,0.38)');
  fir(0, 0, '#962221');
  // glossy highlights
  ctx.globalCompositeOperation = 'screen';
  for (const [x, y, w2, h2, a] of [[-0.55, -0.55, 0.32, 0.1, -0.7], [0.62, 0.35, 0.12, 0.05, 1.1], [-0.2, 0.75, 0.2, 0.05, 0.1]] as const) {
    const hg = ctx.createRadialGradient(x * R, y * R, 0, x * R, y * R, w2 * R);
    hg.addColorStop(0, 'rgba(255,220,210,0.55)'); hg.addColorStop(1, 'rgba(255,220,210,0)');
    ctx.save(); ctx.translate(x * R, y * R); ctx.rotate(a); ctx.scale(1, h2 / w2); ctx.translate(-x * R, -y * R);
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(x * R, y * R, w2 * R, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}
