// What the Teacher page says for GitHub's answers (lectures/github.js), with fetch stood in for: no network.
//   node .github/lectures/test_github.mjs

import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { GitHub, GitHubError } = await import(join(REPO, 'lectures', 'github.js'));

let answer = null;
globalThis.fetch = async () => (typeof answer === 'function' ? answer() : answer);
const reply = (status, body, headers = {}) => new Response(body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body)), { status, headers });
const gh = new GitHub({ token: 't', owner: 'o', repo: 'r' });
let passed = 0;

async function says(res, words, status) {
  answer = res;
  const err = await gh.user().then(() => null, e => e);
  assert.ok(err instanceof GitHubError, 'a GitHubError');
  assert.equal(err.message, words);
  if (status !== undefined) assert.equal(err.status, status);
  passed++;
}

await says(reply(401, { message: 'Bad credentials' }), 'GitHub did not accept the token. It may have expired, been revoked or been mistyped.', 401);
await says(() => reply(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) }),
  "GitHub's limit on requests was reached. Try again in 10 min.", 403);
await says(reply(429, { message: 'slow down' }, { 'retry-after': '30' }), "GitHub's limit on requests was reached. Try again in 1 min.");
await says(reply(403, { message: 'Resource not accessible by personal access token' }),
  "The token is not allowed to do this (Resource not accessible by personal access token). It needs to be able to change the repository's contents and run its Actions.");
await says(reply(404, { message: 'Not Found' }), 'GitHub could not find this. Check the repository name, and that the token can see it.');
await says(reply(422, { message: 'Reference already exists' }), 'GitHub said: Reference already exists');
await says(reply(409), 'GitHub answered with an error (409).');
// GitHub itself failing: said to be GitHub's trouble, whatever its body says
for (const st of [500, 502, 503, 504]) {
  await says(reply(st, st === 500 ? { message: 'Server Error' } : '<html>Unicorn!</html>'), `GitHub is having trouble right now (error ${st}). Try again in a few minutes.`, st);
}
// no connection, or a page in place of GitHub's JSON
answer = () => { throw new TypeError('Failed to fetch'); };
await says(answer, 'Could not reach GitHub. Check the internet connection.', 0);
await says(reply(200, '<html>Sign in to this Wi-Fi</html>'), "GitHub's answer could not be read. Check the internet connection; if this network asks you to sign in on a web page first, do that, then try again.", 0);
// and a good answer is returned as it is
answer = reply(200, { login: 'someone' });
assert.deepEqual(await gh.user(), { login: 'someone' });
passed++;
console.log(`${passed} passed`);
