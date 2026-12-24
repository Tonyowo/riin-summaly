import type { CheerioAPI } from 'cheerio';

type Details = { title?: string; description?: string; image?: string | null; site?: string };

// Some publishers repeat the site's social card on every article. Stay inside
// the story, leaving unrelated pages and the original rating/player untouched.
export function newsDetails($: CheerioAPI, url: URL, title: string): Details {
	const text = (selector: string) => {
		const block = $(selector).first().clone();
		block.find('script,style,noscript,nav,.ymd').remove();
		block.find('br,p,li').after(' ');
		return block.text().replace(/\s+/g, ' ').trim() || undefined;
	};
	const photo = (selector: string, host = url.hostname) => {
		const img = $(selector).first();
		const src = img.attr('data-src') || img.attr('src');
		if (!src || src.startsWith('#')) return undefined;
		try {
			const u = new URL(src, url);
			if (u.protocol === 'https:' && u.hostname === host && !u.username && !u.password && !u.port &&
				!/(?:spacer|pixel|blank|transparent)\./i.test(u.pathname)) return u.href;
		} catch { /* Keep the original metadata. */ }
		return undefined;
	};
	const poster = (selector: string) => {
		const src = $(selector).first().attr('src');
		const id = src && /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?#]|$)/.exec(src)?.[1];
		return id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : undefined;
	};
	const path = url.pathname;
	switch (url.hostname) {
		case 'www.aniplex.co.jp':
			if (/^\/(?:lineup\/[\w-]+\/)?news\/detail\/?$/.test(path)) {
				const body = 'article.p-news-single .p-news-single__text';
				return { title: text('article.p-news-single .p-news-single__title'), description: text(body), image: photo(body + ' img') ?? poster(body + ' iframe') };
			}
			break;
		case 'www.nintendo.com':
			if (/^\/us\/whatsnew\//.test(path)) return {
				title: text('main article h1'), description: text('main article p'), image: photo('main article img', 'assets.nintendo.com'),
			};
			break;
		case 'en-americas-support.nintendo.com': {
			const key = $('article .imageWrap img').first().attr('src');
			if (path.startsWith('/app/answers/detail/') && key && /^[\w-]{2,150}$/.test(key)) {
				return { image: 'https://csassets.nintendo.com/noaext/image/private/f_auto/q_auto/t_KA_default/' + key };
			}
			break;
		}
		case 'www.level5.co.jp':
			if (path.startsWith('/news/') && $('.sec').length) return {
				title: text('h2'), description: text('.sec p'), image: photo('h1 img[src^="img/"]'),
			};
			break;
		case 'www.kogyotsushin.com':
			if (path.startsWith('/archives/topics/')) return {
				title: text('#topics-title'), description: text('.m.topics p'), image: photo('.m.topics .ph-R img'),
			};
			break;
		case 'corp.toei-anim.co.jp':
			if (path.startsWith('/ja/press/')) return {
				title: text('.page-intro h1') ?? title.replace(/<br\s*\/?>/gi, ' '),
				description: text('.rich-text p'), image: photo('.rich-text img') ?? photo('.abstractImage img'),
			};
			break;
		case 'lastdance-movie.jp':
			if (path === '/') return { image: photo('.fv-pc-photo img'), description: text('.about-intro') };
			break;
		case 'busshi-movie.com':
			if ($('#topics #singlebox').length) return {
				title: text('#topics #single h3'), description: text('#topics #singlebox p'),
				image: photo('#topics #singlebox img') ?? poster('#topics #singlebox iframe') ?? null,
			};
			break;
		case 'www.nhk.or.jp':
			// The media proxy times out on both the desktop and mobile key visuals.
			if (path.startsWith('/kouhaku/') && $('.kv picture img[src^="/kouhaku/assets/"]').length) return { image: null };
			break;
		case 'abema.tv':
			if (/^(?:エラー|Error)\s*[|｜-]\s*ABEMA$/i.test(title.trim())) {
				return { title: 'ABEMA', site: 'ABEMA', description: '未获取到详情，请打开原链接查看', image: null };
			}
	}
	return {};
}
