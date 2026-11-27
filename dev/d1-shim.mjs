// Minimal Cloudflare D1 emulation on Node's built-in SQLite — for local development and tests only.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

class Stmt {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...p) { return new Stmt(this.db, this.sql, p.map(norm)); }
  _s() { return this.db.prepare(this.sql); }
  async first(col) { const r = this._s().get(...this.params); if (!r) return null; return col ? r[col] : { ...r }; }
  async all() { return { success: true, results: this._s().all(...this.params).map((r) => ({ ...r })), meta: {} }; }
  async run() { const r = this._s().run(...this.params); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
  _sync() {
    const s = this._s();
    if (/^\s*select/i.test(this.sql)) return { success: true, results: s.all(...this.params).map((r) => ({ ...r })), meta: {} };
    const r = s.run(...this.params);
    return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createD1(file = ':memory:', schemaPath) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (schemaPath) db.exec(readFileSync(schemaPath, 'utf8'));
  return {
    _raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = stmts.map((s) => s._sync()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    async exec(sql) { db.exec(sql); return { count: 1 }; },
  };
}
