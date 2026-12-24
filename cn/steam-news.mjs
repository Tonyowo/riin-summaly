import { load } from 'cheerio';

const announcement = /^\/news\/app\/(\d{1,10})\/view\/(\d{1,20})\/?$/;

function details(body, app, gid) {
	const feed = JSON.parse(body)?.appnews;
	if (String(feed?.appid) !== app || !Array.isArray(feed.newsitems)) return null;
	// GIDs exceed Number.MAX_SAFE_INTEGER. Never select by order or by title.
	const item = feed.newsitems.find(n => n?.gid === gid && String(n.appid) === app);
	if (!item || typeof item.title !== 'string' || !item.title.trim()) return null;
	const raw = typeof item.contents === 'string' ? item.contents.slice(0, 32000) : '';
	const $ = load(raw);
	$('script,style,iframe').remove();
	$('p,br,li').after(' ');
	const description = $('body').text()
		.replace(/\[img\s+[^\]]*\](?:\[\/img\])?/gi, ' ')
		.replace(/\[(img|previewyoutube|previewyoutubeid|video|table|previewingame|spoiler)(?:=[^\]]*)?\][\s\S]*?\[\/\1\]/gi, ' ')
		.replace(/\[\/?(?:h[1-6]|p|b|i|u|s|url|list|olist|quote|hr|strike|code|\*)(?:=[^\]]*)?\]/gi, ' ')
		.replace(/-{5,}|={5,}/g, ' ').replace(/\s+/g, ' ').trim();
	const picture = (/\[img\s+src="([^"]{1,1024})"/i.exec(raw)?.[1] ??
		/\[img\]([^\[\s]{1,1024})\[\/img\]/i.exec(raw)?.[1])
		?.replace(/^\{STEAM_CLAN_IMAGE\}\//, 'https://clan.fastly.steamstatic.com/images/');
	const thumbnail = picture && /^https:\/\/(?:[\w-]+\.)*(?:steamstatic\.com|steamusercontent\.com|wixstatic\.com)\//i.test(picture) ? picture : null;
	return { title: item.title.trim().slice(0, 200), description: description.slice(0, 450) || null, thumbnail };
}

export function steamNews(general, request, valid) {
	return {
		name: 'Steam News', skipRedirectResolution: true,
		test: u => valid(u) && u.hostname === 'store.steampowered.com' && announcement.test(u.pathname),
		async summarize(u, opts) {
			const [, app, gid] = announcement.exec(u.pathname);
			const signal = AbortSignal.timeout(Math.min(3000, opts.operationTimeout ?? 3000));
			const endpoint = 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=' + app + '&count=15';
			const extra = request(endpoint, signal).then(r => r.location ? null : details(r.body, app, gid)).catch(() => null);
			const base = await general(u, opts);
			if (!base || base.sensitive) return base;
			const article = await extra;
			if (!article) return base;
			return { ...base, ...article, thumbnail: article.thumbnail || base.thumbnail, sitename: 'Steam' };
		},
	};
}
