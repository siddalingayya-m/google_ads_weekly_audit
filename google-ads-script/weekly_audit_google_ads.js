// Google Ads Weekly Audit — Google Ads Script. Paste this whole file into Tools → Bulk actions → Scripts, then fill in CONFIG near the bottom.
// Built by scripts/build.rb from src/, apps-script/SheetWriter.js and google-ads-script/main.js. Do not edit here.

/*
 * Google Ads Weekly Audit — the one settings block.
 * Thresholds, wording and colours live here. The Google Ads Script and the
 * Google Sheets demo runner both read this same block.
 */
var AuditSettings = {
  /* Which week to audit: 'auto' = the last full Monday–Sunday week, or a Monday as 'YYYY-MM-DD'. */
  week: 'auto',

  /* Days after the week ends during which conversions can still arrive. */
  conversionLagDays: 7,
  /* How many of the week's last days we flag as still maturing. */
  maturingDays: 2,

  /* Check thresholds (rates as fractions: 0.30 = 30%). */
  checks: {
    budgetLimited:   { on: true, lostIsBudgetOver: 0.30 },
    rankLimited:     { on: true, lostIsRankOver: 0.50 },
    cpaOverTarget:   { on: true, overBy: 0.20 },
    campaignNoConv:  { on: true, spendOver: 5000 },
    fewAds:          { on: true, minActiveAds: 2 },
    weakCtr:         { on: true, belowCampaignBy: 0.30, minImpressions: 100 },
    lowQs:           { on: true, maxQs: 4 },
    keywordNoConv:   { on: true, spendOver: 2000, convBelow: 1 },
    duplicate:       { on: true },
    maturing:        { on: true }
  },

  /* How many fixes the Scorecard lists. */
  topFixes: 5,

  /* How many runs the Run Log keeps (newest first). */
  logKeep: 200,

  /* Severity labels, in priority order. */
  severity: {
    fix:  { rank: 1, chip: '🔴 Fix now' },
    improve: { rank: 2, chip: '🟠 Improve' },
    tidy: { rank: 3, chip: '🟡 Tidy up' },
    note: { rank: 4, chip: 'ℹ️ Note' }
  },

  /* Plain-English wording for each check. {placeholders} are filled in by the checks. */
  words: {
    budgetLimited: {
      check: 'Budget-limited',
      fix: 'Raise the daily budget, or move money in from a campaign that under-spends'
    },
    rankLimited: {
      check: 'Losing on rank',
      fix: 'Lift bids on the best keywords and fix ad relevance or the landing page'
    },
    cpaOverTarget: {
      check: 'CPA over target',
      fix: 'Review search terms and pause or lower bids on the costliest keywords'
    },
    campaignNoConv: {
      check: 'Spend, no conversions',
      fix: 'Check conversion tracking and the landing page before touching bids'
    },
    fewAds: {
      check: 'Too few ads',
      fix: 'Add a second responsive search ad so there is something to test'
    },
    weakCtr: {
      check: 'Weak CTR',
      fix: 'Refresh the ad copy and check that the keywords match the ads'
    },
    lowQs: {
      check: 'Low Quality Score',
      parts: {
        exp_ctr: { short: 'Ad copy', fix: 'rewrite headlines so they echo the search' },
        ad_relevance: { short: 'Relevance', fix: 'move it to a tighter ad group with matching ads' },
        landing_page_exp: { short: 'Landing page', fix: 'speed up the page and match the ad\'s message' }
      }
    },
    keywordNoConv: {
      check: 'Spend, under 1 conversion',
      fix: 'Lower the bid or pause it'
    },
    duplicate: {
      check: 'Same keyword twice',
      fix: 'Keep it in {keep} and pause the rest, so your ad groups stop bidding against each other'
    },
    maturing: {
      check: 'Conversions still maturing',
      fix: 'Read CPA for {days} as provisional; re-run after {final} for final numbers'
    }
  },

  /* Colours (deep slate + warm amber). Writers turn style keys into these. */
  colors: {
    slate: '#1E293B', slateMid: '#475569', slateSoft: '#E8ECF1', line: '#D8DEE6',
    ink: '#1F2933', muted: '#66717E', band: '#F7F8FA', white: '#FFFFFF',
    amber: '#B45309', amberSoft: '#FDF1DC',
    fixBg: '#FBE3E0', fixInk: '#9F1D1D',
    improveBg: '#FDE9D2', improveInk: '#9A4A07',
    tidyBg: '#FAF2C8', tidyInk: '#735A06',
    noteBg: '#E2EBF6', noteInk: '#2A4D78',
    goodInk: '#17663A', badInk: '#A3261B',
    /* Colour scales and Quality Score chips: cool blue = good, warm peach = weak, sand = middle. */
    coolBg: '#CFE0F3', coolInk: '#1D4A7A', warmBg: '#F6CFBF', warmInk: '#93330F',
    sandBg: '#F1E8D3', sandInk: '#6B5420', okBg: '#E4ECF4', okInk: '#334E68'
  }
};

/*
 * Google Ads Weekly Audit — the checks module.
 *
 * Two jobs:
 *  1. Turn raw rows into one tidy "week bundle" (campaigns, ad groups, keywords).
 *     fromCsvData() does this for the dummy data; the Google Ads Script builds the
 *     same bundle from live GAQL reports.
 *  2. audit(): work out the metrics, compare with last week and run every check.
 *
 * Plain JavaScript (ES5) so it runs unchanged in Google Ads Scripts, Apps Script,
 * the browser preview and the test runner.
 */
