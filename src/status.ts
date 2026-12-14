import type { Outcome } from "./llm/schemas";
import type { MatchStatus } from "./purchases/match";

export type DealStatus = "closed" | "needs_review" | "verbal_no_payment" | "not_closed" | "unclear";

/**
 * SQL condition for "this deal is closed". Used by every count in the report
 * and the bot, with purchase_matches aliased as pm. Keep in sync with dealStatus().
 */
export const CLOSED_SQL = "pm.match_status = 'matched_email'";

/**
 * The single rule for a deal's status.
 * Airtable is the source of truth: a deal is CLOSED only when a payment was
 * matched by email. What was said on the call never makes a deal closed.
 */
export function dealStatus(input: {
  matchStatus: MatchStatus | null;
  outcome: Outcome | null;
  verbalClose: boolean;
}): DealStatus {
  if (input.matchStatus === "matched_email") return "closed";
  if (input.matchStatus === "needs_review") return "needs_review";
  if (input.verbalClose || input.outcome === "closed") return "verbal_no_payment";
  if (input.outcome === "not_closed") return "not_closed";
  return "unclear";
}

export const STATUS_LABELS: Record<DealStatus, string> = {
  closed: "closed (payment found in Airtable)",
  needs_review: "possible payment, needs review (name match only)",
  verbal_no_payment: "verbal close, payment not found",
  not_closed: "not closed",
  unclear: "unclear",
};

export function isClosed(status: DealStatus): boolean {
  return status === "closed";
}
