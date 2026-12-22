// The few GitHub REST calls the teacher page needs.  The token is sent to GitHub's API and nowhere else.

import { toBase64 } from './lecture-file.js';

export const WORKFLOW = 'lectures.yml';
// git's id for an empty file; such files (__init__.py) need no upload
const EMPTY_BLOB = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function explain(status, data, headers) {
  const said = (data && data.message) || '';
  if (status === 401) return 'GitHub did not accept the token. It may have expired, been revoked or been mistyped.';
  // the hourly limit (none left until x-ratelimit-reset), or GitHub asking to slow down for a while (its
  // "secondary" limit: a retry-after in seconds, or only the message); neither is the token's fault
  const used = headers.get('x-ratelimit-remaining') === '0';
  const after = Number(headers.get('retry-after'));
  if ((status === 403 || status === 429) && (used || after > 0 || /rate limit/i.test(said))) {
    const reset = Number(headers.get('x-ratelimit-reset')) * 1000;
    const wait = after > 0 ? after * 1000 : used && reset ? reset - Date.now() : 0;
    const mins = wait ? Math.max(1, Math.ceil(wait / 60000)) : 0;
    return `GitHub's limit on requests was reached. Try again${mins ? ` in ${mins} min` : ' later'}.`;
  }
  if (status === 403) {
    return `The token is not allowed to do this (${said || 'forbidden'}). It needs to be able to change the ` +
           "repository's contents and run its Actions.";
  }
  if (status === 404) return 'GitHub could not find this. Check the repository name, and that the token can see it.';
  // GitHub itself failing (its "Server Error" says nothing more): not the token's or the page's fault
  if (status >= 500) return `GitHub is having trouble right now (error ${status}). Try again in a few minutes.`;
  return said ? `GitHub said: ${said}` : `GitHub answered with an error (${status}).`;
}

export class GitHub {
  constructor({ token, owner, repo, api = 'https://api.github.com' }) {
    Object.assign(this, { token, owner, repo, api: api.replace(/\/$/, '') });
  }

