import { GuildResult } from './../../types/guild_result';
import Eris, { ComponentInteraction, ComponentInteractionSelectMenuData, Role } from 'eris';
import bot from "../../base/bot";
import { canGive } from "../../assets/functions";
import { splitArray } from '../../assets/utils';
import Logger from '@ayanaware/logger';
const cache = require("../../base/cache");
const limiter = require("../../base/limiter");

const logger = Logger.get();

async function pastRoleLimits(message: any, member: Eris.Member, reactionRole: any, relevantReaction: any) {
  // Filter to keep only those reactions which the user has all those roles.
  const relevantReactions = reactionRole.reactions.filter((reaction: any) =>
    reaction.roles.every((id: string) => member.roles.includes(id))
  );

  // User has not met the limit
  if (!reactionRole.roles_limit || relevantReactions.length < reactionRole.roles_limit) return false;

  // Alert the user they have reached the max
  logger.info(`[DM] [REACTION ROLES] Sending DM message ${member.id} GUILD ${member.guild.id} You are not allowed to take more than ${reactionRole.roles_limit} role/reaction.`);

  try {
    const dm = await member.user.getDMChannel();
  await dm.createMessage({
    content: `You are not allowed to take more than ${reactionRole.roles_limit} role/reaction.`,
    components: [{type: 1, components: [
      {
        type: 2,
        label: `Sent from server: ${member.guild.name}`,
        style: 2,
        disabled: true,
        custom_id: "reaction_dm"
      }
    ]}]
  })
  } catch (_err) {
    
  }

  // Removethe reaction
  // check if we have perms to remove a reaction
  const permissions = message.channel.permissionsOf(bot.user.id);
  if (
    ["readMessageHistory", "manageMessages", "readMessages"].every((p) =>
      permissions.has(p)
    )
  )
    bot
      .removeMessageReaction(
          message.channel.id,
          message.id,
          relevantReaction.emoji.custom ? `${relevantReaction.emoji.name}:${relevantReaction.emoji.id}` : relevantReaction.emoji.native,
          member.id)
      .catch(logger.info);

  return true;
}

async function pastRoleSelect(interaction: any, reactionRole: any, selectOptions: any, member: Eris.Member) {
  const select = reactionRole.reactions.find((s: any) => s.type === 3 && s.options);
  if(!select) return false;

  const rateLimitedRoles = [];
  
  if(reactionRole.type === "toggle") {
    interaction.data.values.forEach((s: any) => s.split(",").forEach((id: any) => rateLimitedRoles.push(id)));
  } else {
    selectOptions.forEach((s: any) => s.value?.split(",").forEach((id: any) => (member.roles.includes(id) || interaction.data.values.some((v: string) => v.includes(id))) && rateLimitedRoles.push(id)));
  }


  if (!reactionRole.roles_limit || rateLimitedRoles.length <= reactionRole.roles_limit) return false;

    interaction.reply({
      content: `You are not allowed to take more than ${reactionRole.roles_limit} role/reaction.`,
      flags: 64
    }).catch(logger.info)
  return true;
}

async function pastRoleButton(interaction: any, member: Eris.Member, reactionRole: any, findButtonByCustomId: any) {

  const roles = [];
  for (const r of reactionRole.reactions.filter((reaction: any) => reaction.type === 2 && reaction.roles.length)) {
    roles.push(...r.roles.filter((id: any) => {
      if(reactionRole.type === "toggle" && findButtonByCustomId.roles.includes(id) && member.roles.includes(id)) return false;
      return member.roles.includes(id);
    }))
  }
    if (!reactionRole.roles_limit || roles.length < reactionRole.roles_limit) return false;

    interaction.reply({
      content: `You are not allowed to take more than ${reactionRole.roles_limit} role/reaction.`,
      flags: 64
    }).catch(logger.info)
  return true;
  
}

