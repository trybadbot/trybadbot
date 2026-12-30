import { Message } from 'eris';
import { BadbotInteractionCommand } from '../../base/bot';
import databaseService from '../../services/database';

export default async function titleCommand(msg: Message | BadbotInteractionCommand, __: any) {
	if (msg.args[0] !== `${msg.prefix}title`) return;

	const title = msg.args.slice(1).join(' ').trim();
	if (title.length > 140) return msg.reply?.(__('title_long')).catch(console.warn);

	msg.addReaction('✅');
	return await databaseService.users.update(
		{ id: msg.author.id },
		{ description: title || null }
	);
};
