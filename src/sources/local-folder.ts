import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { TranscriptFile, TranscriptSource } from "./types";

/** Reads .txt transcripts from a local folder (the demo stand-in for Google Drive). */
export class LocalFolderSource implements TranscriptSource {
  readonly name = "local-folder";

  constructor(private readonly dir: string) {}

  async list(): Promise<TranscriptFile[]> {
    const entries = (await readdir(this.dir)).filter((f) => f.toLowerCase().endsWith(".txt")).sort();
    return Promise.all(
      entries.map(async (name) => ({
        name,
        content: await readFile(path.join(this.dir, name), "utf8"),
      })),
    );
  }
}
