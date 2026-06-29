const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'audit.db');

let db;

function initialize() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id          TEXT PRIMARY KEY,
      created_at  TEXT NOT NULL,
      user_email  TEXT NOT NULL,
      user_name   TEXT,
      model       TEXT,
      label       TEXT NOT NULL DEFAULT 'normal',
      prompt      TEXT NOT NULL,
      response    TEXT,
      input_tokens  INTEGER,
      output_tokens INTEGER,
      duration_ms   INTEGER,
      blocked     INTEGER NOT NULL DEFAULT 0,
      ip_address  TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created_at  ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_user_email  ON audit_logs(user_email);
    CREATE INDEX IF NOT EXISTS idx_audit_label       ON audit_logs(label);
    CREATE INDEX IF NOT EXISTS idx_audit_blocked     ON audit_logs(blocked);

    CREATE TABLE IF NOT EXISTS admin_users (
      email       TEXT PRIMARY KEY,
      added_at    TEXT NOT NULL,
      added_by    TEXT
    );
  `);

  const seedAdmins = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim()).filter(Boolean);
  const insertAdmin = db.prepare(
    `INSERT OR IGNORE INTO admin_users (email, added_at, added_by) VALUES (?, ?, 'seed')`
  );
  for (const email of seedAdmins) {
    insertAdmin.run(email, new Date().toISOString());
  }

  console.log(`Database initialized at ${DB_PATH}`);
}

function insertLog(entry) {
  const stmt = db.prepare(`
    INSERT INTO audit_logs
      (id, created_at, user_email, user_name, model, label, prompt, response,
       input_tokens, output_tokens, duration_ms, blocked, ip_address)
    VALUES
      (@id, @created_at, @user_email, @user_name, @model, @label, @prompt, @response,
       @input_tokens, @output_tokens, @duration_ms, @blocked, @ip_address)
  `);
  stmt.run(entry);
}

function getLogs({ page = 1, limit = 50, label, user, search, dateFrom, dateTo, blocked } = {}) {
  const offset = (page - 1) * limit;
  const conditions = [];
  const params = {};

  if (label && label !== 'all') {
    conditions.push('label = @label');
    params.label = label;
  }
  if (user) {
    conditions.push('user_email LIKE @user');
    params.user = `%${user}%`;
  }
  if (search) {
    conditions.push('(prompt LIKE @search OR response LIKE @search)');
    params.search = `%${search}%`;
  }
  if (dateFrom) {
    conditions.push('created_at >= @dateFrom');
    params.dateFrom = dateFrom;
  }
  if (dateTo) {
    conditions.push('created_at <= @dateTo');
    params.dateTo = dateTo + 'T23:59:59Z';
  }
  if (blocked !== undefined && blocked !== 'all') {
    conditions.push('blocked = @blocked');
    params.blocked = blocked === 'true' ? 1 : 0;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const total = db.prepare(`SELECT COUNT(*) as count FROM audit_logs ${where}`).get(params).count;

  const rows = db.prepare(`
    SELECT id, created_at, user_email, user_name, model, label,
           prompt, response, input_tokens, output_tokens, duration_ms, blocked, ip_address
    FROM audit_logs
    ${where}
    ORDER BY created_at DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit, offset });

  return { rows, total, page, limit };
}

function getStats() {
  return {
    total:     db.prepare(`SELECT COUNT(*) as c FROM audit_logs`).get().c,
    normal:    db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE label='normal'`).get().c,
    important: db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE label='important'`).get().c,
    suspicious:db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE label='suspicious'`).get().c,
    blocked:   db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE blocked=1`).get().c,
    today:     db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE date(created_at)=date('now')`).get().c,
    topUsers:  db.prepare(`
      SELECT user_email, COUNT(*) as count
      FROM audit_logs
      WHERE created_at >= datetime('now','-7 days')
      GROUP BY user_email
      ORDER BY count DESC
      LIMIT 10
    `).all(),
    dailyVolume: db.prepare(`
      SELECT date(created_at) as day, COUNT(*) as count,
             SUM(CASE WHEN label='suspicious' THEN 1 ELSE 0 END) as suspicious_count
      FROM audit_logs
      WHERE created_at >= datetime('now','-30 days')
      GROUP BY day
      ORDER BY day ASC
    `).all(),
  };
}

function isAdmin(email) {
  const row = db.prepare(`SELECT email FROM admin_users WHERE email = ?`).get(email);
  return !!row;
}

function getAdmins() {
  return db.prepare(`SELECT email, added_at, added_by FROM admin_users ORDER BY added_at DESC`).all();
}

function addAdmin(email, addedBy) {
  db.prepare(`INSERT OR IGNORE INTO admin_users (email, added_at, added_by) VALUES (?, ?, ?)`)
    .run(email, new Date().toISOString(), addedBy);
}

function removeAdmin(email) {
  db.prepare(`DELETE FROM admin_users WHERE email = ?`).run(email);
}

module.exports = { initialize, insertLog, getLogs, getStats, isAdmin, getAdmins, addAdmin, removeAdmin };
