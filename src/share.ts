import { drawPaper, drawSeal } from './paper';

/** Canvas share-card engine: Invite cards and Unwrapped Gift cards, 9:16 and 1:1. */

export type CardFormat = 'story' | 'square';
export const SIZES: Record<CardFormat, [number, number]> = { story: [1080, 1920], square: [1200, 1200] };

const SERIF = 'Unbounded, "Trebuchet MS", sans-serif';
const SANS = 'Quicksand, "Trebuchet MS", sans-serif';
const MONO = 'Quicksand, "Trebuchet MS", sans-serif';
const INK = '#1a1815', CREAM = '#f6f1e7', WAX = '#9e2424', PINE = '#071110', BRASS = '#d9b77a';


async function fontsReady() {
  await Promise.all([
    document.fonts.load(`300 80px ${SERIF}`), document.fonts.load(`400 80px ${SERIF}`),
    document.fonts.load(`700 30px ${SANS}`), document.fonts.load(`600 24px ${MONO}`),
  ]).catch(() => {});
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; }
      else line = test;
    }
    out.push(line);
  }
  return out;
}

/** Largest font size (stepping down) at which text fits in the box. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (s: number) => string, maxW: number, maxH: number, start: number, min: number, lh = 1.18) {
  for (let s = start; s >= min; s -= 2) {
    ctx.font = font(s);
    const lines = wrap(ctx, text, maxW);
    if (lines.length * s * lh <= maxH) return { size: s, lines };
  }
  ctx.font = font(min);
  return { size: min, lines: wrap(ctx, text, maxW) };
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const d = g.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = ctx.createPattern(c, 'repeat')!;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: 'left' | 'center' | 'right' = 'left') {
  const chars = [...text];
  const width = chars.reduce((a, ch) => a + ctx.measureText(ch).width + spacing, -spacing);
  let cx = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
  ctx.textAlign = 'left';
  for (const ch of chars) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
  return width;
}

const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);
export const shortUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/* ------------------------------------------------------------------ invite card */

