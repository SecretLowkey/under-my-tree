/**
 * Local server: runs the exact Cloudflare Worker app (worker/index.ts) on Node,
 * with node:sqlite standing in for D1 and dist/ standing in for Pages assets.
 * One API, one lock rule, no drift between local and production.
 */
import { serve } from '@hono/node-server';
import { existsSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import app from '../worker/index.ts';
import { d1 } from './d1.ts';

const PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const PORT = Number(process.env.API_PORT ?? (PROD ? process.env.PORT ?? 8787 : 8787));
const DIST = resolve('dist');
const DB_PATH = resolve(process.env.UMT_DB ?? 'data/under-my-tree.sqlite');
mkdirSync(dirname(DB_PATH), { recursive: true });

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.txt': 'text/plain',
};

/** Pages-like static assets: the file if it exists, else index.html. */
const ASSETS = {
  async fetch(req: Request | string) {
    const path = decodeURIComponent(new URL(typeof req === 'string' ? req : req.url).pathname);
    let file = normalize(join(DIST, path));
    if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html');
    if (!existsSync(file)) return new Response('Run npm run build first.', { status: 404 });
    return new Response(readFileSync(file), {
      headers: {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  },
};

// local dev has no Cloudflare IP lookup: pretend to be somewhere (UMT_DEV_GEO="lat,lon,City,CC")
const [dLat, dLon, dCity, dCc] = (process.env.UMT_DEV_GEO ?? '48.86,2.35,Paris,FR').split(',');
const DEV_GEO = () => ({ latitude: dLat, longitude: dLon, city: dCity, country: dCc });
const env = { DEV_GEO, DB: d1(DB_PATH, [resolve('worker/schema.sql')], [resolve('worker/migrate-real-gifts.sql'), resolve('worker/migrate-links.sql'), resolve('worker/migrate-globe.sql'), resolve('worker/migrate-devices.sql'), resolve('worker/migrate-accounts.sql')]), ASSETS };

serve({ fetch: (req) => app.fetch(req, env), port: PORT }, () => {
  console.log(`under-my-tree on http://localhost:${PORT}${PROD ? ' (serving dist)' : ' (api)'}`);
});
