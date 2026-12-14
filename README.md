# Sales Call Bot

A Slack bot that reads sales call transcripts, analyzes each call with an AI model, posts a weekly report per sales rep, answers questions in plain English, and checks Airtable to see which deals were actually paid.

This is a working demo. It uses only free tools: Slack (Socket Mode, no public URL), a local AI model run by Ollama, the Airtable free plan and a local SQLite file.

The demo runs on a local model (`qwen2.5:7b` through [Ollama](https://ollama.com)), so it needs no AI API key and works in any country. The model sits behind a small adapter. Setting `AI_PROVIDER=gemini` in `.env` switches to Google's hosted Gemini, which is already built in. OpenAI or Claude would each need one more adapter class (see [Switching the AI model](#switching-the-ai-model)).

## What it does

| Phase | What happens |
| --- | --- |
| 1. Ingest and report | `npm run ingest` reads new transcripts from `./transcripts`, sends each one to the AI model, validates the answer and stores it in SQLite. Every Saturday at 9:00 the bot posts calls, closed deals and close rate per rep, plus team totals. |
| 2. Question bot | Mention the bot or send it a DM. The AI model only works out what is being asked. Counts and filters are done in SQL, so numbers are exact. Every answer lists the calls behind it with the recording link, date, rep and prospect. |
| 3. Purchase check | Each call's prospect is looked up in the Airtable Payments table. A deal counts as **closed only when Airtable shows a payment**. A "yes" on the call without a payment is shown as "verbal close, payment not found". |

Deal statuses used everywhere (report and bot):

| Status | Meaning |
| --- | --- |
| closed | A payment with the prospect's email exists in Airtable |
| possible payment, needs review | No email match, but a payment under the same name within 30 days after the call. Not counted as closed |
| verbal close, payment not found | The prospect said yes on the call, Airtable has no payment |
| not closed | The call did not end in a sale and there is no payment |
| unclear | The transcript shows no decision and there is no payment |

## Setup

You need Node.js 22 or newer.

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create your settings file:
   ```bash
   cp .env.example .env
   ```
   On Windows PowerShell: `Copy-Item .env.example .env`
3. Slack: follow [SETUP_SLACK.md](SETUP_SLACK.md). It gives you `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN` and `SLACK_REPORT_CHANNEL`.
4. AI model (Ollama, local):
   1. Install Ollama from https://ollama.com/download and start it.
   2. Download the model once (about 4.7 GB; a machine with 8 GB of RAM or more is recommended):
      ```bash
      ollama pull qwen2.5:7b
      ```
   3. Nothing else is needed: `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://localhost:11434` and `OLLAMA_MODEL=qwen2.5:7b` are the defaults.
5. Airtable:
   1. Create a base with a table called `Payments` and these fields: `Customer Name` (text), `Email` (email or text), `Amount` (number or currency), `Purchase Date` (date), `Product` (text). The quickest way is to import `seed/airtable_payments.csv` as a new table and rename it to `Payments`.
   2. Create a personal access token at https://airtable.com/create/tokens with the scopes `data.records:read` and `data.records:write`, and give it access to this base. Put it in `AIRTABLE_TOKEN`.
   3. Open the base in the browser. The part of the URL that starts with `app` is the base ID. Put it in `AIRTABLE_BASE_ID`.
   4. If you created the table by hand, run `npm run airtable:seed` to upload the sample payments.

Keys live only in `.env`, which is ignored by git. The app never prints them.

## Commands

| Command | What it does |
| --- | --- |
| `npm run ingest` | Analyze new transcripts, then run the purchase check. Calls already processed are skipped |
| `npm run ingest -- --post` | Same, and post each new call to the Slack report channel, so people can reply in its thread |
| `npm run purchases:check` | Look up every call in Airtable again. Safe to run as often as you like |
| `npm run report:now` | Post this week's report to Slack now |
| `npm run report:now -- --week-of=2026-12-01` | Post the report for the week that contains that date |
| `npm run report:now -- --dry-run` | Print the report in the terminal instead of posting it |
| `npm start` | Run the bot: answers questions, posts the Saturday report, re-checks Airtable every 3 hours |
| `npm run airtable:seed` | Upload `seed/airtable_payments.csv` to Airtable, skipping rows already there |
| `npm run data:generate` | Recreate the sample transcripts and CSV with dates relative to today |
| `npm test` | Run the tests (no keys or network needed) |
| `npm run typecheck` | TypeScript check |

## Run the demo

```bash
npm install
npm test
npm run airtable:seed        # skip if you imported the CSV in Airtable
ollama pull qwen2.5:7b       # once
npm run ingest -- --post     # 20 calls on the local model; about 12 minutes without a GPU, much faster with one
npm run report:now
npm start
```

Then ask the bot in Slack. [DEMO_SCRIPT.md](DEMO_SCRIPT.md) has the exact steps and questions for a recording.

If you run the demo in a later week than the one the data was generated in, "this week" will be empty. Refresh the dates first:

```bash
npm run data:generate
```

Then delete the `data` folder, re-import the CSV in Airtable (delete the old rows first) and run ingest again.

## Sample data

- `transcripts/`: 20 fictional calls over 3 weeks from 6 reps. Each file starts with a header (call id, date, rep, prospect, prospect email, recording link), then `---`, then the conversation. This folder stands in for Google Meet transcripts saved to Google Drive.
- `seed/airtable_payments.csv`: 11 payments. 7 match a call by email, 2 match only by name (paid from a different address), 2 belong to customers with no call.
- Call `C-1006` has the email written as `  Daniel.Ruiz@RuizBuilders.example  ` to show normalization.
- Call `C-1004` (Tom Becker) is a verbal close with no payment. The demo adds his payment in Airtable to show the deal flip to closed.

All people, companies, emails and links are made up. The model's wording of summaries can differ between models. The counts cannot, because they come from SQL.

## Configuration

All settings are in `.env`; see `.env.example` for the full list. The ones you may want to change:

| Setting | Default | Meaning |
| --- | --- | --- |
| `REPORT_TIMEZONE` | `America/New_York` | Timezone for "today", "this week" and the report time |
| `REPORT_CRON` | `0 9 * * 6` | When the weekly report is posted (Saturday 9:00) |
| `PURCHASE_CHECK_CRON` | `0 */3 * * *` | How often the running bot re-checks Airtable |
| `AI_PROVIDER` | `ollama` | `ollama` (local model) or `gemini` (hosted) |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where Ollama listens |
| `OLLAMA_MODEL` | `qwen2.5:7b` | Any model you have pulled in Ollama |
| `GEMINI_API_KEY` | empty | Only required when `AI_PROVIDER=gemini` |
| `GEMINI_DELAY_MS` | `4500` | Pause between transcripts during ingest for Gemini free-tier rate limits. Not used with Ollama |

A week runs Monday to Sunday. The Saturday report covers Monday up to the moment it is posted.

## Switching the AI model

Everything the app needs from a model is in one interface, `LlmProvider` in `src/llm/provider.ts`. Both providers get the same prompts and the same JSON schema, and their output passes the same zod validation with one retry.

| Provider | How to use it | Notes |
| --- | --- | --- |
| Ollama (default) | `AI_PROVIDER=ollama` | Local and free. Temperature 0. No rate limits, so ingest does not pause between calls |
| Gemini | `AI_PROVIDER=gemini` and `GEMINI_API_KEY=...` | Hosted. Create a key at https://aistudio.google.com/apikey. `GEMINI_MODEL` defaults to `gemini-3.8-flash`. Rate limits are handled with backoff |
| OpenAI, Claude | Not built in | Add one class that implements `LlmProvider` (about 60 lines, like `src/llm/ollama.ts`), add its name to `AI_PROVIDERS` in `src/config.ts` and a case in `src/llm/index.ts`. After that it is also selected with `AI_PROVIDER` |

Speed and quality of the local model, measured on the sample data with `qwen2.5:7b` on a machine without a GPU: about 35 seconds per call during ingest and 10 to 25 seconds per question in Slack. It labelled 18 of the 20 sample calls as intended and parsed all the example questions correctly. The two differences were the two deliberately vague calls (C-1008 and C-1018), which it labelled "not closed, timing" instead of "unclear". A hosted model is faster and more accurate on long real transcripts.

Stored analyses are not redone when you switch. To re-analyze all calls with the new model, delete the `data` folder and run `npm run ingest` again.

## How the code is organized

| Path | What |
| --- | --- |
| `src/sources/` | Where transcripts come from. `LocalFolderSource` for the demo, `GoogleDriveSource` is a documented stub for the real Drive integration |
| `src/llm/` | Model adapter. `provider.ts` is the interface, `ollama.ts` and `gemini.ts` are the two providers, `index.ts` picks one from `AI_PROVIDER` |
| `src/ingest.ts` | Idempotent ingest (call id + file hash) |
| `src/purchases/` | Email and name normalization, matching rules, Airtable client, purchase check |
| `src/status.ts` | The single rule for a deal's status |
| `src/report/` | Weekly numbers (SQL), Slack text, posting |
| `src/bot/` | Intent parsing, answers, Slack handlers, thread memory |
| `src/cli/` | One file per command |
| `tests/` | Vitest tests, with the AI model, Ollama's HTTP API and Airtable replaced by fakes |

More detail on matching, accuracy and running costs is in [WRITEUP.md](WRITEUP.md).
