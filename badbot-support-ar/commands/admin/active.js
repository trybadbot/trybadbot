module.exports = {
  name: 'active',

  async execute({ message }) {
    const activeSupportsArray = Array.from(process.activeSupports.keys());
    console.log('activeSupportsArray :>> ', activeSupportsArray);
    return message.channel.send({
      content: `> **[${activeSupportsArray.length}] Active Supports** <:status_online:1082681213183066133>\n\n${activeSupportsArray.map((s, i) => `\`#${i + 1}\`   <@!${s}>`).join('\n')}`,
      allowedMentions: { parse: [] },
    });
  },
};
