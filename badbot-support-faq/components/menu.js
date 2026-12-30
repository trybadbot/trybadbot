const menu_data = require('../config/menu.json');
const { formatAnswer } = require("../utils/qaSupport");
const { numbers, roleTimeInHours } = require("../config/config.json");
const supports = require("../config/languages.json");
const TempRole = require("../schemas/TempRole");
const fs = require('fs');

module.exports = {
    //////////////////////////////////////////
    "support-menu": async ({ client, interaction }) => {
        const value = interaction.values[0];
        // console.log(value, menu_data[value]);
        const docsURL = "https://docs.probot.io/docs";
        const { path, isModule, label } = menu_data[value];
        // console.log(path);
        const components = [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 2,
                        custom_id: `additional-support_all_${value}`,
                        label: "Additional Support",
                    }]
            }
        ];
        if (path != false) {
            let url = `${docsURL}/${isModule ? 'modules' : 'getting-started'}/${path || value}`;
            components[0].components.push(
                {
                    type: 2,
                    style: 5,
                    url, label: `${label} Docs`,
                }
            )
        }
        let questions = '', options = [];
        try {
            require(`../config/qa/${value}.json`).forEach((q, i) => {
                let question = client.replaceBotName(q.question);
                questions += `${numbers[i]} ${question}\n`;
                options.push({ label: `${question}`, value: `${i}`, emoji: `${numbers[i]}` });
            });
        } catch (e) {
            console.log("File not found! Error: ", "Path: ", `../config/qa/${value}.json`);
            interaction.reply({ content: 'An error occurred while fetching the questions! Contact support to solve this problem.', ephemeral: true });
        }
        components.push({
            type: 1,
            components: [
                {
                    type: 3,
                    custom_id: `support-menu-question_all_${value}`,
                    options
                },
            ]

        })
        const embed = {
            title: `${label}`,
            description: `${questions}`,
            footer: {
                text: client.replaceBotName(`Can't find your question or issue?\nClick the Additional Support button below to get assistance from a {botName} staff member.`)
            }
        };
        try {
            await interaction.reply({ embeds: [embed], components, ephemeral: true });
        } catch (e) {
            console.log(e);
            interaction.reply({ content: 'An error occurred while sending the options! Contact support to solve this problem.', ephemeral: true });
        }
    },
    //////////////////////////////////////////
    "support-menu-question": async ({ client, interaction }) => {
        const [, , ...key] = interaction.customId.split('_');
        const index = interaction.values[0];
        // console.log(key, index);
        try {
            const answer = require(`../config/qa/${key.join("_")}.json`);
            const data = answer[index];
            data.replaceBotName = client.replaceBotName;
            const embed = formatAnswer(data);
            embed.footer = interaction.message.embeds[0].footer;
            interaction.reply({ embeds: [embed], components: [interaction.message.components[0]], ephemeral: true });
        } catch (e) {
            console.log(e);
            interaction.reply({ content: 'An error occurred while fetching the answer! Contact support to solve this problem.', ephemeral: true });
        }
    },
    //////////////////////////////////////////
    "support-lang": async ({ client, interaction, data }) => {
        await interaction.deferReply({ ephemeral: true });
        const value = interaction.values[0];
        const module = data.join("_");
        // console.log(value, data);
        const { emoji, text, supportText, supportChannelId, tempRoleId } = supports[value];
        const supportChannel = interaction.guild.channels.cache.get(supportChannelId);
        try {
            if (!supportChannel) {
                console.log("Support channel not found!", supportChannelId);
                return interaction.editReply({ content: 'An error occurred while fetching the support channel! Contact support to solve this problem.', ephemeral: true });
            }
            const tempRole = interaction.guild.roles.cache.get(tempRoleId);
            if (!tempRole) {
                console.log("Role not found!", tempRoleId);
                return interaction.editReply({ content: 'An error occurred while fetching the role! Contact support to solve this problem.', ephemeral: true });
            }
            const { label: module_name, emoji: module_emoji } = menu_data[module];
            const content = `${emoji} | ` + supportText
                .replace(/\(user\)/g, `<@${interaction.user.id}>`)
                .replace(/\(Module\)/g, `(**${module_name}** ${module_emoji})`);

            const member = await interaction.guild.members.fetch(interaction.user.id).catch(console.error);

            if (process.tempMembers.get(interaction.user.id)) {
                clearTimeout(process.tempMembers.get(interaction.user.id));
                const tempMemberData = database[interaction.user.id];
                if (tempMemberData && tempMemberData?.tempRoleId !== tempRoleId) {
                    await member.roles.remove(tempMemberData.tempRoleId).catch(console.error);
                }
            }
            if (!member.roles.cache.has(tempRoleId)) {
                await member.roles.add(tempRoleId).catch(console.error);
            }
            await supportChannel.send({ content }).catch(console.error);
        } catch (e) {
            console.log("Error while adding role to", interaction.user.id, e);
            interaction.editReply({ content: 'An error occurred while assign the role! Contact support to solve this problem.', ephemeral: true });
        }
    }
    //////////////////////////////////////////
}
