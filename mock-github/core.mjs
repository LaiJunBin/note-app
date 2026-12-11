// 模擬 GitHub REST API（只實作 Note APP 用到的部分），用於單元測試與 E2E/錄影。
// blob SHA 與真正的 git 相同：sha1("blob <len>\0<content>")
import { createHash } from 'node:crypto';

const sha1 = (buf) => createHash('sha1').update(buf).digest('hex');

export function createMockGitHub({
  token = 'test-token',
  owner = 'me',
  repo = 'my-notes',
  empty = false,
  tokenExpiration = '2027-12-01 00:00:00 +0800',
} = {}) {
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  /** @type {Map<string, Record<string, string>>} tree sha -> { path: blobSha } */
  const trees = new Map();
  /** @type {Map<string, {tree: string, parents: string[], message: string, date: string}>} */
  const commits = new Map();
  let head = null;
  let commitCounter = 0;
  const log = [];

  function putBlob(buf) {
    const sha = sha1(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf]));
    blobs.set(sha, buf);
    return sha;
  }
  function putTree(map) {
    const sorted = Object.keys(map)
      .sort()
      .map((k) => `${k}:${map[k]}`)
      .join('\n');
    const sha = sha1(Buffer.from(`tree\n${sorted}`));
    trees.set(sha, { ...map });
    return sha;
  }
  function putCommit(tree, parents, message) {
    commitCounter++;
    const date = new Date(Date.UTC(2026, 11, 11, 2, 0, commitCounter)).toISOString();
    const sha = sha1(
      Buffer.from(`commit\n${tree}\n${parents.join(',')}\n${message}\n${commitCounter}`),
    );
    commits.set(sha, { tree, parents, message, date });
    return sha;
  }

  if (!empty) {
    const readme = putBlob(Buffer.from('# my-notes\n'));
    const tree = putTree({ 'README.md': readme });
    head = putCommit(tree, [], 'Initial commit');
  }

  const json = (status, body, extra = {}) => ({
    status,
    body: body === undefined ? '' : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...extra },
  });
  const notFound = () => json(404, { message: 'Not Found' });

  function treeOf(commitSha) {
    return trees.get(commits.get(commitSha).tree);
  }

  /**
   * @param {string} method
   * @param {string} url  完整網址或路徑
   * @param {Record<string,string>} headers
   * @param {string} [bodyText]
   */
  function handle(method, url, headers, bodyText) {
    const u = new URL(url, 'http://mock.local');
    const path = u.pathname;
    log.push(`${method} ${path}${u.search}`);

    if (method === 'OPTIONS') return { status: 204, body: '', headers: {} };
    if (path === '/__state')
      return json(200, {
        head,
        commits: commits.size,
        files: head ? Object.keys(treeOf(head)) : [],
      });
    if (path === '/__reset' && method === 'POST') {
      blobs.clear();
      trees.clear();
      commits.clear();
      head = null;
      log.length = 0;
      const readme = putBlob(Buffer.from('# my-notes\n'));
      head = putCommit(putTree({ 'README.md': readme }), [], 'Initial commit');
      return json(200, { ok: true });
    }

    const auth = headers['authorization'] || headers['Authorization'] || '';
    if (auth !== `Bearer ${token}`) return json(401, { message: 'Bad credentials' });
    const common = { 'github-authentication-token-expiration': tokenExpiration };

    const base = `/repos/${owner}/${repo}`;
    if (!path.startsWith(base)) return notFound();
    const rest = path.slice(base.length);
    const body = bodyText ? JSON.parse(bodyText) : {};

    // GET /repos/{o}/{r}
    if (rest === '' && method === 'GET') {
      return json(
        200,
        {
          full_name: `${owner}/${repo}`,
          private: true,
          default_branch: 'main',
          permissions: { pull: true, push: true },
        },
        common,
      );
    }

    // GET /git/ref/heads/main
    let m = rest.match(/^\/git\/ref\/heads\/(.+)$/);
    if (m && method === 'GET') {
      if (!head) return json(409, { message: 'Git Repository is empty.' });
      if (m[1] !== 'main') return notFound();
      return json(200, { ref: 'refs/heads/main', object: { sha: head, type: 'commit' } }, common);
    }

    // PATCH /git/refs/heads/main
    m = rest.match(/^\/git\/refs\/heads\/(.+)$/);
    if (m && method === 'PATCH') {
      const target = commits.get(body.sha);
      if (!target) return json(422, { message: 'Object does not exist' });
      if (!body.force && head && !target.parents.includes(head)) {
        return json(422, { message: 'Update is not a fast forward' });
      }
      head = body.sha;
      return json(200, { ref: 'refs/heads/main', object: { sha: head } }, common);
    }

    m = rest.match(/^\/git\/commits\/([0-9a-f]+)$/);
    if (m && method === 'GET') {
      const c = commits.get(m[1]);
      if (!c) return notFound();
      return json(
        200,
        {
          sha: m[1],
          tree: { sha: c.tree },
          parents: c.parents.map((sha) => ({ sha })),
          message: c.message,
        },
        common,
      );
    }

    if (rest === '/git/commits' && method === 'POST') {
      if (!trees.has(body.tree)) return json(422, { message: 'Tree does not exist' });
      const sha = putCommit(body.tree, body.parents || [], body.message || '');
      return json(201, { sha, tree: { sha: body.tree } }, common);
    }

    m = rest.match(/^\/git\/trees\/([0-9a-f]+)$/);
    if (m && method === 'GET') {
      const t = trees.get(m[1]);
      if (!t) return notFound();
      const tree = Object.entries(t).map(([p, sha]) => ({
        path: p,
        mode: '100644',
        type: 'blob',
        sha,
        size: blobs.get(sha).length,
      }));
      return json(200, { sha: m[1], tree, truncated: false }, common);
    }

    if (rest === '/git/trees' && method === 'POST') {
      const baseMap = body.base_tree ? trees.get(body.base_tree) : {};
      if (body.base_tree && !baseMap) return json(422, { message: 'Invalid base_tree' });
      const map = { ...baseMap };
      for (const e of body.tree || []) {
        if (e.sha === null) {
          if (!(e.path in map))
            return json(422, { message: `GitHub: path ${e.path} not in base tree` });
          delete map[e.path];
        } else if (typeof e.content === 'string') {
          map[e.path] = putBlob(Buffer.from(e.content, 'utf8'));
        } else {
          if (!blobs.has(e.sha)) return json(422, { message: 'Blob does not exist' });
          map[e.path] = e.sha;
        }
      }
      const sha = putTree(map);
      return json(201, { sha }, common);
    }

    m = rest.match(/^\/git\/blobs\/([0-9a-f]+)$/);
    if (m && method === 'GET') {
      const b = blobs.get(m[1]);
      if (!b) return notFound();
      return json(
        200,
        {
          sha: m[1],
          size: b.length,
          encoding: 'base64',
          content: b.toString('base64').replace(/(.{60})/g, '$1\n'),
        },
        common,
      );
    }

    if (rest === '/git/blobs' && method === 'POST') {
      const buf =
        body.encoding === 'base64'
          ? Buffer.from(body.content, 'base64')
          : Buffer.from(body.content, 'utf8');
      return json(201, { sha: putBlob(buf) }, common);
    }

    // GET /commits?path=&sha=
    if (rest === '/commits' && method === 'GET') {
      const filePath = u.searchParams.get('path');
      const perPage = Number(u.searchParams.get('per_page') || 30);
      const out = [];
      let cur = head;
      while (cur && out.length < perPage) {
        const c = commits.get(cur);
        const parent = c.parents[0];
        const now = trees.get(c.tree)[filePath];
        const before = parent ? treeOf(parent)[filePath] : undefined;
        if (!filePath || now !== before) {
          out.push({
            sha: cur,
            commit: { message: c.message, author: { name: 'mock', date: c.date } },
          });
        }
        cur = parent;
      }
      return json(200, out, common);
    }

    // GET/PUT /contents/{path}
    m = rest.match(/^\/contents\/(.+)$/);
    if (m && method === 'GET') {
      const filePath = decodeURIComponent(m[1]);
      const ref = u.searchParams.get('ref') || head;
      if (!ref || !commits.has(ref)) return notFound();
      const sha = treeOf(ref)[filePath];
      if (!sha) return notFound();
      return json(
        200,
        {
          type: 'file',
          path: filePath,
          sha,
          encoding: 'base64',
          content: blobs.get(sha).toString('base64'),
        },
        common,
      );
    }
    if (m && method === 'PUT') {
      const filePath = decodeURIComponent(m[1]);
      const blob = putBlob(Buffer.from(body.content, 'base64'));
      const map = head ? { ...treeOf(head) } : {};
      map[filePath] = blob;
      const commit = putCommit(putTree(map), head ? [head] : [], body.message || 'update');
      head = commit;
      return json(201, { content: { path: filePath, sha: blob }, commit: { sha: commit } }, common);
    }

    return notFound();
  }

  /** 可以直接替換 globalThis.fetch 的函式 */
  async function fetchImpl(input, init = {}) {
    const url = typeof input === 'string' ? input : input.url;
    const headers = {};
    new Headers(init.headers || {}).forEach((v, k) => (headers[k] = v));
    const res = handle((init.method || 'GET').toUpperCase(), url, headers, init.body ?? undefined);
    return new Response(res.status === 204 ? null : res.body, {
      status: res.status,
      headers: res.headers,
    });
  }

  return {
    handle,
    fetch: fetchImpl,
    log,
    get head() {
      return head;
    },
    /** 讀取目前 main 上某個檔案的文字內容（測試用） */
    readFile(filePath) {
      if (!head) return null;
      const sha = treeOf(head)[filePath];
      return sha ? blobs.get(sha).toString('utf8') : null;
    },
    files() {
      return head ? Object.keys(treeOf(head)).sort() : [];
    },
    /** 模擬另一台裝置直接推了一個 commit（測試衝突用） */
    commitFiles(files, message = 'external change') {
      const map = head ? { ...treeOf(head) } : {};
      for (const [p, content] of Object.entries(files)) {
        if (content === null) delete map[p];
        else map[p] = putBlob(Buffer.from(content, 'utf8'));
      }
      head = putCommit(putTree(map), head ? [head] : [], message);
      return head;
    },
  };
}
