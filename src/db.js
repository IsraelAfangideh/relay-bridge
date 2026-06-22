// db.js — the relay's memory.
//
// Three tables capture the entire system:
//   participants — a real person on a real channel, hidden behind an alias
//   threads      — an *allowed* connection between two participants (who may talk to whom)
//   messages     — every message, with a status that tracks its lifecycle
//
// Because held messages must survive a server restart, this is a real file on
// disk (relay.db), not an in-memory map.

import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const db = new Database(join(__dirname, '..', 'relay.db'));

// WAL mode lets reads happen while a write is in flight — good for a webhook
// (write) + admin dashboard (read) running at the same time.
db.pragma('journal_mode = WAL');

// Schema as discrete statements, applied once on startup. Each is idempotent
// (IF NOT EXISTS), so booting an existing database is a no-op.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS participants (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    channel      TEXT NOT NULL,              -- 'whatsapp' | 'sms'
    real_address TEXT NOT NULL,              -- the real phone number / WhatsApp id (the secret)
    alias        TEXT NOT NULL,              -- what the other side is allowed to see
    display_name TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (channel, real_address)
  )`,
  `CREATE TABLE IF NOT EXISTS threads (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    participant_a  INTEGER NOT NULL REFERENCES participants(id),
    participant_b  INTEGER NOT NULL REFERENCES participants(id),
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (participant_a, participant_b)
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id      INTEGER NOT NULL REFERENCES threads(id),
    from_id        INTEGER NOT NULL REFERENCES participants(id),
    to_id          INTEGER NOT NULL REFERENCES participants(id),
    original_body  TEXT NOT NULL,            -- exactly what the sender wrote
    body           TEXT NOT NULL,            -- what will actually be sent (an editor may change this)
    status         TEXT NOT NULL,            -- pending | approved | rejected | delivered | failed
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at    TEXT,
    delivered_at   TEXT
  )`,
];

for (const statement of SCHEMA) db.prepare(statement).run();

// --- Small query helpers, so the rest of the app never writes raw SQL ---------

export function findParticipantByAddress(channel, realAddress) {
  return db
    .prepare(`SELECT * FROM participants WHERE channel = ? AND real_address = ?`)
    .get(channel, realAddress);
}

export function getParticipant(id) {
  return db.prepare(`SELECT * FROM participants WHERE id = ?`).get(id);
}

// Given a participant, find the counterpart they're allowed to talk to.
// (First build: one thread per participant. We can relax this later.)
export function findCounterpart(participantId) {
  const thread = db
    .prepare(`SELECT * FROM threads WHERE participant_a = ? OR participant_b = ? LIMIT 1`)
    .get(participantId, participantId);
  if (!thread) return null;
  const otherId =
    thread.participant_a === participantId ? thread.participant_b : thread.participant_a;
  return { thread, counterpart: getParticipant(otherId) };
}

export function insertMessage({ threadId, fromId, toId, originalBody, body, status }) {
  const info = db
    .prepare(
      `INSERT INTO messages (thread_id, from_id, to_id, original_body, body, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(threadId, fromId, toId, originalBody, body, status);
  return getMessage(info.lastInsertRowid);
}

export function getPendingMessages() {
  // Join in the aliases so the review dashboard never has to know real addresses.
  return db
    .prepare(
      `SELECT m.*, sf.alias AS from_alias, st.alias AS to_alias,
              st.channel AS to_channel
         FROM messages m
         JOIN participants sf ON sf.id = m.from_id
         JOIN participants st ON st.id = m.to_id
        WHERE m.status = 'pending'
        ORDER BY m.created_at`
    )
    .all();
}

export function getMessage(id) {
  return db.prepare(`SELECT * FROM messages WHERE id = ?`).get(id);
}

export function updateMessage(id, fields) {
  const keys = Object.keys(fields);
  const setClause = keys.map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE messages SET ${setClause} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
  return getMessage(id);
}
