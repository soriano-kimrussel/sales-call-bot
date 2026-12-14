import type { Db } from "../db";
import type { PaymentsSource } from "./airtable";
import { matchCall, type MatchStatus } from "./match";

export interface PurchaseCheckResult {
  checked: number;
  matched_email: number;
  needs_review: number;
  no_match: number;
  /** Calls whose status changed in this run (for example a payment arrived). */
  changed: { callId: string; prospectName: string; from: MatchStatus | null; to: MatchStatus }[];
}

interface CallRow {
  call_id: string;
  prospect_name: string;
  prospect_email: string;
  call_date: string;
  previous: MatchStatus | null;
}

/**
 * Looks up every call's prospect in the payments list and stores the result.
 * Safe to re-run: one row per call is upserted, so a call flips to closed as
 * soon as its payment appears in Airtable (and back if the payment is removed).
 */
export async function checkPurchases(
  db: Db,
  source: PaymentsSource,
  now: Date = new Date(),
): Promise<PurchaseCheckResult> {
  // Fetch first: if Airtable is unreachable nothing in the database changes.
  const payments = await source.listPayments();

  const calls = db
    .prepare(
      `SELECT c.call_id, c.prospect_name, c.prospect_email, c.call_date, pm.match_status AS previous
       FROM calls c LEFT JOIN purchase_matches pm ON pm.call_id = c.call_id
       ORDER BY c.call_date, c.call_id`,
    )
    .all() as CallRow[];

  const upsert = db.prepare(
    `INSERT INTO purchase_matches
       (call_id, match_status, airtable_record_id, customer_name, email, amount, purchase_date, product, checked_at)
     VALUES (@call_id, @match_status, @airtable_record_id, @customer_name, @email, @amount, @purchase_date, @product, @checked_at)
     ON CONFLICT(call_id) DO UPDATE SET
       match_status = excluded.match_status,
       airtable_record_id = excluded.airtable_record_id,
       customer_name = excluded.customer_name,
       email = excluded.email,
       amount = excluded.amount,
       purchase_date = excluded.purchase_date,
       product = excluded.product,
       checked_at = excluded.checked_at`,
  );

  const result: PurchaseCheckResult = {
    checked: calls.length,
    matched_email: 0,
    needs_review: 0,
    no_match: 0,
    changed: [],
  };
  const checkedAt = now.toISOString();

  db.transaction(() => {
    for (const call of calls) {
      const { status, payment } = matchCall(
        { prospectName: call.prospect_name, prospectEmail: call.prospect_email, callDate: call.call_date },
        payments,
      );
      upsert.run({
        call_id: call.call_id,
        match_status: status,
        airtable_record_id: payment?.recordId ?? null,
        customer_name: payment?.customerName ?? null,
        email: payment?.email ?? null,
        amount: payment?.amount ?? null,
        purchase_date: payment?.purchaseDate ?? null,
        product: payment?.product ?? null,
        checked_at: checkedAt,
      });
      result[status]++;
      if (call.previous !== status) {
        result.changed.push({
          callId: call.call_id,
          prospectName: call.prospect_name,
          from: call.previous,
          to: status,
        });
      }
    }
  })();

  return result;
}

export function formatCheckResult(r: PurchaseCheckResult): string {
  const lines = [
    `Purchase check: ${r.checked} calls checked. ` +
      `${r.matched_email} closed (email match), ${r.needs_review} need review (name match), ${r.no_match} no payment found.`,
  ];
  for (const c of r.changed) {
    if (c.from === null) continue; // first check of a new call, not a change
    lines.push(`  ${c.callId} (${c.prospectName}): ${c.from} -> ${c.to}`);
  }
  return lines.join("\n");
}
