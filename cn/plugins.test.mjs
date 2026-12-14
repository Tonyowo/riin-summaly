import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPlugins } from './plugins.mjs';
import { publicAddress } from './request.mjs';

function preview(url, fetchPage, fallback = () => null) {
	const u = new URL(url);
	return createPlugins(fallback, fetchPage).find(p => p.test(u))?.summarize(u, {});
}

const fixture = data => async () => ({ body: JSON.stringify(data) });
const video = 'https://www.bilibili.com/video/BV1xx411c7mu/';
test('routing rejects unrelated sites, credentials, extra ports and malformed IDs', () => {
	for (const url of ['https://evilbilibili.com/video/av2', 'https://www.bilibili.com:8443/video/av2',
		'https://user@www.bilibili.com/video/av2', 'https://www.bilibili.com/video/av2x', 'https://weibo.com/']) {
		assert.equal(preview(url), undefined);
	}
	for (const ip of ['127.0.0.1', '::1', '10.1.2.3', '169.254.169.254', '::ffff:192.168.0.1']) assert.equal(publicAddress(ip), false);
});
test('Bilibili short link, author, transparent placeholder', async () => {
	const calls = [];
	const result = await preview('https://b23.tv/example', async url => {
		calls.push(url);
		return calls.length === 1 ? { location: video } : fixture({ code: 0, data: { title: '视频', owner: { name: '作者' }, pic: 'https://i0.hdslb.com/transparent.png' } })();
	});
	assert.equal(calls[1], 'https://api.bilibili.com/x/web-interface/view?bvid=BV1xx411c7mu');
	assert.equal(result.thumbnail, null);
	assert.equal(result.sitename, '哔哩哔哩 · 作者');
});
test('unrelated redirects are not fetched by the adapter', async () => {
	let count = 0;
	await preview('https://b23.tv/x', async () => { count++; return { location: 'https://unrelated.example/' }; });
	assert.equal(count, 1);
});
test('fallback retains upstream player and rejects challenge titles', async () => {
	const original = { title: '正常页面', player: { url: null } };
	assert.equal(await preview(video, fixture({ code: -404 }), () => original), original);
	assert.equal(await preview(video, fixture(null), () => ({ title: '验证码_哔哩哔哩' })), null);
});
test('Weibo strips markup', async () => {
	const result = await preview('https://m.weibo.cn/detail/123', fixture({ ok: 1, data: { text: '正文<a>链接</a><script>bad()</script>', user: { screen_name: '作者' } } }));
	assert.equal(result.description, '正文链接');
});
test('song metadata', async () => {
	const result = await preview('https://music.163.com/song?id=123', fixture({ songs: [{ id: 123, name: '歌曲', artists: [{ name: '歌手' }], album: { name: '专辑' } }] }));
	assert.equal(result.description, '歌手 · 专辑');
});
test('WeChat selects article body and rejects unsafe image URLs', async () => {
	const result = await preview('https://mp.weixin.qq.com/s/article', async () => ({ body: '<h1 id="activity-name">文章</h1><div id="js_content">摘要<img data-src="javascript:void(0)"></div><meta name="rating" content="adult">' }));
	assert.equal(result.title, '文章');
	assert.equal(result.description, '摘要');
	assert.equal(result.thumbnail, null);
	assert.equal(result.sensitive, true);
});
test('short video and note links read structured data', async () => {
	for (const [link, location] of [['https://v.douyin.com/a/', 'https://www.douyin.com/video/123'], ['https://xhslink.com/a', 'https://www.xiaohongshu.com/explore/123']]) {
		const result = await preview(link, async url => url === link ? { location } : { body: '<script type="application/ld+json">{"@type":"VideoObject","name":"作品","thumbnailUrl":"/cover.jpg"}</script>' });
		assert.equal(result.title, '作品');
		assert.equal(result.thumbnail, new URL('/cover.jpg', location).href);
	}
});
test('desktop Weibo tokens use numeric mobile API IDs', async () => {
	let requested;
	await preview('https://weibo.com/123/z0JH2lOMb', async url => { requested = url; return { body: '{}' }; });
	assert.equal(requested, 'https://m.weibo.cn/statuses/show?id=3501756485200075');
});
test('Baike cards require matching lemma ID and do not forward query tokens', async () => {
	const url = 'https://baike.baidu.com/item/人工智能/9180?from=example';
	const result = await preview(url, async endpoint => {
		const api = new URL(endpoint);
		assert.equal(api.searchParams.get('bk_key'), '人工智能');
		assert.equal(api.searchParams.has('from'), false);
		return fixture({ key: '人工智能', newLemmaId: 9180, abstract: '摘要', image: 'https://bkimg.cdn.bcebos.com/pic/a' })();
	});
	assert.equal(result.description, '摘要');
	assert.equal(result.thumbnail, 'https://bkimg.cdn.bcebos.com/pic/a');
	const wrong = await preview(url, fixture({ key: '人工智能', newLemmaId: 5, abstract: '不同词条' }));
	assert.equal(wrong.description, '未获取到该词条的摘要');
});
test('Zhihu keeps public data and labels inaccessible answers', async () => {
	const url = 'https://www.zhihu.com/question/123/answer/456';
	const failed = async () => { throw Error('403'); };
	const result = await preview(url, failed, failed);
	assert.equal(result.title, '知乎回答 · 456');
	assert.match(result.description, /未获取/);
	const upstream = { title: '真实标题' };
	assert.equal(await preview(url, failed, () => upstream), upstream);
	const page = await preview(url, async () => ({ body: '<meta property="og:title" content="问题"><meta name="description" content="回答">' }));
	assert.equal(page.description, '回答');
});
test('Jianshu retains working covers, otherwise uses the note author only', async () => {
	const url = 'https://www.jianshu.com/p/abc';
	const cover = 'https://upload-images.jianshu.io/upload_images/a.jpg';
	const avatar = 'https://upload.jianshu.io/users/upload_avatars/1/a';
	for (const ok of [true, false]) {
		const result = await preview(url, async endpoint => {
			if (endpoint === cover) {
				if (!ok) throw Error('TLS');
				return { isImage: true };
			}
			const data = { props: { initialState: { note: { data: { user: { nickname: '作者', avatar } } } } } };
			return { body: '<h1>文章</h1><meta property="og:image" content="' + cover + '"><script id="__NEXT_DATA__">' + JSON.stringify(data) + '</script>' };
		});
		assert.equal(result.thumbnail, ok ? cover : avatar);
		assert.equal(result.sitename, '简书 · 作者');
	}
});
