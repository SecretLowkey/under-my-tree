/**
 * Every way a tree's owner can be sent something: payment apps, crypto wallets, socials.
 * Shared by the server (validation) and the page (labels, links). Links are always built here
 * from a validated handle, never taken from the user, so nothing can point somewhere unexpected.
 */

export type Group = 'money' | 'crypto' | 'social';
export type Platform = {
  id: string;
  label: string;
  group: Group;
  /** shown in the input */
  placeholder: string;
  /** what the visitor needs to know, e.g. the network for crypto */
  note?: string;
  /** monogram + colour for the chip (drawn in CSS, no logos) */
  mark: string;
  color: string;
  /** turn whatever was pasted into the bare handle / address */
  normalize: (v: string) => string;
  valid: RegExp;
  /** a link to open, or null when the value is meant to be copied (addresses, emails, IDs) */
  link: ((v: string) => string) | null;
  /** shown on the button, defaults to the value */
  display?: (v: string) => string;
};

/** Strip a pasted profile URL down to its last meaningful path piece and leading @ / $. */
const handle = (...prefixes: string[]) => (v: string) => {
  let s = v.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  for (const p of prefixes) if (s.toLowerCase().startsWith(p)) { s = s.slice(p.length); break; }
  return s.replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/^[@$]/, '');
};
const trim = (v: string) => v.trim();
const at = (v: string) => `@${v}`;
const short = (v: string) => (v.length > 20 ? `${v.slice(0, 8)}…${v.slice(-6)}` : v);

const B58 = '1-9A-HJ-NP-Za-km-z';
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const PHONE = /^\+?[0-9 ().-]{7,20}$/;

