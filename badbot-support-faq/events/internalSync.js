const Staff = require("../schemas/Staff");
const { onlineRoleId, supportServerId } = require("../config/config.json");

module.exports = async (client) => {
    setInterval(async () => {
        const guild = client.guilds.cache.get(supportServerId);
        if (!guild) return;

        await guild.members.fetch();

        const staffMembers = await Staff.find({ adminAccess: true });

        for (const staff of staffMembers) {
            const member = guild.members.cache.get(staff.userId);
            if (!member) continue;

            const status = member.presence?.status || "offline";

            if (["online", "idle", "dnd"].includes(status)) {
                if (!member.roles.cache.has(onlineRoleId)) {
                    await member.roles.add(onlineRoleId).catch(() => { });
                }
            } else {
                if (member.roles.cache.has(onlineRoleId)) {
                    await member.roles.remove(onlineRoleId).catch(() => { });
                }
            }
        }
    }, 15000);
};
