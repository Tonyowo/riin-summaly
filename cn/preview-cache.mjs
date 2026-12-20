import { catalogKey } from './catalog.mjs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const hour = 3600000;
const lifetime = entry => (entry?.catalog ? 7 : 1) * 24 * hour;
const fresh = entry => entry?.catalog ? 6 * hour : hour;
const key = u => createHash('sha256').update(u.origin + u.pathname + u.search).digest('hex');
const temporary = e => ['TimeoutError', 'AbortError'].includes(e.name) ||
	['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(e.code) || e.statusCode >= 500;

// Private to the standalone server. Only adapters for public, language-independent
// posts may insert entries. Don't persist request URLs, HTML or failed cards.
export async function openCache(file, now = Date.now, retryDelay = 1500) {
	const entries = new Map();
	const pending = new Set();
	try {
		for (const [id, entry] of JSON.parse(await readFile(file, 'utf8')).slice(-512)) {
			if (entry.time > now() - lifetime(entry) && entry.page?.title && !entry.page.sensitive) entries.set(id, entry);
		}
	} catch (e) {
		if (e.code !== 'ENOENT') console.warn('Ignoring unreadable preview cache');
	}
	let writes = Promise.resolve();

	function save() {
		writes = writes.then(async () => {
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file + '.tmp', JSON.stringify([...entries]), { mode: 0o600 });
			await rename(file + '.tmp', file);
		}).catch(() => console.warn('Unable to save preview cache'));
	}

	function remember(id, page, catalog) {
		if (!page?.title || page.sensitive || (!page.thumbnail && !page.description) || JSON.stringify(page).length > 8192) {
			if (entries.delete(id)) save();
			return;
		}
		entries.delete(id);
		entries.set(id, { time: now(), catalog, page: { ...page } });
		if (entries.size > 512) entries.delete(entries.keys().next().value);
		save();
	}

	// Only the fixed catalog can register refresh callbacks. Never retain
	// arbitrary URLs, headers or per-request options in a timer.
	const watches = new Map();
	let timer;

	async function refresh() {
		for (const [id, { fetch, until }] of watches) {
			const entry = entries.get(id);
			if (!entry || until <= now() || entry.time <= now() - lifetime(entry)) {
				watches.delete(id);
				continue;
			}
			if (entry.time > now() - fresh(entry) || pending.has(id) || pending.size >= 3) continue;
			pending.add(id);
			try {
				const page = await fetch(12000);
				if (entries.get(id) === entry) remember(id, page, true);
			} catch (e) {
				if (!temporary(e)) watches.delete(id);
				if ([401, 403, 404, 410].includes(e.statusCode) && entries.get(id) === entry) remember(id, null, true);
			} finally {
				pending.delete(id);
			}
		}
	}

	return {
		async resolve(u, fetch, budget) {
			const catalog = !!catalogKey(u);
			const id = key(u);
			const old = entries.get(id);
			if (catalog) {
				watches.set(id, { fetch, until: now() + 7 * 24 * hour });
				timer ??= globalThis.setInterval(refresh, hour).unref();
			}
			if (old?.time > now() - fresh(old)) return { ...old.page };
			try {
				const page = await fetch(budget);
				remember(id, page, catalog);
				return page;
			} catch (e) {
				if (!temporary(e)) {
					if ([401, 403, 404, 410].includes(e.statusCode) && entries.delete(id)) save();
					return null;
				}
				if (!pending.has(id) && pending.size < 3) {
					pending.add(id);
					void delay(retryDelay).then(() => fetch(12000)).then(page => remember(id, page, catalog))
						.catch(() => {}).finally(() => pending.delete(id));
				}
				return old?.time > now() - lifetime(old) ? { ...old.page } : null;
			}
		},
		// A retry may finish while Fastify still has the initial basic card.
		prefer(payload) {
			if (!payload?.url || payload.sensitive || !payload.description?.startsWith('未获取到')) return payload;
			const url = new URL(payload.url);
			const entry = entries.get(key(new URL(catalogKey(url) || url.href)));
			return entry?.time > now() - fresh(entry) ? { ...payload, ...entry.page } : payload;
		},
		close() {
			globalThis.clearInterval(timer);
			watches.clear();
			return writes;
		},
		flush: () => writes,
	};
}
