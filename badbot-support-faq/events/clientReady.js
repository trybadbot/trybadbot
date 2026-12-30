const Discord = require("discord.js");
const Staff = require("../schemas/Staff");
const { supportServerId, onlineRoleId } = require("../config/config.json");

module.exports = async (client) => {
    console.log(`${client.user.tag} ${client.user.id} Ready !`);
    console.log(`https://discord.com/oauth2/authorize?client_id=${client.user.id}&scope=bot`);
    console.log(`${client.guilds.cache.size} Servers`);
    console.log(`${client.users.cache.size} Members`);
    console.log(`${client.channels.cache.size} Channels`);
    console.log(
        `[ ${client.guilds.cache
            .sort((a, b) => b.memberCount - a.memberCount)
            .map((g) => `• ${g.name} - ${g.id} - ${g.memberCount} `)
            .join(", \n ")} ]`
    );

    client.user.setPresence({
        activities: [
            {
                name: "support channels 👀",
                type: Discord.ActivityType.Watching
            }
        ],
        status: "online"
    });

    try {
        const guild = client.guilds.cache.get(supportServerId);
        if (!guild) return;

        const checkStaffPresence = async () => {
            try {
                const staffWithAdmin = await Staff.find({ adminAccess: true });
                const staffIds = staffWithAdmin.map(s => s.userId);

                // Fetch only staff members with their presences explicitly
                if (staffIds.length > 0) {
                    await guild.members.fetch({ user: staffIds, withPresences: true });
                }

                const role = guild.roles.cache.get(onlineRoleId);
                if (!role) return;

                for (const staffMember of staffWithAdmin) {
                    const member = guild.members.cache.get(staffMember.userId);
                    if (!member) continue;

                    // If presence is null, it's offline. But since we just fetched withPresences, it's accurate.
                    const status = member.presence?.status || "offline";
                    const isOnline = ["online", "idle", "dnd"].includes(status);

                    if (isOnline && !member.roles.cache.has(onlineRoleId)) {
                        await member.roles.add(role).catch(() => { });
                    } else if (!isOnline && member.roles.cache.has(onlineRoleId)) {
                        await member.roles.remove(role).catch(() => { });
                    }
                }
            } catch (err) {
                console.error("[Auto-Role] Error in loop:", err);
            }
        };

        // Run immediately
        await checkStaffPresence();

        // Run every 15 seconds
        setInterval(checkStaffPresence, 15000);

    } catch (error) {
        console.error("[clientReady] Error in auto-role initialization:", error);
    }
};