var AuditCore = (function () {
  'use strict';

  /* ---------- small helpers ---------- */

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var n = Number(String(v).replace(/,/g, '').replace(/%$/, '').trim());
    return isFinite(n) ? n : null;
  }
  function n0(v) { var n = num(v); return n === null ? 0 : n; }

  /* Safe divide: null when the divisor is zero or missing (never 0, never Infinity). */
  function div(a, b) {
    if (a === null || a === undefined || b === null || b === undefined || b === 0) return null;
    return a / b;
  }

  /* ₹ with Indian lakh grouping, no decimals: 124500 → ₹1,24,500 */
  function inr(n) {
    if (n === null || n === undefined || !isFinite(n)) return '–';
    return (n < 0 ? '−₹' : '₹') + groupLakh(Math.round(Math.abs(n)));
  }
  function groupLakh(int) {
    var s = String(int);
    if (s.length <= 3) return s;
    var last3 = s.slice(-3), rest = s.slice(0, -3);
    return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  }
  function count(n) { return n === null || n === undefined ? '–' : groupLakh(Math.round(n)); }
  function pct(x, d) { return x === null || x === undefined ? '–' : (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function dec(x, d) { return x === null || x === undefined ? '–' : Number(x).toFixed(d === undefined ? 1 : d); }

  /* ---------- dates (always 'YYYY-MM-DD', worked out in UTC so time zones never shift a day) ---------- */

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function toTime(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }
  function fromTime(t) {
    var x = new Date(t);
    return x.getUTCFullYear() + '-' + ('0' + (x.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + x.getUTCDate()).slice(-2);
  }
  function addDays(d, k) { return fromTime(toTime(d) + k * 86400000); }
  function daysBetween(a, b) { return Math.round((toTime(b) - toTime(a)) / 86400000); }
  function weekday(d) { return new Date(toTime(d)).getUTCDay(); }          // 0 = Sunday
  function niceDate(d, withYear) {
    return +d.slice(8, 10) + ' ' + MONTHS[+d.slice(5, 7) - 1] + (withYear ? ' ' + d.slice(0, 4) : '');
  }
  /* "19–25 Oct 2026", "28 Sep – 4 Oct 2026", "29 Dec 2025 – 4 Jan 2026" */
  function niceRange(a, b) {
    if (a.slice(0, 4) !== b.slice(0, 4)) return niceDate(a, true) + ' – ' + niceDate(b, true);
    if (a.slice(0, 7) !== b.slice(0, 7)) return niceDate(a) + ' – ' + niceDate(b, true);
    return +a.slice(8, 10) + '–' + niceDate(b, true);
  }
  /* Last full Monday–Sunday week that ends on or before asOf. Returns its Monday. */
  function lastFullWeek(asOf) {
    var sunday = addDays(asOf, -weekday(asOf));
    return addDays(sunday, -6);
  }
  function isMonday(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && weekday(d) === 1; }

  /* ---------- CSV ---------- */

  function parseCsv(text) {
    var rows = [], row = [], field = '', q = false, i, c;
    text = String(text).replace(/^﻿/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.join('') !== '') rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.join('') !== '') rows.push(row);
    var head = (rows.shift() || []).map(function (h) { return h.trim(); });
    return rows.map(function (r) {
      var o = {};
      head.forEach(function (h, j) { o[h] = r[j] === undefined ? '' : r[j]; });
      return o;
    });
  }

  /* ---------- 1. dummy data → week bundle ---------- */

  /*
   * data = { campaignDays, adGroupDays, keywords, ads, campaigns, codes } (arrays of row objects,
   * straight from the CSVs). Returns { asOf, weeks, cur, prev }.
   * asOfDay (optional): the last day the data covers. The Google Ads Script passes "yesterday";
   * otherwise it is the latest campaign day in the data.
   */
  function fromCsvData(data, week, asOfDay) {
    var asOf = asOfDay || '';
    if (!asOfDay) data.campaignDays.forEach(function (r) { if (r.date > asOf) asOf = r.date; });
    if (!asOf) throw new Error('There is no campaign data to audit.');
    /* First full week: keyword weeks start on Mondays; campaign days may start mid-week. */
    var kwFirst = '9999-99-99', dayFirst = '9999-99-99';
    data.keywords.forEach(function (r) { if (r.week_start < kwFirst) kwFirst = r.week_start; });
    data.campaignDays.forEach(function (r) { if (r.date < dayFirst) dayFirst = r.date; });
    var first = kwFirst > dayFirst ? kwFirst : dayFirst;
    if (!isMonday(first)) first = addDays(first, (8 - weekday(first)) % 7);

    var start = (week && week !== 'auto') ? week : lastFullWeek(asOf);
    if (first > start && first === '9999-99-99') first = start;   // a quiet account: audit the week, it will be empty
    if (!isMonday(start)) throw new Error('The week must start on a Monday (got "' + start + '").');
    if (start < first) throw new Error('The data starts ' + niceDate(first, true) + '; pick a later week.');
    if (addDays(start, 6) > asOf) throw new Error('The week ' + niceRange(start, addDays(start, 6)) + ' is not over yet (data ends ' + niceDate(asOf, true) + ').');

    var weeks = [];
    for (var w = lastFullWeek(asOf); w >= first; w = addDays(w, -7)) weeks.push(w);

    return {
      asOf: asOf,
      weeks: weeks,
      cur: bundleFor(data, start),
      prev: addDays(start, -7) >= first ? bundleFor(data, addDays(start, -7)) : null
    };
  }

  function bundleFor(data, start) {
    var end = addDays(start, 6);
    var inWeek = function (d) { return d >= start && d <= end; };

    var dim = {}, codes = {}, ads = {};
    data.campaigns.forEach(function (r) { dim[r.campaign_id] = r; });
    data.codes.forEach(function (r) { codes[r.tracking_code] = r; });
    data.ads.forEach(function (r) { ads[r.tracking_code] = num(r.active_ads); });

    /* Campaigns: one row per campaign, summed over the week. IS is weighted by eligible impressions. */
    var camps = {}, order = [], daily = {};
    data.campaignDays.forEach(function (r) {
      if (!inWeek(r.date)) return;
      var id = r.campaign_id, c = camps[id];
      if (!c) {
        var d = dim[id] || {};
        c = camps[id] = {
          id: id, name: d.campaign_name || id, bidStrategy: d.bid_strategy || '', product: d.product || '',
          targetCpa: num(d.target_cpa), dailyBudget: null, budgetWeek: 0, budgetDate: '',
          spend: 0, impressions: 0, clicks: 0, conversions: 0,
          isImpr: 0, eligible: 0, lostRankElig: 0, lostBudgetElig: 0
        };
        order.push(id);
      }
      var spend = n0(r.spend), impr = n0(r.impressions), budget = num(r.daily_budget);
      c.spend += spend; c.impressions += impr; c.clicks += n0(r.clicks);
      if (budget !== null) { c.budgetWeek += budget; if (r.date >= c.budgetDate) { c.budgetDate = r.date; c.dailyBudget = budget; } }
      var is = num(r.search_is);
      if (is !== null && is > 0) {
        var elig = impr / (is / 100);
        c.isImpr += impr; c.eligible += elig;
        c.lostRankElig += elig * n0(r.lost_is_rank) / 100;
        c.lostBudgetElig += elig * n0(r.lost_is_budget) / 100;
      }
      daily[r.date] = (daily[r.date] || 0) + spend;
    });

    /* Ad groups: Google Search ad groups (tracking codes) summed over the week. */
    var groups = {}, gOrder = [];
    data.adGroupDays.forEach(function (r) {
      if (!inWeek(r.date) || (r.platform && r.platform !== 'Google')) return;
      var code = codes[r.tracking_code];
      if (!code || !camps[code.campaign_id]) return;           // only ad groups of audited campaigns
      var g = groups[r.tracking_code];
      if (!g) {
        g = groups[r.tracking_code] = {
          id: r.tracking_code, name: code.adset_name, campaignId: code.campaign_id,
          campaignName: camps[code.campaign_id].name, status: 'Enabled',
          activeAds: ads.hasOwnProperty(r.tracking_code) ? ads[r.tracking_code] : null,
          spend: 0, impressions: 0, clicks: 0, conversions: 0
        };
        gOrder.push(r.tracking_code);
      }
      g.spend += n0(r.spend); g.impressions += n0(r.impressions); g.clicks += n0(r.clicks);
      g.conversions += n0(r.conversions);
    });
    gOrder.forEach(function (id) { camps[groups[id].campaignId].conversions += groups[id].conversions; });

    /* Keywords: the weekly keyword rows for this Monday. */
    var keywords = [];
    data.keywords.forEach(function (r) {
      if (r.week_start !== start) return;
      if (r.status && r.status !== 'Enabled') return;
      keywords.push({
        campaignId: r.campaign_id, adGroupId: r.tracking_code, adGroupName: r.adset_name,
        campaignName: camps[r.campaign_id] ? camps[r.campaign_id].name : r.campaign_id,
        product: productOf(r.adset_name, camps[r.campaign_id]),
        keyword: r.keyword, matchType: String(r.match_type).replace(/ match$/i, ''), status: r.status || 'Enabled',
        spend: n0(r.cost), impressions: n0(r.impressions), clicks: n0(r.clicks), conversions: n0(r.conversions),
        qs: num(r.quality_score), exp_ctr: r.exp_ctr || '', ad_relevance: r.ad_relevance || '',
        landing_page_exp: r.landing_page_exp || ''
      });
    });

    return {
      start: start, end: end,
      campaigns: order.map(function (id) { return camps[id]; }),
      adGroups: gOrder.map(function (id) { return groups[id]; }),
      keywords: keywords,
      dailySpend: daily
    };
  }

  /* Product an ad group sells: its name tag (…_P1) first, else its campaign's product. '' = unknown. */
  function productOf(adGroupName, camp) {
    var m = /_(P\d+)$/i.exec(String(adGroupName || ''));
    if (m) return m[1].toUpperCase();
    return camp && /^P\d+$/i.test(camp.product) ? camp.product.toUpperCase() : '';
  }

  /* ---------- 2. metrics ---------- */

  function rates(o) {
    o.ctr = div(o.clicks, o.impressions);
    o.cpc = div(o.spend, o.clicks);
    o.convRate = div(o.conversions, o.clicks);
    o.cpa = div(o.spend, o.conversions);
    return o;
  }
  function campaignRates(c) {
    rates(c);
    c.searchIs = c.eligible > 0 ? c.isImpr / c.eligible : null;
    c.lostIsRank = c.eligible > 0 ? c.lostRankElig / c.eligible : null;
    c.lostIsBudget = c.eligible > 0 ? c.lostBudgetElig / c.eligible : null;
    c.pacing = div(c.spend, c.budgetWeek);
    return c;
  }
  function totalsOf(bundle) {
    if (!bundle) return null;
    var t = { spend: 0, impressions: 0, clicks: 0, conversions: 0, isImpr: 0, eligible: 0 };
    bundle.campaigns.forEach(function (c) {
      t.spend += c.spend; t.impressions += c.impressions; t.clicks += c.clicks; t.conversions += c.conversions;
      t.isImpr += c.isImpr; t.eligible += c.eligible;
    });
    rates(t);
    t.searchIs = t.eligible > 0 ? t.isImpr / t.eligible : null;
    return t;
  }
  /* Change vs last week as a fraction (0.12 = +12%). For rates (IS, CTR) it is the change in points. */
  function change(now, before, asPoints) {
    if (now === null || now === undefined || before === null || before === undefined) return null;
    if (asPoints) return now - before;
    return before === 0 ? null : (now - before) / before;
  }

  /* ---------- 3. checks ---------- */

  function sevRank(settings, s) { return settings.severity[s].rank; }
  function fill(text, vals) { return String(text).replace(/\{(\w+)\}/g, function (m, k) { return vals[k] !== undefined ? vals[k] : m; }); }

  var PART_KEYS = ['exp_ctr', 'ad_relevance', 'landing_page_exp'];

  /* The weakest Quality Score parts: every "Below average" part, or every "Average" one if none is below. */
  function weakParts(k) {
    var below = PART_KEYS.filter(function (p) { return /^below/i.test(k[p]); });
    if (below.length) return below;
    var avg = PART_KEYS.filter(function (p) { return /^average/i.test(k[p]); });
    return avg.length ? avg : [];
  }
  function partShort(v) {
    if (/^below/i.test(v)) return 'below';
    if (/^above/i.test(v)) return 'above';
    if (/^average/i.test(v)) return 'avg';
    return '–';
  }
  /* Row keys that link a finding to the row it is about. */
  function kwRef(k) { return 'k:' + k.adGroupId + '|' + k.keyword.toLowerCase() + '|' + k.matchType; }
  function kwLabel(k) { return '"' + k.keyword + '" [' + k.matchType + '] · ' + k.adGroupName; }

  function runChecks(cur, asOf, settings) {
    var ck = settings.checks, W = settings.words, out = [];
    function add(f) { out.push(f); }
    function on(name) { return !!(ck[name] && ck[name].on); }
    var ran = Object.keys(ck).filter(on);

    var campById = {};
    cur.campaigns.forEach(function (c) { campById[c.id] = c; });
    var weakQsByCamp = {};
    cur.keywords.forEach(function (k) {
      if (k.qs !== null && k.qs <= ck.lowQs.maxQs) weakQsByCamp[k.campaignId] = (weakQsByCamp[k.campaignId] || 0) + 1;
    });

    /* Campaign checks */
    cur.campaigns.forEach(function (c) {
      if (on('budgetLimited') && c.lostIsBudget !== null && c.lostIsBudget > ck.budgetLimited.lostIsBudgetOver) {
        add({
          sev: 'fix', level: 'Campaign', item: c.name, campaignId: c.id, refs: ["c:" + c.id], check: W.budgetLimited.check,
          evidence: 'Lost IS (budget) ' + pct(c.lostIsBudget) + ' · IS ' + pct(c.searchIs) + ' · spent ' + inr(c.spend) +
            ' of ' + inr(c.budgetWeek) + ' budget (' + pct(c.pacing, 0) + ')',
          fix: W.budgetLimited.fix, atStake: c.spend
        });
      }
      if (on('rankLimited') && c.lostIsRank !== null && c.lostIsRank > ck.rankLimited.lostIsRankOver) {
        var weak = weakQsByCamp[c.id] || 0;
        add({
          sev: 'fix', level: 'Campaign', item: c.name, campaignId: c.id, refs: ["c:" + c.id], check: W.rankLimited.check,
          evidence: 'Lost IS (rank) ' + pct(c.lostIsRank) + ' · IS ' + pct(c.searchIs) +
            (weak ? ' · ' + weak + ' keyword' + (weak === 1 ? '' : 's') + ' with QS ≤ ' + ck.lowQs.maxQs : ''),
          fix: W.rankLimited.fix, atStake: c.spend
        });
      }
      if (on('cpaOverTarget') && c.targetCpa && c.cpa !== null && c.cpa > c.targetCpa * (1 + ck.cpaOverTarget.overBy)) {
        add({
          sev: 'improve', level: 'Campaign', item: c.name, campaignId: c.id, refs: ["c:" + c.id], check: W.cpaOverTarget.check,
          evidence: 'CPA ' + inr(c.cpa) + ' vs target ' + inr(c.targetCpa) + ' (+' + pct(c.cpa / c.targetCpa - 1, 0) + ') · ' +
            dec(c.conversions) + ' conv.',
          fix: W.cpaOverTarget.fix, atStake: c.spend - c.conversions * c.targetCpa
        });
      }
      if (on('campaignNoConv') && c.spend > ck.campaignNoConv.spendOver && c.conversions === 0) {
        add({
          sev: 'fix', level: 'Campaign', item: c.name, campaignId: c.id, refs: ["c:" + c.id], check: W.campaignNoConv.check,
          evidence: inr(c.spend) + ' spent · 0 conversions · ' + count(c.clicks) + ' clicks',
          fix: W.campaignNoConv.fix, atStake: c.spend
        });
      }
    });

    /* Ad group checks */
    cur.adGroups.forEach(function (g) {
      var c = campById[g.campaignId];
      if (on('fewAds') && g.activeAds !== null && g.activeAds < ck.fewAds.minActiveAds) {
        add({
          sev: 'improve', level: 'Ad group', item: g.name, campaignId: g.campaignId, refs: ["g:" + g.id], check: W.fewAds.check,
          evidence: g.activeAds + ' active ad' + (g.activeAds === 1 ? '' : 's') + ' · ' + inr(g.spend) + ' spend · ' +
            count(g.clicks) + ' clicks',
          fix: W.fewAds.fix, atStake: g.spend
        });
      }
      if (on('weakCtr') && c && c.ctr !== null && g.ctr !== null && g.impressions >= ck.weakCtr.minImpressions &&
          g.ctr < c.ctr * (1 - ck.weakCtr.belowCampaignBy)) {
        add({
          sev: 'improve', level: 'Ad group', item: g.name, campaignId: g.campaignId, refs: ["g:" + g.id], check: W.weakCtr.check,
          evidence: 'CTR ' + pct(g.ctr, 2) + ' vs campaign ' + pct(c.ctr, 2) + ' (' + pct(g.ctr / c.ctr - 1, 0) + ')',
          fix: W.weakCtr.fix, atStake: g.spend
        });
      }
    });

    /* Keyword checks */
    cur.keywords.forEach(function (k) {
      var parts = weakParts(k);
      k.weakParts = parts;
      k.qsReason = (k.qs !== null && k.qs <= ck.lowQs.maxQs && parts.length) ? W.lowQs.parts[parts[0]].short : '';
      if (on('lowQs') && k.qs !== null && k.qs <= ck.lowQs.maxQs) {
        var lead = parts.length ? W.lowQs.parts[parts[0]] : null;
        var also = parts.slice(1).map(function (p) { return W.lowQs.parts[p].short.toLowerCase(); });
        var anyBelow = parts.some(function (p) { return /^below/i.test(k[p]); });
        var tail = !also.length ? '' : anyBelow ? ' (also weak: ' + also.join(', ') + ')' : ' (no part is below average; all are only average)';
        add({
          sev: 'fix', level: 'Keyword', item: kwLabel(k), campaignId: k.campaignId, refs: [kwRef(k)], check: W.lowQs.check,
          evidence: 'QS ' + k.qs + ' · exp. CTR ' + partShort(k.exp_ctr) + ' · relevance ' + partShort(k.ad_relevance) +
            ' · page ' + partShort(k.landing_page_exp) + ' · ' + inr(k.spend) + ' spend',
          fix: lead ? lead.short + ': ' + lead.fix + tail
                    : 'Check ad copy, relevance and landing page',
          atStake: k.spend
        });
      }
      if (on('keywordNoConv') && k.spend > ck.keywordNoConv.spendOver && k.conversions < ck.keywordNoConv.convBelow) {
        add({
          sev: 'improve', level: 'Keyword', item: kwLabel(k), campaignId: k.campaignId, refs: [kwRef(k)], check: W.keywordNoConv.check,
          evidence: inr(k.spend) + ' spent · ' + dec(k.conversions, 2) + ' conv. · ' + count(k.clicks) + ' clicks',
          fix: W.keywordNoConv.fix, atStake: k.spend
        });
      }
    });

    /* Same keyword (text + match type) in more than one ad group of the same product: one finding per keyword.
       Ad groups that sell different products may share a keyword. */
    if (on('duplicate')) {
      var groups = {}, gOrder = [];
      cur.keywords.forEach(function (k) {
        var key = k.keyword.toLowerCase().replace(/\s+/g, ' ').trim() + '|' + k.matchType + '|' + (k.product || '');
        if (!groups[key]) { groups[key] = []; gOrder.push(key); }
        groups[key].push(k);
      });
      gOrder.forEach(function (key) {
        var list = groups[key], ids = {};
        list.forEach(function (k) { ids[k.adGroupId] = true; });
        if (Object.keys(ids).length < 2) return;
        rates2(list);
        var keep = list.slice().sort(function (a, b) {
          if ((a.cpa === null) !== (b.cpa === null)) return a.cpa === null ? 1 : -1;
          if (a.cpa !== b.cpa) return a.cpa - b.cpa;
          return b.conversions - a.conversions;
        })[0];
        var rest = 0;
        list.forEach(function (k) { if (k !== keep) rest += k.spend; });
        var camps = {};
        list.forEach(function (k) { camps[k.campaignId] = true; });
        var campIds = Object.keys(camps);
        add({
          sev: 'tidy', level: 'Keyword', item: '"' + list[0].keyword + '" [' + list[0].matchType + '] in ' + list.length + ' ad groups',
          campaignId: campIds.length === 1 ? campIds[0] : null, campaignIds: campIds, refs: list.map(kwRef), check: W.duplicate.check,
          evidence: list.map(function (k) { return k.adGroupName + ' ' + inr(k.spend) + ' (CPA ' + (k.cpa === null ? 'no conv.' : inr(k.cpa)) + ')'; }).join(' · '),
          fix: fill(W.duplicate.fix, { keep: keep.adGroupName }), atStake: rest
        });
      });
    }

    /* Recent days still collecting conversions. */
    if (on('maturing')) {
      var settle = addDays(cur.end, settings.conversionLagDays);
      if (asOf < settle) {
        var from = addDays(cur.end, -(settings.maturingDays - 1)), late = 0, all = 0;
        Object.keys(cur.dailySpend).forEach(function (d) {
          all += cur.dailySpend[d];
          if (d >= from) late += cur.dailySpend[d];
        });
        var days = settings.maturingDays === 1 ? niceDate(cur.end) : niceRange(from, cur.end).replace(/ \d{4}$/, '');
        add({
          sev: 'note', level: 'Account', item: 'Whole account', campaignId: null, refs: [], campaignIds: [], check: W.maturing.check,
          evidence: days + ' hold ' + pct(div(late, all), 0) + ' of the week\'s spend (' + inr(late) + '); their conversions can still rise',
          fix: fill(W.maturing.fix, { days: days, final: niceDate(settle, true) }), atStake: null
        });
      }
    }

    out.sort(function (a, b) {
      var r = sevRank(settings, a.sev) - sevRank(settings, b.sev);
      if (r) return r;
      var x = a.atStake === null ? -1 : a.atStake, y = b.atStake === null ? -1 : b.atStake;
      if (x !== y) return y - x;
      return a.item < b.item ? -1 : a.item > b.item ? 1 : 0;
    });
    return { findings: out, checksRun: ran };
  }
  function rates2(list) { list.forEach(function (k) { if (k.cpa === undefined) k.cpa = div(k.spend, k.conversions); }); }

  /* ---------- 4. the full audit ---------- */

  /* input = { asOf, cur, prev } (see fromCsvData). Returns everything the tabs need. */
  function audit(input, settings) {
    var cur = input.cur, prev = input.prev;
    cur.campaigns.forEach(campaignRates);
    cur.adGroups.forEach(rates);
    cur.keywords.forEach(rates);
    if (prev) { prev.campaigns.forEach(campaignRates); prev.adGroups.forEach(rates); }

    var prevCamp = {};
    if (prev) prev.campaigns.forEach(function (c) { prevCamp[c.id] = c; });
    cur.campaigns.forEach(function (c) {
      var p = prevCamp[c.id] || null;
      c.prev = p;
      c.wow = {
        spend: p ? change(c.spend, p.spend) : null,
        conversions: p ? change(c.conversions, p.conversions) : null,
        cpa: p ? change(c.cpa, p.cpa) : null,
        ctr: p ? change(c.ctr, p.ctr, true) : null,
        searchIs: p ? change(c.searchIs, p.searchIs, true) : null
      };
    });
    var campSpend = {};
    cur.campaigns.forEach(function (c) { campSpend[c.id] = c.spend; });
    cur.adGroups.forEach(function (g) { g.shareOfCampaign = div(g.spend, campSpend[g.campaignId]); });

    var totals = totalsOf(cur), prevTotals = totalsOf(prev);
    var wow = {};
    ['spend', 'clicks', 'conversions', 'cpa', 'cpc'].forEach(function (k) {
      wow[k] = prevTotals ? change(totals[k], prevTotals[k]) : null;
    });
    ['ctr', 'searchIs'].forEach(function (k) { wow[k] = prevTotals ? change(totals[k], prevTotals[k], true) : null; });

    var checked = runChecks(cur, input.asOf, settings);
    var counts = {};
    Object.keys(settings.severity).forEach(function (s) { counts[s] = 0; });
    checked.findings.forEach(function (f) { counts[f.sev]++; });

    /* Link findings back to rows: each row gets its own issues; each campaign gets every issue inside it. */
    var byRef = {}, byCamp = {};
    checked.findings.forEach(function (f) {
      if (!f.campaignIds) f.campaignIds = f.campaignId ? [f.campaignId] : [];
      (f.refs || []).forEach(function (ref) { (byRef[ref] = byRef[ref] || []).push(f); });
      f.campaignIds.forEach(function (id) { (byCamp[id] = byCamp[id] || []).push(f); });
    });
    function worstOf(list) {
      var w = null;
      list.forEach(function (f) { if (f.sev !== 'note' && (w === null || sevRank(settings, f.sev) < sevRank(settings, w))) w = f.sev; });
      return w;
    }
    cur.campaigns.forEach(function (c) {
      c.issues = byRef['c:' + c.id] || [];
      c.allIssues = byCamp[c.id] || [];
      c.worst = worstOf(c.allIssues);      // status chip = most serious issue anywhere in the campaign
    });
    var campCtr = {};
    cur.campaigns.forEach(function (c) { campCtr[c.id] = c.ctr; });
    cur.adGroups.forEach(function (g) {
      g.issues = byRef['g:' + g.id] || [];
      var cc = campCtr[g.campaignId];
      g.ctrVsCampaign = (g.ctr === null || !cc) ? null : g.ctr / cc - 1;
    });
    cur.keywords.forEach(function (k) {
      k.issues = byRef[kwRef(k)] || [];
      k.cpa = div(k.spend, k.conversions);
    });

    return {
      asOf: input.asOf, start: cur.start, end: cur.end,
      prevStart: prev ? prev.start : null, prevEnd: prev ? prev.end : null,
      period: niceRange(cur.start, cur.end),
      campaigns: cur.campaigns, adGroups: cur.adGroups, keywords: cur.keywords,
      totals: totals, prevTotals: prevTotals, wow: wow,
      findings: checked.findings, checksRun: checked.checksRun, counts: counts,
      rowCounts: { campaigns: cur.campaigns.length, adGroups: cur.adGroups.length, keywords: cur.keywords.length },
      empty: cur.campaigns.length === 0
    };
  }

  return {
    num: num, div: div, inr: inr, count: count, pct: pct, dec: dec, groupLakh: groupLakh,
    addDays: addDays, daysBetween: daysBetween, weekday: weekday, niceDate: niceDate, niceRange: niceRange,
    lastFullWeek: lastFullWeek, isMonday: isMonday,
    parseCsv: parseCsv, fromCsvData: fromCsvData, audit: audit, runChecks: runChecks, weakParts: weakParts, kwRef: kwRef
  };
})();

/*
 * Google Ads Weekly Audit — tab layouts.
 * Turns an audit result into plain "tab models": rows of cells, each with a value,
 * a number format key (f) and a style key (s). The Google Sheets writer and the
 * browser preview both draw from the same model, so the preview shows what the sheet gets.
 */
var AuditLayout = (function () {
  'use strict';
  var C = AuditCore;

  var TAB_NAMES = ['🩺 Scorecard', '🚩 Findings', '📣 Campaigns', '🧩 Ad Groups', '🔑 Keywords', '🧾 Run Log'];

  /* Number format keys (writers know how to show each):
     inr ₹ lakh grouping · int lakh grouping · pct 0.0% · dec 0.0 · chg ▲/▼ 0.0% · pts ▲/▼ 0.0 pts · text */

  function styles(K) {
    return {
      bar:      { bg: K.amber, color: K.white, bold: true, size: 14 },
      period:   { bg: K.amberSoft, color: K.ink, size: 10 },
      section:  { color: K.slate, bold: true, size: 12 },
      head:     { bg: K.slate, color: K.white, bold: true, size: 10, align: 'center', wrap: true },
      headL:    { bg: K.slate, color: K.white, bold: true, size: 10, align: 'left', wrap: true },
      cell:     { color: K.ink, size: 10 },
      band:     { bg: K.band, color: K.ink, size: 10 },
      cellW:    { color: K.ink, size: 10, wrap: true },
      bandW:    { bg: K.band, color: K.ink, size: 10, wrap: true },
      label:    { color: K.ink, size: 10, bold: true },
      labelB:   { bg: K.band, color: K.ink, size: 10, bold: true },
      big:      { color: K.slate, size: 11, bold: true },
      bigB:     { bg: K.band, color: K.slate, size: 11, bold: true },
      good:     { color: K.goodInk, size: 10, bold: true },
      goodB:    { bg: K.band, color: K.goodInk, size: 10, bold: true },
      bad:      { color: K.badInk, size: 10, bold: true },
      badB:     { bg: K.band, color: K.badInk, size: 10, bold: true },
      flat:     { color: K.muted, size: 10 },
      flatB:    { bg: K.band, color: K.muted, size: 10 },
      fix:      { bg: K.fixBg, color: K.fixInk, bold: true, size: 10 },
      improve:  { bg: K.improveBg, color: K.improveInk, bold: true, size: 10 },
      tidy:     { bg: K.tidyBg, color: K.tidyInk, bold: true, size: 10 },
      note:     { bg: K.noteBg, color: K.noteInk, bold: true, size: 10 },
      countFix:     { bg: K.fixBg, color: K.fixInk, size: 10, wrap: true },
      countImprove: { bg: K.improveBg, color: K.improveInk, size: 10, wrap: true },
      countTidy:    { bg: K.tidyBg, color: K.tidyInk, size: 10, wrap: true },
      countNote:    { bg: K.noteBg, color: K.noteInk, size: 10, wrap: true },
      meta:     { color: K.muted, size: 9, wrap: true },
      hint:     { color: K.muted, size: 9, italic: true, wrap: true },
      empty:    { color: K.muted, size: 11, italic: true },
      /* detail tabs */
      name:     { color: K.ink, size: 10, bold: true },
      nameB:    { bg: K.band, color: K.ink, size: 10, bold: true },
      dim:      { color: K.muted, size: 10 },
      dimB:     { bg: K.band, color: K.muted, size: 10 },
      dimR:     { color: K.muted, size: 10, italic: true, align: 'right' },
      dimRB:    { bg: K.band, color: K.muted, size: 10, italic: true, align: 'right' },
      healthy:  { bg: K.okBg, color: K.okInk, bold: true, size: 10 },
      issues:   { color: K.ink, size: 9 },
      issuesB:  { bg: K.band, color: K.ink, size: 9 },
      total:    { bg: K.slateSoft, color: K.slate, bold: true, size: 10 },
      totalDim: { bg: K.slateSoft, color: K.muted, size: 10 },
      totalGood:{ bg: K.slateSoft, color: K.goodInk, bold: true, size: 10 },
      totalBad: { bg: K.slateSoft, color: K.badInk, bold: true, size: 10 },
      qsLow:    { bg: K.warmBg, color: K.warmInk, bold: true, size: 10, align: 'center' },
      qsMid:    { bg: K.sandBg, color: K.sandInk, bold: true, size: 10, align: 'center' },
      qsHigh:   { bg: K.coolBg, color: K.coolInk, bold: true, size: 10, align: 'center' },
      partLow:  { color: K.warmInk, size: 10, bold: true },
      partLowB: { bg: K.band, color: K.warmInk, size: 10, bold: true },
      partHigh: { color: K.coolInk, size: 10 },
      partHighB:{ bg: K.band, color: K.coolInk, size: 10 },
      okRun:    { bg: K.okBg, color: K.okInk, bold: true, size: 10 },
      failRun:  { bg: K.fixBg, color: K.fixInk, bold: true, size: 10 }
    };
  }

  /* A cell: value, number format key, style key, and an optional background that overrides the style (colour scales). */
  function cell(v, f, s, bg) {
    var c = { v: v === undefined ? '' : v, f: f || 'text', s: s || 'cell' };
    if (bg) c.bg = bg;
    return c;
  }
  function blank(s) { return cell('', 'text', s || 'cell'); }
  function row(n, s) { var r = []; for (var i = 0; i < n; i++) r.push(blank(s)); return r; }

  function periodLine(r, runAt) {
    return 'Week ' + r.period + ' (Mon–Sun)' +
      (r.prevStart ? ' · compared with ' + C.niceRange(r.prevStart, r.prevEnd).replace(/ \d{4}$/, '') : '') +
      ' · data up to ' + C.niceDate(r.asOf, true) + ' · run ' + runAt;
  }

  /* Model builder with merge + height helpers. */
  function Tab(name, widths) {
    this.name = name; this.widths = widths; this.rows = []; this.merges = []; this.heights = {};
    this.freezeRows = 0; this.freezeCols = 0; this.gridlines = false;
    this.filterRow = null;   // header row of the filter (index)
    this.filterLast = null;  // last row the filter covers (index); null = last row of the tab
  }
  Tab.prototype.push = function (cells, height) {
    // pad short rows; title and period bars keep their fill all the way across
    var last = cells.length ? cells[cells.length - 1].s : 'cell';
    var pad = (last === 'bar' || last === 'period') ? last : 'cell';
    while (cells.length < this.widths.length) cells.push(blank(pad));
    this.rows.push(cells);
    if (height) this.heights[this.rows.length - 1] = height;
    return this.rows.length - 1;
  };
  Tab.prototype.merge = function (r, c, cols, rows) { this.merges.push({ row: r, col: c, cols: cols, rows: rows || 1 }); };
  /*
   * A full-width row (title bar, notes). Google Sheets refuses to merge across the frozen-column line,
   * so on tabs with frozen columns the frozen part holds only the icon and the text starts just after it.
   * Set freezeCols before calling this.
   */
  Tab.prototype.wide = function (text, style, height, icon) {
    var F = this.freezeCols, N = this.widths.length, cells = [];
    for (var j = 0; j < N; j++) cells.push(blank(style));
    if (F) { cells[0] = cell(icon || '', 'text', style); cells[F] = cell(text, 'text', style); }
    else cells[0] = cell((icon ? icon + '  ' : '') + text, 'text', style);
    var i = this.push(cells, height);
    this.merge(i, F, N - F);
    if (F > 1) this.merge(i, 0, F);
    return i;
  };

  /* ---------- 🩺 Scorecard ---------- */

  var KPIS = [
    { key: 'spend', label: 'Spend', f: 'inr', better: 0 },
    { key: 'clicks', label: 'Clicks', f: 'int', better: 1 },
    { key: 'conversions', label: 'Conversions', f: 'dec', better: 1 },
    { key: 'cpa', label: 'CPA', f: 'inr', better: -1 },
    { key: 'ctr', label: 'CTR', f: 'pct', better: 1, points: true },
    { key: 'searchIs', label: 'Search impr. share', f: 'pct', better: 1, points: true }
  ];
  var SEV_ORDER = ['fix', 'improve', 'tidy', 'note'];
  var COUNT_STYLE = { fix: 'countFix', improve: 'countImprove', tidy: 'countTidy', note: 'countNote' };

  function changeStyle(k, v, banded) {
    var b = banded ? 'B' : '';
    if (v === null || v === undefined || Math.abs(v) < (k.points ? 0.0005 : 0.005) || k.better === 0) return 'flat' + b;
    return (v > 0) === (k.better > 0) ? 'good' + b : 'bad' + b;
  }

  /* "23 · mostly Low Quality Score (20)" */
  function countText(findings, sev) {
    var list = findings.filter(function (f) { return f.sev === sev; });
    if (!list.length) return 'None';
    var by = {}, top = null;
    list.forEach(function (f) { by[f.check] = (by[f.check] || 0) + 1; });
    Object.keys(by).forEach(function (k) { if (top === null || by[k] > by[top]) top = k; });
    var kinds = Object.keys(by).length;
    if (list.length === 1) return '1 · ' + top;
    return list.length + (kinds === 1 ? ' · ' + top : ' · mostly ' + top + ' (' + by[top] + ')');
  }

  function scorecard(r, settings, runAt) {
    // A #, B label/severity, C–D values (item), E change (check), F evidence, G fix, H money
    var t = new Tab(TAB_NAMES[0], [36, 160, 125, 125, 120, 330, 330, 120]);
    var N = t.widths.length;
    var i = t.push([cell('🩺  Google Ads Weekly Audit · Scorecard', 'text', 'bar')], 34); t.merge(i, 0, N);
    i = t.push([cell(periodLine(r, runAt), 'text', 'period')], 24); t.merge(i, 0, N);

    if (r.empty) {
      t.push([blank()]);
      i = t.push([blank(), cell('No Google Search campaign had impressions in this week, so there is nothing to audit.', 'text', 'empty')]);
      t.merge(i, 1, N - 1);
      return t;
    }

    /* 1. How the week went */
    t.push([blank()], 10);
    t.merge(t.push([blank(), cell('How the week went', 'text', 'section')], 26), 1, 4);
    var prevLabel = r.prevStart ? C.niceRange(r.prevStart, r.prevEnd).replace(/ \d{4}$/, '') : 'Last week';
    t.push([blank(), cell('Metric', 'text', 'headL'), cell(r.period.replace(/ \d{4}$/, ''), 'text', 'head'),
      cell(prevLabel, 'text', 'head'), cell('Change', 'text', 'head')], 24);
    KPIS.forEach(function (k, j) {
      var banded = j % 2 === 1, B = banded ? 'B' : '';
      var now = r.totals[k.key], before = r.prevTotals ? r.prevTotals[k.key] : null, chg = r.wow[k.key];
      t.push([blank(), cell(k.label, 'text', 'label' + B), cell(now, k.f, 'big' + B), cell(before, k.f, banded ? 'band' : 'cell'),
        cell(chg === null ? null : (k.points ? chg * 100 : chg), k.points ? 'pts' : 'chg', changeStyle(k, chg, banded))], 24);
    });

    /* 2. What the audit found */
    t.push([blank()], 14);
    t.merge(t.push([blank(), cell('What the audit found', 'text', 'section')], 26), 1, 4);
    SEV_ORDER.forEach(function (s) {
      var ri = t.push([blank(), cell(settings.severity[s].chip, 'text', s), cell(countText(r.findings, s), 'text', COUNT_STYLE[s]),
        blank(COUNT_STYLE[s]), blank(COUNT_STYLE[s])], 24);
      t.merge(ri, 2, 3);
    });
    i = t.push([blank(), cell('Checked ' + r.rowCounts.campaigns + ' campaigns, ' + r.rowCounts.adGroups + ' ad groups and ' +
      r.rowCounts.keywords + ' keywords with ' + r.checksRun.length + ' checks.', 'text', 'meta')], 22);
    t.merge(i, 1, 4);

    /* 3. Top fixes */
    t.push([blank()], 14);
    var topN = r.findings.filter(function (f) { return f.sev !== 'note'; }).slice(0, settings.topFixes);
    t.merge(t.push([blank(), cell(topN.length ? 'Top ' + topN.length + ' fixes this week' : 'Top fixes this week', 'text', 'section')], 26), 1, 4);
    i = t.push([cell('#', 'text', 'head'), cell('Severity', 'text', 'headL'), cell('Item', 'text', 'headL'), blank('headL'),
      cell('Check', 'text', 'headL'), cell('Evidence', 'text', 'headL'), cell('Suggested fix', 'text', 'headL'),
      cell('Spend at stake', 'text', 'head')], 24);
    t.merge(i, 2, 2);
    if (!topN.length) {
      i = t.push([blank(), cell('Nothing to fix this week. Every check passed.', 'text', 'empty')]);
      t.merge(i, 1, N - 1);
    }
    topN.forEach(function (f, j) {
      var W = j % 2 ? 'bandW' : 'cellW', P = j % 2 ? 'band' : 'cell';
      var ri = t.push([cell(j + 1, 'int', P), cell(settings.severity[f.sev].chip, 'text', f.sev),
        cell(f.item, 'text', W), blank(W), cell(f.check, 'text', W), cell(f.evidence, 'text', W),
        cell(f.fix, 'text', W), cell(f.atStake, 'inr', P)], 46);
      t.merge(ri, 2, 2);
    });

    /* Notes (e.g. conversions still maturing) and how to read "spend at stake" */
    t.push([blank()], 10);
    r.findings.filter(function (f) { return f.sev === 'note'; }).forEach(function (f) {
      var ri = t.push([blank(), cell(settings.severity.note.chip, 'text', 'note'),
        cell(f.check + ': ' + f.evidence + '. ' + f.fix + '.', 'text', 'countNote')], 34);
      for (var c = 3; c < N; c++) t.rows[ri][c] = blank('countNote');
      t.merge(ri, 2, N - 2);
    });
    i = t.push([blank(), cell('Spend at stake = this week\'s spend on the item (for "CPA over target": the spend above target; ' +
      'for "Same keyword twice": the spend in the copies you would pause). The full list is on 🚩 Findings.', 'text', 'hint')], 32);
    t.merge(i, 1, N - 1);
    return t;
  }

  /* ---------- 🚩 Findings ---------- */

  function findings(r, settings, runAt) {
    var t = new Tab(TAB_NAMES[1], [112, 84, 280, 150, 330, 360, 116]);
    var list = r.findings;
    t.freezeRows = 4; t.freezeCols = 1;
    topRows(t, '🚩', 'Findings · ' + list.length + ' issue' + (list.length === 1 ? '' : 's') + ' to review', r, runAt,
      'Most serious first, then by spend at stake. Use the filter arrows on the header row to narrow by severity, level or check.');
    t.filterRow = t.push([cell('Severity', 'text', 'headL'), cell('Level', 'text', 'headL'), cell('Item', 'text', 'headL'),
      cell('Check', 'text', 'headL'), cell('Evidence', 'text', 'headL'), cell('Suggested fix', 'text', 'headL'),
      cell('Spend at stake', 'text', 'head')], 26);

    if (!list.length) {
      emptyRow(t, r.empty ? 'No campaign data for this week.' : 'No issues this week. Every check passed.');
      return t;
    }
    list.forEach(function (f, j) {
      var W = j % 2 ? 'bandW' : 'cellW', P = j % 2 ? 'band' : 'cell';
      t.push([cell(settings.severity[f.sev].chip, 'text', f.sev), cell(f.level, 'text', P), cell(f.item, 'text', W),
        cell(f.check, 'text', W), cell(f.evidence, 'text', W), cell(f.fix, 'text', W), cell(f.atStake, 'inr', P)]);
    });
    return t;
  }

  /* ---------- shared bits for the detail tabs ---------- */

  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); }
  function mix(a, b, t) {
    var x = hex(a), y = hex(b);
    return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join('').toUpperCase();
  }
  /*
   * Colour scale: white at the median, fading to cool blue (good end) or warm peach (weak end).
   * Values close to the median stay white so only the real outliers stand out.
   */
  function scaler(values, higherIsBetter, K) {
    var v = values.filter(function (x) { return x !== null && x !== undefined && isFinite(x); }).sort(function (a, b) { return a - b; });
    if (v.length < 3 || v[0] === v[v.length - 1]) return function () { return null; };
    var lo = v[0], hi = v[v.length - 1], mid = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
    return function (x) {
      if (x === null || x === undefined || !isFinite(x)) return null;
      var up = x >= mid, t = up ? (hi === mid ? 0 : (x - mid) / (hi - mid)) : (mid === lo ? 0 : (mid - x) / (mid - lo));
      if (t < 0.2) return null;
      var goodEnd = up === higherIsBetter;
      return mix('#FFFFFF', goodEnd ? K.coolBg : K.warmBg, Math.min(1, t));
    };
  }

  /* "🔴 Low Quality Score · 🟡 Same keyword twice" */
  function issueText(list, settings) {
    if (!list || !list.length) return '';
    return list.map(function (f) { return settings.severity[f.sev].chip.split(' ')[0] + ' ' + f.check; }).join(' · ');
  }
  /* "1 🔴 · 4 🟡" */
  function issueCount(list) {
    if (!list || !list.length) return '';
    var n = { fix: 0, improve: 0, tidy: 0 }, out = [];
    list.forEach(function (f) { if (n.hasOwnProperty(f.sev)) n[f.sev]++; });
    if (n.fix) out.push(n.fix + ' 🔴');
    if (n.improve) out.push(n.improve + ' 🟠');
    if (n.tidy) out.push(n.tidy + ' 🟡');
    return out.join(' · ');
  }
  function statusCell(worst, settings, banded) {
    return worst ? cell(settings.severity[worst].chip, 'text', worst) : cell('✅ Healthy', 'text', 'healthy');
  }
  function cpaCell(v, P, bg) {
    return v === null ? cell('No conv.', 'text', P === 'band' ? 'dimRB' : 'dimR') : cell(v, 'inr', P, bg);
  }
  /* Title bar, period line and a hint line; returns nothing (rows go straight onto the tab). */
  function topRows(t, icon, title, r, runAt, hint) {
    t.wide(title, 'bar', 34, icon);
    t.wide(periodLine(r, runAt), 'period', 24);
    t.wide(hint, 'hint', 24);
  }
  function headRow(t, labels, leftCount) {
    t.filterRow = t.push(labels.map(function (h, j) { return cell(h, 'text', j < leftCount ? 'headL' : 'head'); }), 40);
  }
  function emptyRow(t, text) { t.wide(text, 'empty', 26); }

  /* ---------- 📣 Campaigns ---------- */

  function campaignsTab(r, settings, runAt) {
    var K = settings.colors, ck = settings.checks;
    var t = new Tab(TAB_NAMES[2], [112, 190, 150, 176, 96, 100, 104, 72, 84, 84, 72, 64, 84, 70, 72, 72, 84, 80, 84, 80, 72, 84, 84, 84]);
    t.freezeRows = 4; t.freezeCols = 2;
    topRows(t, '📣', 'Campaigns · ' + r.campaigns.length + ' Google Search campaign' + (r.campaigns.length === 1 ? '' : 's'), r, runAt,
      'Status = the most serious issue anywhere in the campaign (its ad groups and keywords included). Δ = change vs the week before. ' +
      'Blue = better than most rows, peach = weaker. Peach lost-IS cells crossed a check limit.');
    headRow(t, ['Status', 'Campaign', 'Issues', 'Bid strategy', 'Daily budget', 'Week budget', 'Spend', 'Pacing', 'Spend Δ',
      'Impr.', 'Clicks', 'CTR', 'CTR Δ', 'CPC', 'Conv.', 'Conv. rate', 'Conv. Δ', 'CPA', 'CPA Δ', 'Target CPA',
      'Search IS', 'IS Δ', 'Lost IS (budget)', 'Lost IS (rank)'], 4);
    if (!r.campaigns.length) { emptyRow(t, 'No Google Search campaign had impressions in this week.'); return t; }

    var list = r.campaigns.slice().sort(function (a, b) { return b.spend - a.spend; });
    var cpaScale = scaler(list.map(function (c) { return c.cpa; }), false, K);
    var ctrScale = scaler(list.map(function (c) { return c.ctr; }), true, K);
    var chg = function (v, better, pts, P) {
      var k = { better: better, points: pts };
      return cell(v === null ? null : (pts ? v * 100 : v), pts ? 'pts' : 'chg', changeStyle(k, v, P === 'band'));
    };
    list.forEach(function (c, j) {
      var P = j % 2 ? 'band' : 'cell', B = j % 2 ? 'B' : '';
      t.push([
        statusCell(c.worst, settings), cell(c.name, 'text', 'name' + B), cell(issueCount(c.allIssues), 'text', 'issues' + B),
        cell(c.bidStrategy || '–', 'text', 'dim' + B), cell(c.dailyBudget, 'inr', P), cell(c.budgetWeek || null, 'inr', P),
        cell(c.spend, 'inr', P), cell(c.pacing, 'pct', P), chg(c.wow.spend, 0, false, P),
        cell(c.impressions, 'int', P), cell(c.clicks, 'int', P), cell(c.ctr, 'pct', P, ctrScale(c.ctr)), chg(c.wow.ctr, 1, true, P),
        cell(c.cpc, 'inr', P), cell(c.conversions, 'dec', P), cell(c.convRate, 'pct', P), chg(c.wow.conversions, 1, false, P),
        cpaCell(c.cpa, P, cpaScale(c.cpa)), chg(c.wow.cpa, -1, false, P), cell(c.targetCpa, 'inr', P),
        cell(c.searchIs, 'pct', P), chg(c.wow.searchIs, 1, true, P),
        cell(c.lostIsBudget, 'pct', P, c.lostIsBudget > ck.budgetLimited.lostIsBudgetOver ? K.warmBg : null),
        cell(c.lostIsRank, 'pct', P, c.lostIsRank > ck.rankLimited.lostIsRankOver ? K.warmBg : null)
      ], 24);
    });
    t.filterLast = t.rows.length - 1;

    /* Account total, kept outside the filter so sorting never moves it. */
    var T = r.totals, w = r.wow, daily = 0, week = 0;
    list.forEach(function (c) { daily += c.dailyBudget || 0; week += c.budgetWeek || 0; });
    var tc = function (v, better, pts) {
      var s = changeStyle({ better: better, points: pts }, v, false);
      return cell(v === null ? null : (pts ? v * 100 : v), pts ? 'pts' : 'chg', s === 'good' ? 'totalGood' : s === 'bad' ? 'totalBad' : 'totalDim');
    };
    t.push([blank()], 8);
    t.push([cell('All campaigns', 'text', 'total'), cell(list.length + ' campaigns', 'text', 'totalDim'),
      cell(issueCount(r.findings), 'text', 'totalDim'), blank('total'), cell(daily, 'inr', 'total'), cell(week, 'inr', 'total'),
      cell(T.spend, 'inr', 'total'), cell(C.div(T.spend, week), 'pct', 'total'), tc(w.spend, 0, false),
      cell(T.impressions, 'int', 'total'), cell(T.clicks, 'int', 'total'), cell(T.ctr, 'pct', 'total'), tc(w.ctr, 1, true),
      cell(T.cpc, 'inr', 'total'), cell(T.conversions, 'dec', 'total'), cell(T.convRate, 'pct', 'total'), tc(w.conversions, 1, false),
      T.cpa === null ? cell('No conv.', 'text', 'totalDim') : cell(T.cpa, 'inr', 'total'), tc(w.cpa, -1, false), blank('total'),
      cell(T.searchIs, 'pct', 'total'), tc(w.searchIs, 1, true), blank('total'), blank('total')], 26);
    return t;
  }

  /* ---------- 🧩 Ad Groups ---------- */

  function adGroupsTab(r, settings, runAt) {
    var K = settings.colors;
    var t = new Tab(TAB_NAMES[3], [130, 190, 76, 260, 70, 96, 100, 78, 72, 68, 92, 70, 70, 76, 80]);
    t.freezeRows = 4; t.freezeCols = 1;
    topRows(t, '🧩', 'Ad Groups · ' + r.adGroups.length + ' with impressions this week', r, runAt,
      'Grouped by campaign (biggest spend first). CTR vs campaign compares each ad group with its own campaign\'s CTR. ' +
      'Peach "Active ads" = fewer than ' + settings.checks.fewAds.minActiveAds + '.');
    headRow(t, ['Ad group', 'Campaign', 'Status', 'Issues', 'Active ads', 'Spend', 'Share of campaign','Impr.', 'Clicks',
      'CTR', 'CTR vs campaign', 'CPC', 'Conv.', 'Conv. rate', 'CPA'], 4);
    if (!r.adGroups.length) { emptyRow(t, 'No ad group had impressions in this week.'); return t; }

    var order = {};
    r.campaigns.slice().sort(function (a, b) { return b.spend - a.spend; }).forEach(function (c, i) { order[c.id] = i; });
    var list = r.adGroups.slice().sort(function (a, b) {
      return (order[a.campaignId] - order[b.campaignId]) || (b.spend - a.spend);
    });
    var cpaScale = scaler(list.map(function (g) { return g.cpa; }), false, K);
    var ctrScale = scaler(list.map(function (g) { return g.ctr; }), true, K);
    list.forEach(function (g, j) {
      var P = j % 2 ? 'band' : 'cell', B = j % 2 ? 'B' : '';
      var vs = g.ctrVsCampaign, vsStyle = changeStyle({ better: 1 }, vs, !!B);
      t.push([
        cell(g.name, 'text', 'name' + B), cell(g.campaignName, 'text', 'dim' + B), cell(g.status, 'text', 'dim' + B),
        cell(issueText(g.issues, settings), 'text', 'issues' + B),
        cell(g.activeAds, 'int', P, g.activeAds !== null && g.activeAds < settings.checks.fewAds.minActiveAds ? K.warmBg : null),
        cell(g.spend, 'inr', P), cell(g.shareOfCampaign, 'pct', P), cell(g.impressions, 'int', P), cell(g.clicks, 'int', P),
        cell(g.ctr, 'pct', P, ctrScale(g.ctr)), cell(vs, 'chg', vsStyle), cell(g.cpc, 'inr', P),
        cell(g.conversions, 'dec', P), cell(g.convRate, 'pct', P), cpaCell(g.cpa, P, cpaScale(g.cpa))
      ], 22);
    });
    return t;
  }

  /* ---------- 🔑 Keywords ---------- */

  function partCell(v, B) {
    if (/^below/i.test(v)) return cell('Below avg', 'text', 'partLow' + B);
    if (/^above/i.test(v)) return cell('Above avg', 'text', 'partHigh' + B);
    if (/^average/i.test(v)) return cell('Average', 'text', B ? 'band' : 'cell');
    return cell(null, 'text', B ? 'band' : 'cell');
  }
  function qsCell(q, settings, P) {
    if (q === null || q === undefined) return cell(null, 'int', P);
    return cell(q, 'int', q <= settings.checks.lowQs.maxQs ? 'qsLow' : q <= 6 ? 'qsMid' : 'qsHigh');
  }

  function keywordsTab(r, settings, runAt) {
    var K = settings.colors;
    var t = new Tab(TAB_NAMES[4], [220, 70, 116, 180, 270, 86, 70, 72, 64, 66, 64, 80, 56, 84, 90, 94, 92]);
    t.freezeRows = 4; t.freezeCols = 1;
    topRows(t, '🔑', 'Keywords · ' + r.keywords.length + ' with impressions this week', r, runAt,
      'Biggest spend first. Quality Score: peach = ' + settings.checks.lowQs.maxQs + ' or lower, sand = 5–6, blue = 7–10. ' +
      '"Weak spot" names the part to fix first when QS is low.');
    headRow(t, ['Keyword', 'Match type', 'Ad group', 'Campaign', 'Issues', 'Spend', 'Impr.', 'Clicks', 'CTR', 'CPC', 'Conv.', 'CPA',
      'QS', 'Exp. CTR', 'Ad relevance', 'Landing page', 'Weak spot'], 5);
    if (!r.keywords.length) { emptyRow(t, 'No keyword had impressions in this week.'); return t; }

    var list = r.keywords.slice().sort(function (a, b) { return b.spend - a.spend; });
    var cpaScale = scaler(list.map(function (k) { return k.cpa; }), false, K);
    var ctrScale = scaler(list.map(function (k) { return k.ctr; }), true, K);
    list.forEach(function (k, j) {
      var P = j % 2 ? 'band' : 'cell', B = j % 2 ? 'B' : '';
      t.push([
        cell(k.keyword, 'text', 'name' + B), cell(k.matchType, 'text', 'dim' + B), cell(k.adGroupName, 'text', 'dim' + B),
        cell(k.campaignName, 'text', 'dim' + B), cell(issueText(k.issues, settings), 'text', 'issues' + B),
        cell(k.spend, 'inr', P), cell(k.impressions, 'int', P), cell(k.clicks, 'int', P), cell(k.ctr, 'pct', P, ctrScale(k.ctr)),
        cell(k.cpc, 'inr', P), cell(k.conversions, 'dec', P), cpaCell(k.cpa, P, cpaScale(k.cpa)),
        qsCell(k.qs, settings, P), partCell(k.exp_ctr, B), partCell(k.ad_relevance, B), partCell(k.landing_page_exp, B),
        cell(k.qsReason || '', 'text', k.qsReason ? 'partLow' + B : P)
      ], 22);
    });
    return t;
  }

  /* ---------- 🧾 Run Log ---------- */

  var LOG_HEAD = ['Run at', 'Week audited', 'Status', 'Campaigns', 'Ad groups', 'Keywords', 'Checks', '🔴', '🟠', '🟡', 'ℹ️', 'Details'];

  /* One log entry from a finished audit. */
  function logEntry(r, runAt) {
    var top = r.findings.filter(function (f) { return f.sev !== 'note'; })[0];
    return {
      runAt: runAt, week: r.period, ok: true,
      campaigns: r.rowCounts.campaigns, adGroups: r.rowCounts.adGroups, keywords: r.rowCounts.keywords, checks: r.checksRun.length,
      fix: r.counts.fix, improve: r.counts.improve, tidy: r.counts.tidy, note: r.counts.note,
      details: top ? 'Top fix: ' + top.item + ' (' + top.check.toLowerCase() + ')' : 'Every check passed'
    };
  }
  /* One log entry for a run that failed before anything was written. */
  function failedEntry(runAt, week, err) {
    return {
      runAt: runAt, week: week, ok: false, campaigns: null, adGroups: null, keywords: null, checks: null,
      fix: null, improve: null, tidy: null, note: null,
      details: 'Nothing was changed. Reason: ' + (err && err.message ? err.message : String(err))
    };
  }
  /* Read entries back from the rows a Run Log tab holds (used by the Sheets runner). */
  function entriesFromRows(rows) {
    return rows.filter(function (v) { return v[0] !== '' && v[0] !== null && /OK|Failed/.test(String(v[2])); }).map(function (v) {
      var n = function (x) { return typeof x === 'number' ? x : null; };
      return { runAt: String(v[0]), week: String(v[1]), ok: /OK/.test(String(v[2])), campaigns: n(v[3]), adGroups: n(v[4]),
        keywords: n(v[5]), checks: n(v[6]), fix: n(v[7]), improve: n(v[8]), tidy: n(v[9]), note: n(v[10]), details: String(v[11] || '') };
    });
  }

  function runLogTab(entries, settings) {
    var t = new Tab(TAB_NAMES[5], [140, 160, 96, 100, 92, 92, 76, 50, 50, 50, 50, 520]);
    var N = t.widths.length;
    t.merge(t.push([cell('🧾  Run Log · newest first', 'text', 'bar')], 34), 0, N);
    t.merge(t.push([cell('One row per run. A failed run writes only this row; every audit tab keeps its last good version.', 'text', 'period')], 24), 0, N);
    t.merge(t.push([cell('Keeps the latest ' + settings.logKeep + ' runs.', 'text', 'hint')], 22), 0, N);
    headRow(t, LOG_HEAD, 3);
    t.freezeRows = 4;
    if (!entries.length) { emptyRow(t, 'No runs yet.'); return t; }
    entries.slice(0, settings.logKeep).forEach(function (e, j) {
      var P = j % 2 ? 'band' : 'cell', B = j % 2 ? 'B' : '';
      t.push([cell(e.runAt, 'text', P), cell(e.week, 'text', P), cell(e.ok ? '✅ OK' : '⛔ Failed', 'text', e.ok ? 'okRun' : 'failRun'),
        cell(e.campaigns, 'int', P), cell(e.adGroups, 'int', P), cell(e.keywords, 'int', P), cell(e.checks, 'int', P),
        cell(e.fix, 'int', P), cell(e.improve, 'int', P), cell(e.tidy, 'int', P), cell(e.note, 'int', P),
        cell(e.details, 'text', e.ok ? 'dim' + B : 'bad' + B)], 22);
    });
    return t;
  }

  /* ---------- everything ---------- */

  /* log (optional) = Run Log entries, newest first. When given, the Run Log tab is built too. */
  function build(r, settings, runAt, log) {
    var tabs = [scorecard(r, settings, runAt), findings(r, settings, runAt), campaignsTab(r, settings, runAt),
      adGroupsTab(r, settings, runAt), keywordsTab(r, settings, runAt)];
    if (log) tabs.push(runLogTab(log, settings));
    return { styles: styles(settings.colors), tabs: tabs };
  }

  return {
    TAB_NAMES: TAB_NAMES, build: build, styles: styles, countText: countText,
    runLogTab: runLogTab, logEntry: logEntry, failedEntry: failedEntry, entriesFromRows: entriesFromRows, LOG_HEAD: LOG_HEAD,
    scaler: scaler, mix: mix
  };
})();

