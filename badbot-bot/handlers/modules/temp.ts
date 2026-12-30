import checkAllow from '../../assets/command_allow';
import { database } from '../../base/prisma';
import { redis } from '../../base/redis';
import AutoDelete from '../../assets/auto_delete';
import { GuildResult } from '../../types/guild_result';
import { Member, VoiceChannel } from 'eris';
import bot from '../../base/bot';

// Helper function to retry database operations 
async function retryDbOperation<T>(
    operation: () => Promise<T>,
    retries: number = 1,
    delay: number = 3000,
    onRetry?: () => Promise<void>
): Promise<T> {
    let lastError: any;
    let attemptsRemaining = retries;

    while (attemptsRemaining >= 0) {
        try {
            return await operation();
        } catch (error) {
            lastError = error;
            if (attemptsRemaining > 0) {
                console.warn(`[TEMP] DB operation failed, retrying in ${delay}ms... (${attemptsRemaining} retries left)`);
                if (onRetry) {
                    await onRetry();
                }
                await new Promise(resolve => setTimeout(resolve, delay));
                attemptsRemaining--;
            } else {
                break;
            }
        }
    }

    throw lastError;
}

/**
 * Restores a user's CONNECT permission on the main temp channel after their temp channel is deleted.
 * Should be called AFTER the temp channel is removed from Redis.
 */
export async function restoreUserPermission(
    guildId: string,
    userId: string,
    tempConfig: { new_id: string; max: number }
): Promise<void> {
    const REDIS_KEY = `tempChannels_${guildId}`;

    try {
        const guild = bot.guilds.get(guildId);
        if (!guild) return;

        const mainChannel = guild.channels.get(tempConfig.new_id) as VoiceChannel;
        if (!mainChannel) return;

        // Count user's remaining temp channels
        const guildTemps = await redis.hgetall(REDIS_KEY);
        const userTempCount = Object.values(guildTemps).filter(ownerId => ownerId === userId).length;
        const maxChannels = parseInt(String(tempConfig.max), 10) || 1;

        // If user is now below the limit, restore their CONNECT permission
        if (userTempCount < maxChannels) {
            // Check if user has a permission overwrite that denies CONNECT
            const userOverwrite = mainChannel.permissionOverwrites.get(userId);
            if (userOverwrite && (BigInt(userOverwrite.deny) & BigInt(1048576)) !== BigInt(0)) {
                await mainChannel.deletePermission(userId, "TempVoice: Restored connect permission");
            }
        }
    } catch (err) {
        console.error("[TEMP] Error restoring user permission:", err);
    }
}

