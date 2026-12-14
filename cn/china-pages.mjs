
function lemma(u) {
	const parts = /^\/item\/([^/]+)(?:\/(\d+))?\/?$/.exec(u.pathname);
	if (!parts) return null;
	try {
		const key = decodeURIComponent(parts[1]).trim();
		if (key && key.length <= 100 && !/[\x00-\x1f/]/.test(key)) return { key, id: parts[2] };
	} catch { /* Malformed percent encoding. */ }
	return null;
}

export async function baike(u, get, card) {
	const term = lemma(u);
	if (!term) return null;
	// Public lemma card endpoint. Do not forward tracking arguments or use
	// the default meaning when the link points at another subject.
	const api = new URL('https://baike.baidu.com/api/openapi/BaikeLemmaCardApi');
	api.search = new URLSearchParams({ scope: '103', format: 'json', appid: '379020', bk_key: term.key });
	const response = await get(api.href);
	if (response.location) return null;
	const data = JSON.parse(response.body);
	if (!data?.abstract || ![data.key, data.title].includes(term.key)) return null;
	if (term.id && String(data.newLemmaId) !== term.id) return null;
	const picture = /^https:\/\/bkimg\.cdn\.bcebos\.com\//.test(data.image) ? data.image : null;
	return card('百度百科', data.title || data.key, data.abstract, picture, u);
}

export async function jianshu(result, $, get) {
	let user;
	try {
		user = JSON.parse($('#__NEXT_DATA__').text()).props.initialState.note.data.user;
	} catch { /* Older pages don't embed note data. */ }
	if (typeof user?.nickname === 'string' && user.nickname.trim()) {
		result.sitename = '简书 · ' + user.nickname.trim().slice(0, 60);
	}
	const intro = $('article p').toArray().slice(0, 8).map(p => $(p).text().trim())
		.find(text => text.length >= 25 && !/^(转载请|本文首发|原文链接|关注公众号)/.test(text));
	if (intro && (!result.description || /^转载请/.test(result.description))) result.description = intro.slice(0, 300);
	result.icon ||= 'https://www.jianshu.com/favicon.ico';
	if (result.thumbnail) {
		const cover = new URL(result.thumbnail);
		if (cover.hostname !== 'upload-images.jianshu.io') return result;
		try {
			cover.protocol = 'https:';
			const response = await get(cover.href, { probeImage: true });
			if (response.isImage) {
				result.thumbnail = cover.href;
				return result;
			}
		} catch { /* Never disable TLS verification for broken CDN endpoints. */ }
	}
	result.thumbnail = /^https:\/\/upload\.jianshu\.io\/users\/upload_avatars\//.test(user?.avatar)
		? user.avatar : null;
	return result;
}

export function unavailable(u, site, card) {
	if (site === '百度百科') {
		const term = lemma(u);
		return term ? card(site, '词条链接 · ' + term.key, '未获取到该词条的摘要', null, u) : null;
	}
	if (site !== '知乎') return null;
	const match = /^\/(question|p|answer)\/(\d+)(?:\/answer\/(\d+))?\/?$/.exec(u.pathname);
	if (!match) return null;
	const type = match[3] || match[1] === 'answer' ? '回答' : match[1] === 'p' ? '专栏文章' : '问题';
	const result = card(site, '知乎' + type + ' · ' + (match[3] || match[2]), '未获取到正文，请打开原链接查看', null, u);
	result.icon = 'https://static.zhihu.com/heifetz/favicon.ico';
	return result;
}
