/**
 * Under My Tree on Cloudflare Workers + D1.
 * Same API and the same lock rule as server/index.ts (the local Node version), on Web APIs only.
 */
import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { checkLink, MAX_LINKS } from './platforms.ts';
import { hashPassword, checkPassword, USERNAME, normUsername, passwordProblem, randomToken, providersOn, authorizeUrl, profileFrom, type Provider, type ProviderEnv } from './auth.ts';

/* minimal bindings typing, so the worker needs no extra type packages */
type D1Result<T> = { results: T[]; meta: { changes: number; last_row_id: number } };
type D1Stmt = {
  bind(...v: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<unknown>>;
};
type D1 = { prepare(sql: string): D1Stmt; batch(s: D1Stmt[]): Promise<D1Result<unknown>[]> };
type Geo = { latitude?: string | number; longitude?: string | number; city?: string; country?: string };
type Env = { DB: D1; ASSETS: { fetch(req: Request | string): Promise<Response> }; DEV_GEO?: () => Geo } & ProviderEnv;
type C = Context<{ Bindings: Env }>;

/* ------------------------------------------------------------------ helpers */

const THEMES = ['classic', 'gold', 'frost', 'cabin'] as const;
type Theme = (typeof THEMES)[number];
const placementFor = (style: number) => (style < 4 ? 'ornament' : 'box');
const MAX_SLOTS = { ornament: 60, box: 24 } as const;

type TreeRow = {
  id: number; slug: string; display_name: string; theme: Theme; owner_token_hash: string;
  recovery_code: string; peeks_used: number; unlock_at: number; is_demo: number; created_at: number;
  lat: number | null; lon: number | null; place: string; on_globe: number; net_hash: string | null; user_id: number | null;
};
type GiftRow = {
  id: number; tree_id: number; style: number; placement_type: 'ornament' | 'box'; slot_index: number;
  message: string; hint: string; is_peeked: number; is_hidden: number; created_at: number;
  real_label: string; real_url: string; real_code: string;
};
type LinkRow = { id: number; tree_id: number; kind: string; value: string; created_at: number };
type WishRow = { id: number; tree_id: number; title: string; url: string; claimed_at: number; created_at: number };
const MAX_WISHES = 3;     // three wishes, like the three presents under the tree

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const randInt = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const WORDS = ['PINE', 'FIR', 'HOLLY', 'FROST', 'EMBER', 'CEDAR', 'BELL', 'STAR', 'SNOW', 'IVY'];
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRecoveryCode = () => `${WORDS[randInt(WORDS.length)]}-${String(randInt(10000)).padStart(4, '0')}-${ALNUM[randInt(ALNUM.length)]}`;
const normalizeRecovery = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '');

function unlockAtFor(tzOffsetMinutes: number) {
  const off = Math.max(-840, Math.min(720, Math.round(tzOffsetMinutes || 0)));
  return Date.UTC(2026, 11, 25, 0, 0, 0) + off * 60_000;
}

async function makeSlug(db: D1, name: string) {
  const base =
    name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^@/, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 18) || 'tree';
  const sfx = () => Array.from({ length: 3 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randInt(31)]).join('');
  for (let i = 0; i < 20; i++) {
    const slug = `${base}-${sfx()}`;
    if (!(await db.prepare('SELECT 1 FROM trees WHERE slug = ?').bind(slug).first())) return slug;
  }
  return `${base}-${newToken().slice(0, 6).toLowerCase()}`;
}

/** Strip control / zero-width / bidi-override chars, collapse whitespace runs, hard cap length. */
function clean(input: unknown, max: number, multiline = false) {
  if (typeof input !== 'string') return '';
  let s = input.normalize('NFC').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g, '');
  s = multiline ? s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+/g, ' ') : s.replace(/\s+/g, ' ');
  return Array.from(s.trim()).slice(0, max).join('').trim();
}

/** Only plain https links leave our hands: no javascript:, data:, credentials or giant URLs. Returns '' if unusable. */
function safeUrl(input: unknown) {
  const s = clean(input, 600);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
    return u.href;
  } catch { return null; }
}

/**
 * Roughly where the request comes from: Cloudflare's own IP lookup, city level at best. Never GPS, never asked of the browser.
 * Rounded to ~10 km and nudged by the tree's slug, so trees in one city fan out instead of stacking and nobody's street shows.
 */