/*
 * Google Ads Weekly Audit — chat messages (Discord or Slack).
 * Pure functions: no network. The Sheets demo, the Google Ads Script and the weekly demo bot
 * all build their messages here, so every channel says the same thing.
 */
var AuditAlerts = (function () {
  'use strict';
  var C = AuditCore;
  var LIMIT = 1900;   // Discord allows 2,000 characters per message; keep a margin

  function arrow(v, pts) {
    if (v === null || v === undefined) return '';
    var s = v > 0 ? '▲ ' : v < 0 ? '▼ ' : '● ';
    return ' (' + s + (pts ? Math.abs(v * 100).toFixed(1) + ' pts' : Math.abs(v * 100).toFixed(1) + '%') + ')';
  }
  function shortItem(f) { return f.item.length > 60 ? f.item.slice(0, 57) + '…' : f.item; }
  function firstFact(f) { return String(f.evidence).split(' · ')[0]; }

  /*
   * Weekly summary after a good run.
   * opts.sheetUrl (optional): link to the audit sheet.
   */
  function summary(r, settings, opts) {
    opts = opts || {};
    var sev = settings.severity, n = r.counts, T = r.totals, w = r.wow;
    var lines = ['🩺 **Google Ads Weekly Audit** · ' + r.period];
    if (r.empty) {
      lines.push('No Google Search campaign had impressions this week, so there was nothing to audit.');
      return finish(lines, opts);
    }
    lines.push([
      sev.fix.chip.split(' ')[0] + ' ' + n.fix + ' fix now',
      sev.improve.chip.split(' ')[0] + ' ' + n.improve + ' improve',
      sev.tidy.chip.split(' ')[0] + ' ' + n.tidy + ' tidy up'
    ].join(' · '));
    lines.push('Spend ' + C.inr(T.spend) + arrow(w.spend) + ' · Conv. ' + C.dec(T.conversions) + arrow(w.conversions) +
      ' · CPA ' + (T.cpa === null ? 'no conv.' : C.inr(T.cpa) + arrow(w.cpa)));

    var top = r.findings.filter(function (f) { return f.sev !== 'note'; }).slice(0, 3);
    lines.push('');
    if (!top.length) lines.push('✅ Every check passed this week.');
    else {
      lines.push('**Top ' + (top.length === 1 ? 'fix' : top.length + ' fixes') + '**');
      top.forEach(function (f, i) {
        lines.push((i + 1) + '. ' + sev[f.sev].chip.split(' ')[0] + ' `' + shortItem(f) + '` · ' + f.check.toLowerCase() +
          ' (' + firstFact(f) + ')');
        lines.push('   ↳ ' + (i && top[i - 1].fix === f.fix ? 'same fix as above' : f.fix));
      });
      var more = r.findings.length - top.length;
      if (more > 0) lines.push('…and ' + more + ' more on the 🚩 Findings tab.');
    }
    r.findings.filter(function (f) { return f.sev === 'note'; }).forEach(function (f) {
      lines.push('');
      lines.push(sev.note.chip.split(' ')[0] + ' ' + f.evidence + '.');
    });
    return finish(lines, opts);
  }

  /* Alert when a run fails. Nothing in the sheet was changed (only the Run Log got a row). */
  function failure(weekLabel, runAt, err, opts) {
    opts = opts || {};
    var reason = err && err.message ? err.message : String(err);
    return finish([
      '⛔ **Google Ads Weekly Audit failed** · run ' + runAt,
      'Week: ' + weekLabel,
      'Reason: ' + reason,
      'The audit tabs were not changed; the 🧾 Run Log has a row for this run.'
    ], opts);
  }

  function finish(lines, opts) {
    if (opts.sheetUrl) { lines.push(''); lines.push('📄 ' + opts.sheetUrl); }
    var text = lines.join('\n');
    return text.length <= LIMIT ? text : text.slice(0, LIMIT - 1) + '…';
  }

  /* Body for a chat webhook: Slack wants {text} with *bold*; Discord wants {content} with **bold**. */
  function payload(url, text) {
    if (/hooks\.slack\.com/.test(url)) return { text: text.replace(/\*\*(.+?)\*\*/g, '*$1*') };
    return { content: text, allowed_mentions: { parse: [] } };
  }

  /* Only real Discord or Slack webhooks are accepted. */
  function isWebhook(url) {
    return /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(String(url).trim()) ||
      /^https:\/\/hooks\.slack\.com\/services\/[\w/]+$/.test(String(url).trim());
  }

  /*
   * Weekly demo bot: the dummy data ends on a fixed date, so each real Monday replays
   * the same calendar week one or more years back. weeks = the Mondays the data covers, newest first.
   */
  function demoWeekFor(todayIso, weeks) {
    if (!weeks.length) return null;
    var w = C.lastFullWeek(C.addDays(todayIso, -1));
    while (w > weeks[0]) w = C.addDays(w, -364);           // 52 weeks back keeps it a Monday
    return weeks.indexOf(w) >= 0 ? w : weeks[0];
  }

  /* Newest first, keep one year of weekly posts. */
  function addToFeed(feed, entry, max) {
    var posts = feed && feed.posts && feed.posts.length ? feed.posts : [];
    return { updated: entry.postedAt, posts: [entry].concat(posts).slice(0, max || 52) };
  }

  return { summary: summary, failure: failure, payload: payload, isWebhook: isWebhook,
    demoWeekFor: demoWeekFor, addToFeed: addToFeed, LIMIT: LIMIT };
})();

