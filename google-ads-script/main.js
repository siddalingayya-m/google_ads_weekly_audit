/*
 * Google Ads Weekly Audit — Google Ads Script entry point (single account, Search campaigns).
 * Schedule it weekly (Mondays). It audits the last full Monday–Sunday week, writes the 6 tabs
 * into your sheet and posts a short summary to your chat.
 *
 * scripts/build.rb puts the shared modules above this file to make one paste-ready script.
 */

var CONFIG = {
  // Your own Google Sheet (the script's account needs edit access).
  SHEET_URL: 'PASTE_YOUR_SHEET_URL_HERE',
  // Optional: your own Discord or Slack webhook. Paste it only inside your own Google Ads account; never commit a real one.
  WEBHOOK_URL: ''
};

function main() {
  var post = gawaPoster_(CONFIG.WEBHOOK_URL);
  var tz = AdsApp.currentAccount().getTimeZone();
  var yesterday = Utilities.formatDate(new Date(Date.now() - 24 * 3600 * 1000), tz, 'yyyy-MM-dd');
  var start = AuditCore.lastFullWeek(yesterday);
  var label = 'Week of ' + start;

  var ss;
  try {
    ss = SpreadsheetApp.openByUrl(CONFIG.SHEET_URL);
  } catch (err) {
    // No sheet to log into: tell the chat, then stop.
    post(AuditAlerts.failure(label, Utilities.formatDate(new Date(), tz, 'd MMM yyyy, HH:mm'),
      new Error('Could not open the sheet. Check SHEET_URL and that this account can edit it.')));
    throw err;
  }
  gawaRunAudit_(ss, function () {
    var from = AuditCore.addDays(start, -7), to = AuditCore.addDays(start, 6);   // this week + the week before
    return AuditCore.fromCsvData(gaRowsToData_(gaFetch_(from, to)), start, yesterday);
  }, label, post, { sheetUrl: CONFIG.SHEET_URL });
}

/* ---------- 1. fetch: five GAQL reports, read in full before anything is written ---------- */

function gaFetch_(from, to) {
  var range = "segments.date BETWEEN '" + from + "' AND '" + to + "'";
  var live = "campaign.advertising_channel_type = 'SEARCH' AND campaign.status = 'ENABLED'";
  function all(q) { var out = [], it = AdsApp.search(q); while (it.hasNext()) out.push(it.next()); return out; }
  return {
    campaignDays: all(
      'SELECT segments.date, campaign.id, campaign.name, campaign.bidding_strategy_type, ' +
      'campaign.target_cpa.target_cpa_micros, campaign.maximize_conversions.target_cpa_micros, ' +
      'campaign_budget.amount_micros, metrics.cost_micros, metrics.impressions, metrics.clicks, ' +
      'metrics.search_impression_share, metrics.search_rank_lost_impression_share, ' +
      'metrics.search_budget_lost_impression_share ' +
      'FROM campaign WHERE ' + live + ' AND ' + range),
    adGroupDays: all(
      'SELECT segments.date, campaign.id, ad_group.id, ad_group.name, metrics.cost_micros, metrics.impressions, ' +
      'metrics.clicks, metrics.conversions ' +
      'FROM ad_group WHERE ' + live + " AND ad_group.status = 'ENABLED' AND metrics.impressions > 0 AND " + range),
    ads: all(
      'SELECT ad_group.id FROM ad_group_ad WHERE ' + live +
      " AND ad_group.status = 'ENABLED' AND ad_group_ad.status = 'ENABLED'"),
    keywordWeeks: all(
      'SELECT segments.week, campaign.id, ad_group.id, ad_group.name, ad_group_criterion.criterion_id, ' +
      'ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ' +
      'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions ' +
      'FROM keyword_view WHERE ' + live + " AND ad_group.status = 'ENABLED' AND ad_group_criterion.status = 'ENABLED' " +
      'AND metrics.impressions > 0 AND ' + range),
    keywordQs: all(   // Quality Score today (it is not split by date)
      'SELECT ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.quality_info.quality_score, ' +
      'ad_group_criterion.quality_info.search_predicted_ctr, ad_group_criterion.quality_info.creative_quality_score, ' +
      'ad_group_criterion.quality_info.post_click_quality_score ' +
      'FROM keyword_view WHERE ' + live + " AND ad_group.status = 'ENABLED' AND ad_group_criterion.status = 'ENABLED'")
  };
}

/* ---------- 2. map: report rows → the same row shapes the dummy data uses (pure; tested without an account) ---------- */

