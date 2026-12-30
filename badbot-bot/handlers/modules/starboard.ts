import { Emoji, Member, Message, TextChannel } from "eris";
import { GuildResult } from "../../types/guild_result";
import { database } from "../../base/prisma";
import { Editor } from "../../assets/Editor";

export async function handleStarboardAdd(message: Message<TextChannel>, member: Member, emoji: Emoji, result: GuildResult) {
    // check if starboard module is disabled
    if (
        typeof result.modules.starboard !== "undefined" &&
        result.modules.starboard === false
    ) return;

    const starboard = result.starboard?.find(star =>
        star.emoji?.custom ? star.emoji.id === emoji.id : (star.emoji?.native ?? "⭐") === emoji.name
    )
    if (!starboard) return;

    // check allowed channels
    if (starboard.allowed_channels.length && !starboard.allowed_channels.includes(message.channel.parentID!) && !starboard.allowed_channels.includes(message.channel.id)) return;

    // check allowed roles
    if (starboard.allowed_roles.length && !starboard.allowed_roles.some(r => member.roles.includes(r))) return;

    // ignore self reaction option (ignore stars reacted by the message author.)
    if (starboard.ignore_self_reaction && message.author.id === member.id) return;

    // check if the emoji is a custom emoji then use the id of the emoji else use the name of the emoji
    const reactionEmoji = starboard.emoji?.custom && global.botnumber > 1 ? { custom: true, id: starboard.emoji.id } : { custom: false, name: (starboard.emoji?.native ?? "⭐") };

    // reactions count is less than settings count so we ignore
    const emojiIdOrName = reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!;

    if (message.reactions[emojiIdOrName]?.count < starboard.reaction_count) return;
    // channel is deleted so we ignore
    if (!message.channel.guild.channels.has(starboard.channel)) return;

    // get starboard settings
    const starboardSettings = await database.starboard_Sent.findUnique({ where: { message_id: message.id } })

    // send the message to the starboard channnel, if there not message id in database
    if (!starboardSettings) {
        const starboardChannel = message.channel.guild.channels.get(starboard.channel) as TextChannel;
        const starboardMessage = await starboardChannel.createMessage({
            ...Editor(
                typeof starboard.content === "string" ? JSON.parse(starboard.content) : starboard.content,
                ["[link]", message.jumpLink],
                ["[stars]", `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`,],
                ["[channel]", message.channel.mention],
                ["[author]", message.author.mention],
                ["[content]", message.content],
                ["[emoji]", starboard.emoji?.custom ? `<:${starboard.emoji?.name}:${starboard.emoji?.id}>` : (starboard.emoji?.native ?? "⭐")]
            ) as Object,
            ...(starboard.react_to_starboard ? {
                components: [{
                    type: 1,
                    components: [
                        {
                            type: 2,
                            style: 2,
                            custom_id: "starboard_counter",
                            disabled: true,
                            emoji: starboard.emoji?.custom ? { id: starboard.emoji.id } : { name: starboard.emoji?.native || "⭐" },
                            label: `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`
                        },
                        {
                            type: 2,
                            style: 5,
                            url: message.jumpLink,
                            label: "Jump to Message"
                        }
                    ]
                }]
            } : {})
        })

        // store starboard message in database
        await database.starboard_Sent.create({
            data: {
                message_id: message.id,
                channel_id: message.channel.id,
                guild_id: message.channel.guild.id,
                starboard_message_id: starboardMessage.id,
                starboard_channel_id: starboardChannel.id,
                count: message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count
            }
        })
    // the message id is stored in database so we check if the id of reaction message is the same
    } else if (starboardSettings.message_id === message.id) {
        // get the starboard channel
        const starboardChannel = message.channel.guild.channels.get(starboardSettings.starboard_channel_id) as TextChannel;
        if (!starboardChannel) return;
        // get the message in starboard channel
        const starboardMessage = await starboardChannel.getMessage(starboardSettings.starboard_message_id);
        if (!starboardMessage) return;

        // edit the starboard message with new stars
        starboardMessage.edit({
            ...Editor(
                typeof starboard.content === "string" ? JSON.parse(starboard.content) : starboard.content,
                ["[link]", message.jumpLink],
                ["[stars]", `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`,],
                ["[channel]", message.channel.mention],
                ["[author]", message.author.mention],
                ["[content]", message.content],
                ["[emoji]", starboard.emoji?.custom ? `<:${starboard.emoji?.name}:${starboard.emoji?.id}>` : (starboard.emoji?.native ?? "⭐")]
            ) as Object,
            ...(starboard.react_to_starboard ? {
                components: [{
                    type: 1,
                    components: [
                        {
                            type: 2,
                            style: 2,
                            custom_id: "starboard_counter",
                            disabled: true,
                            emoji: starboard.emoji?.custom ? { id: starboard.emoji?.id } : { name: starboard.emoji?.native || "⭐" },
                            label: `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`
                        },
                        {
                            type: 2,
                            style: 5,
                            url: message.jumpLink,
                            label: "Jump to Message"
                        }
                    ]
                }]
            } : {})
        })

        // update the reaction count in the database
        await database.starboard_Sent.update({
            where: { message_id: starboardSettings.message_id },
            data: {
                count: message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count
            }
        })
    }
}

