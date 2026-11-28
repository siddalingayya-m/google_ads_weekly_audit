/**
 * @OnlyCurrentDoc  (Google then asks for access to this one spreadsheet, not all of them)
 */
/*
 * Google Ads Weekly Audit — Google Sheets demo runner (Apps Script).
 * Reads the dummy-data tabs, runs the audit for one week and writes the 6 audit tabs.
 * Menu: 🩺 Weekly audit.
 *
 * Chat alerts: "Set chat webhook…" saves your Discord or Slack webhook in YOUR user properties
 * (private to you; not in the code, not copied when someone makes a copy of the sheet).
 */

var GAWA_RAW_TABS = {
  campaignDays: 'campaign_is_daily',
  adGroupDays: 'search_daily',
  keywords: 'keywords_weekly',
  ads: 'ads_per_adgroup',
  campaigns: 'dim_campaigns',
  codes: 'dim_tracking_codes'
};
var GAWA_WEBHOOK_KEY = 'AUDIT_WEBHOOK_URL';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🩺 Weekly audit')
    .addItem('Audit last full week', 'auditLastWeek')
    .addItem('Audit another week…', 'auditPickedWeek')
    .addSeparator()
    .addItem('Set chat webhook…', 'setChatWebhook')
    .addItem('Remove chat webhook', 'removeChatWebhook')
    .addToUi();
}

function auditLastWeek() { return gawaRun_('auto'); }

function auditPickedWeek() {
  var ui = SpreadsheetApp.getUi();
  var ans = ui.prompt('Audit another week', 'Type the Monday the week starts on, as YYYY-MM-DD (for example 2026-10-12).',
    ui.ButtonSet.OK_CANCEL);
  if (ans.getSelectedButton() !== ui.Button.OK) return null;
  var monday = ans.getResponseText().trim();
  if (!AuditCore.isMonday(monday)) { ui.alert('"' + monday + '" is not a Monday in YYYY-MM-DD form.'); return null; }
  return gawaRun_(monday);
}

function gawaRun_(week) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var url = PropertiesService.getUserProperties().getProperty(GAWA_WEBHOOK_KEY) || '';
  return gawaRunAudit_(ss, function () { return AuditCore.fromCsvData(gawaReadRaw_(ss), week); },
    week === 'auto' ? 'Last full week' : 'Week of ' + week, gawaPoster_(url));
}

function setChatWebhook() {
  var ui = SpreadsheetApp.getUi();
  var ans = ui.prompt('Set chat webhook', 'Paste your own Discord or Slack webhook URL. It is saved privately for you only.',
    ui.ButtonSet.OK_CANCEL);
  if (ans.getSelectedButton() !== ui.Button.OK) return;
  var url = ans.getResponseText().trim();
  if (!AuditAlerts.isWebhook(url)) { ui.alert('That is not a Discord or Slack webhook URL. Nothing was saved.'); return; }
  PropertiesService.getUserProperties().setProperty(GAWA_WEBHOOK_KEY, url);
  ui.alert('Saved. The next audit run will post its summary there.');
}

function removeChatWebhook() {
  PropertiesService.getUserProperties().deleteProperty(GAWA_WEBHOOK_KEY);
  SpreadsheetApp.getUi().alert('Removed. Audit runs will no longer post to chat.');
}

/* ---------- reading the raw data tabs ---------- */

function gawaReadRaw_(ss) {
  var tz = ss.getSpreadsheetTimeZone(), out = {};
  Object.keys(GAWA_RAW_TABS).forEach(function (key) {
    var name = GAWA_RAW_TABS[key], sh = ss.getSheetByName(name);
    if (!sh) throw new Error('Missing data tab "' + name + '". Import data/' + name + '.csv with File → Import → Insert new sheet(s); the tab gets that name.');
    var values = sh.getDataRange().getValues();
    var head = (values.shift() || []).map(function (h) { return String(h).trim(); });
    out[key] = values.filter(function (r) { return r.join('') !== ''; }).map(function (r) {
      var o = {};
      head.forEach(function (h, j) {
        var v = r[j];
        if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');   // Sheets turns ISO dates into dates
        o[h] = typeof v === 'number' ? v : String(v);
      });
      return o;
    });
  });
  return out;
}
