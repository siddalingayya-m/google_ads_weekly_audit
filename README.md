# 🩺 Google Ads Weekly Audit

**A weekly check of a Google Ads account that starts the review from "what to fix" instead of "what happened".**

> Demo with made-up data. Every campaign, number and name here is invented.
> **Live demo (no login):** [google-ads-weekly-audit-azure.vercel.app](https://google-ads-weekly-audit-azure.vercel.app): all six tabs, any week, and the weekly chat message
> **Demo Google Sheet:** [view](https://docs.google.com/spreadsheets/d/1wP2iOrlV7H_XjNZ1JJvzb9-9XuYRKJjUDfycuv7nKtM/edit?usp=sharing) · [make your own copy](https://docs.google.com/spreadsheets/d/1wP2iOrlV7H_XjNZ1JJvzb9-9XuYRKJjUDfycuv7nKtM/copy) (then use the 🩺 Weekly audit menu) · **Weekly bot:** posts to Discord every Monday

![Scorecard tab](docs/screenshots/1_scorecard.png)

## The problem
The weekly Google Ads review usually starts with three exports (campaigns, ad groups, keywords) and a lot of reading. The problems that cost money are in there, but they hide in plain sight:

- a campaign losing half its auctions on **rank**, so qualified searches go to competitors;
- keywords with a **Quality Score of 3** quietly paying more for every click;
- the **same keyword in three ad groups**, bidding against itself;
- an ad group running **one ad**, so there is nothing to test.

A raw export shows the numbers but not the problems. Someone has to spot them, and the review often runs out of time before they do.

## What it does
Once a week it pulls the last full week (Monday to Sunday) into **one Google Sheet** and runs **10 audit checks**. Every problem becomes one row with a **severity**, the **numbers behind it**, a **suggested fix** and the **spend at stake**. The most serious and most expensive problems come first. It compares every number with the week before, then posts a short summary to the team's chat.

### The six tabs
| Tab | What it shows |
|---|---|
| 🩺 **Scorecard** | The week vs the week before (spend, clicks, conversions, CPA, CTR, impression share), issue counts by severity, and the **top 5 fixes** |
| 🚩 **Findings** | Every problem: severity · level · item · check · evidence · suggested fix · spend at stake. Filters ready |
| 📣 **Campaigns** | Budget and pacing, week-on-week changes, CPA and CTR colour scales, lost impression share, a status chip per campaign |
| 🧩 **Ad Groups** | Spend, share of campaign spend, active ads, CTR compared with the ad group's own campaign |
| 🔑 **Keywords** | Match type, Quality Score and its three parts colour-coded, and a one-word **weak spot** when QS is low |
| 🧾 **Run Log** | One row per run: week, rows checked, issues found, OK or failed with the reason |

### The 10 checks
| Level | Check | Fires when | Severity |
|---|---|---|---|
| Campaign | Budget-limited | Lost impression share (budget) above 30% | 🔴 Fix now |
| Campaign | Losing on rank | Lost impression share (rank) above 50% | 🔴 Fix now |
| Campaign | CPA over target | CPA more than 20% above the target CPA | 🟠 Improve |
| Campaign | Spend, no conversions | Over ₹5,000 spent and 0 conversions | 🔴 Fix now |
| Ad group | Too few ads | Fewer than 2 active ads | 🟠 Improve |
| Ad group | Weak CTR | CTR more than 30% below its own campaign (min. 100 impressions) | 🟠 Improve |
| Keyword | Low Quality Score | QS 4 or lower. The fix names the weakest part: ad copy, relevance or landing page | 🔴 Fix now |
| Keyword | Spend, under 1 conversion | Over ₹2,000 spent and fewer than 1 conversion | 🟠 Improve |
| Keyword | Same keyword twice | Same text and match type in 2+ ad groups selling the same product. Keeps the lowest-CPA copy | 🟡 Tidy up |
| Account | Conversions still maturing | The week ended under 7 days ago, so the last 2 days may still gain conversions | ℹ️ Note |

Every limit sits in one settings block and can be changed or switched off. **Spend at stake** is the item's spend that week: for "CPA over target" the spend above target, and for duplicates the spend in the copies you would pause.

### Sample chat message
```text
🩺 Google Ads Weekly Audit · 19–25 Oct 2026
🔴 23 fix now · 🟠 3 improve · 🟡 19 tidy up
Spend ₹4,69,599 (▲ 0.8%) · Conv. 650.7 (▼ 3.9%) · CPA ₹722 (▲ 4.9%)

Top 3 fixes
1. 🔴 Google_Generic_P1_C05 · losing on rank (Lost IS (rank) 57.0%)
   ↳ Lift bids on the best keywords and fix ad relevance or the landing page
2. 🔴 Google_Generic_P1_C11 · losing on rank (Lost IS (rank) 54.9%)
   ↳ same fix as above
3. 🔴 Google_Competitor_C09 · losing on rank (Lost IS (rank) 77.7%)
   ↳ same fix as above
…and 43 more on the 🚩 Findings tab.

ℹ️ 24–25 Oct hold 29% of the week's spend (₹1,34,714); their conversions can still rise.
```

**The real thing:** a post from the bot in the demo Discord channel (week 17–23 Nov 2025):

![The Weekly Audit bot's post in the #weekly-audit Discord channel](docs/screenshots/6_discord_post.png)

## Screenshots
All taken from the live demo Google Sheet.

**🚩 Findings:** every problem, most serious first, with the evidence, the fix and the spend at stake
![Findings tab](docs/screenshots/2_findings.png)

**📣 Campaigns:** status, budget pacing, week-on-week change, colour scales and lost impression share
![Campaigns tab](docs/screenshots/3_campaigns.png)

**🧩 Ad Groups:** active ads, share of campaign spend, CTR compared with the campaign
![Ad Groups tab](docs/screenshots/4_ad_groups.png)

**🔑 Keywords:** Quality Score, its three parts and the weak spot to fix first
![Keywords tab](docs/screenshots/5_keywords.png)

## How it works (simple version)
1. **Fetch everything first.** Campaign, ad group and keyword numbers for this week and the week before are read in full before anything is written. If a step fails, the audit tabs keep last week's good version; only the Run Log gets a "failed" row and a failure alert goes to chat.
2. **Run the checks.** One shared module works out the metrics and runs all 10 checks, so every version of the tool gives the same answer.
3. **Write each tab in one go.** Numbers are written as real numbers (they sort and sum), in Indian format (₹1,24,500). Colours are rebuilt cleanly on every run.
4. **Post the summary** to Discord or Slack. If chat is down it retries once, logs the problem and still finishes the run.

It runs in three places, all from the same code:

| Where | What it uses | Who it's for |
|---|---|---|
| **Google Ads Script** (`google-ads-script/weekly_audit_google_ads.js`) | Live data from your account (Google Ads Query Language, joined on IDs, not names) | Anyone running a real account: schedule it every Monday |
| **Google Sheets demo** (`apps-script/WeeklyAudit.gs`) | The made-up data in the sheet; pick any week | Recruiters and anyone without an ad account |
| **Weekly bot** (GitHub Actions) | The made-up data, replaying the same calendar week from the data | The Monday Discord post and the portfolio demo feed |

### Details that make it trustworthy
- **"No conv."** instead of a ₹0 CPA, and "–" instead of a fake zero whenever a number is missing.
- Weekly impression share is weighted by the impressions each day could have had, not a plain average of 7 days.
- Ad groups and keywords are joined on **IDs**, so two ad groups with the same name never get mixed up.
- Recent days are flagged while their conversions are still coming in.
- Only real Discord or Slack webhook links are ever posted to, and the Discord message can't @mention anyone.

## Use it
### A. Try the demo sheet (no ad account needed)
1. Open the [make-a-copy link](https://docs.google.com/spreadsheets/d/1wP2iOrlV7H_XjNZ1JJvzb9-9XuYRKJjUDfycuv7nKtM/copy) and click **Make a copy** (or open the [view link](https://docs.google.com/spreadsheets/d/1wP2iOrlV7H_XjNZ1JJvzb9-9XuYRKJjUDfycuv7nKtM/edit?usp=sharing) and choose **File → Make a copy**).
2. In your copy, open the **🩺 Weekly audit** menu → **Audit last full week** (or **Audit another week…**). Google asks you to allow the script the first time.
3. Optional: **🩺 Weekly audit → Set chat webhook…** and paste your own Discord or Slack webhook. It is saved privately for you and is not copied with the sheet.

**Build the demo sheet from scratch** (about 15 minutes): import the six CSVs in `data/` as new tabs (each tab keeps its file name), paste `apps-script/WeeklyAudit.gs` into **Extensions → Apps Script**, and run it. Step by step: [docs/SETUP_DEMO_SHEET.md](docs/SETUP_DEMO_SHEET.md).

### B. Run it on a real Google Ads account
1. Create an empty Google Sheet that your Google Ads login can edit.
2. In Google Ads go to **Tools → Bulk actions → Scripts → +**, and paste all of `google-ads-script/weekly_audit_google_ads.js`.
3. Near the bottom, fill in `CONFIG.SHEET_URL`. Optionally add your own webhook in `CONFIG.WEBHOOK_URL`, inside your own account only.
4. **Authorize**, then **Preview** to test. Then schedule it **weekly on Monday**.

Notes for real accounts: it covers enabled Search campaigns. Quality Score is today's value, because Google doesn't split it by date. Target CPA is read from both Target CPA and Maximize conversions bidding.

### C. Run the weekly bot on your own fork
1. In your Discord server: **Channel settings → Integrations → Webhooks → New webhook**, then copy the URL.
2. In GitHub: **Settings → Secrets and variables → Actions → New secret**, name `DISCORD_WEBHOOK_URL`, and paste the URL. A Slack webhook works too.
3. Open **Actions → Weekly Google Ads audit (demo) → Run workflow** to test it. You can type a Monday to replay a given week.

## Project layout
| Path | What |
|---|---|
| `src/settings.js` | Every threshold, wording and colour in one place |
| `src/core.js` | Data → weekly numbers → the 10 checks |
| `src/layout.js` | The six tabs (one model the sheet and the preview both draw) |
| `src/alerts.js` | Chat summary, failure alert, demo-week picker |
| `apps-script/` | Sheet writer + Sheets demo menu; `WeeklyAudit.gs` is the paste-ready file |
| `google-ads-script/` | Google Ads Script entry point; `weekly_audit_google_ads.js` is the paste-ready file |
| `bot/run.js`, `.github/workflows/` | The Monday demo post and `feed/feed.json` |
| `preview/` | Offline sheet preview with a week picker and the chat message |
| `data/` | The made-up data (Google Search only) |
| `tests/` | 377 automated checks: every rule at its exact limit, zero and missing values, lakh format, the sheet writer, the failure path, chat alerts, and a fake Google Ads account that must give the same 46 findings as the demo |
| `scripts/build.rb` | Rebuilds the data copy, the preview and both paste-ready scripts, and runs the tests |

Run the tests on a Mac with `ruby scripts/build.rb test` (uses the built-in JavaScript engine, nothing to install) or anywhere with `node tests/run_node.js`.

## Built with Claude
I'm a performance marketer, not a software engineer. I decided what this audit checks, the limits, the severities, the wording of every fix and how the sheet reads, then built and tested it with Claude. It's a rebuild, with made-up data, of the weekly account check I ran at work, turned from a plain export into an audit that ranks what to fix.
