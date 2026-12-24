import { load } from 'cheerio';
import { decode } from 'html-entities';

function story(u, body, card) {
	const xml = load(body, { xml: true });
	const expected = 'https://letterboxd.com' + u.pathname.replace(/\/$/, '');
	for (const item of xml('item').toArray()) {
		const field = key => xml(item).children(key).first().text().trim();
		if (field('link').replace(/\/$/, '') !== expected) continue;
		const $ = load(field('description'));
		$('script,style').remove();
		const image = $('img').first().attr('src');
		$('p,br').after(' ');
		return card('Letterboxd', field('title'), $('body').text(), image, new URL(expected + '/'));
	}
	return null;
}

export function source(u) {
	switch (u.hostname) {
		case 'embed.letterboxd.com': return 'https://letterboxd.com/' + u.pathname.split('/')[1] + '/rss/';
		case 'www.reddit.com': return 'https://www.reddit.com/oembed?url=' + u.origin + u.pathname;
		case 'www.kogyotsushin.com':
		case 'www.heroaca.com':
		case 'www.oscars.org':
		case 'www.peacocktv.com':
		case 'communities.epicgames.com': return u.origin + u.pathname;
		case 'mongrelmedia.com': {
			const id = u.searchParams.get('id');
			if (/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) return u.origin + u.pathname + '?id=' + id;
		}
	}
	return null;
}

// Called only after the public route's host and path have matched.
export async function enrich(u, url, get, card, parsePage) {
	const { body, location, rating } = await get(url, { neutral: true });
	if (location) return null;
	let result;
	switch (u.hostname) {
		case 'www.kogyotsushin.com': {
			const $ = load(body);
			const entry = $('.m.topics').first();
			entry.find('script,style').remove();
			entry.find('br,p').after(' ');
			result = card('興行通信社', $('#topics-title').first().text(), entry.text(), entry.find('.ph-R img').first().attr('src'), u);
			if (result && /adult|mature|restricted|rta-5042/i.test($('meta[name="rating"]').attr('content'))) result.sensitive = true;
			break;
		}
		case 'embed.letterboxd.com':
			result = story(u, body, card);
			break;
		case 'www.reddit.com': {
			const data = JSON.parse(body);
			if (data.provider_name?.toLowerCase() !== 'reddit' || data.type !== 'rich') return null;
			result = card('Reddit', data.title, data.author_name ? '作者：u/' + data.author_name : null, null, u);
			if (result) result.icon = 'https://www.reddit.com/favicon.ico';
			break;
		}
		case 'mongrelmedia.com': {
			const $ = load(body);
			const synopsis = $('h2#synopsissection')[0]?.next;
			const poster = $('a:contains("Download Poster")').first().attr('href');
			result = card('Mongrel Media', $('h1#film_title').first().text(), synopsis?.data, poster, u);
			if (!result?.thumbnail) return null;
			if (/adult|mature|restricted|rta-5042/i.test($('meta[name="rating"]').attr('content'))) result.sensitive = true;
			break;
		}
		case 'www.heroaca.com': {
			const $ = load(body);
			const content = $('article .newsDetail__text').first();
			// The site's og:image sometimes contains two concatenated origins.
			const poster = content.find('img').first().attr('src') ||
				$('meta[property="og:image"]').attr('content')?.replace(/^https:\/\/heroaca\.com(?=https:\/\/heroaca\.com\/)/, '');
			result = card('ヒロアカ', $('.newsDetail__header__title').first().text(), content.text(), poster, u);
			if (result) result.sensitive = /adult|mature|restricted|rta-5042/i.test($('meta[name="rating"]').attr('content'));
			break;
		}
		case 'www.oscars.org':
		case 'www.peacocktv.com': {
			const $ = load(body);
			const oscars = u.hostname === 'www.oscars.org';
			result = parsePage(u, oscars ? 'Oscars' : 'Peacock', body, ['h1', 'article p', ''], $);
			if (!result?.thumbnail || !result.title.includes(oscars ? 'Academy Awards' : 'Peacock') ||
				/Unavailable In Your Region|Access Denied/i.test(result.title)) return null;
			if (oscars) {
				if (!result.title.includes(u.pathname.split('/')[3])) return null;
				const details = ['date-time', 'location', 'label'].map(field =>
					$('.field--name-field-' + field).first().text().trim()).filter(Boolean);
				if (details.length) result.description = details.join(' · ').slice(0, 500);
			}
			break;
		}
		case 'communities.epicgames.com': {
			const $ = load(body);
			result = parsePage(u, 'Epic Games', body, ['h1', 'article p', ''], $);
			if (!result?.thumbnail || !$('meta[property="og:title"]').length) return null;
			result.title = decode(result.title);
			const intro = $('article').first().find('p').toArray().map(p => $(p).text().trim()).find(t => t.length > 40);
			if (intro && (result.description?.length ?? 0) < 40) result.description = intro.slice(0, 500);
			else if (result.description) result.description = decode(result.description);
			break;
		}
	}
	if (result && /adult|mature|restricted|rta-5042/i.test(rating)) result.sensitive = true;
	return result;
}
