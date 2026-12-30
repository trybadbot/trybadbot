const Discord = require("discord.js");
const { PermissionsBitField, Collection } = Discord;

const PREFIX = "$";

module.exports = async (client, message) => {
    if (!message.guild || message.author.bot) return;

    const {
        feedbackChannelId,
        suggestionChannelId,
        reactionEmojis,
        nonEnglishWarning
    } = require("../config/config.json");

    const isFeedback = message.channel.id === feedbackChannelId;
    const isSuggestion =
        message.channel.id === suggestionChannelId ||
        message.channel.parentId === suggestionChannelId;

    if (isFeedback || isSuggestion) {
        const arabicRegex = /[\u0600-\u06FF\u0750-\u077F]/;
        const englishLetters = (message.content.match(/[A-Za-z]/g) || []).length;

        let titleHasArabic = false;
        let titleEnglishLetters = 0;

        if (message.channel.isThread()) {
            titleHasArabic = arabicRegex.test(message.channel.name);
            titleEnglishLetters = (message.channel.name.match(/[A-Za-z]/g) || []).length;
        }

        const shouldDelete =
            (titleHasArabic && titleEnglishLetters < 5) ||
            (arabicRegex.test(message.content) && englishLetters < 5);

        if (shouldDelete) {
            if (message.channel.isThread()) {
                const starter = await message.channel.fetchStarterMessage().catch(() => null);

                if (starter && message.id === starter.id) {
                    await message.channel.delete().catch(() => { });
                } else {
                    await message.delete().catch(() => { });
                }
            } else {
                await message.delete().catch(() => { });
            }

            return message.author.send(nonEnglishWarning).catch(() => { });
        }

        if (isFeedback && reactionEmojis?.length > 0) {
            for (const emoji of reactionEmojis) {
                await message.react(emoji).catch(() => { });
            }
        }
    }

    if (!message.content?.startsWith(PREFIX)) return;

    const args = message.content.slice(PREFIX.length).trim().split(/ +/);
    const commandName = args.shift().toLowerCase();

    const command =
        client.commands.get(commandName) ||
        client.commands.find(cmd => cmd.aliases && cmd.aliases.includes(commandName));

    if (!command) return;

    // Check permissions for admin commands
    if (command.cmdType === "admin") {
        const { staffRoles } = require("../config/config.json");

        // Check if user has any of the admin-level staff roles
        const hasAdminRole = Boolean(message.member?.roles?.cache?.has(staffRoles["Executive director"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Operations Lead"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Overseer"]));

        // Also allow Discord Administrators
        const isDiscordAdmin = message.member?.permissions?.has(PermissionsBitField.Flags.Administrator);

        if (!hasAdminRole && !isDiscordAdmin) {
            console.log(`[messageCreate] User ${message.author.tag} attempted to use admin command ${commandName} without permission`);
            return;
        }
    }

    if (!client.cooldowns.has(command.name)) {
        client.cooldowns.set(command.name, new Collection());
    }

    const now = Date.now();
    const timestamps = client.cooldowns.get(command.name);
    const cooldownAmount = (command.cooldown || 3) * 1000;

    if (timestamps.has(message.author.id)) {
        const expirationTime = timestamps.get(message.author.id) + cooldownAmount;

        if (now < expirationTime) {
            const timeLeft = ((expirationTime - now) / 1000).toFixed(1);

            return message.reply({ content: `Wait **${timeLeft}** Seconds` })
                .then(msg => {
                    setTimeout(() => msg.delete().catch(() => { }), 1000);
                    message.delete().catch(() => { });
                })
                .catch(() => { });
        }
    }

    timestamps.set(message.author.id, now);
    setTimeout(() => timestamps.delete(message.author.id), cooldownAmount);

    try {
        await message.channel.sendTyping();
        await command.execute({ Discord, client, message, args });
    } catch (error) {
        console.error(error);
        await message.reply({ content: "> Error executing command 🙄" }).catch(() => { });
    }
};
