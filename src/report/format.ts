import { formatRange } from "../dates";
import { escapeSlack, plural } from "../slack-format";
import { formatRate, type ReportRow, type WeeklyReport } from "./weekly";

function line(row: ReportRow, label: string): string {
  const notes: string[] = [];
  if (row.verbalNoPayment > 0) notes.push(`${row.verbalNoPayment} verbal close, payment not found`);
  if (row.needsReview > 0) notes.push(`${row.needsReview} possible payment, needs review`);
  return (
    `${label}: ${plural(row.totalCalls, "call")}, ${row.closed} closed, ` +
    `close rate ${formatRate(row.closeRate)}` +
    (notes.length ? `  _(${notes.join("; ")})_` : "")
  );
}

/** Slack message text for the weekly report. */
export function formatWeeklyReport(report: WeeklyReport): string {
  const lines = [`*Weekly sales call report* (${formatRange(report.range)})`, ""];
  if (report.reps.length === 0) {
    lines.push("No calls have been ingested yet.");
  } else {
    for (const rep of report.reps) lines.push(`• ${line(rep, `*${escapeSlack(rep.name)}*`)}`);
    lines.push("", line(report.team, "*Team total*"));
  }
  lines.push("", "_Closed = a purchase was found in Airtable for the prospect's email._");
  return lines.join("\n");
}