export default async function handleReactionRole(
  message: any,
  emoji: any,
  memberID: string,
  result: GuildResult,
  __: any,
  type: string
) {
  if (
    typeof result.modules.reaction_roles != "undefined" &&
    result.modules.reaction_roles === false
  )
    return;
  if (!result.reaction_roles || !Array.isArray(result.reaction_roles)) return;

  if (!message.channel.guild.me || !message.channel.guild.me.permissions.has(`manageRoles`)) return;

  const reactionRole = result.reaction_roles.find(
    (r) => r.message_id === message.id
  );
  if (!reactionRole) return;
  // r.emoji.native with emoji.name is default emojis
  const relevantReaction = reactionRole.reactions.find(
    (r: any) => r.emoji?.native === emoji.name || r.emoji.id === emoji.id
  );
  if (!relevantReaction) return;

  // REACTION REMOVE event only gives member id
  const member: Eris.Member = await message.channel.guild.getMember(memberID);
  if (!member) return;
  if (member.bot) return; // fuck off bots

  const action = ["take", "give"].includes(reactionRole.type)
      ? reactionRole.type
      : type;
  if(type === "take" && action === "give") return; // prevent infinite loop
  if (action === "give" && (await pastRoleLimits(message, member, reactionRole, relevantReaction))) return;

    const added = [];
    const removed = [];

  for (const roleID of relevantReaction.roles) {
    const role: Role = message.channel.guild.roles.get(roleID);
    if (!role || !canGive(role)) continue;

    try {
      cache.roleChanges.set(`${member.id}-${roleID}`, {
        user: member.user,
        reason: `${
          action === "give" ? "Added" : "Removed"
        } roles using reaction role.`,
      });
      if (action === "give" && !member.roles.includes(roleID)) {
        await limiter.roleChange.key(member.guild.id).schedule({expiration: 120 * 1000},() => member.addRole(roleID, `Added role using reaction role.`));
        added.push(role.name)
      } else if (reactionRole.type !== "give" && member.roles.includes(roleID)) {
        logger.info("[REACTION ROLES] remove role to ", `${member.guild.id}/${member.id}`);
        await limiter.roleChange.key(member.guild.id).schedule({expiration: 120 * 1000},() => member.removeRole(roleID, `Removed roles using reaction role.`));
        removed.push(role.name);
      }
    } catch (e) {
      console.warn("reaction role", e);
    }
  }

  // send a dm with added / removed roles

  if(reactionRole.notification?.enabled ?? true) {
    const dm = await member.user.getDMChannel();
    dm.createMessage({
      content: added.length ? reactionRole.notification?.give_message?.replace("{0}", added.join(", ")) ||
      `:white_check_mark: Added **${added.join(", ")}**` : 
      removed.length ? reactionRole.notification?.take_message?.replace("{0}", removed.join(", ")) ||
       `:x: Removed **${removed.join(", ")}**` 
       : reactionRole.notification?.no_changes_message 
       || ':x: There have been no changes in roles.',
      components: [{type: 1, components: [
        {
          type: 2,
          label: `Sent from server: ${member.guild.name}`,
          style: 2,
          disabled: true,
          custom_id: "reaction_dm"
        }
      ]}]
    })
  }

};

export async function rrPub(data: any) {
  try {
    for (var d of data.data.filter((d: any) => d.channel_id && d.message_id && bot.guilds.get(data.guild_id)?.channels.has(d.channel_id))) {
      // handle reaction roles
      if(d.action_type === 2) {
        setupButtons(d);
      } else if (d.action_type === 3) {
        setupSelects(d);
      } else {
        setupReactions(d);
      }
            
    }

  } catch (err) {
	logger.error("rr error");
	logger.error(err);
  }
};

async function setupReactions(d: any) {
  for (var e of d.reactions.filter((e: any) => e.emoji)) {

    bot.addMessageReaction(
      d.channel_id,
      d.message_id,
      e.emoji.custom  ? `${e.emoji.name}:${e.emoji.id}` :  e.emoji.native
    );


    const message = await bot.getMessage(d.channel_id, d.message_id);
    if (!message) return;
    if (message.author.id !== bot.user.id) return;

    message.edit({
      components: []
    })

  }
}
 async function setupButtons(d: any){
  try {
    const editComponent =  d.reactions?.filter((r: any) => r.type === 2).map((obj: any) => ({
      ...obj,
      label: obj.label?.substring(0, 80),
      custom_id: obj.id ? `rr:btn:${obj.id}` : null,
      emoji: obj.emoji ? (obj.emoji.custom ? { name: obj.emoji.name, id: obj.emoji.id } : { name: obj.emoji.native, id: null }) : null
    })) || [];

    // row contains 5 buttons so if we add 5 rows, 5 * 5 = 25 buttons in each message
    let components = splitArray(editComponent, 5);

    // id received from website original payload is removed
    components = components.map(innerArray => 
      innerArray.map((element: any) => {
        const { id, ...remainingProperties } = element;
        return remainingProperties;
      })
    );

    const addRow = components.map(key => ({
      type: 1,
      components: key
    }))

    const message = await bot.getMessage(d.channel_id, d.message_id) as Eris.Message<Eris.TextChannel>;
    if (!message) return;
    if (message.author.id !== bot.user.id) return logger.info(`[Reaction Role] GUILD: ${message.channel.guild.name} (${message.channel.guild.id}) message sent by another user.`);

    message.edit({
      // @ts-ignore
      components: addRow.length ? addRow : []
    }).catch(console.error)
    
    
  } catch (err) {
	logger.error("BUTTONS PUB HANDLE");
	logger.error(err);
  }
}

