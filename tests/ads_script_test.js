/*
 * Google Ads Script tests, against a fake Google Ads account built from the dummy data.
 * The real-account path must give the same audit as the dummy-data path.
 */
var passed = 0, failed = 0;
function ok(cond, name) { if (cond) passed++; else { failed++; print('FAIL: ' + name); } }
var C = AuditCore;

/* ---------- 1. mapping on hand-made report rows ---------- */
var m = gaRowsToData_({
  campaignDays: [{
    segments: { date: '2026-10-19' },
    campaign: { id: 111, name: 'Search_A', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', maximizeConversions: { targetCpaMicros: '950000000' } },
    campaignBudget: { amountMicros: '5000000000' },
    metrics: { costMicros: '4321500000', impressions: '1000', clicks: '80', searchImpressionShare: 0.4567,
      searchRankLostImpressionShare: 0.5, searchBudgetLostImpressionShare: 0.0433 }
  }],
  adGroupDays: [
    { segments: { date: '2026-10-19' }, campaign: { id: 111 }, adGroup: { id: 7, name: 'Same name' },
      metrics: { costMicros: '1000000', impressions: '10', clicks: '1', conversions: 0.5 } },
    { segments: { date: '2026-10-19' }, campaign: { id: 111 }, adGroup: { id: 8, name: 'Same name' },
      metrics: { costMicros: '2000000', impressions: '20', clicks: '2', conversions: 1 } }
  ],
  ads: [{ adGroup: { id: 7 } }, { adGroup: { id: 7 } }, { adGroup: { id: 8 } }],
  keywordWeeks: [
    { segments: { week: '2026-10-19' }, campaign: { id: 111 }, adGroup: { id: 7, name: 'Same name' },
      adGroupCriterion: { criterionId: 55, keyword: { text: 'blue shoes', matchType: 'PHRASE' } },
      metrics: { impressions: '6', clicks: '1', costMicros: '600000', conversions: 0.2 } },
    { segments: { week: '2026-10-19' }, campaign: { id: 111 }, adGroup: { id: 7, name: 'Same name' },
      adGroupCriterion: { criterionId: 55, keyword: { text: 'blue shoes', matchType: 'PHRASE' } },
      metrics: { impressions: '4', clicks: '0', costMicros: '400000', conversions: 0.3 } }
  ],
  keywordQs: [{ adGroup: { id: 7 }, adGroupCriterion: { criterionId: 55, qualityInfo: { qualityScore: 3,
    searchPredictedCtr: 'BELOW_AVERAGE', creativeQualityScore: 'AVERAGE', postClickQualityScore: 'ABOVE_AVERAGE' } } }]
});
ok(m.campaignDays[0].spend === 4321.5, 'micros → rupees');
ok(m.campaignDays[0].daily_budget === 5000, 'budget micros → rupees');
ok(Math.abs(m.campaignDays[0].search_is - 45.67) < 1e-9, 'IS fraction → points');
ok(m.campaigns[0].bid_strategy === 'Maximize conversions', 'bid strategy in plain words');
ok(m.campaigns[0].target_cpa === 950, 'target CPA read from Maximize conversions too');
ok(m.codes.length === 2 && m.codes[0].tracking_code !== m.codes[1].tracking_code, 'two ad groups with the same name stay apart (ID join)');
ok(m.ads.filter(function (a) { return a.tracking_code === 'AG7'; })[0].active_ads === 2, 'active ads counted per ad group');
ok(m.keywords.length === 1 && m.keywords[0].impressions === 10 && Math.abs(m.keywords[0].cost - 1) < 1e-9, 'split weekly rows added up');
ok(m.keywords[0].match_type === 'Phrase' && m.keywords[0].quality_score === 3, 'match type and QS joined');
ok(m.keywords[0].exp_ctr === 'Below average' && m.keywords[0].landing_page_exp === 'Above average', 'QS parts in plain words');
var empty = gaRowsToData_({});
ok(empty.campaignDays.length === 0 && empty.keywords.length === 0, 'empty account maps to empty data');

/* ---------- 2. a fake account built from the dummy data ---------- */
var D = {};
['campaign_is_daily', 'search_daily', 'keywords_weekly', 'ads_per_adgroup', 'dim_campaigns', 'dim_tracking_codes']
  .forEach(function (f) { D[f] = C.parseCsv(readFile('data/' + f + '.csv')); });
var dim = {}, codeDim = {};
D.dim_campaigns.forEach(function (r) { dim[r.campaign_id] = r; });
D.dim_tracking_codes.forEach(function (r) { codeDim[r.tracking_code] = r; });
var ENUM = { 'Target CPA': 'TARGET_CPA', 'Target impression share': 'TARGET_IMPRESSION_SHARE', 'Maximise conversions': 'MAXIMIZE_CONVERSIONS' };
var ENUMQ = { 'Below average': 'BELOW_AVERAGE', 'Average': 'AVERAGE', 'Above average': 'ABOVE_AVERAGE' };
var agId = function (code) { return Number(code.slice(2)); };
var micros = function (v) { return String(Math.round(Number(v) * 1e6)); };
var frac = function (v) { return v === '' ? null : Number(v) / 100; };
var crit = {}, critN = 1;
var critId = function (code, kw, mt) { var k = code + '|' + kw + '|' + mt; return crit[k] || (crit[k] = critN++); };

function fakeAccount(from, to, qsWeek) {
  var inR = function (d) { return d >= from && d <= to; };
  return {
    campaignDays: D.campaign_is_daily.filter(function (r) { return inR(r.date); }).map(function (r) {
      var d = dim[r.campaign_id];
      var c = { id: r.campaign_id, name: d.campaign_name, biddingStrategyType: ENUM[d.bid_strategy] || 'MANUAL_CPC' };
      if (d.target_cpa) c.targetCpa = { targetCpaMicros: micros(d.target_cpa) };
      return { segments: { date: r.date }, campaign: c, campaignBudget: { amountMicros: micros(r.daily_budget) },
        metrics: { costMicros: micros(r.spend), impressions: r.impressions, clicks: r.clicks,
          searchImpressionShare: frac(r.search_is), searchRankLostImpressionShare: frac(r.lost_is_rank),
          searchBudgetLostImpressionShare: frac(r.lost_is_budget) } };
    }),
    adGroupDays: D.search_daily.filter(function (r) { return inR(r.date) && Number(r.impressions) > 0; }).map(function (r) {
      var cd = codeDim[r.tracking_code];
      return { segments: { date: r.date }, campaign: { id: cd.campaign_id }, adGroup: { id: agId(r.tracking_code), name: cd.adset_name },
        metrics: { costMicros: micros(r.spend), impressions: r.impressions, clicks: r.clicks, conversions: Number(r.conversions) } };
    }),
    ads: [].concat.apply([], D.ads_per_adgroup.map(function (r) {
      var out = []; for (var i = 0; i < Number(r.active_ads); i++) out.push({ adGroup: { id: agId(r.tracking_code) } }); return out;
    })),
    keywordWeeks: D.keywords_weekly.filter(function (r) { return inR(r.week_start); }).map(function (r) {
      return { segments: { week: r.week_start }, campaign: { id: r.campaign_id }, adGroup: { id: agId(r.tracking_code), name: r.adset_name },
        adGroupCriterion: { criterionId: critId(r.tracking_code, r.keyword, r.match_type),
          keyword: { text: r.keyword, matchType: r.match_type.replace(/ match$/, '').toUpperCase() } },
        metrics: { impressions: r.impressions, clicks: r.clicks, costMicros: micros(r.cost), conversions: Number(r.conversions) } };
    }),
    keywordQs: D.keywords_weekly.filter(function (r) { return r.week_start === qsWeek; }).map(function (r) {
      return { adGroup: { id: agId(r.tracking_code) }, adGroupCriterion: { criterionId: critId(r.tracking_code, r.keyword, r.match_type),
        qualityInfo: { qualityScore: Number(r.quality_score), searchPredictedCtr: ENUMQ[r.exp_ctr],
          creativeQualityScore: ENUMQ[r.ad_relevance], postClickQualityScore: ENUMQ[r.landing_page_exp] } } };
    })
  };
}

/* AdsApp.search: answers each query from the fake account by its FROM table; records every query. */
var queries = [], account = null;
var AdsApp = {
  currentAccount: function () { return { getTimeZone: function () { return 'Asia/Kolkata'; } }; },
  search: function (q) {
    queries.push(q);
    var from = /FROM (\w+)/.exec(q)[1], rows;
    if (from === 'campaign') rows = account.campaignDays;
    else if (from === 'ad_group') rows = account.adGroupDays;
    else if (from === 'ad_group_ad') rows = account.ads;
    else rows = /segments\.week/.test(q) ? account.keywordWeeks : account.keywordQs;
    var i = 0;
    return { hasNext: function () { return i < rows.length; }, next: function () { return rows[i++]; } };
  }
};

/* ---------- 3. main() end to end: Monday 26 Oct 2026, auditing 19–25 Oct ---------- */
account = fakeAccount('2026-10-12', '2026-10-25', '2026-10-19');
fakeNow.day = '2026-10-25';                         // "yesterday" in the account's time zone
book = new FakeBook([]); posts = []; logged = [];
CONFIG.SHEET_URL = 'https://docs.google.com/spreadsheets/d/demo/edit';
CONFIG.WEBHOOK_URL = 'https://discord.com/api/webhooks/1/abc';
main();
ok(queries.length === 5, 'five GAQL reports');
ok(queries.every(function (q) { return /campaign\.status = 'ENABLED'/.test(q) && /'SEARCH'/.test(q); }), 'every report: enabled Search campaigns only');
ok(queries.filter(function (q) { return /BETWEEN '2026-10-12' AND '2026-10-25'/.test(q); }).length === 3, 'dated reports cover this week + the week before');
ok(queries.every(function (q) { return !/\bAWQL\b|DURING LAST_7_DAYS|KEYWORDS_PERFORMANCE_REPORT/.test(q); }), 'GAQL only, no old report language');

var csv = C.audit(C.fromCsvData({ campaignDays: D.campaign_is_daily, adGroupDays: D.search_daily, keywords: D.keywords_weekly,
  ads: D.ads_per_adgroup, campaigns: D.dim_campaigns, codes: D.dim_tracking_codes }, '2026-10-19'), JSON.parse(JSON.stringify(AuditSettings)));
var findSh = book.getSheetByName('🚩 Findings'), scoreSh = book.getSheetByName('🩺 Scorecard');
ok(findSh && scoreSh && book.getSheetByName('🧾 Run Log'), 'Ads Script writes the same 6 tabs');
ok(findSh.values.length === csv.findings.length + 4, 'same number of findings as the dummy-data audit (' + csv.findings.length + ')');
var same = true;
csv.findings.forEach(function (f, i) {
  var row = findSh.values[i + 4];
  if (row[3] !== f.check) same = false;
  if (f.atStake !== null && Math.abs(row[6] - f.atStake) > 0.01) same = false;
});
ok(same, 'same checks, same order, same spend at stake');
ok(posts.length === 1 && /19–25 Oct 2026/.test(posts[0].body.content) && /docs\.google\.com/.test(posts[0].body.content), 'summary posted with the sheet link');
ok(/24–25 Oct hold/.test(posts[0].body.content), 'Monday run flags the last 2 days as still maturing');

/* ---------- 4. failures ---------- */
posts = [];
CONFIG.SHEET_URL = 'PASTE_YOUR_SHEET_URL_HERE';
var threw = false;
try { main(); } catch (e) { threw = true; }
ok(threw && posts.length === 1 && /Could not open the sheet/.test(posts[0].body.content), 'bad sheet link: failure alert, then stop');

CONFIG.SHEET_URL = 'https://docs.google.com/spreadsheets/d/demo/edit';
var goodFindings = book.getSheetByName('🚩 Findings').values;
posts = [];
AdsApp.search = function () { throw new Error('quota exceeded'); };
threw = false;
try { main(); } catch (e) { threw = true; }
ok(threw && /quota exceeded/.test(posts[0].body.content), 'report error: failure alert with the reason');
ok(book.getSheetByName('🚩 Findings').values === goodFindings, 'report error: the audit tabs keep the last good run');
ok(/Failed/.test(book.getSheetByName('🧾 Run Log').values[4][2]), 'report error: Run Log row says Failed');

print((failed ? 'FAIL ' : '') + 'Google Ads Script tests: ' + passed + ' passed, ' + failed + ' failed');
