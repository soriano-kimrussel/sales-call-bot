import { describe, expect, it } from "vitest";
import { countCalls } from "../src/calls";
import { dealStatus, isClosed, STATUS_LABELS } from "../src/status";
import { memoryDb, seedTeam } from "./helpers";

describe("dealStatus: Airtable is the source of truth", () => {
  it("is closed only when a payment was matched by email", () => {
    expect(dealStatus({ matchStatus: "matched_email", outcome: "closed", verbalClose: true })).toBe("closed");
  });

  it("is closed when a payment exists even if the call itself did not close", () => {
    // Example: the prospect needed approval on the call and paid a week later.
    expect(dealStatus({ matchStatus: "matched_email", outcome: "not_closed", verbalClose: false })).toBe("closed");
  });

  it("verbal close without payment is NOT closed", () => {
    const status = dealStatus({ matchStatus: "no_match", outcome: "closed", verbalClose: true });
    expect(status).toBe("verbal_no_payment");
    expect(isClosed(status)).toBe(false);
    expect(STATUS_LABELS[status]).toBe("verbal close, payment not found");
  });

  it("verbal close before any purchase check is NOT closed", () => {
    expect(dealStatus({ matchStatus: null, outcome: "closed", verbalClose: true })).toBe("verbal_no_payment");
  });

  it("name-only match needs review and is NOT closed", () => {
    const status = dealStatus({ matchStatus: "needs_review", outcome: "closed", verbalClose: true });
    expect(status).toBe("needs_review");
    expect(isClosed(status)).toBe(false);
  });

  it("no payment and no verbal close follows the call outcome", () => {
    expect(dealStatus({ matchStatus: "no_match", outcome: "not_closed", verbalClose: false })).toBe("not_closed");
    expect(dealStatus({ matchStatus: "no_match", outcome: "unclear", verbalClose: false })).toBe("unclear");
    expect(dealStatus({ matchStatus: null, outcome: null, verbalClose: false })).toBe("unclear");
  });
});

describe("closed counts in SQL follow the same rule", () => {
  it("counts only email-matched payments as closed", () => {
    const db = memoryDb();
    seedTeam(db);
    // 9 calls: 4 matched_email, 1 needs_review, 1 verbal close without payment, 3 lost.
    expect(countCalls(db, {})).toBe(9);
    expect(countCalls(db, { closedOnly: true })).toBe(4);
  });
});
