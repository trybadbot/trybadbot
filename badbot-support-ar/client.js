const {
    Client,
    GatewayIntentBits,
    Partials,
    Options,
    Collection
  } = require('discord.js');

const config = require('./config.json');

const client = new Client({
  partials: [
    Partials.Message,
    Partials.User,
    Partials.GuildMember,
    Partials.Channel,
  ],
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildPresences,
  ],
  allowedMentions: { parse: ['users', 'roles'], repliedUser: true },
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    ReactionManager: 0,
    GuildMemberManager: {
      maxSize: 50,
      keepOverLimit: (member) =>
        member.id === client.user.id ||
        member.roles.cache.has(config.badbotStaffRoleId),
    },
  }),
});

client.commands = new Collection();
client.cooldowns = new Collection();

client.login(process.env.TOKEN);

module.exports = { client };
