import { realSleep, withBackoff } from "../llm/retry";
import { toPayment } from "./csv";
import type { Payment } from "./match";

/** Anything that can list payments. Airtable in production, a fake in tests. */
export interface PaymentsSource {
  listPayments(): Promise<Payment[]>;
}

export interface AirtableOptions {
  token: string;
  baseId: string;
  table: string;
}

class AirtableError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface ListResponse {
  records: { id: string; fields: Record<string, unknown> }[];
  offset?: string;
}

export class AirtableClient implements PaymentsSource {
  private readonly url: string;

  constructor(private readonly options: AirtableOptions) {
    this.url = `https://api.airtable.com/v0/${encodeURIComponent(options.baseId)}/${encodeURIComponent(options.table)}`;
  }

  private async request<T>(url: string, init: RequestInit = {}): Promise<T> {
    // Airtable allows 5 requests per second per base and answers 429 when exceeded.
    return withBackoff(
      async () => {
        const res = await fetch(url, {
          ...init,
          headers: {
            Authorization: `Bearer ${this.options.token}`,
            "Content-Type": "application/json",
          },
        });
        if (!res.ok) {
          // The body explains the problem (wrong table, missing scope) and contains no secrets.
          const body = (await res.text()).slice(0, 300);
          throw new AirtableError(res.status, `Airtable request failed (${res.status}): ${body}`);
        }
        return (await res.json()) as T;
      },
      { retries: 3, baseMs: 5000 },
    );
  }

  async listPayments(): Promise<Payment[]> {
    const payments: Payment[] = [];
    let offset: string | undefined;
    do {
      const query = new URLSearchParams({ pageSize: "100" });
      if (offset) query.set("offset", offset);
      const page = await this.request<ListResponse>(`${this.url}?${query}`);
      for (const record of page.records) payments.push(toPayment(record.id, record.fields));
      offset = page.offset;
    } while (offset);
    return payments;
  }

  /** Creates records in batches of 10 (the API maximum). Returns how many were created. */
  async createPayments(rows: Record<string, unknown>[]): Promise<number> {
    let created = 0;
    for (let i = 0; i < rows.length; i += 10) {
      const batch = rows.slice(i, i + 10);
      const res = await this.request<ListResponse>(this.url, {
        method: "POST",
        body: JSON.stringify({ records: batch.map((fields) => ({ fields })), typecast: true }),
      });
      created += res.records.length;
      await realSleep(250);
    }
    return created;
  }
}
