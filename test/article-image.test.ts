import { load } from 'cheerio';
import { expect, test } from 'vitest';
import { articleImage, filmDetails } from '@/utils/article-image.js';

function cover(html: string, base = 'https://example.org/post') {
	return articleImage(load(html), new URL(base));
}

test('Prefer the post cover over an icon or inline image', () => {
	expect(cover('<link rel="apple-touch-icon" href="/icon"><meta property="og:image" content="/cover"><article><img src="/photo"></article>')).toBe('https://example.org/cover');
});

test('Read an article image in JSON-LD without choosing a publisher logo', () => {
	const html = '<script type="application/ld+json">{"@graph":[{"@type":"Organization","image":"/logo"},{"@type":"NewsArticle","image":[{"url":"/news.jpg"}]}]}</script>';
	expect(cover(html)).toBe('https://example.org/news.jpg');
});

test('Prefer full Sina post media and avoid unrelated stories and default tiles', () => {
	const base = 'https://www.sina.cn/news/detail/123.html';
	const page = '<script type="application/ld+json">{"@type":"NewsArticle","img":"//n.sinaimg.cn/default/tile.png"}</script><img src="/avatar"><aside><img src="/related"></aside>';
	expect(cover(page, base)).toBeNull();
	expect(cover(page + '<div class="article-content"><img src="http://wx1.sinaimg.cn/middle/a.jpg"></div>', base)).toBe('https://wx1.sinaimg.cn/middle/a.jpg');
});

test('Skip trackers, broken attributes and avatars before lazy-loaded media', () => {
	expect(cover('<meta property="og:image" content="javascript:void(0)"><article><img width="1" src="/p"><img class="avatar" src="/face"><img data-src="/full" src="/blank.gif"></article>')).toBe('https://example.org/full');
});

test('Read multi-type Xbox products without selecting the publisher', () => {
	const graph = [{ '@type': ['Organization'], image: '/logo' }, { '@type': ['Product', 'VideoGame'], image: ['/box'] }];
	expect(cover('<script type="application/ld+json">' + JSON.stringify({ '@graph': graph }) + '</script>')).toBe('https://example.org/box');
});

test('Match film detail fields to their specific host', () => {
	const html = load('<section id="workDetail"><h2>Movie</h2><h4>A<br>B</h4><img src="/uploadfile/master/a.jpg"></section>');
	expect(filmDetails(html, new URL('https://www.eurospace.co.jp/works/detail.php?w_id=123'))).toMatchObject({
		title: 'Movie', description: 'A B', image: 'https://www.eurospace.co.jp/uploadfile/master/a.jpg',
	});
	expect(filmDetails(html, new URL('https://example.org/works/detail.php'))).toBeNull();
	expect(cover('<div class="movie-left"><img class="attachment-movie" src="/poster"></div>', 'https://www.imageforum.co.jp/')).toBe('https://www.imageforum.co.jp/poster');
});

test('Game announcements select only in-article images on the matching website', () => {
	const page = '<img src="/banner.jpg"><div id="maintext"><img src="https://siteres.ztgame.com/announcement.png"></div>';
	expect(cover(page, 'https://zt.ztgame.com/html/news/1/a.shtml')).toBe('https://siteres.ztgame.com/announcement.png');
	expect(cover(page)).toBeNull();
	expect(cover('<div class="sub_p"><img src="https://img4.99.com/my/2026/picture.jpg"></div>', 'https://my.99.com/content/2026/1.shtml')).toBe('https://img4.99.com/my/2026/picture.jpg');
});
