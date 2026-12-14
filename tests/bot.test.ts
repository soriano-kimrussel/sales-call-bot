import { beforeEach, describe, expect, it } from "vitest";
import { answerQuestion } from "../src/bot/answer";
import { stripMentions } from "../src/bot/app";
import { groundIntent, intentSchema, resolveDateRange } from "../src/bot/intent";
import { recallCall, rememberCall } from "../src/bot/threads";
import { buildWhere, findReps } from "../src/calls";
import type { Db } from "../src/db";
import { FakeLlm, intent, memoryDb, seedCall, seedTeam } from "./helpers";

const TODAY = "2026-12-11"; // Friday. This week: 2026-12-07 to 2026-12-13.

let db: Db;
let llm: FakeLlm;

beforeEach(() => {
  db = memoryDb();
  seedTeam(db);
  llm = new FakeLlm();
});

/** Asks a question with Gemini mocked to return the given intent. */
async function ask(question: string, parsed: Record<string, unknown>, threadCallId?: string) {
  llm.setJson(intent(parsed));
  return answerQuestion({ db, llm, today: TODAY }, question, { threadCallId });
}

describe("intent to SQL", () => {
  it("builds a parameterized WHERE clause from the filter", () => {
    expect(buildWhere({})).toEqual({ where: "", params: [] });
    expect(
      buildWhere({ repId: 2, range: { from: "2026-12-07", to: "2026-12-13" }, objection: "pricing", closedOnly: true }),
    ).toEqual({
      where:
        "WHERE c.rep_id = ? AND c.call_date BETWEEN ? AND ? AND a.main_objection = ? AND pm.match_status = 'matched_email'",
      params: [2, "2026-12-07", "2026-12-13", "pricing"],
    });
  });

  it("turns date presets into exact dates", () => {
    const range = (preset: string) => resolveDateRange(intentSchema.parse(intent({ date_preset: preset })), TODAY).range;
    expect(range("today")).toEqual({ from: "2026-12-11", to: "2026-12-11" });
    expect(range("yesterday")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
    expect(range("this_week")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(range("last_week")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(range("this_month")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(range("all_time")).toBeNull();
    expect(resolveDateRange(intentSchema.parse(intent()), TODAY)).toEqual({ range: null, label: "across all recorded calls" });
  });

  it("finds reps by first name, full name or any case", () => {
    expect(findReps(db, "john").map((r) => r.name)).toEqual(["John Carter"]);
    expect(findReps(db, "SARAH MITCHELL").map((r) => r.name)).toEqual(["Sarah Mitchell"]);
    expect(findReps(db, "Bob")).toEqual([]);
  });
});

describe("example questions", () => {
  it('"How many calls did John make this week?" is counted by SQL and cites the calls', async () => {
    const answer = await ask("How many calls did John make this week?", {
      intent: "count_calls",
      rep_name: "John",
      date_preset: "this_week",
    });
    expect(answer.text).toContain("John Carter made *3 calls* this week (2026-12-07 to 2026-12-13).");
    for (const id of ["C-1", "C-2", "C-3"]) expect(answer.text).toContain(`· ${id} ·`);
    expect(answer.text).not.toContain("C-4"); // last week's call
    expect(answer.text).toContain("<https://drive.google.com/file/d/fake-C-1/view|Recording> · 2026-12-07 · rep John Carter · prospect Emily Parker");
    expect(llm.jsonCalls).toHaveLength(1); // the model only parsed the question
    expect(llm.textCalls).toHaveLength(0); // and never wrote the number
  });

  it('"How many deals did Sarah close?" uses the purchase status, not the verbal close', async () => {
    const answer = await ask("How many deals did Sarah close?", { intent: "count_closed", rep_name: "Sarah" });
    expect(answer.text).toContain("Sarah Mitchell closed *2 deals* across all recorded calls, out of 3 calls.");
    // Priya paid; James paid after approval; Tom only said yes on the call.
    const [closedPart, notCounted] = answer.text.split("*Not counted as closed:*");
    expect(closedPart).toContain("Priya Nair");
    expect(closedPart).toContain("James O'Connor");
    expect(closedPart).not.toContain("Tom Becker");
    expect(notCounted).toContain("Tom Becker");
    expect(notCounted).toContain("verbal close, payment not found");
    expect(llm.textCalls).toHaveLength(0);
  });

  it('"Was the call with <prospect> closed?" answers from Airtable status', async () => {
    const paid = await ask("Was the call with Emily Parker closed?", { intent: "call_outcome", prospect_name: "Emily Parker" });
    expect(paid.text).toContain("*Yes, closed.*");
    expect(paid.text).toContain("Airtable record rec-C-1");
    expect(paid.text).toContain("$4,800");
    expect(paid.callId).toBe("C-1");

    const verbal = await ask("Was the call with Tom Becker closed?", { intent: "call_outcome", prospect_name: "tom becker" });
    expect(verbal.text).toContain("verbal close, payment not found");
    expect(verbal.text).not.toContain("Yes, closed");

    const review = await ask("Did Laura Kim buy?", { intent: "call_outcome", prospect_name: "Laura Kim" });
    expect(review.text).toContain("needs review");
    expect(review.text).toContain("not counted as closed");

    const lost = await ask("Was the Hayes deal closed?", { intent: "call_outcome", prospect_name: "Hayes" });
    expect(lost.text).toContain("*No, not closed.*");
    expect(llm.textCalls).toHaveLength(0);
  });

  it('"What was the customer\'s main objection on this call?" uses the call of the thread', async () => {
    const answer = await ask("What was the customer's main objection on this call?", { intent: "call_objection" }, "C-2");
    expect(answer.text).toContain("Main objection: *pricing*. The annual price is above their budget.");
    expect(answer.text).toContain("prospect Robert Hayes");
    expect(answer.callId).toBe("C-2");
  });

  it('"Why wasn\'t this deal closed?" is worded by the model from the stored analysis only', async () => {
    llm.textReply = "Robert said the price was too high for this year.";
    const answer = await ask("Why wasn't this deal closed?", { intent: "why_not_closed" }, "C-2");
    expect(answer.text).toContain("Robert said the price was too high for this year.");
    expect(answer.text).toContain("*Source:*");
    expect(answer.text).toContain("<https://drive.google.com/file/d/fake-C-2/view|Recording> · 2026-12-08 · rep John Carter · prospect Robert Hayes");

    expect(llm.textCalls).toHaveLength(1);
    const prompt = llm.textCalls[0]!.prompt;
    expect(prompt).toContain('"why_not_closed": "The prospect said the price was too high."');
    expect(prompt).toContain('"deal_status": "not closed"');
    expect(prompt).not.toContain("Emily Parker"); // no other call leaks into the prompt
  });

  it('"Why wasn\'t this deal closed?" for a paid deal says it is closed, without asking the model', async () => {
    const answer = await ask("Why wasn't deal C-1 closed?", { intent: "why_not_closed", call_id: "C-1" });
    expect(answer.text).toContain("This deal is closed.");
    expect(llm.textCalls).toHaveLength(0);
  });

  it('"Show me all calls where pricing was the main objection." filters with SQL', async () => {
    const answer = await ask("Show me all calls where pricing was the main objection.", {
      intent: "filter_by_objection",
      objection: "pricing",
    });
    expect(answer.text).toContain("*2 calls* had *pricing* as the main objection across all recorded calls.");
    expect(answer.text).toContain("prospect Robert Hayes");
    expect(answer.text).toContain("prospect Victor Petrov");
    expect(answer.text).not.toContain("Carl Jensen"); // competitor
    expect(llm.textCalls).toHaveLength(0);
  });

  it('"Summarize this call." by call id, with status and source', async () => {
    llm.textReply = "Carl chose a competitor because route planning is built in.";
    const answer = await ask("Summarize call c-3", { intent: "summarize_call", call_id: "c-3" });
    expect(answer.text).toContain("Carl chose a competitor");
    expect(answer.text).toContain("*Status:* not closed");
    expect(answer.text).toContain("prospect Carl Jensen · C-3");
    expect(answer.callId).toBe("C-3");
  });
});

describe("when the data does not support an answer", () => {
  it("says it cannot tell which call is meant instead of picking one", async () => {
    const answer = await ask("Summarize this call.", { intent: "summarize_call" });
    expect(answer.text).toContain("I can't tell which call you mean");
    expect(answer.callId).toBeUndefined();
    expect(llm.textCalls).toHaveLength(0);
  });

  it("says so for an unknown rep, and lists the reps it knows", async () => {
    const answer = await ask("How many calls did Bob make?", { intent: "count_calls", rep_name: "Bob" });
    expect(answer.text).toContain('I have no calls from a rep called "Bob"');
    expect(answer.text).toContain("John Carter");
  });

  it("says so for an unknown prospect or call id", async () => {
    const prospect = await ask("Was the call with Zed closed?", { intent: "call_outcome", prospect_name: "Zed" });
    expect(prospect.text).toContain(`I don't have a call with a prospect called "Zed"`);
    const id = await ask("Summarize C-999", { intent: "summarize_call", call_id: "C-999" });
    expect(id.text).toContain(`I don't have a call with id "C-999"`);
  });

  it("asks which call when a prospect has more than one", async () => {
    seedCall(db, { id: "C-50", rep: "Mike Reynolds", date: "2026-12-10", prospect: "Emily Parker", email: "emily2@x.example" });
    const answer = await ask("Was the call with Emily Parker closed?", { intent: "call_outcome", prospect_name: "Emily Parker" });
    expect(answer.text).toContain("I found 2 calls");
    expect(answer.text).toContain("C-1");
    expect(answer.text).toContain("C-50");
    expect(answer.callId).toBeUndefined();
  });

  it("answers zero with no invented calls", async () => {
    const answer = await ask("How many calls did John make today?", { intent: "count_calls", rep_name: "John", date_preset: "today" });
    expect(answer.text).toBe("John Carter made *0 calls* today (2026-12-11).");
  });

  it("refuses questions outside the data", async () => {
    const answer = await ask("What will revenue be next year?", { intent: "unknown" });
    expect(answer.text).toContain("I can't answer that from the call data I have.");
  });

  it("falls back to the stored analysis if the model fails while wording", async () => {
    llm.textReply = new Error("503 UNAVAILABLE");
    const answer = await ask("Why wasn't deal C-2 closed?", { intent: "why_not_closed", call_id: "C-2" });
    expect(answer.text).toContain("The prospect said the price was too high.");
  });

  it("rejects an intent that does not match the schema, after one retry", async () => {
    llm.setJson({ intent: "delete_everything" });
    await expect(answerQuestion({ db, llm, today: TODAY }, "hi")).rejects.toThrow(/invalid output twice/);
    expect(llm.jsonCalls).toHaveLength(2);
  });
});

describe("grounding: the model's claims must be backed by the question", () => {
  const ground = (question: string, claimed: Record<string, unknown>) =>
    groundIntent(intentSchema.parse(intent(claimed)), question);

  it("drops a period the question never mentions", () => {
    const g = ground("How many deals did Sarah close?", { intent: "count_closed", rep_name: "Sarah Mitchell", date_preset: "today" });
    expect(g.date_preset).toBeNull();
    expect(g.rep_name).toBe("Sarah Mitchell"); // "Sarah" is in the question
  });

  it("keeps a period the question does mention", () => {
    expect(ground("How many calls did John make this week?", { date_preset: "this_week" }).date_preset).toBe("this_week");
    expect(ground("calls last week?", { date_preset: "last_week" }).date_preset).toBe("last_week");
    expect(ground("calls this week?", { date_preset: "last_week" }).date_preset).toBeNull();
  });

  it("drops explicit dates unless the question contains a date", () => {
    const invented = ground("How many calls did John make this week?", {
      date_preset: "this_week",
      date_from: "2026-12-04",
      date_to: "2026-12-10",
    });
    expect(invented).toMatchObject({ date_preset: "this_week", date_from: null, date_to: null });

    const stated = ground("How many calls from 2026-12-01 to 2026-12-05?", { date_from: "2026-12-01", date_to: "2026-12-05" });
    expect(stated).toMatchObject({ date_from: "2026-12-01", date_to: "2026-12-05" });
    expect(ground("How many calls on Dec 3?", { date_from: "2026-12-03", date_to: "2026-12-03" }).date_from).toBe("2026-12-03");
  });

  it("drops names and call ids that are not in the question", () => {
    const g = ground("Summarize this call.", { intent: "summarize_call", prospect_name: "Tom Becker", call_id: "C-1004", rep_name: "John Carter" });
    expect(g).toMatchObject({ prospect_name: null, call_id: null, rep_name: null });
    expect(ground("summarize call c-1004", { call_id: "C-1004" }).call_id).toBe("C-1004");
  });

  it("treats not_stated as no period", () => {
    expect(intentSchema.parse(intent({ date_preset: "not_stated" })).date_preset).toBeNull();
  });

  it("a hallucinated period cannot change a count", async () => {
    // The model wrongly adds "today"; the answer must still cover all calls.
    const answer = await ask("How many deals did Sarah close?", { intent: "count_closed", rep_name: "Sarah Mitchell", date_preset: "today" });
    expect(answer.text).toContain("Sarah Mitchell closed *2 deals* across all recorded calls, out of 3 calls.");
  });
});

describe("thread memory", () => {
  it("remembers and updates the call a thread is about", () => {
    expect(recallCall(db, "C123", "111.222")).toBeNull();
    rememberCall(db, "C123", "111.222", "C-2");
    rememberCall(db, "C123", "111.222", "C-3");
    expect(recallCall(db, "C123", "111.222")).toBe("C-3");
    expect(recallCall(db, "C123", "other")).toBeNull();
  });

  it("strips the bot mention from the question", () => {
    expect(stripMentions("<@U0ABC123>  How many calls did John make?")).toBe("How many calls did John make?");
  });
});
