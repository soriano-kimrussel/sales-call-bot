import { WebClient } from "@slack/web-api";
import { postCallCards } from "../bot/threads";
import { requireEnv, settings } from "../config";
import { openDb } from "../db";
import { ingest } from "../ingest";
import { createLlm } from "../llm";
import { checkPurchases, formatCheckResult } from "../purchases/check";
import { LocalFolderSource } from "../sources/local-folder";
import { createAirtable, run } from "./shared";

// Usage: npm run ingest            analyze new transcripts, then check purchases
//        npm run ingest -- --post  also post each new call to the Slack report channel
run(async () => {
  const post = process.argv.includes("--post");
  const db = openDb(settings.dbPath);
  const llm = createLlm();
  const source = new LocalFolderSource(settings.transcriptsDir);

  console.log(`Ingesting from ${settings.transcriptsDir} with ${settings.aiProvider} (${llm.model})...`);
  const result = await ingest(db, source, llm, {
    delayMs: settings.ingestDelayMs,
    log: (line) => console.log(`  ${line}`),
  });
  console.log(
    `Ingest done: ${result.added.length} new, ${result.updated.length} re-analyzed, ` +
      `${result.skipped} skipped (already processed), ${result.failed.length} failed.`,
  );

  if (settings.airtableConfigured) {
    console.log(formatCheckResult(await checkPurchases(db, createAirtable())));
  } else {
    console.warn("Airtable is not configured in .env: purchase check skipped, no deal is marked closed.");
  }

  if (post && result.added.length > 0) {
    const { SLACK_BOT_TOKEN, SLACK_REPORT_CHANNEL } = requireEnv("SLACK_BOT_TOKEN", "SLACK_REPORT_CHANNEL");
    const posted = await postCallCards(db, new WebClient(SLACK_BOT_TOKEN), SLACK_REPORT_CHANNEL!, result.added);
    console.log(`Posted ${posted} new calls to Slack.`);
  }

  db.close();
  if (result.failed.length > 0) process.exitCode = 1;
});
