import { test, expect, vi } from 'vitest';
import { browserCards, renderedDetails } from './browser-cards.mjs';
import { parseGeneral } from '../src/general.ts';

const url = 'https://store.epicgames.com/zh-CN/p/example';
const card = { url, description: '未获取到详情，请打开原链接查看', title: 'Epic', sensitive: false };
const html = '<meta property="og:title" content="A game"><meta property="og:description" content="A game"><meta name="description" content="Game description"><meta property="og:image" content="https://cdn1.epicgames.com/test.jpg">';
const document = { status: 200, finalUrl: 'https://store.epicgames.com/p/example?lang=zh-CN', headHtml: html };
const head = async () => ({ statusCode: 200, headers: { 'content-type': 'image/jpeg' } });

test('keeps the original product, rejects challenges, mismatches and sensitive pages', async () => {
	const details = (patch, probe = head) => renderedDetails(new URL(url), { ...document, ...patch }, parseGeneral, probe);
	expect(await details({})).toEqual({ title: 'A game', description: 'Game description', thumbnail: 'https://cdn1.epicgames.com/test.jpg' });
	expect((await details({}, async () => { throw Error('403'); })).thumbnail).toBeNull();
	for (const patch of [
		{ status: 404 }, { finalUrl: url + '-different' }, { finalUrl: 'https://example.org/p/example' },
		{ headHtml: html + '<meta name="rating" content="adult">' },
		{ headHtml: html + '<link rel="canonical" href="/p/wrong">' },
		{ headHtml: html.replaceAll('A game', 'Attention Required! | Cloudflare') },
	]) expect(await details(patch)).toBeNull();
});

test('queues once per URL, spaces requests, retries a rate limit and honors cached successes', async () => {
	vi.useFakeTimers();
	try {
		const pages = new Map();
		const cache = {
			store: (u, page) => pages.set(u.href, page),
			prefer: c => pages.has(c.url) ? { ...c, ...pages.get(c.url) } : c,
			flush: vi.fn(),
		};
		const fetch = vi.fn(async (target, cfg, opts) => {
			expect(cfg.dailyBrowserSeconds).toBe(480);
			if (fetch.mock.calls.length === 1) {
				opts.onFailureLog({ reason: 'rate_limited' });
				return null;
			}
			return { ...document, finalUrl: target };
		});
		const q = browserCards({ enabled: true, dailyBrowserSeconds: 600 }, cache, fetch, parseGeneral, head, vi.fn());
		for (const change of [{ sensitive: true }, { description: 'ok' }, { url: url + '?token=private' }, { url: 'https://example.net/test' }]) q.prefer({ ...card, ...change });
		await vi.advanceTimersByTimeAsync(1);
		expect(fetch).not.toHaveBeenCalled();
		expect(q.prefer(card)).toBe(card);
		q.prefer(card);
		q.prefer({ ...card, url: url + '2' });
		await vi.advanceTimersByTimeAsync(10999);
		expect(fetch).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(11002);
		expect(fetch).toHaveBeenCalledTimes(3);
		expect(q.prefer(card).title).toBe('A game');
		await q.close();
		expect(cache.flush).toHaveBeenCalledOnce();
	} finally {
		vi.useRealTimers();
	}
});

test('Nintendo Life news allows browser recovery on denial and preserves removed pages', async () => {
	const { publicPlugins } = await import('./public-pages.mjs');
	const news = new URL('https://www.nintendolife.com/news/2026/12/example');
	const plugin = statusCode => publicPlugins(async () => { throw Object.assign(Error(), { statusCode }); },
		null, (site, title, description) => ({ site, title, description }), () => true).find(p => p.test(news));
	expect(plugin(403).test(new URL('https://www.nintendolife.com/news/'))).toBe(false);
	expect(await plugin(403).summarize(news, {})).toMatchObject({ site: 'Nintendo Life', description: expect.stringMatching(/^未获取到/) });
	await expect(plugin(404).summarize(news, {})).rejects.toMatchObject({ statusCode: 404 });
});
