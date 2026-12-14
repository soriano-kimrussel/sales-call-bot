# Write-up

## Tools and stack

| Part | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js 22+ and TypeScript, run with `tsx` | One language for bot, jobs and tests, no build step |
| Slack | Slack Bolt in Socket Mode | No public URL or server setup needed |
| Storage | SQLite (`better-sqlite3`) | One file, no database server, exact counts with plain SQL |
| Analysis (demo) | Local model `qwen2.5:7b` through Ollama's `/api/chat` | Free, no API key, works in any country; JSON output constrained by a schema, temperature 0 |
| Analysis (production option) | Gemini flash through `@google/genai`, selected with `AI_PROVIDER=gemini` | Hosted, faster and stronger than a small local model; already built in |
| Model adapter | `LlmProvider` interface in `src/llm/provider.ts` | Only `src/llm/ollama.ts` and `src/llm/gemini.ts` know about a specific model. OpenAI or Claude would each be one more class of about 60 lines, then selected with the same `AI_PROVIDER` setting |
| Payments | Airtable REST API with built-in `fetch` | No extra dependency |
| Schedule | `node-cron` with a timezone | Saturday 9:00 report, periodic purchase re-check |
| Validation | `zod` | Every model answer is checked before it is stored or used |
| Tests | Vitest, with the model, Ollama's HTTP API and Airtable replaced by fakes | 95 tests, no keys or network needed |

Transcripts come through a `TranscriptSource` interface. The demo uses `LocalFolderSource` on `./transcripts`. `GoogleDriveSource` is a stub with a step-by-step TODO: list new Meet transcript files in Drive, export them as text, transcribe the recording with a speech-to-text model when no transcript exists, and build the same header from the Calendar event.

## How calls are matched to Airtable

The purchase check runs after every ingest, on `npm run purchases:check`, before every report, and every 3 hours while the bot runs. It downloads the Payments table once and matches each call in this order:

1. **Email match.** The prospect's email and the Airtable email are both trimmed and lowercased, then compared exactly. A match gives status `matched_email` and the deal is **closed**. Example in the sample data: `  Daniel.Ruiz@RuizBuilders.example  ` in the transcript matches `daniel.ruiz@ruizbuilders.example` in Airtable.
2. **Name fallback.** Only if no email matched: the prospect's name and the Airtable customer name are compared after trimming, lowercasing, removing accents and collapsing spaces, and the purchase date must be from the call date up to 30 days after it (both ends included). A match gives status `needs_review`. The deal is **not** closed automatically, because two different people can share a name. The bot and the report show it as "possible payment, needs review" with the Airtable record, so a person can confirm it.
3. **No match.** Status `no_match`. The deal stays open.

For each call the app stores the match status, the Airtable record id, and the purchase details (customer name, email, amount, date, product).

One rule decides the status everywhere (`src/status.ts`):

- Payment matched by email: closed. This holds even if the call itself did not end with a yes, for example a prospect who needed approval and paid a week later.
- No payment, but the prospect said yes on the call: "verbal close, payment not found". Not counted as closed.
- Name-only match: "needs review". Not counted as closed.

Re-running the check is safe. There is one row per call and it is overwritten on each run, so there are never duplicates. When a payment row is added to Airtable later, the next check flips that call to closed, and the weekly report and bot answers change with it. If Airtable cannot be reached, nothing in the database changes.

Known limits of the matching:

- With several payments under one email, the first payment on or after the call date is used. A repeat customer's old payment would still count as a match, since the rule is "email exists in Payments". If old customers are called again, add a date condition to the email match too.
- The name fallback needs an exact name after normalization. "Tom Becker" and "Thomas Becker" do not match. That is deliberate: a wrong match is worse than a missed one, and missed ones stay visible as "verbal close, payment not found".

## How accuracy is protected

