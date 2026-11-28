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
