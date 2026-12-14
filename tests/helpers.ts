import { openDb, type Db } from "../src/db";
import type { JsonRequest, LlmProvider, TextRequest } from "../src/llm/provider";
import type { Analysis } from "../src/llm/schemas";
import type { PaymentsSource } from "../src/purchases/airtable";
import type { MatchStatus, Payment } from "../src/purchases/match";
import { normalizeEmail } from "../src/purchases/normalize";
import type { TranscriptFile, TranscriptSource } from "../src/sources/types";

type JsonReply = string | object | Error | ((req: JsonRequest) => string | object);

/** Stands in for Gemini. Replies are consumed in order; the last one repeats. */
export class FakeLlm implements LlmProvider {
  readonly model = "fake-model";
  jsonCalls: JsonRequest[] = [];
  textCalls: TextRequest[] = [];
  textReply: string | Error = "Worded by the fake model.";

  constructor(private jsonReplies: JsonReply[] = []) {}

  setJson(...replies: JsonReply[]): void {
    this.jsonReplies = replies;
  }

  async generateJson(req: JsonRequest): Promise<string> {
    this.jsonCalls.push(req);
    const reply = this.jsonReplies.length > 1 ? this.jsonReplies.shift()! : this.jsonReplies[0];
    if (reply === undefined) throw new Error("FakeLlm: no JSON reply configured");
    if (reply instanceof Error) throw reply;
    const value = typeof reply === "function" ? reply(req) : reply;
    return typeof value === "string" ? value : JSON.stringify(value);
  }

  async generateText(req: TextRequest): Promise<string> {
    this.textCalls.push(req);
    if (this.textReply instanceof Error) throw this.textReply;
    return this.textReply;
  }
}

export function analysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    summary: "The rep presented the product and the prospect asked about price.",
    outcome: "not_closed",
    verbal_close: false,
    main_objection: "pricing",
    objection_details: "The annual price is above their budget.",
    why_not_closed: "The prospect said the price was too high.",
    next_steps: "Rep sends a revised offer.",
    key_quotes: ["It is simply too expensive for us this year."],
    ...overrides,
  };
}

export function intent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    intent: "unknown",
    rep_name: null,
    date_preset: null,
    date_from: null,
    date_to: null,
    prospect_name: null,
    call_id: null,
    objection: null,
    ...overrides,
  };
}

export function transcript(fields: {
  id: string;
  date?: string;
  rep?: string;
  prospect?: string;
  email?: string;
  body?: string;
}): string {
  return [
    `Call ID: ${fields.id}`,
    `Date: ${fields.date ?? "2026-12-08"}`,
    `Rep: ${fields.rep ?? "John Carter"}`,
    `Prospect: ${fields.prospect ?? "Robert Hayes"}`,
    `Prospect Email: ${fields.email ?? "robert@hayes.example"}`,
    `Recording: https://drive.google.com/file/d/fake-${fields.id}/view`,
    "---",
    fields.body ?? "[00:04] John Carter: Hello.\n[00:10] Robert Hayes: It is too expensive.",
  ].join("\n");
}

export class FakeSource implements TranscriptSource {
  readonly name = "fake";
  constructor(public files: TranscriptFile[]) {}
  async list(): Promise<TranscriptFile[]> {
    return this.files;
  }
}

export class FakePayments implements PaymentsSource {
  calls = 0;
  constructor(public payments: Payment[]) {}
  async listPayments(): Promise<Payment[]> {
    this.calls++;
    return this.payments;
  }
}

export function payment(overrides: Partial<Payment> = {}): Payment {
  return {
    recordId: "rec001",
    customerName: "Emily Parker",
    email: "emily@parkerdental.example",
    amount: 4800,
    purchaseDate: "2026-12-07",
    product: "Tallyboard Growth (annual)",
    ...overrides,
  };
}

export interface SeedCall {
  id: string;
  rep: string;
  date: string;
  prospect: string;
  email?: string;
  analysis?: Partial<Analysis>;
  match?: MatchStatus;
}

