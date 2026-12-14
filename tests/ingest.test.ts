import { describe, expect, it } from "vitest";
import { ingest } from "../src/ingest";
import { isRetryable, retryDelayHintMs, withBackoff } from "../src/llm/retry";
import { parseTranscript } from "../src/transcripts/parse";
import { analysis, FakeLlm, FakeSource, memoryDb, transcript } from "./helpers";

const count = (db: ReturnType<typeof memoryDb>, table: string) =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("parseTranscript", () => {
  it("reads the header and keeps the raw email", () => {
    const parsed = parseTranscript(transcript({ id: "C-9", email: "  Daniel.Ruiz@RuizBuilders.example  " }));
    expect(parsed).toMatchObject({
      callId: "C-9",
      date: "2026-12-08",
      repName: "John Carter",
      prospectName: "Robert Hayes",
      prospectEmail: "  Daniel.Ruiz@RuizBuilders.example  ",
      recordingUrl: "https://drive.google.com/file/d/fake-C-9/view",
    });
    expect(parsed.body).toContain("too expensive");
  });

  it("rejects a file with a missing header field or a bad date", () => {
    expect(() => parseTranscript("Call ID: C-1\n---\nhello")).toThrow(/missing/i);
    expect(() => parseTranscript(transcript({ id: "C-1", date: "12/08/2026" }))).toThrow(/YYYY-MM-DD/);
    expect(() => parseTranscript("no separator here")).toThrow(/---/);
  });
});

