import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const hour = 3600000;
const key = u => createHash('sha256').update(u.origin + u.pathname + u.search).digest('hex');
const temporary = e => ['TimeoutError', 'AbortError'].includes(e.name) ||
	['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN'].includes(e.code) || e.statusCode >= 500;

// Private to the standalone server. Only adapters for public, language-independent
// posts may insert entries. Don't persist request URLs, HTML or failed cards.
export async function openCache(file, now = Date.now, retryDelay = 1500) {
	const entries = new Map();
	const pending = new Set();
	let retired = false;
	try {
		for (const [id, entry] of JSON.parse(await readFile(file, 'utf8')).slice(-512)) {
			// Old cross-site substitutions must never replace a missing first-party preview.
			if (entry.catalog === true) {
				retired = true;
				continue;
			}
			if (entry.time > now() - 24 * hour && entry.page?.title && !entry.page.sensitive) entries.set(id, entry);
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

	if (retired) save();

	function remember(id, page) {
		if (!page?.title || page.sensitive || (!page.thumbnail && !page.description) || JSON.stringify(page).length > 8192) {
			if (entries.delete(id)) save();
			return;
		}
		entries.delete(id);
		entries.set(id, { time: now(), page: { ...page } });
		if (entries.size > 512) entries.delete(entries.keys().next().value);
		save();
	}

	return {
		store: (u, page) => remember(key(u), page),
		async resolve(u, fetch, budget) {
			const id = key(u);
			const old = entries.get(id);
			if (old?.time > now() - hour) return { ...old.page };
			try {
				const page = await fetch(budget);
				remember(id, page);
				return page;
			} catch (e) {
				if (!temporary(e)) {
					if ([401, 403, 404, 410].includes(e.statusCode) && entries.delete(id)) save();
					return null;
				}
				if (!pending.has(id) && pending.size < 3) {
					pending.add(id);
					void delay(retryDelay).then(() => fetch(12000)).then(page => remember(id, page))
						.catch(() => {}).finally(() => pending.delete(id));
				}
				return old?.time > now() - 24 * hour ? { ...old.page } : null;
			}
		},
		// A retry may finish while Fastify still has the initial basic card.
		prefer(payload) {
			if (!payload?.url || payload.sensitive || !payload.description?.startsWith('未获取到')) return payload;
			const entry = entries.get(key(new URL(payload.url)));
			return entry?.time > now() - hour ? { ...payload, ...entry.page } : payload;
		},
		flush: () => writes,
	};
}