function placeOf(c: C, slug: string) {
  const g: Geo | undefined = (c.req.raw as unknown as { cf?: Geo }).cf ?? c.env.DEV_GEO?.();
  const la = Number(g?.latitude), lo = Number(g?.longitude);
  if (!g || !Number.isFinite(la) || !Number.isFinite(lo) || (la === 0 && lo === 0)) return null;
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) h = Math.imul(h ^ slug.charCodeAt(i), 16777619);
  const j1 = ((h >>> 0) % 1000) / 1000 - 0.5, j2 = ((Math.imul(h, 2654435761) >>> 0) % 1000) / 1000 - 0.5;
  const round = (v: number) => Math.round(v * 10) / 10;
  const country = (() => { try { return g.country ? new Intl.DisplayNames(['en'], { type: 'region' }).of(g.country) ?? g.country : ''; } catch { return g.country ?? ''; } })();
  return {
    lat: Math.max(-85, Math.min(85, round(la) + j1 * 0.16)),
    lon: ((round(lo) + j2 * 0.16 + 540) % 360) - 180,
    place: clean([g.city, country].filter(Boolean).join(', '), 60),
  };
}

const ipOf = (c: C) => c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';

/** Fixed-window limiter in D1, so it holds across every isolate and region. */
async function limited(db: D1, key: string, max: number, windowMs: number) {
  const now = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO hits (key, n, reset) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         n = CASE WHEN reset < ?3 THEN 1 ELSE n + 1 END,
         reset = CASE WHEN reset < ?3 THEN ?2 ELSE reset END
       RETURNING n`,
    )
    .bind(key, now + windowMs, now)
    .first<{ n: number }>();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM hits WHERE reset < ?').bind(now).run(); // sweep
  return (row?.n ?? 0) > max;
}

const getTree = (db: D1, slug: string) => db.prepare('SELECT * FROM trees WHERE slug = ?').bind(slug.toLowerCase()).first<TreeRow>();

async function isOwner(c: C, tree: TreeRow) {
  // a tree that belongs to an account opens only for that account, signed in
  if (tree.user_id) {
    const u = await currentUser(c);
    return !!u && u.id === tree.user_id;
  }
  const tok = c.req.header('x-owner-token');
  if (tok && (await sha256(tok)) === tree.owner_token_hash) return true;
  const dev = deviceCookie(c);
  return !!dev && dev.slug === tree.slug && (await sha256(dev.token)) === tree.owner_token_hash;
}

/*
 * The device remembers its tree: no account, no password, no code to type. The browser keeps a long-lived,
 * http-only cookie "slug.token"; the token itself is only ever stored hashed. Clearing the browser loses it,
 * which is what the optional backup key is for.
 */
const COOKIE = 'umt_tree';
function deviceCookie(c: C) {
  const v = getCookie(c, COOKIE) ?? '';
  const i = v.indexOf('.');
  if (i < 1) return null;
  const slug = v.slice(0, i), token = v.slice(i + 1);
  return /^[a-z0-9-]{1,48}$/.test(slug) && /^[A-Za-z0-9_-]{16,64}$/.test(token) ? { slug, token } : null;
}
function rememberDevice(c: C, slug: string, token: string) {
  setCookie(c, COOKIE, `${slug}.${token}`, {
    httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 60 * 60 * 24 * 400,
    secure: new URL(c.req.url).protocol === 'https:',
  });
}
/** this device's own tree, if the cookie still opens it */
async function deviceTree(c: C) {
  const dev = deviceCookie(c);
  if (!dev) return null;
  const tree = await getTree(c.env.DB, dev.slug);
  return tree && (await sha256(dev.token)) === tree.owner_token_hash ? tree : null;
}
/* ------------------------------------------------------------------ accounts */

type UserRow = { id: number; username: string; pass_hash: string | null; provider: string | null; provider_id: string | null; display_name: string; avatar_v: number | null; created_at: number };
const USER_COLS = 'users.id, users.username, users.pass_hash, users.provider, users.provider_id, users.display_name, users.avatar_v, users.created_at';
const avatarUrl = (u: { username: string; avatar_v: number | null }) => (u.avatar_v ? `/api/avatar/${u.username}?v=${u.avatar_v}` : null);
const SESSION = 'umt_s';
const SESSION_MS = 180 * 24 * 60 * 60_000;
const secureCookie = (c: C) => new URL(c.req.url).protocol === 'https:';

async function startSession(c: C, userId: number) {
  const token = randomToken();
  const now = Date.now();
  await c.env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now, now + SESSION_MS).run();
  setCookie(c, SESSION, token, { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: SESSION_MS / 1000, secure: secureCookie(c) });
}
async function currentUser(c: C) {
  const t = getCookie(c, SESSION);
  if (!t || !/^[A-Za-z0-9_-]{20,64}$/.test(t)) return null;
  return c.env.DB.prepare(`SELECT ${USER_COLS} FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?`)
    .bind(await sha256(t), Date.now()).first<UserRow>();
}
const userTree = (db: D1, userId: number) => db.prepare('SELECT * FROM trees WHERE user_id = ? ORDER BY id LIMIT 1').bind(userId).first<TreeRow>();
/** the tree that is "mine": the signed-in account's, else the one this device planted before accounts existed */
async function myTree(c: C) {
  const u = await currentUser(c);
  if (u) return userTree(c.env.DB, u.id);
  return deviceTree(c);
}
/** a tree planted on this device before signing in moves into the account, once */
async function claimDeviceTree(c: C, userId: number) {
  const dev = await deviceTree(c);
  if (!dev || dev.user_id) return;
  if (await userTree(c.env.DB, userId)) return;
  await c.env.DB.prepare('UPDATE trees SET user_id = ? WHERE id = ? AND user_id IS NULL').bind(userId, dev.id).run();
}
const accountView = (u: UserRow) => ({ username: u.username, name: u.display_name || u.username, via: u.provider ?? 'password', avatar: avatarUrl(u) });

/** the network a request comes from, hashed: enough to spot one place planting many trees, never stored raw */
const netHash = (c: C) => sha256(`umt-net-v1:${ipOf(c)}`);
const NET_TREES = 2;                     // trees per network per 30 days: a household, not a farm
const NET_WINDOW = 30 * 24 * 60 * 60_000;

/** how many other trees this tree's owner has left a gift under. Never shown to anyone as who-gave-what. */
const givenBy = async (db: D1, treeId: number) =>
  (await db.prepare('SELECT COUNT(DISTINCT tree_id) AS n FROM gifts WHERE giver_tree_id = ? AND tree_id != ? AND is_hidden = 0').bind(treeId, treeId).first<{ n: number }>())?.n ?? 0;

const visibleGifts = async (db: D1, treeId: number) =>
  (await db.prepare('SELECT * FROM gifts WHERE tree_id = ? AND is_hidden = 0 ORDER BY id').bind(treeId).all<GiftRow>()).results;

/**
 * THE LOCK. A message leaves the server only when the gift is open (past the tree's unlock instant,
 * or early-peeked) AND the viewer is the tree's owner.
 */
function giftView(g: GiftRow, tree: TreeRow, owner: boolean, now: number) {
  const open = now >= tree.unlock_at || g.is_peeked === 1;
  const canRead = open && owner;
  const hasReal = !!(g.real_label || g.real_url || g.real_code);
  return {
    id: g.id, style: g.style, placement: g.placement_type, slot: g.slot_index,
    hint: g.hint || null, locked: !open, peeked: g.is_peeked === 1,
    message: canRead ? g.message : null, createdAt: g.created_at,
    // everyone may know a real gift is inside; what it is, its link and its code obey the same lock as the note
    hasReal,
    real: canRead && hasReal ? { label: g.real_label || null, url: g.real_url || null, code: g.real_code || null } : null,
  };
}

const wishesOf = async (db: D1, treeId: number) =>
  (await db.prepare('SELECT * FROM wishes WHERE tree_id = ? ORDER BY id').bind(treeId).all<WishRow>()).results;
/** The owner never learns what's been claimed: that would spoil the surprise. */
const wishView = (w: WishRow, owner: boolean) => ({ id: w.id, title: w.title, url: w.url || null, claimed: owner ? null : w.claimed_at > 0 });

async function treeView(c: C, tree: TreeRow) {
  const now = Date.now();
  const owner = await isOwner(c, tree);
  const gifts = await visibleGifts(c.env.DB, tree.id);
  const earned = Math.floor(gifts.length / 3);
  return {
    now,
    tree: { slug: tree.slug, name: tree.display_name, theme: tree.theme, unlockAt: tree.unlock_at, giftCount: gifts.length, avatar: tree.user_id ? avatarUrl((await c.env.DB.prepare('SELECT username, avatar_v FROM users WHERE id = ?').bind(tree.user_id).first<{ username: string; avatar_v: number | null }>()) ?? { username: '', avatar_v: null }) : null },
    owner: owner ? { peeksEarned: earned, peeksUsed: tree.peeks_used, peeksAvailable: Math.max(0, earned - tree.peeks_used), globe: tree.on_globe === 1, place: tree.on_globe ? tree.place || null : null, given: await givenBy(c.env.DB, tree.id) } : null,
    gifts: gifts.map((g) => giftView(g, tree, owner, now)),
    wishes: (await wishesOf(c.env.DB, tree.id)).map((w) => wishView(w, owner)),
    links: (await c.env.DB.prepare('SELECT id, kind, value FROM links WHERE tree_id = ? ORDER BY id').bind(tree.id).all<LinkRow>()).results,
  };
}

/* ------------------------------------------------------------------ API */

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', async (c, next) => {
  await next();
  if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Something slipped on the ice. Try again.' }, 500);
});

app.post('/api/trees', async (c) => {
  const db = c.env.DB;
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Sign in to plant your tree.', needsAccount: true }, 401);
  const mineHere = await userTree(db, user.id);
  if (mineHere) return c.json({ error: 'You already have a tree. One each, so there’s room under everyone’s.', slug: mineHere.slug }, 409);
  if (await limited(db, `tree:${ipOf(c)}`, 3, 60 * 60_000)) return c.json({ error: 'Too many trees planted from here. Try again in a bit.' }, 429);
  const net = await netHash(c);
  const fromNet = await db.prepare('SELECT COUNT(*) AS n FROM trees WHERE net_hash = ? AND created_at > ?').bind(net, Date.now() - NET_WINDOW).first<{ n: number }>();
  if ((fromNet?.n ?? 0) >= NET_TREES)
    return c.json({ error: 'Enough trees have been planted from this network already. If one of them is yours, open it on the device you planted it from.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const name = clean(body.name, 32);
  if (name.length < 1) return c.json({ error: 'Give your tree a name.' }, 400);
  const theme: Theme = THEMES.includes(body.theme) ? body.theme : 'classic';
  const token = newToken();
  const recovery = newRecoveryCode();
  const slug = await makeSlug(db, name);
  const where = body.globe === true ? placeOf(c, slug) : null;
  await db
    .prepare('INSERT INTO trees (slug, display_name, theme, owner_token_hash, recovery_code, unlock_at, created_at, lat, lon, place, on_globe, net_hash, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(slug, name, theme, await sha256(token), await sha256(normalizeRecovery(recovery)), unlockAtFor(Number(body.tzOffset)), Date.now(), where?.lat ?? null, where?.lon ?? null, where?.place ?? '', where ? 1 : 0, net, user.id)
    .run();
  rememberDevice(c, slug, token);
  return c.json({ slug, ownerToken: token, recoveryCode: recovery }, 201);
});

app.get('/api/trees/:slug', async (c) => {
  const tree = await getTree(c.env.DB, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  return c.json(await treeView(c, tree));
});

app.post('/api/trees/:slug/gifts', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  const ip = ipOf(c);
  if ((await limited(db, `gift:${ip}`, 20, 10 * 60_000)) || (await limited(db, `gift:${ip}:${tree.id}`, 6, 10 * 60_000)))
    return c.json({ error: 'Easy, Santa. Give it a few minutes before leaving more.' }, 429);

  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const style = Number(body.style);
  if (!Number.isInteger(style) || style < 0 || style > 7) return c.json({ error: 'Pick an ornament or a box.' }, 400);
  const message = clean(body.message, 280, true);
  const hint = clean(body.hint, 60);
  if (message.length < 2) return c.json({ error: 'Write a note to tuck inside.' }, 400);
  const real = (body.real ?? {}) as Record<string, unknown>;
  const realLabel = clean(real.label, 80);
  const realUrl = safeUrl(real.url);
  const realCode = clean(real.code, 64);
  if (realUrl === null) return c.json({ error: 'That gift link doesn’t look right. Paste the full https:// link.' }, 400);
  if ((realUrl || realCode) && !realLabel) return c.json({ error: 'Say what the real gift is, so they know what they’re opening.' }, 400);

  const placement = placementFor(style);
  const rows = (await db.prepare('SELECT slot_index FROM gifts WHERE tree_id = ? AND placement_type = ? AND slot_index >= 0').bind(tree.id, placement).all<{ slot_index: number }>()).results;
  const taken = new Set(rows.map((r) => r.slot_index));
  const slot = [...Array(MAX_SLOTS[placement]).keys()].find((i) => !taken.has(i));
  if (slot === undefined)
    return c.json({ error: placement === 'ornament' ? 'This tree is full of ornaments. Try a box under it.' : 'No room left in the snow. Try an ornament.' }, 409);

  // the giver stays anonymous to the receiver; only the giver's own tree learns that it gave
  const giver = await myTree(c);
  const g = await db
    .prepare('INSERT INTO gifts (tree_id, style, placement_type, slot_index, message, hint, created_at, real_label, real_url, real_code, giver_tree_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *')
    .bind(tree.id, style, placement, slot, message, hint, Date.now(), realLabel, realUrl, realCode, giver && giver.id !== tree.id ? giver.id : null)
    .first<GiftRow>();
  if (!g) return c.json({ error: 'Someone else just took that spot. Try again.' }, 409);
  const given = giver && giver.id !== tree.id ? await givenBy(db, giver.id) : null;
  return c.json({ gift: giftView(g, tree, false, Date.now()), given }, 201);
});

app.post('/api/trees/:slug/gifts/:id/peek', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can peek.' }, 403);
  const g = await db.prepare('SELECT * FROM gifts WHERE id = ? AND tree_id = ? AND is_hidden = 0').bind(Number(c.req.param('id')), tree.id).first<GiftRow>();
  if (!g) return c.json({ error: 'That gift is gone.' }, 404);
  const now = Date.now();
  if (g.is_peeked || now >= tree.unlock_at) return c.json({ gift: giftView(g, tree, true, now) });
  const earned = Math.floor((await visibleGifts(db, tree.id)).length / 3);
  // atomic spend: only succeeds while a peek is still available
  const spent = await db.prepare('UPDATE trees SET peeks_used = peeks_used + 1 WHERE id = ? AND peeks_used < ?').bind(tree.id, earned).run();
  if (spent.meta.changes !== 1) return c.json({ error: 'No Early Peeks left. Every 3 gifts earns one.' }, 402);
  await db.prepare('UPDATE gifts SET is_peeked = 1 WHERE id = ?').bind(g.id).run();
  return c.json({ gift: giftView({ ...g, is_peeked: 1 }, tree, true, now) });
});

app.post('/api/trees/:slug/gifts/:id/hide', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can hide gifts.' }, 403);
  const r = await db.prepare('UPDATE gifts SET is_hidden = 1, slot_index = -id WHERE id = ? AND tree_id = ? AND is_hidden = 0').bind(Number(c.req.param('id')), tree.id).run();
  if (r.meta.changes !== 1) return c.json({ error: 'That gift is gone.' }, 404);
  return c.json({ ok: true });
});

/* ---- wishlist: the owner lists real things; friends see it, and can quietly call dibs */

app.post('/api/trees/:slug/wishes', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can edit the wishlist.' }, 403);
  if (await limited(db, `wish:${tree.id}`, 40, 60 * 60_000)) return c.json({ error: 'That’s a lot of wishes. Try again later.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const title = clean(body.title, 80);
  const url = safeUrl(body.url);
  if (title.length < 2) return c.json({ error: 'What do you wish for?' }, 400);
  if (url === null) return c.json({ error: 'That link doesn’t look right. Paste the full https:// link.' }, 400);
  const n = await db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE tree_id = ?').bind(tree.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_WISHES) return c.json({ error: `Three wishes max. Remove one to swap it.` }, 409);
  const w = await db.prepare('INSERT INTO wishes (tree_id, title, url, created_at) VALUES (?, ?, ?, ?) RETURNING *').bind(tree.id, title, url, Date.now()).first<WishRow>();
  return c.json({ wish: wishView(w!, true) }, 201);
});

app.delete('/api/trees/:slug/wishes/:id', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can edit the wishlist.' }, 403);
  await db.prepare('DELETE FROM wishes WHERE id = ? AND tree_id = ?').bind(Number(c.req.param('id')), tree.id).run();
  return c.json({ ok: true });
});

app.post('/api/trees/:slug/wishes/:id/claim', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (await isOwner(c, tree)) return c.json({ error: 'No peeking at your own wishlist.' }, 403);
  if (await limited(db, `claim:${ipOf(c)}`, 10, 10 * 60_000)) return c.json({ error: 'Easy, Santa. Give it a few minutes.' }, 429);
  const r = await db.prepare('UPDATE wishes SET claimed_at = ? WHERE id = ? AND tree_id = ? AND claimed_at = 0').bind(Date.now(), Number(c.req.param('id')), tree.id).run();
  if (r.meta.changes !== 1) return c.json({ error: 'Someone already called dibs on that one.' }, 409);
  return c.json({ ok: true });
});

/* ---- send-me-something: the owner's payment apps, wallets and socials, shown to visitors */

app.post('/api/trees/:slug/links', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can add these.' }, 403);
  if (await limited(db, `link:${tree.id}`, 60, 60 * 60_000)) return c.json({ error: 'That’s a lot of changes. Try again later.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const r = checkLink(String(body.kind ?? ''), body.value);
  if ('error' in r) return c.json({ error: r.error }, 400);
  const n = await db.prepare('SELECT COUNT(*) AS n FROM links WHERE tree_id = ?').bind(tree.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= MAX_LINKS) return c.json({ error: `That’s plenty. Keep it to ${MAX_LINKS}.` }, 409);
  const row = await db
    .prepare('INSERT OR IGNORE INTO links (tree_id, kind, value, created_at) VALUES (?, ?, ?, ?) RETURNING id, kind, value')
    .bind(tree.id, body.kind, r.value, Date.now())
    .first<LinkRow>();
  if (!row) return c.json({ error: 'That one’s already on your list.' }, 409);
  return c.json({ link: row }, 201);
});

app.delete('/api/trees/:slug/links/:id', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can remove these.' }, 403);
  await db.prepare('DELETE FROM links WHERE id = ? AND tree_id = ?').bind(Number(c.req.param('id')), tree.id).run();
  return c.json({ ok: true });
});

/* ---- the world globe: every tree whose owner chose to show it, at city level */

app.post('/api/trees/:slug/globe', async (c) => {
  const db = c.env.DB;
  const tree = await getTree(db, c.req.param('slug'));
  if (!tree) return c.json({ error: 'No tree grows here.' }, 404);
  if (!(await isOwner(c, tree))) return c.json({ error: 'Only the tree’s owner can do that.' }, 403);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  if (body.on !== true) {
    await db.prepare("UPDATE trees SET on_globe = 0, lat = NULL, lon = NULL, place = '' WHERE id = ?").bind(tree.id).run();
    return c.json({ globe: false, place: null });
  }
  const where = placeOf(c, tree.slug);
  if (!where) return c.json({ error: 'Couldn’t tell where you are from here. Try again on another network.' }, 422);
  await db.prepare('UPDATE trees SET on_globe = 1, lat = ?, lon = ?, place = ? WHERE id = ?').bind(where.lat, where.lon, where.place, tree.id).run();
  return c.json({ globe: true, place: where.place || null });
});

app.get('/api/globe', async (c) => {
  const rows = (
    await c.env.DB.prepare(
      `SELECT t.slug, t.display_name AS name, t.theme, t.lat, t.lon, t.place, t.created_at AS at,
              (SELECT COUNT(*) FROM gifts g WHERE g.tree_id = t.id AND g.is_hidden = 0) AS gifts,
              (SELECT COUNT(DISTINCT g.tree_id) FROM gifts g WHERE g.giver_tree_id = t.id AND g.tree_id != t.id AND g.is_hidden = 0) AS given
       FROM trees t WHERE t.on_globe = 1 AND t.lat IS NOT NULL ORDER BY t.id DESC LIMIT 3000`,
    ).all<{ slug: string; name: string; theme: string; lat: number; lon: number; place: string; at: number; gifts: number; given: number }>()
  ).results;
  const totals = await c.env.DB.prepare('SELECT (SELECT COUNT(*) FROM trees) AS trees, (SELECT COUNT(*) FROM gifts WHERE is_hidden = 0) AS gifts').first<{ trees: number; gifts: number }>();
  c.header('Cache-Control', 'public, max-age=30');
  return c.json({ trees: rows, totals });
});

/** Reopen a tree on another device. Rotates the owner token, so the code is the master key. */
/** which tree this device owns, so a returning visitor lands on it without typing anything */
app.get('/api/me', async (c) => {
  const user = await currentUser(c);
  const tree = user ? await userTree(c.env.DB, user.id) : await deviceTree(c);
  const account = user ? accountView(user) : null;
  const providers = providersOn(c.env);
  if (!tree) return c.json({ slug: null, account, providers });
  const given = await givenBy(c.env.DB, tree.id);
  return c.json({ slug: tree.slug, name: tree.display_name, given, account, providers });
});

/* ---------- profile picture: resized to a small square in the browser, kept with the account */
const AVATAR_MAX = 80_000;
const AVATAR_RE = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAGIC: Record<string, number[]> = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff], webp: [0x52, 0x49, 0x46, 0x46] };
app.post('/api/me/avatar', async (c) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Sign in to add a picture.' }, 401);
  if (await limited(c.env.DB, `avatar:${user.id}`, 20, 60 * 60_000)) return c.json({ error: 'That’s a lot of new pictures. Try again later.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const m = typeof body.image === 'string' && body.image.length < AVATAR_MAX * 1.4 ? AVATAR_RE.exec(body.image) : null;
  if (!m) return c.json({ error: 'That picture didn’t come through. Try a JPG or PNG.' }, 400);
  const bytes = Uint8Array.from(atob(m[2]).slice(0, 4), (ch) => ch.charCodeAt(0));
  if (!MAGIC[m[1]].every((b, i) => bytes[i] === b)) return c.json({ error: 'That isn’t a picture.' }, 400);
  const v = Date.now();
  await c.env.DB.prepare('UPDATE users SET avatar = ?, avatar_v = ? WHERE id = ?').bind(body.image, v, user.id).run();
  return c.json({ avatar: avatarUrl({ username: user.username, avatar_v: v }) });
});
app.delete('/api/me/avatar', async (c) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: 'Sign in first.' }, 401);
  await c.env.DB.prepare('UPDATE users SET avatar = NULL, avatar_v = NULL WHERE id = ?').bind(user.id).run();
  return c.json({ avatar: null });
});
app.get('/api/avatar/:username', async (c) => {
  const row = await c.env.DB.prepare('SELECT avatar FROM users WHERE username = ?').bind(normUsername(c.req.param('username'))).first<{ avatar: string | null }>();
  const m = row?.avatar ? AVATAR_RE.exec(row.avatar) : null;
  if (!m) return c.json({ error: 'No picture' }, 404);
  const bin = atob(m[2]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Response(out, { headers: { 'content-type': `image/${m[1]}`, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
});

/* ---------- username + password */
app.post('/api/auth/signup', async (c) => {
  const db = c.env.DB;
  if (await limited(db, `signup:${ipOf(c)}`, 5, 60 * 60_000)) return c.json({ error: 'Too many new accounts from here. Try again in an hour.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const username = normUsername(body.username);
  if (!USERNAME.test(username)) return c.json({ error: 'Usernames are 3 to 20 letters, numbers, dots or underscores.', field: 'username' }, 400);
  const bad = passwordProblem(body.password);
  if (bad) return c.json({ error: bad, field: 'password' }, 400);
  if (await db.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()) return c.json({ error: 'That username is taken. Try another.', field: 'username' }, 409);
  const r = await db.prepare('INSERT INTO users (username, pass_hash, display_name, created_at) VALUES (?, ?, ?, ?)').bind(username, await hashPassword(body.password), username, Date.now()).run();
  const id = Number(r.meta.last_row_id);
  await startSession(c, id);
  await claimDeviceTree(c, id);
  const tree = await userTree(db, id);
  return c.json({ account: { username, name: username, via: 'password', avatar: null }, slug: tree?.slug ?? null }, 201);
});

app.post('/api/auth/login', async (c) => {
  const db = c.env.DB;
  if (await limited(db, `login:${ipOf(c)}`, 12, 15 * 60_000)) return c.json({ error: 'Too many tries. Wait a few minutes.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const username = normUsername(body.username);
  const user = USERNAME.test(username) ? await db.prepare('SELECT * FROM users WHERE username = ?').bind(username).first<UserRow & { avatar?: string }>() : null;
  const ok = await checkPassword(typeof body.password === 'string' ? body.password : '', user?.pass_hash ?? null);
  if (!user || !ok) return c.json({ error: user && !user.pass_hash ? 'This account signs in with Google.' : 'That username and password don’t match.' }, 401);
  await startSession(c, user.id);
  await claimDeviceTree(c, user.id);
  const tree = await userTree(db, user.id);
  return c.json({ account: accountView(user), slug: tree?.slug ?? null });
});

app.post('/api/auth/logout', async (c) => {
  const t = getCookie(c, SESSION);
  if (t) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(t)).run();
  setCookie(c, SESSION, '', { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 0, secure: secureCookie(c) });
  setCookie(c, COOKIE, '', { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 0, secure: secureCookie(c) });
  return c.json({ ok: true });
});

/* ---------- Google: on once its secret is set */
const OA = 'umt_oa';
const isProvider = (p: string): p is Provider => p === 'google';
const safeNext = (n: unknown) => (typeof n === 'string' && /^\/(?!\/)[\w\-/?=&.%]*$/.test(n) ? n : '/');
const callbackUrl = (c: C, p: Provider) => `${new URL(c.req.url).origin}/api/auth/${p}/callback`;

app.get('/api/auth/:p/start', async (c) => {
  const p = c.req.param('p');
  if (!isProvider(p) || !providersOn(c.env).includes(p)) return c.redirect('/?signin=off');
  const state = randomToken(16), verifier = randomToken(32);
  setCookie(c, OA, `${p}.${state}.${verifier}.${encodeURIComponent(safeNext(c.req.query('next')))}`, { httpOnly: true, sameSite: 'Lax', path: '/api/auth', maxAge: 600, secure: secureCookie(c) });
  return c.redirect(await authorizeUrl(p, c.env, callbackUrl(c, p), state, verifier));
});

app.get('/api/auth/:p/callback', async (c) => {
  const db = c.env.DB;
  const p = c.req.param('p');
  const [cp, state, verifier, next] = (getCookie(c, OA) ?? '').split('.');
  setCookie(c, OA, '', { path: '/api/auth', maxAge: 0 });
  const code = c.req.query('code');
  if (!isProvider(p) || cp !== p || !state || state !== c.req.query('state') || !code) return c.redirect('/?signin=failed');
  const prof = await profileFrom(p, c.env, code, callbackUrl(c, p), verifier).catch(() => null);
  if (!prof) return c.redirect('/?signin=failed');
  let user = await db.prepare('SELECT * FROM users WHERE provider = ? AND provider_id = ?').bind(p, prof.id).first<UserRow>();
  if (!user) {
    let base = normUsername(prof.handle).replace(/[^a-z0-9_.]/g, '').slice(0, 16);
    if (base.length < 3) base = `elf${base}`;
    let username = base;
    for (let i = 0; await db.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first(); i++) username = `${base}${randInt(i < 5 ? 1000 : 100000)}`;
    const r = await db.prepare('INSERT INTO users (username, provider, provider_id, display_name, created_at) VALUES (?, ?, ?, ?, ?)').bind(username, p, prof.id, clean(prof.name, 40), Date.now()).run();
    user = { id: Number(r.meta.last_row_id) } as UserRow;
  }
  await startSession(c, user.id);
  await claimDeviceTree(c, user.id);
  return c.redirect(safeNext(decodeURIComponent(next ?? '')));
});

/** a device that has already moved its tree here keeps its header token too: hand the cookie over */
app.post('/api/me/remember', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const tree = await getTree(c.env.DB, clean(body.slug, 48));
  const tok = c.req.header('x-owner-token');
  if (!tree || !tok || (await sha256(tok)) !== tree.owner_token_hash) return c.json({ ok: false }, 403);
  rememberDevice(c, tree.slug, tok);
  return c.json({ ok: true });
});

app.post('/api/recover', async (c) => {
  const db = c.env.DB;
  if (await limited(db, `recover:${ipOf(c)}`, 10, 15 * 60_000)) return c.json({ error: 'Too many tries. Wait a few minutes.' }, 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, any>;
  const code = normalizeRecovery(clean(body.code, 24));
  const tree = await db.prepare('SELECT * FROM trees WHERE recovery_code = ?').bind(await sha256(code)).first<TreeRow>();
  if (!tree) return c.json({ error: 'That code doesn’t open any tree.' }, 404);
  const token = newToken();
  await db.prepare('UPDATE trees SET owner_token_hash = ? WHERE id = ?').bind(await sha256(token), tree.id).run();
  rememberDevice(c, tree.slug, token);
  // the backup key is also the way back into a tree's account when its password is lost
  if (tree.user_id) await startSession(c, tree.user_id);
  return c.json({ slug: tree.slug, ownerToken: token });
});

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

/* ------------------------------------------------------------------ pages, with per-tree link previews */

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

async function page(c: C) {
  const url = new URL(c.req.url);
  const res = await c.env.ASSETS.fetch(new Request(new URL('/', url)));
  let html = await res.text();
  const origin = url.origin;
  const m = url.pathname.match(/^\/t\/([a-z0-9-]{1,40})\/?$/i);
  let status = 200;
  if (m) {
    const tree = await getTree(c.env.DB, m[1]);
    if (tree) {
      const title = `Leave a gift under ${tree.display_name}’s tree`;
      const desc = `Write an anonymous note and hang it on ${tree.display_name}’s tree. Sealed until Dec 25.`;
      html = html
        .replace(/<title>.*?<\/title>/, `<title>${esc(title)} · Under My Tree</title>`)
        .replace(/(property="og:title" content=")[^"]*/, `$1${esc(title)}`)
        .replace(/(name="twitter:title" content=")[^"]*/, `$1${esc(title)}`)
        .replace(/(property="og:description" content=")[^"]*/, `$1${esc(desc)}`)
        .replace(/(name="description" content=")[^"]*/, `$1${esc(desc)}`);
    } else status = 404;
  }
  html = html.replace(/(property="og:url" content=")[^"]*/, `$1${esc(origin + url.pathname)}`).replaceAll('__ORIGIN__', origin);
  return c.html(html, status as 200, { 'Cache-Control': 'no-cache' });
}

app.get('/', page);
app.get('/t/*', page);
// everything else is a static file (Pages serves index.html for unknown paths)
app.all('*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  // a missing hashed file must never come back as the HTML page (it would be cached as broken JS/CSS)
  if (new URL(c.req.url).pathname.startsWith('/assets/') && (res.headers.get('content-type') ?? '').includes('text/html'))
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return res;
});

export default app;
