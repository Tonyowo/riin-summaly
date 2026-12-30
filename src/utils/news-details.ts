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
	const photoUrl = (src: string | undefined, host = url.hostname) => {
		if (!src || src.startsWith('#')) return undefined;
		try {
			const u = new URL(src, url);
			if (host === 'kyoranreijo-pr.com' && u.protocol === 'http:') u.protocol = 'https:';
			if (u.protocol === 'https:' && u.hostname === host && !u.username && !u.password && !u.port &&
				!/(?:spacer|pixel|blank|transparent)\./i.test(u.pathname)) return u.href;
		} catch { /* Keep the original metadata. */ }
		return undefined;
	};
	const photo = (selector: string, host = url.hostname) => {
		const img = $(selector).first();
		const src = img.attr('data-src') || img.attr('src');
		return photoUrl(src, host);
	};
	const poster = (selector: string) => {
		const src = $(selector).first().attr('src');
		const id = src && /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?#]|$)/.exec(src)?.[1];
		return id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : undefined;
	};
	const path = url.pathname;
	switch (url.hostname) {
		case 'darkheresy.owlcat.games': {
			const id = /^\/news\/[a-z-]+\/(\d+)\/?$/.exec(path)?.[1];
			const raw = id && $('[data-page]').attr('data-page');
			if (!raw) break;
			try {
				const page = JSON.parse(raw);
				const item = page?.props?.newsItem;
				if (page?.component !== 'news/Detail' || page.url !== path || item?.publish !== true ||
					String(item.id) !== id || typeof item.title !== 'string') break;
				const src = item.image_preview_large || item.image_preview;
				return {
					title: item.title.trim(),
					description: typeof item.short_description === 'string' ? item.short_description.trim() : undefined,
					image: typeof src === 'string' && src.startsWith(url.origin + '/storage/news/') ? photoUrl(src) : undefined,
				};
			} catch { /* Malformed page state: retain normal metadata. */ }
			break;
		}
		case 'goteborgfilmfestival.se':
			if (path === '/en/submissions/' && $('h1#submissions').length) return {
				title: text('h1#submissions'), description: text('h1#submissions ~ p.inner-content-width:has(.font-bold)'),
				image: photo('h1#submissions ~ figure img') ?? null,
			};
			break;
		case 'mtr.wasabii.com.tw':
			if (path === '/notice/noticeContent.aspx' && /^\d+$/.test(url.searchParams.get('K') ?? '')) return {
				// The event CDN requires legacy TLS renegotiation. Prefer the working site icon.
			title: text('#lblTitle'), description: text('#lblDetail'), image: photo('#lblDetail img') ?? null,
			};
			break;
		case 'www.layton.jp':
			if (/^\/jouki\/[a-z-]+\/patchnote\/ver_[\d_]+\/?$/.test(path)) return {
				title: text('.detail .mainBox h2 .inTxt > span'), description: text('.detail .read p.txt'),
				image: photo('.detail section img'),
			};
			break;
		case 'ryuji-movie.cinemainfo.jp':
			if (/^\/\d+\/?$/.test(path)) return {
				title: text('.detail-box .ttl'), description: text('.detail-box .txt-area p'), image: photo('.detail-box .txt-area img'),
			};
			break;
		case 'spice-and-wolf.com':
			if (/^\/news\/detail_[\d_]+\.html$/.test(path)) return {
				title: text('.newsArticle .newsTitle_title'), description: text('.newsArticleIn p'),
				image: photo('.newsArticleIn img') ?? poster('.newsArticleIn iframe'),
			};
			break;
		case 'highlandfilmgroup.com':
			if (/^\/movies\/[\w-]+\/?$/.test(path)) return {
				title: text('h1'), description: text('h1 ~ .text-justify p:not(.font-bold)'),
				image: photo('.aspect-poster img[src*="/highland/posters/"]', 'cdn.i2ic.com'),
			};
			break;
		case 'kyoranreijo-pr.com':
			if (/^\/\d+\/?$/.test(path)) return {
				title: text('.article-title .title'), description: text('.article-text p'),
				image: photo('.article-text img') ?? poster('.article-text iframe'),
			};
			break;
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