/*
 * Google Ads Weekly Audit — Google Sheets writer and run flow.
 * Shared by the Sheets demo (apps-script/Demo.js) and the Google Ads Script (google-ads-script/main.js).
 */

/* Sheets number formats for each format key in the layout. */
var GAWA_FORMATS = {
  inr: '[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"#,##0',
  int: '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;#,##0',
  pct: '0.0%',
  dec: '#,##0.0',
  chg: '"▲ "0.0%;"▼ "0.0%;"● 0.0%"',
  pts: '"▲ "0.0" pts";"▼ "0.0" pts";"● 0.0 pts"',
  text: '@'
};

/*
 * One full run against an open spreadsheet.
 *   loadInput()  returns { asOf, cur, prev } (fetch + check everything; may throw)
 *   weekLabel    how to name the week if the run fails before it is known
 *   post(text)   sends a chat message, or does nothing; never throws
 * Order: read + audit + lay out everything first. Only then write the tabs, one batch each.
 * If anything fails before writing, only the Run Log gets a row, and a failure alert goes out.
 */
function gawaRunAudit_(ss, loadInput, weekLabel, post, opts) {
  opts = opts || {};
  var settings = JSON.parse(JSON.stringify(AuditSettings));
  var runAt = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'd MMM yyyy, HH:mm');
  var log = gawaReadLog_(ss);
  var built, result;
  try {
    result = AuditCore.audit(loadInput(), settings);
    built = AuditLayout.build(result, settings, runAt, [AuditLayout.logEntry(result, runAt)].concat(log));
  } catch (err) {
    var logTab = AuditLayout.runLogTab([AuditLayout.failedEntry(runAt, weekLabel, err)].concat(log), settings);
    gawaWriteTab_(ss, logTab, AuditLayout.styles(settings.colors), settings.colors, AuditLayout.TAB_NAMES.length - 1);
    post(AuditAlerts.failure(weekLabel, runAt, err, opts));
    throw err;
  }
  built.tabs.forEach(function (tab, i) { gawaWriteTab_(ss, tab, built.styles, settings.colors, i); });
  ss.setActiveSheet(ss.getSheetByName(built.tabs[0].name));
  post(AuditAlerts.summary(result, settings, opts));
  return result;
}

