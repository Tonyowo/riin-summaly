// Only fetch public HTTPS endpoints selected by the site adapters.
import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import ipaddr from 'ipaddr.js';

export function publicAddress(address) {
	return ipaddr.process(address).range() === 'unicast';
}

export async function request(url, signal, { probeImage = false, english = false, neutral = false } = {}) {
	const u = new URL(url);
	if (u.protocol !== 'https:' || u.port || u.username || u.password) throw Error('Invalid URL');
	if (probeImage) {
		if (u.hostname !== 'upload-images.jianshu.io') throw Error('Unexpected image host');
		signal = AbortSignal.any([signal, AbortSignal.timeout(850)]);
	}
	const records = await lookup(u.hostname, { all: true, family: 4 });
	const target = records.find(r => publicAddress(r.address));
	if (!target) throw Error('No public address');
	signal.throwIfAborted();
	// Pin the checked address while preserving hostname verification and SNI.
	const response = await new Promise((resolve, reject) => {
		get(u, {
			agent: false, signal, family: 4, autoSelectFamily: false,
			lookup: (_host, _options, done) => done(null, target.address, 4),
			headers: neutral ? { Accept: '*/*', 'User-Agent': 'riin-summaly/1.0 (+https://wowcool.moe)' } : { 'Accept-Language': english ? 'en-US,en;q=0.8' : 'zh-CN,zh;q=0.9', 'Accept-Encoding': 'identity' },
		}, resolve).on('error', reject);
	});
	const { statusCode, headers } = response;
	if (statusCode < 200 || statusCode >= 400) {
		response.destroy();
		throw Object.assign(Error('Page unavailable'), { statusCode });
	}
	if (probeImage) {
		response.destroy();
		return { isImage: statusCode === 200 && /^image\//i.test(headers['content-type'] || '') };
	}
	const chunks = [];
	let length = 0;
	for await (const chunk of response) {
		length += chunk.length;
		if (length > 2 * 1024 * 1024) throw Error('Document too large');
		chunks.push(chunk);
	}
	return { body: Buffer.concat(chunks).toString(), location: headers.location, rating: headers.rating };
}
