// A teacher's sign-in, as the Teacher page keeps it (lectures.token, lectures.repo), and the changes a teacher
// makes to a lecture's practice problems.  Used by the Problemset tab and by the Lessons tab.

import { GitHub } from '../lectures/github.js';
import { LECTURES_DIR } from '../lectures/lecture-file.js';

export const BRANCH = 'main';
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

function stored(k) {
  try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; }
}

let asked = null;

// {gh, repo} when the Teacher page's sign-in is still good and may push to the repository; otherwise null.
export function findTeacher() {
  if (!asked) {
    asked = (async () => {
      const token = stored('lectures.token');
      const m = /^([\w.-]+)\/([\w.-]+)$/.exec(stored('lectures.repo') || '');
      if (!token || !m) return null;
      const api = LOCAL ? (stored('lectures.api') || 'https://api.github.com') : 'https://api.github.com';
      const gh = new GitHub({ token, owner: m[1], repo: m[2], api });
      gh.signInAgain = 'Sign in again on the Teacher page, then reload this page.';
      try {
        const r = await gh.repository();
        return r.permissions && r.permissions.push ? { gh, repo: `${m[1]}/${m[2]}` } : null;
      } catch {
        return null;   // signed out, or offline
      }
    })();
  }
  return asked;
}

// A lecture's problems live in its meta.json: "problems": [{"id", "section"}].  Read it fresh from GitHub, let
// change() return the new list, and commit it.  The website shows the change once it is rebuilt, with no new
// render.  Returns the new list.
export async function changeLecture(teacher, slug, change, message) {
  const path = `${LECTURES_DIR}/${slug}/meta.json`;
  const file = (await teacher.gh.files(BRANCH)).find(f => f.path === path);
  if (!file) throw new Error('This lecture’s meta.json is not in the repository any more.');
  let meta;
  try {
    meta = JSON.parse(await teacher.gh.text(file.sha));
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new SyntaxError('not an object');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;   // GitHub's own errors say what happened
    throw new Error('This lecture’s meta.json in the repository can’t be read, so it was left alone. Fix it on GitHub, then try again.');
  }
  const list = (Array.isArray(meta.problems) ? meta.problems : [])
    .map(x => (typeof x === 'string' ? { id: x, section: null } : { id: x && x.id, section: Number.isInteger(x && x.section) ? x.section : null }))
    .filter(x => typeof x.id === 'string');
  meta.problems = change(list);
  await teacher.gh.commit(BRANCH, new Map([[path, `${JSON.stringify(meta, null, 2)}\n`]]), message);
  return meta.problems;
}