describe("ingest", () => {
  it("stores the call, the rep and the analysis", async () => {
    const db = memoryDb();
    const llm = new FakeLlm([analysis()]);
    const result = await ingest(db, new FakeSource([{ name: "a.txt", content: transcript({ id: "C-1" }) }]), llm);

    expect(result).toMatchObject({ added: ["C-1"], updated: [], skipped: 0, failed: [] });
    expect(db.prepare("SELECT name FROM reps").all()).toEqual([{ name: "John Carter" }]);
    expect(db.prepare("SELECT outcome, main_objection, verbal_close, model FROM analyses").get()).toEqual({
      outcome: "not_closed",
      main_objection: "pricing",
      verbal_close: 0,
      model: "fake-model",
    });
  });

  it("is idempotent: a second run calls the model zero times and adds no rows", async () => {
    const db = memoryDb();
    const llm = new FakeLlm([analysis()]);
    const source = new FakeSource([
      { name: "a.txt", content: transcript({ id: "C-1" }) },
      { name: "b.txt", content: transcript({ id: "C-2", rep: "Sarah Mitchell" }) },
    ]);

    await ingest(db, source, llm);
    expect(llm.jsonCalls).toHaveLength(2);

    const second = await ingest(db, source, llm);
    expect(second).toMatchObject({ added: [], updated: [], skipped: 2, failed: [] });
    expect(llm.jsonCalls).toHaveLength(2);
    expect(count(db, "calls")).toBe(2);
    expect(count(db, "analyses")).toBe(2);
    expect(count(db, "reps")).toBe(2);
  });

  it("re-analyzes a call whose file changed, without creating a duplicate", async () => {
    const db = memoryDb();
    const llm = new FakeLlm([analysis(), analysis({ main_objection: "timing" })]);
    const source = new FakeSource([{ name: "a.txt", content: transcript({ id: "C-1" }) }]);
    await ingest(db, source, llm);

    source.files = [{ name: "a.txt", content: transcript({ id: "C-1", body: "[00:04] Robert Hayes: Call me in January." }) }];
    const second = await ingest(db, source, llm);

    expect(second).toMatchObject({ added: [], updated: ["C-1"], skipped: 0 });
    expect(count(db, "calls")).toBe(1);
    expect(db.prepare("SELECT main_objection FROM analyses").get()).toEqual({ main_objection: "timing" });
  });

  it("tracks a rep's calls over time under one rep row", async () => {
    const db = memoryDb();
    const source = new FakeSource([
      { name: "a.txt", content: transcript({ id: "C-1", date: "2026-11-24" }) },
      { name: "b.txt", content: transcript({ id: "C-2", date: "2026-12-08" }) },
    ]);
    await ingest(db, source, new FakeLlm([analysis()]));
    expect(count(db, "reps")).toBe(1);
    expect(
      db.prepare("SELECT c.call_date FROM calls c JOIN reps r ON r.id = c.rep_id WHERE r.name = 'John Carter' ORDER BY 1").all(),
    ).toEqual([{ call_date: "2026-11-24" }, { call_date: "2026-12-08" }]);
  });

  it("retries once when the model returns invalid output, then accepts valid output", async () => {
    const db = memoryDb();
    const llm = new FakeLlm([{ ...analysis(), outcome: "won" }, analysis()]);
    const result = await ingest(db, new FakeSource([{ name: "a.txt", content: transcript({ id: "C-1" }) }]), llm);

    expect(result.added).toEqual(["C-1"]);
    expect(llm.jsonCalls).toHaveLength(2);
    expect(llm.jsonCalls[1]!.prompt).toContain("previous answer was rejected");
  });

  it("gives up after one retry, stores nothing, and tries again on the next run", async () => {
    const db = memoryDb();
    const llm = new FakeLlm(["this is not json"]);
    const source = new FakeSource([{ name: "a.txt", content: transcript({ id: "C-1" }) }]);

    const first = await ingest(db, source, llm);
    expect(first.failed).toHaveLength(1);
    expect(llm.jsonCalls).toHaveLength(2); // first attempt + exactly one retry
    expect(count(db, "calls")).toBe(0);

    llm.setJson(analysis());
    const second = await ingest(db, source, llm);
    expect(second.added).toEqual(["C-1"]);
  });

  it("one bad file does not stop the others", async () => {
    const db = memoryDb();
    const source = new FakeSource([
      { name: "broken.txt", content: "not a transcript" },
      { name: "ok.txt", content: transcript({ id: "C-2" }) },
    ]);
    const result = await ingest(db, source, new FakeLlm([analysis()]));
    expect(result.added).toEqual(["C-2"]);
    expect(result.failed.map((f) => f.file)).toEqual(["broken.txt"]);
  });

  it("waits between model calls but not before the first one", async () => {
    const waits: number[] = [];
    const source = new FakeSource([
      { name: "a.txt", content: transcript({ id: "C-1" }) },
      { name: "b.txt", content: transcript({ id: "C-2" }) },
      { name: "c.txt", content: transcript({ id: "C-3" }) },
    ]);
    await ingest(memoryDb(), source, new FakeLlm([analysis()]), {
      delayMs: 4500,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(waits).toEqual([4500, 4500]);
  });
});

describe("rate limit backoff", () => {
  const rateLimited = () => Object.assign(new Error("Too Many Requests"), { status: 429 });

  it("retries 429 errors with growing waits and then succeeds", async () => {
    const waits: number[] = [];
    let attempts = 0;
    const value = await withBackoff(
      async () => {
        attempts++;
        if (attempts < 4) throw rateLimited();
        return "ok";
      },
      { baseMs: 1000, sleep: async (ms) => void waits.push(ms) },
    );
    expect(value).toBe("ok");
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it("uses the retry delay the API asks for when it is longer", async () => {
    const waits: number[] = [];
    let attempts = 0;
    await withBackoff(
      async () => {
        if (attempts++ === 0) throw new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"23s"}]}}');
        return "ok";
      },
      { baseMs: 1000, sleep: async (ms) => void waits.push(ms) },
    );
    expect(waits).toEqual([23000]);
  });

  it("stops after the configured retries", async () => {
    let attempts = 0;
    await expect(
      withBackoff(
        async () => {
          attempts++;
          throw rateLimited();
        },
        { retries: 2, sleep: async () => {} },
      ),
    ).rejects.toThrow("Too Many Requests");
    expect(attempts).toBe(3);
  });

  it("does not retry other errors", async () => {
    let attempts = 0;
    await expect(
      withBackoff(
        async () => {
          attempts++;
          throw Object.assign(new Error("API key not valid"), { status: 400 });
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow("API key not valid");
    expect(attempts).toBe(1);
  });

  it("recognizes retryable errors", () => {
    expect(isRetryable(rateLimited())).toBe(true);
    expect(isRetryable(new Error("503 UNAVAILABLE: model overloaded"))).toBe(true);
    expect(isRetryable(new Error("invalid argument"))).toBe(false);
    expect(retryDelayHintMs(new Error("Please retry in 12.5s."))).toBe(12500);
  });
});
