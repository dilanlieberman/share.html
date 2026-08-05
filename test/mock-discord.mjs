// Stands in for discord.com/api/v10 so the OAuth handler can be exercised
// end-to-end without a real app, real secrets, or a real server to join.
import { createServer } from 'node:http';

export const FIXTURE_USER = {
  id: '9001',
  username: 'founderguy',
  email: 'founder@example.com',
  verified: true,
};

export async function startMockDiscord({ joinStatus = 201 } = {}) {
  const calls = [];

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://mock');
    const body = await new Promise((resolve) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => resolve(raw));
    });

    calls.push({ method: req.method, path: url.pathname, body, headers: req.headers });

    const json = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    };

    if (url.pathname === '/oauth2/token' && req.method === 'POST') {
      const params = new URLSearchParams(body);
      if (params.get('code') !== 'good-code') return json(400, { error: 'invalid_grant' });
      return json(200, { access_token: 'user-access-token', token_type: 'Bearer' });
    }

    if (url.pathname === '/users/@me') {
      if (req.headers.authorization !== 'Bearer user-access-token') {
        return json(401, { message: '401: Unauthorized' });
      }
      return json(200, FIXTURE_USER);
    }

    if (url.pathname.startsWith('/guilds/') && req.method === 'PUT') {
      if (joinStatus === 204) return res.writeHead(204).end();
      if (joinStatus >= 400) return json(joinStatus, { message: 'Missing Permissions' });
      return json(201, { user: FIXTURE_USER });
    }

    json(404, { message: 'not mocked' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    calls,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// Minimal stand-ins for the Vercel request/response objects the handler expects.
export function mockReq(query) {
  return { query };
}

export function mockRes() {
  return {
    statusCode: null,
    redirectedTo: null,
    headers: {},
    bodyText: null,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    send(text) { this.bodyText = text; return this; },
    redirect(code, location) { this.statusCode = code; this.redirectedTo = location; return this; },
  };
}
