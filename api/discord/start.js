import { signState } from '../_lib/state.js';

// identify -> Discord user id + username
// email    -> verified email address, the thing Instagram will never give us
// guilds.join -> add them to the server directly, no invite link to lose them on
const SCOPES = ['identify', 'email', 'guilds.join'];

// Attribution values come off a public URL, so keep them to an opaque-token shape.
const SAFE_TOKEN = /^[A-Za-z0-9_-]{1,32}$/;

export default function handler(req, res) {
  const { DISCORD_CLIENT_ID, DISCORD_REDIRECT_URI, STATE_SECRET } = process.env;

  if (!DISCORD_CLIENT_ID || !DISCORD_REDIRECT_URI || !STATE_SECRET) {
    res.status(500).send('Funnel is not configured.');
    return;
  }

  const query = req.query || {};
  const clean = (value) =>
    typeof value === 'string' && SAFE_TOKEN.test(value) ? value : undefined;

  const state = signState(
    { ref: clean(query.ref), src: clean(query.src) },
    STATE_SECRET
  );

  const authorize = new URL('https://discord.com/oauth2/authorize');
  authorize.searchParams.set('client_id', DISCORD_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', DISCORD_REDIRECT_URI);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', SCOPES.join(' '));
  authorize.searchParams.set('state', state);

  // Returning users who already granted these scopes skip the consent screen,
  // which is what makes the second visit a genuine single tap.
  authorize.searchParams.set('prompt', 'none');

  res.setHeader('Cache-Control', 'no-store');
  res.redirect(302, authorize.toString());
}
