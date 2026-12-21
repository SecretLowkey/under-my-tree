import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { World, hasWebGL, type GiftInfo } from './scene/World';
import { THEMES, THEME_LIST, type ThemeId } from './scene/themes';
import { STYLE_NAMES, isOrnament } from './scene/gifts';
import { api, owner, ApiError, type Account, type Provider, type Gift, type TreeData, type Wish, type RealGift, type Link } from './api';
import { PLATFORMS, PLATFORM, GROUPS, checkLink, type Platform } from '../worker/platforms';
import { PlatformLogo, StoreLogo, storeName } from './logos';
import { WorldMap, MapToggle } from './WorldMap';
import { sound } from './audio';
import { drawPaper, drawSeal } from './paper';
import { renderGiftCard, renderInvite, downloadCard, shareCard, xIntent, copyText, shortUrl, type CardFormat } from './share';

/* ================================================================== loading screen (lives in index.html) */

type Loader = { set(p: number): void; done(): void };
const loader = (): Loader | undefined => (window as unknown as { __umtLoader?: Loader }).__umtLoader;

/* ================================================================== routing */

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = useCallback((p: string) => { history.pushState(null, '', p); setPath(p.split('?')[0]); }, []);
  return [path, go] as const;
}

const DEFAULT_UNLOCK = new Date('2026-12-25T00:00:00').getTime();

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return now;
}

