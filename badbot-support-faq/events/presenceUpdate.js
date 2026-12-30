const Staff = require("../schemas/Staff");
const { onlineRoleId, supportServerId } = require("../config/config.json");

module.exports = async (oldPresence, newPresence) => {
    if (!newPresence || !newPresence.member) return;
    if (newPresence.guild.id !== supportServerId) return;

    const userId = newPresence.userId;
    const staffMember = await Staff.findOne({ userId, adminAccess: true });
    if (!staffMember) return;

    let member = newPresence.member;
    if (!member) {
        member = await newPresence.guild.members.fetch(userId).catch(() => null);
        if (!member) return;
    }

    const status = newPresence?.status || "offline";
    console.log(`[Auto-Role] ${newPresence.member?.user.tag || userId} is ${status}`);

    let role = newPresence.guild.roles.cache.get(onlineRoleId)
        || await newPresence.guild.roles.fetch(onlineRoleId).catch(() => null);
    if (!role) return;

    if (["online", "idle", "dnd"].includes(status)) {
        if (!member.roles.cache.has(onlineRoleId)) {
            await member.roles.add(role).catch(() => { });
        }
    } else {
        if (member.roles.cache.has(onlineRoleId)) {
            await member.roles.remove(role).catch(() => { });
        }
    }
};
