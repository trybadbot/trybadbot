const humanizeDuration = require('humanize-duration');
const XP = [
  '0',
  '70',
  '277',
  '625',
  '1111',
  '1736',
  '2500',
  '3402',
  '4444',
  '5625',
  '6944',
  '8402',
  '10000',
  '11756',
  '13631',
  '15625',
  '17777',
  '20069',
  '22500',
  '25069',
  '27777',
  '30625',
  '33611',
  '36736',
  '40000',
  '42500',
  '46944',
  '50625',
  '54444',
  '58402',
  '62500',
  '66736',
  '71111',
  '75625',
  '80277',
  '85069',
  '90000',
  '95069',
  '100277',
  '105625',
  '111111',
  '116736',
  '122500',
  '128402',
  '134444',
  '140625',
  '146941',
  '153402',
  '160000',
  '166736',
  '172000',
  '177000',
  '180000',
  '190000',
  '202500',
  '210069',
  '217777',
  '225625',
  '233611',
  '250000',
  '258402',
  '262560',
  '275625',
  '284444',
  '300000',
  '310069',
  '333300',
  '348265',
  '369999',
  '380060',
  '399999',
  '412345',
  '438723',
  '455889',
  '472651',
  '491050',
  '500500',
  '520784',
  '533483',
  '554552',
  '578264',
  '589774',
  '610221',
  '629442',
  '640239',
  '678875',
  '691239',
  '711111',
  '728012',
  '742379',
  '759999',
  '770869',
  '794583',
  '809541',
  '821668',
  '843354',
  '860666',
  '888888',
  '900000',
  '930000',
  '950000',
];

const checkLevel = async (client, level) => {
  try {
    level = Number(level);
    if (isNaN(level)) return ':x: Provide a valid level!';
    if (level > 100) return ':x: Max level is 100!';
    if (level <= 0) return ':x: Min level is 1!';
    if (!XP[level]) return ':confused: Provide a valid level!';

    const voice_xp = XP[level];
    const text_xp = Math.round(voice_xp / 2);

    const text_time = (voice_xp / 20) * 12e4;
    const voice_time = (voice_xp / 4) * 6e4;

    const humanize_options = {
      round: !0,
      largest: 2,
      language: 'en',
      units: ['y', 'mo', 'w', 'd', 'h', 'm'],
    };

    const time_distances = {
      text: humanizeDuration(text_time, humanize_options),
      voice: humanizeDuration(voice_time, humanize_options),
    };

    return `To reach level **${level}** in:\n\`-\`  Voice |  **${voice_xp} EXP**  ~**${time_distances.voice}**\n\`-\`  Text    |   **${text_xp} EXP**  ~**${time_distances.text}**`;
  } catch (e) {
    console.log(e);
    return ':x: An error occurred while calculating the level time!';
  }
};

module.exports = checkLevel;
