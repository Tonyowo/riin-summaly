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

Merge `fruitriin/riin-summaly` into `Tonyowo/riin-summaly`'s `custom` branch. Check remote URLs before pushing because `origin` may point to upstream. Review the following behavior even after a clean merge. If upstream moves or replaces an interface, port the behavior and regression tests to its successor. Use `fc7dacf` and `db705a8` as references.

- **HTTP service.** In `bin/summaly-server.ts`, append `createPlugins(general)` from `cn/plugins.mjs` exactly once, keeping existing plugins and the upstream fallback. Preserve `cn/**/*.mjs` lint coverage. Follow [cn/README.md](cn/README.md) for recovery. Use `cn/install.mjs` only if registration is missing and the entry point is compatible.
- **Chinese sites.** Preserve the routes and extractors in `cn/plugins.mjs` and `cn/china-pages.mjs`, including Bilibili, Weibo, NetEase Cloud Music, WeChat, Zhihu, Baidu Baike, Jianshu, Maoyan and cloud shares. Keep article-specific covers and titles, reject challenge pages and generic promotions, and retain upstream player data on fallback. Keep short links restricted to the expected site and preserve public-address checks, timeouts and response limits in `cn/request.mjs`.
- **Article images.** Keep `src/general.ts` wired to `src/utils/article-image.ts`. Prefer post metadata, then JSON-LD or article images including lazy-loaded images and video posters. For Sina, prefer article media over JSON-LD. Skip placeholders, trackers, avatars and related stories. Keep `thumbnail`, `icon` and `sensitive` distinct for Misskey. Card sizing and image-load error handling live in Misskey.
- **Detail pages.** Preserve Bilibili bangumi media ID checks, Maoyan `/moviedp/` and Weibo `/2/detail/` routes. Support JSON-LD `@type` arrays for Xbox covers. Keep film and game selectors scoped to the relevant hosts so unrelated artwork cannot replace post images.
- **YouTube.** In `src/plugins/youtube.ts`, fill missing oEmbed fields from the watch page within the remaining timeout. Preserve the validated player and respect sensitive content flags.
- **PDF.** Keep `[summaly.pdf]` enabled in the wowcool.moe deployment. The example configuration defaults to disabled. When metadata lacks a title, use a safe PDF filename without query parameters, then the hostname.
- **Direct image links.** Keep raster image handling scoped to the generic preview path in `src/utils/got.ts` and `src/general.ts`. Support JPEG, PNG, GIF, WebP and AVIF even without a filename extension. Require matching MIME type and file signature, reject SVG and mismatched headers, and preserve response size limits. Return the image URL as `thumbnail` and the source hostname as `sitename`.
- **X previews.** In `src/plugins/twitter.ts`, preserve primary media. On 403 or missing content, try official oEmbed within the remaining timeout using the canonical post URL. Never retry rate limits. Keep the fallback sensitive and use plain text without embedding remote HTML.

- **Public pages and restricted links.** Keep `cn/public-pages.mjs` registered through `cn/plugins.mjs`. Match Epic offers by product slug and isolate the original Weibo post from recommendations. Preserve the Google Play, Epic community and Call of Duty routes and the scoped game announcement image selectors. For supported slow or restricted pages, keep the four-second fallback deadline and explicitly label missing details. Never present a login or region notice as article content.

- **Public metadata.** Keep the host and path checks in `cn/public-pages.mjs` ahead of `cn/enrichment.mjs`. Preserve the neutral public HTTPS request mode and address checks in `cn/request.mjs`. Match Letterboxd RSS items by exact story URL, use Reddit oEmbed for title and author only, and never render returned HTML. Keep Mongrel Media's synopsis and poster, Oscars ceremony details for the requested year, Peacock metadata, Epic thread introductions and Heroaca article images. Heroaca may repeat its origin in `og:image`. Prefer the article's own image.

