import type { ThemeId } from './scene/themes';

export type Gift = {
  id: number; style: number; placement: 'ornament' | 'box'; slot: number;
  hint: string | null; locked: boolean; peeked: boolean; message: string | null; createdAt: number;
  hasReal: boolean; real: RealGift | null;
};
export type RealGift = { label: string | null; url: string | null; code: string | null };
export type Link = { id: number; kind: string; value: string };
export type Wish = { id: number; title: string; url: string | null; claimed: boolean | null };
export type GlobeTree = { slug: string; name: string; theme: ThemeId; lat: number; lon: number; place: string; at: number; gifts: number; given: number };

export type TreeData = {
  now: number;
  tree: { slug: string; name: string; theme: ThemeId; unlockAt: number; giftCount: number; avatar?: string | null };
  owner: { peeksEarned: number; peeksUsed: number; peeksAvailable: number; globe: boolean; place: string | null; given: number } | null;
  gifts: Gift[];
  wishes: Wish[];
  links: Link[];
};

const KEY = (slug: string) => `umt:owner:${slug}`;
export const owner = {
  token: (slug: string) => localStorage.getItem(KEY(slug)),
  set: (slug: string, token: string) => { localStorage.setItem(KEY(slug), token); localStorage.setItem('umt:mine', slug); },
  recovery: (slug: string) => localStorage.getItem(`umt:rc:${slug}`),
  setRecovery: (slug: string, code: string) => localStorage.setItem(`umt:rc:${slug}`, code),
  mine: () => localStorage.getItem('umt:mine'),
  /** the server's cookie says this device owns a tree: remember which, no token needed */
  adopt: (slug: string) => localStorage.setItem('umt:mine', slug),
  forget: () => localStorage.removeItem('umt:mine'),
  /** signing out: drop every key this browser kept for any tree */
  clear: () => Object.keys(localStorage).filter((k) => k.startsWith('umt:')).forEach((k) => localStorage.removeItem(k)),
};

export type Account = { username: string; name: string; via: 'password' | 'google'; avatar: string | null };
export type Provider = 'google';

export class ApiError extends Error { constructor(msg: string, public status: number, public data: Record<string, unknown> = {}) { super(msg); } }

async function req<T>(path: string, init: RequestInit & { slug?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const tok = init.slug ? owner.token(init.slug) : null;
  if (tok) headers['x-owner-token'] = tok;
  const res = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? 'Something went wrong.', res.status, body);
  return body as T;
}

export const api = {
  createTree: (name: string, theme: ThemeId, globe: boolean) =>
    req<{ slug: string; ownerToken: string; recoveryCode: string }>('/api/trees', {
      method: 'POST', body: JSON.stringify({ name, theme, globe, tzOffset: new Date('2026-12-25T00:00:00').getTimezoneOffset() }),
    }),
  me: () => req<{ slug: string | null; name?: string; given?: number; account: Account | null; providers: Provider[] }>('/api/me'),
  signup: (username: string, password: string) => req<{ account: Account; slug: string | null }>('/api/auth/signup', { method: 'POST', body: JSON.stringify({ username, password }) }),
  login: (username: string, password: string) => req<{ account: Account; slug: string | null }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  setAvatar: (image: string) => req<{ avatar: string }>('/api/me/avatar', { method: 'POST', body: JSON.stringify({ image }) }),
  removeAvatar: () => req<{ avatar: null }>('/api/me/avatar', { method: 'DELETE' }),
  logout: () => req<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: '{}' }),
  remember: (slug: string) => req<{ ok: boolean }>('/api/me/remember', { method: 'POST', body: JSON.stringify({ slug }), slug }),
  globe: () => req<{ trees: GlobeTree[]; totals: { trees: number; gifts: number } }>('/api/globe'),
  setGlobe: (slug: string, on: boolean) =>
    req<{ globe: boolean; place: string | null }>(`/api/trees/${encodeURIComponent(slug)}/globe`, { method: 'POST', body: JSON.stringify({ on }), slug }),
  getTree: (slug: string) => req<TreeData>(`/api/trees/${encodeURIComponent(slug)}`, { slug }),
  leaveGift: (slug: string, style: number, message: string, hint: string, real?: { label: string; url: string; code: string }) =>
    req<{ gift: Gift; given: number | null }>(`/api/trees/${encodeURIComponent(slug)}/gifts`, { method: 'POST', body: JSON.stringify({ style, message, hint, real }) }),
  addWish: (slug: string, title: string, url: string) =>
    req<{ wish: Wish }>(`/api/trees/${encodeURIComponent(slug)}/wishes`, { method: 'POST', slug, body: JSON.stringify({ title, url }) }),
  removeWish: (slug: string, id: number) =>
    req<{ ok: true }>(`/api/trees/${encodeURIComponent(slug)}/wishes/${id}`, { method: 'DELETE', slug }),
  claimWish: (slug: string, id: number) =>
    req<{ ok: true }>(`/api/trees/${encodeURIComponent(slug)}/wishes/${id}/claim`, { method: 'POST' }),
  addLink: (slug: string, kind: string, value: string) =>
    req<{ link: Link }>(`/api/trees/${encodeURIComponent(slug)}/links`, { method: 'POST', slug, body: JSON.stringify({ kind, value }) }),
  removeLink: (slug: string, id: number) =>
    req<{ ok: true }>(`/api/trees/${encodeURIComponent(slug)}/links/${id}`, { method: 'DELETE', slug }),
  peek: (slug: string, id: number) => req<{ gift: Gift }>(`/api/trees/${encodeURIComponent(slug)}/gifts/${id}/peek`, { method: 'POST', slug }),
  hide: (slug: string, id: number) => req<{ ok: true }>(`/api/trees/${encodeURIComponent(slug)}/gifts/${id}/hide`, { method: 'POST', slug }),
  recover: (code: string) => req<{ slug: string; ownerToken: string }>('/api/recover', { method: 'POST', body: JSON.stringify({ code }) }),
};
