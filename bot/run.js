#!/usr/bin/env node
/*
 * Weekly demo post (GitHub Actions, Node 18+).
 * 1. Pick the demo week.  2. Audit it from the dummy data.  3. Post the summary to Discord (one retry).
 * 4. Save it to feed/feed.json for the portfolio site.
 *
 * Environment:
 *   DISCORD_WEBHOOK_URL  Discord (or Slack) webhook, kept as a GitHub secret. Empty = dry run, nothing posted.
 *   DEMO_WEEK            optional Monday (YYYY-MM-DD) to replay a given week from the data.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const FEED_FILE = path.join(ROOT, 'feed', 'feed.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The shared modules are plain scripts (they also run in Google Sheets), so load them as scripts.
['settings', 'core', 'layout', 'alerts'].forEach((f) => {
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', f + '.js'), 'utf8'), { filename: f + '.js' });
});
const C = globalThis.AuditCore, A = globalThis.AuditAlerts, S = globalThis.AuditSettings;

function loadData() {
  const read = (f) => C.parseCsv(fs.readFileSync(path.join(ROOT, 'data', f + '.csv'), 'utf8'));
  return {
    campaignDays: read('campaign_is_daily'), adGroupDays: read('search_daily'), keywords: read('keywords_weekly'),
    ads: read('ads_per_adgroup'), campaigns: read('dim_campaigns'), codes: read('dim_tracking_codes')
  };
}

// Today's date in India (the team's time zone), as YYYY-MM-DD.
const todayInIndia = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

async function postOnce(url, text) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(A.payload(url, text))
  });
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    await sleep(Math.ceil((body.retry_after || 2) * 1000));
    throw new Error('rate limited (429)');
  }
  if (!res.ok) throw new Error('HTTP ' + res.status);
}

async function post(url, text) {
  try { await postOnce(url, text); } catch (first) {
    console.log('Post failed (' + first.message + '), retrying once…');
    await sleep(3000);
    await postOnce(url, text);
  }
}

function readFeed() {
  try { return JSON.parse(fs.readFileSync(FEED_FILE, 'utf8')); } catch (e) { return { posts: [] }; }
}

async function main() {
  const data = loadData();
  const today = todayInIndia();
  const weeks = C.fromCsvData(data, 'auto').weeks;
  const asked = (process.env.DEMO_WEEK || '').trim();
  const week = asked || A.demoWeekFor(today, weeks);
  const url = (process.env.DISCORD_WEBHOOK_URL || '').trim();
  const entry = { postedAt: new Date().toISOString(), runDate: today, weekStart: week, weekEnd: C.addDays(week, 6), status: 'sent' };

  let text, failed = false;
  try {
    const result = C.audit(C.fromCsvData(data, week), JSON.parse(JSON.stringify(S)));
    text = A.summary(result, S);
    entry.counts = result.counts;
  } catch (err) {
    failed = true;
    text = A.failure(asked ? 'Week of ' + week : 'Demo week', today, err);
    entry.status = 'failed';
    entry.error = err.message;
  }
  entry.parts = [text];
  console.log('\n--- message (' + text.length + ' chars) ---\n' + text);

  if (!url) {
    if (!failed) entry.status = 'dry-run';
    console.log('\nNo DISCORD_WEBHOOK_URL set: dry run, nothing posted.');
  } else if (!A.isWebhook(url)) {
    failed = true; entry.status = 'failed'; entry.error = 'DISCORD_WEBHOOK_URL is not a Discord or Slack webhook.';
    console.error(entry.error);
  } else {
    try { await post(url, text); console.log('\nPosted.'); } catch (err) {
      failed = true; entry.status = 'failed'; entry.error = 'Post failed after one retry (' + err.message + ').';
      console.error('\n' + entry.error);
    }
  }

  fs.mkdirSync(path.dirname(FEED_FILE), { recursive: true });
  fs.writeFileSync(FEED_FILE, JSON.stringify(A.addToFeed(readFeed(), entry), null, 2) + '\n');
  if (failed) process.exit(2);
}

main().catch((err) => { console.error(err); process.exit(1); });
