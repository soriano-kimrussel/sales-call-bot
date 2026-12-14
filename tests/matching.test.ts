import { describe, expect, it } from "vitest";
import { checkPurchases } from "../src/purchases/check";
import { parseAmount, parseCsv, parsePurchaseDate } from "../src/purchases/csv";
import { matchCall } from "../src/purchases/match";
import { normalizeEmail, normalizeName } from "../src/purchases/normalize";
import { FakePayments, memoryDb, payment, seedCall } from "./helpers";

describe("normalization", () => {
  it("trims and lowercases emails", () => {
    expect(normalizeEmail("  Daniel.Ruiz@RuizBuilders.example  ")).toBe("daniel.ruiz@ruizbuilders.example");
    expect(normalizeEmail("\tA@B.example\n")).toBe("a@b.example");
    expect(normalizeEmail(null)).toBe("");
  });

  it("normalizes names: case, extra spaces, accents", () => {
    expect(normalizeName("  Laura   KIM ")).toBe("laura kim");
    expect(normalizeName("José Núñez")).toBe("jose nunez");
  });
});

describe("matchCall", () => {
  const call = { prospectName: "Emily Parker", prospectEmail: "emily@parkerdental.example", callDate: "2026-12-07" };

  it("matches on normalized email even when the case and spacing differ", () => {
    const result = matchCall(
      { ...call, prospectEmail: "  Emily@ParkerDental.EXAMPLE " },
      [payment({ email: "emily@parkerdental.example" })],
    );
    expect(result.status).toBe("matched_email");
    expect(result.payment?.recordId).toBe("rec001");
  });

  it("matches when Airtable holds the messy email", () => {
    const result = matchCall(call, [payment({ email: " EMILY@parkerdental.example" })]);
    expect(result.status).toBe("matched_email");
  });

  it("email match wins over a name match", () => {
    const result = matchCall(call, [
      payment({ recordId: "recName", email: "other@billing.example" }),
      payment({ recordId: "recEmail", customerName: "E. Parker" }),
    ]);
    expect(result).toMatchObject({ status: "matched_email", payment: { recordId: "recEmail" } });
  });

  it("falls back to name within 30 days after the call as needs_review", () => {
    const result = matchCall(call, [
      payment({ customerName: " emily  PARKER ", email: "accounts@billing.example", purchaseDate: "2026-12-11" }),
    ]);
    expect(result.status).toBe("needs_review");
    expect(result.payment?.email).toBe("accounts@billing.example");
  });

  it("name fallback window is inclusive: day 0 and day 30 count, day 31 and the day before do not", () => {
    const byName = (purchaseDate: string) =>
      matchCall(call, [payment({ email: "x@other.example", purchaseDate })]).status;
    expect(byName("2026-12-07")).toBe("needs_review"); // same day
    expect(byName("2027-01-06")).toBe("needs_review"); // day 30
    expect(byName("2027-01-07")).toBe("no_match"); // day 31
    expect(byName("2026-12-06")).toBe("no_match"); // before the call
  });

  it("returns no_match when neither email nor name matches", () => {
    const result = matchCall(call, [payment({ customerName: "Someone Else", email: "else@x.example" })]);
    expect(result).toEqual({ status: "no_match", payment: null });
  });

  it("does not match two prospects with empty emails to each other", () => {
    const result = matchCall(
      { ...call, prospectName: "Nobody", prospectEmail: "  " },
      [payment({ customerName: "Other", email: "" })],
    );
    expect(result.status).toBe("no_match");
  });

  it("a name match without a purchase date is not used", () => {
    const result = matchCall(call, [payment({ email: "x@other.example", purchaseDate: null })]);
    expect(result.status).toBe("no_match");
  });
});

describe("checkPurchases", () => {
  it("stores status, record id and purchase details", async () => {
    const db = memoryDb();
    seedCall(db, { id: "C-1", rep: "John Carter", date: "2026-12-07", prospect: "Emily Parker", email: " Emily@ParkerDental.example " });
    const result = await checkPurchases(db, new FakePayments([payment()]));
    expect(result).toMatchObject({ checked: 1, matched_email: 1, needs_review: 0, no_match: 0 });
    const row = db.prepare("SELECT * FROM purchase_matches WHERE call_id = 'C-1'").get();
    expect(row).toMatchObject({
      match_status: "matched_email",
      airtable_record_id: "rec001",
      amount: 4800,
      purchase_date: "2026-12-07",
      product: "Tallyboard Growth (annual)",
    });
  });

  it("is safe to re-run and flips a call to closed when the payment arrives later", async () => {
    const db = memoryDb();
    seedCall(db, { id: "C-6", rep: "Sarah Mitchell", date: "2026-12-10", prospect: "Tom Becker", email: "tom@beckerauto.example" });
    const source = new FakePayments([]);

    const first = await checkPurchases(db, source);
    await checkPurchases(db, source);
    expect(first.no_match).toBe(1);
    expect(db.prepare("SELECT COUNT(*) AS n FROM purchase_matches").get()).toEqual({ n: 1 });

    source.payments = [payment({ recordId: "recTom", customerName: "Tom Becker", email: "tom@beckerauto.example", purchaseDate: "2026-12-12" })];
    const later = await checkPurchases(db, source);
    expect(later.changed).toEqual([{ callId: "C-6", prospectName: "Tom Becker", from: "no_match", to: "matched_email" }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM purchase_matches").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT match_status, airtable_record_id FROM purchase_matches").get()).toEqual({
      match_status: "matched_email",
      airtable_record_id: "recTom",
    });
  });

  it("changes nothing if Airtable cannot be read", async () => {
    const db = memoryDb();
    seedCall(db, { id: "C-1", rep: "John Carter", date: "2026-12-07", prospect: "Emily Parker", match: "matched_email" });
    const broken = { listPayments: async () => Promise.reject(new Error("Airtable request failed (401)")) };
    await expect(checkPurchases(db, broken)).rejects.toThrow("401");
    expect(db.prepare("SELECT match_status FROM purchase_matches").get()).toEqual({ match_status: "matched_email" });
  });
});

describe("payment field parsing", () => {
  it("parses amounts and dates in the formats Airtable and CSV imports produce", () => {
    expect(parseAmount(4800)).toBe(4800);
    expect(parseAmount("$4,800.00")).toBe(4800);
    expect(parseAmount("")).toBeNull();
    expect(parsePurchaseDate("2026-12-07")).toBe("2026-12-07");
    expect(parsePurchaseDate("2026-12-07T10:00:00.000Z")).toBe("2026-12-07");
    expect(parsePurchaseDate("12/7/2026")).toBe("2026-12-07");
    expect(parsePurchaseDate("soon")).toBeNull();
  });

  it("parses CSV with quoted commas", () => {
    const rows = parseCsv('Customer Name,Email\r\n"Parker, Emily",e@x.example\r\n');
    expect(rows).toEqual([{ "Customer Name": "Parker, Emily", Email: "e@x.example" }]);
  });
});
