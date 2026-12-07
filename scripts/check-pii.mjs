// Fails when a tracked file, or the packaged extension, holds an email address
// or a local path. Run by CI on every push, and before every release.
import { execFileSync } from 'child_process';
import { readFileSync, readdirSync } from 'fs';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** A GitHub no-reply address, GitHub's own address (it commits test merges), and placeholder domains. */
const ALLOWED_EMAIL = /^\d+\+[A-Za-z0-9-]+@users\.noreply\.github\.com$|^noreply@github\.com$|@example\.(com|invalid)$/;
const LOCAL_PATH = /\/Users\/[A-Za-z]|\/home\/[a-z]+\/|[A-Z]:\\Users\\/g;
/** Generated or third-party files whose contents this project does not write. */
const SKIPPED = new Set(['package-lock.json', 'scripts/check-pii.mjs']);

/** Hides most of an address, so this check's own output (public CI logs) never repeats it. */
function redact(email) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(user.length - 1, 1))}@${domain}`;
}

function findings(name, text) {
  const found = [];
  for (const match of text.matchAll(EMAIL)) {
    if (!ALLOWED_EMAIL.test(match[0])) found.push(`${name}: email ${redact(match[0])}`);
  }
  for (const match of text.matchAll(LOCAL_PATH)) found.push(`${name}: local path ${match[0]}`);
  return found;
}

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const problems = tracked
  .filter((file) => !SKIPPED.has(file) && !file.endsWith('.png'))
  .flatMap((file) => findings(file, readFileSync(file, 'utf8')));

for (const vsix of readdirSync('.').filter((f) => f.endsWith('.vsix'))) {
  const contents = execFileSync('unzip', ['-p', vsix, '-x', '*.png'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  problems.push(...findings(vsix, contents));
}

// The identity the next commit will use, and every commit so far.
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const identityEmail = (ident) => ident.match(/<([^>]*)>/)?.[1] ?? '';
// CI machines have no identity of their own (git would invent one), so only the history is checked there.
const emails = process.env.CI ? [] : [identityEmail(git('var', 'GIT_AUTHOR_IDENT')), identityEmail(git('var', 'GIT_COMMITTER_IDENT'))];
const hasCommits = git('rev-list', '--all', '--max-count=1').trim().length > 0;
if (hasCommits) emails.push(...git('log', '--all', '--format=%ae%n%ce').split('\n').filter(Boolean));
for (const email of new Set(emails)) {
  if (!ALLOWED_EMAIL.test(email)) problems.push(`git identity or history: email ${redact(email)}`);
}

if (problems.length > 0) {
  console.error(`Personal data found:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('No emails or local paths found.');
