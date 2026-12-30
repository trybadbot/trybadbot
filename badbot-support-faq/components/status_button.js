// 11:21 (4)
module.exports = {
    ////////////////////////////////
    "status-post": async ({ client, interaction }) => {
        try {
            let modalContent = {
                "title": "Create Status Update",
                "custom_id": "status-post_all",
                "components": [
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `title`,
                                "label": `Status Title`,
                                "placeholder": "e.g. Major Outage, Scheduled Maintenance",
                                "required": true,
                                "style": 1
                            }
                        ]
                    },
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `message`,
                                "label": `Status Message`,
                                "placeholder": "e.g. We are experiencing issues with our servers.",
                                "style": 2,
                                "required": true
                            }
                        ]
                    },
                ]
            };
            return await interaction.showModal(modalContent);

        } catch (e) {
            console.log(e.stack);
        }
    },
    ////////////////////////////////
    "status-add": async ({ client, interaction }) => {
        try {
            let modalContent = {
                "title": "Addition Status Message",
                "custom_id": "status-add_all",
                "components": [
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `title`,
                                "label": `Status Title`,
                                "value": `Update`,
                                "style": 1
                            }
                        ]
                    },
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `message`,
                                "label": `Additional Message`,
                                "placeholder": "e.g. We are experiencing issues with our servers.",
                                "style": 2,
                                "required": true
                            }
                        ]
                    },
                ]
            };
            return await interaction.showModal(modalContent);

        } catch (e) {
            console.log(e.stack);
        }
    },
    ////////////////////////////////
    "status-resolve": async ({ client, interaction }) => {
        try {
            let modalContent = {
                "title": "Resolved Status Message",
                "custom_id": "status-resolve_all",
                "components": [
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `title`,
                                "label": `Status Title`,
                                "value": `Resolved`,
                                "required": true,
                                "style": 1
                            }
                        ]
                    },
                    {
                        "type": 1,
                        "components": [
                            {
                                "type": 4,
                                "custom_id": `message`,
                                "label": `Final Message`,
                                "placeholder": "e.g. All services are back online, we apologize for the inconvenience.",
                                "style": 2,
                                "required": true
                            }
                        ]
                    },
                ]
            };
            return await interaction.showModal(modalContent);

        } catch (e) {
            console.log(e.stack);
        }
    },
    ////////////////////////////////
}
