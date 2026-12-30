import { test, expect, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { officialIndex } from './official-index.mjs';

const feed = 'https://people.com/google-news-sitemap.xml';
const film = 'https://www.cineworld.co.uk/films/';
const basic = url => ({ url, title: 'site', description: '未获取到详情，请打开原链接查看', icon: 'site.ico' });
const story = basic('https://people.com/first-story-1234');
const xml = '<urlset xmlns:news="a" xmlns:image="b"><url><loc>' + story.url + '</loc><news:news><news:title>One &amp; Two</news:title></news:news><image:image><image:loc> https://people.com/thmb/one.jpg </image:loc></image:image></url></urlset>';

test('People matches the full path, shares a refresh and expires persisted entries', async () => {
	const dir = await mkdtemp(join(tmpdir(), 'official-index-'));
	const file = join(dir, 'index.json');
	const get = vi.fn(async () => ({ body: xml }));
	let cache = await officialIndex(file, get, () => 0);
	try {
		const [hit, other] = await Promise.all([cache.prefer(story), cache.prefer(basic('https://people.com/different-story-1234'))]);
		expect(hit).toEqual({ ...story, title: 'One & Two', description: null, thumbnail: 'https://people.com/thmb/one.jpg' });
		expect(other.title).toBe('site');
		expect(get).toHaveBeenCalledTimes(1);
		expect(get.mock.calls[0][0]).toBe(feed);
		await cache.close();
		expect(await readFile(file, 'utf8')).not.toContain(story.url);
		const offline = async () => { throw Error('offline'); };
		cache = await officialIndex(file, offline, () => 1000);
		expect(await cache.prefer(story)).toEqual(hit);
		await cache.close();
		cache = await officialIndex(file, offline, () => 8 * 86400000);
		expect(await cache.prefer(story)).toBe(story);
	} finally {
		await cache.close();
		await rm(dir, { recursive: true });
	}
});

test('Cineworld matches both film ID and slug, never a recommendation or a theater selection', async () => {
	const data = { '@type': 'ItemList', itemListElement: [{ item: {
		'@type': 'Movie', url: '/films/123-film/', name: 'Film', description: 'Synopsis', image: '/posters/film.jpg',
	} }] };
	const body = '<script type="application/ld+json">' + JSON.stringify(data) + '</script>' +
		'<a href="/films/456-film"><h3>Other</h3><img src="https://example.org/other.jpg"></a>';
	const get = vi.fn(async () => ({ body }));
	const cache = await officialIndex('/dev/null', get);
	const card = basic(film + '123-film/?theater=X078T');
	expect(await cache.prefer(card)).toEqual({ ...card, title: 'Film', description: 'Synopsis', thumbnail: 'https://www.cineworld.co.uk/posters/film.jpg' });
	expect((await cache.prefer(basic(film + '456-film'))).thumbnail).toBeNull();
	expect((await cache.prefer(basic(film + '123-film-2'))).title).toBe('site');
	expect(get.mock.calls[0][0]).toBe(film);
	await cache.close();
});

test('preserves sensitive and successful results, rejects redirects, challenges and unrelated origins', async () => {
	const get = vi.fn(async () => ({ location: '/login', body: xml }));
	const cache = await officialIndex('/dev/null', get);
	for (const card of [{ ...story, sensitive: true }, { ...story, description: 'Existing' }, basic('https://people.com.example.org/first-story-1234')]) {
		expect(await cache.prefer(card)).toBe(card);
	}
	expect(get).not.toHaveBeenCalled();
	expect(await cache.prefer(story)).toBe(story);
	get.mockResolvedValueOnce({ body: '<title>Attention Required!</title><a href="/films/123-film"><h2>Other</h2></a>' });
	const card = basic(film + '123-film');
	expect(await cache.prefer(card)).toBe(card);
	await cache.close();
});
