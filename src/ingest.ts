import type { Db } from "./db";
import { analyzeTranscript } from "./llm/analyze";
import type { LlmProvider } from "./llm/provider";
import { realSleep } from "./llm/retry";
import { normalizeEmail } from "./purchases/normalize";
import type { TranscriptSource } from "./sources/types";
import { hashContent, parseTranscript } from "./transcripts/parse";

export interface IngestResult {
  /** Call ids analyzed for the first time in this run. */
  added: string[];
  /** Call ids whose file changed and were analyzed again. */
  updated: string[];
  skipped: number;
  failed: { file: string; reason: string }[];
}

export interface IngestOptions {
  /** Pause between model calls, for free-tier rate limits. */
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  now?: () => Date;
}

/**
 * Reads transcripts, analyzes the new ones and stores everything.
 * Idempotent by call id + file hash:
 *   - same call id, same hash  -> skipped, the model is not called
 *   - same call id, new hash   -> analyzed again, the row is replaced (never duplicated)
 * A call whose analysis fails is not stored, so the next run tries it again.
 */
export async function ingest(
  db: Db,
  source: TranscriptSource,
  llm: LlmProvider,
  options: IngestOptions = {},
): Promise<IngestResult> {
  const { delayMs = 0, sleep = realSleep, log = () => {}, now = () => new Date() } = options;
  const result: IngestResult = { added: [], updated: [], skipped: 0, failed: [] };

  const existing = db.prepare(
    `SELECT c.file_hash, a.call_id AS analyzed
     FROM calls c LEFT JOIN analyses a ON a.call_id = c.call_id WHERE c.call_id = ?`,
  );
  const insertRep = db.prepare("INSERT INTO reps (name) VALUES (?) ON CONFLICT(name) DO NOTHING");
  const repId = db.prepare("SELECT id FROM reps WHERE name = ?");
  const upsertCall = db.prepare(
    `INSERT INTO calls (call_id, file_name, file_hash, rep_id, call_date, prospect_name, prospect_email,
                        prospect_email_norm, recording_url, transcript, ingested_at)
     VALUES (@call_id, @file_name, @file_hash, @rep_id, @call_date, @prospect_name, @prospect_email,
             @prospect_email_norm, @recording_url, @transcript, @ingested_at)
     ON CONFLICT(call_id) DO UPDATE SET
       file_name = excluded.file_name, file_hash = excluded.file_hash, rep_id = excluded.rep_id,
       call_date = excluded.call_date, prospect_name = excluded.prospect_name,
       prospect_email = excluded.prospect_email, prospect_email_norm = excluded.prospect_email_norm,
       recording_url = excluded.recording_url, transcript = excluded.transcript,
       ingested_at = excluded.ingested_at`,
  );
  const upsertAnalysis = db.prepare(
    `INSERT INTO analyses (call_id, summary, outcome, verbal_close, main_objection, objection_details,
                           why_not_closed, next_steps, key_quotes, model, created_at)
     VALUES (@call_id, @summary, @outcome, @verbal_close, @main_objection, @objection_details,
             @why_not_closed, @next_steps, @key_quotes, @model, @created_at)
     ON CONFLICT(call_id) DO UPDATE SET
       summary = excluded.summary, outcome = excluded.outcome, verbal_close = excluded.verbal_close,
       main_objection = excluded.main_objection, objection_details = excluded.objection_details,
       why_not_closed = excluded.why_not_closed, next_steps = excluded.next_steps,
       key_quotes = excluded.key_quotes, model = excluded.model, created_at = excluded.created_at`,
  );

  const files = await source.list();
  const seenInRun = new Set<string>();
  let modelCalls = 0;

  for (const file of files) {
    try {
      const parsed = parseTranscript(file.content);
      const key = parsed.callId.toLowerCase();
      if (seenInRun.has(key)) {
        throw new Error(`Duplicate call id ${parsed.callId} in this run; file ignored`);
      }
      seenInRun.add(key);

      const hash = hashContent(file.content);
      const prev = existing.get(parsed.callId) as { file_hash: string; analyzed: string | null } | undefined;
      if (prev && prev.file_hash === hash && prev.analyzed) {
        result.skipped++;
        continue;
      }

      if (modelCalls > 0 && delayMs > 0) await sleep(delayMs);
      modelCalls++;
      const analysis = await analyzeTranscript(llm, parsed);

      const timestamp = now().toISOString();
      db.transaction(() => {
        insertRep.run(parsed.repName);
        const rep = repId.get(parsed.repName) as { id: number };
        upsertCall.run({
          call_id: parsed.callId,
          file_name: file.name,
          file_hash: hash,
          rep_id: rep.id,
          call_date: parsed.date,
          prospect_name: parsed.prospectName,
          prospect_email: parsed.prospectEmail,
          prospect_email_norm: normalizeEmail(parsed.prospectEmail),
          recording_url: parsed.recordingUrl,
          transcript: parsed.body,
          ingested_at: timestamp,
        });
        upsertAnalysis.run({
          call_id: parsed.callId,
          ...analysis,
          verbal_close: analysis.verbal_close ? 1 : 0,
          key_quotes: JSON.stringify(analysis.key_quotes),
          model: llm.model,
          created_at: timestamp,
        });
      })();

      (prev ? result.updated : result.added).push(parsed.callId);
      log(`${prev ? "re-analyzed" : "analyzed"} ${parsed.callId} (${file.name}): ${analysis.outcome}, objection ${analysis.main_objection}`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      result.failed.push({ file: file.name, reason });
      log(`FAILED ${file.name}: ${reason}`);
    }
  }

  return result;
}