export const PLATFORMS: Platform[] = [
  /* ---------------- money */
  { id: 'paypal', label: 'PayPal', group: 'money', mark: 'P', color: '#1f5fbf', placeholder: 'paypal.me/yourname',
    normalize: handle('paypal.me/', 'paypal.com/paypalme/'), valid: /^[A-Za-z0-9]{1,20}$/, link: (v) => `https://paypal.me/${v}`, display: (v) => `paypal.me/${v}` },
  { id: 'venmo', label: 'Venmo', group: 'money', mark: 'V', color: '#3d95ce', placeholder: '@your-venmo',
    normalize: handle('venmo.com/u/', 'venmo.com/', 'account.venmo.com/u/'), valid: /^[A-Za-z0-9_-]{4,30}$/, link: (v) => `https://venmo.com/u/${v}`, display: at },
  { id: 'cashapp', label: 'Cash App', group: 'money', mark: '$', color: '#00b84f', placeholder: '$yourcashtag',
    normalize: handle('cash.app/'), valid: /^[A-Za-z][A-Za-z0-9_-]{0,19}$/, link: (v) => `https://cash.app/$${v}`, display: (v) => `$${v}` },
  { id: 'zelle', label: 'Zelle', group: 'money', mark: 'Z', color: '#6d1ed4', placeholder: 'email or phone on your Zelle', note: 'Send from your bank app',
    normalize: trim, valid: new RegExp(`${EMAIL.source}|${PHONE.source}`, 'i'), link: null },
  { id: 'revolut', label: 'Revolut', group: 'money', mark: 'R', color: '#191c1f', placeholder: 'revolut.me/yourname',
    normalize: handle('revolut.me/'), valid: /^[A-Za-z0-9._-]{3,32}$/, link: (v) => `https://revolut.me/${v}`, display: at },
  { id: 'wise', label: 'Wise', group: 'money', mark: 'W', color: '#2f8a2a', placeholder: 'wise.com/pay/me/yourname',
    normalize: handle('wise.com/pay/me/'), valid: /^[A-Za-z0-9._-]{3,40}$/, link: (v) => `https://wise.com/pay/me/${v}`, display: at },
  { id: 'monzo', label: 'Monzo', group: 'money', mark: 'M', color: '#e8534a', placeholder: 'monzo.me/yourname',
    normalize: handle('monzo.me/'), valid: /^[A-Za-z0-9._-]{3,32}$/, link: (v) => `https://monzo.me/${v}`, display: (v) => `monzo.me/${v}` },
  { id: 'interac', label: 'Interac e-Transfer', group: 'money', mark: 'I', color: '#f2b700', placeholder: 'email for e-Transfers', note: 'Send from your bank app',
    normalize: trim, valid: EMAIL, link: null },
  { id: 'upi', label: 'UPI', group: 'money', mark: 'U', color: '#ef6c00', placeholder: 'yourname@bank', note: 'Pay from any UPI app',
    normalize: trim, valid: /^[A-Za-z0-9._-]{2,64}@[A-Za-z0-9]{2,32}$/, link: null },
  { id: 'pix', label: 'Pix', group: 'money', mark: 'X', color: '#32bcad', placeholder: 'your Pix key', note: 'Pay from your bank app',
    normalize: trim, valid: /^[A-Za-z0-9@.+_ -]{5,77}$/, link: null },
  { id: 'kofi', label: 'Ko-fi', group: 'money', mark: 'K', color: '#ff5e5b', placeholder: 'ko-fi.com/yourname',
    normalize: handle('ko-fi.com/'), valid: /^[A-Za-z0-9_]{2,40}$/, link: (v) => `https://ko-fi.com/${v}`, display: (v) => `ko-fi.com/${v}` },
  { id: 'bmac', label: 'Buy Me a Coffee', group: 'money', mark: 'C', color: '#d9a400', placeholder: 'buymeacoffee.com/yourname',
    normalize: handle('buymeacoffee.com/'), valid: /^[A-Za-z0-9_-]{2,40}$/, link: (v) => `https://buymeacoffee.com/${v}`, display: at },
  { id: 'patreon', label: 'Patreon', group: 'money', mark: 'P', color: '#e2482d', placeholder: 'patreon.com/yourname',
    normalize: handle('patreon.com/'), valid: /^[A-Za-z0-9_-]{2,64}$/, link: (v) => `https://www.patreon.com/${v}`, display: at },
  { id: 'ghsponsors', label: 'GitHub Sponsors', group: 'money', mark: 'G', color: '#bf3989', placeholder: 'your GitHub username',
    normalize: handle('github.com/sponsors/', 'github.com/'), valid: /^[A-Za-z0-9-]{1,39}$/, link: (v) => `https://github.com/sponsors/${v}`, display: at },
  { id: 'throne', label: 'Throne wishlist', group: 'money', mark: 'T', color: '#7b4dff', placeholder: 'throne.com/yourname',
    normalize: handle('throne.com/'), valid: /^[A-Za-z0-9_.-]{2,40}$/, link: (v) => `https://throne.com/${v}`, display: at },
  { id: 'amazon', label: 'Amazon wishlist', group: 'money', mark: 'a', color: '#ff9900', placeholder: 'https://www.amazon.com/hz/wishlist/ls/…',
    normalize: (v) => v.trim().replace(/^(?!https?:\/\/)/i, 'https://').replace(/^http:/i, 'https:'),
    valid: /^https:\/\/(www\.)?amazon\.(com|ca|co\.uk|de|fr|it|es|nl|se|pl|com\.au|co\.jp|in|com\.br|com\.mx|ae|sa|sg|com\.tr|com\.be|eg)\/(hz\/wishlist|registry|gp\/registry|wishlist)[\w/?=&.-]{0,300}$/i,
    link: (v) => v, display: () => 'open wishlist' },
  { id: 'steam', label: 'Steam wishlist', group: 'money', mark: 'S', color: '#1b2838', placeholder: 'Steam custom URL name',
    normalize: handle('steamcommunity.com/id/', 'store.steampowered.com/wishlist/id/'), valid: /^[A-Za-z0-9_-]{2,32}$/,
    link: (v) => `https://store.steampowered.com/wishlist/id/${v}`, display: at },

  /* ---------------- crypto: always copied, never linked. The network is part of the label. */
  { id: 'btc', label: 'Bitcoin', group: 'crypto', mark: '₿', color: '#f7931a', placeholder: 'bc1… or 1… / 3… address', note: 'Bitcoin network only',
    normalize: trim, valid: new RegExp(`^(bc1[a-z0-9]{25,87}|[13][${B58}]{25,34})$`), link: null, display: short },
  { id: 'lightning', label: 'Lightning', group: 'crypto', mark: '⚡', color: '#7b1fa2', placeholder: 'you@walletofsatoshi.com', note: 'Lightning address (sats)',
    normalize: (v) => v.trim().toLowerCase().replace(/^lightning:/, ''), valid: /^[a-z0-9._-]{1,64}@[a-z0-9.-]{2,190}\.[a-z]{2,24}$/, link: null },
  { id: 'eth', label: 'Ethereum', group: 'crypto', mark: 'Ξ', color: '#627eea', placeholder: '0x… or name.eth', note: 'Ethereum mainnet: ETH and ERC-20 tokens',
    normalize: trim, valid: /^(0x[a-fA-F0-9]{40}|[a-z0-9-]{3,63}\.eth)$/, link: null, display: short },
  { id: 'usdc_eth', label: 'USDC · Ethereum', group: 'crypto', mark: '$', color: '#2775ca', placeholder: '0x… address', note: 'USDC on Ethereum (ERC-20) only',
    normalize: trim, valid: /^0x[a-fA-F0-9]{40}$/, link: null, display: short },
  { id: 'usdt_tron', label: 'USDT · TRON', group: 'crypto', mark: '₮', color: '#26a17b', placeholder: 'T… address', note: 'USDT on TRON (TRC-20) only',
    normalize: trim, valid: new RegExp(`^T[${B58}]{33}$`), link: null, display: short },
  { id: 'sol', label: 'Solana', group: 'crypto', mark: '◎', color: '#9945ff', placeholder: 'Solana address', note: 'Solana network: SOL and SPL tokens (USDC, USDT)',
    normalize: trim, valid: new RegExp(`^[${B58}]{32,44}$`), link: null, display: short },
  { id: 'bnb', label: 'BNB Smart Chain', group: 'crypto', mark: 'B', color: '#d4a106', placeholder: '0x… address', note: 'BNB Smart Chain (BEP-20) only',
    normalize: trim, valid: /^0x[a-fA-F0-9]{40}$/, link: null, display: short },
  { id: 'polygon', label: 'Polygon', group: 'crypto', mark: 'P', color: '#8247e5', placeholder: '0x… address', note: 'Polygon PoS network only',
    normalize: trim, valid: /^0x[a-fA-F0-9]{40}$/, link: null, display: short },
  { id: 'ltc', label: 'Litecoin', group: 'crypto', mark: 'Ł', color: '#345d9d', placeholder: 'ltc1… / L… / M… address', note: 'Litecoin network only',
    normalize: trim, valid: new RegExp(`^(ltc1[a-z0-9]{25,87}|[LM3][${B58}]{26,33})$`), link: null, display: short },
  { id: 'doge', label: 'Dogecoin', group: 'crypto', mark: 'Ð', color: '#c2a633', placeholder: 'D… address', note: 'Dogecoin network only',
    normalize: trim, valid: new RegExp(`^D[5-9A-HJ-NP-U][${B58}]{32}$`), link: null, display: short },
  { id: 'xmr', label: 'Monero', group: 'crypto', mark: 'ɱ', color: '#ff6600', placeholder: '4… / 8… address', note: 'Monero network only',
    normalize: trim, valid: new RegExp(`^[48][0-9AB][${B58}]{93}$`), link: null, display: short },
  { id: 'ton', label: 'TON', group: 'crypto', mark: '◆', color: '#0098ea', placeholder: 'EQ… / UQ… address', note: 'TON network only',
    normalize: trim, valid: /^(EQ|UQ)[A-Za-z0-9_-]{46}$/, link: null, display: short },

  /* ---------------- socials */
  { id: 'instagram', label: 'Instagram', group: 'social', mark: 'Ig', color: '#d62976', placeholder: '@yourname',
    normalize: handle('instagram.com/'), valid: /^[A-Za-z0-9._]{1,30}$/, link: (v) => `https://instagram.com/${v}`, display: at },
  { id: 'x', label: 'X', group: 'social', mark: '𝕏', color: '#111111', placeholder: '@yourname',
    normalize: handle('x.com/', 'twitter.com/'), valid: /^[A-Za-z0-9_]{1,15}$/, link: (v) => `https://x.com/${v}`, display: at },
  { id: 'tiktok', label: 'TikTok', group: 'social', mark: 'Tk', color: '#ee1d52', placeholder: '@yourname',
    normalize: (v) => handle('tiktok.com/@', 'tiktok.com/')(v), valid: /^[A-Za-z0-9._]{2,24}$/, link: (v) => `https://www.tiktok.com/@${v}`, display: at },
  { id: 'snapchat', label: 'Snapchat', group: 'social', mark: 'Sc', color: '#e6d200', placeholder: 'your username',
    normalize: handle('snapchat.com/add/'), valid: /^[A-Za-z][A-Za-z0-9._-]{2,14}$/, link: (v) => `https://www.snapchat.com/add/${v}`, display: at },
  { id: 'youtube', label: 'YouTube', group: 'social', mark: 'Yt', color: '#ff0000', placeholder: '@yourchannel',
    normalize: (v) => handle('youtube.com/@', 'youtube.com/')(v), valid: /^[A-Za-z0-9._-]{3,30}$/, link: (v) => `https://www.youtube.com/@${v}`, display: at },
  { id: 'twitch', label: 'Twitch', group: 'social', mark: 'Tw', color: '#9146ff', placeholder: 'your channel',
    normalize: handle('twitch.tv/'), valid: /^[A-Za-z0-9_]{4,25}$/, link: (v) => `https://www.twitch.tv/${v}`, display: at },
  { id: 'threads', label: 'Threads', group: 'social', mark: '@', color: '#222222', placeholder: '@yourname',
    normalize: (v) => handle('threads.net/@', 'threads.net/', 'threads.com/@')(v), valid: /^[A-Za-z0-9._]{1,30}$/, link: (v) => `https://www.threads.net/@${v}`, display: at },
  { id: 'bluesky', label: 'Bluesky', group: 'social', mark: 'Bs', color: '#1185fe', placeholder: 'you.bsky.social',
    normalize: handle('bsky.app/profile/'), valid: /^[A-Za-z0-9.-]{3,253}\.[A-Za-z]{2,}$/, link: (v) => `https://bsky.app/profile/${v}`, display: at },
  { id: 'telegram', label: 'Telegram', group: 'social', mark: 'Tg', color: '#229ed9', placeholder: '@yourname',
    normalize: handle('t.me/', 'telegram.me/'), valid: /^[A-Za-z][A-Za-z0-9_]{4,31}$/, link: (v) => `https://t.me/${v}`, display: at },
  { id: 'discord', label: 'Discord', group: 'social', mark: 'Dc', color: '#5865f2', placeholder: 'your username',
    normalize: (v) => v.trim().replace(/^@/, ''), valid: /^[a-z0-9_.]{2,32}$/, link: null, display: at },
  { id: 'reddit', label: 'Reddit', group: 'social', mark: 'r/', color: '#ff4500', placeholder: 'u/yourname',
    normalize: (v) => handle('reddit.com/user/', 'reddit.com/u/')(v).replace(/^u\//i, ''), valid: /^[A-Za-z0-9_-]{3,20}$/, link: (v) => `https://www.reddit.com/user/${v}`, display: (v) => `u/${v}` },
  { id: 'pinterest', label: 'Pinterest', group: 'social', mark: 'Pi', color: '#e60023', placeholder: 'your username',
    normalize: handle('pinterest.com/'), valid: /^[A-Za-z0-9_]{3,30}$/, link: (v) => `https://www.pinterest.com/${v}`, display: at },
  { id: 'linkedin', label: 'LinkedIn', group: 'social', mark: 'in', color: '#0a66c2', placeholder: 'linkedin.com/in/yourname',
    normalize: handle('linkedin.com/in/'), valid: /^[A-Za-z0-9-]{3,100}$/, link: (v) => `https://www.linkedin.com/in/${v}`, display: (v) => `in/${v}` },
  { id: 'github', label: 'GitHub', group: 'social', mark: 'Gh', color: '#24292f', placeholder: 'your username',
    normalize: handle('github.com/'), valid: /^[A-Za-z0-9-]{1,39}$/, link: (v) => `https://github.com/${v}`, display: at },
  { id: 'spotify', label: 'Spotify', group: 'social', mark: 'Sp', color: '#1db954', placeholder: 'open.spotify.com/user/…',
    normalize: handle('open.spotify.com/user/'), valid: /^[A-Za-z0-9._-]{2,64}$/, link: (v) => `https://open.spotify.com/user/${v}`, display: () => 'profile' },
  { id: 'letterboxd', label: 'Letterboxd', group: 'social', mark: 'Lb', color: '#00c030', placeholder: 'your username',
    normalize: handle('letterboxd.com/'), valid: /^[A-Za-z0-9_]{2,15}$/, link: (v) => `https://letterboxd.com/${v}`, display: at },
];

export const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p.id, p])) as Record<string, Platform>;
export const GROUPS: { id: Group; label: string }[] = [
  { id: 'money', label: 'Money & wishlists' },
  { id: 'crypto', label: 'Crypto wallets' },
  { id: 'social', label: 'Socials' },
];
export const MAX_LINKS = 24;

/** Validate a pasted value for a platform. Returns the stored value, or an error message. */
export function checkLink(id: string, raw: unknown): { value: string } | { error: string } {
  const p = PLATFORM[id];
  if (!p) return { error: 'Pick where people can find you.' };
  if (typeof raw !== 'string' || !raw.trim()) return { error: `Add your ${p.label}.` };
  const value = p.normalize(raw.slice(0, 400));
  if (!p.valid.test(value) || value.length > 320) return { error: `That doesn’t look like a ${p.label} ${p.group === 'crypto' ? 'address' : 'handle'}.` };
  return { value };
}
