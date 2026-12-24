import { isIP } from 'node:net';

// The media proxy cannot load these sites' native favicons. Only use a
// parent brand where ownership is known; never guess from a multi-tenant suffix.
const iconDomains = new Map([
	['www.nhk.or.jp', 'www.nhk.or.jp'],
	['deathnote.tropicse.com', 'tropicse.com'],
	['www.fathomentertainment.com', 'www.fathomentertainment.com'],
	['www.peacocktv.com', 'www.peacocktv.com'],
	['www.fortnite.com', 'www.fortnite.com'],
]);

const officialIcons = new Map([
	['www.chinafilm.gov.cn', 'https://www.chinafilm.gov.cn/images/banTxt.png'],
	['my.99.com', 'https://img7.99.com/ca/images/myico3.ico'],
]);

export function withSiteIcon(summary) {
	if (!summary?.url || summary.sensitive || summary.error) return summary;
	let page;
	try {
		page = new URL(summary.url);
	} catch {
		return summary;
	}
	const host = page.hostname;
	if (!/^https?:$/.test(page.protocol) || page.username || page.password || page.port || isIP(host)
		|| !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) || /\.(local|internal|localhost|test|invalid|example|onion|arpa|lan|home)$/i.test(host)) return summary;

	// Keep a working first-party icon and never overwrite a post's cover.
	const native = summary.icon;
	const domain = iconDomains.get(host);
	const official = officialIcons.get(host);
	const unavailable = native?.startsWith('data:image/svg+xml;') || ((domain || official) && native === page.origin + '/favicon.ico') ||
		(host === 'www.peacocktv.com' && native === 'https://www.peacocktv.com/static/toolkit/0.53.0/peacock/favicons/favicon.ico');
	if (native && !unavailable) return summary;
	if (official) return { ...summary, icon: official };
	// Generic parsing already checks /favicon.ico. Avoid adding third-party
	// requests to otherwise complete cards (including direct image links).
	if (!domain && summary.thumbnail) return summary;
	const icon = new URL('https://www.google.com/s2/favicons');
	icon.searchParams.set('domain', domain || host);
	icon.searchParams.set('sz', '128');
	return { ...summary, icon: icon.href };
}
