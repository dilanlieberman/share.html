# Zing IG → Discord funnel

Turns Instagram impressions into Discord members with one tap, and hands you a
**verified email address** on the way through — which is the thing Instagram
itself will never give you.

## Why it's built this way

"Sign in with Instagram" is not available for this. The Instagram Basic Display
API — the only API that ever let a third party OAuth a *personal* Instagram
account — reached end-of-life on 4 December 2024. Its replacement only works for
Professional (Business/Creator) accounts, requires Meta app review, and returns
no email. Most of the audience for street-interview content is on personal
accounts, so that path is closed.

Discord OAuth is the substitute, and it's better: scopes `identify email
guilds.join` give you their Discord ID, a verified email, and an automatic
server join in a single authorisation tap. No invite link to lose them on.

The second problem is that Instagram opens links in its **own webview with its
own cookie jar**. Nobody is signed into anything in there, and Google blocks
OAuth in embedded webviews outright. So `join.html` detects the in-app browser
and pushes people out to a real browser *before* asking them to authorise
anything. Skipping that step is how these funnels die silently.

## Flow

```
IG comment/DM  →  join.html  →  /api/discord/start  →  Discord consent
                      │                                      │
              in-app browser?                                 ▼
                      │                          /api/discord/callback
                      └→ escape hatch            (token → email → guild join)
                                                              │
                                                              ▼
                                                        welcome.html
                                                     (deep-links to app)
```

## Setup

### 1. Discord

1. Create an application at <https://discord.com/developers/applications>.
2. **OAuth2 → Redirects**: add `https://YOURDOMAIN/api/discord/callback`.
3. **Bot**: create one, copy the token.
4. Invite the bot to your server with the **Create Instant Invite** permission
   (`guilds.join` fails without it) and **Manage Roles** if you want
   `DISCORD_DEFAULT_ROLE_ID` applied. The bot's own role must sit **above** the
   role it assigns in the server's role list.

### 2. Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DISCORD_CLIENT_ID` | yes | OAuth app id |
| `DISCORD_CLIENT_SECRET` | yes | OAuth app secret — server-side only |
| `DISCORD_REDIRECT_URI` | yes | Must match the registered redirect exactly |
| `DISCORD_GUILD_ID` | yes | Server to join people into |
| `DISCORD_BOT_TOKEN` | yes | Bot token, used for the join call |
| `STATE_SECRET` | yes | Random 32+ byte string; signs the OAuth state |
| `DISCORD_DEFAULT_ROLE_ID` | no | Role granted on join (e.g. `unverified-lead`) |
| `ATTRIBUTION_WEBHOOK_URL` | no | POST target for each lead; falls back to stdout |
| `DISCORD_API_BASE` | no | Test-only override |

Generate a state secret with `openssl rand -base64 32`.

### 3. Deploy

The `api/` handlers use the Vercel Node signature. Deploy the repo root; the
static pages serve from `/funnel/`. Then set `data-guild="YOUR_GUILD_ID"` on the
inline `<script>` tag in `welcome.html` so the success page deep-links into your
server rather than the user's DMs.

### 4. Point traffic at it

Send `https://YOURDOMAIN/funnel/join.html?ref=<reel-id>&src=<placement>`.
Both params are optional, must match `[A-Za-z0-9_-]{1,32}`, and ride through the
signed OAuth state into the lead record — so every join is attributable to the
piece of content that produced it. Anything else is dropped.

## Two things this deliberately does not do

**It does not qualify anyone.** Every join is captured, and qualification happens
*inside* Discord via onboarding questions and role assignment. Qualifying on the
landing page destroys capture rate; qualifying after the join costs almost
nothing, because the commitment is already made. `DISCORD_DEFAULT_ROLE_ID`
exists so new arrivals land in a holding role until they answer.

**It does not store leads.** There is no database. Set
`ATTRIBUTION_WEBHOOK_URL` to your CRM, Zapier, or backend. Without it, leads go
to stdout so nothing is lost while you wire that up.

## Tests

```
npm install
npm test          # 8 handler tests + 10 browser tests
```

`test/callback.test.mjs` drives the real OAuth handler against a mock Discord
API: happy path, existing member, cancelled consent, forged state, and a bot
missing permissions. `test/funnel.spec.mjs` loads the page in Chromium under
captured Instagram user-agent strings and asserts the escape hatch appears and
the OAuth button doesn't.

**These tests do not prove real-device behaviour.** iOS and Android Instagram
webviews have quirks a spoofed user-agent in desktop Chromium won't reproduce.
Tap through it once on a real phone from a real Instagram link before pointing
content at it.