export async function commands(msg: any, result: GuildResult, __: Function) {
    const REDIS_KEY = `tempChannels_${msg.channel.guild.id}`;
    const isEnabling = msg.args[1] === "on";

    if (!checkAllow(msg, result, "administrator", "temp", undefined, "temp-module")) return;

    if (!result.temp && !isEnabling) {
        return msg.reply(__("temp_need_enabled")).then((newMsg: any) => {
            AutoDelete.register(msg, newMsg, result.commands["temp"]);
        });
    }

    if (msg.args[1] === "on") {
        if (result.temp && result.temp.parentID) return msg.reply(__("temp_already_enabled", '/temp'));
        if (!msg.channel.guild.me.permissions.has("manageChannels")) {
            return msg.reply({
                content: __("move_ins_perm"),
                flags: 64
            }).then((newMsg: any) => {
                AutoDelete.register(msg, newMsg, result.commands["temp"])
            })
        }

        // Send loading message
        const loadingMsg = await msg.reply(__("temp_activating") || ":wrench: | Activating feature, please wait...");

        let tempCatgory: any = null;
        let tempChannel: any = null;

        try {
            tempCatgory = await msg.channel.guild.createChannel("Temporary Channels", 4, { reason: "Temporary Channels" });
            tempChannel = await msg.channel.guild.createChannel(__("temp_create"), 2, {
                reason: "Temporary channels",
                parentID: tempCatgory.id
            });

            let mydata = { new_id: tempChannel.id, parentID: tempCatgory.id, max: 1, time: 3, users: 0 };

            // Retry DB operation if it fails
            await retryDbOperation(
                async () => {
                    await database.guild.update({
                        where: { id: msg.channel.guild.id },
                        data: { temp: JSON.stringify(mydata) }
                    });
                },
                1,
                3000,
                async () => {
                    await loadingMsg.edit(__("temp_error_activation_retry") || ":x: | An error occurred but don't worry, we're retrying in 3 seconds...");
                }
            );

            await redis.del(`guild_${msg.channel.guild.id}`);

            // Update message with success
            await loadingMsg.edit(__("temp_activated"));
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        } catch (error) {
            console.error("[TEMP ERROR]", error);
            // Clean up created channels if DB update fails
            try {
                if (tempChannel) await tempChannel.delete().catch(() => { });
                if (tempCatgory) await tempCatgory.delete().catch(() => { });
            } catch (cleanupError) {
                console.error("[TEMP CLEANUP ERROR]", cleanupError);
            }
            // Update message with error
            await loadingMsg.edit({
                content: __("temp_error_activation") || "Temporary channels could not be activated. Please try again later.",
                flags: 64
            });
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        }
        return;
    }

    let mydata = { ...result.temp };
    if (msg.args[1] === "off") {
        if (!msg.channel.guild.me.permissions.has('manageChannels')) {
            return msg.reply({ content: __("move_ins_perm"), flags: 64 }).then((newMsg: any) => {
                AutoDelete.register(msg, newMsg, result.commands["temp"]);
            })
        }

        // Send loading message
        const loadingMsg = await msg.reply(__("temp_disabling") || "Disabling feature, please wait...");

        try {
            // get all temp channels from redis
            const tempChannels = await redis.hgetall(REDIS_KEY);

            // delete the temp channels from redis and discord
            for (const key of Object.values(tempChannels)) {
                try {
                    await msg.channel.guild.channels.get(key)?.delete();
                } catch (err) {
                    console.warn(`[TEMP] Failed to delete channel ${key}:`, err);
                }
            }
            await redis.del(REDIS_KEY);

            // Retry DB operation if it fails
            await retryDbOperation(
                async () => {
                    await database.guild.update({
                        where: { id: msg.channel.guild.id },
                        data: { temp: null }
                    });
                },
                1,
                3000,
                async () => {
                    await loadingMsg.edit(__("temp_error_disable_retry") || ":x: | An error occurred but don't worry, we're retrying in 3 seconds...");
                }
            );
            await redis.del(`guild_${msg.channel.guild.id}`);

            // Update message with success
            await loadingMsg.edit(__("temp_disabled"));
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        } catch (error) {
            console.error("[TEMP ERROR] Failed to disable temp channels:", error);
            // Update message with error
            await loadingMsg.edit({
                content: __("temp_error_disable") || "Failed to disable temporary channels. Please try again later.",
                flags: 64
            });
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        }
        return;
    }

    if (["max", "time"].includes(msg.args[1])) {
        // Validate that the value is a valid number
        if (!msg.args[2] || msg.args[2].trim() === "") {
            return msg.reply({
                content: `Please provide a valid number for ${msg.args[1]}. Example: \`/temp ${msg.args[1]} 5\``,
                flags: 64
            }).then((newMsg: any) => {
                AutoDelete.register(msg, newMsg, result.commands["temp"]);
            });
        }

        const numericValue = parseInt(String(msg.args[2]), 10);
        if (isNaN(numericValue) || numericValue < 1) return;

        // Additional validation for max (reasonable limit)
        if (msg.args[1] === "max" && numericValue > 50) {
            return msg.reply(__("temp_max_channels_exceeded") || "Maximum channels per user cannot exceed 50.").then((newMsg: any) => {
                AutoDelete.register(msg, newMsg, result.commands["temp"]);
            });
        }

        // Additional validation for time (reasonable limit, in seconds)
        if (msg.args[1] === "time" && numericValue > 3600) {
            return msg.reply(__("temp_time_exceeded") || "Channel deletion delay cannot exceed 3600 seconds (1 hour).").then((newMsg: any) => {
                AutoDelete.register(msg, newMsg, result.commands["temp"]);
            });
        }

        mydata[msg.args[1] as "max" | "time"] = numericValue;

        // Send loading message
        const loadingMsg = await msg.reply(__("temp_updating") || ":wrench: | Updating settings, please wait...");

        try {
            // Retry DB operation if it fails
            await retryDbOperation(
                async () => {
                    await database.guild.update({
                        where: { id: msg.channel.guild.id },
                        data: { temp: JSON.stringify(mydata) }
                    });
                },
                1,
                3000,
                async () => {
                    await loadingMsg.edit(":wrench: | An error occurred but don't worry, we're retrying in 3 seconds...");
                }
            );
            await redis.del(`guild_${msg.channel.guild.id}`);

            // Update message with success
            await loadingMsg.edit(__("temp_updated"));
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        } catch (error) {
            console.error("[TEMP ERROR] Failed to update temp settings:", error);
            // Update message with error
            await loadingMsg.edit({
                content: __("temp_error_update") || "Failed to update temporary channel settings. Please try again later.",
                flags: 64
            });
            AutoDelete.register(msg, loadingMsg, result.commands["temp"]);
        }
        return;
    }
    return require('../utility/help')(msg, result, __, "temp");
};

