import { readFile } from "node:fs/promises";
import { PAYMENT_FIELDS, parseAmount, parseCsv, parsePurchaseDate } from "../purchases/csv";
import { normalizeEmail } from "../purchases/normalize";
import { createAirtable, run } from "./shared";

const CSV_PATH = "./seed/airtable_payments.csv";

// Usage: npm run airtable:seed
// Uploads seed/airtable_payments.csv to the Airtable Payments table.
// Rows already in the table (same email + purchase date + product) are skipped.
run(async () => {
  const airtable = createAirtable();
  const rows = parseCsv(await readFile(CSV_PATH, "utf8"));

  const key = (email: string, date: string | null, product: string) =>
    `${normalizeEmail(email)}|${date ?? ""}|${product.trim().toLowerCase()}`;
  const existing = new Set(
    (await airtable.listPayments()).map((p) => key(p.email, p.purchaseDate, p.product)),
  );

  const toCreate = rows
    .filter(
      (r) =>
        !existing.has(
          key(r[PAYMENT_FIELDS.email] ?? "", parsePurchaseDate(r[PAYMENT_FIELDS.date]), r[PAYMENT_FIELDS.product] ?? ""),
        ),
    )
    .map((r) => ({
      [PAYMENT_FIELDS.name]: r[PAYMENT_FIELDS.name] ?? "",
      [PAYMENT_FIELDS.email]: r[PAYMENT_FIELDS.email] ?? "",
      [PAYMENT_FIELDS.amount]: parseAmount(r[PAYMENT_FIELDS.amount]),
      [PAYMENT_FIELDS.date]: parsePurchaseDate(r[PAYMENT_FIELDS.date]),
      [PAYMENT_FIELDS.product]: r[PAYMENT_FIELDS.product] ?? "",
    }));

  const created = await airtable.createPayments(toCreate);
  console.log(`Airtable seed: ${created} rows created, ${rows.length - toCreate.length} already there.`);
});
