import { ComponentInteraction, ComponentInteractionSelectMenuData } from "eris";
import { GuildResult, MessageBuilderReactions } from "../../types/guild_result";
import { Editor } from "../../assets/Editor";

export async function handleButtonsReply(interaction: ComponentInteraction, result: GuildResult) {
  const messageBuilder = result.message_builder.find(
    message => message.messageId === interaction.message.id
  );
  if (!messageBuilder) return;
  const parseResponse = JSON.parse(messageBuilder.responses || "{}") as MessageBuilderReactions[];

  const findButtonReply = parseResponse.find(r => String(r.id) === interaction.data.custom_id.split(':')[2]);
  if (!findButtonReply) return;

  await interaction.reply?.({
    ...Editor(findButtonReply.response) as Object,
    flags: 64
  })
}

export async function handleSelectMenuReply(interaction: ComponentInteraction, result: GuildResult) {
  const messageBuilder = result.message_builder.find(
    message => message.messageId === interaction.message.id
  );
  if (!messageBuilder) return;
  const parseResponse = JSON.parse(messageBuilder.responses || "{}") as MessageBuilderReactions[];

  const findSelectReply = parseResponse.find(r => String(r.id) === interaction.data.custom_id.split(':')[2]);
  if (!findSelectReply) return;

  const data = interaction.data as ComponentInteractionSelectMenuData;
  const findReplyFromOptions = findSelectReply.options.find(o => String(o.id) === data.values[0]);
  if (!findReplyFromOptions) return;

  await interaction.reply?.({
    ...Editor(findReplyFromOptions.response) as Object,
    flags: 64
  })
}