# Slack setup

The bot uses Socket Mode, so it needs no public URL and runs from your own computer. Setup takes about 5 minutes. You need permission to install apps in the workspace (a free workspace is fine).

## 1. Create the app from the manifest

1. Open https://api.slack.com/apps and click **Create New App**.
2. Choose **From a manifest** and pick your workspace.
3. Select the **YAML** tab, replace the content with the manifest below, then click **Next** and **Create**.

```yaml
display_information:
  name: Sales Call Bot
  description: Answers questions about sales calls and posts the weekly report
  background_color: "#1f2d3d"
features:
  app_home:
    home_tab_enabled: false
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
  bot_user:
    display_name: Sales Call Bot
    always_online: true
oauth_config:
  scopes:
    bot:
      - app_mentions:read
      - chat:write
      - channels:read
      - im:history
      - im:read
      - im:write
settings:
  event_subscriptions:
    bot_events:
      - app_mention
      - message.im
  interactivity:
    is_enabled: false
  org_deploy_enabled: false
  socket_mode_enabled: true
  token_rotation_enabled: false
```

What each scope is for:

| Scope | Why |
| --- | --- |
| `app_mentions:read` | See messages that mention the bot in channels |
| `chat:write` | Post answers and the weekly report |
| `channels:read` | Read basic channel info for the channels the bot is in |
| `im:history` | Read direct messages sent to the bot |
| `im:read`, `im:write` | Open and reply in direct message conversations |

## 2. Create the app-level token (`SLACK_APP_TOKEN`)

1. In the app settings, open **Basic Information**.
2. Scroll to **App-Level Tokens** and click **Generate Token and Scopes**.
3. Name it `socket`, add the scope `connections:write`, click **Generate**.
4. Copy the token that starts with `xapp-` into `.env` as `SLACK_APP_TOKEN`.

## 3. Install the app and copy the bot token (`SLACK_BOT_TOKEN`)

1. Open **Install App** in the left menu and click **Install to Workspace**, then **Allow**.
2. Copy the **Bot User OAuth Token** that starts with `xoxb-` into `.env` as `SLACK_BOT_TOKEN`.

## 4. Pick the report channel (`SLACK_REPORT_CHANNEL`)

1. In Slack, create or open the channel for the weekly report, for example `#sales-calls`.
2. Invite the bot. Type this in the channel:
   ```
   /invite @Sales Call Bot
   ```
   The bot cannot post in a channel it has not been invited to.
3. Click the channel name at the top, scroll to the bottom of the **About** tab and copy the **Channel ID** (it starts with `C`).
4. Put it in `.env` as `SLACK_REPORT_CHANNEL`.

## 5. Check it works

```bash
npm start
```

You should see `Bot is running (Socket Mode)`. Then:

- In the report channel: `@Sales Call Bot how many calls did John make this week?`
- In a direct message: open **Apps** in the Slack sidebar, pick **Sales Call Bot** and type a question without a mention.

## How the bot replies

- In a channel it answers in a thread under your message. To ask a follow-up about the same call, reply in that thread and mention the bot again (Slack only delivers channel messages to the bot when it is mentioned).
- In a direct message it answers inline and remembers the last call you asked about, so "summarize this call" works as a follow-up.
- `npm run ingest -- --post` posts one message per new call. Reply in the thread under such a message, with a mention, to ask about "this call".

## Problems

| What you see | Fix |
| --- | --- |
| `Missing required settings in .env` | One of the three Slack values is empty |
| `not_in_channel` when posting the report | Invite the bot to the channel (step 4) |
| `channel_not_found` | `SLACK_REPORT_CHANNEL` must be the ID that starts with `C`, not the channel name |
| The bot does not answer DMs | In the app settings open **App Home** and tick **Allow users to send Slash commands and messages from the messages tab**, then restart Slack |
| `invalid_auth` | The token was copied incompletely, or the app was reinstalled and has a new token |