export async function myFunc(member: Member, channel: VoiceChannel, result: GuildResult) {
    const REDIS_KEY = `tempChannels_${member.guild.id}`;
    if (
        typeof result.modules["temp-module"] !== "undefined" &&
        result.modules["temp-module"] === false
    ) return;
    if (!result.temp) return;
    if (!channel.guild.channels.has(result.temp.new_id)) return;

    let new_temp = channel.guild.channels.get(result.temp.new_id) as VoiceChannel;
    if (!new_temp) return;

    // check Permissions
    const memberOverwrites = new_temp.permissionOverwrites.filter(overwrite => overwrite.type === 1);
    for (const overwrite of memberOverwrites) {
        try {
            let memberOverwrite = await channel.guild.getMember(overwrite.id);
            if (!memberOverwrite) continue;

            if (new_temp.permissionsOf(memberOverwrite).has("readMessages") && !new_temp.permissionsOf(memberOverwrite).has("voiceConnect")) {
                const guildTemps = await redis.hgetall(REDIS_KEY);
                // Count temp channels owned by THIS user (overwrite.id), not the joining member
                const userTemps = Object.keys(guildTemps).filter(temp => guildTemps[temp] === overwrite.id);
                const maxChannels = parseInt(String(result.temp.max), 10) || 1;
                if (userTemps.length < maxChannels) {
                    await new_temp.deletePermission(memberOverwrite.id, "temp channels");
                }
            }
        } catch (err) {
            console.warn("[TEMP] Error in myFunc:", err);
        }
    }
};

