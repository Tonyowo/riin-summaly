import { source, enrich } from './enrichment.mjs';
import { setTimeout, clearTimeout } from 'node:timers';
import { load } from 'cheerio';

// Only consume the matching listing. Promotions rotate, and the first result
// can be an unrelated game or an unreleased mystery offer.
async function epicProduct(u, get, card) {
	const slug = u.pathname.split('/')[3];
	const { body, location } = await get('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=zh-CN&country=US');
	if (location) return null;
	const list = JSON.parse(body)?.data?.Catalog?.searchStore?.elements;
	const item = list?.find(p => p.productSlug === slug || p.catalogNs?.mappings?.some(m => m.pageSlug === slug));
	if (!item) return null;
	const cover = item.keyImages?.find(p => p.type === 'OfferImageTall') || item.keyImages?.find(p => p.type === 'OfferImageWide');
	return card('Epic Games Store', item.title, item.title === item.description ? null : item.description, cover?.url, u);
}

export async function publicPost(id, get, card) {
	if (!/^\d{14,20}$/.test(id)) return null;
	const u = new URL('https://weibo.com/2/detail/' + id);
	const { body, location, rating } = await get(u.href);
	if (location) return null;
	const $ = load(body);
	const post = $('main > section').first().find('[class*="__cardSingle"]').first();
	if (!post.length) return null;
	const author = post.find('[class*="__nameLine"] [class$="__name"]').first().text().trim();
	const text = post.find('[class*="__htmlText"]').first().text().trim();
	if (!text) return null;
	const cover = post.find('img[class*="__mediaImg"]').first().attr('src');
	const result = card('微博', author ? author + '的微博' : text.slice(0, 60), text, cover, u);
	if (result && /adult|rta-5042/i.test(rating || $('meta[name="rating"]').attr('content'))) result.sensitive = true;
	return result;
}

// Match only known public paths. Never label an HTTP error as a successful
// article fetch or infer availability, pricing, or a publication date.
// These routes may deny automated reads. Keep a source-only card on access
// restrictions, but let 404/410 propagate and never guess an article title.
const restricted = [
	['www.nintendolife.com', /^\/news\/\d{4}\/\d{2}\/[\w-]+\/?$/, 'Nintendo Life', '新闻'],
	['www.paramountplus.com', /^\/movies\/video\/[\w-]+\/?$/, 'Paramount+', '视频'],
	['press.oscars.org', /^\/news\/[\w-]+\/?$/, 'Academy Press Office', '新闻'],
	['www.gamer.ne.jp', /^\/news\/\d+\/?$/, 'Gamer', '新闻'],
	['www.cineworld.co.uk', /^\/films\/[\w-]+\/?$/, 'Cineworld', '电影'],
	['www.gematsu.com', /^\/\d{4}\/\d{2}\/[\w-]+\/?$/, 'Gematsu', '新闻'],
	['people.com', /^\/[\w-]+-\d+\/?$/, 'People', '新闻'],
];
const restrictedHosts = new Set(restricted.map(([host]) => host));
const links = [
	...restricted,
	['www.kogyotsushin.com', /^\/archives\/topics\/\w+\/\d{6}\/\d+\.php$/, '興行通信社', 'ニュース'],
	['www.reuters.com', /^\/(?:[\w-]+\/)+[\w-]+-\d{4}-\d{2}-\d{2}\/?$/, 'Reuters', '新闻'],
	['gkids.com', /^\/\d{4}\/\d{2}\/\d{2}\/[\w-]+\/?$/, 'GKIDS', '新闻'],
	['www.docnrollfestival.com', /^\/films\/?$/, 'Doc’n Roll Film Festival', '影片列表'],
	['www.vscinemas.com.tw', /^\/film\/detail\.aspx$/, '威秀影城', '电影详情'],
	['armbat-web.vercel.app', /^\/en\/?$/, 'armbat-web.vercel.app', '网页'],
	['www.heroaca.com', /^\/news\/\d+\/?$/, 'ヒロアカ', '新闻'],
	['communities.epicgames.com', /^\/thread\/[\w-]+\/[\w-]+\/?$/, 'Epic Games', '社区帖子'],
	['www.chinafilm.gov.cn', /^\/xxgk\/gsxx\/dygyxkz\/\d+\/t\d+_\d+\.html$/, '国家电影局', '公映许可证公示'],
	['mongrelmedia.com', /^\/index\.php\/filmlink$/, 'Mongrel Media', '电影详情'],
	['zt.ztgame.com', /^\/html\/news\/\d+\/[\w-]+\.shtml$/, '征途', '游戏公告'],
	['my.99.com', /^\/content\/[\d-]+\/\d+\.shtml$/, '魔域', '游戏公告'],
	['store.epicgames.com', /^\/[a-z-]+\/p\/([a-z0-9-]+)\/?$/i, 'Epic Games Store', '游戏商品页'],
	['www.oscars.org', /^\/oscars\/ceremonies\/(\d{4})\/?$/, 'Oscars', '奥斯卡颁奖典礼'],
	['embed.letterboxd.com', /^\/[\w-]+\/story\/([\w-]+)\/?$/, 'Letterboxd', '文章'],
	['www.fathomentertainment.com', /^\/releases\/([\w-]+)\/?$/, 'Fathom Entertainment', '放映信息'],
	['www.peacocktv.com', /^\/blog\/([\w-]+)\/?$/, 'Peacock', '官方博客'],
	['www.fortnite.com', /^\/news\/([\w-]+)\/?$/, 'Fortnite', '新闻'],
	['www.paramountpressexpress.com', /^\/[\w-]+\/shows\/([\w-]+)\/?$/, 'Paramount Press Express', '节目信息'],
	['www.reddit.com', /^\/r\/[\w-]+\/comments\/\w+\/([\w-]+)\/?$/, 'Reddit', '帖子'],
	['www.iqiyi.com', /^\/v_\w+\.html$/, '爱奇艺', '视频链接'],
];

