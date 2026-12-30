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

test('Owlcat only accepts published embedded news for this path and ID', () => {
	const post = { id: 21, publish: true, title: 'Update', short_description: 'Details', image_preview: 'https://darkheresy.owlcat.games/storage/news/cover.jpg' };
	const read = (patch: object) => details('https://darkheresy.owlcat.games/news/en/21',
		`<div data-page='${JSON.stringify({ component: 'news/Detail', url: '/news/en/21', props: { newsItem: { ...post, ...patch } } })}'></div>`);
	expect(read({})).toEqual({ title: 'Update', description: 'Details', image: post.image_preview });
	expect(read({ publish: false })).toEqual({});
	expect(read({ id: 20 })).toEqual({});
	expect(read({ image_preview: 'https://other.example/image.jpg' }).image).toBeUndefined();
	expect(details('https://darkheresy.owlcat.games/news/en/21', '<div data-page="{"></div>')).toEqual({});
});

test('use individual notices and film synopses instead of site-wide cards', () => {
	const html = '<span id="lblTitle">Notice</span><span id="lblDetail">Body<img src="https://event.wasabii.com.tw/post.jpg"></span>';
	expect(details('https://mtr.wasabii.com.tw/notice/noticeContent.aspx?K=42', html)).toEqual({ title: 'Notice', description: 'Body', image: null });
	expect(details('https://mtr.wasabii.com.tw/', html)).toEqual({});
	expect(details('https://highlandfilmgroup.com/movies/test', '<h1>Film</h1><div class="text-justify"><p class="font-bold">Status</p><p>Plot</p></div>')).toMatchObject({ title: 'Film', description: 'Plot' });
	expect(details('https://goteborgfilmfestival.se/en/submissions/', '<h1 id="submissions">Submit</h1><p class="inner-content-width"><span class="font-bold">Closed</span></p>')).toEqual({ title: 'Submit', description: 'Closed', image: null });
});

test('scope publisher headlines and media to the article', () => {
	const url = 'https://kyoranreijo-pr.com/77/';
	const body = '<img src="/menu"><div class="article-text"><p>Story</p><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>';
	expect(details(url, body).image).toBe('https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg');
	expect(details(url, body + '<img src="http://kyoranreijo-pr.com/post.jpg">').image).toBe('https://kyoranreijo-pr.com/post.jpg');
	expect(details('https://ryuji-movie.cinemainfo.jp/11/', '<div class="detail-box"><div class="ttl">Movie</div></div>').title).toBe('Movie');
	expect(details('https://spice-and-wolf.com/news/detail_22_01.html', '<article class="newsArticle"><h3 class="newsTitle_title">Episode</h3></article>').title).toBe('Episode');
	expect(details('https://www.layton.jp/jouki/en-us/patchnote/ver_2_0/', '<div class="detail"><div class="read"><p class="txt">Patch</p></div></div>').description).toBe('Patch');
});
