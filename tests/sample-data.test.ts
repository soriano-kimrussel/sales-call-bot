import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getCallById, listReps, statusOf } from "../src/calls";
import { weekRange } from "../src/dates";
import { ingest } from "../src/ingest";
import type { JsonRequest } from "../src/llm/provider";
import { checkPurchases } from "../src/purchases/check";
import { csvToPayments } from "../src/purchases/csv";
import { buildWeeklyReport } from "../src/report/weekly";
import { LocalFolderSource } from "../src/sources/local-folder";
import { analysis, FakeLlm, FakePayments, memoryDb } from "./helpers";

const root = path.resolve(import.meta.dirname, "..");

// Prospects who say yes on the call in the sample transcripts.
const VERBAL_CLOSES = [
  "Emily Parker",
  "Priya Nair",
  "Tom Becker",
  "Daniel Ruiz",
  "Sophia Turner",
  "Laura Kim",
  "Grace Howard",
  "Amelia Brooks",
  "Omar Farouk",
];

/** Canned analysis instead of Gemini: closed for the prospects above, lost otherwise. */
function cannedAnalysis(req: JsonRequest) {
  const prospect = /^Prospect: (.+)$/m.exec(req.prompt)?.[1] ?? "";
  return VERBAL_CLOSES.includes(prospect)
    ? analysis({ outcome: "closed", verbal_close: true, main_objection: "none", why_not_closed: "" })
    : analysis();
}

/** End-to-end run over the real ./transcripts and ./seed files, with no network. */
describe("demo data: ingest, purchase check, report", () => {
  it("runs the whole pipeline and gives the numbers the demo script promises", async () => {
    const db = memoryDb();
    const llm = new FakeLlm([cannedAnalysis]);
    const source = new LocalFolderSource(path.join(root, "transcripts"));

    const result = await ingest(db, source, llm);
    expect(result.failed).toEqual([]);
    expect(result.added).toHaveLength(20);
    expect(listReps(db)).toHaveLength(6);

    const payments = new FakePayments(csvToPayments(readFileSync(path.join(root, "seed", "airtable_payments.csv"), "utf8")));
    const check = await checkPurchases(db, payments);
    expect(check).toMatchObject({ checked: 20, matched_email: 7, needs_review: 2, no_match: 11 });

    // Uppercase + extra spaces in the transcript still match the Airtable email.
    const daniel = getCallById(db, "C-1006")!;
    expect(daniel.prospect_email).toBe("  Daniel.Ruiz@RuizBuilders.example  ");
    expect(statusOf(daniel)).toBe("closed");

    // Paid from a different email: name match only, flagged, not closed.
    expect(statusOf(getCallById(db, "C-1011")!)).toBe("needs_review");
    expect(statusOf(getCallById(db, "C-1020")!)).toBe("needs_review");

    // Needed approval on the call, paid five days later: closed.
    expect(statusOf(getCallById(db, "C-1010")!)).toBe("closed");

    // Said yes on the call, no payment yet.
    const tom = getCallById(db, "C-1004")!;
    expect(statusOf(tom)).toBe("verbal_no_payment");

    const week = weekRange(tom.call_date);
    const before = buildWeeklyReport(db, week);
    expect(before.team).toMatchObject({ totalCalls: 8, closed: 3, closeRate: 0.375, verbalNoPayment: 1 });

    // The demo: a payment row for Tom is added in Airtable, the check runs again.
    payments.payments.push({
      recordId: "recTomDemo",
      customerName: "Tom Becker",
      email: "tom@beckerauto.example",
      amount: 4800,
      purchaseDate: tom.call_date,
      product: "Tallyboard Growth (annual)",
    });
    const recheck = await checkPurchases(db, payments);
    expect(recheck.changed).toEqual([
      { callId: "C-1004", prospectName: "Tom Becker", from: "no_match", to: "matched_email" },
    ]);
    expect(statusOf(getCallById(db, "C-1004")!)).toBe("closed");
    expect(buildWeeklyReport(db, week).team).toMatchObject({ totalCalls: 8, closed: 4, closeRate: 0.5, verbalNoPayment: 0 });

    // Running ingest again changes nothing and does not call the model.
    const modelCalls = llm.jsonCalls.length;
    const again = await ingest(db, source, llm);
    expect(again).toMatchObject({ added: [], updated: [], skipped: 20 });
    expect(llm.jsonCalls).toHaveLength(modelCalls);
  });
});
