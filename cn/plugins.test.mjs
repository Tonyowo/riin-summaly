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

test('猫眼桌面新闻和移动新闻解析同一篇文章，忽略通用标题和站点标志', async () => {
	for (const url of ['https://www.maoyan.com/films/news/42?tracking=abc', 'https://m.maoyan.com/news/42']) {
		const result = await preview(url, async target => {
			assert.equal(target, 'https://m.maoyan.com/asgard/films/news/42');
			return { body: '<title>购票</title><img src="//static.example/logo"><h2 class="title">资讯标题</h2><article class="content">导语<img src="//static.example/news.jpg"></article>' };
		});
		assert.equal(result.title, '资讯标题');
		assert.equal(result.description, '导语');
		assert.equal(result.thumbnail, 'https://static.example/news.jpg');
	}
});

test('猫眼预告页使用对应电影资料，缺少影片信息时回退', async () => {
	const url = 'https://www.maoyan.com/films/123/preview';
	const result = await preview(url, async endpoint => {
		assert.equal(endpoint, 'https://m.maoyan.com/asgard/movie/123');
		return { body: '<div class="movie-info"><h1>电影名</h1><img class="poster" src="https://static.example/poster"><div class="content">剧情</div></div>' };
	});
	assert.equal(result.title, '电影名');
	assert.equal(result.description, '剧情');
	assert.equal(result.thumbnail, 'https://static.example/poster');
	assert.equal(await preview(url, async () => ({ body: '<title>猫眼电影</title>' })), null);
});

test('网盘通用分享页不展示推广语，保留具体文件标题', async () => {
	const url = 'https://pan.quark.cn/s/abc';
	const result = await preview(url, async () => ({ body: '<title>夸克网盘分享</title><meta name="description" content="广告">' }));
	assert.equal(result.title, '夸克网盘分享链接');
	assert.equal(result.description, null);
	assert.equal((await preview(url, async () => ({ body: '<meta property="og:title" content="文件.pdf">' }))).title, '文件.pdf');
});

test('番剧只接受与链接一致的媒体编号', async () => {
	const url = 'https://www.bilibili.com/bangumi/media/md123?src=share';
	const data = { code: 0, result: { media: { media_id: 123, title: '番剧', cover: '//i0.hdslb.com/art.png' } } };
	const summary = await preview(url, async endpoint => {
		assert.equal(endpoint, 'https://api.bilibili.com/pgc/review/user?media_id=123');
		return fixture(data)();
	});
	assert.equal(summary.thumbnail, 'https://i0.hdslb.com/art.png');
	data.result.media.media_id = 321;
	assert.equal(await preview(url, fixture(data)), null);
});

test('旧猫眼详情和微博分享路径使用原始编号', async () => {
	const film = await preview('https://m.maoyan.com/moviedp/456', async endpoint => {
		assert.equal(endpoint, 'https://m.maoyan.com/asgard/movie/456');
		return { body: '<div class="movie-info"><h1>电影名</h1></div>' };
	});
	assert.equal(film.title, '电影名');
	const post = await preview('https://weibo.com/2/detail/123/', async endpoint => {
		assert.equal(endpoint, 'https://m.weibo.cn/statuses/show?id=123');
		return fixture({ ok: 1, data: { text: '正文' } })();
	});
	assert.equal(post.title, '正文');
});

test('Epic 促销列表按商品路径匹配，不显示其他促销或伪造已下架信息', async () => {
	const url = 'https://store.epicgames.com/zh-CN/p/target-abc123?tracking=private';
	const offers = [{ productSlug: 'other', title: 'Other' }, {
		productSlug: 'target-abc123', title: 'Target', keyImages: [{ type: 'OfferImageTall', url: 'https://cdn1.epicgames.com/cover' }],
	}];
	const fetch = fixture({ data: { Catalog: { searchStore: { elements: offers } } } });
	const result = await preview(url, fetch);
	assert.equal(result.title, 'Target');
	assert.equal(result.thumbnail, 'https://cdn1.epicgames.com/cover');
	offers.pop();
	const restricted = await preview(url, fetch, () => { throw Object.assign(Error(), { statusCode: 403 }); });
	assert.equal(restricted.thumbnail, null);
	assert.match(restricted.description, /未获取到详情/);
	assert.doesNotMatch(restricted.description, /private|Other/);
	await assert.rejects(preview(url, fetch, () => { throw Error('Missing'); }), /Missing/);
});

