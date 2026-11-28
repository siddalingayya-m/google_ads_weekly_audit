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
