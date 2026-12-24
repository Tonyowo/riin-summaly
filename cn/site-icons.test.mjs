import { test } from 'vitest';
import assert from 'node:assert/strict';
import { withSiteIcon } from './site-icons.mjs';

test('Use the official film authority logo and preserve the original game cover and icon', () => {
	const card = { url: 'https://www.chinafilm.gov.cn/xxgk/1.html', thumbnail: null, icon: null };
	assert.equal(withSiteIcon(card).icon, 'https://www.chinafilm.gov.cn/images/banTxt.png');
	assert.equal(card.icon, null);
	const game = { url: 'https://my.99.com/content/', thumbnail: 'https://img4.99.com/p.jpg', icon: 'https://img7.99.com/my.ico' };
	assert.equal(withSiteIcon(game), game);
	assert.equal(withSiteIcon({ url: game.url, icon: 'https://my.99.com/favicon.ico' }).icon, 'https://img7.99.com/ca/images/myico3.ico');
});

test('Use only the verified parent domain for the exhibition while retaining its cover', () => {
	const card = { url: 'https://deathnote.tropicse.com/?q=secret', thumbnail: 'https://deathnote.tropicse.com/assets/og-image.jpg' };
	const result = withSiteIcon(card);
	assert.equal(result.icon, 'https://www.google.com/s2/favicons?domain=tropicse.com&sz=128');
	assert.equal(result.thumbnail, card.thumbnail);
});

test('Replace known broken favicon paths without overwriting explicit custom icons', () => {
	for (const host of ['www.fathomentertainment.com', 'www.peacocktv.com', 'www.fortnite.com']) {
		const card = { url: 'https://' + host + '/path?ref=secret', icon: 'https://' + host + '/favicon.ico' };
		assert.equal(withSiteIcon(card).icon, 'https://www.google.com/s2/favicons?domain=' + host + '&sz=128');
		card.icon = 'https://' + host + '/custom.png';
		assert.equal(withSiteIcon(card), card);
	}
});

test('Do not forward paths, tokens, private hosts, sensitive posts or non-preview responses', () => {
	assert.equal(withSiteIcon({ url: 'https://news.example.org/private?token=abc' }).icon, 'https://www.google.com/s2/favicons?domain=news.example.org&sz=128');
	for (const url of ['file:///abc', 'https://127.0.0.1', 'http://[::1]/', 'https://server.local/', 'https://abc:pass@example.org', 'https://host', 'invalid']) {
		assert.equal(withSiteIcon({ url }).icon, undefined);
	}
	for (const card of [{ version: '1' }, { url: 'https://example.org', sensitive: true }, { url: 'https://example.org/photo', thumbnail: 'https://example.org/photo' }]) {
		assert.equal(withSiteIcon(card), card);
	}
});

test('use a proxy-compatible site icon for inline PDF emblems without disclosing the file path', () => {
	const page = { url: 'https://docs.example.org/private/file.pdf?key=secret', icon: 'data:image/svg+xml;base64,AA==' };
	assert.equal(withSiteIcon(page).icon, 'https://www.google.com/s2/favicons?domain=docs.example.org&sz=128');
});
