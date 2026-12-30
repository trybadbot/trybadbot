const Staff = require("../../schemas/Staff");
const { staffRoles, languageNames: LANG_NAMES } = require("../../config/config.json");

module.exports = {
    name: "promote",
    async execute({ client, message, args, Discord }) {
        // Permission Check
        if (!message.guild) {
            return message.reply("❌ This command can only be used in a server.");
        }

        // Ensure member roles are cached
        await message.guild.members.fetch(message.author.id).catch(() => null);

        const canManageAll = Boolean(message.member?.roles?.cache?.has(staffRoles["Executive director"]));
        const canManageBasic = Boolean(message.member?.roles?.cache?.has(staffRoles["Operations Lead"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Overseer"]));

        if (!canManageAll && !canManageBasic) {
            return message.reply("❌ You don't have permission to use this command.");
        }

        // Get target user (mention or ID)
        let targetUser = message.mentions.users.first();
        if (!targetUser && args[0]) {
            targetUser = await client.users.fetch(args[0]).catch(() => null);
        }

        if (!targetUser) {
            return message.reply("❌ Please mention a user or provide a user ID. Example: `$promote @user` or `$promote 123456789`");
        }

        const member = await message.guild.members.fetch(targetUser.id).catch(() => null);
        if (!member) {
            return message.reply("❌ User not found in this server.");
        }

        // Build role options (restricted based on permissions)
        const roleOptions = [];
        const restrictedRoles = ["Overseer", "Operations Lead", "Executive director"];

        for (const [roleName, roleId] of Object.entries(staffRoles)) {
            // Only Executive director can assign restricted roles
            if (restrictedRoles.includes(roleName) && !canManageAll) continue;

            roleOptions.push({
                label: roleName,
                value: roleId,
                description: `Assign ${roleName} role`
            });
        }

        // Add Admin Commands option
        roleOptions.push({
            label: "Admin Commands Access",
            value: "ADMIN_ACCESS",
            description: "Grant access to admin commands (Auto-Role)"
        });

        const embed = new Discord.EmbedBuilder()
            .setColor("Green")
            .setTitle("🎖️ Promote Staff Member")
            .setDescription(`Select roles to assign to **${targetUser.globalName || targetUser.username}**\n\nYou can select multiple roles.\nAfter selecting roles, you'll choose their language(s).`)
            .setFooter({ text: `Requested by ${message.author.tag}` })
            .setTimestamp();

        const components = [
            {
                type: 1,
                components: [
                    {
                        type: 3,
                        custom_id: `promote-roles_${targetUser.id}_${message.author.id}`,
                        placeholder: "Select roles...",
                        min_values: 1,
                        max_values: roleOptions.length,
                        options: roleOptions
                    }
                ]
            },
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 4, // Danger (red)
                        custom_id: `promote-cancel_${targetUser.id}_${message.author.id}`,
                        label: "Cancel",
                        emoji: { name: "❌" }
                    }
                ]
            }
        ];

        await message.reply({ embeds: [embed], components });
    }
};
