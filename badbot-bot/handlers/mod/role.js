const checkAllow = require('../../assets/command_allow');
const protection = require('../modules/protection');
const AutoDelete = require('../../assets/auto_delete');
const cache = require('../../base/cache');
const limiter = require('../../base/limiter');
const interactions = require('../../assets/interactions');

module.exports = async function (interaction, result, __) {
  if (!checkAllow(interaction, result, 'manageRoles', 'role', result.moderation.roles, 'mod') === true) return;
  if (protection.commandCheckLimit(__, result, 'role', interaction)) return;

  const args = interactions.args(interaction);
  const reason = `By: ${interaction.member.user.username}`;
  if (!reason && result.commands['role']?.reasons?.length) {
    reason = await interactions.selectableReason(__, interaction, result.commands['role']?.reasons, 'role', { result });
    // User clicked cancel button
    if (!reason) return;
  }

  // GIVE/REMOVE SUBCOMMAND
  if (args.give || args.remove) {
    const role = args.give?.role || args.remove?.role;
    const user = args.give?.user || args.remove?.user;
    // user used user id and it's not in the server
    if (!user) {
      return interaction.reply({
        content: __("cant_find_member"),
        flags: 64
      })
    }
    const bulk = args.give?.bulk || args.remove?.bulk;

    if (protection.role_command_protection(result, interaction, role.id)) {
      return interactions
        .embedMessage(interaction, __('role_dont_have_access_description', `**${role.name}**`))
        .then((newMsg) => {
          AutoDelete.register(interaction, newMsg, result.commands['role']);
        });
    }

    if (interaction.channel.guild.me.position >= role.position) {
      // Bot can't give its highest role
      if (interaction.channel.guild.me.position === role.position) {
        return interactions
          .embedMessage(interaction, __('role_couldnt_change_description', role.name))
          .then((newMsg) => {
            AutoDelete.register(interaction, newMsg, result.commands['role']);
          });
      }

      if (interaction.member.position <= role.position || interaction.channel.guild.me.position === role.position) {
        return interactions
          .embedMessage(interaction, __('role_position_higher_description', role.name))
          .then((newMsg) => {
            AutoDelete.register(interaction, newMsg, result.commands['role']);
          });
      }
      // Managed roles can't be managed by bots
      if (role.managed) {
        return interactions.embedMessage(interaction, __('role_error_managed', role.name)).then((newMsg) => {
          AutoDelete.register(interaction, newMsg, result.commands['role']);
        });
      }

      const userIDs = new Set();
      userIDs.add(user.id);

      if (bulk) {
        for (const word of bulk.split(' ')) {
          userIDs.add(word.substring(2, word.length - 1));
        }
      }

      for (const target of interaction.data.resolved.members.values()) {
        // Possibly mentioned in another arg like reason
        if (!userIDs.has(target.id)) continue;

        cache.roleChanges.set(`${target.id}-${role.id}`, {
          user: interaction.member.user,
          reason: `Role command By: ${interaction.member.user.username}`,
        });

        if (args.give) {
          target.addRole(role.id, reason);
        } else {
          target.removeRole(role.id, reason);
        }
      }
    } else if (!interaction.channel.guild.me.permissions.has('manageRoles')) {
      return interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg) => {
        AutoDelete.register(interaction, newMsg, result.commands['role']);
      });
    }

    protection.commandLimit(result, 'role', interaction);
    return interactions
      .embedMessage(
        interaction,
        __(
          'role_changed_description',
          interaction.data.resolved.users.map((u) => u.username).join(', '),
          `**${args.give ? '+' : '-'}${role.name}**`,
        ),
        'success',
      )
      .then((newMsg) => {
        AutoDelete.register(interaction, newMsg, result.commands['role']);
      });
  }

  // MULTIPLE SUBCOMMAND
  let requiredRoleID;
  if (args.multiple.pick_type === 'role') {
    requiredRoleID = interaction.data.resolved.roles.find((r) => r.id !== args.multiple.role.id)?.id;
    if (!requiredRoleID) {
      return interactions.embedMessage(interaction, __('role_specify_one_description')).then((newMsg) => {
        AutoDelete.register(interaction, newMsg, result.commands['role']);
      });
    }
  }

  if (!interaction.member.permissions.has('administrator'))
    return interactions.embedMessage(interaction, __('role_must_have_permission_description')).then((newMsg) => {
      AutoDelete.register(interaction, newMsg, result.commands['role']);
    });

  const role = args.multiple.role;

  if (
    interaction.channel.guild.me.position <= role.position ||
    !interaction.channel.guild.me.permissions.has('manageRoles')
  ) {
    return interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg) => {
      AutoDelete.register(interaction, newMsg, result.commands['role']);
    });
  }

  if (interaction.member.position <= role.position)
    return interactions.embedMessage(interaction, __('role_position_higher_description', role.name)).then((newMsg) => {
      AutoDelete.register(interaction, newMsg, result.commands['role']);
    });

  if (interaction.channel.guild.memberCount > interaction.channel.guild.members.size) {
    await interaction.channel.guild.fetchAllMembers();
  }

  const members = interaction.channel.guild.members.filter((member) => {
    if (args.multiple.pick_type === 'bots' && !member.bot) return false;
    if (args.multiple.pick_type === 'humans' && member.bot) return false;
    if (requiredRoleID && !member.roles.includes(requiredRoleID)) return false;
    if (member.roles.includes(role.id)) return args.multiple.give_or_remove === 'remove';
    return args.multiple.give_or_remove === 'give';
  });

  // When a reason was selected, its acknowledged already so we just edit
  if (interaction.acknowledged) {
    return interaction
      .editOriginalMessage({
        embeds: [
          {
            description: String(
              __(
                'role_changing_for_description',
                members.length,
                args.multiple.give_or_remove === 'give' ? '+' : '-',
                role.name,
              ),
            )
              .replace(/\[(.*?)\]\(.*?\)/gm, '$1')
              .replace(/(?:https?|ftp):\/\/[\n\S]+/g, ''),
            color: 14423100,
          },
        ],
      })
      .then((newMsg) => {
        AutoDelete.register(interaction, newMsg, result.commands['role']);
      });
  } else {
    interactions
      .embedMessage(
        interaction,
        __(
          'role_changing_for_description',
          members.length,
          args.multiple.give_or_remove === 'give' ? '+' : '-',
          role.name,
        ),
      )
      .then((newMsg) => {
        AutoDelete.register(interaction, newMsg, result.commands['role']);
      });
  }

  const isGivingRole = args.multiple.give_or_remove === 'give';

  for (const member of members) {
    await limiter.roleChange.key(interaction.channel.guild.id).schedule({ expiration: 120 * 1000 }, () => {
      if (!interaction.channel.guild.roles.has(role.id) || !interaction.channel.guild.me.permissions.has('manageRoles'))
        return;

      cache.roleChanges.set(`${member.id}-${role.id}`, {
        user: interaction.member.user,
        reason: `Role command By: ${interaction.member.user.username}`,
      });

      if (isGivingRole) {
        if (!interaction.channel.guild.members.get(member.id).roles.includes(role.id)) {
          member.addRole(role.id, reason).catch((err) => console.warn(err));
        }
      } else {
        if (interaction.channel.guild.members.get(member.id).roles.includes(role.id)) {
          member.removeRole(role.id, reason).catch((err) => console.warn(err));
        }
      }
    });
  }
};
