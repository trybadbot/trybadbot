import { AnyThreadChannel } from 'eris';
import logs from '../../assets/logs';
import locale from '../../assets/locale_bot/index';
import bot from '../../base/bot';
import getGuildSettings from '../../shared_functions';
import limiter from '../../base/limiter';

export default async function threadCreate(channel: AnyThreadChannel) {
    if (!channel.guild) return;
    if (!bot.guilds.has(channel.guild.id)) return;

    const result = await getGuildSettings(channel.guild.id);
    const __ = locale(result.language || "en") as Function;
    if (result.botnumber !== global.botnumber) return;

    const logObject = {};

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
        const Auditentry = Auditlog.entries[0] && Auditlog.entries[0].actionType === 110
         ? Auditlog.entries[0]
         : Auditlog.entries[1] && Auditlog.entries[1].actionType === 110
         ? Auditlog.entries[1]
         : null

         if (
            Auditlog &&
            Auditlog.entries &&
            Auditentry &&
            Auditentry.targetID === channel.id
         ) {
            logObject["fields"] = [
                {
                    name: __("logs_responsible_moderator"),
                    value: Auditentry.user.mention,
                    inline: true
                }
            ]
            logObject["footer"] = {
                icon_url: Auditentry.user.avatarURL || Auditentry.user.defaultAvatarURL,
                text: Auditentry.user.username
            }
         }
    }

    logs(
        "create_thread",
        {
            description: __("logs_thread_created", channel.name),
            footer: {
                text: channel.guild.name,
                icon_url: channel.guild.iconURL
            },
            ...logObject
        },
        result,
        channel.guild
    )
}
