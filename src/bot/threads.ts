import type { WebClient } from "@slack/web-api";
import { getCallById, statusOf } from "../calls";
import type { Db } from "../db";
import { citation, escapeSlack } from "../slack-format";
import { STATUS_LABELS } from "../status";

/** Remembers which call a Slack thread (or a DM conversation) is about. */
export function rememberCall(db: Db, channel: string, threadKey: string, callId: string): void {
  db.prepare(
    `INSERT INTO thread_calls (channel, thread_key, call_id, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(channel, thread_key) DO UPDATE SET call_id = excluded.call_id, updated_at = excluded.updated_at`,
  ).run(channel, threadKey, callId, new Date().toISOString());
}

export function recallCall(db: Db, channel: string, threadKey: string): string | null {
  const row = db
    .prepare("SELECT call_id FROM thread_calls WHERE channel = ? AND thread_key = ?")
    .get(channel, threadKey) as { call_id: string } | undefined;
  return row?.call_id ?? null;
}

/**
 * Posts one message per call to a channel. Replying in the thread under such a
 * message (with an @mention) lets people ask about "this call".
 */
export async function postCallCards(
  db: Db,
  client: WebClient,
  channel: string,
  callIds: string[],
): Promise<number> {
  let posted = 0;
  for (const callId of callIds) {
    const call = getCallById(db, callId);
    if (!call) continue;
    const text =
      `*New call analyzed:* ${escapeSlack(call.prospect_name)} with ${escapeSlack(call.rep_name)}\n` +
      `${escapeSlack(call.summary ?? "")}\n` +
      `*Status:* ${STATUS_LABELS[statusOf(call)]} · *Main objection:* ${call.main_objection ?? "unknown"}\n` +
      `${citation(call)}\n` +
      "_Reply in this thread and mention me to ask about this call._";
    const res = await client.chat.postMessage({ channel, text, unfurl_links: false, unfurl_media: false });
    if (res.ts) {
      rememberCall(db, channel, res.ts, call.call_id);
      posted++;
    }
  }
  return posted;
}
