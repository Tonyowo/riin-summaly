import { load } from 'cheerio';
import { expect, test } from 'vitest';
import { newsDetails } from '@/utils/news-details.js';

function details(url: string, html: string, title = 'Site') {
	return newsDetails(load(html), new URL(url), title);
}

test('use only article media, including relative paths, and ignore navigation', () => {
	const html = '<img src="/menu"><article class="p-news-single"><h3 class="p-news-single__title">News</h3><div class="p-news-single__text">One<br>Two<script>bad</script><img src="SYS/CONTENTS/123"></div></article>';
	expect(details('https://www.aniplex.co.jp/news/detail/?id=3', html)).toEqual({
		title: 'News', description: 'One Two', image: 'https://www.aniplex.co.jp/news/detail/SYS/CONTENTS/123',
	});
	expect(details('https://www.aniplex.co.jp/news/', html)).toEqual({});
	expect(details('https://www.aniplex.co.jp.example.com/news/detail/', html)).toEqual({});
});

test('an ABEMA error page has no article data, but valid shows retain their metadata', () => {
	const url = 'https://abema.tv/now-on-air/show';
	expect(details(url, '', 'エラー | ABEMA')).toMatchObject({ title: 'ABEMA', image: null, description: '未获取到详情，请打开原链接查看' });
	expect(details(url, '', 'Error Code | ABEMA')).toEqual({});
});

test('prefer publishers’ headings and clean line breaks', () => {
	expect(details('https://www.level5.co.jp/news/1/', '<h2>Game<br>update</h2><div class="sec"><p>Details</p></div>')).toMatchObject({ title: 'Game update', description: 'Details' });
	expect(details('https://corp.toei-anim.co.jp/ja/press/a', '', 'News<br/>title').title).toBe('News title');
	expect(details('https://www.kogyotsushin.com/archives/topics/1', '<h2 id="topics-title">Box office</h2>').title).toBe('Box office');
});

test('resolve Nintendo support asset IDs and avoid unrelated hosts', () => {
	const url = 'https://en-americas-support.nintendo.com/app/answers/detail/a_id/1';
	const img = '<article><span class="imageWrap"><img src="abc-xyz"></span></article>';
	expect(details(url, img).image).toBe('https://csassets.nintendo.com/noaext/image/private/f_auto/q_auto/t_KA_default/abc-xyz');
	expect(details(url, img.replace('abc-xyz', '../malformed'))).toEqual({});
	expect(details('https://www.nintendo.com/us/whatsnew/post/', '<main><article><img src="https://assets.nintendo.com.evil.test/a.jpg"></article></main>').image).toBeUndefined();
});

test('only use the video embedded in the story as a poster', () => {
	const html = '<div id="topics"><div id="singlebox"><iframe src="https://www.youtube.com/embed/abcdef12345"></iframe></div></div>';
	expect(details('https://busshi-movie.com/2026/12/', html).image).toBe('https://i.ytimg.com/vi/abcdef12345/hqdefault.jpg');
	expect(details('https://busshi-movie.com/2026/12/', html.replace('youtube.com', 'youtube.com.evil.test')).image).toBeNull();
});
