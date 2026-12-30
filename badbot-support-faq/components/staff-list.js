const Staff = require("../schemas/Staff");

const LANG_NAMES = {
    ar: "Arabic 🇸🇦",
    en: "English 🇬🇧",
    tr: "Turkish 🇹🇷",
    es: "Spanish 🇪🇸",
    pt: "Portuguese 🇧🇷",
    ku: "Kurdish ⚪",
    fr: "Français 🇫🇷",
    international: "International 🌐"
};

const { staffRoles, roleHierarchy: ROLE_HIERARCHY } = require("../config/config.json");

module.exports = {
    "staff-list": async ({ client, interaction, data }) => {
        const [action, currentPageStr, requesterId] = data;

        if (interaction.user.id !== requesterId) {
            return interaction.reply({ content: "❌ Only the command initiator can use these buttons.", ephemeral: true });
        }

        try {
            const currentPage = parseInt(currentPageStr);
            const newPage = action === "next" ? currentPage + 1 : currentPage - 1;

            // Re-fetch staff (with same filter if present)
            const staffMembers = await Staff.find({});

            // Get role name from ID
            const getRoleName = (roleId) => {
                for (const [name, id] of Object.entries(staffRoles)) {
                    if (id === roleId) return name;
                }
                return "Unknown Role";
            };

            // Get highest role for sorting
            const getHighestRoleIndex = (staff) => {
                let highestIndex = ROLE_HIERARCHY.length;
                for (const roleId of staff.roles) {
                    const roleName = getRoleName(roleId);
                    // Normalize role names for comparison (trim and case-insensitive)
                    const normalizedRoleName = roleName.trim();

                    // Try to find the role in hierarchy
                    let index = -1;
                    for (let i = 0; i < ROLE_HIERARCHY.length; i++) {
                        if (ROLE_HIERARCHY[i].trim().toLowerCase() === normalizedRoleName.toLowerCase()) {
                            index = i;
                            break;
                        }
                    }

                    if (index !== -1 && index < highestIndex) {
                        highestIndex = index;
                    }
                }
                return highestIndex;
            };

            // Sort by role hierarchy (highest roles first), then by addedAt for same role
            staffMembers.sort((a, b) => {
                const indexA = getHighestRoleIndex(a);
                const indexB = getHighestRoleIndex(b);

                // Primary sort: by role hierarchy
                if (indexA !== indexB) {
                    return indexA - indexB;
                }

                // Secondary sort: by addedAt (earlier first)
                return a.addedAt - b.addedAt;
            });

            const pageSize = 10;
            const totalPages = Math.ceil(staffMembers.length / pageSize);
            const start = newPage * pageSize;
            const end = start + pageSize;
            const pageMembers = staffMembers.slice(start, end);

            const { EmbedBuilder } = require("discord.js");
            const embed = new EmbedBuilder()
                .setColor("Blue")
                .setTitle("📋 Staff Member List")
                .setDescription(`Total Staff Members: **${staffMembers.length}**`)
                .setFooter({ text: `Page ${newPage + 1}/${totalPages}` })
                .setTimestamp();

            for (const staff of pageMembers) {
                const user = await client.users.fetch(staff.userId).catch(() => null);
                const userName = user ? user.tag : `Unknown User (${staff.userId})`;

                const roleNames = staff.roles.map(getRoleName).join(", ") || "None";
                const adminBadge = staff.adminAccess ? " 🔑" : "";
                const langEmoji = LANG_NAMES[staff.language] || staff.language;

                embed.addFields({
                    name: `${userName}${adminBadge}`,
                    value: `**Language:** ${langEmoji}\n**Roles:** ${roleNames}\n**Added:** <t:${Math.floor(staff.addedAt.getTime() / 1000)}:R>`,
                    inline: false
                });
            }

            const components = [{
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 1,
                        custom_id: `staff-list_prev_${newPage}_${requesterId}`,
                        label: "◀ Previous",
                        disabled: newPage === 0
                    },
                    {
                        type: 2,
                        style: 1,
                        custom_id: `staff-list_next_${newPage}_${requesterId}`,
                        label: "Next ▶",
                        disabled: newPage === totalPages - 1
                    }
                ]
            }];

            await interaction.update({ embeds: [embed], components });
        } catch (error) {
            console.error("Staff List Pagination Error:", error);
            await interaction.reply({ content: "❌ An error occurred.", ephemeral: true }).catch(() => { });
        }
    }
};
