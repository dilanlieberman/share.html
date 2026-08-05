import test from 'node:test';
import assert from 'node:assert/strict';

import { signState, verifyState } from '../api/_lib/state.js';
import { startMockDiscord, mockReq, mockRes, FIXTURE_USER } from './mock-discord.mjs';

const SECRET = 'test-secret';

function configure(base) {
  Object.assign(process.env, {
    DISCORD_API_BASE: base,
    DISCORD_CLIENT_ID: 'client-id',
    DISCORD_CLIENT_SECRET: 'client-secret',
    DISCORD_REDIRECT_URI: 'https://example.com/api/discord/callback',
    DISCORD_GUILD_ID: '42',
    DISCORD_BOT_TOKEN: 'bot-token',
    DISCORD_DEFAULT_ROLE_ID: '777',
    STATE_SECRET: SECRET,
  });
}

// Imported fresh per test so each run reads the env set just above it.
async function loadCallback() {
  const module = await import(`../api/discord/callback.js?v=${Math.random()}`);
  return module.default;
}

test('signed state round-trips and carries attribution', () => {
  const state = signState({ ref: 'reel42', src: 'bio' }, SECRET);
  const parsed = verifyState(state, SECRET);
  assert.equal(parsed.ref, 'reel42');
  assert.equal(parsed.src, 'bio');
});

test('state signed with another secret is rejected', () => {
  assert.equal(verifyState(signState({ ref: 'x' }, 'other-secret'), SECRET), null);
});

test('tampered state is rejected', () => {
  const state = signState({ ref: 'reel42' }, SECRET);
  const [body, sig] = state.split('.');
  const forged = Buffer.from(JSON.stringify({ ref: 'stolen', t: Date.now() })).toString('base64url');
  assert.equal(verifyState(`${forged}.${sig}`, SECRET), null);
  assert.equal(verifyState(`${body}.`, SECRET), null);
  assert.equal(verifyState('garbage', SECRET), null);
});

test('happy path: exchanges code, joins the guild, records a verified email', async () => {
  const discord = await startMockDiscord({ joinStatus: 201 });
  configure(discord.base);

  const leads = [];
  const originalLog = console.log;
  console.log = (label, payload) => {
    if (label === '[funnel] lead') leads.push(JSON.parse(payload));
  };

  try {
    const handler = await loadCallback();
    const res = mockRes();
    await handler(
      mockReq({ code: 'good-code', state: signState({ ref: 'reel42', src: 'bio' }, SECRET) }),
      res
    );

    assert.equal(res.redirectedTo, '/funnel/welcome.html');

    const join = discord.calls.find((c) => c.method === 'PUT');
    assert.ok(join, 'expected a guild join call');
    assert.equal(join.path, `/guilds/42/members/${FIXTURE_USER.id}`);
    assert.equal(join.headers.authorization, 'Bot bot-token');
    assert.deepEqual(JSON.parse(join.body), {
      access_token: 'user-access-token',
      roles: ['777'],
    });

    assert.equal(leads.length, 1);
    assert.equal(leads[0].email, 'founder@example.com');
    assert.equal(leads[0].email_verified, true);
    assert.equal(leads[0].ref, 'reel42');
    assert.equal(leads[0].src, 'bio');
    assert.equal(leads[0].membership, 'joined');
  } finally {
    console.log = originalLog;
    await discord.close();
  }
});

test('an existing member is treated as success, not an error', async () => {
  const discord = await startMockDiscord({ joinStatus: 204 });
  configure(discord.base);

  const originalLog = console.log;
  let lead;
  console.log = (label, payload) => {
    if (label === '[funnel] lead') lead = JSON.parse(payload);
  };

  try {
    const handler = await loadCallback();
    const res = mockRes();
    await handler(mockReq({ code: 'good-code', state: signState({}, SECRET) }), res);

    assert.equal(res.redirectedTo, '/funnel/welcome.html');
    assert.equal(lead.membership, 'already_member');
  } finally {
    console.log = originalLog;
    await discord.close();
  }
});

test('a cancelled authorisation lands back on join with a retry', async () => {
  const discord = await startMockDiscord();
  configure(discord.base);

  try {
    const handler = await loadCallback();
    const res = mockRes();
    await handler(mockReq({ error: 'access_denied' }), res);

    assert.equal(res.redirectedTo, '/funnel/join.html?error=denied');
    assert.equal(discord.calls.length, 0, 'must not call Discord without a code');
  } finally {
    await discord.close();
  }
});

test('a forged state never reaches Discord', async () => {
  const discord = await startMockDiscord();
  configure(discord.base);

  try {
    const handler = await loadCallback();
    const res = mockRes();
    await handler(mockReq({ code: 'good-code', state: 'forged.state' }), res);

    assert.equal(res.redirectedTo, '/funnel/join.html?error=bad_state');
    assert.equal(discord.calls.length, 0, 'must not spend a code on unverified state');
  } finally {
    await discord.close();
  }
});

test('a bot missing permissions surfaces as a recoverable error', async () => {
  const discord = await startMockDiscord({ joinStatus: 403 });
  configure(discord.base);

  const originalError = console.error;
  console.error = () => {};

  try {
    const handler = await loadCallback();
    const res = mockRes();
    await handler(mockReq({ code: 'good-code', state: signState({}, SECRET) }), res);

    assert.equal(res.redirectedTo, '/funnel/join.html?error=guild_join_failed');
  } finally {
    console.error = originalError;
    await discord.close();
  }
});
