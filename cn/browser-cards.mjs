import { load } from 'cheerio';
import { publicCardPath } from './public-pages.mjs';

const blocked = /^(?:[45]\d\d\b|error\b|access denied|just a moment|attention required|sign in|log in|login|not found|unavailable in your region|sorry - not allowed|please verify|captcha|未获取到|ページが見つかりません)/i;
const path = u => u.pathname.replace(/\/$/, '');

function matches(u, target) {
	const v = new URL(target, u);
	if (v.username || v.password || v.host !== u.host || !/^https?:$/.test(v.protocol)) return false;
	if (path(u) === path(v)) return true;
	return u.hostname === 'store.epicgames.com' && path(v) === path(u).replace(/^\/[a-z-]+\/p\//i, '/p/');
}

function candidate(card) {
	if (card?.sensitive || !card?.description?.startsWith('未获取到') || !URL.canParse(card.url)) return null;
	const u = new URL(card.url);
	if (u.protocol !== 'https:' || u.username || u.password || u.port || u.href.length > 1024) return null;
	if (!publicCardPath(u) && !(u.hostname === 'abema.tv' && /^\/(?:now-on-air\/[\w-]+|channels\/[\w-]+\/slots\/[\w-]+)\/?$/.test(u.pathname))) return null;
	// Never forward arbitrary query strings or fragments to the renderer.
	if (u.search && !(u.hostname === 'www.cineworld.co.uk' && /^\?theater=[\w-]+$/.test(u.search))) return null;
	u.hash = '';
	return u;
}

export async function renderedDetails(u, result, parse, head) {
	if (!result || result.status !== 200 || !result.finalUrl || !matches(u, result.finalUrl)) return null;
	const $ = load(result.headHtml);
	const canonical = $('meta[property="og:url"]').attr('content') || $('link[rel="canonical"]').attr('href');
	if (canonical && !matches(u, canonical)) return null;
	// Some publishers repeat the headline in og:description but supply an
	// actual synopsis in the Twitter or standard description.
	const headline = $('meta[property="og:title"]').attr('content')?.trim();
	if (headline && $('meta[property="og:description"]').attr('content')?.trim() === headline) {
		$('meta[property="og:description"]').remove();
	}
	const page = await parse(u, { $, body: result.headHtml, response: { headers: {}, statusCode: 200, url: result.finalUrl } }, { skipOriginAuxRequests: true });
	const title = page?.title?.trim();
	const description = page?.description?.trim();
	if (page?.sensitive || !title || !description || blocked.test(title) || blocked.test(description) ||
		[page.sitename, u.href, u.host, u.host.replace(/^www\./, '')].includes(title)) return null;
	// Preserve the original site, icon, URL and player. Never cache rendered HTML.
	let thumbnail = null;
	if (page.thumbnail && page.thumbnail !== page.icon && URL.canParse(page.thumbnail)) {
		const image = new URL(page.thumbnail);
		if (/^https?:$/.test(image.protocol) && !image.port && !image.username && !image.password) {
			// Academy Press denies direct HEAD even for its own share images
			// which are available through the Misskey media proxy.
			if (u.hostname === 'press.oscars.org' && image.hostname === u.hostname && image.pathname.startsWith('/s3/files/')) {
				return { title, description, thumbnail: image.href };
			}
			try {
				const res = await head(image.href, { operationTimeout: 2500 });
				if (res.statusCode === 200 && /^image\/(?:png|jpe?g|webp|gif|avif)\b/i.test(res.headers['content-type'])) thumbnail = image.href;
			} catch { /* The text is still useful when the publisher blocks images. */ }
		}
	}
	return { title, description, thumbnail };
}

// Runs after the normal cache lookup, including SQLite hits. The Worker owns
// the account-wide reservation counter. Never delay an HTTP response for it.
export function browserCards(cfg, cache, fetchHead, parse, head, log) {
	const pending = new Set();
	const backoff = new Map();
	const queue = [];
	let timer, running, closed = false, next = 0;

	function schedule() {
		if (closed || timer || running || !queue.length) return;
		timer = globalThis.setTimeout(() => {
			timer = undefined;
			running = run(queue.shift()).finally(() => {
				running = undefined;
				schedule();
			});
		}, Math.max(0, next - Date.now()));
		timer.unref();
	}

	async function run(job) {
		const { u } = job;
		next = Date.now() + 11000;
		let failure, page, result;
		try {
			result = await fetchHead(u.href, { ...cfg, dailyBrowserSeconds: Math.min(480, cfg.dailyBrowserSeconds), timeoutMs: 15000 },
				{ onFailureLog: e => { failure = e.reason; } });
			page = await renderedDetails(u, result, parse, head);
			if (page) cache.store(u, page);
		} catch {
			failure = 'invalid_response';
		}
		log({ host: u.hostname, outcome: page ? (page.thumbnail ? 'cover' : 'text') : failure || 'no_details', ms: result?.browserMs });
		if (failure === 'rate_limited' && !job.retried) {
			next = Date.now() + 11000;
			queue.push({ u, retried: true });
			return;
		}
		pending.delete(u.href);
		if (!page) {
			if (backoff.size >= 512) backoff.delete(backoff.keys().next().value);
			backoff.set(u.href, Date.now() + (result ? 3600000 : 300000));
		}
	}

	return {
		prefer(card) {
			if (!cfg?.enabled || closed) return card;
			const u = candidate(card);
			if (!u) return card;
			const saved = cache.prefer(card);
			if (saved !== card) return saved;
			if (pending.size < 32 && !pending.has(u.href) && !(backoff.get(u.href) > Date.now())) {
				pending.add(u.href);
				queue.push({ u });
				schedule();
			}
			return card;
		},
		async close() {
			closed = true;
			globalThis.clearTimeout(timer);
			await running;
			await cache.flush();
		},
	};
}
