export interface TranscriptFile {
  /** File name or remote id, used in logs. */
  name: string;
  /** Full text: header + conversation. */
  content: string;
}

/** Where transcripts come from. Ingest only depends on this interface. */
export interface TranscriptSource {
  readonly name: string;
  list(): Promise<TranscriptFile[]>;
}
