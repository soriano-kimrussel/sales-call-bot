import { isIsoDate } from "../dates";
import type { Payment } from "./match";

/** Minimal CSV parser: handles quoted fields, escaped quotes and CRLF. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);

  const [header, ...data] = rows;
  if (!header) return [];
  return data.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** Accepts 4800, "4800", "$4,800.00". */
export function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[^0-9.-]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Accepts YYYY-MM-DD (optionally with a time) and M/D/YYYY. */
export function parsePurchaseDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(v);
  if (iso && isIsoDate(iso[1]!)) return iso[1]!;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (us) {
    const date = `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
    if (isIsoDate(date)) return date;
  }
  return null;
}

export const PAYMENT_FIELDS = {
  name: "Customer Name",
  email: "Email",
  amount: "Amount",
  date: "Purchase Date",
  product: "Product",
} as const;

/** Maps one Airtable record (or CSV row) to a Payment. */
export function toPayment(recordId: string, fields: Record<string, unknown>): Payment {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
  return {
    recordId,
    customerName: text(fields[PAYMENT_FIELDS.name]),
    email: text(fields[PAYMENT_FIELDS.email]),
    amount: parseAmount(fields[PAYMENT_FIELDS.amount]),
    purchaseDate: parsePurchaseDate(fields[PAYMENT_FIELDS.date]),
    product: text(fields[PAYMENT_FIELDS.product]),
  };
}

/** Used by tests and the seed command: CSV rows as payments with fake record ids. */
export function csvToPayments(csvText: string): Payment[] {
  return parseCsv(csvText).map((row, i) => toPayment(`csv-row-${i + 1}`, row));
}
