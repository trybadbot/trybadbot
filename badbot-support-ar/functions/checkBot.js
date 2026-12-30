const checkBot = async (client, bot_id) => {
  try {
    if (!RegExp(/^(\d{17,20})$/gs).test(bot_id)) return ':x: Invalid bot ID';
    if (!bot_id) return '**:confused: يجب إرفاق ايدي البوت**';
    if (bot_id === '282859044593598464')
      return '<:newprobot:665530246044581889>  هذا البوت نسخة **بادبوت العادية**';
    if (bot_id === '567703512763334685')
      return '<:newprobot:665530246044581889>  هذا البوت نسخة **بادبوت برايم**';

    const res = await (
      await fetch(
        `https://discord.com/api/v9/oauth2/authorize?client_id=${bot_id}&scope=bot`,
        {
          headers: {
            accept: '*/*',
            'accept-language': 'en-US,en;q=0.9,ar;q=0.8',
            authorization: process.env.TOKEN_CLIENT,
            'sec-ch-ua':
              '"Not/A)Brand";v="99", "Brave";v="115", "Chromium";v="115"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'sec-gpc': '1',
          },
          referrer: `https://discord.com/oauth2/authorize?client_id=${bot_id}&scope=bot`,
          referrerPolicy: 'strict-origin-when-cross-origin',
          body: null,
          method: 'GET',
          mode: 'cors',
          credentials: 'include',
        }
      )
    ).json();

    if (res.code === 10002) return '**🧐 لا يمكنني العثور على البوت**';
    if (res.code === 20026) return '**🙄 البوت متبند**';

    const bot_number = Number(
      res.application.name.toLowerCase().replace('premium', '')
    );

    if (!bot_number) return 'لا أظن ان هذا بادبوت!';

    return `**رقم البوت:** ${bot_number}`;
  } catch (e) {
    console.log(e);
    return ':x: An error occurred while checking the bot!';
  }
};

module.exports = checkBot;
