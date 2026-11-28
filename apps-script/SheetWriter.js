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
