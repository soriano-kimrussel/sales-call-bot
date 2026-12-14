import { WebClient } from "@slack/web-api";
import { requireEnv, settings } from "../config";
import { isIsoDate, todayInTz, weekRange } from "../dates";
import { openDb } from "../db";
import { checkPurchases } from "../purchases/check";
import { formatWeeklyReport } from "../report/format";
import { postWeeklyReport } from "../report/post";
import { buildWeeklyReport } from "../report/weekly";
import { createAirtable, run } from "./shared";

// Usage: npm run report:now                          post this week's report to Slack
//        npm run report:now -- --week-of=2026-12-01  report for the week containing that date
//        npm run report:now -- --dry-run             print the report instead of posting it
run(async () => {
  const weekOf = process.argv.find((a) => a.startsWith("--week-of="))?.split("=")[1];
  if (weekOf !== undefined && !isIsoDate(weekOf)) throw new Error("--week-of must be a date like 2026-12-01");
  const dryRun = process.argv.includes("--dry-run");

  const db = openDb(settings.dbPath);
  const range = weekRange(weekOf ?? todayInTz(settings.timezone));

  // Refresh payment status first so the numbers match Airtable right now.
  if (settings.airtableConfigured) await checkPurchases(db, createAirtable());
  else console.warn("Airtable is not configured in .env: no deal is counted as closed.");

  if (dryRun) {
    console.log(formatWeeklyReport(buildWeeklyReport(db, range)));
  } else {
    const { SLACK_BOT_TOKEN, SLACK_REPORT_CHANNEL } = requireEnv("SLACK_BOT_TOKEN", "SLACK_REPORT_CHANNEL");
    await postWeeklyReport(db, new WebClient(SLACK_BOT_TOKEN), SLACK_REPORT_CHANNEL!, range);
    console.log(`Weekly report for ${range.from} to ${range.to} posted to Slack.`);
  }
  db.close();
});