- **Successful previews and retries.** Pass the standalone server's cache into `createPlugins`. For the seven adapters above, keep up to 512 non-sensitive successes in `data/public-previews.json` with hashed URL keys and atomic writes. Keep this runtime file out of Git. Reuse results for one hour and allow stale results up to 24 hours old on transient errors. Retry transient failures once in the background with a 12-second budget, deduplicated by URL with at most three pending retries. Do not retry 401, 403, 404, 410 or 429 responses. Flush pending writes on shutdown.

- **Reviewed fallback catalog.** Keep `cn/catalog.mjs` wired into `cn/public-pages.mjs` before the rotating Epic offers lookup. These five mappings cover specific public HTTPS permalinks. Match the exact origin and path, ignoring a trailing slash, query and fragment. Preserve the submitted link as the click target. Never forward tracking parameters to another service. Give the original page up to 1.3 seconds within the four-second budget and prefer matching first-party metadata. Preserve sensitive flags. A 404, 410 or 429 must not trigger substitute content.
  - Match iQIYI `v_24os2gun17k` to TMDB 1185806 (2026) and Fathom’s 80th anniversary screening to TMDB 1585 (1946). Check the Movie JSON-LD URL, release year and poster host. Identify the source as TMDB.
  - For Epic `plateup-a99631`, keep the Epic image and label the Steam synopsis. Verify app ID 1599600, game type and title. Exclude prices and store terms.
  - For Paramount's 84th Golden Globes page, verify the ceremony number in the official Golden Globes announcement and use its first-party image.
  - For Fortnite `doomsday-descends-into-fortnite-reload`, retain the reviewed digest, its attribution and original hero image. The digest is maintained manually. Verify each new mapping independently.

- **Catalog cache and verification.** Preserve the separate six-hour freshness window in `cn/preview-cache.mjs`. On transient errors catalog entries remain usable for up to seven days from the last successful fetch. Check watched entries hourly, refresh only when due, and expire watches seven days after their last registration. Call `previews.close()` on server shutdown to stop the timer and flush writes. Keep the shorter defaults for other adapters. After merging, test wrong titles, years and IDs, a slow primary request, removed pages, rate limits, refresh and shutdown. Check all five cards in desktop and mobile notes, including proxied images, source labels and original destinations. Misskey caches previews per URL and language, so compare the direct response and a fresh locale if old cards persist.

- **Misskey integration.** Apply `previews.prefer` before `withSiteIcon` so a successful retry can replace an earlier basic response still in memory. Misskey hides text-only fallback cards identified by `未获取到详情`, `未获取到正文` or `未获取到该词条的摘要`. Coordinate changes to these markers with `MkUrlPreview.vue`. Check a successful article, a title-only Reddit attribution and a restricted page in actual notes after syncing.

- **Site icons.** Keep the Fastify `preSerialization` hook in `bin/summaly-server.ts` wired to `withSiteIcon` in `cn/site-icons.mjs` for successful previews on `/`. Verify this separately after running `cn/install.mjs`, which only restores plugin registration. Preserve the post thumbnail and working site icons. Keep the official China Film Administration and 魔域 icons, the verified parent domain for the Death Note exhibition, and the fallback domains for Fathom, Peacock and Fortnite. Only send the hostname to Google S2, never the full URL or query. Retain the sensitive-content, IP and local hostname exclusions. Check the resulting icons through Misskey's media proxy.

After syncing, run these checks from the repository root.

```sh
pnpm build
pnpm exec eslint --quiet src/utils/got.ts test/index.test.ts bin/summaly-server.ts cn/*.mjs src/general.ts src/utils/article-image.ts src/plugins/twitter.ts src/plugins/youtube.ts test/youtube-preview.test.ts test/article-image.test.ts test/twitter-oembed.test.ts
pnpm test test/youtube-preview.test.ts cn/plugins.test.mjs cn/preview-cache.test.mjs cn/site-icons.test.mjs test/article-image.test.ts test/twitter-oembed.test.ts
pnpm test test/index.test.ts -t "Direct image previews|PDF 対応"
```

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
