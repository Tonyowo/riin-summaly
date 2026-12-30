import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { setInterval, clearInterval, setTimeout, clearTimeout } from 'node:timers';
import { load } from 'cheerio';
import { request } from './request.mjs';

const people = 'https://people.com/google-news-sitemap.xml';
const films = 'https://www.cineworld.co.uk/films/';
const hour = 3600000;
const clean = value => value?.replace(/\s+/g, ' ').trim();
const key = u => createHash('sha256').update(u.origin + u.pathname.replace(/\/$/, '')).digest('hex');

function route(u) {
	if (u.username || u.password || u.protocol !== 'https:' || u.port) return null;
	if (u.hostname === 'people.com' && /^\/[\w-]+-\d+\/?$/.test(u.pathname)) return people;
	if (u.hostname === 'www.cineworld.co.uk' && /^\/films\/\d+-[\w-]+\/?$/.test(u.pathname)) return films;
	return null;
}

function cover(value, source) {
	if (!value || value.length > 2048 || !URL.canParse(value, source)) return null;
	const u = new URL(value, source);
	if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
	if (source === people) return u.hostname === 'people.com' && u.pathname.startsWith('/thmb/') ? u.href : null;
	return /(^|\.)cineworld\.co\.uk$/.test(u.hostname) && !/placeholder|logo|favicon/i.test(u.pathname) ? u.href : null;
}

export function parseIndex(source, body) {
	const rows = new Map();
	const add = (href, name, synopsis, image) => {
		if (!href || !URL.canParse(href, source)) return;
		const u = new URL(href, source);
		const title = clean(name);
		if (route(u) !== source || !title || title.length > 300 || /^(attention required|error|log in|just a moment|access denied|book now|showtimes)/i.test(title)) return;
		const description = clean(synopsis)?.slice(0, 500);
		rows.set(key(u), { title, description: description && description !== title ? description : null, thumbnail: cover(image, source) });
	};
	if (source === people) {
		const $ = load(body, { xml: true });
		for (const row of $('urlset > url').slice(0, 2000).toArray()) {
			const entry = $(row);
			add(entry.children('loc').text().trim(), entry.find('news\\:title').text(), null, entry.find('image\\:loc').first().text().trim());
		}
	} else if (source === films) {
		const $ = load(body);
		if (/attention required|just a moment|access denied/i.test($('title').text())) return rows;
		for (const script of $('script[type="application/ld+json"]').slice(0, 20).toArray()) {
			let obj;
			try { obj = JSON.parse($(script).text()); } catch { continue; }
			for (const group of [obj].flat().flatMap(o => o?.['@graph'] ?? o)) {
				for (const item of [group?.itemListElement ?? group].flat()) {
					const movie = item?.item ?? item;
					if (movie?.['@type'] !== 'Movie') continue;
					const img = [movie.image].flat()[0];
					add(movie.url ?? item.url, movie.name, movie.description, img?.url ?? img);
				}
			}
		}
		for (const node of $('a[href*="/films/"]').slice(0, 1000).toArray()) {
			const link = $(node);
			const image = link.find('img').first();
			const href = link.attr('href');
			if (!URL.canParse(href, films) || rows.has(key(new URL(href, films)))) continue;
			add(href, link.find('h2,h3,h4,[itemprop="name"]').first().text() || image.attr('alt'),
				link.find('[itemprop="description"]').first().text(), image.attr('data-src') || image.attr('src'));
		}
	}
	return rows;
}

// The feed rotates quickly. Store only public metadata and hashes of exact
// paths. A different article about the same person must never be substituted.
export async function officialIndex(file, get = request, now = Date.now) {
	let articles = new Map();
	let cinema = new Map();
	let expiry = 0;
	let timer;
	const pending = new Map();
	const next = new Map();
	try {
		const saved = JSON.parse(await readFile(file, 'utf8'));
		articles = new Map(saved.filter(([, row]) => row.until > now()).slice(-3000));
	} catch (err) {
		if (err.code !== 'ENOENT') console.warn('Ignoring unreadable news index');
	}

	async function update(source) {
		const response = await get(source, AbortSignal.timeout(1200), { neutral: true });
		if (response.location || /adult|rta-5042/i.test(response.rating || '')) return;
		const rows = parseIndex(source, response.body);
		if (!rows.size) return;
		if (source === films) {
			cinema = rows;
			expiry = now() + hour;
			next.set(source, expiry);
			return;
		}
		for (const [id, page] of rows) {
			articles.delete(id);
			articles.set(id, { page, until: now() + 7 * 24 * hour });
		}
		articles = new Map([...articles].filter(([, row]) => row.until > now()).slice(-3000));
		next.set(source, now() + hour);
		await writeFile(file + '.tmp', JSON.stringify([...articles]), { mode: 0o600 });
		await rename(file + '.tmp', file);
	}

	function refresh(source) {
		if (pending.has(source)) return pending.get(source);
		if (next.get(source) > now()) return;
		next.set(source, now() + 15 * 60000);
		const task = update(source).catch(() => {}).finally(() => pending.delete(source));
		pending.set(source, task);
		return task;
	}

	function watch() {
		if (!timer) {
			timer = setInterval(() => refresh(people), 6 * hour);
			timer.unref();
		}
	}

	if (articles.size) watch();

	return {
		async prefer(card) {
			if (card?.sensitive || !card?.description?.startsWith('未获取到') || !URL.canParse(card.url)) return card;
			const u = new URL(card.url);
			const source = route(u);
			if (!source) return card;
			if (source === people) watch();
			const id = key(u);
			const lookup = () => source === films ? (expiry > now() && cinema.get(id)) :
				(articles.get(id)?.until > now() && articles.get(id).page);
			const existing = lookup();
			const task = refresh(source);
			if (!existing && task) {
				// Keep the four-second site adapter within Misskey's five-second deadline.
				let timeout;
				try {
					await Promise.race([task, new Promise(resolve => { timeout = setTimeout(resolve, 500); })]);
				} finally {
					clearTimeout(timeout);
				}
			}
			const page = lookup();
			return page ? { ...card, ...page } : card;
		},
		async close() {
			clearInterval(timer);
			await Promise.all(pending.values());
		},
	};
}
