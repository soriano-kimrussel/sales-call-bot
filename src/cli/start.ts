import cron from "node-cron";
import { createBot } from "../bot/app";
import { requireEnv, settings } from "../config";
import { todayInTz, weekRange } from "../dates";
import { openDb } from "../db";
import { createLlm } from "../llm";
import { checkPurchases, formatCheckResult } from "../purchases/check";
import { postWeeklyReport } from "../report/post";
import { createAirtable, run } from "./shared";

// Usage: npm start
// Runs the Slack bot (Socket Mode), the weekly report and the periodic purchase check.
run(async () => {
  const { SLACK_BOT_TOKEN, SLACK_APP_TOKEN, SLACK_REPORT_CHANNEL } = requireEnv(
    "SLACK_BOT_TOKEN",
    "SLACK_APP_TOKEN",
    "SLACK_REPORT_CHANNEL",
  );
  for (const [name, expr] of [
    ["REPORT_CRON", settings.reportCron],
    ["PURCHASE_CHECK_CRON", settings.purchaseCheckCron],
  ] as const) {
    if (!cron.validate(expr)) throw new Error(`${name} in .env is not a valid cron expression`);
  }

  const db = openDb(settings.dbPath);
  // In chat, fail fast on rate limits instead of making people wait minutes.
  const llm = createLlm({ retries: 2, baseMs: 2000, maxMs: 15_000 });
  const app = createBot({ botToken: SLACK_BOT_TOKEN!, appToken: SLACK_APP_TOKEN!, db, llm });

  const refreshPurchases = async (): Promise<void> => {
    if (!settings.airtableConfigured) return;
    const result = await checkPurchases(db, createAirtable());
    if (result.changed.some((c) => c.from !== null)) console.log(formatCheckResult(result));
  };
  const logFailure = (what: string) => (err: unknown) =>
    console.error(`${what} failed:`, err instanceof Error ? err.message : String(err));

  cron.schedule(
    settings.reportCron,
    () => {
      void (async () => {
        await refreshPurchases();
        await postWeeklyReport(db, app.client, SLACK_REPORT_CHANNEL!, weekRange(todayInTz(settings.timezone)));
        console.log("Weekly report posted.");
      })().catch(logFailure("Weekly report"));
    },
    { timezone: settings.timezone },
  );

  cron.schedule(settings.purchaseCheckCron, () => {
    void refreshPurchases().catch(logFailure("Purchase check"));
  });

  await app.start();
  console.log(
    `Bot is running (Socket Mode) with ${settings.aiProvider} (${llm.model}). Weekly report: "${settings.reportCron}" in ${settings.timezone}. ` +
      "Press Ctrl+C to stop.",
  );
  await refreshPurchases().catch(logFailure("Purchase check"));
});
