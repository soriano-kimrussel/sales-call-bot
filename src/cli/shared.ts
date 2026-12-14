import { requireEnv, settings } from "../config";
import { AirtableClient } from "../purchases/airtable";

export function createAirtable(): AirtableClient {
  const { AIRTABLE_TOKEN, AIRTABLE_BASE_ID } = requireEnv("AIRTABLE_TOKEN", "AIRTABLE_BASE_ID");
  return new AirtableClient({
    token: AIRTABLE_TOKEN!,
    baseId: AIRTABLE_BASE_ID!,
    table: settings.airtableTable,
  });
}

/** Runs a CLI command and prints only the error message if it fails. */
export function run(main: () => Promise<void>): void {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
