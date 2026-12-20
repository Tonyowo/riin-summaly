import { publicPlugins, publicPost } from './public-pages.mjs';
import { decode } from 'html-entities';
import { load } from 'cheerio';
import { baike, jianshu, unavailable } from './china-pages.mjs';
import { request } from './request.mjs';

const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const short = (text, size) => Array.from(clean(text)).slice(0, size).join('') || null;
const blocked = /^(验证码|安全验证|访问验证|百度安全验证|视频去哪了呢|登录后查看|请先登录|访问受限|环境异常|页面不存在|系统错误|404(?:\D|$))|账号异常|访问过于频繁|验证后继续/;

function image(value, base) {
	if (!clean(value) || /\/transparent\.png/i.test(value)) return null;
	try {
		const u = new URL(value, base);
		if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
		if (u.hostname.endsWith('.hdslb.com')) u.protocol = 'https:';
		return u.href;
	} catch { return null; }
}

function card(site, title, desc, picture, base, author) {
	const heading = short(title, 200);
	if (!heading || blocked.test(heading) || [site, base.hostname].includes(heading)) return null;
	return {
		title: heading, description: short(desc, 500), thumbnail: image(picture, base),
		sitename: [site, short(author, 60)].filter(Boolean).join(' · '),
		icon: null, activityPub: null, fediverseCreator: null,
		player: { url: null, width: null, height: null, allow: [] },
	};
}

async function json(fetchPage, url) {
	const result = await fetchPage(url);
	if (result.location) return null;
	return JSON.parse(result.body);
}

async function bilibili(u, get) {
	const media = /^\/bangumi\/media\/md(\d+)\/?$/.exec(u.pathname);
	if (media) {
		const response = await json(get, 'https://api.bilibili.com/pgc/review/user?media_id=' + media[1]);
		const item = response?.result?.media;
		if (response?.code !== 0 || !item || String(item.media_id) !== media[1]) return null;
		return card('哔哩哔哩', item.title, item.new_ep?.index_show, item.cover || item.horizontal_picture, u);
	}
	const id = u.pathname.split('/')[2];
	const query = id.startsWith('BV') ? 'bvid=' + id : 'aid=' + id.slice(2);
	const result = await json(get, 'https://api.bilibili.com/x/web-interface/view?' + query);
	if (result?.code !== 0 || !result.data) return null;
	const d = result.data;
	return card('哔哩哔哩', d.title, d.desc, d.pic, u, d.owner?.name);
}

async function netease(u, get) {
	const id = u.searchParams.get('id');
	if (!/^\d+$/.test(id)) return null;
	const result = await json(get, 'https://music.163.com/api/song/detail/?id=' + id + '&ids=%5B' + id + '%5D');
	const song = result?.songs?.[0];
	if (!song || String(song.id) !== id) return null;
	const artists = song.artists?.map(a => a.name).join('、');
	return card('网易云音乐', song.name, [artists, song.album?.name].filter(Boolean).join(' · '),
		song.album?.picUrl, u, artists);
}

// Desktop posts encode each seven-digit group as up to four base-62 digits.
function weiboId(token) {
	const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
	let result = '';
	for (let i = token.length; i > 0; i -= 4) {
		const digits = token.slice(Math.max(0, i - 4), i);
		const n = [...digits].reduce((v, ch) => v * 62 + alphabet.indexOf(ch), 0);
		if (n > 9999999) throw Error('Bad post id');
		result = String(n).padStart(i > 4 ? 7 : 1, '0') + result;
	}
	return result;
}

async function weibo(u, get) {
	const token = u.pathname.split('/').filter(Boolean).at(-1);
	const id = /^\d+$/.test(token) ? token : weiboId(token);
	if (u.pathname.startsWith('/2/detail/')) {
		const post = await publicPost(id, get, card).catch(() => null);
		if (post) return post;
	}
	const result = await json(get, 'https://m.weibo.cn/statuses/show?id=' + id);
	if (result?.ok !== 1 || !result.data?.text) return null;
	const d = result.data;
	const $ = load(d.text);
	$('script,style').remove();
	const text = clean($.text());
	if (!text) return null;
	return card('微博', d.user?.screen_name ? d.user.screen_name + '的微博' : short(text, 60),
		text, d.pics?.[0]?.large?.url || d.page_info?.page_pic?.url, u);
}

