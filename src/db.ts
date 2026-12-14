import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS reps (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS calls (
  call_id             TEXT PRIMARY KEY COLLATE NOCASE,
  file_name           TEXT NOT NULL,
  file_hash           TEXT NOT NULL,
  rep_id              INTEGER NOT NULL REFERENCES reps(id),
  call_date           TEXT NOT NULL,           -- YYYY-MM-DD
  prospect_name       TEXT NOT NULL,
  prospect_email      TEXT NOT NULL,           -- as written in the transcript
  prospect_email_norm TEXT NOT NULL,           -- trimmed + lowercased
  recording_url       TEXT NOT NULL,
  transcript          TEXT NOT NULL,
  ingested_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS calls_rep_date ON calls(rep_id, call_date);

CREATE TABLE IF NOT EXISTS analyses (
  call_id           TEXT PRIMARY KEY COLLATE NOCASE REFERENCES calls(call_id) ON DELETE CASCADE,
  summary           TEXT NOT NULL,
  outcome           TEXT NOT NULL CHECK (outcome IN ('closed','not_closed','unclear')),
  verbal_close      INTEGER NOT NULL CHECK (verbal_close IN (0,1)),
  main_objection    TEXT NOT NULL,
  objection_details TEXT NOT NULL,
  why_not_closed    TEXT NOT NULL,
  next_steps        TEXT NOT NULL,
  key_quotes        TEXT NOT NULL,             -- JSON array of strings
  model             TEXT NOT NULL,
  created_at        TEXT NOT NULL
);

-- One row per call, upserted on every check, so re-running never duplicates.
CREATE TABLE IF NOT EXISTS purchase_matches (
  call_id            TEXT PRIMARY KEY COLLATE NOCASE REFERENCES calls(call_id) ON DELETE CASCADE,
  match_status       TEXT NOT NULL CHECK (match_status IN ('matched_email','needs_review','no_match')),
  airtable_record_id TEXT,
  customer_name      TEXT,
  email              TEXT,
  amount             REAL,
  purchase_date      TEXT,
  product            TEXT,
  checked_at         TEXT NOT NULL
);

-- Which call a Slack thread (or DM conversation) is about, for "this call" questions.
CREATE TABLE IF NOT EXISTS thread_calls (
  channel    TEXT NOT NULL,
  thread_key TEXT NOT NULL,
  call_id    TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (channel, thread_key)
);
`;

/** Opens (and creates if needed) the database. Use ":memory:" in tests. */
export function openDb(dbPath: string): Db {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}
