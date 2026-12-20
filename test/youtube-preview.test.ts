import { expect, test, vi } from 'vitest';
import { summarize } from '@/plugins/youtube.js';
import { getJson } from '@/utils/got.js';
import { general } from '@/general.js';

vi.mock('@/utils/got.js', () => ({ getJson: vi.fn() }));
vi.mock('@/general.js', () => ({ general: vi.fn() }));

test('Fill missing YouTube fields while keeping the original player and respecting the timeout', async () => {
	const url = new URL('https://www.youtube.com/watch?v=vCSXGgZgC1g');
	const player = 'https://www.youtube.com/embed/vCSXGgZgC1g';
	vi.mocked(getJson).mockResolvedValue({ type: 'video', html: '<iframe src="' + player + '"></iframe>' });
	vi.mocked(general).mockResolvedValue({
		title: 'Announcement', thumbnail: 'https://example.org/poster', sensitive: true,
		icon: null, description: null, sitename: null, activityPub: null, fediverseCreator: null,
		player: { url: null, width: null, height: null, allow: [] },
	});
	expect(await summarize(url)).toMatchObject({ title: 'Announcement', thumbnail: 'https://example.org/poster', sensitive: true, player: { url: player } });
	expect(await summarize(url, { operationTimeout: 10 })).toMatchObject({ title: null, player: { url: player } });
	expect(general).toHaveBeenCalledTimes(1);
});
