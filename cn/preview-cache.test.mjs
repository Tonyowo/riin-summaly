import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { openCache } from './preview-cache.mjs';

test('retry is deduplicated, persisted and never replaces sensitive previews', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'preview-test-'));
	const file = join(dir, 'cache.json');
	const u = new URL('https://example.org/post');
	const basic = { url: u.href, description: '未获取到详情' };
	const full = { title: 'Title', description: 'Story' };
	let time = 1000;
	const clock = () => time;
	try {
		const cache = await openCache(file, clock, 5);
		const fetch = vi.fn(async ms => {
			if (ms === 12000) return full;
			throw Object.assign(Error(), { name: 'TimeoutError' });
		});
		await Promise.all([cache.resolve(u, fetch, 500), cache.resolve(u, fetch, 500)]);
		await vi.waitFor(() => assert.equal(cache.prefer(basic).title, 'Title'));
		assert.equal(fetch.mock.calls.length, 3);
		assert.equal(cache.prefer({ ...basic, sensitive: true }).title, undefined);
		await cache.flush();
		const reopened = await openCache(file, clock);
		assert.deepEqual(await reopened.resolve(u, fetch, 500), full);
		assert.equal(fetch.mock.calls.length, 3);
		time += 3600001;
		const forbidden = vi.fn(async () => { throw Object.assign(Error(), { statusCode: 403 }); });
		assert.equal(await reopened.resolve(u, forbidden, 500), null);
		await reopened.flush();
		assert.equal(forbidden.mock.calls.length, 1);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test('reviewed entries refresh after six hours and stop on close', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'catalog-test-'));
	vi.useFakeTimers();
	const cache = await openCache(join(dir, 'cache.json'));
	try {
		const u = new URL('https://www.iqiyi.com/v_24os2gun17k.html');
		const fetch = vi.fn(async ms => ({ title: 'Title', description: String(ms) }));
		const hour = 3600000;
		await cache.resolve(u, fetch, 500);
		await vi.advanceTimersByTimeAsync(5 * hour);
		assert.equal(fetch.mock.calls.length, 1);
		await vi.advanceTimersByTimeAsync(hour);
		assert.equal(fetch.mock.calls.length, 2);
		assert.equal((await cache.resolve(u, fetch, 500)).description, '12000');
		await cache.close();
		await vi.advanceTimersByTimeAsync(7 * hour);
		assert.equal(fetch.mock.calls.length, 2);
	} finally {
		vi.useRealTimers();
		await cache.close();
		await rm(dir, { recursive: true, force: true });
	}
});