test('微博只取原帖，忽略推荐和头像，新浪正常文章不替换', async () => {
	const html = '<main><section><div class="f__cardSingle"><img src="/avatar"><div class="a__htmlText">原文</div><img class="b__mediaImg" src="/art.jpg"></div></section><section><div class="f__cardSingle">推荐</div></section></main>';
	const fetch = async url => {
		assert.equal(url, 'https://weibo.com/2/detail/1234567890123456');
		return { body: html };
	};
	const url = 'https://www.sina.cn/news/detail/1234567890123456.html';
	assert.equal((await preview(url, fetch, () => ({ title: '正常标题' }))).title, '正常标题');
	assert.equal((await preview(url, fetch, () => ({ title: '手机新浪网' }))).description, '原文');
	assert.equal((await preview('https://weibo.com/2/detail/1234567890123456', fetch)).thumbnail, 'https://weibo.com/art.jpg');
});

test('Google Play 活动与 Epic 社区只请求匹配的公开路径，不跟随登录链接', async () => {
	const result = await preview('https://play.google.com/store/apps/eventdetails/123?ref=tracking', async url => {
		assert.equal(url, 'https://play.google.com/store/apps/eventdetails/123?hl=en&gl=US');
		return { body: '<meta property="og:title" content="活动"><meta property="og:image" content="/poster">' };
	});
	assert.equal(result.title, '活动');
	const community = await preview('https://communities.epicgames.com/thread/title/id', async () => ({ location: '/auth/login' }));
	assert.match(community.description, /未获取到正文/);
	assert.equal(community.player.url, null);
});

test('地区提示和超时使用链接卡片，不把访问提示当成正文或吞掉其他错误', async () => {
	const url = 'https://www.peacocktv.com/blog/new-film';
	const result = await preview(url, null, () => ({ title: 'Unavailable In Your Region', thumbnail: 'https://example.com/ad' }));
	assert.equal(result.thumbnail, null);
	assert.match(result.description, /未获取到详情/);
	const restricted = await preview(url, null, () => { throw Object.assign(Error(), { statusCode: 406 }); });
	assert.equal(restricted.title, result.title);
	const slow = 'https://mongrelmedia.com/index.php/filmlink?id=private';
	const timeout = await preview(slow, null, () => { throw Object.assign(Error(), { name: 'TimeoutError' }); });
	assert.doesNotMatch(JSON.stringify(timeout), /private/);
	assert.equal(await preview(slow, null, () => ({ title: 'Film' })).then(x => x.title), 'Film');
});

test('慢站点在请求预算内返回链接卡片，不等待挂起的图标', async () => {
	const url = new URL('https://zt.ztgame.com/html/news/123/m_1.shtml');
	const plugin = createPlugins(() => new Promise(() => {})).find(p => p.test(url));
	const result = await plugin.summarize(url, { operationTimeout: 20 });
	assert.equal(result.title, '征途 · 游戏公告');
	assert.match(result.description, /未获取到详情/);
}, 1000);

test('Letterboxd only accepts the requested story and ignores feed scripts', async () => {
	const url = 'https://embed.letterboxd.com/cinema/story/show/';
	const page = await preview(url, async endpoint => {
		assert.equal(endpoint, 'https://letterboxd.com/cinema/rss/');
		return { body: '<rss><item><link>https://letterboxd.com/cinema/story/show2/</link><title>Wrong</title></item>' +
			'<item><link>https://letterboxd.com/cinema/story/show</link><title>Show</title>' +
			'<description><![CDATA[<p>Details</p><script>bad()</script><img src="/poster.jpg">]]></description></item></rss>' };
	});
	assert.equal(page.title, 'Show');
	assert.equal(page.thumbnail, 'https://letterboxd.com/poster.jpg');
	assert.equal(page.description, 'Details');
});