function countdown(ms: number) {
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 86400))}d · ${p(Math.floor((s % 86400) / 3600))}h · ${p(Math.floor((s % 3600) / 60))}m · ${p(s % 60)}s`;
}

const possessive = (n: string) => (/s$/i.test(n) ? `${n}’` : `${n}’s`);
const HINTS = ['someone from your 2026', 'your favorite coworker', 'guess who', 'an old friend', 'the group chat'];

/* ================================================================== icons (hand-drawn SVG, no emoji) */

const Icon = {
  user: <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="8.5" r="3.6" /><path d="M4.8 20c1.2-3.6 4-5.4 7.2-5.4s6 1.8 7.2 5.4" /></svg>,
  eye: (open: boolean) => (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  ),
  out: <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4M9 16l-4-4 4-4M5 12h10" /></svg>,
  share: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3.5v11M7.5 8 12 3.5 16.5 8" /><path d="M5 12.5v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
  ),
  wallet: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 9.5h18M16 14h2" /><path d="M6 6l9-2.5 1 2.5" /></svg>
  ),
  phone: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="2.8" width="10" height="18.4" rx="2.4" /><path d="M11 18h2" /></svg>
  ),
  tree: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2.8l4.5 6h-2.6l4.1 5.4h-2.8l3.8 5H5l3.8-5H6l4.1-5.4H7.5z" /><path d="M12 19.2v2" /></svg>
  ),
  chev: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 6l6 6-6 6" /></svg>
  ),
  spark: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18" /></svg>
  ),
  gift: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="9" width="17" height="11" rx="1.5" /><path d="M2.5 9h19M12 9v11" /><path d="M12 9c-1.5-3.5-6-4-6-1.5S10 9 12 9zm0 0c1.5-3.5 6-4 6-1.5S14 9 12 9z" /></svg>
  ),
  key: (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="15" r="4" /><path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></svg>
  ),
  globe: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.2 3.8 8.5s-1.2 6.1-3.8 8.5c-2.6-2.4-3.8-5.2-3.8-8.5S9.4 5.9 12 3.5z" /></svg>
  ),
  giftbox: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
      <rect x="3.5" y="9" width="17" height="11" rx="1.5" /><path d="M2.5 9h19M12 9v11" /><path d="M12 9c-1.5-3.5-6-4-6-1.5S10 9 12 9zm0 0c1.5-3.5 6-4 6-1.5S14 9 12 9z" />
    </svg>
  ),
  external: (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
  ),
  sound: (on: boolean) => (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <path d="M4 9.5h3l4.5-4v13L7 14.5H4z" />
      {on ? <><path d="M15 9c1 .9 1.5 1.9 1.5 3s-.5 2.1-1.5 3" /><path d="M17.5 6.5c1.8 1.5 2.7 3.3 2.7 5.5s-.9 4-2.7 5.5" /></> : <path d="M15.5 9.5l5 5m0-5l-5 5" />}
    </svg>
  ),
  close: <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  arrow: <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M5 12h14m-5-5l5 5-5 5" /></svg>,
  holly: (
    <svg className="holly" viewBox="0 0 32 24" width="26" height="20" aria-hidden>
      <path d="M15 13c-3-1-5-4-5-8 1 1 3 1 4 0 0 2 2 3 3 3-1 1-1 3 0 4z" fill="#2f8a4a" />
      <path d="M17 13c3-1 6-3 7-7-1 1-3 1-4 0 0 2-2 3-3 2 1 1 1 3 0 5z" fill="#246e3b" />
      <circle cx="14.5" cy="15" r="2.6" fill="#e0262d" /><circle cx="18.6" cy="15.6" r="2.6" fill="#c4141b" /><circle cx="16.6" cy="18.6" r="2.6" fill="#e0262d" />
      <circle cx="13.8" cy="14.2" r=".8" fill="#ffd0d0" opacity=".8" /><circle cx="15.9" cy="17.8" r=".8" fill="#ffd0d0" opacity=".8" />
    </svg>
  ),
  bell: (
    <svg className="bell" viewBox="0 0 24 24" width="13" height="13" aria-hidden fill="#ffd28a">
      <path d="M12 3a1.3 1.3 0 011.3 1.3v.5A6 6 0 0118 10.7v3.6l1.8 2.4H4.2L6 14.3v-3.6a6 6 0 014.7-5.9v-.5A1.3 1.3 0 0112 3z" />
      <circle cx="12" cy="19.2" r="1.8" fill="#c4141b" />
    </svg>
  ),
  lock: <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="5" y="10.5" width="14" height="10" rx="1" /><path d="M8 10.5V8a4 4 0 018 0v2.5" /></svg>,
};

/* ================================================================== app */

type Sheet =
  | { kind: 'compose'; real?: boolean }
  | { kind: 'share'; mode: 'invite' | 'gift'; gift?: Gift }
  | { kind: 'planted'; slug: string; code: string }
  | { kind: 'recover' }
  | { kind: 'tease'; gift: Gift }
  | { kind: 'card'; gift: Gift }
  | { kind: 'mine' }
  | { kind: 'auth'; mode: 'signup' | 'login'; why?: 'plant' | 'protect' }
  | { kind: 'account' }
  | { kind: 'wishlist' }
  | { kind: 'send' }
  | null;

const DECOR: GiftInfo[] = [
  { id: -1, style: 0, slot: 0, locked: true, readable: false }, { id: -2, style: 1, slot: 1, locked: true, readable: false },
  { id: -3, style: 2, slot: 2, locked: true, readable: false }, { id: -4, style: 3, slot: 3, locked: true, readable: false },
  { id: -5, style: 0, slot: 4, locked: true, readable: false }, { id: -6, style: 2, slot: 6, locked: true, readable: false },
  { id: -7, style: 4, slot: 0, locked: true, readable: false }, { id: -8, style: 6, slot: 1, locked: true, readable: false },
  { id: -9, style: 5, slot: 2, locked: true, readable: false },
];

export default function App() {
  const [path, go] = usePath();
  const slug = path.match(/^\/t\/([a-z0-9-]{1,40})\/?$/i)?.[1]?.toLowerCase() ?? null;
  const onMap = /^\/world\/?$/.test(path);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<World | null>(null);
  const [webgl] = useState(hasWebGL);
  const [ready, setReady] = useState(false);
  const [muted, setMuted] = useState(sound.muted);
  const [data, setData] = useState<TreeData | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [toast, setToast] = useState<{ text: string; cta?: { label: string; on: () => void } } | null>(null);
  const [hoverId, setHoverId] = useState<number | null>(null);
  const [homeTheme, setHomeTheme] = useState<ThemeId>('classic');
  const [unwrapping, setUnwrapping] = useState(false);
  const [live, setLive] = useState(() => !document.getElementById('loader'));
  const now = useNow();

  const unlockAt = data?.tree.unlockAt ?? DEFAULT_UNLOCK;
  const cd = countdown(unlockAt - now);
  const gifts = useMemo(() => [...(data?.gifts ?? [])].sort((a, b) => a.id - b.id), [data]);
  const numberOf = (id: number) => gifts.findIndex((g) => g.id === id) + 1;
  const isOwner = !!data?.owner;
  // this device's tree: the server remembers it in a cookie, so nobody signs in or types a code
  const [mine, setMine] = useState<string | null>(owner.mine);
  const [me, setMe] = useState<{ name: string; given: number } | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const afterAuth = useRef<(() => void) | null>(null);
  useEffect(() => {
    const back = new URLSearchParams(location.search).get('signin');
    if (back) {
      history.replaceState(null, '', location.pathname);
      setTimeout(() => flash(back === 'off' ? 'That sign-in option isn’t switched on yet.' : 'Sign-in didn’t go through. Try again.'), 600);
    }
    api.me().then(async (r) => {
      setAccount(r.account); setProviders(r.providers ?? []);
      if (r.slug) { owner.adopt(r.slug); setMine(r.slug); setMe({ name: r.name ?? '', given: r.given ?? 0 }); return; }
      const m = owner.mine();
      // planted before the cookie existed: hand this device's saved key to the server once
      if (m && owner.token(m) && (await api.remember(m).then((x) => x.ok, () => false))) { setMine(m); return; }
      if (m) { owner.forget(); setMine(null); }
    }).catch(() => {});
  }, []);

  const flash = useCallback((text: string, cta?: { label: string; on: () => void }) => {
    setToast({ text, cta });
    window.clearTimeout((flash as unknown as { t?: number }).t);
    (flash as unknown as { t?: number }).t = window.setTimeout(() => setToast(null), cta ? 9000 : 4200);
  }, []);

  // starting on the map: the clearing is only built once someone heads for a tree
  const [needTree, setNeedTree] = useState(!onMap);
  useEffect(() => { if (!onMap) setNeedTree(true); }, [onMap]);
  const [mapReady, setMapReady] = useState(false);

  /* ------------------------------------------ world lifecycle */
  useEffect(() => {
    if (!webgl || !needTree || !canvasRef.current) return;
    let w: World;
    try {
      w = new World(canvasRef.current, 'classic');
    } catch (e) {
      console.warn('WebGL init failed', e);
      return;
    }
    worldRef.current = w;
    if (import.meta.env.DEV) (window as unknown as { __world: World }).__world = w;
    requestAnimationFrame(() => setReady(true));
    return () => { w.dispose(); worldRef.current = null; };
  }, [webgl, needTree]);

  // opening: the loading screen is the tree itself being decorated; once it's dressed and the data is in,
  // the camera settles and the page slides in around it
  const introDone = useRef(false);
  const decorStarted = useRef(false);
  const [dressed, setDressed] = useState(false);
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (live || decorStarted.current) return;
    if (onMap) return;
    const w = worldRef.current;
    if (!webgl) { decorStarted.current = true; setDressed(true); return; }
    if (!ready || !w) return;
    let raf = 0, n = 0;
    // a few frames for the GPU to compile shaders before the curtain lifts
    const tick = () => {
      if (++n < 4) { raf = requestAnimationFrame(tick); return; }
      if (decorStarted.current) return;
      decorStarted.current = true;
      void w.playDecorate().then(() => setDressed(true));
      [0, 0.22, 0.5, 0.86].forEach((f, i) => window.setTimeout(() => setStep(i), f * 3600));
      loader()?.done();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ready, webgl, live, onMap]);

  useEffect(() => {
    if (introDone.current || live) return;
    const dataOk = !slug || data != null || notFound;
    if (onMap) {
      if (!(mapReady || !webgl)) return;
      introDone.current = true;
      loader()?.done();
      window.setTimeout(() => setLive(true), 200);
      return;
    }
    if (!dressed || !dataOk) return;
    introDone.current = true;
    worldRef.current?.settle();
    window.setTimeout(() => setLive(true), webgl ? 700 : 200); // not cancelled: a re-render must never strand the page
  }, [dressed, slug, data, notFound, live, onMap, mapReady, webgl]);

  // unlock audio on the first gesture anywhere
  useEffect(() => {
    const on = () => sound.unlock();
    window.addEventListener('pointerdown', on, { once: false, passive: true });
    window.addEventListener('keydown', on, { once: true });
    return () => { window.removeEventListener('pointerdown', on); window.removeEventListener('keydown', on); };
  }, []);

  /* ------------------------------------------ data */
  const toInfo = (g: Gift): GiftInfo => ({ id: g.id, style: g.style, slot: g.slot, locked: g.locked, readable: g.message != null });

  const load = useCallback(async (s: string, quiet = false) => {
    try {
      const d = await api.getTree(s);
      setNotFound(false);
      if (!quiet && new URLSearchParams(location.search).has('gift') && !d.owner) {
        history.replaceState(null, '', location.pathname);
        setTimeout(() => setSheet({ kind: 'compose' }), 900);
      }
      setData((prev) => {
        const w = worldRef.current;
        if (w) {
          w.setTheme(d.tree.theme);
          const known = new Set(prev?.tree.slug === d.tree.slug ? prev.gifts.map((g) => g.id) : []);
          const fresh = prev?.tree.slug === d.tree.slug ? d.gifts.filter((g) => !known.has(g.id)) : [];
          w.syncGifts(d.gifts.filter((g) => !fresh.includes(g)).map(toInfo));
          fresh.forEach((g, i) => setTimeout(() => w.addGift(toInfo(g), true), i * 900));
          if (fresh.length && quiet) flash(fresh.length === 1 ? 'A new gift just arrived.' : `${fresh.length} new gifts just arrived.`);
        }
        return d;
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else if (!quiet) flash((e as Error).message);
    }
  }, [flash]);

  useEffect(() => {
    setSheet(null);
    if (!slug) {
      if (onMap) return;
      setData(null);
      setNotFound(false);
      const w = worldRef.current;
      if (w) { w.setLift(0.13); w.setTheme(homeTheme); w.syncGifts(DECOR); w.frameDefault(); }
      document.title = 'Under My Tree';
      return;
    }
    worldRef.current?.setLift(0.03);
    worldRef.current?.clearGifts();
    worldRef.current?.frameDefault();
    void load(slug);
    const i = setInterval(() => { if (document.visibilityState === 'visible') void load(slug, true); }, 15000);
    return () => clearInterval(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, ready]);

  useEffect(() => { worldRef.current?.setPaused(onMap); if (onMap) document.title = 'Trees around the world · Under My Tree'; }, [onMap, ready]);

  useEffect(() => { if (data) document.title = `${possessive(data.tree.name)} tree · Under My Tree`; }, [data]);
  useEffect(() => { if (!slug) worldRef.current?.setTheme(homeTheme); }, [homeTheme, slug]);

  /* ------------------------------------------ world events */
  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.events.onHover = (id) => setHoverId(id);
    w.events.onLand = (_id, kind) => (kind === 'ornament' ? sound.chime() : sound.thud());
    w.events.onTap = (id) => {
      if (id == null) { setSheet((s) => (s?.kind === 'tease' ? null : s)); return; }
      if (id < 0) { w.rattle(id); sound.rattle(); return; }
      const g = gifts.find((x) => x.id === id);
      if (g) openGift(g);
    };
  });

  const openGift = (g: Gift) => {
    const w = worldRef.current;
    if (unwrapping) return;
    if (g.message != null) return void unwrap(g);
    w?.rattle(g.id);
    sound.rattle();
    setSheet({ kind: 'tease', gift: g });
  };

  const unwrap = async (g: Gift) => {
    setSheet(null);
    setUnwrapping(true);
    sound.unwrap();
    await worldRef.current?.unwrap(g.id);
    setUnwrapping(false);
    setSheet({ kind: 'card', gift: g });
  };

  const peek = async (g: Gift) => {
    if (!slug) return;
    try {
      const r = await api.peek(slug, g.id);
      setData((d) => d && {
        ...d,
        owner: d.owner && { ...d.owner, peeksUsed: d.owner.peeksUsed + 1, peeksAvailable: Math.max(0, d.owner.peeksAvailable - 1) },
        gifts: d.gifts.map((x) => (x.id === g.id ? r.gift : x)),
      });
      worldRef.current?.setGiftInfo(g.id, toInfo(r.gift));
      void unwrap(r.gift);
    } catch (e) { flash((e as Error).message); }
  };

  const hide = async (g: Gift) => {
    if (!slug || !confirm('Hide this gift from your tree? Nobody will see it again.')) return;
    try {
      await api.hide(slug, g.id);
      worldRef.current?.removeGift(g.id);
      setData((d) => d && { ...d, gifts: d.gifts.filter((x) => x.id !== g.id), tree: { ...d.tree, giftCount: d.tree.giftCount - 1 } });
      setSheet(null);
      flash('Gift hidden.');
    } catch (e) { flash((e as Error).message); }
  };

  /* ------------------------------------------ hover tag follows its gift */
  const tagRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = tagRef.current, w = worldRef.current;
      if (!el || !w || hoverId == null) return;
      const p = w.screenOf(hoverId);
      if (!p) { el.style.opacity = '0'; return; }
      el.style.opacity = '1';
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -130%)`;
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [hoverId]);

  const hoverGift = gifts.find((g) => g.id === hoverId);
  const tagText = hoverId != null && hoverId < 0
    ? 'Plant a tree to fill it'
    : hoverGift
      ? hoverGift.message != null
        ? 'Ready to unwrap'
        : !hoverGift.locked ? `Gift #${numberOf(hoverGift.id)} · For ${data?.tree.name}` : `Gift #${numberOf(hoverGift.id)} · Sealed`
      : null;

  /* ------------------------------------------ render */
  const toggleMute = () => { sound.unlock(); sound.setMuted(!muted); setMuted(!muted); };
  const treeUrl = (s: string) => `${location.origin}/t/${s}`;

  return (
    <div className={`app ${ready || !webgl ? 'is-ready' : ''} ${live ? 'is-live' : ''}`}>
      {webgl ? <canvas ref={canvasRef} className="stage" aria-label="A snowy clearing with a Christmas tree. Drag to look around." /> : <div className="stage stage--flat" aria-hidden />}
      <div className="vignette" aria-hidden />
      {!onMap && step >= 0 && (
        <p className={`decorating ${live ? 'is-gone' : ''}`} aria-live="polite">
          <span key={step}>{['Winding the garland', 'Hanging the ornaments', 'Switching on the lights', 'Star on top'][step]}</span>
          <i>{[0, 1, 2, 3].map((i) => <b key={i} className={i <= step ? 'on' : ''} />)}</i>
        </p>
      )}

      {/* ---------- corners ---------- */}
      <header className="corner corner--tl">
        <div className="wordrow">
          <a className="wordmark" href="/" onClick={(e) => { e.preventDefault(); go('/'); }}>{Icon.holly}<span>Under my tree</span></a>
        </div>
        {slug && data && (
          <div className="treehead">
            <h1>{data.tree.avatar && <img className="treehead__pfp" src={data.tree.avatar} alt="" />}<span>{possessive(data.tree.name)} tree</span></h1>
            <p className="meta">
              {data.tree.giftCount === 0 ? 'No gifts yet' : `${data.tree.giftCount} ${data.tree.giftCount === 1 ? 'gift' : 'gifts'}`}
              {cd ? ' · sealed' : ' · open'}
            </p>
          </div>
        )}
      </header>

      <div className="corner corner--tr">
        <div className="clock" aria-live="off">
          <span className="clock__label">{Icon.bell}{cd ? 'Opens Dec 25' : 'Merry Christmas'}</span>
          {cd ? (
            <span className="clock__time" aria-label={cd}>
              {cd.split(' · ').map((part) => {
                const n = part.slice(0, -1), u = part.slice(-1);
                return (
                  <span className="ctag" key={u}>
                    <b key={n}>{n}</b>
                    <small>{{ d: 'days', h: 'hrs', m: 'min', s: 'sec' }[u]}</small>
                  </span>
                );
              })}
            </span>
          ) : (
            <span className="clock__time">Open your gifts</span>
          )}
        </div>
        <div className="sidebtns">
          <button className="roundbtn" onClick={toggleMute} aria-label={muted ? 'Unmute sound' : 'Mute sound'} aria-pressed={!muted} title={muted ? 'Sound off' : 'Sound on'}>
            {Icon.sound(!muted)}
          </button>
          {!onMap && (
            <a className="roundbtn roundbtn--map" href="/world" onClick={(e) => { e.preventDefault(); go('/world'); }} aria-label="World map" title="World map">
              {Icon.globe}
            </a>
          )}
          <button
            className={`roundbtn roundbtn--me ${account ? 'is-in' : ''}`}
            onClick={() => setSheet(account ? { kind: 'account' } : { kind: 'auth', mode: 'login' })}
            aria-label={account ? `Account @${account.username}` : 'Sign in'}
            title={account ? `@${account.username}` : 'Sign in'}
          >
            {account ? (account.avatar ? <img src={account.avatar} alt="" /> : <b aria-hidden>{account.username.slice(0, 1).toUpperCase()}</b>) : Icon.user}
          </button>
        </div>
      </div>

      {/* ---------- home ---------- */}
      {onMap && <WorldMap go={go} mine={mine} flash={flash} onReady={() => setMapReady(true)} />}

      {!slug && !onMap && (
        <Home
          theme={homeTheme}
          setTheme={(t) => { setHomeTheme(t); sound.tick(); }}
          mine={mine}
          go={go}
          me={me}
          account={account}
          needAuth={(then) => { afterAuth.current = then; setSheet({ kind: 'auth', mode: 'signup', why: 'plant' }); }}
          onSignIn={() => setSheet({ kind: 'auth', mode: 'login' })}
          onPlanted={(s, code) => { setMine(s); setMe({ name: '', given: 0 }); setSheet({ kind: 'planted', slug: s, code }); }}
          onRecover={() => setSheet({ kind: 'recover' })}
          flash={flash}
        />
      )}

      {/* ---------- tree page ---------- */}
      {slug && notFound && (
        <div className="dock">
          <div className="panel panel--center">
            <p className="eyebrow">Nothing grows here</p>
            <h2 className="display">This tree hasn’t been planted.</h2>
            <button className="btn btn--primary" onClick={() => go('/')}>Plant one {Icon.arrow}</button>
          </div>
        </div>
      )}

      {slug && data && !sheet && (
        <div className="dock">
          {isOwner ? (
            <section className="panel panel--owner" aria-label="Your tree">
              <div className="stats">
                <div className="stat"><b>{data.tree.giftCount}</b><span>{data.tree.giftCount === 1 ? 'gift' : 'gifts'} waiting</span></div>
                <div className="stat">
                  <b>{data.owner!.peeksAvailable}</b><span>early {data.owner!.peeksAvailable === 1 ? 'peek' : 'peeks'}</span>
                  <i className="stat__dots" aria-label={`${3 - (data.tree.giftCount % 3)} more gifts for the next peek`}>{[0, 1, 2].map((i) => <em key={i} className={i < data.tree.giftCount % 3 ? 'on' : ''} />)}</i>
                </div>
                <div className={`stat ${data.owner!.given > 0 ? 'stat--gold' : ''}`}><b>{data.owner!.given}</b><span>{data.owner!.given === 1 ? 'person' : 'people'} gifted</span></div>
              </div>
              <p className="panel__hint">
                {data.tree.giftCount === 0
                  ? 'Share your link and gifts land here live.'
                  : data.owner!.peeksAvailable > 0 ? 'You have an Early Peek. Tap any gift to open it now.' : 'Tap a gift to rattle it. Every 3 gifts earns an Early Peek.'}
              </p>
              <button className="cta" onClick={() => setSheet({ kind: 'share', mode: 'invite' })}>{Icon.share}<span>Share my tree</span></button>
              <div className="tiles">
                <button className="tile" onClick={() => setSheet({ kind: 'send' })}>
                  <span className="tile__icon">{Icon.wallet}</span>
                  <span className="tile__text"><b>Get paid</b><small>{data.links.length ? `${data.links.length} added` : 'PayPal, crypto, socials'}</small></span>
                </button>
                <button className="tile" onClick={() => setSheet({ kind: 'wishlist' })}>
                  <span className="tile__icon">{Icon.gift}</span>
                  <span className="tile__text"><b>Wishlist</b><small>{data.wishes.length ? `${data.wishes.length} of 3 wishes` : 'Make 3 wishes'}</small></span>
                </button>
                <button className="tile tile--gold" onClick={() => go('/world')}>
                  <span className="tile__icon">{Icon.globe}</span>
                  <span className="tile__text"><b>Give</b><small>Gift a stranger</small></span>
                </button>
                <button className="tile" onClick={() => setSheet(account ? { kind: 'account' } : { kind: 'auth', mode: 'signup', why: 'protect' })}>
                  <span className="tile__icon">{Icon.user}</span>
                  <span className="tile__text"><b>Account</b><small>{account ? `@${account.username}` : 'Save it to an account'}</small></span>
                </button>
              </div>
              <MapToggle slug={slug} data={data} flash={flash} onChange={(o) => setData({ ...data, owner: { ...data.owner!, ...o } })} go={go} />
            </section>
          ) : (
            <section className="panel panel--visitor" aria-label={`${possessive(data.tree.name)} tree`}>
              <p className="panel__kicker">{Icon.lock}<span>Anonymous · opens Christmas morning</span></p>
              <button className="cta" onClick={() => setSheet({ kind: 'compose' })}>{Icon.gift}<span>Leave a gift for {data.tree.name}</span></button>
              {(data.wishes.length > 0 || data.links.length > 0) && (
                <div className={`tiles ${data.wishes.length > 0 && data.links.length > 0 ? '' : 'tiles--one'}`}>
                  {data.links.length > 0 && (
                    <button className="tile" onClick={() => setSheet({ kind: 'send' })}>
                      <span className="tile__marks" aria-hidden>
                        {[...new Set(data.links.map((l) => l.kind))].slice(0, 3).map((k) => <PlatformLogo key={k} id={k} size={24} />)}
                      </span>
                      <span className="tile__text"><b>Send money</b><small>{data.links.length} {data.links.length === 1 ? 'way' : 'ways'} to pay {data.tree.name}</small></span>
                    </button>
                  )}
                  {data.wishes.length > 0 && (
                    <button className="tile" onClick={() => setSheet({ kind: 'wishlist' })}>
                      <span className="tile__icon">{Icon.gift}</span>
                      <span className="tile__text"><b>Wishlist</b><small>{data.wishes.filter((w) => !w.claimed).length} still up for grabs</small></span>
                    </button>
                  )}
                </div>
              )}
              <div className="panel__foot">
                <button className="chip" onClick={() => go('/world')}>{Icon.globe}<span>Gift someone else</span></button>
                {mine && mine !== slug
                  ? <button className="chip" onClick={() => go(`/t/${mine}`)}>{Icon.tree}<span>My tree</span></button>
                  : <button className="chip" onClick={() => go('/')}>{Icon.tree}<span>Plant your own</span></button>}
              </div>
            </section>
          )}
        </div>
      )}

      {!webgl && slug && data && <FlatGifts gifts={gifts} onOpen={openGift} />}

      {/* ---------- hover tag ---------- */}
      {tagText && <div ref={tagRef} className="tag" role="status">{hoverGift?.locked && Icon.lock}{tagText}</div>}

      {/* ---------- sheets ---------- */}
      {sheet?.kind === 'compose' && data && slug && (
        <Composer
          startReal={!!sheet.real}
          wishes={data.wishes}
          onClaimed={(id) => setData((d) => d && { ...d, wishes: d.wishes.map((w) => (w.id === id ? { ...w, claimed: true } : w)) })}
          name={data.tree.name}
          world={worldRef.current}
          themeId={data.tree.theme}
          onClose={() => setSheet(null)}
          onSent={(g, given) => {
            setSheet(null);
            if (given != null) setMe((m) => m && { ...m, given });
            setData((d) => d && { ...d, gifts: [...d.gifts, g], tree: { ...d.tree, giftCount: d.tree.giftCount + 1 } });
            worldRef.current?.addGift(toInfo(g), true);
            setTimeout(() => flash(
              given != null
                ? `Your gift is on ${possessive(data.tree.name)} tree. You’ve gifted ${given} ${given === 1 ? 'person' : 'people'}, so your own tree shines brighter on the world map.`
                : `Your gift is on ${possessive(data.tree.name)} tree. Sealed until Dec 25.`,
              mine ? { label: 'Gift someone else', on: () => go('/world') } : { label: 'Plant your own tree', on: () => go('/') },
            ), 1400);
          }}
          slug={slug}
        />
      )}

      {sheet?.kind === 'tease' && data && (
        <Tease
          gift={sheet.gift}
          number={numberOf(sheet.gift.id)}
          data={data}
          onClose={() => setSheet(null)}
          onPeek={() => peek(sheet.gift)}
          onHide={() => hide(sheet.gift)}
          onRattle={() => { worldRef.current?.rattle(sheet.gift.id); sound.rattle(); }}
        />
      )}

      {sheet?.kind === 'card' && data && (
        <NoteCard
          gift={sheet.gift}
          number={numberOf(sheet.gift.id)}
          name={data.tree.name}
          onClose={() => { worldRef.current?.restore(sheet.gift.id); setSheet(null); }}
          onShare={() => { worldRef.current?.restore(sheet.gift.id); setSheet({ kind: 'share', mode: 'gift', gift: sheet.gift }); }}
        />
      )}

      {sheet?.kind === 'share' && data && (
        <ShareSheet
          mode={sheet.mode}
          gift={sheet.gift}
          number={sheet.gift ? numberOf(sheet.gift.id) : 0}
          data={data}
          world={worldRef.current}
          url={treeUrl(data.tree.slug)}
          onClose={() => setSheet(null)}
          flash={flash}
        />
      )}

      {sheet?.kind === 'planted' && (
        <Planted
          slug={sheet.slug}
          code={sheet.code}
          url={treeUrl(sheet.slug)}
          onGo={() => { go(`/t/${sheet.slug}`); }}
          flash={flash}
        />
      )}

      {sheet?.kind === 'send' && data && slug && (
        <SendSheet
          slug={slug}
          data={data}
          flash={flash}
          onChange={(links) => setData((d) => d && { ...d, links })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'wishlist' && data && slug && (
        <Wishlist
          slug={slug}
          data={data}
          flash={flash}
          onChange={(wishes) => setData((d) => d && { ...d, wishes })}
          onGive={() => setSheet({ kind: 'compose', real: true })}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.kind === 'mine' && slug && (
        <Sheet title="Open your tree on another device" onClose={() => setSheet(null)}>
          <p className="small">This device remembers your tree by itself. Nothing to sign in to. If you switch phones or clear this browser, type this backup key on the new one (“Planted on another phone?” on the home page).</p>
          <RecoveryBlock code={owner.recovery(slug)} flash={flash} />
        </Sheet>
      )}

      {sheet?.kind === 'auth' && (
        <AuthSheet
          mode={sheet.mode}
          why={sheet.why}
          providers={providers}
          onMode={(m) => setSheet({ ...sheet, mode: m })}
          onBackupKey={() => setSheet({ kind: 'recover' })}
          onClose={() => { afterAuth.current = null; setSheet(null); }}
          onDone={(r, fresh) => {
            setAccount(r.account);
            setSheet(null);
            const then = afterAuth.current;
            afterAuth.current = null;
            if (r.slug) {
              owner.adopt(r.slug); setMine(r.slug);
              api.me().then((m) => m.slug && setMe({ name: m.name ?? '', given: m.given ?? 0 })).catch(() => {});
              if (slug === r.slug) load(r.slug, true);
              else if (!then || !fresh) go(`/t/${r.slug}`);
              flash(fresh ? `Saved to @${r.account.username}. Sign in anywhere and it’s there.` : `Welcome back, @${r.account.username}.`);
              if (!fresh || !then) return;
            }
            if (then) then();
            else flash(fresh ? `Welcome, @${r.account.username}. Now plant your tree.` : `Signed in as @${r.account.username}.`);
          }}
        />
      )}
      {sheet?.kind === 'account' && account && (
        <Sheet eyebrow="Your account" title={`@${account.username}`} onClose={() => setSheet(null)} className="sheet--account">
          <p className="small">
            {account.via === 'password'
              ? 'Sign in with this username and your password on any phone or computer, and your tree comes with you.'
              : 'You sign in with Google. Use it on any phone or computer and your tree comes with you.'}
          </p>
          <AvatarPicker
            account={account}
            flash={flash}
            onChange={(avatar) => {
              setAccount({ ...account, avatar });
              if (data && slug && slug === mine) setData({ ...data, tree: { ...data.tree, avatar } });
            }}
            sub={mine ? 'Your tree is saved to this account' : 'No tree yet'}
          />
          <div className="btnrow">
            {mine
              ? <button className="cta" onClick={() => { setSheet(null); go(`/t/${mine}`); }}>{Icon.tree}<span>My tree</span></button>
              : <button className="cta" onClick={() => { setSheet(null); go('/'); }}>{Icon.tree}<span>Plant my tree</span></button>}
            <button
              className="btn2"
              onClick={async () => {
                await api.logout().catch(() => {});
                owner.clear(); setAccount(null); setMine(null); setMe(null); setSheet(null);
                if (slug) load(slug, true);
                flash('Signed out. See you under the tree.');
              }}
            >{Icon.out}<span>Sign out</span></button>
          </div>
        </Sheet>
      )}

      {sheet?.kind === 'recover' && (
        <Recover onClose={() => setSheet(null)} onDone={(s) => { setSheet(null); setMine(s); go(`/t/${s}`); flash('Welcome back to your tree.'); }} />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.text}</span>
          {toast.cta && <button className="linkbtn" onClick={() => { toast.cta!.on(); setToast(null); }}>{toast.cta.label} {Icon.arrow}</button>}
        </div>
      )}

      {!webgl && <p className="nogl">Your browser blocked 3D, so this is the paper version of the tree.</p>}
    </div>
  );
}

/* ================================================================== home */

function Home(props: {
  theme: ThemeId; setTheme: (t: ThemeId) => void; mine: string | null; go: (p: string) => void; me: { name: string; given: number } | null;
  onPlanted: (slug: string, code: string) => void; onRecover: () => void; flash: (t: string) => void;
  account: Account | null; needAuth: (then: () => void) => void; onSignIn: () => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [onGlobe, setOnGlobe] = useState(true);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    sound.unlock();
    // planting needs an account: make one (or sign in), then the tree goes in by itself
    if (!props.account) { props.needAuth(() => { void plant(); }); return; }
    void plant();
  };
  const plant = async () => {
    setBusy(true);
    sound.unlock();
    try {
      const r = await api.createTree(name.trim(), props.theme, onGlobe);
      owner.set(r.slug, r.ownerToken);
      owner.setRecovery(r.slug, r.recoveryCode);
      sound.chime();
      props.onPlanted(r.slug, r.recoveryCode);
    } catch (err) {
      // this device already has a tree: take them to it instead of planting a second
      if (err instanceof ApiError && err.data.needsAccount) { props.needAuth(() => { void plant(); }); return; }
      const s = err instanceof ApiError ? (err.data.slug as string | undefined) : undefined;
      if (s) { owner.adopt(s); props.go(`/t/${s}`); }
      props.flash((err as Error).message);
    } finally { setBusy(false); }
  };
  if (props.mine) {
    const given = props.me?.given ?? 0;
    return (
      <div className="dock">
        <section className="panel panel--home">
          <p className="panel__kicker">{Icon.tree}<span>Your tree is planted</span></p>
          <h2 className="panel__title">{props.me?.name ? <>Welcome back, {props.me.name}.</> : <>Welcome back.</>}</h2>
          <p className="panel__hint">
            {given > 0
              ? <>You’ve gifted {given} {given === 1 ? 'person' : 'people'}. Keep going: every gift makes your tree shine brighter on the world map.</>
              : <>Leave something under a stranger’s tree. Every gift you give makes yours shine brighter on the world map.</>}
          </p>
          <div className="btnrow">
            <button type="button" className="cta" onClick={() => props.go(`/t/${props.mine}`)}>{Icon.tree}<span>Go to my tree</span></button>
            <button type="button" className="btn2" onClick={() => props.go('/world')}>{Icon.globe}<span>Gift a stranger</span></button>
          </div>
        </section>
      </div>
    );
  }
  return (
    <div className="dock">
      <form className="panel panel--home" onSubmit={submit}>
        <h2 className="panel__title">Plant your tree. <em>Ask for what you’d love.</em></h2>
        <p className="panel__hint">Friends and strangers leave gifts under it, sealed until Christmas morning. Give to others and your tree shines brighter for the whole world.</p>
        <div className="plantrow">
          <label className="input">
            <span className="sr">Your name or @handle</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Your name or @handle" autoComplete="nickname" enterKeyHint="go" />
          </label>
          <button className="cta cta--plant" disabled={!name.trim() || busy}>{Icon.tree}<span>{busy ? 'Planting…' : 'Plant'}</span></button>
        </div>
        <fieldset className="moodset">
          <legend className="sr">Tree mood</legend>
          {THEME_LIST.map((t) => (
            <label key={t.id} className={`moodchip ${props.theme === t.id ? 'is-on' : ''}`}>
              <input type="radio" name="mood" value={t.id} checked={props.theme === t.id} onChange={() => props.setTheme(t.id)} />
              <span className="moodchip__swatch" style={{ background: `radial-gradient(circle at 70% 30%, ${t.swatch[1]} 0 22%, transparent 23%), ${t.swatch[0]}` }} />
              <span>{t.label}</span>
            </label>
          ))}
        </fieldset>
        <label className="switch">
          <input type="checkbox" checked={onGlobe} onChange={(e) => setOnGlobe(e.target.checked)} />
          <span className="switch__track" aria-hidden><i /></span>
          <span className="switch__text"><b>Show me on the world map</b><small>So strangers can gift you too. City only, never your address.</small></span>
        </label>
        <div className="panel__foot">
          <button type="button" className="chip" onClick={() => props.go('/world')}>{Icon.globe}<span>See trees around the world</span></button>
          {!props.account && <button type="button" className="chip chip--quiet" onClick={props.onSignIn}>{Icon.user}<span>Have an account? Sign in</span></button>}
        </div>
      </form>
    </div>
  );
}

/* ================================================================== sheets */

function Sheet(props: { title?: string; eyebrow?: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') props.onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [props]);
  return (
    <div className="sheet-wrap" onPointerDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <section className={`sheet ${props.className ?? ''}`} role="dialog" aria-modal="true" aria-label={props.title}>
        <button className="iconbtn sheet__close" onClick={props.onClose} aria-label="Close">{Icon.close}</button>
        {props.eyebrow && <p className="eyebrow">{props.eyebrow}</p>}
        {props.title && <h2 className="display">{props.title}</h2>}
        {props.children}
      </section>
    </div>
  );
}

function Composer(props: { name: string; slug: string; world: World | null; themeId: ThemeId; startReal?: boolean; wishes: Wish[]; onClaimed: (id: number) => void; onClose: () => void; onSent: (g: Gift, given: number | null) => void }) {
  const [style, setStyle] = useState(0);
  const [realOpen, setRealOpen] = useState(!!props.startReal);
  const [rLabel, setRLabel] = useState('');
  const [rUrl, setRUrl] = useState('');
  const [rCode, setRCode] = useState('');
  const [claimed, setClaimed] = useState<number | null>(null);
  const realOn = realOpen && (rLabel.trim() || rUrl.trim() || rCode.trim());
  const getThis = async (w: Wish) => {
    try { await api.claimWish(props.slug, w.id); props.onClaimed(w.id); } catch (e) { setErr((e as Error).message); return; }
    setClaimed(w.id); setRealOpen(true); setRLabel(w.title.slice(0, 80)); if (!isOrnament(style)) return; setStyle(4);
  };
  const [msg, setMsg] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const thumbs = useMemo(() => {
    try { return props.world?.thumbnails(160) ?? null; } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.themeId]);
  const send = async () => {
    if (msg.trim().length < 2 || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await api.leaveGift(props.slug, style, msg, hint, realOn ? { label: rLabel, url: rUrl, code: rCode } : undefined);
      props.onSent(r.gift, r.given);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const left = 280 - [...msg].length;
  return (
    <Sheet eyebrow="Anonymous · sealed until Dec 25" title={`A gift for ${props.name}`} onClose={props.onClose} className="sheet--compose">
      <div className="picker" role="radiogroup" aria-label="Choose an ornament or a box">
        {STYLE_NAMES.map((n, i) => (
          <button key={n} role="radio" aria-checked={style === i} className={`pick ${style === i ? 'is-on' : ''}`} onClick={() => { setStyle(i); sound.tick(); }}>
            {thumbs ? <Drawn className="pick__img" draw={(c, w, h) => c.drawImage(thumbs[i], 0, 0, w, h)} /> : <span className="pick__dot" style={{ background: THEMES[props.themeId].ornaments[i % 4] }} />}
            <span className="pick__name">{n}</span>
            <span className="pick__kind">{isOrnament(i) ? 'ornament' : 'box'}</span>
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field__label">Your note <span className="count">{left}</span></span>
        <textarea value={msg} onChange={(e) => setMsg([...e.target.value].slice(0, 280).join(''))} rows={4} placeholder={`Something you never told ${props.name}…`} />
      </label>
      <label className="field">
        <span className="field__label">Secret hint <span className="opt">optional · they’ll see this before Dec 25</span></span>
        <input value={hint} onChange={(e) => setHint(e.target.value.slice(0, 60))} maxLength={60} placeholder="someone from your 2026" />
      </label>
      <div className="chips">
        {HINTS.map((h) => <button key={h} type="button" className="chip" onClick={() => setHint(h)}>{h}</button>)}
      </div>
      <section className={`realgift ${realOpen ? 'is-open' : ''}`}>
        <button type="button" className="realgift__toggle" aria-expanded={realOpen} onClick={() => { setRealOpen((o) => !o); sound.tick(); }}>
          {Icon.giftbox}
          <span><b>Put a real gift inside</b><small>an e-gift card, an order, tickets, an IOU. Sealed with your note.</small></span>
          <i aria-hidden>{realOpen ? '−' : '+'}</i>
        </button>
        {realOpen && (
          <div className="realgift__body">
            {props.wishes.length > 0 && (
              <div className="wishpick">
                <span className="field__label">From {possessive(props.name)} wishlist</span>
                <ul>
                  {props.wishes.map((w) => (
                    <li key={w.id} className={w.claimed && claimed !== w.id ? 'is-taken' : ''}>
                      <span className="wishpick__title">{w.title}</span>
                      {w.url && <a href={w.url} target="_blank" rel="noopener noreferrer nofollow"><StoreLogo url={w.url} />{storeName(w.url) ?? 'shop'} {Icon.external}</a>}
                      {claimed === w.id
                        ? <em>yours</em>
                        : w.claimed
                          ? <em>someone’s on it</em>
                          : <button type="button" className="linkbtn" onClick={() => getThis(w)}>I’ll get this</button>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <label className="field">
              <span className="field__label">What is it</span>
              <input value={rLabel} onChange={(e) => setRLabel(e.target.value.slice(0, 80))} maxLength={80} placeholder="$25 bookshop gift card · concert tickets · dinner on me" />
            </label>
            <label className="field">
              <span className="field__label">Link <span className="opt">optional · the e-gift card, order or ticket page</span></span>
              <input value={rUrl} onChange={(e) => setRUrl(e.target.value.slice(0, 600))} inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://…" />
            </label>
            <label className="field">
              <span className="field__label">Code <span className="opt">optional · redemption or claim code</span></span>
              <input value={rCode} onChange={(e) => setRCode(e.target.value.slice(0, 64))} autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" />
            </label>
            <p className="small">Buy it anywhere, then paste it here. Only {props.name} can open it, on Christmas morning. Not even the link is shown before then.</p>
          </div>
        )}
      </section>
      {err && <p className="err">{err}</p>}
      <button className="btn btn--primary btn--big" disabled={msg.trim().length < 2 || busy || (realOpen && !!(rUrl.trim() || rCode.trim()) && !rLabel.trim())} onClick={send}>
        {busy ? 'Wrapping…' : isOrnament(style) ? 'Hang it on the tree' : 'Leave it under the tree'}
      </button>
      <p className="small center">No account. {props.name} never sees who sent it — only your hint.</p>
    </Sheet>
  );
}

function Tease(props: { gift: Gift; number: number; data: TreeData; onClose: () => void; onPeek: () => void; onHide: () => void; onRattle: () => void }) {
  const { gift, data } = props;
  const isOwner = !!data.owner;
  const sealed = gift.locked;
  return (
    <Sheet eyebrow={`Gift #${props.number} · ${isOrnament(gift.style) ? 'ornament' : 'box'}`} title={sealed ? 'Sealed until Dec 25' : `Only ${data.tree.name} can open this`} onClose={props.onClose} className="sheet--tease">
      <p className="tease__hint">{gift.hint ? <>Hint: <em>{gift.hint}</em></> : <em>No hint. A total mystery.</em>}</p>
      {gift.hasReal && <p className="tease__real">{Icon.giftbox} There’s a real gift inside this one too.</p>}
      <div className="row">
        <button className="btn btn--ghost" onClick={props.onRattle}>Shake it again</button>
        {isOwner && sealed && (
          data.owner!.peeksAvailable > 0
            ? <button className="btn btn--primary" onClick={props.onPeek}>Use an Early Peek ({data.owner!.peeksAvailable} left)</button>
            : <span className="small">Every 3 gifts earns an Early Peek.</span>
        )}
      </div>
      {isOwner && <button className="linkbtn linkbtn--quiet" onClick={props.onHide}>Hide this gift</button>}
    </Sheet>
  );
}

function RealReveal({ real }: { real: RealGift }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="real">
      <span className="real__tag">{Icon.giftbox} and a real gift</span>
      {real.label && <p className="real__label">{real.label}</p>}
      <div className="real__actions">
        {real.url && (
          <a className="btn btn--primary real__open" href={real.url} target="_blank" rel="noopener noreferrer nofollow">
            <StoreLogo url={real.url} size={16} />Open {storeName(real.url) ? `on ${storeName(real.url)}` : 'it'} {Icon.external}
          </a>
        )}
        {real.code && (
          <button className="real__code" onClick={async () => { if (await copyText(real.code!)) { setCopied(true); setTimeout(() => setCopied(false), 1600); } }}>
            <code>{real.code}</code><span>{copied ? 'copied' : 'copy'}</span>
          </button>
        )}
      </div>
      {real.url && <p className="real__host">opens {new URL(real.url).hostname.replace(/^www\./, '')}</p>}
    </div>
  );
}

function LinkRowView({ link, owner, onRemove, flash }: { link: Link; owner: boolean; onRemove?: () => void; flash: (t: string) => void }) {
  const p = PLATFORM[link.kind];
  if (!p) return null;
  const shown = p.display ? p.display(link.value) : link.value;
  const href = p.link ? p.link(link.value) : null;
  const copy = async () => { if (await copyText(link.value)) flash(`${p.label} ${p.group === 'crypto' ? 'address' : ''} copied.`.replace('  ', ' ')); };
  return (
    <li className={`plink plink--${p.group}`}>
      <PlatformLogo id={p.id} size={38} className="plink__mark" />
      <span className="plink__text">
        <b>{p.label}</b>
        <span className="plink__value" title={link.value}>{shown}</span>
        {p.note && <small>{p.note}</small>}
      </span>
      <span className="plink__act">
        {href
          ? <a className="pbtn" href={href} target="_blank" rel="noopener noreferrer nofollow">{p.group === 'social' ? 'Follow' : 'Send'} {Icon.external}</a>
          : <button className="pbtn" onClick={copy}>Copy</button>}
        {owner && onRemove && <button className="linkbtn linkbtn--quiet" onClick={onRemove} aria-label={`Remove ${p.label}`}>remove</button>}
      </span>
    </li>
  );
}

function SendSheet(props: { slug: string; data: TreeData; flash: (t: string) => void; onChange: (l: Link[]) => void; onClose: () => void }) {
  const { data } = props;
  const isOwner = !!data.owner;
  const [kind, setKind] = useState<string>('paypal');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const plat: Platform = PLATFORM[kind];
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim() || busy) return;
    const local = checkLink(kind, value);
    if ('error' in local) { setErr(local.error); return; }
    setBusy(true); setErr('');
    try {
      const r = await api.addLink(props.slug, kind, value);
      props.onChange([...data.links, r.link]);
      setValue(''); sound.tick();
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  };
  const remove = async (l: Link) => {
    try { await api.removeLink(props.slug, l.id); props.onChange(data.links.filter((x) => x.id !== l.id)); }
    catch (e) { props.flash((e as Error).message); }
  };
  const groups = GROUPS.map((g) => ({ ...g, links: data.links.filter((l) => PLATFORM[l.kind]?.group === g.id) })).filter((g) => g.links.length);
  return (
    <Sheet
      eyebrow={isOwner ? 'Ways to gift me' : 'Send something real'}
      title={isOwner ? 'Where can people send you something?' : `Send ${data.tree.name} something`}
      onClose={props.onClose}
      className="sheet--send"
    >
      {isOwner
        ? <p className="small">Payment apps, wallets, wishlists, socials. <b className="warnline">Anyone with your tree link can see these</b>, so only add what you’d share publicly.</p>
        : <p className="small">{data.tree.name} added these. Money goes straight to them through each app. Under My Tree never touches it.</p>}
      {groups.length === 0 && <p className="wishes__empty">{isOwner ? 'Nothing yet. Add your first one below.' : 'Nothing here yet.'}</p>}
      {groups.map((g) => (
        <section key={g.id} className="pgroup">
          <h3 className="field__label">{g.label}</h3>
          <ul className="plinks">
            {g.links.map((l) => <LinkRowView key={l.id} link={l} owner={isOwner} onRemove={() => remove(l)} flash={props.flash} />)}
          </ul>
          {g.id === 'crypto' && !isOwner && <p className="small cryptonote">Check the network matches before sending. Crypto sent on the wrong network is gone for good.</p>}
        </section>
      ))}
      {isOwner && (
        <form className="padd" onSubmit={add}>
          <label className="field">
            <span className="field__label">Add</span>
            <span className="pselect">
            <PlatformLogo id={kind} size={40} />
            <select value={kind} onChange={(e) => { setKind(e.target.value); setErr(''); }}>
              {GROUPS.map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {PLATFORMS.filter((p) => p.group === g.id).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </optgroup>
              ))}
            </select>
            </span>
          </label>
          <label className="field">
            <span className="field__label">{plat.group === 'crypto' ? 'Address' : plat.link ? 'Handle or link' : 'What to send to'} {plat.note && <span className="opt">{plat.note}</span>}</span>
            <input value={value} onChange={(e) => { setValue(e.target.value.slice(0, 400)); setErr(''); }} placeholder={plat.placeholder} autoComplete="off" spellCheck={false} autoCapitalize="none" />
          </label>
          {err && <p className="err">{err}</p>}
          <button className="btn btn--primary" disabled={!value.trim() || busy}>{busy ? 'Adding…' : `Add ${plat.label}`}</button>
        </form>
      )}
    </Sheet>
  );
}

function Wishlist(props: { slug: string; data: TreeData; flash: (t: string) => void; onChange: (w: Wish[]) => void; onGive: () => void; onClose: () => void }) {
  const { data } = props;
  const isOwner = !!data.owner;
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2 || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await api.addWish(props.slug, title, url);
      props.onChange([...data.wishes, r.wish]);
      setTitle(''); setUrl(''); sound.tick();
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  };
  const remove = async (w: Wish) => {
    try { await api.removeWish(props.slug, w.id); props.onChange(data.wishes.filter((x) => x.id !== w.id)); }
    catch (e) { props.flash((e as Error).message); }
  };
  return (
    <Sheet
      eyebrow={isOwner ? `Your wishlist · ${data.wishes.length} of 3 wishes` : 'Real gifts'}
      title={isOwner ? 'Three wishes. What would you love?' : `${possessive(data.tree.name)} wishlist`}
      onClose={props.onClose}
      className="sheet--wishlist"
    >
      {isOwner
        ? <p className="small">You get three wishes. Friends see them and can buy something real, then tuck it inside their gift. You’ll never see who claimed what. That stays a surprise.</p>
        : <p className="small">Pick something, buy it wherever you like, then leave a gift and put it inside. It stays sealed until Christmas.</p>}
      <ul className="wishes">
        {data.wishes.length === 0 && !isOwner && <li className="wishes__empty">No wishes yet.</li>}
        {data.wishes.map((w, i) => (
          <li key={w.id} className={w.claimed ? 'is-taken' : ''} style={{ animationDelay: `${i * 0.05}s` }}>
            <span className="wishes__n">{String(i + 1).padStart(2, '0')}</span>
            <span className="wishes__title">{w.title}</span>
            {w.url && <a href={w.url} target="_blank" rel="noopener noreferrer nofollow" className="wishes__link"><StoreLogo url={w.url} />{storeName(w.url) ?? new URL(w.url).hostname.replace(/^www\./, '')} {Icon.external}</a>}
            {isOwner
              ? <button className="linkbtn linkbtn--quiet" onClick={() => remove(w)} aria-label={`Remove ${w.title}`}>remove</button>
              : w.claimed ? <em className="wishes__taken">someone’s on it</em> : null}
          </li>
        ))}
        {isOwner && Array.from({ length: Math.max(0, 3 - data.wishes.length) }, (_, i) => (
          <li key={`empty-${i}`} className="wishes__slot"><span className="wishes__n">{String(data.wishes.length + i + 1).padStart(2, '0')}</span><span>Wish {data.wishes.length + i + 1} is still open</span></li>
        ))}
      </ul>
      {isOwner ? (
        data.wishes.length >= 3 ? (
          <p className="small wishfull">That’s all three. Remove one to swap it for something else.</p>
        ) : (
          <form className="wishadd" onSubmit={add}>
            <label className="field">
              <span className="field__label">Wish {data.wishes.length + 1} of 3</span>
              <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 80))} maxLength={80} placeholder="Wool scarf, forest green" />
            </label>
            <label className="field">
              <span className="field__label">Link <span className="opt">optional · where to buy it</span></span>
              <input value={url} onChange={(e) => setUrl(e.target.value.slice(0, 600))} inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://…" />
            </label>
            {err && <p className="err">{err}</p>}
            <button className="btn btn--primary" disabled={title.trim().length < 2 || busy}>{busy ? 'Adding…' : `Add wish ${data.wishes.length + 1}`}</button>
          </form>
        )
      ) : (
        <button className="btn btn--primary btn--big" onClick={props.onGive}>Leave a gift with something real inside</button>
      )}
    </Sheet>
  );
}

function NoteCard(props: { gift: Gift; number: number; name: string; onClose: () => void; onShare: () => void }) {
  const { gift } = props;
  return (
    <div className="sheet-wrap sheet-wrap--card" onPointerDown={(e) => { if (e.target === e.currentTarget) props.onClose(); }}>
      <article className="note" role="dialog" aria-modal="true" aria-label="Unwrapped note">
        <Drawn className="note__paper" draw={(c, w, h) => drawPaper(c, w, h, props.number + 3)} />
        <header className="note__head">
          <span className="stamp">An anonymous gift · Nº {String(props.number).padStart(2, '0')}</span>
          <span className="note__for">for {props.name}</span>
        </header>
        <blockquote className="note__body">“{gift.message}”</blockquote>
        <p className="note__hint">— from {gift.hint ?? 'someone who knows you'}</p>
        {gift.real && <RealReveal real={gift.real} />}
        <footer className="note__foot">
          <span className="stamp stamp--ink">under my tree · dec 25, 2026</span>
          <Drawn className="seal" draw={(c, w, h) => drawSeal(c, w / 2, h / 2, w * 0.4, props.number + 11)} />
        </footer>
      </article>
      <div className="note__actions">
        <button className="btn btn--primary" onClick={props.onShare}>Share this gift</button>
        <button className="btn btn--ghost btn--onpaper" onClick={props.onClose}>Back to the tree</button>
      </div>
    </div>
  );
}

function ShareSheet(props: {
  mode: 'invite' | 'gift'; gift?: Gift; number: number; data: TreeData; world: World | null; url: string;
  onClose: () => void; flash: (t: string) => void;
}) {
  const [fmt, setFmt] = useState<CardFormat>('story');
  const [img, setImg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapRef = useRef<HTMLCanvasElement | null>(null);
  const { data } = props;
  useEffect(() => {
    let alive = true;
    (async () => {
      setImg(null);
      let c: HTMLCanvasElement;
      if (props.mode === 'invite') {
        if (!snapRef.current) {
          snapRef.current = props.world ? props.world.snapshot(1080, 1350) : fallbackSnap();
        }
        c = await renderInvite(fmt, { name: data.tree.name, url: props.url, count: data.tree.giftCount, snapshot: snapRef.current });
      } else {
        c = await renderGiftCard(fmt, { message: props.gift!.message ?? '', hint: props.gift!.hint, number: props.number, name: data.tree.name, url: props.url });
      }
      if (!alive) return;
      canvasRef.current = c;
      setImg(c.toDataURL('image/png'));
    })();
    return () => { alive = false; };
  }, [fmt, props.mode, props.gift, props.number, props.url, props.world, data.tree.name, data.tree.giftCount]);

  const text = props.mode === 'invite'
    ? `Leave me an anonymous gift under my tree. It stays sealed until Dec 25.`
    : `Someone left this under my tree.`;
  const file = props.mode === 'invite' ? `under-my-tree-${data.tree.slug}-${fmt}.png` : `gift-${props.number}-${fmt}.png`;
  const canShare = typeof navigator.share === 'function';

  return (
    <Sheet eyebrow={props.mode === 'invite' ? 'Invite card' : 'Gift card'} title={props.mode === 'invite' ? 'Share your tree' : 'Share this gift'} onClose={props.onClose} className="sheet--share">
      <div className="seg" role="tablist">
        {(['story', 'square'] as const).map((f) => (
          <button key={f} role="tab" aria-selected={fmt === f} className={fmt === f ? 'is-on' : ''} onClick={() => setFmt(f)}>
            {f === 'story' ? 'Story · 9:16' : 'Post · 1:1'}
          </button>
        ))}
      </div>
      <div className={`preview preview--${fmt}`}>
        {img ? <img src={img} alt="Preview of the share card" /> : <div className="preview__wait">Developing…</div>}
      </div>
      <div className="share-actions">
        {canShare && (
          <button className="btn btn--primary" disabled={!img} onClick={async () => {
            try { await shareCard(canvasRef.current!, file, text, props.url); } catch { /* user cancelled */ }
          }}>Share…</button>
        )}
        <button className={`btn ${canShare ? 'btn--ghost' : 'btn--primary'}`} disabled={!img} onClick={() => downloadCard(canvasRef.current!, file)}>Download PNG</button>
        <button className="btn btn--ghost" onClick={async () => { if (await copyText(props.url)) props.flash('Link copied.'); }}>Copy link</button>
        <a className="btn btn--ghost" href={xIntent(text, props.url)} target="_blank" rel="noopener noreferrer">Post on X</a>
      </div>
      <p className="small mono center">{shortUrl(props.url)}</p>
    </Sheet>
  );
}

function fallbackSnap() {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, 0, 1350);
  grd.addColorStop(0, '#071110'); grd.addColorStop(0.7, '#132220'); grd.addColorStop(1, '#2c1f16');
  g.fillStyle = grd; g.fillRect(0, 0, 1080, 1350);
  return c;
}

function RecoveryBlock({ code, flash }: { code: string | null; flash: (t: string) => void }) {
  if (!code) return <p className="small">This device doesn’t have the code saved.</p>;
  return (
    <div className="recovery">
      <code>{code}</code>
      <button className="btn btn--ghost" onClick={async () => { if (await copyText(code)) flash('Recovery code copied.'); }}>Copy</button>
    </div>
  );
}

function Planted(props: { slug: string; code: string; url: string; onGo: () => void; flash: (t: string) => void }) {
  return (
    <Sheet eyebrow="Planted" title="Your tree is in the ground." onClose={props.onGo} className="sheet--planted">
      <p>This is your link. Anyone who opens it can leave you an anonymous gift.</p>
      <div className="recovery recovery--url">
        <code>{shortUrl(props.url)}</code>
        <button className="btn btn--ghost" onClick={async () => { if (await copyText(props.url)) props.flash('Link copied.'); }}>Copy link</button>
      </div>
      <p className="small">It’s saved to your account. Sign in on any phone or computer and your tree is right there.</p>
      <button className="btn btn--primary btn--big" onClick={props.onGo}>Go to my tree</button>
    </Sheet>
  );
}

function Recover(props: { onClose: () => void; onDone: (slug: string) => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet eyebrow="Welcome back" title="Reopen your tree" onClose={props.onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setErr('');
        try {
          const r = await api.recover(code);
          owner.set(r.slug, r.ownerToken);
          owner.setRecovery(r.slug, code.trim().toUpperCase());
          props.onDone(r.slug);
        } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
      }}>
        <label className="field">
          <span className="field__label">Recovery code</span>
          <input className="mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PINE-4829-X" autoCapitalize="characters" autoComplete="off" />
        </label>
        {err && <p className="err">{err}</p>}
        <button className="btn btn--primary btn--big" disabled={code.trim().length < 6 || busy}>{busy ? 'Finding it…' : 'Open my tree'}</button>
      </form>
    </Sheet>
  );
}

function FlatGifts({ gifts, onOpen }: { gifts: Gift[]; onOpen: (g: Gift) => void }) {
  return (
    <ul className="flatgifts">
      {gifts.map((g, i) => (
        <li key={g.id}>
          <button onClick={() => onOpen(g)}>
            <span className="mono">#{i + 1}</span> {STYLE_NAMES[g.style]} · {g.message != null ? 'ready to unwrap' : g.locked ? 'sealed' : 'opened'}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A canvas painted once in code at device resolution (paper, wax). */
function Drawn({ draw, className }: { draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = c.offsetWidth, height = c.offsetHeight; // layout size: ignores the unfold transform
    c.width = Math.max(1, Math.round(width * dpr));
    c.height = Math.max(1, Math.round(height * dpr));
    draw(c.getContext('2d')!, c.width, c.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/* ================================================================== accounts */

const GoogleMark = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
    <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 01-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.81z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0012 24z" />
    <path fill="#FBBC05" d="M5.29 14.29a7.2 7.2 0 010-4.58v-3.1H1.28a12 12 0 000 10.78l4.01-3.1z" />
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0012 0 12 12 0 001.28 6.61l4.01 3.1C6.23 6.88 8.88 4.77 12 4.77z" />
  </svg>
);

function AuthSheet(props: {
  mode: 'signup' | 'login'; why?: 'plant' | 'protect'; providers: Provider[];
  onMode: (m: 'signup' | 'login') => void; onBackupKey: () => void; onClose: () => void;
  onDone: (r: { account: Account; slug: string | null }, fresh: boolean) => void;
}) {
  const signup = props.mode === 'signup';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; field?: string } | null>(null);
  const userRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setErr(null); userRef.current?.focus({ preventScroll: true }); }, [props.mode]);

  const uname = username.trim().replace(/^@/, '').toLowerCase();
  const unameOk = /^[a-z0-9_.]{3,20}$/.test(uname);
  const ready = unameOk && password.length >= (signup ? 8 : 1);
  const next = encodeURIComponent(location.pathname);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setErr(null);
    try {
      const r = signup ? await api.signup(uname, password) : await api.login(uname, password);
      sound.chime();
      props.onDone(r, signup);
    } catch (x) {
      setErr({ text: (x as Error).message, field: x instanceof ApiError ? (x.data.field as string | undefined) : undefined });
    } finally { setBusy(false); }
  };

  const eyebrow = props.why === 'plant' ? 'One account, one tree' : props.why === 'protect' ? 'Keep your tree safe' : 'Under My Tree';
  const title = signup ? (props.why === 'plant' ? 'Make an account to plant.' : 'Create your account.') : 'Welcome back.';
  return (
    <Sheet eyebrow={eyebrow} title={title} onClose={props.onClose} className="sheet--auth">
      <div className="seg" role="tablist" aria-label="Sign in or create an account">
        <button role="tab" aria-selected={signup} className={signup ? 'is-on' : ''} onClick={() => props.onMode('signup')}>Create account</button>
        <button role="tab" aria-selected={!signup} className={!signup ? 'is-on' : ''} onClick={() => props.onMode('login')}>Sign in</button>
        <i className={`seg__pill ${signup ? '' : 'is-right'}`} aria-hidden />
      </div>

      <form className="authform" onSubmit={submit} noValidate>
        <label className={`input input--at ${err?.field === 'username' ? 'is-bad' : ''}`}>
          <span className="input__label">Username</span>
          <span className="input__box">
            <span className="input__at" aria-hidden>@</span>
            <input
              ref={userRef} value={username} onChange={(e) => setUsername(e.target.value.slice(0, 21))}
              autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="snowfox" enterKeyHint="next"
            />
            {signup && username && <span className={`input__ok ${unameOk ? 'is-on' : ''}`} aria-hidden>{unameOk ? '✓' : ''}</span>}
          </span>
          {signup && <small className="input__help">3–20 letters, numbers, dots or underscores</small>}
        </label>
        <label className={`input ${err?.field === 'password' ? 'is-bad' : ''}`}>
          <span className="input__label">Password</span>
          <span className="input__box">
            <input
              type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? 'At least 8 characters' : 'Your password'} enterKeyHint="go"
            />
            <button type="button" className="input__eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{Icon.eye(show)}</button>
          </span>
          {signup && (
            <span className="meter" aria-hidden><i style={{ width: `${Math.min(100, (password.length / 14) * 100)}%` }} className={password.length >= 12 ? 'is-strong' : password.length >= 8 ? 'is-ok' : ''} /></span>
          )}
        </label>
        {err && <p className="err" role="alert">{err.text}</p>}
        <button className="cta" disabled={!ready || busy}>
          {signup ? Icon.tree : Icon.user}<span>{busy ? (signup ? 'Creating…' : 'Signing in…') : signup ? (props.why === 'plant' ? 'Create account & plant' : 'Create account') : 'Sign in'}</span>
        </button>
      </form>

      {props.providers.length > 0 && (
        <>
          <p className="orline"><span>or</span></p>
          <div className="oauth">
            {props.providers.includes('google') && (
              <a className="oauth__btn oauth__btn--google" href={`/api/auth/google/start?next=${next}`}><GoogleMark /><span>Continue with Google</span></a>
            )}
          </div>
        </>
      )}

      <p className="authnote">
        {signup ? 'No email, no phone number. Just a username, so your tree follows you to every device.' : <>Lost access? <button type="button" className="linkbtn" onClick={props.onBackupKey}>Use a backup key</button></>}
      </p>
    </Sheet>
  );
}

/** square-crop and shrink in the browser, so only a small picture ever leaves the phone */
async function toAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Pick a photo (JPG, PNG, HEIC or WebP).');
  if (file.size > 25_000_000) throw new Error('That photo is too big. Try a smaller one.');
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That photo couldn’t be opened. Try a JPG or PNG.'); });
  const side = Math.min(bmp.width, bmp.height);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 320;
  const g = cv.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 320, 320);
  bmp.close?.();
  for (const [type, q] of [['image/webp', 0.85], ['image/webp', 0.7], ['image/jpeg', 0.75], ['image/jpeg', 0.55]] as const) {
    const url = cv.toDataURL(type, q);
    if (url.startsWith(`data:${type}`) && url.length < 100_000) return url;
  }
  throw new Error('That photo is too detailed to shrink. Try another.');
}

function AvatarPicker(props: { account: Account; sub: string; flash: (t: string) => void; onChange: (avatar: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const img = await toAvatar(f);
      setPreview(img);
      const r = await api.setAvatar(img);
      props.onChange(r.avatar);
      sound.chime();
      props.flash('Looking good. Your picture is on your tree.');
    } catch (e) {
      setPreview(null);
      props.flash((e as Error).message);
    } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const remove = async () => {
    setBusy(true);
    try { await api.removeAvatar(); setPreview(null); props.onChange(null); } catch (e) { props.flash((e as Error).message); } finally { setBusy(false); }
  };
  const src = preview ?? props.account.avatar;
  return (
    <div className="acct">
      <button type="button" className={`pfp ${busy ? 'is-busy' : ''}`} onClick={() => input.current?.click()} aria-label={src ? 'Change profile picture' : 'Add a profile picture'}>
        {src ? <img src={src} alt="" /> : <b>{props.account.username.slice(0, 1).toUpperCase()}</b>}
        <span className="pfp__cam" aria-hidden>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></svg>
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      <span className="acct__text">
        <b>{props.account.name}</b>
        <small>{props.sub}</small>
        <span className="acct__links">
          <button type="button" className="linkbtn" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : src ? 'Change photo' : 'Add a photo'}</button>
          {src && !busy && <button type="button" className="linkbtn linkbtn--dim" onClick={remove}>Remove</button>}
        </span>
      </span>
    </div>
  );
}
