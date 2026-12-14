import type { DateRange } from "./dates";
import type { Db } from "./db";
import type { Objection, Outcome } from "./llm/schemas";
import type { MatchStatus } from "./purchases/match";
import { CLOSED_SQL, dealStatus, type DealStatus } from "./status";

/** A call joined with its rep, analysis and purchase match. */
export interface CallRecord {
  call_id: string;
  call_date: string;
  rep_name: string;
  prospect_name: string;
  prospect_email: string;
  recording_url: string;
  summary: string | null;
  outcome: Outcome | null;
  verbal_close: number | null;
  main_objection: Objection | null;
  objection_details: string | null;
  why_not_closed: string | null;
  next_steps: string | null;
  key_quotes: string | null;
  match_status: MatchStatus | null;
  airtable_record_id: string | null;
  amount: number | null;
  purchase_date: string | null;
  product: string | null;
}

export interface CallFilter {
  repId?: number;
  range?: DateRange | null;
  objection?: Objection;
  closedOnly?: boolean;
}

export const CALL_SELECT = `
SELECT c.call_id, c.call_date, r.name AS rep_name, c.prospect_name, c.prospect_email, c.recording_url,
       a.summary, a.outcome, a.verbal_close, a.main_objection, a.objection_details,
       a.why_not_closed, a.next_steps, a.key_quotes,
       pm.match_status, pm.airtable_record_id, pm.amount, pm.purchase_date, pm.product`;

export const CALL_FROM = `
FROM calls c
JOIN reps r ON r.id = c.rep_id
LEFT JOIN analyses a ON a.call_id = c.call_id
LEFT JOIN purchase_matches pm ON pm.call_id = c.call_id`;

/** Builds the WHERE clause shared by counting and listing, with bound parameters. */
export function buildWhere(filter: CallFilter): { where: string; params: (string | number)[] } {
  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (filter.repId !== undefined) {
    conditions.push("c.rep_id = ?");
    params.push(filter.repId);
  }
  if (filter.range) {
    conditions.push("c.call_date BETWEEN ? AND ?");
    params.push(filter.range.from, filter.range.to);
  }
  if (filter.objection) {
    conditions.push("a.main_objection = ?");
    params.push(filter.objection);
  }
  if (filter.closedOnly) conditions.push(CLOSED_SQL);
  return { where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", params };
}

/** Exact count, computed by SQLite. */
export function countCalls(db: Db, filter: CallFilter): number {
  const { where, params } = buildWhere(filter);
  const row = db.prepare(`SELECT COUNT(*) AS n ${CALL_FROM} ${where}`).get(...params) as { n: number };
  return row.n;
}

export function listCalls(db: Db, filter: CallFilter): CallRecord[] {
  const { where, params } = buildWhere(filter);
  return db
    .prepare(`${CALL_SELECT} ${CALL_FROM} ${where} ORDER BY c.call_date DESC, c.call_id DESC`)
    .all(...params) as CallRecord[];
}

export function getCallById(db: Db, callId: string): CallRecord | undefined {
  return db.prepare(`${CALL_SELECT} ${CALL_FROM} WHERE c.call_id = ?`).get(callId.trim()) as
    | CallRecord
    | undefined;
}

export function findCallsByProspect(db: Db, prospect: string): CallRecord[] {
  const like = `%${prospect.trim().replace(/[\\%_]/g, "\\$&")}%`;
  return db
    .prepare(
      `${CALL_SELECT} ${CALL_FROM} WHERE c.prospect_name LIKE ? ESCAPE '\\' ORDER BY c.call_date DESC, c.call_id DESC`,
    )
    .all(like) as CallRecord[];
}

export function statusOf(call: CallRecord): DealStatus {
  return dealStatus({
    matchStatus: call.match_status,
    outcome: call.outcome,
    verbalClose: call.verbal_close === 1,
  });
}

export interface Rep {
  id: number;
  name: string;
}

export function listReps(db: Db): Rep[] {
  return db.prepare("SELECT id, name FROM reps ORDER BY name").all() as Rep[];
}

/** Finds reps by full name, first name or any part of the name (case-insensitive). */
export function findReps(db: Db, name: string): Rep[] {
  const q = name.trim().toLowerCase();
  if (q === "") return [];
  const reps = listReps(db);
  const exact = reps.filter((r) => r.name.toLowerCase() === q);
  if (exact.length > 0) return exact;
  const word = reps.filter((r) => r.name.toLowerCase().split(/\s+/).includes(q));
  if (word.length > 0) return word;
  return reps.filter((r) => r.name.toLowerCase().includes(q));
}
