/** Just enough of Cloudflare D1's API over node:sqlite to run worker/index.ts locally. */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function d1(path: string, schemas: string[], migrations: string[]) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  for (const f of schemas) db.exec(readFileSync(f, 'utf8'));
  // migrations are plain ALTER/CREATE statements; ones already applied fail harmlessly
  for (const f of migrations)
    for (const stmt of readFileSync(f, 'utf8').replace(/--.*$/gm, '').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) {
      try { db.exec(stmt); } catch { /* already there */ }
    }

  const stmt = (sql: string, args: SQLInputValue[] = []) => ({
    bind: (...v: unknown[]) => stmt(sql, v as SQLInputValue[]),
    first: async <T>() => (db.prepare(sql).get(...args) as T | undefined) ?? null,
    all: async <T>() => ({ results: db.prepare(sql).all(...args) as T[], meta: { changes: 0, last_row_id: 0 } }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
  });
  type Stmt = ReturnType<typeof stmt>;
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: Stmt[]) => {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
