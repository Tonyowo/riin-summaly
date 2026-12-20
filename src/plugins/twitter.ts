/**
 * X (旧 Twitter) プラグイン。
 *
 * `(twitter|x).com/<user>/status/<id>` 形式の URL について、
 * `cdn.syndication.twimg.com/tweet-result` から JSON を取得して description / thumbnail /
 * sitename / sensitive / medias[] を組み立てる。
 *
 * **player は null** で返す: Misskey 側に「ポストを展開する」機能があり、別途 X widget の
 * 展開導線を持っているため、summaly 側で iframe player を返すと重複表示になる。mei23 オリジナル
 * の挙動と同じ。
 *
 * **メンテナンス上の警告**:
 * - `cdn.syndication.twimg.com` は X の内部 CDN（公開 API ではない）であり、token 算出ロジックも
 *   公式 widget の挙動を逆算した黒魔術。X 側仕様変更で **いつでも壊れうる** 前提で運用する。
 * - 元実装: mei23 fork ([worktrees/mei-summaly/src/plugins/twitter.ts](../../worktrees/mei-summaly/src/plugins/twitter.ts))
 */

import { load } from 'cheerio';
import { StatusError } from '@/utils/status-error.js';
import type Summary from '@/summary.js';
import type { GeneralScrapingOptions } from '@/general.js';
import { getJson, getResponse } from '@/utils/got.js';

export const name = 'twitter';

const STATUS_RE = /^\/(?:[^/]+)\/status\/(\d+)/;

const ICON_URL = 'https://abs.twimg.com/favicons/twitter.3.ico';

export function test(url: URL): boolean {
	return /^(?:twitter|x)\.com$/.test(url.hostname) && STATUS_RE.test(url.pathname);
}

/**
 * `cdn.syndication.twimg.com/tweet-result` 用トークン算出。
 * 公式 X widget が内部で行っている計算を逆算したロジック。
 * `id / 1e15 * π` を 36 進数化し `0` と `.` を除去する。
 *
 * **このロジックは X 側仕様変更で予告なく壊れる**。修正時は最新の公式 widget の
 * minified JS を解析する必要がある（mei23 fork が壊れたら同 fork の更新も参照する）。
 */
export function calcToken(idStr: string): string {
	const n = (Number(idStr) / 1e15) * Math.PI;
	return n.toString(36).replace(/(0+|\.)/g, '');
}

/** cdn.syndication.twimg.com/tweet-result の最低限のレスポンス型 */
type TweetCdnResponse = {
	text?: string;
	user?: {
		name?: string;
		profile_image_url_https?: string;
	};
	photos?: { url?: string }[];
	video?: { poster?: string };
	entities?: {
		media?: { indices?: number[] }[];
	};
	possibly_sensitive?: boolean;
};

/**
 * CDN レスポンスから Summary を組み立てる。テストから直接呼べるよう export。
 * ネットワーク I/O を含まないため、フィクスチャ JSON を渡して挙動検証できる。
 */
export function buildSummary(id: string, json: unknown): Summary | null {
	if (typeof json !== 'object' || json === null) return null;
	const j = json as TweetCdnResponse;

	let text = j.text ?? '';
	// 本文末尾の t.co 添付メディア URL を除去（mei23 ロジック踏襲）。
	// X の text フィールドは「本文 + 短縮 URL」の形で来るため、添付があれば短縮 URL を切り捨てる。
	const tco0 = j.entities?.media?.[0]?.indices?.[0];
	if (typeof tco0 === 'number') {
		text = text.substring(0, tco0).trimEnd();
	}

	// `_normal.` を除去してオリジナルサイズのプロフィール画像を取得する
	const profileImage = j.user?.profile_image_url_https
		? j.user.profile_image_url_https.replace(/_normal\./, '.')
		: null;
	const thumbnail = j.video?.poster ?? j.photos?.[0]?.url ?? profileImage ?? null;

	// 複数画像がある場合は medias[] に全画像を乗せる
	const photoUrls = j.photos
		?.map(p => p.url)
		.filter((u): u is string => typeof u === 'string');

	// `id` は status URL から抽出する callee 側で確定済みだが、引数として保持して将来 player を
	// 復活させたくなったときの拡張余地を残す。
	void id;

	const summary: Summary = {
		title: j.user?.name ? `${j.user.name} on X` : 'X',
		icon: ICON_URL,
		description: text || null,
		thumbnail,
		sitename: 'X',
		sensitive: j.possibly_sensitive ?? false,
		// Misskey 側に「ポストを展開する」機能があるため iframe player は返さない（mei23 オリジナル準拠）。
		player: { url: null, width: null, height: null, allow: [] },
		activityPub: null,
		fediverseCreator: null,
	};
	if (photoUrls && photoUrls.length > 0) {
		summary.medias = photoUrls;
	}
	return summary;
}

// Only keep plain text from the official public embed. Never insert remote HTML.
export function fromOEmbed(id: string, data: unknown): Summary | null {
	if (!data || typeof data !== 'object' || !('html' in data) || typeof data.html !== 'string'
		|| !('author_name' in data) || typeof data.author_name !== 'string') return null;
	const $ = load(data.html);
	const text = $('blockquote.twitter-tweet > p').first();
	text.find('script, style, iframe').remove();
	text.find('br').replaceWith('\n');
	const description = text.text().trim();
	if (!description || !data.author_name.trim()) return null;
	return buildSummary(id, {
		user: { name: data.author_name.trim().slice(0, 100) },
		text: Array.from(description).slice(0, 500).join(''),
		possibly_sensitive: true,
	});
}

