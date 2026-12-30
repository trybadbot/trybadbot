module.exports = {
    name: "qa",
    async execute({ client, message }) {
        const menu_data = require('../../config/menu.json');
        const menu_options = Object.keys(menu_data);
        const [baseURL, docsURL, botName] = [
            "https://probot.io",
            "https://docs.probot.io/docs",
            "BadBot"
        ];
        /////////////////////////////////////////////
        const links = [
            {
                "label": "Invite {botName}",
                "url": `${baseURL}/invite`
            },
            {
                "label": "{botName} Dashboard",
                "url": `${baseURL}/dashboard`
            },
            {
                "label": "Commands List",
                "url": `${baseURL}/commands`
            },
            {
                "label": "{botName} Docs",
                "url": `${docsURL}`
            },
            {
                "label": "Upgrade to Premium! <:upgrade:1303011289211211826>",
                "url": `${baseURL}`
            },
        ];
        /////////////////////////////////////////////
        const menu_1 = [], menu_2 = [], menu_3 = [];
        menu_options.forEach(option => {
            const charCode = option.charCodeAt(0);
            if (!menu_data[option].isModule) menu_3.push(option);
            else if (charCode >= 97 && charCode <= 109) menu_1.push(option);
            else if (charCode > 109 && charCode <= 122) menu_2.push(option);
        });
        menu_1.sort(); menu_2.sort();
        /////////////////////////////////////////////
        // console.log(menu_1, menu_2, menu_3);
        /////////////////////////////////////////////
        const embed = {
            title: `Welcome to ${botName} Support!`,
            color: 0x006eff,
            fields: [
                {
                    name: ":link: Links:",
                    value: links.map(link => `**[${client.replaceBotName(link.label)}](${link.url})**`).join("\n")
                },
                {
                    name: "Need Assistance?",
                    value: `Please select the relevant module or option below for which you require assistance.`
                }
            ]
        };
        /////////////////////////////////////////////
        const components = [
            {
                type: 1,
                components: [
                    {
                        type: 3,
                        custom_id: 'support-menu_all_1',
                        placeholder: "Select a module(A-M)",
                        options: menu_1.map((option) => {
                            return {
                                "label": menu_data[option].label,
                                "value": option,
                                "emoji": menu_data[option].emoji
                            }
                        })
                    },
                ]
            },
            {
                type: 1,
                components: [
                    {
                        type: 3,
                        custom_id: 'support-menu_all_2',
                        placeholder: "Select a module(N-Z)",
                        options: menu_2.map((option) => {
                            return {
                                "label": menu_data[option].label,
                                "value": option,
                                "emoji": menu_data[option].emoji
                            }
                        })
                    },
                ]
            },
            {
                type: 1,
                components: [
                    {
                        type: 3,
                        custom_id: 'support-menu_all_3',
                        placeholder: "Select an option",
                        options: menu_3.map((option) => {
                            return {
                                "label": menu_data[option].label,
                                "value": option,
                                "emoji": menu_data[option].emoji
                            }
                        })
                    },
                ]
            },
        ];
        /////////////////////////////////////////////
        return message.channel.send({ embeds: [embed], components })
        /////////////////////////////////////////////
    }
}
