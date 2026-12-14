import { statusOf, type CallRecord } from "./calls";
import { STATUS_LABELS } from "./status";

/** Escapes the three characters Slack treats specially in message text. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Whole dollars when possible: 4800 -> "$4,800". */
export function formatMoney(amount: number | null): string {
  if (amount === null) return "amount not recorded";
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

/** One line that identifies a call: recording link, date, rep, prospect, status. */
export function citation(call: CallRecord): string {
  const link = /^https?:\/\/\S+$/.test(call.recording_url)
    ? `<${call.recording_url}|Recording>`
    : "Recording link missing";
  return (
    `• ${link} · ${call.call_date} · rep ${escapeSlack(call.rep_name)} · ` +
    `prospect ${escapeSlack(call.prospect_name)} · ${call.call_id} · _${STATUS_LABELS[statusOf(call)]}_`
  );
}

export const MAX_CITATIONS = 25;

export function citations(calls: CallRecord[], heading = "Calls behind this answer:"): string {
  if (calls.length === 0) return "";
  const shown = calls.slice(0, MAX_CITATIONS).map(citation);
  const more = calls.length > MAX_CITATIONS ? [`…and ${calls.length - MAX_CITATIONS} more.`] : [];
  return [`*${heading}*`, ...shown, ...more].join("\n");
}
