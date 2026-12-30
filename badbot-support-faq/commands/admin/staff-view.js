const Staff = require("../../schemas/Staff");
const { staffRoles, languageNames: LANG_NAMES } = require("../../config/config.json");

module.exports = {
    name: "staff-view",
    async execute({ client, message, args, Discord }) {
        const { staffRoles } = require("../../config/config.json");

        // Permission Check - any staff member can use this
        if (!message.guild) {
            return message.reply("❌ This command can only be used in a server.");
        }

        // Ensure member is cached
        await message.guild.members.fetch(message.author.id).catch(() => null);

        if (!message.member) {
            return message.reply("❌ Could not fetch your member information. Please try again.");
        }

        // Check if user has Overseer role or higher
        const canView = Boolean(message.member?.roles?.cache?.has(staffRoles["Executive director"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Operations Lead"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Overseer"]));

        if (!canView) {
            return message.reply("❌ You must be an Overseer or above to use this command.");
        }

        try {
            // Get target user (mention, ID, or self)
            let targetUser = message.mentions.users.first();
            if (!targetUser && args[0]) {
                targetUser = await client.users.fetch(args[0]).catch(() => null);
            }
            if (!targetUser) {
                targetUser = message.author; // Default to self
            }

            // Get staff member from database
            const staffMember = await Staff.findOne({ userId: targetUser.id });

            if (!staffMember) {
                return message.reply(`❌ **${targetUser.globalName || targetUser.username}** is not in the staff database.`);
            }

            // Get role names
            const getRoleName = (roleId) => {
                for (const [name, id] of Object.entries(staffRoles)) {
                    if (id === roleId) return name;
                }
                return "Unknown Role";
            };

            const roleNames = staffMember.roles.map(getRoleName).join("\n") || "None";

            // Handle language array
            const langs = Array.isArray(staffMember.language) ? staffMember.language : [staffMember.language];
            const langNames = langs.map(l => LANG_NAMES[l] || l).join("\n");

            // Calculate time as staff
            const addedDate = new Date(staffMember.addedAt);
            const now = new Date();
            const diffMs = now - addedDate;
            const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
            const diffMonths = Math.floor(diffDays / 30);
            const remainingDays = diffDays % 30;

            let timeAsStaff = "";
            if (diffMonths > 0) {
                timeAsStaff = `${diffMonths} month${diffMonths > 1 ? 's' : ''}`;
                if (remainingDays > 0) {
                    timeAsStaff += `, ${remainingDays} day${remainingDays > 1 ? 's' : ''}`;
                }
            } else {
                timeAsStaff = `${diffDays} day${diffDays !== 1 ? 's' : ''}`;
            }

            // Get member info
            const member = await message.guild.members.fetch(targetUser.id).catch(() => null);
            const displayName = member ? member.displayName : (targetUser.globalName || targetUser.username);

            // Get who last updated
            let updatedByText = "Unknown";
            if (staffMember.updatedBy) {
                const updater = await client.users.fetch(staffMember.updatedBy).catch(() => null);
                updatedByText = updater ? updater.tag : staffMember.updatedBy;
            }

            const embed = new Discord.EmbedBuilder()
                .setColor("Blue")
                .setTitle(`📋 Staff Information: ${displayName}`)
                .setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 256 }))
                .addFields(
                    { name: "👤 User", value: `${targetUser.tag}\n\`${targetUser.id}\``, inline: true },
                    { name: "🌐 Languages", value: langNames, inline: true },
                    { name: "🎖️ Roles", value: roleNames, inline: false },
                    { name: "📅 Staff Since", value: `<t:${Math.floor(addedDate.getTime() / 1000)}:F>\n(${timeAsStaff})`, inline: true },
                    { name: "⏱️ Added", value: `<t:${Math.floor(addedDate.getTime() / 1000)}:R>`, inline: true },
                    { name: "✏️ Last Updated By", value: updatedByText, inline: true }
                )
                .setTimestamp();

            if (staffMember.adminAccess) {
                embed.setFooter({ text: "🔑 This user has Admin Commands access" });
            }

            await message.reply({ embeds: [embed] });
        } catch (error) {
            console.error("Staff View Error:", error);
            await message.reply("❌ An error occurred while fetching staff information.");
        }
    }
};
