# Demo script

Steps and questions for a Loom recording, about 6 to 8 minutes. The numbers below are for the sample data in this repo.

## Before recording

1. Finish the setup in [README.md](README.md) and [SETUP_SLACK.md](SETUP_SLACK.md). `.env` is filled in, the bot is invited to the report channel, Ollama is running and `ollama list` shows `qwen2.5:7b`.
2. Check the sample data is from the current week: open any file in `transcripts/` whose name starts with this week's date. If there is none, run `npm run data:generate`.
3. Start clean:
   - Delete the `data` folder if it exists.
   - In Airtable, the `Payments` table has exactly the 11 rows from `seed/airtable_payments.csv` and **no row for Tom Becker**.
4. Open three windows: a terminal in this folder, Slack on the report channel, and the Airtable `Payments` table.
5. Keep `.env` closed while recording.

## Part 0: tests (30 seconds)

```bash
npm test
```

Say: 95 tests pass without any keys. They cover email matching, the closed rule, report math, idempotent ingest, question parsing and the Ollama provider, with the AI model replaced by a fake.

## Part 1: ingest, analysis, weekly report

1. Show one transcript, for example the Tom Becker file in `transcripts/`. Point at the header: call id, date, rep, prospect, email, recording link. Say that this folder stands in for Google Meet transcripts in Google Drive.
2. Run:
   ```bash
   npm run ingest -- --post
   ```
   Say: the analysis runs on a local model through Ollama, so no data leaves this computer and no AI key is needed. It takes about 12 minutes for 20 calls on a machine without a GPU, so run it before recording or cut the wait in the video. Point at:
   - the first line, `Ingesting from ./transcripts with ollama (qwen2.5:7b)...`,
   - one line per call with outcome and objection,
   - `Ingest done: 20 new, 0 re-analyzed, 0 skipped, 0 failed`,
   - `Purchase check: 20 calls checked. 7 closed (email match), 2 need review (name match), 11 no payment found.`
   - in Slack, one message per call in the report channel.
3. Run it again to show it is idempotent:
   ```bash
   npm run ingest
   ```
   Expected: `0 new, 0 re-analyzed, 20 skipped`. It finishes in a second because the model is not called.
4. Post the weekly report:
   ```bash
   npm run report:now
   ```
   In Slack, show the report. Expected for this week:

   | Rep | Calls | Closed | Close rate | Note |
   | --- | --- | --- | --- | --- |
   | Anna Kowalski | 1 | 1 | 100% | |
   | David Chen | 1 | 0 | 0% | |
   | John Carter | 2 | 1 | 50% | |
   | Lisa Morgan | 1 | 0 | 0% | |
   | Mike Reynolds | 1 | 0 | 0% | |
   | Sarah Mitchell | 2 | 1 | 50% | 1 verbal close, payment not found |
   | **Team total** | **8** | **3** | **37.5%** | 1 verbal close, payment not found |

   Open the thread under the report: it lists every call counted, with recording links.
   Say: the same report is posted automatically every Saturday at 9:00 in the configured timezone while `npm start` runs.

## Part 2: question bot

Start the bot and leave it running:

```bash
npm start
```

Ask these in the report channel, each with a mention of the bot. After each answer, point at the list of calls under it (recording link, date, rep, prospect).

1. `@Sales Call Bot How many calls did John make this week?`
   Expected: 2 calls, with this week's dates, citing Emily Parker and Robert Hayes.