/** Inserts a call with analysis and (optionally) a purchase match, without any model. */
export function seedCall(db: Db, call: SeedCall): void {
  db.prepare("INSERT INTO reps (name) VALUES (?) ON CONFLICT(name) DO NOTHING").run(call.rep);
  const rep = db.prepare("SELECT id FROM reps WHERE name = ?").get(call.rep) as { id: number };
  const email = call.email ?? `${call.prospect.toLowerCase().replace(/\s+/g, ".")}@customer.example`;
  db.prepare(
    `INSERT INTO calls (call_id, file_name, file_hash, rep_id, call_date, prospect_name, prospect_email,
                        prospect_email_norm, recording_url, transcript, ingested_at)
     VALUES (?, ?, 'hash', ?, ?, ?, ?, ?, ?, 'transcript', '2026-12-11T00:00:00Z')`,
  ).run(
    call.id,
    `${call.id}.txt`,
    rep.id,
    call.date,
    call.prospect,
    email,
    normalizeEmail(email),
    `https://drive.google.com/file/d/fake-${call.id}/view`,
  );
  const a = analysis(call.analysis);
  db.prepare(
    `INSERT INTO analyses (call_id, summary, outcome, verbal_close, main_objection, objection_details,
                           why_not_closed, next_steps, key_quotes, model, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'fake-model', '2026-12-11T00:00:00Z')`,
  ).run(
    call.id,
    a.summary,
    a.outcome,
    a.verbal_close ? 1 : 0,
    a.main_objection,
    a.objection_details,
    a.why_not_closed,
    a.next_steps,
    JSON.stringify(a.key_quotes),
  );
  if (call.match) {
    const paid = call.match !== "no_match";
    db.prepare(
      `INSERT INTO purchase_matches (call_id, match_status, airtable_record_id, customer_name, email, amount,
                                     purchase_date, product, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-12-11T00:00:00Z')`,
    ).run(
      call.id,
      call.match,
      paid ? `rec-${call.id}` : null,
      paid ? call.prospect : null,
      paid ? email : null,
      paid ? 4800 : null,
      paid ? call.date : null,
      paid ? "Tallyboard Growth (annual)" : null,
    );
  }
}

export function memoryDb(): Db {
  return openDb(":memory:");
}

const CLOSED = { outcome: "closed", verbal_close: true, main_objection: "none", why_not_closed: "" } as const;

/**
 * A small fixed data set. "Today" in these tests is Friday 2026-12-11,
 * so this week is 2026-12-07 to 2026-12-13.
 */
export function seedTeam(db: Db): void {
  const calls: SeedCall[] = [
    // John: 3 calls this week, 1 closed. 1 call last week, closed.
    { id: "C-1", rep: "John Carter", date: "2026-12-07", prospect: "Emily Parker", analysis: CLOSED, match: "matched_email" },
    { id: "C-2", rep: "John Carter", date: "2026-12-08", prospect: "Robert Hayes", match: "no_match" },
    { id: "C-3", rep: "John Carter", date: "2026-12-09", prospect: "Carl Jensen", analysis: { main_objection: "competitor" }, match: "no_match" },
    { id: "C-4", rep: "John Carter", date: "2026-12-01", prospect: "Sophia Turner", analysis: CLOSED, match: "matched_email" },
    // Sarah: 2 calls this week: 1 closed, 1 verbal close without payment. 1 last week, paid after approval.
    { id: "C-5", rep: "Sarah Mitchell", date: "2026-12-09", prospect: "Priya Nair", analysis: CLOSED, match: "matched_email" },
    { id: "C-6", rep: "Sarah Mitchell", date: "2026-12-10", prospect: "Tom Becker", analysis: CLOSED, match: "no_match" },
    { id: "C-7", rep: "Sarah Mitchell", date: "2026-12-02", prospect: "James O'Connor", analysis: { main_objection: "need_approval" }, match: "matched_email" },
    // Mike: 1 call this week, name-only payment match.
    { id: "C-8", rep: "Mike Reynolds", date: "2026-12-08", prospect: "Laura Kim", analysis: CLOSED, match: "needs_review" },
    // Anna: only a call last week (zero calls this week), lost on pricing.
    { id: "C-9", rep: "Anna Kowalski", date: "2026-12-03", prospect: "Victor Petrov", match: "no_match" },
  ];
  for (const call of calls) seedCall(db, call);
}
