/*
 * Google Sheets writer tests, against a small fake of SpreadsheetApp.
 * Checks: one batch write per tab, number formats, merges, filters, and that a
 * failed data read leaves every audit tab untouched.
 */
var passed = 0, failed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; print('FAIL: ' + name); } }


var RAW = {
  campaignDays: grid('campaign_is_daily'), adGroupDays: grid('search_daily'), keywords: grid('keywords_weekly'),
  ads: grid('ads_per_adgroup'), campaigns: grid('dim_campaigns'), codes: grid('dim_tracking_codes')
};
function rawSheets(skip) {
  return Object.keys(GAWA_RAW_TABS).filter(function (k) { return k !== skip; })
    .map(function (k) { return new FakeSheet(GAWA_RAW_TABS[k], RAW[k]); });
}

/* ---------- 1. a normal run ---------- */
book = new FakeBook(rawSheets());
var res = auditLastWeek();
var score = book.getSheetByName('🩺 Scorecard'), find = book.getSheetByName('🚩 Findings');
ok(score && find, 'Scorecard and Findings tabs created');
ok(res.period === '19–25 Oct 2026', 'audits the last full week');
['🩺 Scorecard', '🚩 Findings'].forEach(function (n) {
  var writes = calls.filter(function (c) { return c[0] === n && c[1] === 'setValues'; }).length;
  ok(writes === 1, n + ': written in one batch (got ' + writes + ' writes)');
  var order = calls.filter(function (c) { return c[0] === n; }).map(function (c) { return c[1]; });
  ok(order.indexOf('setNumberFormats') < order.indexOf('setValues'), n + ': formats set before values');
  ok(order.indexOf('clearRules') >= 0, n + ': colour rules rebuilt each run');
});
ok(find.values.length === res.findings.length + 4, 'Findings: one row per finding plus 4 header rows');
ok(find.filter && find.filter[0] === 4, 'Findings: filter starts on the header row');
ok(find.frozenR === 4 && find.frozenC === 1, 'Findings: header rows and first column frozen');
ok(find.formats[4][6] === GAWA_FORMATS.inr, 'Findings: spend at stake uses the ₹ lakh format');
ok(typeof find.values[4][6] === 'number', 'Findings: money written as a number, not text');
ok(/₹"##\\,##\\,##0/.test(GAWA_FORMATS.inr), 'lakh format groups by two digits');
ok(score.merges.length > 5, 'Scorecard: merged title and section cells');
ok(score.tab === AuditSettings.colors.amber, 'tabs get the amber tab colour');
ok(book.active === score, 'Scorecard opens after the run');
var kpiRow = score.values.filter(function (r) { return r[1] === 'Spend'; })[0];
ok(kpiRow && typeof kpiRow[2] === 'number' && score.formats[score.values.indexOf(kpiRow)][2] === GAWA_FORMATS.inr, 'Scorecard: spend is a ₹ number');
var dashes = 0;
find.values.forEach(function (r, i) { if (r[6] === '–') { dashes++; ok(find.formats[i][6] === '@', 'missing money shown as text dash'); } });
ok(dashes === res.counts.note, 'notes have no money at stake (shown as –)');

/* ---------- 2. detail tabs ---------- */
var camps = book.getSheetByName('📣 Campaigns'), groups = book.getSheetByName('🧩 Ad Groups'),
    kws = book.getSheetByName('🔑 Keywords'), logSh = book.getSheetByName('🧾 Run Log');
ok(camps && groups && kws && logSh, 'all 6 tabs created');
ok(camps.values.length === 4 + res.campaigns.length + 2, 'Campaigns: one row per campaign, a gap and a total row');
ok(camps.filter && camps.filter[0] === 4 && camps.filter[1] === res.campaigns.length + 1, 'Campaigns: filter covers header + campaigns, not the total');
ok(camps.frozenC === 2, 'Campaigns: status and name frozen');
ok(camps.values[camps.values.length - 1][0] === 'All campaigns', 'Campaigns: total row last');
ok(groups.values.length === 4 + res.adGroups.length, 'Ad Groups: one row per ad group');
ok(kws.values.length === 4 + res.keywords.length, 'Keywords: one row per keyword');
var scaled = 0;
kws.bgs.forEach(function (r) { r.forEach(function (b) { if (b && /^#[0-9A-F]{6}$/.test(b) && b !== AuditSettings.colors.band) scaled++; }); });
ok(scaled > 20, 'Keywords: colour fills reach the sheet (' + scaled + ' coloured cells)');
var cpaCol = 11, noConvOk = true;
kws.values.slice(4).forEach(function (r) { if (r[cpaCol] === 0) noConvOk = false; });
ok(noConvOk, 'Keywords: CPA is never written as ₹0');

/* ---------- 3. Run Log ---------- */
ok(logSh.values.length === 5, 'Run Log: header rows + 1 run');
ok(/OK/.test(logSh.values[4][2]) && logSh.values[4][1] === '19–25 Oct 2026', 'Run Log: first run logged as OK');

/* ---------- 4. a re-run replaces the tabs and adds a log row ---------- */
calls = [];
auditLastWeek();
ok(calls.filter(function (c) { return c[1] === 'insertSheet'; }).length === 0, 're-run reuses the existing tabs');
ok(calls.filter(function (c) { return c[0] === '🚩 Findings' && c[1] === 'clear'; }).length === 1, 're-run clears the tab first');
ok(book.getSheetByName('🧾 Run Log').values.length === 6, 're-run adds a second log row (newest first)');

/* ---------- 5. failure: a bad week writes only the Run Log ---------- */
calls = [];
var before = book.getSheetByName('🚩 Findings').values;
var msg = '';
try { gawaRun_('2026-10-26'); } catch (e) { msg = e.message; }
ok(/not over yet/.test(msg), 'unfinished week: the error still reaches the user');
ok(calls.every(function (c) { return c[0] === '🧾 Run Log'; }), 'unfinished week: only the Run Log is written');
ok(book.getSheetByName('🚩 Findings').values === before, 'unfinished week: Findings keeps its last good version');
var lg = book.getSheetByName('🧾 Run Log').values;
ok(lg.length === 7 && /Failed/.test(lg[4][2]) && /not over yet/.test(lg[4][11]), 'unfinished week: a Failed row with the reason, on top');

/* ---------- 6. failure: a missing data tab on a fresh sheet ---------- */
book = new FakeBook(rawSheets('keywords'));
calls = [];
msg = '';
try { auditLastWeek(); } catch (e) { msg = e.message; }
ok(/"keywords_weekly"/.test(msg) && /data\/keywords_weekly\.csv/.test(msg), 'missing data tab: clear error naming the tab');
ok(calls.every(function (c) { return c[0] === '🧾 Run Log'; }), 'missing data tab: no audit tab created');
ok(!book.getSheetByName('🚩 Findings'), 'missing data tab: Findings never created');

/* ---------- 7. chat alerts ---------- */
book = new FakeBook(rawSheets()); posts = []; userProps = {}; webhookCodes = [];
auditLastWeek();
ok(posts.length === 0, 'no webhook saved: nothing posted, run still works');
userProps[GAWA_WEBHOOK_KEY] = 'https://discord.com/api/webhooks/123456/abc-DEF_ghi';
auditLastWeek();
ok(posts.length === 1 && /Google Ads Weekly Audit\*\* · 19–25 Oct 2026/.test(posts[0].body.content), 'summary posted to Discord');
ok(posts[0] && /🔴 23 fix now · 🟠 3 improve · 🟡 19 tidy up/.test(posts[0].body.content), 'summary has the issue counts');
ok(posts[0] && posts[0].body.allowed_mentions && posts[0].body.allowed_mentions.parse.length === 0, 'summary can never ping anyone');
posts = [];
try { gawaRun_('2026-10-26'); } catch (e) { /* expected */ }
ok(posts.length === 1 && /failed/.test(posts[0].body.content) && /not over yet/.test(posts[0].body.content), 'failure alert posted with the reason');
posts = []; webhookCodes = [500, 500]; logged = [];
var survived = true;
try { auditLastWeek(); } catch (e) { survived = false; }
ok(survived && posts.length === 2, 'chat down: one retry, then the run still finishes');
ok(logged.some(function (l) { return /HTTP 500/.test(l); }), 'chat down: the failure is logged');
posts = []; userProps[GAWA_WEBHOOK_KEY] = 'https://example.com/steal';
auditLastWeek();
ok(posts.length === 0, 'a non-Discord/Slack URL is never posted to');
userProps = {};

print((failed ? 'FAIL ' : '') + 'Sheet writer tests: ' + passed + ' passed, ' + failed + ' failed');
