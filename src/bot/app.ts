import { App, LogLevel } from "@slack/bolt";
import type { WebClient } from "@slack/web-api";
import { settings } from "../config";
import { todayInTz } from "../dates";
import type { Db } from "../db";
import type { LlmProvider } from "../llm/provider";
import { isRetryable } from "../llm/retry";
import { answerQuestion } from "./answer";
import { recallCall, rememberCall } from "./threads";

interface IncomingQuestion {
  channel: string;
  ts: string;
  threadTs?: string;
  text: string;
  isDm: boolean;
}

/** Removes "<@U123>" mentions so only the question is left. */
export function stripMentions(text: string): string {
  return text.replace(/<@[A-Z0-9]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function createBot(options: { botToken: string; appToken: string; db: Db; llm: LlmProvider }) {
  const { db, llm } = options;
  const app = new App({
    token: options.botToken,
    appToken: options.appToken,
    socketMode: true,
    logLevel: LogLevel.WARN,
  });

  async function handle(q: IncomingQuestion, client: WebClient): Promise<void> {
    // In channels the bot answers in a thread; in DMs it answers inline.
    const replyThread = q.threadTs ?? (q.isDm ? undefined : q.ts);
    // The key under which "this call" is remembered for follow-up questions.
    const threadKey = q.threadTs ?? (q.isDm ? "dm" : q.ts);

    let text: string;
    try {
      const question = stripMentions(q.text);
      if (question === "") {
        text = "Ask me about your sales calls, for example: How many calls did John make this week?";
      } else {
        const answer = await answerQuestion(
          { db, llm, today: todayInTz(settings.timezone) },
          question,
          { threadCallId: recallCall(db, q.channel, threadKey) },
        );
        text = answer.text;
        if (answer.callId) rememberCall(db, q.channel, threadKey, answer.callId);
      }
    } catch (err) {
      // Log the message only: never the question, tokens or keys.
      console.error("Failed to answer:", err instanceof Error ? err.message : String(err));
      text = isRetryable(err)
        ? "The AI model is rate limited right now. Please ask again in a minute."
        : "Sorry, something went wrong and I could not answer that. Nothing was guessed.";
    }

    await client.chat.postMessage({
      channel: q.channel,
      thread_ts: replyThread,
      text,
      unfurl_links: false,
      unfurl_media: false,
    });
  }

  app.event("app_mention", async ({ event, client }) => {
    await handle(
      { channel: event.channel, ts: event.ts, threadTs: event.thread_ts, text: event.text, isDm: false },
      client,
    );
  });

  app.event("message", async ({ event, client }) => {
    // Only plain messages typed by a person in a DM with the bot.
    const msg = event as {
      channel: string;
      channel_type?: string;
      subtype?: string;
      bot_id?: string;
      text?: string;
      ts: string;
      thread_ts?: string;
    };
    if (msg.channel_type !== "im" || msg.subtype || msg.bot_id || !msg.text) return;
    await handle(
      { channel: msg.channel, ts: msg.ts, threadTs: msg.thread_ts, text: msg.text, isDm: true },
      client,
    );
  });

  app.error(async (error) => {
    console.error("Slack error:", error.message);
  });

  return app;
}
