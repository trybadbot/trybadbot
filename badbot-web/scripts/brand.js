// The translations come from the external `probot-locale` package, which still carries the previous
// brand name. It is replaced here, once, when the strings are loaded.
// Mirrored in badbot-bot/assets/locale_bot/brand.js: the two repos share no code.
//
// Web addresses, e-mail addresses and invite links are matched first and left alone: they point at
// services that keep their names until they are moved.
//
// The legal documents name the party the user contracts with, so rewording them is a legal decision and
// not a search and replace. They are shown exactly as the package ships them.
const LEGAL_DOCUMENTS = ['tos_content', 'pp_content', 'rp_content'];

const BRAND_NAMES = {
    ProBot: 'BadBot',
    PROBOT: 'BADBOT',
    Probot: 'Badbot',
    probot: 'badbot',
    بروبوت: 'بادبوت',
    پروبات: 'بدبات',
    پڕۆبۆت: 'بادبۆت',
    پرۆبۆت: 'بادبۆت',
    پڕوبۆت: 'بادبۆت',
    פרובוט: 'באדבוט',
    प्रोबॅट: 'बैडबॉट',
};

const ADDRESS = String.raw`https?:\/\/[^\s"'<>)\]]+|[\w.+-]+@probot\.io|(?:[\w-]+\.)*probot\.(?:io|media)|discord\.gg\/\w+`;
const BRAND = new RegExp(Object.keys(BRAND_NAMES).join('|'));
const PATTERN = new RegExp(`(${ADDRESS})|(${BRAND.source})`, 'g');

export const brandText = (text) =>
    BRAND.test(text) ? text.replace(PATTERN, (match, address) => address || BRAND_NAMES[match]) : text;

export const brandStrings = (strings) =>
    Object.fromEntries(
        Object.entries(strings).map(([key, value]) => [
            key,
            typeof value === 'string' && !LEGAL_DOCUMENTS.includes(key) ? brandText(value) : value,
        ]),
    );
