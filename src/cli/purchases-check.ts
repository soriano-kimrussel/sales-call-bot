import { settings } from "../config";
import { openDb } from "../db";
import { checkPurchases, formatCheckResult } from "../purchases/check";
import { createAirtable, run } from "./shared";

// Usage: npm run purchases:check
run(async () => {
  const db = openDb(settings.dbPath);
  console.log(formatCheckResult(await checkPurchases(db, createAirtable())));
  db.close();
});
