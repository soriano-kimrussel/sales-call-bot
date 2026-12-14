import type { TranscriptFile, TranscriptSource } from "./types";

export interface GoogleDriveSourceOptions {
  /** Drive folder where Google Meet saves recordings and transcripts. */
  folderId: string;
  /** Path to a service-account key file, or OAuth credentials of a Workspace user. */
  credentialsPath: string;
}

/**
 * NOT IMPLEMENTED in the demo. The demo uses LocalFolderSource, and the
 * ./transcripts folder simulates Meet transcripts saved to Drive.
 *
 * TODO: real implementation
 *
 * 1. Auth: use the `googleapis` package with a service account that has
 *    read access to the Meet recordings folder (scope `drive.readonly`), or
 *    OAuth for a Workspace user. Keep the key path in .env.
 *
 * 2. List new files: `drive.files.list` with
 *      q = "'<folderId>' in parents and trashed = false and modifiedTime > '<last sync>'"
 *    Meet saves the transcript as a Google Doc ("<meeting> - Transcript") and
 *    the recording as an .mp4, both in the organizer's "Meet Recordings" folder.
 *    Store the last sync time (or use `drive.changes.list` with a page token)
 *    so each run only fetches new files.
 *
 * 3. Transcript exists: `drive.files.export` with mimeType "text/plain" to get
 *    the Doc as text.
 *
 * 4. No transcript, only a recording: download the .mp4 with
 *    `drive.files.get({ alt: "media" })`, extract audio (ffmpeg), and transcribe
 *    it with a speech-to-text model that supports speaker labels (for example
 *    Gemini audio input, Google Cloud Speech-to-Text or Whisper). Save the text
 *    next to the recording so it is transcribed only once.
 *
 * 5. Build the header this app expects (see src/transcripts/parse.ts):
 *    - Call ID: the Drive file id (stable, so ingest stays idempotent)
 *    - Date: file createdTime, converted to the report timezone
 *    - Rep / Prospect / Prospect Email: from the Calendar event behind the
 *      meeting (`calendar.events.list` by conference id): organizer = rep,
 *      external attendee = prospect
 *    - Recording: the file's `webViewLink`
 *
 * 6. Return the same TranscriptFile[] shape as LocalFolderSource. Nothing else
 *    in the app needs to change: ingest only knows the TranscriptSource interface.
 */
export class GoogleDriveSource implements TranscriptSource {
  readonly name = "google-drive";

  constructor(private readonly options: GoogleDriveSourceOptions) {}

  async list(): Promise<TranscriptFile[]> {
    throw new Error(
      `GoogleDriveSource is a stub (folder ${this.options.folderId}). ` +
        "Use LocalFolderSource for the demo; see the TODO in src/sources/google-drive.ts.",
    );
  }
}