/*
 * A poster for one webhook. Empty or invalid URL → does nothing (the run still works).
 * One retry. A failed post is logged, never thrown: the sheet is already written by then.
 */
function gawaPoster_(url) {
  url = String(url || '').trim();
  return function (text) {
    if (!AuditAlerts.isWebhook(url)) { Logger.log('No chat webhook set: message not sent.\n' + text); return 'skipped'; }
    var body = { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify(AuditAlerts.payload(url, text)) };
    for (var attempt = 1; attempt <= 2; attempt++) {
      try {
        var code = UrlFetchApp.fetch(url, body).getResponseCode();
        if (code >= 200 && code < 300) return 'sent';
        Logger.log('Chat post attempt ' + attempt + ' got HTTP ' + code);
      } catch (e) {
        Logger.log('Chat post attempt ' + attempt + ' failed: ' + e.message);
      }
      if (attempt === 1) Utilities.sleep(2000);
    }
    return 'failed';
  };
}

/* Earlier runs, read back from the Run Log tab (empty list if the tab doesn't exist yet). */
function gawaReadLog_(ss) {
  var sh = ss.getSheetByName(AuditLayout.TAB_NAMES[AuditLayout.TAB_NAMES.length - 1]);
  if (!sh) return [];
  return AuditLayout.entriesFromRows(sh.getDataRange().getValues().slice(4));   // rows 1–4: title, notes, header
}

