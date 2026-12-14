import type { WebClient } from "@slack/web-api";
import { listCalls } from "../calls";
import type { DateRange } from "../dates";
import type { Db } from "../db";
import { citations } from "../slack-format";
import { formatWeeklyReport } from "./format";
import { buildWeeklyReport } from "./weekly";

/** Posts the report, then lists the calls behind the numbers in its thread. */
export async function postWeeklyReport(
  db: Db,
  client: WebClient,
  channel: string,
  range: DateRange,
): Promise<void> {
  const report = buildWeeklyReport(db, range);
  const posted = await client.chat.postMessage({
    channel,
    text: formatWeeklyReport(report),
    unfurl_links: false,
    unfurl_media: false,
  });

  const calls = listCalls(db, { range });
  if (calls.length > 0 && posted.ts) {
    await client.chat.postMessage({
      channel,
      thread_ts: posted.ts,
      text: citations(calls, "Calls counted in this report:"),
      unfurl_links: false,
      unfurl_media: false,
    });
  }
}
