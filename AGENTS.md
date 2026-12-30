# AGENTS.md — AutomatonDevDrive Framework

> This file enables Codex (and other AGENTS.md-compatible tools) to use ADDF.
> For Claude Code, see CLAUDE.md (the primary instruction file).

## Boot Sequence

On session start, read these files in order:

1. `.claude/Feedback.md` — Check for unresolved improvement actions
2. `TODO.md` — Review task backlog and priorities
3. `.claude/Progress.md` — Continue in-progress tasks or select next
4. If no pending tasks:
   - If `docs/plans/` has no plan files (first-time project): scan the project, then ask the owner to choose: (A) guided Q&A (what to build, pain points, target platform, why existing tools don't work) or (B) free-form explanation. Create 2-3 initial plan files, register in TODO.md, and generate project-specific `CLAUDE.repo.md` (as downstream "ADDF利用プロジェクト")
   - Otherwise: ask the owner for the next task
5. Before starting a plan, read relevant files in `docs/knowhow/` directly

## Development Process

- **Plan-driven**: Review plans, not code. Good plans are accepted; AI ensures implementation quality
- **Plans directory**: `docs/plans/` (downstream) or `docs/plans-add/` (ADDF development)
- **Knowhow**: Implementation insights are stored in `docs/knowhow/`
- **Quality gate**: Build/Lint/Test → Code review → Commit

## Preserve wowcool.moe previews when syncing upstream

Merge `fruitriin/riin-summaly` into `Tonyowo/riin-summaly`'s `custom` branch. Check remote URLs before pushing because `origin` may point to upstream. Review the following behavior even after a clean merge. If upstream moves or replaces an interface, port the behavior and regression tests to its successor. Use custom baseline `c23f295` and upstream `6d731ac` as references for the 2026-12-30 sync.

- **Structured data.** Preserve the lazy JSON-LD fallback for title, description, site and image. Keep publisher and film details ahead of generic fields. Never let a JSON-LD title override a specific headline. Validate image URLs with `imageUrl` and honor explicit nulls from news extractors.
- **Deployment and caches.** Keep normalized cache keys, favicon caching and the SQLite second level alongside the custom public preview cache. Production uses `sqlitePath = "data/previews.sqlite"`, 500 in-memory entries, a 3600-second success TTL, a 60-second error TTL and a 4500 ms operation timeout. Keep SQLite files and sidecars out of Git. Allow Vimeo, SoundCloud, Flickr and Speaker Deck in the standalone configuration. Keep Reddit on the custom route. Leave external proxies and home relay disabled. Preserve the production Browser Run configuration described below.
- **HTTP service.** In `bin/summaly-server.ts`, append `createPlugins(general)` from `cn/plugins.mjs` exactly once, keeping existing plugins and the upstream fallback. Preserve `cn/**/*.mjs` lint coverage. Follow [cn/README.md](cn/README.md) for recovery. Use `cn/install.mjs` only if registration is missing and the entry point is compatible.
- **Chinese sites.** Preserve the routes and extractors in `cn/plugins.mjs` and `cn/china-pages.mjs`, including Bilibili, Weibo, NetEase Cloud Music, WeChat, Zhihu, Baidu Baike, Jianshu, Maoyan and cloud shares. Keep article-specific covers and titles, reject challenge pages and generic promotions, and retain upstream player data on fallback. Keep short links restricted to the expected site and preserve public-address checks, timeouts and response limits in `cn/request.mjs`.
- **Article images.** Keep `src/general.ts` wired to `src/utils/article-image.ts`. Prefer post metadata, then JSON-LD or article images including lazy-loaded images and video posters. For Sina, prefer article media over JSON-LD. Skip placeholders, trackers, avatars and related stories. Keep `thumbnail`, `icon` and `sensitive` distinct for Misskey. Card sizing and image-load error handling live in Misskey.
- **Detail pages.** Preserve Bilibili bangumi media ID checks, Maoyan `/moviedp/` and Weibo `/2/detail/` routes. Support JSON-LD `@type` arrays for Xbox covers. Keep film and game selectors scoped to the relevant hosts so unrelated artwork cannot replace post images.
- **YouTube.** In `src/plugins/youtube.ts`, fill missing oEmbed fields from the watch page within the remaining timeout. Preserve the validated player and respect sensitive content flags.
- **PDF.** Keep `[summaly.pdf]` enabled in the wowcool.moe deployment. The example configuration defaults to disabled. When metadata lacks a title, use a safe PDF filename without query parameters, then the hostname.
- **Direct image links.** Keep raster image handling scoped to the generic preview path in `src/utils/got.ts` and `src/general.ts`. Support JPEG, PNG, GIF, WebP and AVIF even without a filename extension. Require matching MIME type and file signature, reject SVG and mismatched headers, and preserve response size limits. Return the image URL as `thumbnail` and the source hostname as `sitename`.
- **X previews.** In `src/plugins/twitter.ts`, use official Twitterbot OGP first, remove auto-discovered embeds, keep the player empty and stop on sensitive posts. Keep validated pbs.twimg.com covers or the exact post ID on jf.x.com in medias. Only extend a photo album if the first verified photo matches the official image path. Keep that cover on enrichment failure. On 403 or missing media, retain the syndication fallback and then try official oEmbed within the remaining timeout using the canonical post URL. Never retry rate limits. Keep official plain text and never embed remote HTML. For public oEmbed posts with media links, send only the canonical handle and ID to api.vxtwitter.com within the remaining timeout. Require matching post ID, author and URL, explicit non-sensitive status and approved pbs.twimg.com media paths. For quotes, also verify the official t.co redirect and credit the quoted author. Otherwise retain the sensitive fallback. Keep up to four original photos, the video poster or the linked card image. If the secondary API times out, preserve the official text. Run `test/twitter-oembed.test.ts` and check photos, video, link cards and quotes in collapsed Misskey previews. Expanded X posts use Misskey’s own iframe and theme handling. Do not inject iframe markup here.

- **Steam announcements.** Register `cn/steam-news.mjs` once in `createPlugins`. For Steam Store `/news/app/<appid>/view/<gid>` URLs, fetch the latest 15 items from the official Steam News API in parallel with general scraping. Limit the API request to three seconds or the remaining budget, whichever is shorter. Match both app IDs and the full announcement GID as a string. Never substitute a newer post. Strip HTML and BBCode, handle both image syntaxes and Steam clan image paths, and keep the media host allowlist. Preserve the original player and cover when appropriate. Leave sensitive results unchanged and keep the original preview on timeout or mismatch.

- **Publisher details.** Keep `newsDetails` from `src/utils/news-details.ts` wired into `src/general.ts` before generic social metadata. Preserve host and path checks for Aniplex, Nintendo news and support, LEVEL5, Toei Animation, Kogyo Tsushin, LAST DANCE and BUSSHI. Use article headings, body text and relevant images. Preserve Nintendo support asset ID validation, relative Aniplex images, Toei line-break cleanup and YouTube poster extraction from embedded videos within the story. An undefined image permits normal fallback. An explicit null suppresses the broken image and automatic favicon thumbnail. Keep rating and player handling intact.

- **Publisher pages with generic social cards.** Preserve the host and path checks in `src/utils/news-details.ts`. Extract the English Göteborg submissions status, Wasabii notice title and body for numeric K values, Layton patch notes, RYUJI and Spice and Wolf articles, Highland Film Group synopses and Kyoran Reijo announcements. Prefer article images or embedded YouTube posters. Upgrade Kyoran Reijo's same-host HTTP images to HTTPS and limit Highland posters to `cdn.i2ic.com`. Keep the explicit null thumbnail fallback for inaccessible Göteborg and Wasabii images. Never enable legacy TLS renegotiation for the Wasabii event CDN.
- **Owlcat news.** Read the original Dark Heresy page's `data-page` JSON without executing JavaScript. Require `news/Detail`, the same path, a matching news ID and a published item. Use the item's title, short description and same-origin news image. Fall back to normal metadata on malformed or mismatched state.
- **Nintendo Life.** Keep the restricted route in `cn/public-pages.mjs` limited to dated news articles. On access denial, allow the existing background queue to enrich the source card within the shared 480-second daily budget. Preserve 404 and 410 errors. Keep the text and site icon when the cover is blocked.

- **Access restrictions and error pages.** In `cn/public-pages.mjs`, preserve the narrow routes for Paramount+, Academy Press Office, Gamer, Cineworld, Gematsu, Nintendo Life and People. Use source-only cards for access denials (401, 402, 403, 406), timeouts and recognized challenge pages. Propagate 404 and 410. Keep ABEMA error titles out of previews while preserving valid shows. For Kogyo Tsushin ranking articles, retain the neutral first-party request in `cn/enrichment.mjs`, omit tracking parameters and extract only the article heading, ranking and photo.

- **Public pages and restricted links.** Keep `cn/public-pages.mjs` registered through `cn/plugins.mjs`. Match Epic offers by product slug and isolate the original Weibo post from recommendations. Preserve the Google Play, Epic community and Call of Duty routes and the scoped game announcement image selectors. For supported slow or restricted pages, keep the four-second fallback deadline and explicitly label missing details. Never present a login or region notice as article content.

- **Public metadata.** Keep the host and path checks in `cn/public-pages.mjs` ahead of `cn/enrichment.mjs`. Preserve the neutral public HTTPS request mode and address checks in `cn/request.mjs`. Match Letterboxd RSS items by exact story URL, use Reddit oEmbed for title and author only, and never render returned HTML. Keep Mongrel Media's synopsis and poster, Oscars ceremony details for the requested year, Peacock metadata, Epic thread introductions and Heroaca article images. Heroaca may repeat its origin in `og:image`. Prefer the article's own image.

- **Successful previews and retries.** Pass the standalone server's cache into `createPlugins`. For the adapters handled by `cn/enrichment.mjs`, keep up to 512 non-sensitive successes in `data/public-previews.json` with hashed URL keys and atomic writes. Keep this runtime file out of Git. Reuse results for one hour and allow stale results up to 24 hours old on transient errors. Retry transient failures once in the background with a 12-second budget, deduplicated by URL with at most three pending retries. Do not retry 401, 403, 404, 410 or 429 responses. Flush pending writes on shutdown.

- **Keep previews faithful to the linked page.** For iQIYI, Epic Games Store, Paramount Press Express, Fathom Entertainment and Fortnite, use the original site's identity, title and description. Keep the original destination. Only use an official listing for an exact product match. Reject homepages, login prompts and region errors. Leave missing details hidden by Misskey. Do not restore per-link overrides, substitute summaries from other sites, hand-written digests or refresh jobs for these mappings. Discard retired catalog entries when loading old caches. Verify both the proxy response and visible notes after syncing, including a fresh locale if Misskey still has older cached responses.

- **Browser Run on Workers Free.** Keep `[scraping.browser_render]` enabled on wowcool.moe and opt-in elsewhere. Preserve the separate `summaly-browser` Worker, signed requests, public-address checks and Durable Object quota reservations. Keep `dailyBrowserSeconds` and `DAILY_BROWSER_SECONDS` at 480 seconds per UTC day, including the 180-second fetch-error sub-budget. The Worker permits two concurrent jobs. Never upgrade to a paid plan or commit secrets, live configuration or runtime caches. Keep the foreground render timeout at 3500 ms.
- **Background rendering.** Preserve `cn/browser-cards.mjs` and `publicCardPath` in `cn/public-pages.mjs`. Immediately return the source card and queue only eligible non-sensitive HTTPS cards marked `未获取到` on supported public paths and ABEMA routes. Strip fragments and reject arbitrary queries. Deduplicate by URL, cap pending jobs at 32 and space starts at least 11 seconds apart. Use the shared `fetchBrowserRenderHead` client with a 15-second background timeout. Retry rate limits once after a delay. Back off for an hour after an unusable render or five minutes after a failed request.
- **Rendered content.** Verify final and declared page identity, including Epic locale redirects with an exact product slug. Prefer the matching ABEMA slot's OG URL over the episode canonical. Reject challenges, error pages and sensitive content. When the OG description repeats the title, let the original Twitter or standard description supply the summary. Keep the original URL, site, icon and player. Retain text if an image probe fails. Preserve the scoped Academy Press share-image exception and verify the actual image through Misskey.
- **Official index fallback.** Preserve `cn/official-index.mjs` and its tests. In `bin/summaly-server.ts`, apply the index only to non-sensitive source cards still marked `未获取到`. Preserve the destination, site, icon and player. Use the fixed publisher endpoints through `cn/request.mjs`, reject redirects and challenges, and deduplicate refreshes by source. Keep the 1200 ms fetch timeout, 500 ms maximum wait on a cache miss and 15-minute failure backoff. Call `index.close()` on shutdown to stop the timer and drain pending refreshes.
- **People.** Read `https://people.com/google-news-sitemap.xml`. Match the exact origin and article path including the slug and numeric ID, ignoring query parameters and a trailing slash. Use the news title and first-party `/thmb/` image. Leave the synopsis empty. After the first eligible request or loading saved entries, refresh every six hours. Allow on-demand refresh after one hour. Keep up to 3000 entries for seven days from the last sighting, keyed by hashed paths. Save atomically and keep `data/people-news.json*` out of Git.
- **Cineworld.** Read `https://www.cineworld.co.uk/films/` on demand. Prefer Movie JSON-LD over individual listing links. Match both the numeric ID and slug independently of theater selection. Use only Cineworld HTTPS artwork and keep the directory in memory for one hour. On an inaccessible catalog or missing match, retain the original source card.
- **Misskey integration.** Keep `index.prefer(cards.prefer(withSiteIcon(previews.prefer(payload))))` in the successful root response hook, including memory and SQLite hits. Use a separate `openCache('data/browser-cards.json')` with hashed keys and `store` for up to 512 successful results. Prefer fresh results for one hour. Stop the queue and flush both caches on shutdown. Misskey keeps a source-only card and hides generated titles and diagnostic text identified by `未获取到详情`, `未获取到正文` or `未获取到该词条的摘要`. Coordinate changes to these markers with `MkUrlPreview.vue`. Check a successful article, a title-only Reddit attribution and a restricted page in actual notes after syncing.

- **Site icons.** Keep the Fastify `preSerialization` hook in `bin/summaly-server.ts` wired to `withSiteIcon` in `cn/site-icons.mjs` for successful previews on `/`. Verify this separately after running `cn/install.mjs`, which only restores plugin registration. Preserve the post thumbnail and working site icons. Keep the official China Film Administration and 魔域 icons, the verified parent domain for the Death Note exhibition, and the fallback domains for Fathom, Peacock, Fortnite and NHK. Keep the NHK Kōhaku image exception scoped to affected key visuals. Replace inline SVG PDF icons that the media proxy cannot load with a site icon. Only send the hostname to Google S2, never the full URL or query. Retain the sensitive-content, IP and local hostname exclusions. Check the resulting icons through Misskey's media proxy.

After syncing, run these checks from the repository root.

```sh
pnpm build
pnpm typecheck
SKIP_NETWORK_TEST=true pnpm test --no-file-parallelism --testTimeout=30000
pnpm exec eslint --quiet src/utils/got.ts test/index.test.ts bin/summaly-server.ts cn/*.mjs src/general.ts src/utils/article-image.ts src/utils/news-details.ts test/news-details.test.ts src/plugins/twitter.ts src/plugins/youtube.ts test/youtube-preview.test.ts test/article-image.test.ts test/twitter-oembed.test.ts
pnpm test test/news-details.test.ts test/youtube-preview.test.ts cn/plugins.test.mjs cn/official-index.test.mjs cn/browser-cards.test.mjs test/browser-render-fallback.test.ts tools/cf-browser-worker/test/worker.test.ts cn/preview-cache.test.mjs cn/site-icons.test.mjs test/article-image.test.ts test/twitter-oembed.test.ts
pnpm test test/index.test.ts -t "Direct image previews|PDF 対応"
```

The integration tests share loopback port 3061. On the deployment host use `NODE_OPTIONS="--no-network-family-autoselection --dns-result-order=ipv4first"` for tests if IPv6 localhost stalls. Keep the DNS error assertion intact on networks that synthesize answers for .invalid.

Repeat the 59-link comparison and the separate 14 X posts on a spare port and after deployment. Before background rendering, the 2026-12-30 baseline was 42 detailed, 13 source-only and four upstream 404s. All 14 X posts had media. Check actual bytes via the Misskey proxy with a same-origin Referer. Treat these counts as a dated comparison, never as hard-coded outcomes.

After the queue drains, recheck the 13 source-only links through both the standalone endpoint and Misskey. On 2026-12-30, three Epic products, three ABEMA pages and Academy Press returned images. Two ABEMA channels shared generic channel artwork. Gamer and Gematsu returned text with site icons. Paramount+, Cineworld, People and Reuters remained source-only. Verify image bytes separately from icon bytes. Compare the usual language with a fresh locale because Misskey and browser caches can temporarily retain earlier cards. Preserve these behaviors within riin-summaly without modifying Misskey.

For the official index regression, check a current People story and a missing older story about the same person. On 2026-12-30 the current story returned a title and a working proxied image, while the old article remained source-only. Cineworld returned 403 for the directory. Its parser passed fixture tests, but live extraction remains unverified. Recheck the four source-only cases after the Browser Run queue drains.

For the 2026-12-24 regression cases, include a Steam announcement with a different newer item, a publisher article, a ranking, an ABEMA error, a restricted page, a removed URL, a PDF and a Nintendo support image. Check the original destination, title, description and image bytes through Misskey’s media proxy. Count article details, source-only cards and failed requests separately. A working icon alone does not establish article recovery.

For the 2026-12-30 publisher regression, run `test/news-details.test.ts` and `cn/browser-cards.test.mjs`. Compare both Wasabii notices and all three Kyoran Reijo articles for distinct content. After Nintendo Life finishes rendering, verify the 12 original URLs through the standalone service and Misskey with a fresh locale. Check image bytes through the media proxy. All 12 returned titles and descriptions. Eight had working thumbnails and four used icons (Göteborg, two Wasabii notices and Nintendo Life). Record stale locale results separately.

Before deploying, back up the active configuration and test on a spare loopback port. Verify a Chinese site, a Sina article, an X fallback, a direct JPEG link and an ordinary URL through the HTTP endpoint. Keep the production endpoint at `http://127.0.0.1:8787/` unless explicitly changed. Never overwrite live settings with `cn/config.example.toml` or commit local credentials.

## Commit Convention

Write commit messages in Japanese:

```
[領域] 変更内容の要約

詳細説明（必要な場合）
```

## Codex-Specific Notes

This project is designed for Claude Code but can be used with Codex with limitations.
See `docs/guides/codex-setup.md` for detailed Codex setup instructions.

### What works with Codex

- Plan-driven development workflow (Markdown-based, agent-agnostic)
- Knowhow system (`docs/knowhow/` — plain Markdown files)
- Quality gate process (manual execution of review steps)
- Progress tracking (`.claude/Progress.md`)

### Note for ADDF framework development

This repository (ADDF itself) is primarily developed with Claude Code.
If you're contributing to ADDF, Claude Code is recommended.

### What requires Claude Code

- Skills (`/addf-*` commands) — Codex skills use a different format (`.agents/skills/`)
- Hooks (turn counter, session start) — Limited Codex equivalent
- Automated quality gate (parallel agent team) — Different subagent architecture
- GUI testing (addfTools) — Requires macOS, not available in Codex sandbox