  async req(method, path, body) {
    let r;
    try {
      r = await fetch(this.api + path, {
        method,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new GitHubError('Could not reach GitHub. Check the internet connection.', 0);
    }
    if (r.status === 204) return null;
    let text = null;
    try { text = await r.text(); } catch { /* the answer was cut off */ }
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    if (r.status === 401 && this.onUnauthorized) this.onUnauthorized();   // the token expired or was revoked
    if (!r.ok) {
      const said = explain(r.status, data, r.headers);
      // a page that borrows another page's sign-in says where to sign in again
      throw new GitHubError(r.status === 401 && this.signInAgain ? `${said} ${this.signInAgain}` : said, r.status);
    }
    // a success that isn't GitHub's JSON: a network's sign-in page in its place, or an answer cut off on the way
    if (text === null || (text && data === null)) {
      throw new GitHubError("GitHub's answer could not be read. Check the internet connection; if this network " +
        'asks you to sign in on a web page first, do that, then try again.', 0);
    }
    return data;
  }

  repoPath(p) {
    return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${p}`;
  }

  user() { return this.req('GET', '/user'); }

  repository() { return this.req('GET', this.repoPath('')); }

  workflow() { return this.req('GET', this.repoPath(`/actions/workflows/${WORKFLOW}`)); }

  pages() { return this.req('GET', this.repoPath('/pages')); }

  async headSha(branch) {
    const ref = await this.req('GET', this.repoPath(`/git/ref/heads/${encodeURIComponent(branch)}`));
    return ref.object.sha;
  }

  // Every file in the branch: [{path, sha, mode, type}]
  async files(branch) {
    const commit = await this.req('GET', this.repoPath(`/git/commits/${await this.headSha(branch)}`));
    const tree = await this.req('GET', this.repoPath(`/git/trees/${commit.tree.sha}?recursive=1`));
    if (tree.truncated) throw new GitHubError('The repository is too large to list in one request.', 0);
    return tree.tree.filter(e => e.type === 'blob');
  }

  async bytes(blobSha) {
    if (blobSha === EMPTY_BLOB) return new Uint8Array(0);
    const blob = await this.req('GET', this.repoPath(`/git/blobs/${blobSha}`));
    const bin = atob(blob.content.replace(/\n/g, ''));
    return Uint8Array.from(bin, c => c.charCodeAt(0));
  }

  async text(blobSha) {
    return new TextDecoder().decode(await this.bytes(blobSha));
  }

  // One commit on `branch`: changes = Map(path -> text | Uint8Array | null to delete);
  // every file under a folder in `replace` that is not in `changes` is deleted.
  // A commit pushed by someone else in the meantime is not overwritten: the change is applied on top of it.
  async commit(branch, changes, message, { replace = [], onProgress = () => {} } = {}) {
    const blobs = new Map();
    let k = 0;
    for (const [path, content] of changes) {
      onProgress(++k, changes.size);
      if (content === null) continue;
      if (!content.length) { blobs.set(path, EMPTY_BLOB); continue; }
      const b = await this.req('POST', this.repoPath('/git/blobs'), { content: toBase64(content), encoding: 'base64' });
      blobs.set(path, b.sha);
    }
    for (let attempt = 0; ; attempt++) {
      const parent = await this.headSha(branch);
      const base = await this.req('GET', this.repoPath(`/git/commits/${parent}`));
      const present = new Set();
      const entries = [];
      if (replace.length || [...changes.values()].includes(null)) {
        const tree = await this.req('GET', this.repoPath(`/git/trees/${base.tree.sha}?recursive=1`));
        for (const e of tree.tree) if (e.type === 'blob') present.add(e.path);
        for (const p of present) {
          if (replace.some(d => p.startsWith(d + '/')) && !changes.has(p)) {
            entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
          }
        }
      }
      for (const [path, content] of changes) {
        if (content === null) {
          if (present.has(path)) entries.push({ path, mode: '100644', type: 'blob', sha: null });
        } else {
          entries.push({ path, mode: '100644', type: 'blob', sha: blobs.get(path) });
        }
      }
      if (!entries.length) return null;
      const tree = await this.req('POST', this.repoPath('/git/trees'), { base_tree: base.tree.sha, tree: entries });
      const made = await this.req('POST', this.repoPath('/git/commits'), { message, tree: tree.sha, parents: [parent] });
      try {
        await this.req('PATCH', this.repoPath(`/git/refs/heads/${encodeURIComponent(branch)}`), { sha: made.sha, force: false });
        return made;
      } catch (e) {
        if (e.status === 422 && attempt < 2) continue;  // the branch moved on: build on the new tip
        throw e;
      }
    }
  }

  dispatch(branch, inputs) {
    return this.req('POST', this.repoPath(`/actions/workflows/${WORKFLOW}/dispatches`), { ref: branch, inputs });
  }

  async runs(query = {}) {
    const q = new URLSearchParams({ per_page: '10', ...query });
    const data = await this.req('GET', this.repoPath(`/actions/workflows/${WORKFLOW}/runs?${q}`));
    return data.workflow_runs;
  }

  run(id) { return this.req('GET', this.repoPath(`/actions/runs/${id}`)); }

  async jobs(runId) {
    const data = await this.req('GET', this.repoPath(`/actions/runs/${runId}/jobs?per_page=50`));
    return data.jobs;
  }

  // The files a run kept (a draft's videos): [{id, name, size_in_bytes, expired}]
  async artifacts(runId) {
    const data = await this.req('GET', this.repoPath(`/actions/runs/${runId}/artifacts?per_page=50`));
    return data.artifacts;
  }

  annotations(jobId) { return this.req('GET', this.repoPath(`/check-runs/${jobId}/annotations`)); }
}