test('Reddit uses only oEmbed title and attribution', async () => {
	const page = await preview('https://www.reddit.com/r/example/comments/abc/title/', fixture({
		type: 'rich', provider_name: 'reddit', title: 'Title', author_name: 'Example', html: '<iframe src="bad"></iframe>',
	}));
	assert.equal(page.title, 'Title');
	assert.equal(page.description, '作者：u/Example');
	assert.equal(page.player.url, null);
});

test('news adapters prefer the article over generic metadata', async () => {
	const page = await preview('https://www.heroaca.com/news/123/', async () => ({
		body: '<article><h3 class="newsDetail__header__title">Movie</h3><div class="newsDetail__text">News<img src="/art.jpg"></div></article>',
	}));
	assert.equal(page.thumbnail, 'https://www.heroaca.com/art.jpg');
	assert.equal(page.title, 'Movie');
	const text = 'This paragraph has enough text to replace the generic description.';
	const epic = await preview('https://communities.epicgames.com/thread/name/id', async () => ({
		body: '<meta property="og:title" content="News"><meta property="og:image" content="/pic"><article><p>Intro</p><p>' + text + '</p></article>',
	}));
	assert.equal(epic.description, text);
});

test('restricted pages never borrow content from another service', async () => {
	const cases = [
		['https://www.iqiyi.com/v_example.html', '爱奇艺', '爱奇艺-在线视频网站-海量正版高清视频在线观看'],
		['https://store.epicgames.com/zh-CN/p/game-abc123', 'Epic Games Store', 'Access Denied'],
		['https://www.paramountpressexpress.com/cbs-entertainment/shows/show/', 'Paramount Press Express', 'Sorry - Not Allowed'],
		['https://www.fathomentertainment.com/releases/show/', 'Fathom Entertainment', 'Just a moment...'],
		['https://www.fortnite.com/news/article', 'Fortnite', 'Access Denied'],
	];
	for (const [url, site, title] of cases) {
		const requests = [];
		const fetch = async target => {
			requests.push(new URL(target).hostname);
			return { body: '{}' };
		};
		const result = await preview(url, fetch, () => ({ title, description: 'Error', thumbnail: 'https://example.org/error' }));
		assert.equal(result.sitename, site);
		assert.equal(result.thumbnail, null);
		assert.match(result.description, /^未获取到详情/);
		assert.deepEqual(requests, site === 'Epic Games Store' ? ['store-site-backend-static.ak.epicgames.com'] : []);
		const valid = await preview(url, fetch, () => ({ title: 'Article', description: 'Original', sitename: 'Other' }));
		assert.deepEqual(valid, { title: 'Article', description: 'Original', sitename: site });
	}
});

test('restricted public pages keep the original link without challenge metadata or retries', async () => {
	for (const [url, statusCode] of [
		['https://www.reuters.com/lifestyle/example-2026-12-20/', 401],
		['https://gkids.com/2026/12/17/example/', 402],
		['https://www.docnrollfestival.com/films', 403],
		['https://www.vscinemas.com.tw/film/detail.aspx?id=8941', 403],
		['https://armbat-web.vercel.app/en', 401],
	]) {
		let calls = 0;
		const result = await preview(url, undefined, async u => {
			assert.equal(u.href, url);
			calls++;
			throw Object.assign(new Error('restricted'), { statusCode });
		});
		assert.equal(calls, 1);
		assert.match(result.description, /打开原链接/);
		assert.equal(result.thumbnail, null);
		assert.equal(result.player.url, null);
	}
});

