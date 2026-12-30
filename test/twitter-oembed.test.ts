import { expect, test, vi } from 'vitest';
import { fromOEmbed, summarize } from '@/plugins/twitter.js';
import { StatusError } from '@/utils/status-error.js';
import { getJson, getResponse } from '@/utils/got.js';

vi.mock('@/utils/got.js', () => ({ getJson: vi.fn(), getResponse: vi.fn(), scpaping: vi.fn(async () => { throw new StatusError('Forbidden', 403); }) }));

const post = {
	author_name: 'Author',
	html: '<blockquote class="twitter-tweet"><p>A &amp; B<br><a href="https://example.com">link</a><script>ignored</script></p>date</blockquote>',
};

test('403 uses only the canonical post address and returns plain text', async () => {
	const mock = vi.mocked(getJson).mockReset();
	mock.mockRejectedValueOnce(new StatusError('Forbidden', 403)).mockResolvedValueOnce(post);
	const result = await summarize(new URL('https://x.com/user/status/123?ref=tracking'));
	const endpoint = new URL(mock.mock.calls[1][0]);
	expect(endpoint.origin).toBe('https://publish.twitter.com');
	expect(endpoint.searchParams.get('url')).toBe('https://x.com/user/status/123');
	expect(result).toMatchObject({ title: 'Author on X', description: 'A & B\nlink', sensitive: true, player: { url: null } });
	expect(fromOEmbed('123', { ...post, html: '<p>Login</p>' })).toBeNull();
});

test('retain primary media and do not retry rate limits', async () => {
	const mock = vi.mocked(getJson).mockReset();
	mock.mockResolvedValueOnce({ photos: [{ url: 'https://example.com/image' }] });
	const url = new URL('https://x.com/user/status/123');
	expect((await summarize(url))?.thumbnail).toBe('https://example.com/image');
	mock.mockRejectedValueOnce(new StatusError('rate limit', 429));
	await expect(summarize(url)).rejects.toMatchObject({ statusCode: 429 });
	expect(mock).toHaveBeenCalledTimes(2);
});

const status = 'https://x.com/user/status/123';
const photo = 'https://pbs.twimg.com/media/AbC.jpg';
const media = {
	tweetID: '123', tweetURL: status, user_screen_name: 'User', possibly_sensitive: false,
	media_extended: [{ type: 'image', url: photo }],
};

function secondary(extra: object, text = 'Official pic.twitter.com/abc', flags = {}) {
	vi.mocked(getJson).mockReset().mockRejectedValueOnce(new StatusError('Forbidden', 403))
		.mockResolvedValueOnce({ ...post, url: status, html: '<blockquote class="twitter-tweet"><p>' + text + '</p></blockquote>', ...flags })
		.mockResolvedValueOnce({ ...media, ...extra });
	return summarize(new URL(status + '?tracking=private'));
}

test('only supplements official text with matched X media', async () => {
	const result = await secondary({ text: 'Ignored', media_extended: [...media.media_extended, { type: 'image', url: photo + '?name=small' }] });
	expect(result).toMatchObject({ title: 'Author on X', description: 'Official', thumbnail: photo, medias: [photo, photo + '?name=small'], sensitive: false });
	expect(vi.mocked(getJson).mock.calls[2][0]).toBe('https://api.vxtwitter.com/user/status/123');
});

test.each([
	{ tweetID: '999' }, { user_screen_name: 'wrong' }, { tweetURL: status + '4' },
	{ possibly_sensitive: true }, { possibly_sensitive: undefined }, { retweetURL: status },
	{ media_extended: [{ type: 'image', url: 'https://pbs.twimg.com.example.com/media/photo.jpg' }] },
])('rejects unverified media %j', async extra => {
	expect(await secondary(extra)).toMatchObject({ thumbnail: null, sensitive: true });
});

test('respects explicit embed sensitivity and uses only a video poster', async () => {
	expect((await secondary({}, undefined, { sensitive: true }))?.thumbnail).toBeNull();
	expect(getJson).toHaveBeenCalledTimes(2);
	const poster = 'https://pbs.twimg.com/amplify_video_thumb/123/img/abc.jpg';
	expect((await secondary({ media_extended: [{ type: 'video', thumbnail_url: poster, url: 'https://video.twimg.com/a.mp4' }] }))?.thumbnail).toBe(poster);
});

test('requires an official redirect to the exact quoted post', async () => {
	const quoted = 'https://twitter.com/other/status/456';
	const extra = { media_extended: [], hasMedia: false, qrtURL: 'https://twitter.com/i/status/456',
		qrt: { ...media, user_screen_name: 'other', tweetID: '456', tweetURL: quoted } };
	for (const location of [quoted + '7', quoted]) {
		vi.mocked(getResponse).mockResolvedValueOnce({ statusCode: 301, headers: { location } } as Awaited<ReturnType<typeof getResponse>>);
		const result = await secondary(extra, 'Official https://t.co/xyz');
		expect(result?.thumbnail).toBe(location === quoted ? photo : null);
		expect(result?.sitename).toBe(location === quoted ? 'X · 引用 @other' : 'X');
	}
});

test('keeps the official fallback when media lookup times out', async () => {
	vi.mocked(getJson).mockReset().mockRejectedValueOnce(new StatusError('Forbidden', 403))
		.mockResolvedValueOnce({ ...post, url: status, html: '<blockquote class="twitter-tweet"><p>Official pic.twitter.com/abc</p></blockquote>' })
		.mockRejectedValueOnce(new Error('Timeout'));
	expect(await summarize(new URL(status))).toMatchObject({
		title: 'Author on X', description: 'Official pic.twitter.com/abc', thumbnail: null, sensitive: true,
	});
});
