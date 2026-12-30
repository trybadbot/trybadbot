import { CommandInteraction, Member, Message, Role, TextChannel } from 'eris';
import checkAllow from '../../assets/command_allow';
import bot from '../../base/bot';
import interactions from '../../assets/interactions';
import disableSpams from '../../assets/spam_protection';

const clear = async (interaction: CommandInteraction<TextChannel>, result: any, __: any) => {
  if (!checkAllow(interaction, result, 'manageMessages', 'clear', result.moderation.roles, 'mod')) return;

  if (!interaction.channel.permissionsOf(bot.user.id).has('manageMessages')) {
    return interaction.reply?.({
      content: __('clear_cant_description'),
      flags: 64,
    });
  }

  if (disableSpams(interaction.member?.id+ "clear", 10, interaction, __, result)) return;

  let waitMsg = 'Deleting messages ...';
  const clearReply = await interaction.reply?.({
    content: waitMsg,
  });

  interface argsOptions {
    number_of_messages?: number;
    filter_by_user?: Member | undefined;
    filter_by_role?: Role | undefined;
    filter_by_bots?: boolean;
  }

  // Options values
  const args: argsOptions = interactions.args(interaction);
  const messageCount = args.number_of_messages;
  const userMessages = args?.filter_by_user;
  const roleMessages = args?.filter_by_role;
  const botsMessages = args?.filter_by_bots;

  // only 500 messages for public bot
  let limit = messageCount;
  if (global.botnumber === 1 && limit! > 500) limit = 500;

  const filter = (filterMsg: any) => {
    if (userMessages && filterMsg.author.id === userMessages.id) return true;
    if (roleMessages && filterMsg.member?.roles.some((role: string) => role === roleMessages.id)) return true;
    if (botsMessages && filterMsg.author.bot) return true;
    if (!userMessages && !roleMessages && !botsMessages) return filterMsg.content !== waitMsg;
    return false;
  };

  const deleteOptions = { limit: limit! + 1, reason: '/clear command', filter };

  const deletedMessages = await interaction.channel.purge(deleteOptions);
  // @ts-ignore
  await clearReply
    .edit({
      content: `\`\`\`js\n${
        deletedMessages === 1 ? __('clear_message_has', deletedMessages) : __('clear_messages_have', deletedMessages)
      }\`\`\``,
    })
    .then((newMsg: Message) => {
      setTimeout(() => newMsg.delete(), 2500);
    });
};
export default clear;
module.exports = clear;