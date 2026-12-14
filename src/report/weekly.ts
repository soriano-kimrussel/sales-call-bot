import type { DateRange } from "../dates";
import type { Db } from "../db";
import { CLOSED_SQL } from "../status";

export interface ReportRow {
  name: string;
  totalCalls: number;
  /** Deals with a payment in Airtable (email match). */
  closed: number;
  /** closed / totalCalls, or null when there were no calls. */
  closeRate: number | null;
  verbalNoPayment: number;
  needsReview: number;
}

export interface WeeklyReport {
  range: DateRange;
  reps: ReportRow[];
  team: ReportRow;
}

/** Never divides by zero: no calls means there is no rate. */
export function closeRate(closed: number, total: number): number | null {
  return total === 0 ? null : closed / total;
}

/** 0.375 -> "37.5%", 0.5 -> "50%", null -> "n/a". */
export function formatRate(rate: number | null): string {
  if (rate === null) return "n/a";
  return `${Math.round(rate * 1000) / 10}%`;
}

interface SqlRow {
  name: string;
  total: number;
  closed: number;
  verbal: number;
  review: number;
}

/**
 * Per-rep numbers for the period, counted by SQLite. Every rep the system
 * knows is listed, including reps with zero calls in the period.
 */
export function buildWeeklyReport(db: Db, range: DateRange): WeeklyReport {
  const rows = db
    .prepare(
      `SELECT r.name,
              COUNT(c.call_id) AS total,
              COALESCE(SUM(CASE WHEN ${CLOSED_SQL} THEN 1 ELSE 0 END), 0) AS closed,
              COALESCE(SUM(CASE WHEN pm.match_status = 'needs_review' THEN 1 ELSE 0 END), 0) AS review,
              COALESCE(SUM(CASE WHEN c.call_id IS NOT NULL
                                 AND COALESCE(pm.match_status, 'no_match') = 'no_match'
                                 AND (a.verbal_close = 1 OR a.outcome = 'closed')
                                THEN 1 ELSE 0 END), 0) AS verbal
       FROM reps r
       LEFT JOIN calls c ON c.rep_id = r.id AND c.call_date BETWEEN ? AND ?
       LEFT JOIN analyses a ON a.call_id = c.call_id
       LEFT JOIN purchase_matches pm ON pm.call_id = c.call_id
       GROUP BY r.id
       ORDER BY r.name`,
    )
    .all(range.from, range.to) as SqlRow[];

  const reps: ReportRow[] = rows.map((r) => ({
    name: r.name,
    totalCalls: r.total,
    closed: r.closed,
    closeRate: closeRate(r.closed, r.total),
    verbalNoPayment: r.verbal,
    needsReview: r.review,
  }));

  const sum = (pick: (r: ReportRow) => number) => reps.reduce((acc, r) => acc + pick(r), 0);
  const totalCalls = sum((r) => r.totalCalls);
  const closed = sum((r) => r.closed);
  const team: ReportRow = {
    name: "Team",
    totalCalls,
    closed,
    closeRate: closeRate(closed, totalCalls),
    verbalNoPayment: sum((r) => r.verbalNoPayment),
    needsReview: sum((r) => r.needsReview),
  };

  return { range, reps, team };
}