/* ---------- writing one tab from its model ---------- */

function gawaWriteTab_(ss, tab, S, K, position) {
  var sh = ss.getSheetByName(tab.name) || ss.insertSheet(tab.name, Math.min(position, ss.getSheets().length));
  var nR = tab.rows.length, nC = tab.widths.length;

  // Start clean every run: old filter, merges, values, formats and colour rules all go.
  if (sh.getFilter()) sh.getFilter().remove();
  sh.setFrozenRows(0); sh.setFrozenColumns(0);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart();
  sh.clear(); sh.clearConditionalFormatRules();
  if (sh.getMaxColumns() < nC) sh.insertColumnsAfter(sh.getMaxColumns(), nC - sh.getMaxColumns());
  if (sh.getMaxColumns() > nC) sh.deleteColumns(nC + 1, sh.getMaxColumns() - nC);
  if (sh.getMaxRows() < nR + 5) sh.insertRowsAfter(sh.getMaxRows(), nR + 5 - sh.getMaxRows());

  var grid = { v: [], f: [], bg: [], fc: [], fw: [], fs: [], fi: [], ha: [], wr: [] };
  tab.rows.forEach(function (row) {
    var v = [], f = [], bg = [], fc = [], fw = [], fs = [], fi = [], ha = [], wr = [];
    for (var j = 0; j < nC; j++) {
      var c = row[j] || { v: '', f: 'text', s: 'cell' }, st = S[c.s] || S.cell;
      var missing = c.v === null || c.v === undefined;
      v.push(missing ? '–' : c.v);
      f.push(missing ? '@' : (GAWA_FORMATS[c.f] || '@'));
      bg.push(c.bg || st.bg || null);           // c.bg = colour-scale fill for this one cell
      fc.push(st.color || K.ink);
      fw.push(st.bold ? 'bold' : 'normal');
      fs.push(st.size || 10);
      fi.push(st.italic ? 'italic' : 'normal');
      ha.push(missing ? 'center' : (st.align || (c.f === 'text' ? 'left' : 'right')));
      wr.push(!!st.wrap);
    }
    grid.v.push(v); grid.f.push(f); grid.bg.push(bg); grid.fc.push(fc); grid.fw.push(fw);
    grid.fs.push(fs); grid.fi.push(fi); grid.ha.push(ha); grid.wr.push(wr);
  });

  var rg = sh.getRange(1, 1, nR, nC);
  rg.setNumberFormats(grid.f);          // formats first, so text cells stay text
  rg.setValues(grid.v);
  rg.setBackgrounds(grid.bg).setFontColors(grid.fc).setFontWeights(grid.fw).setFontSizes(grid.fs)
    .setFontStyles(grid.fi).setHorizontalAlignments(grid.ha).setWraps(grid.wr)
    .setVerticalAlignment('middle').setFontFamily('Arial');

  tab.merges.forEach(function (m) { sh.getRange(m.row + 1, m.col + 1, m.rows, m.cols).merge(); });
  tab.widths.forEach(function (px, j) { sh.setColumnWidth(j + 1, px); });
  Object.keys(tab.heights).forEach(function (r) { sh.setRowHeight(Number(r) + 1, tab.heights[r]); });
  if (tab.freezeRows) sh.setFrozenRows(tab.freezeRows);
  if (tab.freezeCols) sh.setFrozenColumns(tab.freezeCols);
  var last = tab.filterLast === null || tab.filterLast === undefined ? nR - 1 : tab.filterLast;
  if (tab.filterRow !== null && last > tab.filterRow) {
    sh.getRange(tab.filterRow + 1, 1, last - tab.filterRow + 1, nC).createFilter();   // header + data rows only
  }
  sh.setHiddenGridlines(!tab.gridlines);
  sh.setTabColor(K.amber);
}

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

