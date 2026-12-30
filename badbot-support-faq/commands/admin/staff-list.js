const Staff = require("../../schemas/Staff");
const { staffRoles, languageNames: LANG_NAMES, roleHierarchy: ROLE_HIERARCHY } = require("../../config/config.json");

module.exports = {
    name: "staff-list",
    async execute({ client, message, args, Discord }) {
        // Permission Check
        if (!message.guild) {
            return message.reply("❌ This command can only be used in a server.");
        }

        // Ensure member roles are cached
        await message.guild.members.fetch(message.author.id).catch(() => null);

        // Check if user has any staff role
        const staffRoleIds = Object.values(staffRoles);
        const hasStaffRole = message.member.roles.cache.some(role => staffRoleIds.includes(role.id));

        if (!hasStaffRole) {
            return message.reply("❌ This command is only available to staff members.");
        }

        try {
            // Get language filter from args (ar, en, tr, es, pt, ku, fr, int/international)
            let languageFilter = args[0] ? args[0].toLowerCase() : null;
            if (languageFilter === "int") languageFilter = "international";

            const query = languageFilter ? { language: languageFilter } : {};
            let staffMembers = await Staff.find(query);

            if (staffMembers.length === 0) {
                const filterText = languageFilter ? ` (${LANG_NAMES[languageFilter] || languageFilter})` : "";
                return message.reply(`📋 No staff members found${filterText}.`);
            }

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

            // Pagination setup
            const pageSize = 10;
            const totalPages = Math.ceil(staffMembers.length / pageSize);
            let currentPage = 0;

            const generateEmbed = async (page) => {
                const start = page * pageSize;
                const end = start + pageSize;
                const pageMembers = staffMembers.slice(start, end);

                const filterText = languageFilter ? ` (${LANG_NAMES[languageFilter]})` : "";
                const embed = new Discord.EmbedBuilder()
                    .setColor("Blue")
                    .setTitle(`📋 Staff Member List${filterText}`)
                    .setDescription(`Total Staff Members: **${staffMembers.length}**`)
                    .setFooter({ text: `Page ${page + 1}/${totalPages}` })
                    .setTimestamp();

                for (const staff of pageMembers) {
                    let displayName = `Unknown User (${staff.userId})`;
                    try {
                        const member = await message.guild.members.fetch(staff.userId).catch(() => null);
                        if (member) {
                            displayName = member.displayName;
                        } else {
                            const user = await client.users.fetch(staff.userId).catch(() => null);
                            if (user) {
                                displayName = user.globalName || user.username;
                            }
                        }
                    } catch (e) { }

                    const roleNames = staff.roles.map(getRoleName).join(", ") || "None";
                    const adminBadge = staff.adminAccess ? " 🔑" : "";

                    // Handle language array and extract emojis
                    const langs = Array.isArray(staff.language) ? staff.language : [staff.language];
                    const langEmojis = langs.map(l => {
                        const name = LANG_NAMES[l];
                        return name ? (name.split(' ')[1] || name) : l;
                    }).join(" ");

                    embed.addFields({
                        name: `${displayName}${adminBadge}`,
                        value: `**Language:** ${langEmojis}\n**Roles:** ${roleNames}\n**Added:** <t:${Math.floor(staff.addedAt.getTime() / 1000)}:R>`,
                        inline: false
                    });
                }

                return embed;
            };

            const embed = await generateEmbed(currentPage);

            // Add pagination buttons if needed
            const components = [];
            if (totalPages > 1) {
                components.push({
                    type: 1,
                    components: [
                        {
                            type: 2,
                            style: 1,
                            custom_id: `staff-list_prev_${currentPage}_${message.author.id}`,
                            label: "◀ Previous",
                            disabled: currentPage === 0
                        },
                        {
                            type: 2,
                            style: 1,
                            custom_id: `staff-list_next_${currentPage}_${message.author.id}`,
                            label: "Next ▶",
                            disabled: currentPage === totalPages - 1
                        }
                    ]
                });
            }

            await message.reply({ embeds: [embed], components });
        } catch (error) {
            console.error("Staff List Error:", error);
            await message.reply("❌ An error occurred while fetching the staff list.");
        }
    }
};
