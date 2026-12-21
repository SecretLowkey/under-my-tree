/**
 * Accounts: a username and a password, or Google when its keys are configured.
 * Passwords are PBKDF2-SHA256 hashed with a per-user salt; sessions are random tokens kept only as hashes,
 * carried in an http-only cookie. Web Crypto only, so it runs the same on Cloudflare and in Node.
 */

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (ch) => ch.charCodeAt(0));

const ITER = 100_000; // the most Cloudflare Workers allow for PBKDF2

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iter: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITER))}`;
}

export async function checkPassword(password: string, stored: string | null) {
  const [kind, iter, salt, hash] = (stored ?? '').split('$');
  if (kind !== 'pbkdf2' || !salt || !hash) {
    // spend the same time either way, so a missing user can't be told apart by speed
    await pbkdf2(password, new Uint8Array(16), ITER);
    return false;
  }
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export const USERNAME = /^[a-z0-9_.]{3,20}$/;
export const normUsername = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase().replace(/^@/, '') : '');
export function passwordProblem(p: unknown) {
  if (typeof p !== 'string' || p.length < 8) return 'Use at least 8 characters for your password.';
  if (p.length > 200) return 'That password is too long.';
  return null;
}

export const randomToken = (bytes = 32) => b64(crypto.getRandomValues(new Uint8Array(bytes)));

/* ------------------------------------------------------------------ OAuth providers */

export type ProviderEnv = { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string };
export type Provider = 'google';
export type Profile = { id: string; name: string; handle: string };

export function providersOn(env: ProviderEnv): Provider[] {
  const on: Provider[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) on.push('google');
  return on;
}

async function challenge(verifier: string) {
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
}

/** where to send the browser to start signing in */
export async function authorizeUrl(p: Provider, env: ProviderEnv, redirect: string, state: string, verifier: string) {
  const q = new URLSearchParams({ response_type: 'code', redirect_uri: redirect, state, code_challenge: await challenge(verifier), code_challenge_method: 'S256' });
  q.set('client_id', env.GOOGLE_CLIENT_ID!); q.set('scope', 'openid profile'); q.set('prompt', 'select_account');
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** trade the code the provider sent back for who this person is there */
export async function profileFrom(p: Provider, env: ProviderEnv, code: string, redirect: string, verifier: string): Promise<Profile | null> {
  {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET! }),
    });
    if (!r.ok) return null;
    const t = (await r.json()) as { id_token?: string };
    // the id token came straight from Google over TLS in answer to our own request, so its claims can be read as they are
    const part = t.id_token?.split('.')[1];
    if (!part) return null;
    const claims = JSON.parse(new TextDecoder().decode(unb64(part))) as { sub?: string; name?: string; given_name?: string; aud?: string };
    if (!claims.sub || claims.aud !== env.GOOGLE_CLIENT_ID) return null;
    const name = claims.given_name || claims.name || 'friend';
    return { id: claims.sub, name, handle: name };
  }
}