const originalSites = new Set([
	'www.iqiyi.com', 'store.epicgames.com', 'www.paramountpressexpress.com',
	'www.fathomentertainment.com', 'www.fortnite.com',
]);

export function publicCardPath(u) {
	return links.some(([host, pattern]) => host === u.hostname && pattern.test(u.pathname));
}

export function publicPlugins(general, request, card, valid, parsePage, cache) {
	return links.map(([host, path, site, kind]) => ({
		name: site, skipRedirectResolution: true,
		test: u => valid(u) && u.hostname === host && path.test(u.pathname)
			&& (host !== 'www.vscinemas.com.tw' || /^\d+$/.test(u.searchParams.get('id'))),
		async summarize(u, opts) {
			const start = Date.now();
			// Misskey stops waiting at 5 s. Leave room for serialization and transport,
			// including when general() is still checking a favicon after fetching HTML.
			const budget = Math.min(4000, opts.operationTimeout ?? 4000);
			const endpoint = source(u);
			if (endpoint && u.protocol === 'https:') {
				const fetch = ms => enrich(u, endpoint, (url, options) => request(url, AbortSignal.timeout(ms), options), card, parsePage);
				const result = await (cache ? cache.resolve(u, fetch, budget) : fetch(budget)).catch(() => null);
				if (result) return result;
				if (host === 'communities.epicgames.com') {
					const link = card(site, site + ' · ' + kind, '未获取到正文，请打开原链接查看', null, u);
					link.icon = 'https://store.epicgames.com/favicon.ico';
					return link;
				}
			}
			if (host === 'store.epicgames.com') {
				const signal = AbortSignal.timeout(Math.min(1800, budget));
				const product = await epicProduct(u, url => request(url, signal), card).catch(() => null);
				if (product) return product;
			}
			let page, timer;
			const remaining = Math.max(1, budget - (Date.now() - start));
			const deadline = new Promise(resolve => {
				timer = setTimeout(() => resolve(null), remaining);
			});
			try {
				page = await Promise.race([general(u, { ...opts, operationTimeout: remaining }), deadline]);
				const title = page?.title?.trim();
				if (page && !/^(?:Sorry - Not Allowed|Unavailable In Your Region|Reddit|爱奇艺[-_ ]在线视频网站.*|Access Denied|Unauthorized|Payment Required|Sign in|Log in|Just a moment\.\.\.)$/i.test(title || '')) {
					if (restrictedHosts.has(host) && (!title || /^(?:access denied|error|sign in|login|403|subscribe to continue|just a moment|please verify)\b/i.test(title))) {
						page = null;
					} else if (!originalSites.has(host)) return page;
					if (page && title && ![site, host, u.href].includes(title)) return { ...page, sitename: site };
				}
			} catch (err) {
				if (![401, 402, 403, 406].includes(err.statusCode) && err.name !== 'TimeoutError') throw err;
			} finally {
				clearTimeout(timer);
			}
			const slug = path.exec(u.pathname)?.[1];
			const hint = slug?.replace(/[-_]+/g, ' ').slice(0, 110).trim();
			const result = card(site, site + ' · ' + kind, hint ? '未获取到详情 · 链接路径：' + hint : '未获取到详情，请打开原链接查看', null, u);
			result.icon = page?.icon || (restrictedHosts.has(host) ? null : new URL('/favicon.ico', u).href);
			result.sensitive = page?.sensitive ?? false;
			return result;
		},
	}));
}