// Only use media metadata for a post already confirmed by X. Never take
// the displayed text, author, destination or embed HTML from a mirror.
function record(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function matchesPost(value: unknown, handle: string, id: string): boolean {
	if (typeof value !== 'string') return false;
	const match = /^https:\/\/(?:twitter|x)\.com\/(\w{1,15})\/status\/(\d{1,20})\/?$/i.exec(value);
	return !!match && match[1].toLowerCase() === handle.toLowerCase() && match[2] === id;
}

function verifiedPost(data: Record<string, unknown>, handle: string, id: string): boolean {
	return data.tweetID === id && matchesPost(data.tweetURL, handle, id) &&
		typeof data.user_screen_name === 'string' && data.user_screen_name.toLowerCase() === handle.toLowerCase() &&
		data.possibly_sensitive === false && data.sensitive !== true && !data.retweet && !data.retweetURL;
}

function imageUrl(value: unknown): string | null {
	if (typeof value !== 'string' || value.length > 1024) return null;
	// No avatars, arbitrary destinations, video files or signed query strings.
	if (!/^https:\/\/pbs\.twimg\.com\/(?:media|card_img|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\/[\w/-]+(?:\.(?:jpe?g|png|webp))?(?:\?(?:format=(?:jpe?g|png|webp)|name=[\w-]+)(?:&(?:format=(?:jpe?g|png|webp)|name=[\w-]+))?)?$/i.test(value)) return null;
	return value;
}

function mediaImages(post: Record<string, unknown>): string[] {
	if (!Array.isArray(post.media_extended)) return [];
	const images = new Set<string>();
	for (const item of post.media_extended.slice(0, 4)) {
		const media = record(item);
		if (!media || media.possibly_sensitive === true || media.sensitive === true) return [];
		const image = media.type === 'image' ? imageUrl(media.url) :
			media.type === 'video' || media.type === 'gif' ? imageUrl(media.thumbnail_url) : null;
		if (image) images.add(image);
	}
	return Array.from(images);
}

async function withPostMedia(base: Summary, handle: string, id: string, deadline: number): Promise<Summary> {
	const remaining = deadline - Date.now();
	if (remaining < 250 || id.length > 20) return base;
	try {
		const data = record(await getJson(`https://api.vxtwitter.com/${handle}/status/${id}`, undefined, {
			operationTimeout: Math.min(2000, remaining),
		}));
		if (!data || !verifiedPost(data, handle, id)) return base;
		let images = mediaImages(data);
		let site = base.sitename;
		// A quote is a separate post. Require an exact, independently confirmed
		// link from the official embed and an explicit safe flag on both posts.
		if (!images.length && data.hasMedia === false && Array.isArray(data.media_extended) && data.media_extended.length === 0) {
			const quote = record(data.qrt);
			const author = quote?.user_screen_name;
			const quoteId = quote?.tweetID;
			const link = base.description?.trim().match(/https:\/\/t\.co\/[a-zA-Z0-9]{1,24}$/)?.[0];
			const time = deadline - Date.now();
			if (!quote || typeof author !== 'string' || typeof quoteId !== 'string' || !link || time < 200 ||
				!verifiedPost(quote, author, quoteId) || data.qrtURL !== `https://twitter.com/i/status/${quoteId}`) return base;
			const res = await getResponse({ url: link, method: 'HEAD', headers: {}, followRedirects: false, operationTimeout: Math.min(1000, time) });
			if (res.statusCode < 300 || res.statusCode >= 400 || !matchesPost(res.headers.location, author, quoteId)) return base;
			images = mediaImages(quote);
			site = `X · 引用 @${author}`;
		}
		if (!images.length) return base;
		const description = base.description?.replace(/\s*pic\.twitter\.com\/[a-zA-Z0-9]+\s*$/, '').trim();
		return { ...base, sitename: site, description: description || null, thumbnail: images[0], medias: images, sensitive: false };
	} catch {
		// A failed secondary lookup must not discard a valid official preview.
		return base;
	}
}

export async function summarize(url: URL, opts?: GeneralScrapingOptions): Promise<Summary | null> {
	const m = STATUS_RE.exec(url.pathname);
	if (!m) return null;
	const id = m[1];
	const token = calcToken(id);
	const cdnUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`;
	// referer は公式 widget 経由の体裁（X 側 anti-abuse の通過率を上げる）
	const start = Date.now();
	const budget = opts?.operationTimeout ?? 4500;
	try {
		const json = await getJson(cdnUrl, 'https://platform.twitter.com/embed/index.html', opts);
		const result = buildSummary(id, json);
		if (result?.description || result?.thumbnail || result?.sensitive) return result;
	} catch (error) {
		if (!(error instanceof StatusError) || error.statusCode !== 403) throw error;
	}

	const remaining = budget - (Date.now() - start);
	const handle = url.pathname.split('/')[1];
	if (remaining < 250 || !/^\w{1,15}$/.test(handle)) return null;
	const params = new URLSearchParams({
		url: `https://x.com/${handle}/status/${id}`,
		omit_script: 'true', dnt: 'true',
	});
	const data = await getJson(`https://publish.twitter.com/oembed?${params.toString()}`, undefined, {
		...opts, operationTimeout: remaining,
	});
	const base = fromOEmbed(id, data);
	const embed = record(data);
	if (!base || embed?.possibly_sensitive === true || embed?.sensitive === true ||
		!matchesPost(embed?.url, handle, id) || !/(?:pic\.twitter\.com|https:\/\/t\.co)\//i.test(base.description ?? '')) return base;
	return withPostMedia(base, handle, id, start + budget);
}
