import { load } from 'cheerio';

// Only reviewed, public permalinks. A similar slug, sequel, or another edition
// of an event is not a match. Never send the submitted URL to another site.
const catalog = new Map([
	['https://www.iqiyi.com/v_24os2gun17k.html', {
		match: /汪汪队.*恐龙岛/, movie: '1185806-paw-patrol-the-dino-movie', year: 2026,
	}],
	['https://www.fathomentertainment.com/releases/its-a-wonderful-life-80th-anniversary', {
		slash: true, match: /wonderful life.*80th anniversary/i, movie: '1585-it-s-a-wonderful-life', year: 1946, edition: '80 周年放映',
	}],
	['https://www.paramountpressexpress.com/cbs-entertainment/shows/84th-annual-golden-globes', {
		slash: true, match: /84th (?:annual )?golden globes/i,
		article: 'https://goldenglobes.com/articles/nikki-glaser-to-host-jan-10-2027-golden-globes/',
	}],
	['https://store.epicgames.com/zh-CN/p/plateup-a99631', {
		match: /速速上菜|PlateUp!/i, app: 1599600,
		cover: 'https://cdn1.epicgames.com/spt-assets/c77b556bacac4a69b76989c30e1731a7/plateup-komv5.png?h=480&quality=medium&resize=1&w=854',
	}],
	['https://www.fortnite.com/news/doomsday-descends-into-fortnite-reload', {
		match: /Doomsday Descends into Fortnite Reload/i,
		// Editorial digest of this specific news post and its original hero asset.
		digest: '12 月 17 日起，玩家可在 Reload 的末日岛选择加入复仇者联盟或毁灭博士阵营，赢得对抗并解锁阵营宝箱。',
		cover: 'https://cms-assets.unrealengine.com/cm6l5gfpm05kr07my04cqgy2x/resize=fit:clip,width:1920/quality=value:80/cmxmkq4u801t808n2g1tmax4u',
	}],
]);

export function catalogKey(u) {
	if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
	const url = u.origin + u.pathname.replace(/\/$/, '');
	return catalog.has(url) ? url : null;
}

async function movieDetails(item, get, card) {
	const url = 'https://www.themoviedb.org/movie/' + item.movie;
	const { body, location } = await get(url + '?language=zh-CN');
	if (location) return null;
	const $ = load(body);
	for (const el of $('script[type="application/ld+json"]').toArray()) {
		let film;
		try { film = JSON.parse($(el).text()); } catch { continue; }
		if (film?.['@type'] !== 'Movie' || film.url !== url || !film.datePublished?.startsWith(item.year + '-')) continue;
		const image = $('meta[property="og:image"]').attr('content');
		if (!film.name || !film.description || !image?.startsWith('https://media.themoviedb.org/t/p/')) return null;
		return card('TMDB · 影片资料', [film.name, item.edition].filter(Boolean).join(' · '), film.description, image, new URL(url));
	}
	return null;
}

async function alternate(item, u, get, card) {
	if (item.movie) return movieDetails(item, get, card);
	if (item.article) {
		const { body, location } = await get(item.article);
		if (location) return null;
		const $ = load(body);
		const meta = field => $('meta[property="og:' + field + '"]').attr('content');
		const description = meta('description');
		if (!item.match.test(description) || !meta('image')?.startsWith('https://goldenglobes.com/')) return null;
		return card('Golden Globes · 官方资料', '第 84 届金球奖', description, meta('image'), u);
	}
	if (item.app) {
		const { body, location } = await get('https://store.steampowered.com/api/appdetails?appids=' + item.app + '&l=schinese');
		if (location) return null;
		const record = JSON.parse(body)?.[item.app];
		const game = record?.data;
		if (!record?.success || !game?.short_description || game.steam_appid !== item.app || game.type !== 'game' || !item.match.test(game.name)) return null;
		// Only the game synopsis is shared between platforms. Never import store terms.
		return card('Epic Games Store · Steam 游戏简介', game.name, game.short_description, item.cover, u);
	}
	return card('Fortnite · 官方新闻摘编', 'Doomsday Descends into Fortnite Reload', item.digest, item.cover, u);
}

export async function catalogPreview(key, site, request, card, parsePage, ms) {
	const item = catalog.get(key);
	if (!item) return null;
	const u = new URL(key);
	const signal = AbortSignal.timeout(ms);
	const get = url => request(url, signal, { neutral: true });
	// Reserve time for the alternate. Do not follow login or regional redirects.
	try {
		const { body, location, rating } = await request(key + (item.slash ? '/' : ''),
			AbortSignal.timeout(Math.min(ms, 1300)), { neutral: true });
		if (!location) {
			const page = parsePage(u, site, body, ['h1', 'article p', '']);
			if (page?.sensitive || /adult|mature|restricted|rta-5042/i.test(rating)) {
				return item.match.test(page?.title) ? { ...page, sensitive: true } : null;
			}
			if (page?.thumbnail && page.description && item.match.test(page.title)) return page;
		}
	} catch (e) {
		if (![403, 406].includes(e.statusCode) && !['AbortError', 'TimeoutError'].includes(e.name) && !(e.statusCode >= 500)) throw e;
	}
	return alternate(item, u, get, card);
}
