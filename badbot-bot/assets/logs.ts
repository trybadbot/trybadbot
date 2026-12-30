import { Guild, TextChannel } from 'eris';
import bot from '../base/bot';
import Logger from '@ayanaware/logger';

const logger = Logger.get();
let deletedChannels: string[] = [];

const EMBED_LIMITS = {
	TOTAL: 6000,
	TITLE: 256,
	DESCRIPTION: 4096,
	FIELD_NAME: 256,
	FIELD_VALUE: 1024,
	FOOTER_TEXT: 2048,
	AUTHOR_NAME: 256,
	FIELD_COUNT: 25
};

export default async function logs(
	id: string,
	object: any,
	result: any,
	guild: Guild,
	queued: boolean = false
) {
	if (typeof result.modules.logs != "undefined" && result.modules.logs === false) return;
	if (!result.logs2 || !result.logs2[id] || !result.logs2[id].enabled) return;

	const log = result.logs2[id];
	const myDate = new Date();

	if (guild.channels.has(log.channel) && !deletedChannels.includes(log.channel)) {
		const channel = guild.channels.get(log.channel) as TextChannel;

		if (global.botnumber !== 1) {
			logger.info(
				`[LOGS - ${id}] QUEUE: ${String(queued)} => GUILD: ${guild.id} => OWNER: ${guild.ownerID} => CHANNEL: ${channel.name} => ${object.description}`
			);
		}

		if (
			channel &&
			channel.permissionsOf(bot.user.id).has("sendMessages") &&
			channel.permissionsOf(bot.user.id).has("embedLinks")
		) {
			if (object.fields && Array.isArray(object.fields)) {
				object.fields = object.fields
					.filter(
						(f: any) =>
							f &&
							f.name &&
							f.value &&
							String(f.value).trim() !== ""
					)
					.slice(0, EMBED_LIMITS.FIELD_COUNT); // Max 25 field
			}

			if (object.title && object.title.length > EMBED_LIMITS.TITLE)
				object.title = object.title.slice(0, EMBED_LIMITS.TITLE - 3) + "...";

			if (object.description && object.description.length > EMBED_LIMITS.DESCRIPTION)
				object.description = object.description.slice(0, EMBED_LIMITS.DESCRIPTION - 3) + "...";

			if (object.footer?.text && object.footer.text.length > EMBED_LIMITS.FOOTER_TEXT)
				object.footer.text = object.footer.text.slice(0, EMBED_LIMITS.FOOTER_TEXT - 3) + "...";

			if (object.author?.name && object.author.name.length > EMBED_LIMITS.AUTHOR_NAME)
				object.author.name = object.author.name.slice(0, EMBED_LIMITS.AUTHOR_NAME - 3) + "...";

			if (object.fields && Array.isArray(object.fields)) {
				object.fields = object.fields.map((f: any) => ({
					name: f.name.length > EMBED_LIMITS.FIELD_NAME ? f.name.slice(0, EMBED_LIMITS.FIELD_NAME - 3) + "..." : f.name,
					value: f.value.length > EMBED_LIMITS.FIELD_VALUE ? f.value.slice(0, EMBED_LIMITS.FIELD_VALUE - 3) + "..." : f.value,
					inline: f.inline ?? false
				}));
			}

			const totalLength = calculateEmbedLength(object);
			if (totalLength > EMBED_LIMITS.TOTAL) {
				logger.warn(
					`Embed length exceeded ${totalLength} chars (limit: ${EMBED_LIMITS.TOTAL}). Truncating description.`
				);
				if (object.description)
					object.description = object.description.slice(0, 4000) + "...";
			}

			const msgEmbed = {
				author: {
					name: guild.name,
					icon_url: guild.iconURL
				},
				footer: {
					text: guild.name
				},
				timestamp: myDate.toISOString(),
				color: (log.color && parseInt(log.color.replace("#", ""), 16)) || 0x2f3136,
				...object
			};

			try {
				await channel.createMessage({ embeds: [msgEmbed] });
				logger.info("DISCORD LOG MESSAGE SENT SUCCESSFULLY");
			} catch (error: any) {
				if (error.code === 429) {
					logger.warn("⚠️ 429 Rate limited while sending log.");
					logger.warn(error.message);
				} else if (error.code === 50035) {
					logger.error("❌ Embed validation failed (Invalid Form Body)");
					logger.error(JSON.stringify(msgEmbed, null, 2));
				} else {
					logger.error("❌ Error while sending log message:");
					logger.error(error);
				}
			}
		}
	}
}

function calculateEmbedLength(embed: any): number {
	let length = 0;
	if (embed.title) length += embed.title.length;
	if (embed.description) length += embed.description.length;
	if (embed.footer?.text) length += embed.footer.text.length;
	if (embed.author?.name) length += embed.author.name.length;
	if (embed.fields && Array.isArray(embed.fields)) {
		for (const field of embed.fields) {
			length += (field.name?.length || 0) + (field.value?.length || 0);
		}
	}
	return length;
}
