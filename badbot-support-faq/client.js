var { Client, GatewayIntentBits, Partials, Options, ...Discord } = require("discord.js");
const { staffRoles, onlineRoleId } = require("./config/config.json");

// Helper to check if a member should be kept in cache
const shouldKeepMember = (member) => {
    return member.id === member.client.user.id ||
        member.roles.cache.has(onlineRoleId) ||
        Object.values(staffRoles).some(roleId => member.roles.cache.has(roleId));
};

const client = new Client({
    partials: [Partials.Message, Partials.User, Partials.GuildMember, Partials.Channel],
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages, GatewayIntentBits.GuildPresences],
    allowedMentions: { parse: ["users", "roles"], repliedUser: true },
    makeCache: Options.cacheWithLimits({
        ...Options.DefaultMakeCacheSettings,
        ReactionManager: 0,
        GuildMemberManager: {
            maxSize: 1000,
            keepOverLimit: shouldKeepMember,
        },
        PresenceManager: {
            maxSize: 1000,
            keepOverLimit: (presence) => presence.member ? shouldKeepMember(presence.member) : false,
        },
    }),
});

client.commands = new Discord.Collection();
client.cooldowns = new Discord.Collection();
client.replaceBotName = (text) => {
    return text.replace(/{botName}/g, "BadBot");
}

client.login(process.env.TOKEN);

module.exports = {
    client, Discord
}