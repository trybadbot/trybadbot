const { webLangs } = require('probot-locale');
const fs = require('fs');
const moment = require('moment');

let xml = `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`;
let langs = Object.keys(webLangs).filter((l) => l !== 'en');
langs.unshift('en');
langs
    .map((l) => (l === 'en' ? `` : l + '/'))
    .forEach((p) => {
        xml += `
<url>
    <loc>https://probot.io${p ? `/${p.replace('/', '')}` : ''}</loc>
    <lastmod>${moment().format('YYYY-MM-DD')}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
</url>
<url>
    <loc>https://probot.io/${p}daily</loc>
    <lastmod>${moment().format('YYYY-MM-DD')}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
</url>
<url>
    <loc>https://probot.io/${p}commands</loc>
    <lastmod>${moment().format('YYYY-MM-DD')}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
</url>
<url>
    <loc>https://probot.io/${p}premium</loc>
    <lastmod>${moment().format('YYYY-MM-DD')}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>1.0</priority>
</url>
`;
    });

xml += `</urlset>`;

fs.writeFileSync('public/sitemap.xml', xml, () => {
    console.log('file changed successfully.');
});
console.log(xml);
