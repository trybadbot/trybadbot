import GuildAuditLogEntry from '../../../base/eris';
import logs from '../../../assets/logs';
import locale from '../../../assets/locale_bot/index';
import { EmbedField } from 'eris';
import { calculatePermissions } from 'discordeno';
import getGuildSettings from '../../../shared_functions';

export async function overwriteDelete(log: GuildAuditLogEntry) {
  let result = await getGuildSettings(log.guild.id);
  if (result.voice_online && result.voice_online.channel && log.targetID == result.voice_online.channel) return;

  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  logs(
    'update_channel_premissions',
    {
      description: __('logs_channel_permissions_updated', log.target.name ?? `<#${log.targetID}>`),
      fields: [
        {
          // TODO: not translated?
          name: 'Permissions:',
          value: `:heavy_minus_sign: **${log.role ? `<@&${log.role.id}>` : `<@!${log.member.id}>`}**`,
        },
      ],
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
    },
    result,
    log.guild
  );
}

export async function overwriteUpdate(log: GuildAuditLogEntry) {
  let result = await getGuildSettings(log.guild.id);
  if (result.voice_online && result.voice_online.channel && log.targetID == result.voice_online.channel) return;

  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  const fields: EmbedField[] = [];

  // Update event should have both
  if (!log.before || !log.after) return;

  // @ts-expect-error TODO: eris nonsense
  const beforeAllowPerms = log.before.allow ? calculatePermissions(BigInt(log.before.allow)) : [];
  // @ts-expect-error TODO: eris nonsense
  const afterAllowPerms = log.after.allow ? calculatePermissions(BigInt(log.after.allow)) : [];
  // @ts-expect-error TODO: eris nonsense
  const beforeDenyPerms = log.before.deny ? calculatePermissions(BigInt(log.before.deny)) : [];
  // @ts-expect-error TODO: eris nonsense
  const afterDenyPerms = log.after.deny ? calculatePermissions(BigInt(log.after.deny)) : [];

  const changes = [`:arrow_lower_right: **${log.role ? `<@&${log.role.id}>` : `<@!${log.member?.id}>`}**`];

  for (const perm of afterAllowPerms) {
    // Unchanged perm
    if (beforeAllowPerms.includes(perm)) continue;
    // Permission granted
    changes.push(
      `:white_check_mark: ${perm
        .toLowerCase()
        .split('_')
        .map((word) => `${word[0].toUpperCase()}${word.substring(1)}`)
        .join(' ')}`,
    );
  }

  for (const perm of afterDenyPerms) {
    // Unchanged perm
    if (beforeDenyPerms.includes(perm)) continue;
    // Permission denied
    changes.push(
      `:no_entry: ${perm
        .toLowerCase()
        .split('_')
        .map((word) => `${word[0].toUpperCase()}${word.substring(1)}`)
        .join(' ')}`,
    );
  }

  // Look for perms that were nulled.
  for (const perm of [...beforeAllowPerms, ...beforeDenyPerms]) {
    // Not nulled
    if (afterAllowPerms.includes(perm) || afterDenyPerms.includes(perm)) continue;
    // Nulled permission
    changes.push(
      `:white_large_square: ${perm
        .toLowerCase()
        .split('_')
        .map((word) => `${word[0].toUpperCase()}${word.substring(1)}`)
        .join(' ')}`,
    );
  }

  fields.push({
    // TODO: not translated?
    name: 'Permissions:',
    value: changes.join('\n').substring(0, 1024),
  });

  fields.push({
    name: __('logs_responsible_moderator'),
    value: `<@!${log.user.id}>`,
    inline: true,
  });
  if (log.reason) {
    fields.push({
      name: __('logs_reason'),
      value: log.reason,
      inline: true,
    });
  }

  logs(
    'update_channel_premissions',
    {
      description: __('logs_channel_permissions_updated', log.target.name ?? `<#${log.targetID}>`),
      fields,
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
    },
    result,
    log.guild
  );
}