async function setupSelects(d: any) {
  try {
      let components = d.reactions.filter((r: any) => r.type === 3);
      for (let i = 0; i < components.length; i++) {
        for (let o = 0; o < components[i].options.length; o++) {
            let option = components[i].options[o];
            components[i].options[o].emoji = option.emoji ? (option.emoji.custom ? { name: option.emoji.name, id: option.emoji.id } : { name: option.emoji.native, id: null }) : null,
            components[i].options[o].value = option.value ?? null,
            components[i].options[o].label = option.label?.substring(0, 100),
            components[i].options[o].description = option.description?.substring(0, 100)
        }
        components[i].custom_id = components[i].id ? `rr:select:${components[i].id}` : null,
        components[i].max_values = components[i].options.length;
        components[i].min_values = 0;
        // set by Discord
        components[i].id = undefined;
      }
    const message = await bot.getMessage(d.channel_id, d.message_id) as Eris.Message<Eris.TextChannel>;

    if (!message) return;
    if (message.author.id !== bot.user.id) return logger.info(`[Reaction Role] GUILD: ${message.channel.guild.name} (${message.channel.guild.id}) message sent by another user.`);
    
    message.edit({
      components: components.length ? [{
        type: 1,
        components
      }] : []
    }).catch(logger.info)
        
  } catch (err) {
	logger.error("BUTTONS PUB HANDLE");
	logger.error(err);
  }
}

export async function handleSelectMenu(__: any, interaction: ComponentInteraction, message: any, member: Eris.Member, result: GuildResult){
  // idk if this is possible but off bots
  if (member.bot) return;

  // check if reaction role module is enabled
  if (
    typeof result.modules.reaction_roles !== 'undefined' &&
    result.modules.reaction_roles === false
  ) {
    return interaction.reply?.({
      content: __("rr_module_disabled"),
      flags: 64
    })
  }

  if (!result.reaction_roles || !Array.isArray(result.reaction_roles)) return;

  if (!message.channel.guild.me || !message.channel.guild.me.permissions.has('manageRoles')) {
    return interaction.reply?.({
      content: __("rr_button_cant_role"),
      flags: 64
    });
  }

  // Find button that attached to the message.
  const reactionRoleButton = result.reaction_roles.find((button) => button.message_id === message.id);
  if (!reactionRoleButton) return;

  // defer the interaction to allow interaction for 15 seconds to respond
  // check if notification is enabled, then we defer "loading message" else deferUpdate
  if (reactionRoleButton.notification?.enabled) {
    await interaction.defer(64);
  } else {
    await interaction.deferUpdate();
  }

  const findButtonByCustomId = reactionRoleButton.reactions.find((r: any) => r.id === interaction.data.custom_id.split(':')[2]);
  if (!findButtonByCustomId) return;

  const action = reactionRoleButton.type === "toggle" ? "give" : reactionRoleButton.type;

  if (await pastRoleSelect(interaction, reactionRoleButton, findButtonByCustomId.options, member)) return;
  const added = [];
  const removed = [];
  const respond = [];

  for (const option of findButtonByCustomId.options) {
    const roleIdArr = option.value.split(",");
    for (const roleID of roleIdArr) {
      const role: Role = message.channel.guild.roles.get(roleID);
      if (!role || !canGive(role)) {
        respond.push(__("rr_admin_role"));
        continue;
      }

      try {
        cache.roleChanges.set(`${member.id}-${roleID}`, {
          user: member.user,
          reason: `BadBot - ${
            action === "give" && !member.roles.includes(roleID) ? "Added" : "Removed"
          } roles using select menu role.`
        });
        const data = interaction.data as ComponentInteractionSelectMenuData;
        if (action === "give" && !member.roles.includes(roleID) && data.values.some((v: string) => v.includes(roleID))) {
          logger.info(`[REACTION ROLES SELECT MENU] Adding role to ${member.id} GUILD: ${member.guild.id}`);
          member.addRole(roleID, `BadBot - Added role using select menu role.`)
          added.push(role.name);
        } else if ((action === "take" && member.roles.includes(roleID) && data.values.some((v: string) => v.includes(roleID))) || (reactionRoleButton.type === "toggle" && member.roles.includes(roleID) && !data.values.some((v: string) => v.includes(roleID)))) {
          logger.info(`[Reaction Role SELECT MENU] Removing role from ${member.id} GUILD: ${member.guild.id}`);
          member.removeRole(roleID, `BadBot - Removed role using select menu role.`)
          removed.push(role.name);
        }
      } catch (e) {
        console.error(`Reaction Select`, e);
      }
    }
  }
  if(reactionRoleButton.notification?.enabled ?? true) interaction.reply?.({
    content: respond.length ? respond[0] : 
    added.length ? reactionRoleButton.notification?.give_message?.replace("{0}", added.join(", ")) 
    || `:white_check_mark: Added **${added.join(", ")}**` : 
    removed.length ? reactionRoleButton.notification?.take_message?.replace("{0}", removed.join(", ")) || 
    `:x: Removed **${removed.join(", ")}**` : reactionRoleButton.notification?.no_changes_message 
    || ':x: There have been no changes in roles.',
    flags: 64
  })
}