2. `@Sales Call Bot How many deals did Sarah close?`
   Expected: 3 deals out of 4 calls across all recorded calls (Priya Nair, James O'Connor, Amelia Brooks). Tom Becker is listed under "Not counted as closed" as a verbal close with no payment.
   Say: James O'Connor needed approval on the call and paid 5 days later, so Airtable makes it closed.
3. `@Sales Call Bot Was the call with Emily Parker closed?`
   Expected: Yes, closed, with product, amount, date and the Airtable record id.
4. `@Sales Call Bot Was the call with Tom Becker closed?`
   Expected: Not closed yet: verbal close, payment not found.
5. `@Sales Call Bot Was the call with Laura Kim closed?`
   Expected: Not confirmed, needs review. A payment exists under the same name but a different email.
6. `@Sales Call Bot Show me all calls where pricing was the main objection.`
   Expected: 3 calls: Robert Hayes, Victor Petrov, Rachel Adams.
7. "This call" in a thread. Find the message the bot posted for Robert Hayes ("New call analyzed: Robert Hayes with John Carter"). Reply **in its thread**:
   - `@Sales Call Bot What was the customer's main objection on this call?` Expected: pricing, with the detail.
   - `@Sales Call Bot Why wasn't this deal closed?` Expected: a short explanation about the price being too high.
   - `@Sales Call Bot Summarize this call.`
8. By call id, in the channel: `@Sales Call Bot Summarize call C-1015` (Nina Alvarez, trust objection).
9. In a direct message to the bot, without a mention: `Why wasn't the deal with Olivia Grant closed?` Expected: timing, busy season, call back in late January. Then `Summarize this call.` to show it remembers the call in a DM.
10. No guessing. Ask these:
    - `@Sales Call Bot How many calls did Bob make this week?` Expected: it has no rep called Bob and lists the reps it knows.
    - In the channel, not in a thread: `@Sales Call Bot Summarize this call.` Expected: it cannot tell which call is meant and asks for a prospect or call id.

Say: the model only works out what the question is. The counts come from SQL, so they are exact.

Note: without a GPU the local model takes 10 to 25 seconds per question (cut the waits in the video), and the first question after a pause is slower while Ollama loads the model. Ask one warm-up question before recording. There are no rate limits with Ollama.

## Part 3: Airtable purchase check and the flip to closed

1. Show the `Payments` table in Airtable. Say: this table is the source of truth. A deal is closed only if a payment is here.
2. Show normalization: in the Daniel Ruiz transcript the email is written with capitals and extra spaces. In Airtable it is lowercase. Ask:
   `@Sales Call Bot Was the call with Daniel Ruiz closed?` Expected: Yes, closed.
3. Show the name fallback: Laura Kim's row in Airtable has the email `accounts@kds-billing.example`, not her own. That is why the bot answered "needs review" in Part 2.
4. The flip. Ask again: `@Sales Call Bot Was the call with Tom Becker closed?` Expected: verbal close, payment not found.
5. In Airtable, add a row to `Payments`:

   | Customer Name | Email | Amount | Purchase Date | Product |
   | --- | --- | --- | --- | --- |
   | Tom Becker | tom@beckerauto.example | 4800 | today's date | Tallyboard Growth (annual) |

6. In a second terminal (the bot keeps running in the first):
   ```bash
   npm run purchases:check
   ```
   Expected:
   ```
   Purchase check: 20 calls checked. 8 closed (email match), 2 need review (name match), 10 no payment found.
     C-1004 (Tom Becker): no_match -> matched_email
   ```
7. Ask again: `@Sales Call Bot Was the call with Tom Becker closed?` Expected: Yes, closed, with the new Airtable record.
8. Ask: `@Sales Call Bot How many deals did Sarah close this week?` Expected: 2 (it was 1 before the payment).
9. Post the report again:
   ```bash
   npm run report:now
   ```
   Expected: Sarah Mitchell 2 calls, 2 closed, 100%. Team total 8 calls, 4 closed, 50%. The "verbal close, payment not found" note is gone.
10. Run `npm run purchases:check` once more. Expected: the same totals and no change lines. Say: the check is safe to repeat and also runs automatically after every ingest and every 3 hours.

## Closing (30 seconds)

- Point at `src/sources/google-drive.ts`: the adapter for real Google Meet transcripts, with the steps to implement it.
- Point at `src/llm/provider.ts` and the `AI_PROVIDER` line in `.env.example`: the model sits behind one interface. The demo uses a local model through Ollama. Production can switch to hosted Gemini by changing `AI_PROVIDER`, and OpenAI or Claude need one small adapter class each.
- Mention [WRITEUP.md](WRITEUP.md) for matching rules, accuracy and estimated running costs.

## Reset for another take

1. Stop the bot with Ctrl+C.
2. Delete the Tom Becker row in Airtable.
3. Delete the `data` folder.
4. Start again from Part 1.
