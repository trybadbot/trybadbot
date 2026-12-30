import { AnyThreadChannel, EmbedField, OldThread } from "eris";
import bot from "../../base/bot";
import getGuildSettings from "../../shared_functions";
import locale from '../../assets/locale_bot/index';
import logs from "../../assets/logs";
import humanizeDuration from "humanize-duration";
import limiter from "../../base/limiter";

export default async function threadUpdate(channel: AnyThreadChannel, oldChannel: OldThread | null) {
    if (!channel.guild) return;
    if (!bot.guilds.has(channel.guild.id)) return;
    if (!channel || !oldChannel) return;

    const result = await getGuildSettings(channel.guild.id);
    const __ = locale(result.language || "en") as Function;
    if (result.botnumber !== global.botnumber) return;

    const logObject = {};
    const fields: EmbedField[] = [];

    if (channel.name !== oldChannel.name) {
        fields.push(
            {
                name: __("channel_old_name"),
                value: oldChannel.name,
                inline: true
            },
            {
                name: __("channel_new_name"),
                value: channel.name,
                inline: true
            }
        )
    }

    if (channel.rateLimitPerUser !== oldChannel.rateLimitPerUser) {
        fields.push(
            {
                name: __("channel_old_slowmode"),
                value: humanizeDuration(
                    oldChannel.rateLimitPerUser * 1000,
                    { language: result.language || "en" }
                ),
                inline: true
            },
            {
                name: __("channel_new_slowmode"),
                value: humanizeDuration(
                    channel.rateLimitPerUser * 1000,
                    { language: result.language || "en" }
                ),
                inline: true
            }
        )
    }

    if (channel.threadMetadata.locked !== oldChannel.threadMetadata.locked) {
        fields.push(
            {
                name: __("thread_old_locked"),
                value: oldChannel.threadMetadata.locked ? "Yes" : "No",
                inline: true
            },
            {
                name: __("thread_new_locked"),
                value: channel.threadMetadata.locked ? "Yes" : "No",
                inline: true
            }
        )
    }

    if (channel.threadMetadata.archived !== oldChannel.threadMetadata.archived) {
        fields.push(
            {
                name: __("thread_old_archived"),
                value: oldChannel.threadMetadata.archived ? "Yes" : "No",
                inline: true
            },
            {
                name: __("thread_new_archived"),
                value: channel.threadMetadata.archived ? "Yes" : "No",
                inline: true
            }
        )
    }

    if (channel.threadMetadata.autoArchiveDuration !== oldChannel.threadMetadata.autoArchiveDuration) {
        fields.push(
            {
                name: __("thread_old_archive_duration"),
                value: humanizeDuration(
                    oldChannel.threadMetadata.autoArchiveDuration * 60_000,
                    { language: result.language || "en" }
                ),
                inline: true
            },
            {
                name: __("thread_new_archive_duration"),
                value: humanizeDuration(
                    channel.threadMetadata.autoArchiveDuration * 60_000,
                    { language: result.language || "en" }
                ),
                inline: true
            }
        )
    }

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
        const Auditentry = Auditlog.entries[0] && Auditlog.entries[0].actionType === 111
        ? Auditlog.entries[0]
        : Auditlog.entries && Auditlog.entries[1].actionType === 111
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
        "update_thread",
        {
            description: __("logs_thread_updated", channel.name),
            fields,
            ...logObject
        },
        result,
        channel.guild
    )
}
