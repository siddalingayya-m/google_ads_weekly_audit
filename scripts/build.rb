# One build step. Run from the tool folder:
#   ruby scripts/build.rb        → build everything
#   ruby scripts/build.rb test   → build, then run all tests
#
#  1. Copies the dummy data this tool needs into data/ (Google Search rows only)
#  2. Builds preview/standalone.html (opens by double-click, no server)
#  3. Builds apps-script/WeeklyAudit.gs (Sheets demo) and google-ads-script/weekly_audit_google_ads.js (real accounts)
#  4. (test) runs the tests with macOS's built-in JavaScript engine (nothing to install)
require 'json'
require 'fileutils'
Encoding.default_external = Encoding::UTF_8
Encoding.default_internal = Encoding::UTF_8

root = File.expand_path('..', __dir__)
shared = File.expand_path('../data/clean', root)
at = ->(rel) { File.join(root, rel) }

# 1. Data: the six files the audit reads. Ad group days are trimmed to Google rows.
FileUtils.mkdir_p(at.('data'))
DATA = {
  'campaignDays' => 'campaign_is_daily', 'adGroupDays' => 'search_daily', 'keywords' => 'keywords_weekly',
  'ads' => 'ads_per_adgroup', 'campaigns' => 'dim_campaigns', 'codes' => 'dim_tracking_codes'
}
DATA.each_value do |f|
  src = File.join(shared, "#{f}.csv")
  abort "Missing shared data file: #{src}" unless File.exist?(src)
  text = File.read(src)
  if f == 'search_daily'
    lines = text.lines
    text = lines.first + lines.drop(1).select { |l| l.split(',')[1] == 'Google' }.join
  end
  File.write(at.("data/#{f}.csv"), text)
end

# 2. Standalone preview
bundle = DATA.map { |key, f| [key, File.read(at.("data/#{f}.csv"))] }.to_h
File.write(at.('preview/data.js'), 'window.AUDIT_DATA = ' + JSON.generate(bundle) + ";\n")
safe = ->(s) { s.gsub('</', '<\/') }
page = File.read(at.('preview/index.html'))
{
  '../src/settings.js' => 'src/settings.js', '../src/core.js' => 'src/core.js', '../src/layout.js' => 'src/layout.js', '../src/alerts.js' => 'src/alerts.js',
  'data.js' => 'preview/data.js', 'preview.js' => 'preview/preview.js'
}.each do |ref, file|
  tag = %(<script src="#{ref}"></script>)
  abort "preview/index.html has no #{tag}" unless page.include?(tag)
  page = page.sub(tag) { "<script>\n#{safe.(File.read(at.(file)))}\n</script>" }
end
File.write(at.('preview/standalone.html'), page)

# The same page as the website (Vercel serves index.html from the repo's top folder)
site = page.sub('<title>Google Ads Weekly Audit · sheet preview</title>',
                '<title>Google Ads Weekly Audit · live demo</title>')
           .sub('Preview of the Google Sheet · dummy data (Brand Z) · all 6 tabs · the Run Log fills up as you switch weeks',
                'Live demo of the Google Sheet · made-up data (Brand Z) · pick a week and click the tabs · the bot\'s Discord post sits alongside')
           .gsub('src="../docs/', 'src="docs/')     # index.html sits in the top folder, next to docs/
abort 'index.html: page text not found' if site == page || site.include?('src="../docs/')
File.write(at.('index.html'), site)

# 3. Paste-ready scripts (one file each, so setting up is a single paste)
SHARED = %w[src/settings.js src/core.js src/layout.js src/alerts.js apps-script/SheetWriter.js]
pack = lambda do |out, extra, title|
  text = "// Google Ads Weekly Audit — #{title}\n" \
         "// Built by scripts/build.rb from src/, apps-script/SheetWriter.js and #{extra}. Do not edit here.\n\n"
  (SHARED + [extra]).each { |f| text << File.read(at.(f)) << "\n" }
  File.write(at.(out), text)
end
pack.('apps-script/WeeklyAudit.gs', 'apps-script/Demo.js',
      'Google Sheets demo. Paste this whole file into Extensions → Apps Script (Code.gs).')
pack.('google-ads-script/weekly_audit_google_ads.js', 'google-ads-script/main.js',
      'Google Ads Script. Paste this whole file into Tools → Bulk actions → Scripts, then fill in CONFIG near the bottom.')

puts 'Built: data/, preview/standalone.html, index.html (website), apps-script/WeeklyAudit.gs, google-ads-script/weekly_audit_google_ads.js'

# 4. Tests (macOS: the built-in JavaScript engine; the GitHub job runs the same files with tests/run_node.js)
if ARGV.include?('test')
  jsc = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
  Dir.chdir(root) do
    base = [jsc, 'src/settings.js', 'src/core.js', 'src/layout.js', 'src/alerts.js']
    sheet = base + ['apps-script/SheetWriter.js']
    runs = [base + ['tests/tests.js'],
            sheet + ['apps-script/Demo.js', 'tests/fake_sheets.js', 'tests/sheet_writer_test.js'],
            sheet + ['google-ads-script/main.js', 'tests/fake_sheets.js', 'tests/ads_script_test.js']]
    ok = runs.map do |cmd|
      out = IO.popen(cmd, err: [:child, :out], &:read)
      puts out
      $?.success? && !out.include?('FAIL') && !out.include?('Exception')
    end.all?
    puts(ok ? 'ALL TESTS PASS' : 'SOME TESTS FAILED')
    exit(ok ? 0 : 1)
  end
end
