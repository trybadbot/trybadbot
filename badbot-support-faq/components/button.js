const supports = require('../config/languages.json');

module.exports = {
    //////////////////////////////////////////
    "additional-support": async ({ interaction, data }) => {
        let module = data.join("_");
        if (!module) {
            console.log("Module not found!", data);
            return interaction.reply({ content: 'An error occurred while fetching data (module not found)! Contact support to solve this problem.', ephemeral: true });
        }
        const member = await interaction.guild.members.fetch(interaction.user.id).catch(console.error);
        if (!member) {
            return interaction.reply({ content: 'An error occurred while fetching the member! Contact support to solve this problem.', ephemeral: true });
        }

        const components = [
            {
                type: 1,
                components: [{
                    type: 3,
                    custom_id: `support-lang_all_${module}`,
                    placeholder: 'Select your language...',
                    options: Object.keys(supports).map((s) => {
                        return {
                            label: supports[s].label,
                            value: s,
                            emoji: supports[s].emoji
                        }
                    })
                }]
            }
        ]

        return interaction.reply({
            components,
            ephemeral: true
        });
    },
    //////////////////////////////////////////
};