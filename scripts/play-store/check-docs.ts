/**
 * Checks the Play Console texts:
 *  - store listing lengths (30 / 80 / 4000 characters) in every language
 *  - no emojis or words Play rejects in listings, no email addresses in published docs
 *  - the reviewer's sample bank messages do what the notes say, using the real parser
 *  - the privacy web page matches PRIVACY.md and makes no outside requests
 *
 * Usage: npx tsx scripts/play-store/check-docs.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSms } from '../../src/features/sms/parser';
import { PAGE_PATH, renderPrivacyPage } from './build-privacy-page';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOCS = path.join(ROOT, 'docs/play-store');
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const problems: string[] = [];
const check = (ok: boolean, message: string) => {
  if (!ok) problems.push(message);
};
const blocks = (text: string, tag: string) =>
  [...text.matchAll(new RegExp('^```' + tag + '\\n([\\s\\S]*?)\\n```$', 'gm'))].map((m) => m[1]);

// Store listing
const LIMITS = { title: 30, short: 80, full: 4000 } as const;
const EMOJI = /\p{Extended_Pictographic}/u;
const REJECTED = /\b(best|top|free|cheapest|leading|#1|no\. ?1|number one|download now|install now)\b|₹\s*\d/i;
const listing = read(path.join(DOCS, 'listing.md'));
const languages = listing.split(/^## (?=.* – [a-z]{2}-[A-Z]{2}$)/m).slice(1);
check(languages.length === 3, `Expected 3 listing languages, found ${languages.length}`);
for (const section of languages) {
  const language = section.slice(0, section.indexOf('\n'));
  for (const [kind, limit] of Object.entries(LIMITS)) {
    const found = blocks(section, kind);
    check(found.length === 1, `${language}: expected one ${kind} block, found ${found.length}`);
    for (const text of found) {
      // UTF-16 length is never smaller than the number of characters, so it is the strict count.
      console.log(`${language.padEnd(26)} ${kind.padEnd(5)} ${String(text.length).padStart(4)} / ${limit}`);
      check(text.length <= limit, `${language} ${kind} is ${text.length - limit} characters too long`);
      check(!EMOJI.test(text), `${language} ${kind} contains an emoji`);
      const rejected = text.match(REJECTED);
      check(!rejected, `${language} ${kind} contains "${rejected?.[0]}"`);
    }
  }
}

// Reviewer samples
const reviewer = read(path.join(DOCS, 'app-access/reviewer-instructions.md'));
const now = Date.now();
for (const [tag, wantIgnored] of [['sms-accept', false], ['sms-ignore', true]] as const) {
  const samples = blocks(reviewer, tag).flatMap((b) => b.split('\n')).filter(Boolean);
  check(samples.length > 0, `No ${tag} samples in the reviewer notes`);
  for (const sample of samples) {
    const r = parseSms(sample, now);
    console.log(
      r.isIgnored
        ? `Sample ignored (${r.ignoreReason}): ${sample.slice(0, 44)}...`
        : `Sample accepted: ${r.direction} ${r.amount}, ${r.merchant}, account ${r.accountLast4}`
    );
    check(r.isIgnored === wantIgnored, `Sample should be ${wantIgnored ? 'ignored' : 'accepted'}: ${sample}`);
    if (!wantIgnored) check(Boolean(r.merchant && r.accountLast4), `Sample lost its merchant or account: ${sample}`);
  }
}
const pasted = blocks(reviewer, 'sms-accept')[0]?.split('\n')[0] ?? '';
check(reviewer.split(pasted).length === 3, 'The pasted reviewer message is not one of the tested samples');

// Privacy page
const page = read(PAGE_PATH);
check(page === renderPrivacyPage(), 'privacy-site/index.html is out of date: run build-privacy-page.ts');
check(!/<script|<img|<iframe|@import|url\(|src=/i.test(page), 'The privacy page loads something from outside');

// No email addresses in anything that gets published or committed as docs
const markdown = fs
  .readdirSync(DOCS, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.(md|html)$/.test(f))
  .map((f) => path.join(DOCS, f));
for (const file of [...markdown, ...['PRIVACY.md', 'README.md', 'INSTALL.md', 'SECURITY.md'].map((f) => path.join(ROOT, f))]) {
  const text = read(file);
  const name = path.relative(ROOT, file);
  check(!/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(text), `${name} contains an email address`);
  check(!EMOJI.test(text), `${name} contains an emoji`);
  for (const [, target] of text.matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)) {
    check(fs.existsSync(path.resolve(path.dirname(file), target)), `${name} links to a missing file: ${target}`);
  }
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\nPlay Store docs OK');
