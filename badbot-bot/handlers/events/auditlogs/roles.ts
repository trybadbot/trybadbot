import GuildAuditLogEntry from '../../../base/eris';
import bot from '../../../base/bot';
import getGuildSettings from '../../../shared_functions';
import logs from '../../../assets/logs';
import protection from '../../modules/protection';
import locale from '../../../assets/locale_bot/index';
import updateServer from '../../../assets/update_server';
import { EmbedField } from 'eris';
import d2h from '../../../assets/d2h';
import { calculatePermissions, PermissionStrings } from 'discordeno';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export async function guildRoleCreate(log: GuildAuditLogEntry) {
  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  updateServer(log.guild);

  if (global.botnumber > 1 && ((result.logs2 && result.logs2['create_role']) || result.protection)) {
    protection.limit(__, bot, result, 'roles', log.guild, log.user.id);
  }

  logs(
    'create_role',
    {
      // @ts-expect-error eris hacks again
      description: __('logs_role_created', log.after?.name ?? ' '),
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
      fields: [
        {
          name: __('logs_responsible_moderator'),
          value: log.user.mention,
          inline: true,
        },
        ...(log.reason
          ? [
              {
                name: __('logs_reason'),
                value: log.reason,
                inline: true,
              },
            ]
          : []),
      ],
    },
    result,
    log.guild
  );
}

export async function guildRoleDelete(log: GuildAuditLogEntry) {
  const result = await getGuildSettings(log.guild.id);
  const __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  updateServer(log.guild);

  if (global.botnumber > 1 && ((result.logs2 && result.logs2['delete_role']) || result.protection)) {
    protection.limit(__, bot, result, 'roles', log.guild, log.user.id);
  }

  logs(
    'delete_role',
    {
      // @ts-expect-error eris hacks
      description: __('logs_role_deleted', log.before?.name || ' '),
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
      fields: [
        {
          name: __('logs_responsible_moderator'),
          value: log.user.mention,
          inline: true,
        },
        ...(log.reason
          ? [
              {
                name: __('logs_reason'),
                value: log.reason,
                inline: true,
              },
            ]
          : []),
      ],
    },
    result,
    log.guild
  );
}

export async function guildRoleUpdate(log: GuildAuditLogEntry) {
  const result = await getGuildSettings(log.guild.id);
  const __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  updateServer(log.guild);

  const fields: EmbedField[] = [];

  const before = log.before as Record<string, any>;
  const after = log.after as Record<string, any>;
  // Update requires both
  if (!before || !after) return;

  if (before.name !== after.name) {
    fields.push(
      {
        name: __('logs_role_old_name'),
        value: before.name,
        inline: true,
      },
      {
        name: __('logs_role_new_name'),
        value: after.name,
        inline: true,
      },
    );
  }

  if (before.mentionable !== after.mentionable) {
    fields.push(
      {
        name: __('logs_role_old_mentionable'),
        value: before.mentionable,
        inline: true,
      },
      {
        name: __('logs_role_new_mentionable'),
        value: after.mentionable,
        inline: true,
      },
    );
  }
  if (before.hoist !== after.hoist) {
    fields.push(
      {
        name: __('logs_role_old_hoist'),
        value: before.hoist,
        inline: true,
      },
      {
        name: __('logs_role_new_hoist'),
        value: after.hoist,
        inline: true,
      },
    );
  }
  if (before.color !== after.color) {
    fields.push(
      {
        name: __('logs_role_old_color'),
        value: '#' + d2h(before.color),
        inline: true,
      },
      {
        name: __('logs_role_new_color'),
        value: '#' + d2h(after.color),
        inline: true,
      },
    );
  }

  const beforePermissions = before.permissions ? calculatePermissions(BigInt(before.permissions)) : [];
  const afterPermissions = after.permissions ? calculatePermissions(BigInt(after.permissions)) : [];
  const permChanges: string[] = [];

  for (const perm of beforePermissions) {
    // No change
    if (afterPermissions.includes(perm)) continue;
    // Perm removed
    permChanges.push(
      `:no_entry: ${perm
        .toLowerCase()
        .split('_')
        .map((word) => `${word[0].toUpperCase()}${word.substring(1)}`)
        .join(' ')}`,
    );
  }

  for (const perm of afterPermissions) {
    // No change
    if (beforePermissions.includes(perm)) continue;
    // Perm added
    permChanges.push(
      `:white_check_mark: ${perm
        .toLowerCase()
        .split('_')
        .map((word) => `${word[0].toUpperCase()}${word.substring(1)}`)
        .join(' ')}`,
    );
  }

  if (permChanges.length) fields.push({ name: __('logs_role_new_permissions'), value: permChanges.join('\n') });

  if (global.botnumber > 1 && ((result.logs2 && result.logs2['update_role']) || result.protection)) {
    protection.limit(__, bot, result, 'roles', log.guild, log.user.id);

    if (typeof result.modules.protection !== 'undefined' && result.modules.protection !== false) {
      if (result.protection.without_administrative?.includes(log.target.id)) {
        const protectedPerms: PermissionStrings[] = [
          'ADMINISTRATOR',
          'BAN_MEMBERS',
          'KICK_MEMBERS',
          'MANAGE_GUILD',
          'MANAGE_CHANNELS',
          'MANAGE_ROLES',
          'MANAGE_MESSAGES',
        ];
        if (protectedPerms.some((perm) => afterPermissions.includes(perm))) {
          if (protectedPerms.some((perm) => beforePermissions.includes(perm))) {
            logger.info("[seems old role has administrative roles too]")
			logger.info(beforePermissions);
            log.target.edit({ color: before.color, hoist: before.hoist, name: before.name, permissions: 84992n });
          } else {
            logger.info("[return to old perms]");
			logger.info(beforePermissions);
			logger.info(afterPermissions)
			logger.info(before.permissions)
			logger.info(after.permissions)

            log.target.edit({
              color: before.color,
              hoist: before.hoist,
              name: before.name,
              permissions: before.permissions,
            });
          }

          const DM = await bot.getDMChannel(log.guild.ownerID).catch(() => undefined);
          DM?.createMessage(
            __('protection_add_admin_permissions', log.user.mention, log.user.username, log.target.name),
          );
        }
      }
    }
  }

  logs(
    'update_role',
    {
      description: __('logs_role_updated', log.target?.name ?? `<@&${log.targetID}>`),
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
      fields: [
        ...fields,
        {
          name: __('logs_responsible_moderator'),
          value: log.user.mention,
          inline: true,
        },
        ...(log.reason
          ? [
              {
                name: __('logs_reason'),
                value: log.reason,
                inline: true,
              },
            ]
          : []),
      ],
    },
    result,
    log.guild
  );
}
