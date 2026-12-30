import assert from 'node:assert';
import test from 'node:test';
const { brandText, brandStrings } = require('../assets/locale_bot/brand');

test('every spelling of the previous brand is replaced', () => {
  assert.strictEqual(brandText('ProBot, Probot, PROBOT and probot'), 'BadBot, Badbot, BADBOT and badbot');
  assert.strictEqual(brandText('لوحة تحكم بروبوت.'), 'لوحة تحكم بادبوت.');
  assert.strictEqual(brandText('Serwer ProBota'), 'Serwer BadBota');
});

test('addresses keep pointing at the live services', () => {
  for (const address of ['https://probot.io/daily?ref=probot', 'docs.probot.io', 'hi@probot.io', 'discord.gg/probot'])
    assert.strictEqual(brandText(`ProBot: ${address}`), `BadBot: ${address}`);
});

test('keys and placeholders are left as they are', () => {
  assert.deepStrictEqual(brandStrings({ probot_mods: '{0} uses ProBot {1}' }), { probot_mods: '{0} uses BadBot {1}' });
});

test('the translations the bot serves carry the new brand', () => {
  const locale = require('../assets/locale_bot');
  for (const language of locale())
    assert.doesNotMatch(locale(language)('vip_whitelist_description'), /probot|بروبوت/i, language);
});
