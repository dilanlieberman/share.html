import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

// OAuth state is signed rather than stored, so the funnel needs no database.
// Ten minutes is long enough for a slow in-app browser, short enough that a
// leaked link from a screenshot is useless.
const MAX_AGE_MS = 10 * 60 * 1000;

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (body, secret) => b64url(createHmac('sha256', secret).update(body).digest());

export function signState(payload, secret) {
  const body = b64url(
    JSON.stringify({ ...payload, t: Date.now(), n: randomBytes(6).toString('hex') })
  );
  return `${body}.${sign(body, secret)}`;
}

export function verifyState(state, secret) {
  if (typeof state !== 'string') return null;

  const dot = state.indexOf('.');
  if (dot < 1) return null;

  const body = state.slice(0, dot);
  const provided = Buffer.from(state.slice(dot + 1));
  const expected = Buffer.from(sign(body, secret));
  if (provided.length !== expected.length) return null;
  if (!timingSafeEqual(provided, expected)) return null;

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (typeof parsed.t !== 'number' || Date.now() - parsed.t > MAX_AGE_MS) return null;
  return parsed;
}
