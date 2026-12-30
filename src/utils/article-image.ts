import type { CheerioAPI } from 'cheerio';

type Entry = Record<string, unknown>;

export function imageUrl(value: unknown, base: URL): string | null {
	if (typeof value !== 'string' || !value.trim()) return null;
	try {
		const u = new URL(value.trim(), base);
		if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
		if (/\/(?:transparent|spacer|pixel|blank|1x1)\.(?:gif|png|webp)$/i.test(u.pathname)) return null;
		if (u.hostname.endsWith('.sinaimg.cn')) {
			if (u.pathname.startsWith('/default/')) return null;
			u.protocol = 'https:';
		}
		return u.href;
	} catch {
		return null;
	}
}

const mediaTypes = new Set(['Article', 'NewsArticle', 'BlogPosting', 'SocialMediaPosting', 'VideoObject', 'Movie', 'Product', 'VideoGame', 'ImageObject']);

function structuredImage($: CheerioAPI, base: URL): string | null {
	for (const script of $('script[type="application/ld+json"]').slice(0, 12).toArray()) {
		const raw = $(script).text();
		if (raw.length > 512000) continue;
		let data: Entry | Entry[];
		try {
			data = JSON.parse(raw) as Entry | Entry[];
		} catch {
			continue;
		}
		const entries: Entry[] = Array.isArray(data) ? data : Array.isArray(data?.['@graph']) ? data['@graph'] as Entry[] : [data];
		for (const item of entries.slice(0, 40)) {
			const type = item?.['@type'];
			const types = Array.isArray(type) ? type : [type];
			if (!types.some(t => typeof t === 'string' && mediaTypes.has(t))) continue;
			for (const field of [item.image, item.img, item.thumbnailUrl, types.includes('ImageObject') ? item.contentUrl : null]) {
				for (const candidate of Array.isArray(field) ? field : [field]) {
					const obj = candidate as Entry | null;
					const href = imageUrl(obj?.url ?? obj?.contentUrl ?? candidate, base);
					if (href) return href;
				}
			}
		}
	}
	return null;
}

// Some film detail pages publish only the distributor's name and logo in their head.
export function filmDetails($: CheerioAPI, base: URL) {
	const host = base.hostname.replace(/^www\./, '');
	if (host === 'eurospace.co.jp' && base.pathname === '/works/detail.php') {
		const work = $('#workDetail');
		const lead = work.find('h4').first().clone();
		lead.find('br').replaceWith(' ');
		return {
			title: work.find('h2').first().text().trim(),
			description: lead.text().trim(),
			image: imageUrl(work.find('img[src*="/uploadfile/master/"]').first().attr('src'), base),
		};
	}
	if (host === 'mongrelmedia.com' && base.pathname === '/index.php/filmlink') {
		const link = $('a[href]').filter((_, el) => $(el).text().trim() === 'Download Poster').first();
		return { title: $('#film_title').first().text().trim(), image: imageUrl(link.attr('href'), base) };
	}
	if (host === 'avex-pictures.co.jp' && base.pathname.startsWith('/lineup/')) {
		return { title: $('h1.articleTtl').first().text().trim(), image: imageUrl($('img.movie__img').first().attr('src'), base) };
	}
	return null;
}

const coverSelectors = new Map([
	['www.imageforum.co.jp', '.movie-left img.attachment-movie'],
	['my.99.com', '.sub_p img[src*=".99.com/my/"]'],
	['zt.ztgame.com', '#maintext img[src*="siteres.ztgame.com/"], .detail img[src*="siteres.ztgame.com/"]'],
	['www.psfilmfest.org', '.flexslider .slides .img-wrap img'],
]);

export function articleImage($: CheerioAPI, base: URL): string | null {
	for (const key of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image']) {
		for (const entry of $(`meta[property="${key}"],meta[name="${key}"],meta[itemprop="${key}"]`).toArray()) {
			const href = imageUrl($(entry).attr('content'), base);
			if (href) return href;
		}
	}
	const linked = imageUrl($('link[rel="image_src"]').attr('href'), base);
	if (linked) return linked;

	const selector = coverSelectors.get(base.hostname);
	if (selector) {
		const src = imageUrl($(selector).first().attr('src'), base);
		if (src && base.hostname !== 'www.psfilmfest.org') return src;
		// Festival carousels can also contain unrelated promotions.
		if (src) {
			const slug = new URL(src).pathname.split('/').pop()?.toLowerCase().split('%20hero')[0].replaceAll('%20', '-');
			if (slug && base.pathname.includes(slug)) return src;
		}
	}

	const root = $('article, [itemprop="articleBody"], .article-content, .post-content, .entry-content').first();
	const pictures = root.find('video[poster], img').slice(0, 20).toArray();
	const sina = base.hostname === 'www.sina.cn' || base.hostname === 'sina.cn';
	if (!sina) {
		const structured = structuredImage($, base);
		if (structured) return structured;
	}
	for (const node of pictures) {
		const el = $(node);
		if (el.closest('header,footer,nav,aside,.avatar,.author,.related,.comments').length) continue;
		if (/avatar|logo|emoji|icon|badge|qrcode|tracking/i.test([el.attr('class'), el.attr('src')].join(' '))) continue;
		if (['width', 'height'].some(key => /^\d+$/.test(el.attr(key) ?? '') && Number(el.attr(key)) < 32)) continue;
		for (const key of ['poster', 'data-original-src', 'data-original', 'data-src', 'data-lazy-src', 'src']) {
			const href = imageUrl(el.attr(key), base);
			if (href) return href;
		}
	}
	return sina ? structuredImage($, base) : null;
}
