import { verifyState } from '../_lib/state.js';

// Overridable so the test suite can point the whole flow at a local mock.
const API_BASE = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';

class FlowError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

async function discord(path, options) {
  const response = await fetch(`${API_BASE}${path}`, options);
  const body = await response.text();
  return { ok: response.ok, status: response.status, body };
}

function parseJson(body, code) {
  try {
    return JSON.parse(body);
  } catch {
    throw new FlowError(code, 'Discord returned a non-JSON response.');
  }
}

async function exchangeCode(code) {
  const { DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI } = process.env;

  const result = await discord('/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: DISCORD_CLIENT_ID,
      client_secret: DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: DISCORD_REDIRECT_URI,
    }),
  });

  if (!result.ok) throw new FlowError('token_exchange_failed', result.body);
  return parseJson(result.body, 'token_exchange_failed').access_token;
}

async function fetchUser(accessToken) {
  const result = await discord('/users/@me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!result.ok) throw new FlowError('user_fetch_failed', result.body);
  return parseJson(result.body, 'user_fetch_failed');
}

// 201 = we just added them. 204 = already a member, which is a success for our
// purposes: the point is that they end up inside the server either way.
async function addToGuild(userId, accessToken) {
  const { DISCORD_GUILD_ID, DISCORD_BOT_TOKEN, DISCORD_DEFAULT_ROLE_ID } = process.env;

  const payload = { access_token: accessToken };
  if (DISCORD_DEFAULT_ROLE_ID) payload.roles = [DISCORD_DEFAULT_ROLE_ID];

  const result = await discord(`/guilds/${DISCORD_GUILD_ID}/members/${userId}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (result.status === 204) return 'already_member';
  if (!result.ok) throw new FlowError('guild_join_failed', result.body);
  return 'joined';
}

// Fire-and-forget so a slow CRM never stalls the redirect into Discord. The
// user reaching the server matters more than the record of it.
async function recordLead(lead) {
  const url = process.env.ATTRIBUTION_WEBHOOK_URL;
  if (!url) {
    console.log('[funnel] lead', JSON.stringify(lead));
    return;
  }

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead),
    });
  } catch (error) {
    console.error('[funnel] attribution webhook failed', error);
  }
}

export default async function handler(req, res) {
  const query = req.query || {};
  const fail = (reason) => {
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, `/funnel/join.html?error=${encodeURIComponent(reason)}`);
  };

  // They tapped "Cancel" on the consent screen.
  if (query.error) return fail('denied');
  if (!query.code || !query.state) return fail('missing_code');

  const attribution = verifyState(query.state, process.env.STATE_SECRET || '');
  if (!attribution) return fail('bad_state');

  try {
    const accessToken = await exchangeCode(query.code);
    const user = await fetchUser(accessToken);
    const membership = await addToGuild(user.id, accessToken);

    await recordLead({
      discord_id: user.id,
      username: user.username,
      email: user.email || null,
      email_verified: Boolean(user.verified),
      membership,
      ref: attribution.ref || null,
      src: attribution.src || null,
      joined_at: new Date().toISOString(),
    });

    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, '/funnel/welcome.html');
  } catch (error) {
    console.error('[funnel] oauth failure', error.code || 'unknown', error.message);
    fail(error.code || 'unknown');
  }
}
