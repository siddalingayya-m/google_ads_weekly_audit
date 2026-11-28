/*
 * Logic tests. Run with: ruby scripts/build.rb test
 * Every check is tested on hand-made cases at its exact threshold edge.
 */
var passed = 0, failed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; print('FAIL: ' + name); } }
function eq(a, b, name) { ok(a === b, name + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }
function near(a, b, name) { ok(a !== null && Math.abs(a - b) < 1e-9, name + ' (got ' + a + ', want ' + b + ')'); }
function S() { return JSON.parse(JSON.stringify(AuditSettings)); }
var C = AuditCore;

/* ---------- hand-made week bundles ---------- */
function camp(o) {
  var c = { id: 'C1', name: 'Camp_1', bidStrategy: '', product: 'P1', targetCpa: null, dailyBudget: 1000, budgetWeek: 7000,
    spend: 7000, impressions: 1000, clicks: 100, conversions: 10, isImpr: 1000, eligible: 2000,
    lostRankElig: 200, lostBudgetElig: 200 };
  for (var k in o) c[k] = o[k];
  return c;
}
function grp(o) {
  var g = { id: 'G1', name: 'C1_AS01_P1', campaignId: 'C1', campaignName: 'Camp_1', status: 'Enabled', activeAds: 3,
    spend: 7000, impressions: 1000, clicks: 100, conversions: 10 };
  for (var k in o) g[k] = o[k];
  return g;
}
function kw(o) {
  var k = { campaignId: 'C1', adGroupId: 'G1', adGroupName: 'C1_AS01_P1', campaignName: 'Camp_1', product: 'P1',
    keyword: 'product 1 plans', matchType: 'Phrase', status: 'Enabled', spend: 1000, impressions: 100, clicks: 10,
    conversions: 1, qs: 7, exp_ctr: 'Average', ad_relevance: 'Average', landing_page_exp: 'Average' };
  for (var x in o) k[x] = o[x];
  return k;
}
function bundle(c, g, k, start) {
  start = start || '2026-10-19';
  return { start: start, end: C.addDays(start, 6), campaigns: c || [camp({})], adGroups: g || [], keywords: k || [], dailySpend: {} };
}
function run(b, settings, asOf, prev) {
  return C.audit({ asOf: asOf || '2026-12-31', cur: b, prev: prev || null }, settings || S());
}
function checks(r, name) { return r.findings.filter(function (f) { return f.check === name; }); }
var W = AuditSettings.words;

/* ---------- formatting ---------- */
eq(C.inr(0), '₹0', 'inr 0');
eq(C.inr(999), '₹999', 'inr 999');
eq(C.inr(1000), '₹1,000', 'inr 1,000');
eq(C.inr(124500), '₹1,24,500', 'inr lakh');
eq(C.inr(12345678), '₹1,23,45,678', 'inr crore');
eq(C.inr(1234.6), '₹1,235', 'inr rounds');
eq(C.inr(-5000), '−₹5,000', 'inr negative');
eq(C.inr(null), '–', 'inr null');
eq(C.count(100000), '1,00,000', 'count lakh');
eq(C.pct(0.2346), '23.5%', 'pct 1 decimal');
eq(C.pct(null), '–', 'pct null');
eq(C.num('1,234.5'), 1234.5, 'num strips commas');
eq(C.num(''), null, 'num blank → null');
eq(C.num('abc'), null, 'num junk → null');

/* ---------- safe divide ---------- */
eq(C.div(5, 0), null, 'div by 0 → null');
eq(C.div(5, null), null, 'div by null → null');
eq(C.div(0, 5), 0, 'div 0/5');
var z = run(bundle([camp({ clicks: 0, impressions: 0, conversions: 0, spend: 0, eligible: 0, isImpr: 0, budgetWeek: 0 })]));
eq(z.campaigns[0].ctr, null, 'zero impressions → CTR null');
eq(z.campaigns[0].cpc, null, 'zero clicks → CPC null');
eq(z.campaigns[0].cpa, null, 'zero conversions → CPA null (never ₹0)');
eq(z.campaigns[0].searchIs, null, 'no IS data → IS null');
eq(z.campaigns[0].pacing, null, 'no budget → pacing null');
eq(z.totals.cpa, null, 'totals CPA null with 0 conversions');

/* ---------- dates ---------- */
eq(C.lastFullWeek('2026-10-31'), '2026-10-19', 'Saturday → last full week starts the Monday before');
eq(C.lastFullWeek('2026-10-25'), '2026-10-19', 'Sunday → that week is complete');
eq(C.lastFullWeek('2026-10-26'), '2026-10-19', 'Monday → previous week');
eq(C.niceRange('2026-10-19', '2026-10-25'), '19–25 Oct 2026', 'range same month');
eq(C.niceRange('2026-09-28', '2026-10-04'), '28 Sep – 4 Oct 2026', 'range across months');
eq(C.niceRange('2025-12-29', '2026-01-04'), '29 Dec 2025 – 4 Jan 2026', 'range across years');
ok(C.isMonday('2026-10-19') && !C.isMonday('2026-10-20') && !C.isMonday('19-10-2026'), 'isMonday');

/* ---------- campaign checks at exact edges ---------- */
// Budget-limited: > 30% lost IS (budget). eligible 2000 → 600 = exactly 30%.
eq(checks(run(bundle([camp({ lostBudgetElig: 600 })])), W.budgetLimited.check).length, 0, 'budget: exactly 30% does not fire');
var b1 = checks(run(bundle([camp({ lostBudgetElig: 602 })])), W.budgetLimited.check);
eq(b1.length, 1, 'budget: 30.1% fires');
eq(b1[0] && b1[0].sev, 'fix', 'budget: severity fix now');
ok(b1[0] && /Lost IS \(budget\) 30\.1%/.test(b1[0].evidence), 'budget: evidence shows the number');

// Losing on rank: > 50%.
eq(checks(run(bundle([camp({ lostRankElig: 1000 })])), W.rankLimited.check).length, 0, 'rank: exactly 50% does not fire');
eq(checks(run(bundle([camp({ lostRankElig: 1002 })])), W.rankLimited.check).length, 1, 'rank: 50.1% fires');
var rk = checks(run(bundle([camp({ lostRankElig: 1500 })], [], [kw({ qs: 3 }), kw({ qs: 4, keyword: 'b' }), kw({ qs: 5, keyword: 'c' })])), W.rankLimited.check)[0];
ok(rk && /2 keywords with QS ≤ 4/.test(rk.evidence), 'rank: counts weak-QS keywords in the campaign');

// CPA over target: CPA > target × 1.2. Target 500, 10 conv → spend 6000 = exactly 1.2×.
eq(checks(run(bundle([camp({ targetCpa: 500, spend: 6000 })])), W.cpaOverTarget.check).length, 0, 'cpa: exactly +20% does not fire');
var cp = checks(run(bundle([camp({ targetCpa: 500, spend: 6010 })])), W.cpaOverTarget.check);
eq(cp.length, 1, 'cpa: +20.2% fires');
near(cp[0] && cp[0].atStake, 1010, 'cpa: at stake = spend above target');
eq(checks(run(bundle([camp({ targetCpa: null, spend: 99999 })])), W.cpaOverTarget.check).length, 0, 'cpa: no target → no check');
eq(checks(run(bundle([camp({ targetCpa: 500, spend: 9000, conversions: 0 })])), W.cpaOverTarget.check).length, 0, 'cpa: no conversions → not this check');

// Spend, no conversions: spend > 5000 and 0 conv.
eq(checks(run(bundle([camp({ spend: 5000, conversions: 0 })])), W.campaignNoConv.check).length, 0, 'no-conv campaign: exactly ₹5,000 does not fire');
eq(checks(run(bundle([camp({ spend: 5000.01, conversions: 0 })])), W.campaignNoConv.check).length, 1, 'no-conv campaign: ₹5,000.01 fires');
eq(checks(run(bundle([camp({ spend: 9000, conversions: 0.1 })])), W.campaignNoConv.check).length, 0, 'no-conv campaign: 0.1 conv does not fire');

/* ---------- ad group checks ---------- */
eq(checks(run(bundle(null, [grp({ activeAds: 2 })])), W.fewAds.check).length, 0, 'few ads: 2 ads does not fire');
eq(checks(run(bundle(null, [grp({ activeAds: 1 })])), W.fewAds.check).length, 1, 'few ads: 1 ad fires');
eq(checks(run(bundle(null, [grp({ activeAds: 0 })])), W.fewAds.check).length, 1, 'few ads: 0 ads fires');
eq(checks(run(bundle(null, [grp({ activeAds: null })])), W.fewAds.check).length, 0, 'few ads: unknown count is skipped, not called 0');

// Weak CTR: campaign CTR 10% → ad group below 7% fires (needs ≥ 100 impressions).
eq(checks(run(bundle(null, [grp({ clicks: 70 })])), W.weakCtr.check).length, 0, 'weak CTR: exactly 30% below does not fire');
eq(checks(run(bundle(null, [grp({ clicks: 69 })])), W.weakCtr.check).length, 1, 'weak CTR: 31% below fires');
eq(checks(run(bundle(null, [grp({ clicks: 1, impressions: 99 })])), W.weakCtr.check).length, 0, 'weak CTR: under 100 impressions skipped');
eq(checks(run(bundle(null, [grp({ clicks: 6, impressions: 100 })])), W.weakCtr.check).length, 1, 'weak CTR: 100 impressions is enough');

/* ---------- keyword checks ---------- */
eq(checks(run(bundle(null, [], [kw({ qs: 5 })])), W.lowQs.check).length, 0, 'QS 5 does not fire');
var q4 = run(bundle(null, [], [kw({ qs: 4, exp_ctr: 'Above average', ad_relevance: 'Below average', landing_page_exp: 'Below average' })]));
eq(checks(q4, W.lowQs.check).length, 1, 'QS 4 fires');
ok(/^Relevance: /.test(checks(q4, W.lowQs.check)[0].fix), 'QS fix names the weakest part first');
ok(/also weak: landing page/.test(checks(q4, W.lowQs.check)[0].fix), 'QS fix lists the other weak part');
eq(q4.keywords[0].qsReason, 'Relevance', 'keyword gets a one-word QS reason');
var qa = checks(run(bundle(null, [], [kw({ qs: 4 })])), W.lowQs.check)[0];
ok(/all are only average/.test(qa.fix), 'QS with no below-average part says so');
eq(checks(run(bundle(null, [], [kw({ qs: null })])), W.lowQs.check).length, 0, 'missing QS is skipped');

eq(checks(run(bundle(null, [], [kw({ spend: 2000, conversions: 0 })])), W.keywordNoConv.check).length, 0, 'kw no-conv: exactly ₹2,000 does not fire');
eq(checks(run(bundle(null, [], [kw({ spend: 2000.5, conversions: 0 })])), W.keywordNoConv.check).length, 1, 'kw no-conv: ₹2,000.50 fires');
eq(checks(run(bundle(null, [], [kw({ spend: 9000, conversions: 0.99 })])), W.keywordNoConv.check).length, 1, 'kw: 0.99 conversions fires');
eq(checks(run(bundle(null, [], [kw({ spend: 9000, conversions: 1 })])), W.keywordNoConv.check).length, 0, 'kw: exactly 1 conversion does not fire');
eq(checks(run(bundle(null, [], [kw({ spend: 2000, conversions: 0.5 })])), W.keywordNoConv.check).length, 0, 'kw: under 1 conv but exactly ₹2,000 does not fire');

/* ---------- duplicates ---------- */
var dupe = run(bundle(null, [], [
  kw({ adGroupId: 'G1', adGroupName: 'C1_AS01_P1', spend: 3000, conversions: 3 }),       // CPA 1000
  kw({ adGroupId: 'G2', adGroupName: 'C1_AS02_P1', spend: 2000, conversions: 4 }),       // CPA 500 → keep
  kw({ adGroupId: 'G3', adGroupName: 'C1_AS03_P2', product: 'P2', spend: 5000 }),        // other product: allowed
  kw({ adGroupId: 'G4', adGroupName: 'C1_AS04_P1', matchType: 'Exact', spend: 100 })     // other match type: allowed
]));
var dd = checks(dupe, W.duplicate.check);
eq(dd.length, 1, 'duplicate: one finding per keyword + match type + product');
ok(dd[0] && /in 2 ad groups/.test(dd[0].item), 'duplicate: names how many ad groups');
ok(dd[0] && /Keep it in C1_AS02_P1/.test(dd[0].fix), 'duplicate: keeps the lowest-CPA copy');
near(dd[0] && dd[0].atStake, 3000, 'duplicate: at stake = spend in the copies to pause');
eq(dd[0] && dd[0].sev, 'tidy', 'duplicate: severity tidy up');
eq(checks(run(bundle(null, [], [kw({ adGroupId: 'G1' }), kw({ adGroupId: 'G1' })])), W.duplicate.check).length, 0,
  'duplicate: same ad group twice is not a duplicate');
eq(checks(run(bundle(null, [], [kw({ keyword: 'Product 1  Plans', adGroupId: 'G9' }), kw({})])), W.duplicate.check).length, 1,
  'duplicate: case and spaces ignored');

/* ---------- maturing note ---------- */
var mb = bundle();
mb.dailySpend = { '2026-10-19': 100, '2026-10-20': 100, '2026-10-21': 100, '2026-10-22': 100, '2026-10-23': 100, '2026-10-24': 250, '2026-10-25': 250 };
var mat = checks(run(mb, S(), '2026-10-31'), W.maturing.check);
eq(mat.length, 1, 'maturing: fires when the week ended under 7 days ago');
ok(mat[0] && /24–25 Oct hold 50%/.test(mat[0].evidence), 'maturing: share of spend in the last 2 days');
ok(mat[0] && /1 Nov 2026/.test(mat[0].fix), 'maturing: says when numbers are final');
eq(checks(run(mb, S(), '2026-11-01'), W.maturing.check).length, 0, 'maturing: quiet once 7 days have passed');

/* ---------- switches, sorting, status chips ---------- */
var off = S(); off.checks.budgetLimited.on = false;
eq(checks(run(bundle([camp({ lostBudgetElig: 900 })]), off), W.budgetLimited.check).length, 0, 'a switched-off check never fires');
ok(run(bundle(), off).checksRun.indexOf('budgetLimited') < 0, 'checksRun leaves out switched-off checks');
var mix = run(bundle([camp({ lostBudgetElig: 900, lostRankElig: 1100 })], [grp({ activeAds: 1, spend: 99999 })],
  [kw({ qs: 2, spend: 50 }), kw({ qs: 3, spend: 500, keyword: 'x' })]));
eq(mix.findings.map(function (f) { return f.sev; }).join(','), 'fix,fix,fix,fix,improve', 'sorted by severity first');
ok(mix.findings[2].atStake >= mix.findings[3].atStake, 'then by spend at stake');
eq(mix.campaigns[0].worst, 'fix', 'campaign status chip = worst finding');

/* ---------- week-on-week ---------- */
var prev = bundle([camp({ spend: 5000, clicks: 80, conversions: 10, isImpr: 900, eligible: 3000 })], [], [], '2026-10-12');
var wk = run(bundle([camp({ spend: 6000, clicks: 100, conversions: 12 })]), S(), '2026-12-31', prev);
near(wk.wow.spend, 0.2, 'wow spend +20%');
near(wk.wow.cpa, 0, 'wow CPA unchanged (500 → 500)');
near(wk.wow.searchIs, 0.5 - 0.3, 'wow IS in points');
eq(run(bundle()).wow.spend, null, 'no previous week → change is blank');

/* ---------- CSV parsing and the data adapter ---------- */
var parsed = C.parseCsv('a,b,c\r\n1,"x, y",""\n2,"say ""hi""",z\n\n');
eq(parsed.length, 2, 'csv rows (blank line skipped)');
eq(parsed[0].b, 'x, y', 'csv quoted comma');
eq(parsed[1].b, 'say "hi"', 'csv escaped quotes');

var tiny = {
  campaignDays: [
    { date: '2026-10-19', campaign_id: 'C1', daily_budget: '1000', spend: '900', impressions: '100', clicks: '10', search_is: '50', lost_is_rank: '30', lost_is_budget: '20' },
    { date: '2026-10-20', campaign_id: 'C1', daily_budget: '1200', spend: '1100', impressions: '100', clicks: '10', search_is: '25', lost_is_rank: '60', lost_is_budget: '15' },
    { date: '2026-10-26', campaign_id: 'C1', daily_budget: '1200', spend: '1', impressions: '1', clicks: '0', search_is: '', lost_is_rank: '', lost_is_budget: '' }
  ],
  adGroupDays: [
    { date: '2026-10-19', platform: 'Google', tracking_code: 'CM1', spend: '900', impressions: '100', clicks: '10', conversions: '1.5' },
    { date: '2026-10-20', platform: 'Bing', tracking_code: 'CM1', spend: '50', impressions: '5', clicks: '1', conversions: '9' }
  ],
  keywords: [{ week_start: '2026-10-19', campaign_id: 'C1', adset_name: 'C1_AS01_P1', tracking_code: 'CM1', keyword: 'a', match_type: 'Exact match', status: 'Enabled', impressions: '100', clicks: '10', cost: '900', conversions: '1.5', quality_score: '', exp_ctr: '', ad_relevance: '', landing_page_exp: '' }],
  ads: [{ tracking_code: 'CM1', campaign_id: 'C1', adset_name: 'C1_AS01_P1', active_ads: '1' }],
  campaigns: [{ campaign_id: 'C1', campaign_name: 'Google_Generic_P1_C1', product: 'P1', bid_strategy: 'Target CPA', target_cpa: '1200' }],
  codes: [{ tracking_code: 'CM1', campaign_id: 'C1', adset_name: 'C1_AS01_P1' }]
};
var ti = C.fromCsvData(tiny, '2026-10-19');
var tc = C.audit(ti, S()).campaigns[0];
eq(ti.asOf, '2026-10-26', 'asOf = last data day');
near(tc.searchIs, 200 / 600, 'weekly IS weighted by eligible impressions');
near(tc.lostIsRank, (200 * 0.3 + 400 * 0.6) / 600, 'weekly lost IS (rank) weighted the same way');
eq(tc.dailyBudget, 1200, 'daily budget = latest day in the week');
eq(tc.budgetWeek, 2200, 'week budget = sum of daily budgets');
near(tc.conversions, 1.5, 'campaign conversions from Google ad groups only (Bing ignored)');
eq(ti.cur.keywords[0].matchType, 'Exact', 'match type shortened');
eq(ti.cur.keywords[0].qs, null, 'blank QS → null');
eq(ti.prev, null, 'no data for the week before → no comparison');
var threw = '';
try { C.fromCsvData(tiny, '2026-10-20'); } catch (e) { threw = e.message; }
ok(/Monday/.test(threw), 'non-Monday week is refused');
threw = '';
try { C.fromCsvData(tiny, '2026-10-26'); } catch (e) { threw = e.message; }
ok(/not over yet/.test(threw), 'unfinished week is refused');

/* ---------- the real dummy data: latest full week ---------- */
var P = function (f) { return C.parseCsv(readFile('data/' + f + '.csv')); };
var real = { campaignDays: P('campaign_is_daily'), adGroupDays: P('search_daily'), keywords: P('keywords_weekly'),
  ads: P('ads_per_adgroup'), campaigns: P('dim_campaigns'), codes: P('dim_tracking_codes') };
var rin = C.fromCsvData(real, 'auto');
var rr = C.audit(rin, S());
eq(rr.period, '19–25 Oct 2026', 'real: audits the last full week');
eq(rin.weeks[rin.weeks.length - 1], '2024-11-04', 'real: first week offered is the first full one');
eq(JSON.stringify(rr.rowCounts), '{"campaigns":6,"adGroups":16,"keywords":88}', 'real: rows');
var kwSpend = 0, agSpend = 0, cSpend = 0;
rr.keywords.forEach(function (k) { kwSpend += k.spend; });
rr.adGroups.forEach(function (g) { agSpend += g.spend; });
rr.campaigns.forEach(function (c) { cSpend += c.spend; });
ok(Math.abs(agSpend - cSpend) < 1, 'real: ad group spend adds up to campaign spend');
ok(Math.abs(kwSpend - agSpend) / agSpend < 0.01, 'real: keyword spend adds up to ad group spend (within 1%)');
eq(rr.counts.fix, 23, 'real: 23 fix-now (3 rank + 20 low QS)');
eq(rr.counts.improve, 3, 'real: 3 improve (single-ad ad groups)');
eq(rr.counts.tidy, 19, 'real: 19 duplicate keywords within a product');
eq(rr.counts.note, 1, 'real: maturing note');
eq(rr.findings[0].item, 'Google_Generic_P1_C05', 'real: biggest fix is C05 losing on rank');

/* ---------- layout model sanity (every tab, several weeks) ---------- */
['auto', '2026-10-12', '2025-06-02', '2024-11-04'].forEach(function (w) {
  var res = C.audit(C.fromCsvData(real, w), S());
  var built = AuditLayout.build(res, S(), '27 Nov 2026, 10:00');
  built.tabs.forEach(function (t) {
    var good = t.rows.every(function (r) { return r.length === t.widths.length; });
    ok(good, w + ' ' + t.name + ': every row has one cell per column');
    ok(t.rows.every(function (r) { return r.every(function (c) { return built.styles[c.s]; }); }), w + ' ' + t.name + ': every style exists');
    ok(t.merges.every(function (m) { return m.row < t.rows.length && m.col + m.cols <= t.widths.length; }), w + ' ' + t.name + ': merges inside the grid');
    ok(t.merges.every(function (m) { return !(m.col < t.freezeCols && m.col + m.cols > t.freezeCols) && !(m.row < t.freezeRows && m.row + m.rows > t.freezeRows); }),
      w + ' ' + t.name + ': no merge crosses a frozen line (Sheets refuses those)');
    ok(AuditLayout.TAB_NAMES.indexOf(t.name) >= 0, w + ' ' + t.name + ': known tab name');
  });
  var fRows = built.tabs[1].rows.length - 4;
  eq(fRows, Math.max(res.findings.length, 1), w + ': Findings has one row per finding');
});
var emptyB = AuditLayout.build(run(bundle([])), S(), 'now');
ok(/nothing to audit/.test(JSON.stringify(emptyB.tabs[0].rows)), 'empty week: Scorecard says so');
var clean = AuditLayout.build(run(bundle([camp({})])), S(), 'now');
ok(/Every check passed/.test(JSON.stringify(clean.tabs[1].rows)), 'no findings: Findings says every check passed');


/* ---------- detail tabs: links, colour scale, run log ---------- */
var K = AuditSettings.colors, L = AuditLayout;
var sc = L.scaler([100, 200, 300, 400, 500], false, K);           // lower is better (CPA)
eq(sc(300), null, 'scale: the median stays white');
eq(sc(100), K.coolBg, 'scale: best value gets full cool blue');
eq(sc(500), K.warmBg, 'scale: weakest value gets full warm peach');
eq(sc(null), null, 'scale: missing value has no fill');
eq(L.scaler([5, 5, 5], true, K)(5), null, 'scale: all-equal values stay white');
eq(L.mix('#000000', '#FFFFFF', 0.5), '#808080', 'colour mix halfway');

var linked = run(bundle([camp({ lostRankElig: 1200 }), camp({ id: 'C2', name: 'Camp_2' })], [grp({ activeAds: 1 })], [
  kw({ qs: 3 }), kw({ adGroupId: 'G2', adGroupName: 'C2_AS01_P1', campaignId: 'C2', spend: 10, conversions: 2 })]));
var c1 = linked.campaigns[0], c2 = linked.campaigns[1];
eq(c1.issues.length, 1, 'campaign row: only its own campaign-level issue');
eq(c1.allIssues.length, 4, 'campaign status counts everything inside it (rank, ad group, QS, duplicate)');
eq(c2.worst, 'tidy', 'a duplicate across two campaigns marks both');
eq(linked.adGroups[0].issues[0].check, W.fewAds.check, 'ad group row gets its own issue');
eq(linked.keywords[0].issues.length, 2, 'keyword row gets both its QS and duplicate issues');
eq(linked.keywords[1].issues.length, 1, 'the other copy gets the duplicate issue too');
near(linked.adGroups[0].ctrVsCampaign, 0, 'CTR vs campaign = 0 when equal');

var ent = L.logEntry(mix, '1 Nov 2026, 09:00');
ok(ent.ok && ent.fix === 4 && /^Top fix: /.test(ent.details), 'log entry from a finished audit');
var bad = L.failedEntry('1 Nov 2026, 09:00', 'Last full week', new Error('boom'));
ok(!bad.ok && /Nothing was changed\. Reason: boom/.test(bad.details), 'log entry for a failed run');
var lt = L.runLogTab([ent, bad], S());
var back = L.entriesFromRows(lt.rows.slice(4).map(function (r) { return r.map(function (c) { return c.v === null ? '–' : c.v; }); }));
eq(JSON.stringify(back), JSON.stringify([ent, bad]), 'run log rows read back into the same entries');
var many = [];
for (var m = 0; m < 205; m++) many.push(ent);
eq(L.runLogTab(many, S()).rows.length, 4 + AuditSettings.logKeep, 'run log keeps the latest ' + AuditSettings.logKeep + ' runs');

var nc = AuditLayout.build(run(bundle([camp({ conversions: 0 })], [grp({ conversions: 0 })], [kw({ conversions: 0 })])), S(), 'now');
var ncText = JSON.stringify(nc.tabs.slice(2));
eq((ncText.match(/No conv\./g) || []).length, 4, '"No conv." in place of CPA on campaign, total, ad group and keyword');
/* ---------- chat messages ---------- */
var A = AuditAlerts;
var msgReal = A.summary(rr, S());
ok(msgReal.indexOf('🩺 **Google Ads Weekly Audit** · 19–25 Oct 2026') === 0, 'summary: title and week first');
ok(/🔴 23 fix now · 🟠 3 improve · 🟡 19 tidy up/.test(msgReal), 'summary: issue counts');
ok(/Spend ₹4,69,599 \(▲ 0\.8%\)/.test(msgReal), 'summary: spend with lakh commas and change');
ok(/1\. 🔴 `Google_Generic_P1_C05` · losing on rank \(Lost IS \(rank\) 57\.0%\)/.test(msgReal), 'summary: top fix with its key number');
ok((msgReal.match(/^\d\. /gm) || []).length === 3, 'summary: top 3 fixes');
ok((msgReal.match(/same fix as above/g) || []).length === 2, 'summary: a repeated fix is not written out again');
ok(/…and 43 more on the 🚩 Findings tab\./.test(msgReal), 'summary: points to the rest');
ok(/ℹ️ 24–25 Oct hold 29%/.test(msgReal), 'summary: maturing note');
ok(msgReal.length <= A.LIMIT, 'summary fits one Discord message (' + msgReal.length + ' chars)');
ok(/✅ Every check passed/.test(A.summary(run(bundle([camp({})])), S())), 'summary: clean week says so');
ok(/nothing to audit/.test(A.summary(run(bundle([])), S())), 'summary: empty week says so');
var longR = run(bundle([camp({})], [], [kw({ qs: 2, keyword: new Array(300).join('x') })]));
ok(A.summary(longR, S()).length <= A.LIMIT, 'summary: very long names are cut to fit');
var fl = A.failure('Last full week', '1 Nov 2026, 09:00', new Error('Missing data tab'));
ok(/^⛔ \*\*Google Ads Weekly Audit failed\*\*/.test(fl) && /Reason: Missing data tab/.test(fl), 'failure message with reason');
ok(/📄 https:\/\/x/.test(A.summary(rr, S(), { sheetUrl: 'https://x' })), 'summary: optional sheet link');

eq(JSON.stringify(A.payload('https://hooks.slack.com/services/A/B/C', '**Hi** there')), '{"text":"*Hi* there"}', 'Slack payload uses *bold*');
var dp = A.payload('https://discord.com/api/webhooks/1/x', '**Hi**');
ok(dp.content === '**Hi**' && dp.allowed_mentions.parse.length === 0, 'Discord payload: content, no mentions');
ok(A.isWebhook('https://discord.com/api/webhooks/123456/aBc-_d'), 'Discord webhook accepted');
ok(A.isWebhook('https://hooks.slack.com/services/T0/B0/xyz'), 'Slack webhook accepted');
ok(!A.isWebhook('https://example.com/api/webhooks/1/x') && !A.isWebhook('http://discord.com/api/webhooks/1/x') && !A.isWebhook(''),
  'anything else refused');

/* ---------- weekly demo bot ---------- */
var wk2 = rin.weeks;
eq(A.demoWeekFor('2026-11-30', wk2), '2025-11-24', 'Monday 30 Nov 2026 replays 24–30 Nov 2025');
eq(A.demoWeekFor('2026-11-02', wk2), '2025-10-27', 'Monday 2 Nov 2026 replays 27 Oct – 2 Nov 2025');
eq(A.demoWeekFor('2026-10-26', wk2), '2026-10-19', 'inside the data: the real last week');
ok(C.isMonday(A.demoWeekFor('2027-03-17', wk2)), 'any day gives a Monday');
eq(A.demoWeekFor('2030-01-01', []), null, 'no weeks → nothing');
var feed = { posts: [] };
for (var fi = 0; fi < 60; fi++) feed = A.addToFeed(feed, { postedAt: 't' + fi });
ok(feed.posts.length === 52 && feed.posts[0].postedAt === 't59' && feed.updated === 't59', 'feed keeps 52 posts, newest first');

print((failed ? 'FAIL ' : '') + 'Logic tests: ' + passed + ' passed, ' + failed + ' failed');
