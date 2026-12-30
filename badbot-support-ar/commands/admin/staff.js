const config = require('../../config.json');

module.exports = {
  name: 'staff',

  async execute({ client, message }) {
    const { supportServerId, supportChannels } = config;
    const supportServer = client.guilds.cache.get(supportServerId);
    const serverMembers = await supportServer.members.fetch();
    const supportMembers = serverMembers.reduce((acc, member) => {
      const isSupport = member.roles.cache.find((r) =>
        supportChannels.some((c) => r.id === c.roleId)
      );
      if (isSupport) {
        if (!acc[isSupport.id]) acc[isSupport.id] = [];
        acc[isSupport.id].push(member);
      }
      return acc;
    }, {});
    Object.keys(supportMembers).map((id) => {
      const role = supportServer.roles.cache.get(id);
      message.channel.send({
        content: `> **[${supportMembers[id].length}] ${role.name}**\n\n${supportMembers[id].map((m, i) => `\`#${i + 1}\`   <@!${m.user.id}>${process.activeSupports.get(m.user.id) ? ' <:status_online:1082681213183066133>' : ''}`).join('\n')}`,
        allowedMentions: { parse: [] },
      });
    });
  },
};
