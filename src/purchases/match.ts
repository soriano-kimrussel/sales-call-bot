import { addDays } from "../dates";
import { normalizeEmail, normalizeName } from "./normalize";

export const MATCH_STATUSES = ["matched_email", "needs_review", "no_match"] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

/** Days after the call in which a name-only match is still considered. */
export const NAME_MATCH_WINDOW_DAYS = 30;

export interface Payment {
  recordId: string;
  customerName: string;
  email: string;
  amount: number | null;
  /** YYYY-MM-DD, or null if Airtable has no valid date. */
  purchaseDate: string | null;
  product: string;
}

export interface CallForMatch {
  prospectName: string;
  prospectEmail: string;
  callDate: string;
}

export interface MatchResult {
  status: MatchStatus;
  payment: Payment | null;
}

function byDate(a: Payment, b: Payment): number {
  return (a.purchaseDate ?? "").localeCompare(b.purchaseDate ?? "");
}

/**
 * 1) Exact match on normalized email                      -> matched_email (deal is closed)
 * 2) Else same normalized name AND purchase date within
 *    30 days after the call (inclusive on both ends)      -> needs_review (NOT closed)
 * 3) Else                                                 -> no_match (deal stays open)
 */
export function matchCall(call: CallForMatch, payments: Payment[]): MatchResult {
  const email = normalizeEmail(call.prospectEmail);
  if (email !== "") {
    const sameEmail = payments.filter((p) => normalizeEmail(p.email) === email).sort(byDate);
    if (sameEmail.length > 0) {
      // With several payments, prefer the first one on or after the call.
      const afterCall = sameEmail.find((p) => p.purchaseDate !== null && p.purchaseDate >= call.callDate);
      return { status: "matched_email", payment: afterCall ?? sameEmail[sameEmail.length - 1]! };
    }
  }

  const name = normalizeName(call.prospectName);
  if (name !== "") {
    const windowEnd = addDays(call.callDate, NAME_MATCH_WINDOW_DAYS);
    const sameName = payments
      .filter(
        (p) =>
          normalizeName(p.customerName) === name &&
          p.purchaseDate !== null &&
          p.purchaseDate >= call.callDate &&
          p.purchaseDate <= windowEnd,
      )
      .sort(byDate);
    if (sameName.length > 0) return { status: "needs_review", payment: sameName[0]! };
  }

  return { status: "no_match", payment: null };
}