// Desktop movie pages can redirect to themselves. Resolve the same public
// numeric ID directly on the mobile site without following arbitrary redirects.
async function maoyan(u, get) {
	const news = /^\/(?:films\/|asgard\/)?news\/(\d+)\/?$/.exec(u.pathname);
	const film = /^\/(?:films|moviedp|(?:asgard\/)?movie)\/(\d+)(?:\/preview)?\/?$/.exec(u.pathname);
	if (!news && !film) return null;
	const target = new URL('https://m.maoyan.com/asgard/' + (news ? 'films/news/' + news[1] : 'movie/' + film[1]));
	const { body, location, rating } = await get(target.href);
	if (location) return null;
	const $ = load(body);
	const heading = news ? $('h2.title').first().text() : $('.movie-info h1').first().text();
	const content = news ? $('article.content').first() : $('.movie-info .content,.movie-page .content').first();
	content.find('script,style').remove();
	const poster = (news ? content.find('img') : $('img.poster')).toArray()
		.map(el => $(el).attr('data-src') || $(el).attr('src')).find(src => /^(?:https?:)?\/\//.test(src));
	const result = card('猫眼电影', heading, content.text() || $('meta[name="description"]').attr('content'), poster, target);
	if (result && /adult|rta-5042/i.test(rating)) result.sensitive = true;
	return result;
}

const drives = new Set(['百度网盘', '阿里云盘', '夸克网盘']);

function shareCard(site, page, u) {
	if (!drives.has(site)) return page;
	const title = clean(page?.title);
	if (title && ![site, site + '分享', u.hostname].includes(title) && !/^(百度网盘|阿里云盘|夸克网盘)[ -]/.test(title)) return page;
	// A generic landing page does not establish the name or availability of a file.
	return { ...card(site, site + '分享链接', null, null, u), icon: page?.icon || null, sensitive: page?.sensitive };
}

// Narrow host and path matches keep homepages and unrelated routes on upstream Summaly.
const pages = [
	['微信公众号', ['mp.weixin.qq.com'], /^\/s(?:\/|$)/, '#activity-name', '#js_content', '#js_name'],
	['小红书', ['www.xiaohongshu.com', 'xiaohongshu.com', 'www.rednote.com'], /^\/(?:explore|discovery\/item)\/[\da-f]+/i, '#detail-title', '#detail-desc', '.author .username'],
	['抖音', ['www.douyin.com', 'douyin.com', 'www.iesdouyin.com'], /^\/(?:share\/)?(?:video|note)\/\d+/, 'h1', '[data-e2e="video-desc"]', '[data-e2e="user-info"]'],
	['知乎', ['www.zhihu.com', 'zhihu.com', 'zhuanlan.zhihu.com'], /^\/(?:question|p|answer)\/\d+/, '.QuestionHeader-title,.Post-Title', '.RichContent-inner,.Post-RichText', '.AuthorInfo-name'],
	['豆瓣', ['movie.douban.com', 'music.douban.com', 'book.douban.com'], /^\/subject\/\d+\/?$/, 'h1,.sub-title', '.subject-intro,.intro,#link-report', '.rating_num'],
	['简书', ['www.jianshu.com', 'jianshu.com'], /^\/p\/\w+/, 'h1', 'article p', '.author .name'],
	['IT之家', ['www.ithome.com', 'm.ithome.com'], /^\/(?:0\/\d+\/\d+\.htm|html\/\d+\.htm)/, 'h1', '#paragraph p,.post_content p', '#author'],
	['百度百科', ['baike.baidu.com'], /^\/item\//, 'h1', '.lemma-summary,[class*="lemmaSummary"]', ''],
	['掘金', ['juejin.cn'], /^\/post\/\d+/, '.article-title', '.article-content p', '.author-name'],
	['少数派', ['sspai.com'], /^\/post\/\d+/, 'h1', '.article-body p', '.nickname'],
	['CSDN', ['blog.csdn.net'], /^\/[^/]+\/article\/details\/\d+/, '#articleContentId', '#content_views p', '#uid'],
	['百度贴吧', ['tieba.baidu.com'], /^\/p\/\d+/, '.core_title_txt', '.d_post_content', '.p_author_name'],
	['V2EX', ['v2ex.com', 'www.v2ex.com'], /^\/t\/\d+/, 'h1', '.topic_content', '.header small a'],
	['百度网盘', ['pan.baidu.com'], /^\/(?:s\/|share\/init)/, '.file-name', '.share-info', ''],
	['夸克网盘', ['pan.quark.cn'], /^\/s\//, '.file-name', '.share-info', ''],
	['阿里云盘', ['www.alipan.com', 'www.aliyundrive.com'], /^\/s\//, '.file-name', '.share-info', ''],
];

export function parsePage(u, site, body, selectors, $ = load(body)) {
	const meta = key => clean($('meta[property="' + key + '"],meta[name="' + key + '"]').first().attr('content'));
	const text = selector => selector ? clean($(selector).first().text()) : '';
	if (blocked.test(text('title'))) return null;
	const [heading, content, author] = selectors;
	let data = {};
	for (const tag of $('script[type="application/ld+json"]').toArray()) {
		try {
			const schema = JSON.parse($(tag).text());
			const entries = Array.isArray(schema) ? schema : schema?.['@graph'] || [schema];
			const item = entries.find(v => /^(Article|NewsArticle|BlogPosting|VideoObject|SocialMediaPosting|Question|Movie)$/.test(v?.['@type']));
			if (item) { data = item; break; }
		} catch { /* Ignore malformed structured data. */ }
	}
	const media = data.thumbnailUrl || data.image;
	const first = Array.isArray(media) ? media[0] : media;
	const title = meta('og:title') || meta('twitter:title') || clean(data.headline) || clean(data.name) || text(heading) || text('title');
	const description = meta('og:description') || meta('description') || clean(data.description) || text(content);
	const cover = meta('og:image') || meta('twitter:image') || clean(first?.url || first) || $('link[rel="image_src"]').attr('href')
		|| $('article img,#js_content img,.article-content img,#content_views img').first().attr('data-src')
		|| $('article img,.article-content img,#content_views img').first().attr('src');
	const result = card(site, title, description, cover, u, meta('author') || clean(data.author?.name) || text(author));
	if (!result || (!result.description && !result.thumbnail && !text(heading) && !meta('og:title'))) return null;
	result.icon = image($('link[rel~="icon"]').first().attr('href'), u);
	result.sensitive = meta('mixi:content-rating') === '1' || /adult|mature|restricted|rta-5042/i.test(meta('rating'));
	return result;
}

async function publicNews(u, get, name) {
	const target = new URL(u.origin + u.pathname);
	if (name === 'Google Play') target.search = '?hl=en&gl=US';
	const { body, location, rating } = await get(target.href, { english: true });
	if (name === 'Epic Games' && location) {
		const redirect = new URL(location, target);
		if (redirect.origin === target.origin && redirect.pathname === '/auth/login') {
			const link = card(name, 'Epic Games · 社区帖子', '未获取到正文，请打开原链接查看', null, u);
			link.icon = 'https://store.epicgames.com/favicon.ico';
			return link;
		}
	}
	if (location) return null;
	const $ = load(body);
	const result = parsePage(target, name, body, ['h1', 'article p', ''], $);
	if (!result?.thumbnail || !$('meta[property="og:title"]').length) return null;
	result.title = decode(result.title);
	if (result.description) result.description = decode(result.description);
	if (/adult|rta-5042/i.test(rating)) result.sensitive = true;
	return result;
}

const routes = [
	['Epic Games', ['communities.epicgames.com'], /^\/thread\/[\w-]+\/[\w-]+\/?$/, publicNews],
	['Google Play', ['play.google.com'], /^\/store\/apps\/eventdetails\/\d+\/?$/, publicNews],
	['Call of Duty', ['www.callofduty.com'], /^\/blog\/\d{4}\/\d{2}\/[\w-]+\/?$/, publicNews],
	['猫眼电影', ['www.maoyan.com', 'maoyan.com', 'm.maoyan.com'], /^\/(?:films\/news|(?:asgard\/)?news|films|moviedp|(?:asgard\/)?movie)\/\d+(?:\/preview)?\/?$/, maoyan],
	['哔哩哔哩', ['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'], /^\/(?:video\/(?:BV[\da-zA-Z]{10}|av\d+)|bangumi\/media\/md\d+)\/?$/, bilibili],
	['网易云音乐', ['music.163.com', 'y.music.163.com'], /^\/(?:m\/)?song\/?$/, netease],
	['微博', ['weibo.com', 'www.weibo.com', 'm.weibo.cn', 'weibo.cn'], /^\/(?:(?:\d+|detail|status)\/[a-zA-Z0-9]+|2\/detail\/\d+)\/?$/, weibo],
	...pages.map(([site, hosts, path, ...selectors]) => [site, hosts, path, async (u, get) => {
		if (site === '百度百科') {
			const entry = await baike(u, get, card).catch(() => null);
			if (entry) return entry;
		}
		const target = site === '豆瓣'
			? 'https://m.douban.com/' + u.hostname.split('.')[0] + u.pathname.replace(/\/?$/, '/') : u.href;
		const { body, location, rating } = await get(target);
		if (location && site !== '豆瓣') return null;
		const $ = load(body);
		const result = parsePage(new URL(target), site, body, selectors, $);
		if (result && /adult|rta-5042/i.test(rating)) result.sensitive = true;
		if (result && site === '简书') return jianshu(result, $, get);
		return result;
	}]),
];
const shortHosts = new Map([['b23.tv', '哔哩哔哩'], ['v.douyin.com', '抖音'], ['xhslink.com', '小红书'], ['www.xhslink.com', '小红书']]);
const valid = u => /^https?:$/.test(u.protocol) && !u.username && !u.password && !u.port;

function route(u) {
	return valid(u) && routes.find(([, hosts, path]) => hosts.includes(u.hostname) && path.test(u.pathname));
}

/** @returns {import("../src/iplugin.js").SummalyPlugin[]} */
export function createPlugins(general, fetchPage = request) {
	const plugins = routes.map(([name, hosts, path, parse]) => ({
		name, skipRedirectResolution: parse === publicNews,
		test: u => valid(u) && (shortHosts.get(u.hostname) === name || (hosts.includes(u.hostname) && path.test(u.pathname))),
		async summarize(original, opts) {
			const start = Date.now();
			const limit = parse === publicNews || name === '豆瓣' ? 4100 : 2400;
			const signal = AbortSignal.timeout(Math.min(limit, opts.operationTimeout ?? limit));
			const get = (url, options) => fetchPage(url, signal, options);
			const u = new URL(original);
			u.protocol = 'https:';
			try {
				let target = u;
				if (shortHosts.has(u.hostname)) {
					const { location } = await get(u.href);
					if (!location) throw Error('Missing redirect');
					target = new URL(location, u);
					if (route(target)?.[0] !== name) throw Error('Unexpected destination');
					target.protocol = 'https:';
				}
				const result = await parse(target, get, name);
				if (result) return shareCard(name, result, target);
			} catch { /* Unsupported or unavailable public metadata. */ }
			const basic = unavailable(u, name, card);
			let fallback;
			try {
				fallback = await general(original, { ...opts, operationTimeout: Math.max(500, 4400 - (Date.now() - start)) });
			} catch (err) {
				if (basic) return basic;
				throw err;
			}
			if (basic && (!fallback?.title || blocked.test(clean(fallback.title)) ||
				['知乎', '百度百科', '知乎 - 有问题，就会有答案', u.hostname].includes(clean(fallback.title)))) return basic;
			if (fallback && blocked.test(clean(fallback.title))) return null;
			if (fallback?.thumbnail && /\/transparent\.png/i.test(fallback.thumbnail)) fallback.thumbnail = null;
			return shareCard(name, fallback, original);
		},
	}));
	plugins.push(...publicPlugins(general, fetchPage, card, valid));
	plugins.push({
		name: '新浪新闻',
		test: u => valid(u) && ['www.sina.cn', 'sina.cn'].includes(u.hostname) && /^\/news\/detail\/\d{14,20}\.html$/.test(u.pathname),
		async summarize(u, opts) {
			const start = Date.now();
			const page = await general(u, opts);
			if (page?.title !== '手机新浪网' || page.sensitive) return page;
			const id = u.pathname.split('/').pop().split('.')[0];
			const remaining = (opts.operationTimeout ?? 4500) - (Date.now() - start);
			if (remaining < 300) return page;
			const signal = AbortSignal.timeout(Math.min(1800, remaining));
			return await publicPost(id, url => fetchPage(url, signal), card).catch(() => null) || page;
		},
	});
	return plugins;
}
