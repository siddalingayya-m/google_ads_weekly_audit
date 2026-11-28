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