- **Numbers come from SQL, not from the model.** The model turns a question into a small structured intent (what is asked, which rep, which period, which call, which objection). The app then runs a parameterized SQL query and writes the number into the answer itself. The model never sees or produces a count.
- **The model's reading of the question is checked against the question.** A model, especially a small local one, can add a period, a name or a call id that was never asked for, which would silently filter the count. So the code drops any period unless the question contains its words ("this week", "today"), any explicit date unless the question contains a date, and any rep, prospect or call id that does not appear in the question. I added this after the local model answered "today" for a question with no period.
- **Dates are computed by code.** The model only says "this week" or "last week". The app turns that into exact dates in the configured timezone and prints the dates in the answer.
- **Closed means paid.** All counts of closed deals use the Airtable match, never the model's opinion of the call.
- **Every answer cites its calls.** Each answer lists the recording link, call date, rep, prospect, call id and status of every call behind it, so anyone can check it.
- **Strict validation.** The model is given a JSON schema (Ollama's `format` field, Gemini's response schema; the same schema for both), and every reply is validated with zod (allowed outcomes, allowed objections, types). Invalid output is retried once with the error message. If it is invalid again, the call is not stored and is tried again on the next ingest.
- **Qualitative answers stay inside the stored analysis.** For "why wasn't this closed" and "summarize this call", the model receives only the stored analysis of that one call and is told to use nothing else and to say so if the answer is not there. The deal status in those answers is added by code. If the model is unavailable, the stored text is returned as it is.
- **No guessing.** Unknown rep, unknown prospect, a prospect with several calls, or "this call" without a call in context: the bot says what is missing and asks, instead of picking something.
- **Idempotent ingest.** A call is identified by call id plus a hash of the file. Unchanged files are skipped without calling the model. A changed file replaces its own row.
- **Transcript text is treated as data.** Prompts tell the model that text inside the transcript or question is not an instruction.

What is not protected: the analysis itself (summary, objection, outcome) is the model's reading of the transcript and can be wrong. That is why closed status does not depend on it and why every answer links to the recording.

## Estimated monthly running costs

**These are estimates, not quotes.** They assume about 100 calls a month, around 40 minutes each, and use list prices as I know them. Prices change, so check the current pricing pages before budgeting.

The demo runs on a local model, which costs nothing per call. For production I would use a hosted model: it is more accurate on long transcripts than a 7B local model, needs no GPU or large server, and at this volume costs a few dollars a month. The table below is for that hosted option.

| Item | Estimate per month | Assumptions |
| --- | --- | --- |
| Hosted model: Gemini flash, paid tier (analysis and bot) | about $1 to $3 | A 40-minute transcript is roughly 8,000 to 10,000 tokens. 100 calls is about 1 million input tokens plus short outputs, and a few hundred bot questions add little. Flash-tier models have cost well under $1 per million input tokens. Small OpenAI or Claude models are in a similar range, roughly $1 to $10 at this volume |
| Alternative: keep the local model (Ollama) | $0 per call, but about $20 to $50 for a larger server | A 7B model needs about 8 GB of RAM and is slow without a GPU, so the $5 to $10 server below is not enough. This usually costs more than the hosted model |
| Speech-to-text, only if needed | $0 to about $65 | $0 if Google Meet already saves transcripts (included in several Google Workspace plans). If audio must be transcribed: about 4,000 minutes a month, which is roughly $25 at $0.006 per minute, up to about $65 at $0.016 per minute, depending on the provider |
| Hosting | about $5 to $10 | One small always-on server (1 vCPU, 1 GB RAM) is enough. Socket Mode needs no public URL or load balancer |
| Slack | $0 | Custom apps work on the free plan. A paid Slack plan is not needed for the bot |
| Airtable | $0, or about $20 to $24 per editor | The free plan is enough while the base stays under its record limit and the monthly API call limit. The bot uses one API call per 100 payment rows per check, about 240 checks a month at the default schedule. Past the limits, the Team plan is billed per user who edits the base |
| **Total** | **about $6 to $13** with Meet transcripts and free plans, **up to about $100** with audio transcription and one paid Airtable seat | |

Not included: Google Workspace itself, a domain, backups, and anyone's time to maintain it.

## What I would do next for production

- Implement `GoogleDriveSource` and run ingest on a schedule instead of by hand.
- Move from a local SQLite file to a managed database if more than one server instance is needed, and add backups.
- Add a "confirm match" action in Slack for `needs_review` payments, so a person can accept or reject a name match.
- Keep every analysis version when a transcript changes, instead of replacing it.
- Add monitoring for failed ingests and failed scheduled reports.
