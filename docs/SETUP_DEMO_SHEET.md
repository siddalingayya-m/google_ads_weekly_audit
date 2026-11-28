# Set up the demo Google Sheet (about 15 minutes, once)

You need a Google account and the files in this folder. You don't need any code skills.

**Before you start, on your Mac:** open Terminal and run this once. It refreshes the data files and the script you'll paste:

```bash
cd ~/Documents/Career-Switch/portfolio-tools/09_google_ads_weekly_audit && ruby scripts/build.rb test
```

The last line should say **ALL TESTS PASS**.

## 1. Make the sheet and add the data
1. Go to **sheets.new**. A blank Google Sheet opens. Name it **Google Ads Weekly Audit (demo)**.
2. **File → Import → Upload** and pick `data/campaign_is_daily.csv`.
   - Import location: **Insert new sheet(s)**.
   - Separator: **Comma**. Leave "Convert text to numbers, dates, and formulas" **ticked**.
   - Click **Import data**. A tab called `campaign_is_daily` appears.
3. Do step 2 again for the other five files, one at a time:
   - `data/search_daily.csv`
   - `data/keywords_weekly.csv` (the biggest file; it takes a few seconds)
   - `data/ads_per_adgroup.csv`
   - `data/dim_campaigns.csv`
   - `data/dim_tracking_codes.csv`

   **Keep the tab names as they are.** The script finds the data by these six names.
4. Delete the empty **Sheet1** tab (right-click the tab → **Delete**).

## 2. Add the script
1. **Extensions → Apps Script.** A code editor opens in a new browser tab.
2. Delete everything in `Code.gs`.
3. On your Mac, open `apps-script/WeeklyAudit.gs` in TextEdit, select all (⌘A), copy (⌘C), and paste it into `Code.gs` (⌘V).
4. Click **💾 Save**. Name the project **Weekly audit** if it asks.

## 3. First run
1. In the Apps Script tab, pick **auditLastWeek** from the function list at the top, then click **▶ Run**.
2. Google asks for permission the first time. Click **Review permissions**, pick your account, then **Advanced → Go to Weekly audit (unsafe) → Allow**.
   - "Unsafe" only means Google hasn't reviewed your own script.
   - It asks for two things: **this spreadsheet only** (to write the audit tabs) and **connect to an external service** (only used to post to your chat if you add a webhook in step 4).
3. Wait for "Execution completed" (it can take a minute), then go back to the sheet. Six new tabs are there, starting with **🩺 Scorecard**, in front of the six data tabs.
4. Reload the sheet once. A **🩺 Weekly audit** menu appears at the top, with:
   - **Audit last full week:** 19–25 Oct 2026, the latest full week in the data.
   - **Audit another week…:** type any Monday, for example `2026-10-12`.
   - **Set chat webhook… / Remove chat webhook:** see step 4.
5. Check it worked: the **🚩 Findings** title should say **46 issues to review**, and the **🧾 Run Log** should have one **✅ OK** row.

## 4. Optional: send the summary to your Discord
1. In your Discord server: **Channel settings (⚙️) → Integrations → Webhooks → New Webhook → Copy Webhook URL.**
2. In the sheet: **🩺 Weekly audit → Set chat webhook…**, paste the URL, then click **OK**.
3. Run **🩺 Weekly audit → Audit last full week** again. The summary appears in your Discord channel.

The webhook is saved privately for your Google account only. It is not in the script and is **not copied** when someone makes a copy of the sheet.

## 5. Tidy the sheet for visitors
1. Drag the **🩺 Scorecard** tab to the far left if it isn't already, and click it so the sheet opens there.
2. Optional: hide the six data tabs (right-click each → **Hide sheet**). The script still finds hidden tabs.

## 6. Share it as a view-only demo
1. **Share → General access → Anyone with the link → Viewer.** Copy the link.
2. For the **"Make a copy"** link, take the same link and change the end from `/edit…` to `/copy`.
   Anyone who opens it gets their own copy, script included, and can audit any week. Your webhook does not go with it.
3. Send both links to Claude. Claude puts them in `README.md` (where it now says "link added when the public sheet goes live").

## 7. Screenshots for the README
In the sheet, press **⌘ Shift 4** and drag over the area you want. Your Mac saves the picture on the Desktop. Rename the pictures as below and put them in `docs/screenshots/`. Claude then swaps the README over to them; the current `.jpg` files are rough copies from the preview.

| File | What to capture |
|---|---|
| `1_scorecard.png` | 🩺 Scorecard, from the title bar down to the ℹ️ Note line |
| `2_findings.png` | 🚩 Findings, the title and the first ~15 rows |
| `3_keywords.png` | 🔑 Keywords, the first ~25 rows, including the QS columns on the right |
| `4_campaigns_and_chat.png` | 📣 Campaigns, all rows plus the total, and (if you set it up) the Discord message next to it |

## If something goes wrong
- **"Missing data tab …":** a data tab has a different name. Rename it to exactly `campaign_is_daily`, `search_daily`, `keywords_weekly`, `ads_per_adgroup`, `dim_campaigns` or `dim_tracking_codes`.
- **"The week … is not over yet":** the Monday you typed is too recent for the data, which ends on 31 Oct 2026. Pick 19 Oct 2026 or earlier.
- **"… is not a Monday":** weeks start on Mondays. Type the date as YYYY-MM-DD, for example `2026-10-12`.
- **A run failed:** the 🧾 Run Log has a ⛔ row with the reason. The other tabs keep their last good version, so nothing is lost.
- **To start fresh:** delete the six audit tabs and run again. The data tabs are never changed.