export async function join(member: Member, channel: VoiceChannel, result: GuildResult) {
    const REDIS_KEY = `tempChannels_${member.guild.id}`;
    if (
        typeof result.modules["temp-module"] !== "undefined" &&
        result.modules["temp-module"] === false
    ) return;
    if (!result.temp) return;
    if (result.temp.new_id !== channel.id) return;
    if (!channel.guild.channels.has(result.temp.new_id) || !channel.guild.channels.has(result.temp.parentID)) return;

    let new_temp = channel.guild.channels.get(result.temp.new_id) as VoiceChannel;
    if (!new_temp) return;
    await myFunc(member, channel, result);
    try {
        const userLimit = parseInt(String(result.temp.users || 0), 10);
        const tempChannel = await channel.guild.createChannel(
            member.nick || member.username,
            2, // voice type
            { reason: "Temp Channel", parentID: result.temp.parentID, userLimit: userLimit }
        );

        try {
            await redis.hset(REDIS_KEY, tempChannel.id, member.id);
            const guildTemps = await redis.hgetall(REDIS_KEY);
            const userTemps = Object.keys(guildTemps).filter(temp => guildTemps[temp] === member.id);

            // user reached the limits per channel, so we deny join permissions from main temp channel
            const maxChannels = parseInt(String(result.temp.max), 10) || 1;
            if (userTemps.length >= maxChannels) {
                await new_temp.editPermission(member.id, 0, 1048576n, 1, "temp");
            }

            await member.edit({ channelID: tempChannel.id });
            await tempChannel.editPermission(member.id, 16n, 0, 1, "temp");
        } catch (redisErr) {
            console.error("[TEMP] Redis error in join:", redisErr);
            // Clean up created channel if Redis fails
            try {
                await tempChannel.delete();
            } catch (deleteErr) {
                console.error("[TEMP] Failed to cleanup channel after Redis error:", deleteErr);
            }
        }
    } catch (err: any) {
        if (err?.code === 50035) {
            // Invalid form body - try with sanitized name
            try {
                const sanitizedName = member.nick?.replace(/[^\u0000-\u007E]/g, '') || member.username.replace(/[^\u0000-\u007E]/g, '') || 'unknown';
                const c = await channel.guild.createChannel(sanitizedName, 2, {
                    reason: "Temp Channel",
                    parentID: result.temp.parentID
                });

                try {
                    await redis.hset(REDIS_KEY, c.id, member.id);
                    const guildTemps = await redis.hgetall(REDIS_KEY);
                    const userTemps = Object.keys(guildTemps).filter(temp => guildTemps[temp] === member.id);

                    const maxChannels = parseInt(String(result.temp.max), 10) || 1;
                    if (userTemps.length >= maxChannels) {
                        await new_temp?.editPermission(member.id, 0, 1048576n, 1, "temp");
                    }
                    await member.edit({ channelID: c.id });
                    await c.editPermission(member.id, 16n, 0, 1, "temp");
                } catch (redisErr) {
                    console.error("[TEMP] Redis error in join (fallback):", redisErr);
                    try {
                        await c.delete();
                    } catch (deleteErr) {
                        console.error("[TEMP] Failed to cleanup channel after Redis error:", deleteErr);
                    }
                }
            } catch (fallbackErr) {
                console.error("[TEMP] Failed to create channel with sanitized name:", fallbackErr);
            }
        } else {
            console.error("[TEMP] Error creating temp channel:", err);
        }
    }
};

export async function leave(member: Member, channel: VoiceChannel, result: GuildResult) {
    const REDIS_KEY = `tempChannels_${member.guild.id}`;
    if (
        typeof result.modules["temp-module"] !== "undefined" &&
        result.modules["temp-module"] === false
    ) return;
    if (!result.temp) return;

    if (channel.parentID && result.temp.parentID === channel.parentID) {
        try {
            // Get owner ID from Redis (this is stored as the value)
            const ownerId = await redis.hget(REDIS_KEY, channel.id);
            if (ownerId && channel.voiceMembers.size < 1) {
                setTimeout(async () => {
                    try {
                        // Double-check channel is still empty before deleting
                        const currentChannel = member.guild.channels.get(channel.id) as VoiceChannel;
                        if (currentChannel && currentChannel.voiceMembers.size < 1) {
                            // Get owner ID again in case it changed (e.g., claimed)
                            const currentOwnerId = await redis.hget(REDIS_KEY, channel.id);

                            await currentChannel.delete();
                            await redis.hdel(REDIS_KEY, channel.id);

                            // Restore owner's CONNECT permission on main channel if below limit
                            if (currentOwnerId && result.temp) {
                                await restoreUserPermission(member.guild.id, currentOwnerId, result.temp);
                            }
                        }
                    } catch (err) {
                        console.error("[TEMP] Error in leave timeout:", err);
                        // Try to clean up Redis even if channel deletion fails
                        try {
                            await redis.hdel(REDIS_KEY, channel.id);
                        } catch (redisErr) {
                            console.error("[TEMP] Failed to clean up Redis after channel deletion error:", redisErr);
                        }
                    }
                }, (parseInt(String(result.temp.time), 10) || 3) * 1000);
            }
        } catch (err) {
            console.error("[TEMP] Error checking temp channel in leave:", err);
        }
    }
};