function gaRowsToData_(api) {
  var money = function (micros) { var n = Number(micros); return isFinite(n) ? n / 1e6 : 0; };
  var share = function (f) { return f === null || f === undefined || f === '' ? '' : Number(f) * 100; };   // fraction → points
  var get = function (o, path) {
    return path.split('.').reduce(function (x, k) { return x === null || x === undefined ? undefined : x[k]; }, o);
  };
  var nice = function (e) {   // 'BELOW_AVERAGE' → 'Below average', 'TARGET_CPA' → 'Target CPA'
    if (!e) return '';
    var s = String(e).toLowerCase().replace(/_/g, ' ');
    return (s.charAt(0).toUpperCase() + s.slice(1)).replace(/\bcpa\b/i, 'CPA').replace(/\broas\b/i, 'ROAS');
  };
  var agKey = function (id) { return 'AG' + id; };   // join on IDs, never names

  var out = { campaignDays: [], adGroupDays: [], keywords: [], ads: [], campaigns: [], codes: [] };
  var camps = {}, codes = {}, adCount = {}, qs = {}, kwWeeks = {};

  (api.campaignDays || []).forEach(function (r) {
    var id = String(get(r, 'campaign.id')), m = r.metrics || {};
    out.campaignDays.push({
      date: get(r, 'segments.date'), campaign_id: id,
      daily_budget: money(get(r, 'campaignBudget.amountMicros')),
      spend: money(m.costMicros), impressions: Number(m.impressions || 0), clicks: Number(m.clicks || 0),
      search_is: share(m.searchImpressionShare), lost_is_rank: share(m.searchRankLostImpressionShare),
      lost_is_budget: share(m.searchBudgetLostImpressionShare)
    });
    var tcpa = get(r, 'campaign.targetCpa.targetCpaMicros') || get(r, 'campaign.maximizeConversions.targetCpaMicros');
    camps[id] = { campaign_id: id, campaign_name: get(r, 'campaign.name'), product: '',
      bid_strategy: nice(get(r, 'campaign.biddingStrategyType')), target_cpa: tcpa ? money(tcpa) : '' };
  });

  (api.adGroupDays || []).forEach(function (r) {
    var gid = agKey(get(r, 'adGroup.id')), m = r.metrics || {};
    out.adGroupDays.push({
      date: get(r, 'segments.date'), platform: 'Google', tracking_code: gid,
      spend: money(m.costMicros), impressions: Number(m.impressions || 0), clicks: Number(m.clicks || 0),
      conversions: Number(m.conversions || 0)
    });
    codes[gid] = { tracking_code: gid, campaign_id: String(get(r, 'campaign.id')), adset_name: get(r, 'adGroup.name') };
  });

  (api.ads || []).forEach(function (r) { var g = agKey(get(r, 'adGroup.id')); adCount[g] = (adCount[g] || 0) + 1; });

  (api.keywordQs || []).forEach(function (r) {
    var q = get(r, 'adGroupCriterion.qualityInfo') || {};
    qs[agKey(get(r, 'adGroup.id')) + '|' + get(r, 'adGroupCriterion.criterionId')] = {
      quality_score: q.qualityScore === undefined || q.qualityScore === null ? '' : Number(q.qualityScore),
      exp_ctr: nice(q.searchPredictedCtr), ad_relevance: nice(q.creativeQualityScore), landing_page_exp: nice(q.postClickQualityScore)
    };
  });

  /* One row per keyword per week (the report may split a week into several rows; add them up). */
  (api.keywordWeeks || []).forEach(function (r) {
    var gid = agKey(get(r, 'adGroup.id')), cid = get(r, 'adGroupCriterion.criterionId'), wk = get(r, 'segments.week');
    var key = wk + '|' + gid + '|' + cid, m = r.metrics || {}, k = kwWeeks[key];
    if (!k) {
      var q = qs[gid + '|' + cid] || { quality_score: '', exp_ctr: '', ad_relevance: '', landing_page_exp: '' };
      k = kwWeeks[key] = {
        week_start: wk, campaign_id: String(get(r, 'campaign.id')), adset_name: get(r, 'adGroup.name'), tracking_code: gid,
        keyword: get(r, 'adGroupCriterion.keyword.text'), match_type: nice(get(r, 'adGroupCriterion.keyword.matchType')),
        status: 'Enabled', impressions: 0, clicks: 0, cost: 0, conversions: 0,
        quality_score: q.quality_score, exp_ctr: q.exp_ctr, ad_relevance: q.ad_relevance, landing_page_exp: q.landing_page_exp
      };
      out.keywords.push(k);
    }
    k.impressions += Number(m.impressions || 0); k.clicks += Number(m.clicks || 0);
    k.cost += money(m.costMicros); k.conversions += Number(m.conversions || 0);
  });

  Object.keys(camps).forEach(function (id) { out.campaigns.push(camps[id]); });
  Object.keys(codes).forEach(function (g) {
    out.codes.push(codes[g]);
    out.ads.push({ tracking_code: g, active_ads: adCount[g] || 0 });
  });
  return out;
}