export async function renderInvite(fmt: CardFormat, opts: { name: string; url: string; count: number; snapshot: HTMLCanvasElement }) {
  await fontsReady();
  const [W, H] = SIZES[fmt];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const story = fmt === 'story';
  const M = story ? 64 : 56;

  ctx.fillStyle = PINE; ctx.fillRect(0, 0, W, H);

  // the live tree, framed
  const fx = M, fy = story ? 372 : 250, fw = W - M * 2, fh = story ? 1130 : 616;
  const s = opts.snapshot;
  const sc = Math.max(fw / s.width, fh / s.height);
  const sw = fw / sc, sh = fh / sc;
  ctx.save();
  ctx.beginPath(); ctx.rect(fx, fy, fw, fh); ctx.clip();
  ctx.drawImage(s, (s.width - sw) / 2, (s.height - sh) / 2 + sh * 0.02, sw, sh, fx, fy, fw, fh);
  const vg = ctx.createLinearGradient(0, fy + fh * 0.55, 0, fy + fh);
  vg.addColorStop(0, 'rgba(7,17,16,0)'); vg.addColorStop(1, 'rgba(7,17,16,0.75)');
  ctx.fillStyle = vg; ctx.fillRect(fx, fy, fw, fh);
  ctx.restore();
  // double hairline frame + corner ticks
  ctx.strokeStyle = 'rgba(246,241,231,0.85)'; ctx.lineWidth = 2;
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.strokeStyle = 'rgba(246,241,231,0.28)'; ctx.lineWidth = 1;
  ctx.strokeRect(fx - 12, fy - 12, fw + 24, fh + 24);
  ctx.strokeStyle = BRASS; ctx.lineWidth = 3;
  for (const [x, y, dx, dy] of [[fx - 12, fy - 12, 1, 1], [fx + fw + 12, fy - 12, -1, 1], [fx - 12, fy + fh + 12, 1, -1], [fx + fw + 12, fy + fh + 12, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(x + dx * 34, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * 34); ctx.stroke();
  }

  // masthead
  ctx.fillStyle = BRASS;
  ctx.font = `700 ${story ? 24 : 21}px ${MONO}`;
  spaced(ctx, 'SEALED UNTIL DEC 25 · 2026', M, story ? 120 : 88, 5);
  ctx.fillStyle = 'rgba(246,241,231,0.55)';
  ctx.textAlign = 'right';
  ctx.font = `300 ${story ? 28 : 25}px ${SERIF}`;
  ctx.fillText('Under my tree', W - M, story ? 122 : 90);

  // headline
  ctx.fillStyle = CREAM;
  const head = `Leave a gift under ${possessive(opts.name)} tree`;
  const hb = fit(ctx, head, (z) => `300 ${z}px ${SERIF}`, W - M * 2, story ? 190 : 108, story ? 88 : 62, 38, 1.02);
  ctx.textAlign = 'left';
  ctx.font = `300 ${hb.size}px ${SERIF}`;
  const hy0 = (story ? 322 : 210) - (hb.lines.length - 1) * hb.size * 1.02;
  hb.lines.forEach((ln, i) => ctx.fillText(ln, M, hy0 + i * hb.size * 1.02));

  // footer
  const by = fy + fh + (story ? 118 : 84);
  ctx.font = `700 ${story ? 34 : 28}px ${SANS}`;
  ctx.fillStyle = 'rgba(246,241,231,0.82)';
  const countTxt = opts.count === 0 ? 'Be the first to hang an ornament.' : `${opts.count} ${opts.count === 1 ? 'gift' : 'gifts'} waiting · unlocks Dec 25`;
  ctx.fillText(countTxt, M, by);
  ctx.fillStyle = 'rgba(246,241,231,0.55)';
  ctx.font = `700 ${story ? 28 : 24}px ${SANS}`;
  ctx.fillText('Anonymous. No sign-up. Just a note.', M, by + (story ? 50 : 42));

  // the link, as a cream luggage tag
  const url = shortUrl(opts.url);
  ctx.font = `700 ${story ? 34 : 30}px ${MONO}`;
  const tw = Math.min(W - M * 2, ctx.measureText(url).width + 64);
  const ty = story ? H - 210 : H - 128, th = story ? 86 : 74;
  ctx.fillStyle = CREAM;
  ctx.beginPath(); ctx.moveTo(M, ty); ctx.lineTo(M + tw, ty); ctx.lineTo(M + tw, ty + th); ctx.lineTo(M, ty + th); ctx.closePath(); ctx.fill();
  ctx.fillStyle = WAX; ctx.fillRect(M, ty, 8, th);
  ctx.fillStyle = INK;
  ctx.fillText(url, M + 34, ty + th / 2 + (story ? 12 : 10), tw - 50);
  ctx.fillStyle = 'rgba(246,241,231,0.5)';
  ctx.font = `700 ${story ? 24 : 21}px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText('tap the link ↑', W - M, ty + th / 2 + 8);

  grain(ctx, W, H, 0.06);
  return c;
}

/* ------------------------------------------------------------------ unwrapped gift card */

export async function renderGiftCard(fmt: CardFormat, opts: { message: string; hint: string | null; number: number; name: string; url: string }) {
  await fontsReady();
  const [W, H] = SIZES[fmt];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const story = fmt === 'story';
  const M = story ? 84 : 72;

  // archival paper
  ctx.fillStyle = CREAM; ctx.fillRect(0, 0, W, H);
  drawPaper(ctx, W, H, opts.number + 3);

  // ruled border
  ctx.strokeStyle = 'rgba(26,24,21,0.55)'; ctx.lineWidth = 2;
  ctx.strokeRect(M - 30, M - 30, W - (M - 30) * 2, H - (M - 30) * 2);
  ctx.strokeStyle = 'rgba(26,24,21,0.22)'; ctx.lineWidth = 1;
  ctx.strokeRect(M - 20, M - 20, W - (M - 20) * 2, H - (M - 20) * 2);

  // stamped header
  ctx.fillStyle = WAX;
  ctx.font = `700 ${story ? 24 : 22}px ${MONO}`;
  spaced(ctx, `AN ANONYMOUS GIFT · Nº ${String(opts.number).padStart(2, '0')}`, M, M + (story ? 52 : 40), 4);
  ctx.fillStyle = 'rgba(26,24,21,0.6)';
  ctx.font = `300 ${story ? 28 : 25}px ${SERIF}`;
  ctx.textAlign = 'right';
  ctx.fillText(`for ${opts.name}`, W - M, M + (story ? 54 : 42));
  ctx.strokeStyle = 'rgba(26,24,21,0.35)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(M, M + (story ? 84 : 68)); ctx.lineTo(W - M, M + (story ? 84 : 68)); ctx.stroke();

  // the note
  const top = M + (story ? 220 : 140);
  const boxH = story ? 1060 : 610;
  ctx.fillStyle = INK;
  const q = `“${opts.message.trim()}”`;
  const fb = fit(ctx, q, (z) => `300 ${z}px ${SERIF}`, W - M * 2, boxH, story ? 78 : 62, 34, 1.14);
  ctx.textAlign = 'left';
  ctx.font = `300 ${fb.size}px ${SERIF}`;
  const blockH = fb.lines.length * fb.size * 1.14;
  const y0 = top + Math.max(0, (boxH - blockH) / 2) * (story ? 0.6 : 0.4) + fb.size;
  fb.lines.forEach((ln, i) => ctx.fillText(ln, M, y0 + i * fb.size * 1.14));

  // hint line
  const hy = Math.min(y0 + blockH + (story ? 70 : 40), H - M - (story ? 330 : 210));
  ctx.strokeStyle = 'rgba(26,24,21,0.35)';
  ctx.beginPath(); ctx.moveTo(M, hy); ctx.lineTo(M + 120, hy); ctx.stroke();
  ctx.fillStyle = 'rgba(26,24,21,0.75)';
  ctx.font = `300 ${story ? 32 : 28}px ${SERIF}`;
  ctx.fillText(opts.hint ? `— from ${opts.hint}` : '— from someone who knows you', M, hy + (story ? 58 : 50), W - M * 2 - 220);

  // wax seal
  const sealS = story ? 260 : 210;
  const sx = W - M - sealS + 30, sy = H - M - sealS - (story ? 90 : 60);
  drawSeal(ctx, sx + sealS / 2, sy + sealS / 2, sealS * 0.42, opts.number + 11);

  // footer stamp
  ctx.fillStyle = 'rgba(26,24,21,0.7)';
  ctx.font = `700 ${story ? 26 : 23}px ${MONO}`;
  spaced(ctx, 'under my tree · dec 25, 2026', M, H - M - (story ? 30 : 18), 2);
  ctx.fillStyle = 'rgba(158,36,36,0.85)';
  ctx.font = `700 ${story ? 24 : 21}px ${MONO}`;
  ctx.fillText(shortUrl(opts.url), M, H - M - (story ? 74 : 56));
  return c;
}

/* ------------------------------------------------------------------ export */

export const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('export failed'))), 'image/png'));

export async function downloadCard(c: HTMLCanvasElement, filename: string) {
  const blob = await toBlob(c);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function shareCard(c: HTMLCanvasElement, filename: string, text: string, url: string) {
  const blob = await toBlob(c);
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    await nav.share({ files: [file], text: `${text} ${url}` });
    return true;
  }
  if (nav.share) { await nav.share({ text, url }); return true; }
  return false;
}

export const xIntent = (text: string, url: string) =>
  `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

export async function copyText(s: string) {
  try { await navigator.clipboard.writeText(s); return true; }
  catch {
    const t = document.createElement('textarea'); t.value = s; document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy'); t.remove(); return ok;
  }
}
