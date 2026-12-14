import { createHash } from "node:crypto";
import { isIsoDate } from "../dates";

export interface ParsedTranscript {
  callId: string;
  date: string;
  repName: string;
  prospectName: string;
  prospectEmail: string;
  recordingUrl: string;
  /** The conversation, without the header. */
  body: string;
}

const HEADER_KEYS: Record<string, keyof Omit<ParsedTranscript, "body">> = {
  "call id": "callId",
  date: "date",
  rep: "repName",
  "rep name": "repName",
  prospect: "prospectName",
  "prospect name": "prospectName",
  "prospect email": "prospectEmail",
  recording: "recordingUrl",
  "recording link": "recordingUrl",
};

/**
 * Transcript files start with "Key: value" header lines, then a line with
 * "---", then the conversation. Throws with a clear message if a field is missing.
 */
export function parseTranscript(content: string): ParsedTranscript {
  const text = content.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  const sep = lines.findIndex((l) => l.trim() === "---");
  if (sep === -1) throw new Error('No "---" line between header and conversation');

  const fields: Partial<Record<keyof ParsedTranscript, string>> = {};
  for (const line of lines.slice(0, sep)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = HEADER_KEYS[line.slice(0, idx).trim().toLowerCase()];
    if (!key) continue;
    const raw = line.slice(idx + 1);
    // The email keeps its original case and stray spaces (minus the one space
    // after the colon) on purpose: normalization happens in the purchase check.
    fields[key] = key === "prospectEmail" ? raw.replace(/^ /, "") : raw.trim();
  }

  const required: (keyof Omit<ParsedTranscript, "body">)[] = [
    "callId",
    "date",
    "repName",
    "prospectName",
    "prospectEmail",
    "recordingUrl",
  ];
  const missing = required.filter((k) => !fields[k] || fields[k]!.trim() === "");
  if (missing.length > 0) throw new Error(`Header is missing: ${missing.join(", ")}`);
  if (!isIsoDate(fields.date!)) throw new Error(`Date must be YYYY-MM-DD, got "${fields.date}"`);

  const body = lines.slice(sep + 1).join("\n").trim();
  if (body === "") throw new Error("Conversation is empty");

  return {
    callId: fields.callId!,
    date: fields.date!,
    repName: fields.repName!,
    prospectName: fields.prospectName!,
    prospectEmail: fields.prospectEmail!,
    recordingUrl: fields.recordingUrl!,
    body,
  };
}

export function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}
