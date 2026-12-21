/**
 * Official brand marks, from Simple Icons (CC0, https://simpleicons.org) — used only to show
 * which service a link or handle belongs to. Named imports, so only these end up in the bundle.
 */
import {
  siPaypal, siVenmo, siCashapp, siZelle, siRevolut, siWise, siMonzo, siPix, siKofi, siBuymeacoffee, siPatreon,
  siGithubsponsors, siSteam, siBitcoin, siEthereum, siTether, siSolana, siBnbchain, siPolygon, siLitecoin, siDogecoin,
  siMonero, siTon, siInstagram, siX, siTiktok, siSnapchat, siYoutube, siTwitch, siThreads, siBluesky, siTelegram,
  siDiscord, siReddit, siPinterest, siGithub, siSpotify, siLetterboxd,
  siEtsy, siEbay, siApple, siAppstore, siGoogleplay, siPlaystation, siNetflix, siUber, siUbereats, siDoordash,
  siStarbucks, siTarget, siIkea, siNike, siAdidas, siShopify, siAliexpress, siZara, siUniqlo, siAirbnb, siTicketmaster,
  siEpicgames, siRoblox, siAudible, siGoodreads, siBandcamp, siDiscogs, siApplemusic, siDeliveroo, siJusteat,
  siInstacart, siZalando, siOtto, siRakuten, siNewegg, siHumblebundle, siItchdotio,
} from 'simple-icons';
import { PLATFORM } from '../worker/platforms';

type Mark = { title: string; path: string; hex: string };

const BY_PLATFORM: Record<string, Mark> = {
  paypal: siPaypal, venmo: siVenmo, cashapp: siCashapp, zelle: siZelle, revolut: siRevolut, wise: siWise, monzo: siMonzo,
  pix: siPix, kofi: siKofi, bmac: siBuymeacoffee, patreon: siPatreon, ghsponsors: siGithubsponsors, steam: siSteam,
  btc: siBitcoin, eth: siEthereum, usdt_tron: siTether, sol: siSolana, bnb: siBnbchain, polygon: siPolygon,
  ltc: siLitecoin, doge: siDogecoin, xmr: siMonero, ton: siTon,
  instagram: siInstagram, x: siX, tiktok: siTiktok, snapchat: siSnapchat, youtube: siYoutube, twitch: siTwitch,
  threads: siThreads, bluesky: siBluesky, telegram: siTelegram, discord: siDiscord, reddit: siReddit,
  pinterest: siPinterest, github: siGithub, spotify: siSpotify, letterboxd: siLetterboxd,
  // the Lightning Network has no single official mark: a plain bolt, in its customary purple
  lightning: { title: 'Lightning', hex: '7B1FA2', path: 'M13.5 1.5 4.5 13.5h6l-1.5 9 9-12h-6z' },
};

/** Stores and services a gift or wishlist link might point to, matched on the link's host name. */
const BY_HOST: [test: (host: string) => boolean, mark: Mark][] = (
  [
    ['apps.apple.com', siAppstore], ['music.apple.com', siApplemusic], ['play.google.com', siGoogleplay],
    ['store.steampowered.com', siSteam], ['steamcommunity.com', siSteam], ['itch.io', siItchdotio], ['just-eat', siJusteat],
    ['ubereats', siUbereats], ['etsy', siEtsy], ['ebay', siEbay], ['playstation', siPlaystation], ['netflix', siNetflix],
    ['doordash', siDoordash], ['starbucks', siStarbucks], ['target', siTarget], ['ikea', siIkea], ['nike', siNike],
    ['adidas', siAdidas], ['myshopify', siShopify], ['aliexpress', siAliexpress], ['zara', siZara], ['uniqlo', siUniqlo],
    ['airbnb', siAirbnb], ['ticketmaster', siTicketmaster], ['epicgames', siEpicgames], ['roblox', siRoblox],
    ['audible', siAudible], ['goodreads', siGoodreads], ['bandcamp', siBandcamp], ['discogs', siDiscogs],
    ['deliveroo', siDeliveroo], ['justeat', siJusteat], ['instacart', siInstacart], ['zalando', siZalando], ['otto', siOtto],
    ['rakuten', siRakuten], ['newegg', siNewegg], ['humblebundle', siHumblebundle], ['spotify', siSpotify],
    ['twitch', siTwitch], ['paypal', siPaypal], ['revolut', siRevolut], ['venmo', siVenmo], ['cash.app', siCashapp],
    ['ko-fi', siKofi], ['buymeacoffee', siBuymeacoffee], ['patreon', siPatreon], ['uber', siUber], ['apple', siApple],
  ] as [string, Mark][]
).map(([key, mark]) => [
  (host: string) => (key.includes('.') || key.includes('-') ? host === key || host.endsWith(`.${key}`) || host.includes(key) : host.split('.').includes(key)),
  mark,
]);

export function markForUrl(url: string | null | undefined): Mark | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return BY_HOST.find(([t]) => t(host))?.[1] ?? null;
  } catch { return null; }
}

/** Light brand colours (Snapchat yellow, Wise green…) get a dark glyph; everything else white. */
function ink(hex: string) {
  const n = parseInt(hex, 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 165 ? '#14110f' : '#ffffff';
}

function Glyph({ mark, size }: { mark: Mark; size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="currentColor"><path d={mark.path} /></svg>
  );
}

/** A platform's badge: its real logo on its brand colour, or a lettered badge when there is no official mark. */
export function PlatformLogo({ id, size = 34, className = '' }: { id: string; size?: number; className?: string }) {
  const m = BY_PLATFORM[id];
  const p = PLATFORM[id];
  const bg = m ? `#${m.hex}` : p?.color ?? '#555';
  return (
    <i
      className={`plogo ${m ? '' : 'plogo--text'} ${className}`}
      style={{ width: size, height: size, background: bg, color: m ? ink(m.hex) : '#fff', fontSize: size * 0.36 }}
      title={p?.label}
      aria-hidden
    >
      {m ? <Glyph mark={m} size={Math.round(size * 0.56)} /> : p?.mark}
    </i>
  );
}

/** A store's logo for a gift or wishlist link, or nothing if we don't know the store. */
export function StoreLogo({ url, size = 16, className = '' }: { url: string | null | undefined; size?: number; className?: string }) {
  const m = markForUrl(url);
  if (!m) return null;
  return (
    <i className={`slogo ${className}`} style={{ color: `#${m.hex}` }} title={m.title} aria-hidden>
      <Glyph mark={m} size={size} />
    </i>
  );
}

export const storeName = (url: string | null | undefined) => markForUrl(url)?.title ?? null;
