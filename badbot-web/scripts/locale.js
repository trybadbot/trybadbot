import LocalizedStrings from 'react-localization';
import PackageLangs, { webLangs } from 'probot-locale';
import { brandStrings } from './brand';

const Langs = Object.fromEntries(
    Object.entries(PackageLangs).map(([langKey, strings]) => [langKey, brandStrings(strings)]),
);

Object.keys(Langs).forEach((langKey) => {
    const shortKey = langKey.split('-')[0];
    if (!Langs[shortKey]) {
        Langs[shortKey] = Langs[langKey];
    }
});

export const lang = webLangs;
const locale = new LocalizedStrings(Langs);
export default locale;
