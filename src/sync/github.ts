import type { GitHubConfig } from '../types';

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  sha: string;
  size?: number;
}

export type NewTreeEntry =
  | { path: string; mode: '100644'; type: 'blob'; sha: string | null }
  | { path: string; mode: '100644'; type: 'blob'; content: string };

export interface CommitInfo {
  sha: string;
  message: string;
  date: string;
  author: string;
}

export const DEFAULT_API_BASE = 'https://api.github.com';

/** 解析 "2027-12-01 00:00:00 +0800" 或 "2027-12-01 00:00:00 UTC" */
export function parseGitHubDate(s: string): string | null {
  const m = s
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(UTC|Z|[+-]\d{2}:?\d{2})?$/);
  if (!m) return null;
  let tz = m[3] ?? 'Z';
  if (tz === 'UTC') tz = 'Z';
  else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
  const d = new Date(`${m[1]}T${m[2]}${tz}`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export class GitHubClient {
  private cfg: GitHubConfig;
  /** 從回應標頭讀到的 PAT 到期時間 */
  tokenExpiresAt: string | null = null;

  constructor(cfg: GitHubConfig) {
    this.cfg = { ...cfg, apiBase: (cfg.apiBase || DEFAULT_API_BASE).replace(/\/$/, '') };
  }

  private get repoPath() {
    return `/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(this.cfg.repo)}`;
  }

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.cfg.apiBase + path, {
        method,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.cfg.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new GitHubError(0, `Network error: ${(e as Error).message}`);
    }
    const exp = res.headers.get('github-authentication-token-expiration');
    if (exp) this.tokenExpiresAt = parseGitHubDate(exp) ?? this.tokenExpiresAt;
    if (!res.ok) {
      let message = res.statusText;
      try {
        message = ((await res.json()) as { message?: string }).message ?? message;
      } catch {
        /* ignore */
      }
      throw new GitHubError(res.status, message);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async getRepo(): Promise<{
    full_name: string;
    private: boolean;
    permissions?: { push?: boolean };
  }> {
    return this.req('GET', this.repoPath);
  }

  /** 分支最新 commit；空的 repo 回傳 null */
  async getRefSha(): Promise<string | null> {
    try {
      const r = await this.req<{ object: { sha: string } }>(
        'GET',
        `${this.repoPath}/git/ref/heads/${encodeURIComponent(this.cfg.branch)}`,
      );
      return r.object.sha;
    } catch (e) {
      if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return null;
      throw e;
    }
  }

  async getCommitTreeSha(sha: string): Promise<string> {
    const r = await this.req<{ tree: { sha: string } }>(
      'GET',
      `${this.repoPath}/git/commits/${sha}`,
    );
    return r.tree.sha;
  }

  async getTree(treeSha: string): Promise<TreeEntry[]> {
    const r = await this.req<{ tree: TreeEntry[]; truncated: boolean }>(
      'GET',
      `${this.repoPath}/git/trees/${treeSha}?recursive=1`,
    );
    if (r.truncated) throw new GitHubError(0, 'Repository tree is too large (truncated)');
    return r.tree.filter((e) => e.type === 'blob');
  }

  async getBlobBase64(sha: string): Promise<string> {
    const r = await this.req<{ content: string; encoding: string }>(
      'GET',
      `${this.repoPath}/git/blobs/${sha}`,
    );
    return r.content.replace(/\n/g, '');
  }

  async createBlob(base64: string): Promise<string> {
    const r = await this.req<{ sha: string }>('POST', `${this.repoPath}/git/blobs`, {
      content: base64,
      encoding: 'base64',
    });
    return r.sha;
  }

  async createTree(baseTree: string | null, tree: NewTreeEntry[]): Promise<string> {
    const r = await this.req<{ sha: string }>('POST', `${this.repoPath}/git/trees`, {
      ...(baseTree ? { base_tree: baseTree } : {}),
      tree,
    });
    return r.sha;
  }

  async createCommit(message: string, tree: string, parents: string[]): Promise<string> {
    const r = await this.req<{ sha: string }>('POST', `${this.repoPath}/git/commits`, {
      message,
      tree,
      parents,
    });
    return r.sha;
  }

  /** 不使用 force；不是 fast-forward 時會丟出 422 */
  async updateRef(sha: string): Promise<void> {
    await this.req(
      'PATCH',
      `${this.repoPath}/git/refs/heads/${encodeURIComponent(this.cfg.branch)}`,
      {
        sha,
        force: false,
      },
    );
  }

  /** 空的 repo 無法使用 Git Data API，用 Contents API 建立第一個 commit */
  async createFile(path: string, base64: string, message: string): Promise<void> {
    await this.req(
      'PUT',
      `${this.repoPath}/contents/${path.split('/').map(encodeURIComponent).join('/')}`,
      {
        message,
        content: base64,
        branch: this.cfg.branch,
      },
    );
  }

  async listCommits(path: string, perPage = 50): Promise<CommitInfo[]> {
    const r = await this.req<
      { sha: string; commit: { message: string; author: { name: string; date: string } } }[]
    >(
      'GET',
      `${this.repoPath}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(this.cfg.branch)}&per_page=${perPage}`,
    );
    return r.map((c) => ({
      sha: c.sha,
      message: c.commit.message,
      date: c.commit.author.date,
      author: c.commit.author.name,
    }));
  }

  /** 取得某個 commit 時的檔案內容（base64）；不存在回傳 null */
  async getFileAtRef(path: string, ref: string): Promise<string | null> {
    try {
      const r = await this.req<{ content: string }>(
        'GET',
        `${this.repoPath}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`,
      );
      return r.content.replace(/\n/g, '');
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }
}
