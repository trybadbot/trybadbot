module.exports = {
    name: "setup-status",
    async execute({ client, message, args, Discord }) {
        const components = [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 2,
                        label: "Create Status Update",
                        custom_id: "status-post_all"
                    },
                    {
                        type: 2,
                        style: 2,
                        label: "Add Status Message",
                        custom_id: "status-add_all",
                        disabled: true
                    },
                    {
                        type: 2,
                        style: 3,
                        label: "Mark as Resolved",
                        custom_id: "status-resolve_all",
                        disabled: true
                    }
                ]
            }
        ];

        await message.channel.send({ components });
        return message.delete().catch(() => null);
    }
}