export async function handleStarboardRemove(message: Message<TextChannel>, memberId: string, emoji: Emoji, result: GuildResult) {
    // check if module is disabled
    if (
        typeof result.modules.starboard !== "undefined" &&
        result.modules.starboard === false
    ) return;

    // we need to get the member object, cuz reaction remove send the member id only
    const member = await message.channel.guild.getMember(memberId);
    if (!member) return;

    let starboard = result.starboard?.find(
       star => star.emoji?.custom ? star.emoji.id === emoji.id : (star.emoji?.native ?? "⭐") === emoji.name
    );
    if (!starboard) return;

    // check allowed channels
    if (starboard.allowed_channels.length && !starboard.allowed_channels.includes(message.channel.parentID!) && !starboard.allowed_channels.includes(message.channel.id)) return;

    // check allowed roles
    if (starboard.allowed_roles.length && !starboard.allowed_roles.some(r => member.roles.includes(r))) return;

    // check if the emoji is a custom emoji then use the id of the emoji else use the name of the emoji
    const reactionEmoji = starboard.emoji?.custom && global.botnumber > 1 ? { custom: true, id: starboard.emoji.id } : { custom: false, name: (starboard.emoji?.native ?? "⭐") };

    // get starboard settings
    const starboardSettings = await database.starboard_Sent.findUnique({ where: { message_id: message.id }});
    // message id is not stored in database so we ignore
    if (!starboardSettings) return;

    // check if message reactions is less than reaction count settings, then delete the message from starboard channel
    if ((message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!]?.count ?? 0) < starboard.reaction_count) {
        const starboardChannel = message.channel.guild.channels.get(starboard.channel) as TextChannel;
        if (!starboardChannel) return;
        const starboardMessage = await starboardChannel.getMessage(starboardSettings.starboard_message_id);
        if (!starboardMessage) return;

        // delete the message
        await starboardMessage.delete();
        // remove message from database
        await database.starboard_Sent.delete({
            where: { message_id: starboardSettings.message_id }
        })
        return;
    }

    const starboardChannel = message.channel.guild.channels.get(starboardSettings.starboard_channel_id) as TextChannel;
    if (!starboardChannel) return;
    const starboardMessage = await starboardChannel.getMessage(starboardSettings.starboard_message_id);
    if (!starboardMessage) return;

    // edit the message with new reaction count
    starboardMessage.edit({
        ...Editor(
            typeof starboard.content === "string" ? JSON.parse(starboard.content) : starboard.content,
            ["[link]", message.jumpLink],
            ["[stars]", `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`],
            ["[channel]", message.channel.mention],
            ["[author]", message.author.mention],
            ["[content]", message.content],
            ["[emoji]", starboard.emoji?.custom ? `<:${starboard.emoji?.name}:${starboard.emoji?.id}>` : (starboard.emoji?.native ?? "⭐")]
        ) as Object,
        ...(starboard.react_to_starboard ? {
            components: [{
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 2,
                        custom_id: "starboard_counter",
                        disabled: true,
                        emoji: starboard.emoji?.custom ? { id: starboard.emoji.id } : { name: starboard.emoji?.native || "⭐" },
                        label: `${message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count}`
                    },
                    {
                        type: 2,
                        style: 5,
                        url: message.jumpLink,
                        label: "Jump to Message"
                    }
                ]
            }]
        } : {})
    })

    // update the count of the message
    await database.starboard_Sent.update({
        where: { message_id: starboardSettings.message_id },
        data: {
            count: message.reactions[reactionEmoji.custom ? `image:${reactionEmoji.id}` : reactionEmoji.name!].count
        }
    })
}