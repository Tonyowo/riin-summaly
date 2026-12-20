import { expect, test, vi } from 'vitest';
import { fromOEmbed, summarize } from '@/plugins/twitter.js';
import { StatusError } from '@/utils/status-error.js';
import { getJson } from '@/utils/got.js';

vi.mock('@/utils/got.js', () => ({ getJson: vi.fn() }));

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
