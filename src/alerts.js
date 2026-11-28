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