test('public page fallback preserves real metadata and propagates unexpected failures', async () => {
	const url = 'https://gkids.com/2026/12/17/example/';
	const page = { title: 'Look Back', sensitive: true };
	assert.equal(await preview(url, undefined, () => page), page);
	for (const title of ['Access Denied', 'Payment Required', 'Just a moment...']) {
		assert.match((await preview(url, undefined, () => ({ title }))).description, /打开原链接/);
	}
	const timeout = await preview(url, undefined, async () => { throw Object.assign(new Error(), { name: 'TimeoutError' }); });
	assert.match(timeout.description, /打开原链接/);
	for (const statusCode of [404, 429, 500, undefined]) {
		await assert.rejects(preview(url, undefined, async () => { throw Object.assign(new Error('unexpected'), { statusCode }); }), /unexpected/);
	}
	for (const other of ['https://gkids.com/login', 'https://www.vscinemas.com.tw/film/detail.aspx?id=x',
		url.replace('gkids', 'user@gkids'), url.replace('gkids.com', 'gkids.com.example')]) {
		assert.equal(preview(other), undefined);
	}
});

test('Steam matches the exact app and full announcement ID and cleans both image syntaxes', async () => {
	const gid = '1234567890123456789';
	const url = 'https://store.steampowered.com/news/app/123/view/' + gid + '?ref=private';
	const base = { title: 'News hub', thumbnail: 'cover', player: { url: null } };
	const item = { gid, appid: 123, title: 'Patch', contents: '[p]One[/p][img src="{STEAM_CLAN_IMAGE}/123/pic.png"][/img][b]Two[/b]' };
	const feed = newsitems => fixture({ appnews: { appid: 123, newsitems } });
	const wrong = [{ ...item, appid: 124 }, { ...item, gid: '1234567890123456788' }];
	assert.equal(await preview(url, feed(wrong), () => base), base);
	const article = await preview(url, async endpoint => {
		assert.equal(endpoint, 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=123&count=15');
		return feed([...wrong, item])();
	}, () => base);
	assert.equal(article.title, 'Patch');
	assert.equal(article.description, 'One Two');
	assert.equal(article.thumbnail, 'https://clan.fastly.steamstatic.com/images/123/pic.png');
	assert.equal(article.player, base.player);
	const external = { ...item, contents: '[img]https://unrelated.example/pic.jpg[/img]Hello' };
	assert.equal((await preview(url, feed([external]), () => base)).thumbnail, 'cover');
	const sensitive = { ...base, sensitive: true };
	assert.equal(await preview(url, feed([item]), () => sensitive), sensitive);
	assert.equal(await preview(url, async () => { throw Error('timeout'); }, () => base), base);
});

test('restricted articles keep source identity only and never conceal a removed URL', async () => {
	const url = 'https://www.gematsu.com/2026/12/a-story';
	const fail = statusCode => async () => { throw Object.assign(Error(), { statusCode }); };
	const result = await preview(url, null, fail(403));
	assert.equal(result.sitename, 'Gematsu');
	assert.match(result.description, /^未获取到详情/);
	assert.equal(result.thumbnail, null);
	assert.equal(result.icon, null);
	await assert.rejects(() => preview(url, null, fail(404)), { statusCode: 404 });
	assert.equal(await preview('https://www.gematsu.com/', null), undefined);
});

test('box office detail uses only the original ranking article and omits tracking parameters', async () => {
	const url = 'https://www.kogyotsushin.com/archives/topics/t8/202612/20261221153507.php';
	const result = await preview(url + '?tracking=1', async endpoint => {
		assert.equal(endpoint, url);
		return { body: '<h2 id="topics-title">Ranking</h2><div class="m topics"><div class="ph-R"><img src="/cover.jpg"></div><p>1 A<br>2 B</p></div><p>Other</p>' };
	});
	assert.equal(result.title, 'Ranking');
	assert.equal(result.description, '1 A 2 B');
	assert.equal(result.thumbnail, 'https://www.kogyotsushin.com/cover.jpg');
});
