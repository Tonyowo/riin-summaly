import type Summary from '@/summary.js';
import { general, type GeneralScrapingOptions } from '@/general.js';
import { getJson } from '@/utils/got.js';
import { buildSummaryFromOEmbedResponse } from '@/utils/oembed-plugin.js';

export const name = 'youtube';

// 裸ドメイン（`youtube.com`）も許容する。`(www\.|m\.)?` の `?` で空マッチも通すため。
const HOST_PATTERNS = /^(www\.|m\.)?youtube\.com$/;
const PATH_PATTERNS = /^\/(watch|v|playlist|shorts|live)(\/|$)/;

export function test(url: URL): boolean {
	if (url.hostname === 'youtu.be') return url.pathname.length > 1;
	if (HOST_PATTERNS.test(url.hostname)) {
		return PATH_PATTERNS.test(url.pathname);
	}
	return false;
}

/**
 * oEmbed JSON から Summary を組み立てる。テストから直接呼べるよう export。
 */
export function buildSummaryFromOEmbed(oEmbed: unknown): Summary | null {
	return buildSummaryFromOEmbedResponse(oEmbed, {
		requiredType: 'video',
		icon: 'https://www.youtube.com/favicon.ico',
		defaultSitename: 'YouTube',
	});
}

export async function summarize(url: URL, opts?: GeneralScrapingOptions): Promise<Summary | null> {
	const start = Date.now();
	const oEmbedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url.href)}`;
	const oEmbed = await getJson(oEmbedUrl, undefined, opts);
	const summary = buildSummaryFromOEmbed(oEmbed);
	if (!summary || (summary.title && summary.thumbnail) || !test(url)) return summary;

	// Scheduled videos sometimes return only an iframe. Keep the validated player.
	const remaining = (opts?.operationTimeout ?? 4500) - (Date.now() - start);
	if (remaining < 300) return summary;
	const page = await general(url, { ...opts, operationTimeout: remaining }).catch(() => null);
	if (page) {
		if (!summary.title && page.title !== 'YouTube') summary.title = page.title;
		if (!summary.thumbnail && page.thumbnail !== page.icon) summary.thumbnail = page.thumbnail;
		if (page.sensitive) summary.sensitive = true;
	}
	return summary;
}
