import { CommandInteraction, Role, TextChannel } from 'eris';
import checkAllow from '../../assets/command_allow';
import AutoDelete from '../../assets/auto_delete';
import { redis } from '../../base/redis';
import interactions from '../../assets/interactions';
import { checkGuildPremiumStatus } from '../../assets/premium_check';

const topCommand = async (__: any, interaction: CommandInteraction<TextChannel>, result: any) => {
    if (!checkAllow(interaction, result, undefined, "top", undefined, "leveling")) return;

    // Returning without a response leaves the interaction unacknowledged, which Discord surfaces as
    // "The application did not respond" — deny ephemerally instead.
    const premiumStatus = await checkGuildPremiumStatus(interaction.channel.guild.id);
    if (!premiumStatus.allowed) return interaction.createMessage({ content: __("setxp_premium"), flags: 64 });

    if (interaction.channel.guild.memberCount > interaction.channel.guild.members.size) await interaction.channel.guild.fetchAllMembers();

    interface topOptions {
        type?: 'text' | 'voice' | 'invites';
        duration?: 'day' | 'week' | 'month';
        page?: number;
        role?: Role | undefined;
    }

    const args: topOptions = interactions.args(interaction);
    const role = args?.role;

    if (args.page && !args.type) {
        return interaction.reply?.({
            content: __("top_must_type"),
            flags: 64
        })
    }

    if (!args.type) {
        let table: string;
        let voiceTable: string;
        if (args.duration) {
            table = `members_text_xp_${args.duration}_${interaction.channel.guild.id}`;
            voiceTable = `members_voice_xp_${args.duration}_${interaction.channel.guild.id}`;
        } else {
            // When no duration specified, always use all-time data (consistent with prefix command and /rank)
            table = `members_text_xp_${interaction.channel.guild.id}`;
            voiceTable = `members_voice_xp_${interaction.channel.guild.id}`;
        }
        const [text, voice] = await Promise.all([
            redis.zrevrange(table, 0, role ? 1000 : 4, 'WITHSCORES'),
            redis.zrevrange(voiceTable, 0, role ? 1000 : 4, 'WITHSCORES')
        ]);

        // text
        const text_members: string[] = [];
        const text_scores: string[] = [];

        for (let i = 0; i < text.length; i++) {
            if (i % 2 !== 0) continue;

            const userId: string = text[i];
            const score: string = text[i + 1];

            if (role && role.id !== interaction.channel.guild.id) {
                if (
                    !interaction.channel.guild.members.has(userId) ||
                    !interaction.channel.guild.members.get(userId)!.roles.includes(role?.id)
                ) continue;

                text_members.push(userId);
                text_scores.push(score);
            } else {
                text_members.push(userId);
                text_scores.push(score);
            }
        }

        let toptext_text = text_members
            .filter((_m, i) => i < 5)
            .map(
                (m, i) => m === interaction.member!.id
                    ? `**#${i + 1} I <@!${m}> XP: \`${text_scores[i]}\`**`
                    : `#${i + 1} I <@!${m}> XP: \`${text_scores[i]}\``
            );

        if (!text_members.includes(interaction.member!.id)) {
            const [xp_raw, rank_row] = await Promise.all([
                redis.zscore(table, interaction.member!.id),
                redis.zrevrank(table, interaction.member!.id)
            ]);
            const xp = Number(xp_raw || 0);
            const rank = Number(rank_row || 0);
            toptext_text.push(
                `**#${rank === 0 ? interaction.channel.guild.memberCount : rank + 1} I <@!${interaction.member!.id}> XP: \`${xp}\`**`
            );
        }

        // voice
        const voice_members: string[] = [];
        const voice_scores: string[] = [];

        for (let i = 0; i < voice.length; i++) {
            if (i % 2 !== 0) continue;

            const userId = voice[i];
            const score = voice[i + 1];

            if (role && role.id !== interaction.channel.guild.id) {
                if (
                    !interaction.channel.guild.members.has(userId) ||
                    !interaction.channel.guild.members.get(userId)!.roles.includes(role.id)
                ) continue;

                voice_members.push(userId);
                voice_scores.push(score);
            } else {
                voice_members.push(userId);
                voice_scores.push(score);
            }
        }

        let topvoice_text = voice_members
            .filter((_m, i) => i < 5)
            .map((m, i) =>
                m === interaction.member!.id
                    ? `**#${i + 1} I <@!${m}> XP: \`${voice_scores[i]}\`**`
                    : `#${i + 1} I <@!${m}> XP: \`${voice_scores[i]}\``
            );

        if (!voice_members.includes(interaction.member!.id)) {
            const [xp_raw, rank_row] = await Promise.all([
                redis.zscore(table.replace('text', 'voice'), interaction.member!.id),
                redis.zrevrank(table.replace('text', 'voice'), interaction.member!.id)
            ]);
            const xp = Number(xp_raw || 0);
            const rank = Number(rank_row || 0);

            topvoice_text.push(
                `**#${rank === 0 ? interaction.channel.guild.memberCount : rank + 1} I <@!${interaction.member!.id}> XP: \`${xp}\`**`
            );
        }

        toptext_text.push(`:sparkles: **${__("top_more")}** \`/top text${role ? ` @${role.name}` : ''}${args.duration ? ` ${args.duration}` : ''}\``);
        topvoice_text.push(`:sparkles: **${__("top_more")}** \`/top voice${role ? ` @${role.name}` : ''}${args.duration ? ` ${args.duration}` : ''}\``);

        return interaction.reply?.({
            content: role ? `Filter: **${role.name}**` : '',
            embeds: [{
                color: 8387074,
                timestamp: new Date().toISOString(),
                footer: {
                    icon_url: interaction.member!.user.avatarURL,
                    text: `${interaction.member!.user.username}`
                },
                author: {
                    name: __("top_leaderboards"),
                    icon_url: interaction.channel.guild.iconURL!
                },
                fields: [
                    {
                        name: __("top_5text"),
                        value: toptext_text.join("\n"),
                        inline: true
                    },
                    {
                        name: __("top_5voice"),
                        value: topvoice_text.join("\n"),
                        inline: true
                    }
                ]
            }]
        }).then((newMsg) => {
            AutoDelete.register(interaction, newMsg!, result.commands["top"]);
        })
    }

    if (!['text', 'voice', 'invites'].includes(args?.type)) return;

    let mm = 0;
    let pagenumber: number = 1;

    let top_table = `members_${args.type}_xp_`;
    if (args.type === "invites") top_table = `members_invites_`;

    if (args.page) {
        pagenumber = Number(args.page);
        if (pagenumber < 1) pagenumber = 1;
        mm = (pagenumber - 1) * 10;
    }
    if (args.duration) {
        top_table += `${args.duration}_`;
    }

    let data = await redis.zrevrange(
        `${top_table}${interaction.channel.guild.id}`,
        role ? 0 : mm,
        role ? 1000 : mm + 9,
        'WITHSCORES'
    );

    const members: string[] = [];
    const scores: number[] = [];

    for (let i = 0; i < data.length; i++) {
        // loop on ids only
        if (i % 2 !== 0) continue;

        const userId = data[i];
        const score = parseInt(data[i + 1]);

        if (role && role.id !== interaction.channel.guild.id) {
            // This user doesn't have the necessary role, skip
            if (
                !interaction.channel.guild.members.has(userId) ||
                !interaction.channel.guild.members.get(userId)!.roles.includes(role.id)
            ) continue;

            members.push(userId);
            scores.push(score);
        } else {
            members.push(userId);
            scores.push(score);
        }
    }

    // delete users with - TODO: Remove this
    for (const member of members) {
        if (member.includes("-")) redis.zrem(`${top_table}${interaction.channel.guild.id}`, member);
    }
    //
    let membersList = members.map((m, i) =>
        m === interaction.member!.id
            ? `**#${mm + i + 1} I <@!${m}> ${args.type === "invites" ? "INVITES" : "XP"}: \`${scores[i]}\`**`
            : `#${mm + i + 1} I <@!${m}> ${args.type === "invites" ? "INVITES" : "XP"}: \`${scores[i]}\``
    );

    // my score
    if (!members.includes(interaction.member!.id)) {
        let xp = Number((await redis.zscore(`${top_table}${interaction.channel.guild.id}`, interaction.member!.id)) || 0);
        let rank = Number((await redis.zrevrank(`${top_table}${interaction.channel.guild.id}`, interaction.member!.id)) || 0);
        if (rank > mm) {
            membersList.push(
                `**#${rank === 0 ? interaction.channel.guild.members.size : rank + 1} I <@!${interaction.member!.id}> ${args.type === "invites" ? "INVITES" : "XP"}: \`${xp}\`**`
            )
        } else {
            membersList.unshift(
                `**#${rank === 0 ? interaction.channel.guild.members.size : rank + 1} I <@!${interaction.member!.id}> ${args.type === "invites" ? "INVITES" : "XP"}: \`${xp}\`**`
            )
        }
    }

    let myLen = await redis.zcard(top_table + interaction.channel.guild.id);
    let totalPages = Math.ceil(Number(myLen / 10));

    let top_title = args.type === "text" ? __("top_text_score") : (args.type === "voice" ? __("top_voice_score") : "TOP INVITES");
    if (role) {
        top_title += ` [${role.name}]`;
    }
    return interaction.reply?.({
        embeds: [{
            title: `${top_title} [${pagenumber}/${totalPages}]`,
            description: membersList.join("\n"),
            color: 8387074,
            timestamp: new Date().toISOString(),
            footer: {
                icon_url: interaction.member!.user.avatarURL,
                text: `${interaction.member!.user.username}`
            },
            author: {
                name: __("top_leaderboards"),
                icon_url: interaction.channel.guild.iconURL!
            }
        }]
    }).then((newMsg) => {
        AutoDelete.register(interaction, newMsg!, result.commands["top"]);
    })
}
export default topCommand;
module.exports = topCommand;