export async function handleButtons(__: any, interaction: ComponentInteraction, message: any, member: Eris.Member, result: GuildResult){
  // idk if this is possible but off bots
  if (member.bot) return;

  // check if reaction role module is enabled
  if (
    typeof result.modules.reaction_roles !== 'undefined' &&
    result.modules.reaction_roles === false
  ) {
    return interaction.reply?.({
      content: __("rr_module_disabled"),
      flags: 64
    })
  }

  if (!result.reaction_roles || !Array.isArray(result.reaction_roles)) return;

  if (!message.channel.guild.me || !message.channel.guild.me.permissions.has('manageRoles')) {
    return interaction.reply?.({
      content: __("rr_button_cant_role"),
      flags: 64
    });
  }

  // Find button that attached to the message.
  const reactionRoleButton = result.reaction_roles.find((button) => button.message_id === message.id);
  if (!reactionRoleButton) return;

  // defer the interaction to allow interaction for 15 seconds to respond
  // check if notification is enabled, then we defer "loading message" else deferUpdate
  if (reactionRoleButton.notification?.enabled) {
    await interaction.defer(64);
  } else {
    await interaction.deferUpdate();
  }
  
  const findButtonByCustomId = reactionRoleButton.reactions.find((r: any) => r.id === interaction.data.custom_id.split(':')[2]);
  if (!findButtonByCustomId) return;

  // check if there any roles attached to this button.
  if (!findButtonByCustomId.roles.length) {
    return interaction.reply?.({
      content: __("rr_no_role_button"),
      flags: 64
    })
  }




  if (await pastRoleButton(interaction, member, reactionRoleButton, findButtonByCustomId)) return;

  const added = [];
  const removed = [];
  const response = [];
  for (const roleID of findButtonByCustomId.roles) {
    const role: Role = message.channel.guild.roles.get(roleID);
    if (!role || !canGive(role)) {
      response.push(__("rr_admin_role"));
      continue;
    } 
    const action = reactionRoleButton.type === "toggle" ? (member.roles.includes(roleID) ? "take" : "give") : reactionRoleButton.type;

    try {
      cache.roleChanges.set(`${member.id}-${roleID}`, {
        user: member.user,
        reason: `BadBot - ${
          action === "give" && !member.roles.includes(roleID) ? "Added" : "Removed"
        } roles using buttons role.`
      });
      if (action === "give" && !member.roles.includes(roleID)) {
        await limiter.roleChange.key(member.guild.id).schedule({ expiration: 120 * 1000 }, () => member.addRole(roleID, `BadBot - Added role using buttons role.`));
        added.push(role.name)
      } else if (reactionRoleButton.type !== 'give' && member.roles.includes(roleID)) {
        await member.removeRole(roleID, `BadBot - Removed role using buttons role.`);
        removed.push(role.name);
      }
    } catch (e) {
      console.error(`Reaction Buttons`, e);
    }
  }

  if(reactionRoleButton.notification?.enabled ?? true) interaction.reply?.({
    content: response.length ? response[0] : 
    added.length ? reactionRoleButton.notification?.give_message?.replace("{0}", added.join(", ")) || 
    `:white_check_mark: Added **${added.join(", ")}**` :
     removed.length ? reactionRoleButton.notification?.take_message?.replace("{0}", removed.join(", ")) || 
     `:x: Removed **${removed.join(", ")}**` : reactionRoleButton.notification?.no_changes_message || 
     ':x: There have been no changes in roles.',
     flags: 64
  })
}