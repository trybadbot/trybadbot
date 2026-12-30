// The translations come from the external `probot-locale` package, which still carries the previous
// brand name. It is replaced here, once, when the strings are loaded.
// Mirrored in badbot-web/scripts/brand.js: the two repos share no code.
//
// Web addresses, e-mail addresses and invite links are matched first and left alone: they point at
// services that keep their names until they are moved.

const BRAND_NAMES = {
	ProBot: 'BadBot',
	PROBOT: 'BADBOT',
	Probot: 'Badbot',
	probot: 'badbot',
	'بروبوت': 'بادبوت',
	'پروبات': 'بدبات',
	'پڕۆبۆت': 'بادبۆت',
	'پرۆبۆت': 'بادبۆت',
	'پڕوبۆت': 'بادبۆت',
	'פרובוט': 'באדבוט',
	'प्रोबॅट': 'बैडबॉट',
};

const ADDRESS = String.raw`https?:\/\/[^\s"'<>)\]]+|[\w.+-]+@probot\.io|(?:[\w-]+\.)*probot\.(?:io|media)|discord\.gg\/\w+`;
const BRAND = new RegExp(Object.keys(BRAND_NAMES).join('|'));
const PATTERN = new RegExp(`(${ADDRESS})|(${BRAND.source})`, 'g');

const brandText = (text) =>
	BRAND.test(text) ? text.replace(PATTERN, (match, address) => address || BRAND_NAMES[match]) : text;

const brandStrings = (strings) =>
	Object.fromEntries(
		Object.entries(strings).map(([key, value]) => [key, typeof value === 'string' ? brandText(value) : value]),
	);

module.exports = { brandText, brandStrings };
