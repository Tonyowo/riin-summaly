import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

test('discard retired substitutions on disk and keep unrelated entries', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'preview-migration-'));
	const file = join(dir, 'cache.json');
	const u = new URL('https://example.org/old');
	const basic = { url: u.href, description: '未获取到详情' };
	try {
		const initial = await openCache(file);
		const fetch = async () => ({ title: 'Example', description: 'Story' });
		await initial.resolve(u, fetch, 1000);
		await initial.resolve(new URL('https://example.org/other'), fetch, 1000);
		await initial.flush();
		const records = JSON.parse(await readFile(file, 'utf8'));
		records[0][1].catalog = true;
		await writeFile(file, JSON.stringify(records));
		const cache = await openCache(file);
		assert.equal(cache.prefer(basic), basic);
		await cache.flush();
		assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), records.slice(1));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
