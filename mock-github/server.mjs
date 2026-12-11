// 本機模擬 GitHub API 伺服器：node mock-github/server.mjs [port]
import { createServer } from 'node:http';
import { createMockGitHub } from './core.mjs';

const port = Number(process.argv[2] || process.env.MOCK_GITHUB_PORT || 8787);
const mock = createMockGitHub();

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'Authorization, Content-Type, Accept, X-GitHub-Api-Version',
  'access-control-expose-headers': 'github-authentication-token-expiration',
};

createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]));
    const out = mock.handle(req.method || 'GET', req.url || '/', headers, body);
    res.writeHead(out.status, { ...CORS, ...out.headers });
    res.end(out.body);
  });
}).listen(port, () => {
  console.log(
    `Mock GitHub API on http://localhost:${port}  (token: test-token, repo: me/my-notes)`,
  );
});
