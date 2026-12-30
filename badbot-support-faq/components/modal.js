const { status_mention_role_id, status_channel_id, new_status_emoji, unresolved_emoji, resolved_emoji } = require('../config/status.json');

const INFO_MESSAGE = "_Any further updates will be added to this message._"

// A webhook can only edit its own messages, so the one created before the rebrand is kept in use.
const isStatusWebhook = (webhook) => ["BadBot Status", "ProBot Status"].some((name) => webhook.name.includes(name));

module.exports = {
    //////////////////////////////////////////
    "check-support": async ({ interaction, client }) => {
        const reason = interaction.components.map(i => i.components[0])[0].value;
        const [, , , infoIndex] = interaction.customId.split('_');
        if (!infoIndex) return interaction.update({ content: 'حدث خطأ غير متوقع.', components: [] });
        const info = client.config.supportChannels[parseInt(infoIndex)];
        await interaction.update({ content: `تم تأكيد وجودك.\السبب الحالي لعدم المساعدة: \`${reason}\``, components: [] });
        addSupportActive(interaction, { roleId: info.roleId, reason });
        console.log(reason);
    },
    //////////////////////////////////////////
    "status-post": async ({ client, interaction }) => {
        await interaction.deferUpdate();
        let channel = await client.channels.fetch(status_channel_id);
        if (!channel) return interaction.editReply({ content: "> I can't find the channel!", components: [] });
        let [title, message] = interaction.components.map(i => i.components[0]);
        console.log(title, message);
        let time = Math.floor(Date.now() / 1000);
        const content = `${status_mention_role_id ? `<@&${status_mention_role_id}>\n` : ''} ${new_status_emoji} **${title.value}** - ${message.value} [<t:${time}:R>]\n\n${INFO_MESSAGE}`;
        const embed = {
            description: content,
            color: 0xFFA500
        };
        let webhook = await channel.fetchWebhooks();
        webhook = webhook.find(isStatusWebhook);
        if (!webhook) {
            webhook = await channel.createWebhook({
                name: 'BadBot Status',
                avatar: 'https://cdn.discordapp.com/avatars/1246047695341092896/316c5d954ec0963a6d99a84e5a78ee85.png?size=1024',
                reason: 'For Status Update'
            });
        }
        const msg = await webhook.send({ content });
        const sButtons = interaction.message.components;
        console.log(sButtons[0].components[0])
        sButtons[0].components[0].data.disabled = true;
        sButtons[0].components[1].data.disabled = false;
        sButtons[0].components[2].data.disabled = false;

        const authorsEmbed = {
            description: `<t:${time}:R> - **${interaction.user.tag}** has posted the status. (<@!${interaction.user.id}>)`,
            color: 0xFFA500
        };
        await interaction.editReply({ content: `${msg.url} ${msg.id}`, embeds: [embed, authorsEmbed], components: sButtons });
    },
    //////////////////////////////////////////
    "status-add": async ({ client, interaction }) => {
        let channel = await client.channels.fetch(status_channel_id);
        if (!channel) return interaction.update({ content: "> I can't find the channel!", components: [] });
        let time = Math.floor(Date.now() / 1000);
        let [title, message] = interaction.components.map(i => i.components[0]);
        const id = interaction.message.content.split(' ')[1];
        const embed = interaction.message.embeds[0];
        const authorsEmbed = interaction.message.embeds[1];
        embed.data.description = `${embed.data.description.split('\n\n_')[0]}\n\n${unresolved_emoji} **${title.value}** - ${message.value} [<t:${time}:R>]\n\n${INFO_MESSAGE}`;
        authorsEmbed.data.description += `\n<t:${time}:R> - **${interaction.user.tag}** has added an update message. (<@!${interaction.user.id}>)`;
        console.log(id, embed, authorsEmbed);
        let webhook = await channel.fetchWebhooks();
        webhook = webhook.find(isStatusWebhook);
        if (!webhook) return interaction.reply({ content: "> Webhook not found!", ephemeral: true });
        try {
            await webhook.editMessage(id, {
                content: embed.data.description
            });
            await interaction.update({ embeds: [embed, authorsEmbed] });
        } catch (e) {
            console.log(e.stack);
            interaction.reply({ content: "> An error occurred while webhook trying to edit the message.", ephemeral: true });
        }
    },
    //////////////////////////////////////////
    "status-resolve": async ({ client, interaction }) => {
        let channel = await client.channels.fetch(status_channel_id);
        if (!channel) return interaction.update({ content: "> I can't find the channel!", components: [] });
        let time = Math.floor(Date.now() / 1000);
        let [title, message] = interaction.components.map(i => i.components[0]);
        const id = interaction.message.content.split(' ')[1];
        const embed = interaction.message.embeds[0];
        const authorsEmbed = interaction.message.embeds[1];
        embed.data.description = `${embed.data.description.split('\n\n_')[0]}\n\n${resolved_emoji} **${title.value}** - ${message.value} [<t:${time}:R>]\n\n${INFO_MESSAGE}`;
        embed.data.color = 0x76e1ff;
        // TODO: replace the emoji in the title with the resolved emoji.
        authorsEmbed.data.description += `\n<t:${time}:R> - **${interaction.user.tag}** has resolved the issue. (<@!${interaction.user.id}>)`;
        authorsEmbed.data.color = 0x76e1ff;
        console.log(id, embed, authorsEmbed);
        let webhook = await channel.fetchWebhooks();
        webhook = webhook.find(isStatusWebhook);
        if (!webhook) return interaction.reply({ content: "> Webhook not found!", ephemeral: true });
        const sButtons = interaction.message.components;
        console.log(sButtons[0].components[0])
        sButtons[0].components[0].data.disabled = false;
        sButtons[0].components[1].data.disabled = true;
        sButtons[0].components[2].data.disabled = true;
        try {
            await webhook.editMessage(id, { content: embed.data.description });
            await interaction.update({ embeds: [embed, authorsEmbed], components: sButtons });
        } catch (e) {
            console.log(e.stack);
            interaction.reply({ content: "> An error occurred while webhook trying to edit the message.", ephemeral: true });
        }

    },
    //////////////////////////////////////////
}
