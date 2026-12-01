// Reads and writes data.json in a private repo through the GitHub API.
const API = 'https://api.github.com';
const dec = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0)));
const enc = s => { let o = ''; for (const c of new TextEncoder().encode(s)) o += String.fromCharCode(c); return btoa(o); };

export class GitHubStore {
  constructor({ repo, token }) { this.url = `${API}/repos/${repo}/contents/data.json`; this.token = token; this.sha = null; }
  async call(opts = {}) {
    let r; const put = opts.method === 'PUT';
    try {
      r = await fetch(this.url, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28' } });
      if (r.ok) return await r.json();
    } catch { throw Object.assign(new Error('Could not reach GitHub. Check your connection.'), { uncertain: put }); }
    const err = new Error({ 401: 'GitHub rejected the token. It may have expired.', 403: 'The token is not allowed to do this. It needs Contents: read and write.', 404: 'Repo or data.json not found, or the token has no access to it.' }[r.status] || `GitHub error ${r.status}.`);
    err.status = r.status; err.uncertain = put && r.status >= 500; throw err;
  }
  async load() { const j = await this.call(); this.sha = j.sha; return JSON.parse(dec(j.content)); }
  // change(data) must mutate data; on a conflict it is re-applied to the newest version.
  async save(change, message) {
    for (let i = 0; ; i++) {
      const data = await this.load(); change(data);
      try {
        const j = await this.call({ method: 'PUT', body: JSON.stringify({ message, sha: this.sha, content: enc(JSON.stringify(data, null, 1) + '\n') }) });
        this.sha = j.content.sha; return data;
      } catch (e) { if (i >= 2 || ![409, 422].includes(e.status)) throw e; }
    }
  }
}
export class DemoStore {
  constructor(data) { this.data = data; }
  async load() { return structuredClone(this.data); }
  async save(change) { const d = structuredClone(this.data); change(d); this.data = d; return structuredClone(d); }
}
