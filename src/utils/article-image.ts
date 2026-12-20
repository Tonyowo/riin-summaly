import type { CheerioAPI } from 'cheerio';

type Entry = Record<string, unknown>;

function imageUrl(value: unknown, base: URL): string | null {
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
			if (!item || !['Article', 'NewsArticle', 'BlogPosting', 'SocialMediaPosting', 'VideoObject', 'Movie', 'Product', 'ImageObject'].includes(String(item['@type']))) continue;
			for (const field of [item.image, item.img, item.thumbnailUrl, item.contentUrl && item['@type'] === 'ImageObject' ? item.contentUrl : null]) {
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

export function articleImage($: CheerioAPI, base: URL): string | null {
	for (const key of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image']) {
		for (const entry of $(`meta[property="${key}"],meta[name="${key}"],meta[itemprop="${key}"]`).toArray()) {
			const href = imageUrl($(entry).attr('content'), base);
			if (href) return href;
		}
	}
	const linked = imageUrl($('link[rel="image_src"]').attr('href'), base);
	if (linked) return linked;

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
