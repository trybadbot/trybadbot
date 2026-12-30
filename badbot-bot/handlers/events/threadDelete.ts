import { AnyThreadChannel, EmbedField } from "eris";
import bot from "../../base/bot";
import locale from '../../assets/locale_bot/index';
import getGuildSettings from "../../shared_functions";
import logs from "../../assets/logs";
import limiter from "../../base/limiter";

export default async function threadDelete(channel: AnyThreadChannel) {
    if (!channel.guild) return;
    if (!bot.guilds.has(channel.guild.id)) return;

    const result = await getGuildSettings(channel.guild.id);
    const __ = locale(result.language || "en") as Function;
    if (result.botnumber !== global.botnumber) return;

    const logObject = {};
    const fields: EmbedField[] = [];

    if (
        global.botnumber > 1 &&
        channel.guild.me.permissions.has("viewAuditLog") &&
        channel.guild.me.permissions.has("manageGuild")
    ) {
        const Auditlog = {
            ...(
                await limiter.auditLog
                .key(channel.guild.id)
                .schedule({ expiration: 120 * 1000 }, () => channel.guild.getAuditLog({ limit: 2 }))
            )
        };
        const Auditentry = Auditlog.entries[0] && Auditlog.entries[0].actionType === 112
        ? Auditlog.entries[0]
        : Auditlog.entries && Auditlog.entries[1].actionType === 112
        ? Auditlog.entries[1]
        : null

        if (
            Auditlog &&
            Auditlog.entries &&
            Auditentry &&
            Auditentry.targetID === channel.id
        ) {
            fields.push(
                {
                    name: __("logs_responsible_moderator"),
                    value: Auditentry.user.mention,
                    inline: true
                }
            )
            logObject["footer"] = {
                icon_url: Auditentry.user.avatarURL || Auditentry.user.defaultAvatarURL,
                text: Auditentry.user.username
            }
        }
    }

    logs(
        "delete_thread",
        {
            description: __("logs_thread_deleted", channel.name),
            footer: {
                text: channel.guild.name,
                icon_url: channel.guild.iconURL
            },
            fields,
            ...logObject
        },
        result,
        channel.guild
    )
}
