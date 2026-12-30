import Logger from '@ayanaware/logger';
import bot from '../../base/bot';
import { GuildResult } from '../../types/guild_result';
import moment from 'moment';

const logger = Logger.get();

// Rules created before the rebrand are named "ProBot Rule …" and must still be recognised as ours.
const RULE_NAME_PREFIXES = ['BadBot', 'ProBot'];

const DISCORD_AUTOMOD_REGEXES = {
  capitals: '(?-i)^[A-Z\\s]+$',
  discordInvites: '(https?:\\/\\/)?(www\\.)?(discord\\.(gg|io|me|li)|discordapp\\.com\\/invite|discord\\.com\\/invite)\\/([A-Za-z0-9_-]{2,32})',
  emojis: (amount = 8) => `(<a?:(\\w+):(\\d+)>\\s*){${amount},}$`,
  urls: ['https?://', 'www.'],
};

// 🛡️ Discord API Limit: Maximum 6 keywords per rule, 60 characters per keyword
function preprocessAutomodWords(words?: string[], maxLength = 60) {
  if (!words?.length) return undefined;
  const processed = words
    .map((w) => w.trim())
    .filter((w) => w.length >= 1 && w.length <= maxLength)
    .slice(0, 100); // Discord API limit: max 6 keywords per rule
  
  if (words.length > 6) {
    logger.warn(`Bad Words rule exceeded Discord API limit (6 keywords). Using first 6 keywords. Total provided: ${words.length}`);
  }
  
  return processed.length > 0 ? processed : undefined;
}

function preprocessAllowList(urls?: string[], maxLength = 2000) {
  if (!urls?.length) return undefined;
  return urls
    .map((url) => url.slice(0, maxLength))
    .slice(0, 100);
}

function preprocessRegex(regexes?: string[]) {
  if (!regexes?.length) return undefined;
  return regexes
    .map((r) => (r.length > 260 ? r.slice(0, 260) : r))
    .slice(0, 10);
}

async function isGuildCommunity(guildId: string): Promise<boolean> {
  try {
    const guild = bot.guilds.get(guildId);
    return guild?.features?.includes('COMMUNITY') ?? false;
  } catch (error) {
    logger.warn(`Guild community status check failed for ${guildId}: ${String(error)}`);
    return false;
  }
}

export async function setupAutomod(guildID: string, result: GuildResult) {
  if (!guildID) return;

  if (result.modules?.automod === false) {
    await removeAllBadbotAutomodRules(guildID);
    return;
  }

  await createAutomod({
    guildId: guildID,
    capitals: {
      enabled: result.auto_mod?.caps?.enabled ?? !!result.auto_mod?.caps?.action?.length,
      actions: {
        block: { enabled: !!result.auto_mod?.caps?.action?.includes('delete'), text: '' },
        alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
        timeout: {
          enabled: !!result.auto_mod?.caps?.action?.includes('mute'),
          seconds: Math.min(
            result.auto_mod?.caps?.muteTime && result.auto_mod?.caps?.muteTimeString
              ? (moment().add(result.auto_mod?.caps?.muteTime, result.auto_mod?.caps?.muteTimeString).toDate().getTime() - Date.now()) / 1000
              : 30,
            2419200
          ),
        },
      },
      disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.caps?.disabledChannels ?? []].slice(0, 50),
      disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.caps?.disabledRoles ?? []].slice(0, 20),
    },
    profanity: {
      enabled: result.auto_mod?.badwords?.enabled ?? !!result.auto_mod?.badwords?.words?.length,
      words: result.auto_mod?.badwords?.words ?? [],
      actions: {
        block: { enabled: !!result.auto_mod?.badwords?.action?.includes('delete'), text: '' },
        alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
        timeout: {
          enabled: !!result.auto_mod?.badwords?.action?.includes('mute'),
          seconds: Math.min(
            result.auto_mod?.badwords?.muteTime && result.auto_mod?.badwords?.muteTimeString
              ? (moment().add(result.auto_mod?.badwords?.muteTime, result.auto_mod?.badwords?.muteTimeString).toDate().getTime() - Date.now()) / 1000
              : 30,
            2419200
          ),
        },
      },
      disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.badwords?.disabledChannels ?? []].slice(0, 50),
      disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.badwords?.disabledRoles ?? []].slice(0, 20),
    },
    emojis: {
      enabled: result.auto_mod?.emoji?.enabled ?? !!result.auto_mod?.emoji?.action?.length,
      maxAmount: Math.min(result.auto_mod?.emoji?.maxAmount ?? 8, 50),
      actions: {
        block: { enabled: !!result.auto_mod?.emoji?.action?.includes('delete'), text: '' },
        alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
        timeout: {
          enabled: !!result.auto_mod?.emoji?.action?.includes('mute'),
          seconds: Math.min(
            result.auto_mod?.emoji?.muteTime && result.auto_mod?.emoji?.muteTimeString
              ? (moment().add(result.auto_mod?.emoji?.muteTime, result.auto_mod?.emoji?.muteTimeString).toDate().getTime() - Date.now()) / 1000
              : 30,
            2419200
          ),
        },
      },
      disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.emoji?.disabledChannels ?? []].slice(0, 50),
      disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.emoji?.disabledRoles ?? []].slice(0, 20),
    },
    links: {
      urls: {
        enabled: result.auto_mod?.links?.enabled ?? !!result.auto_mod?.links?.action?.length,
        blacklist: (result.auto_mod?.links?.blacklist ?? []).slice(0, 100),
        whitelist: (result.auto_mod?.links?.whitelist?.map((url: string) => `*${url}*`) ?? []).slice(0, 100),
        actions: {
          block: { enabled: !!result.auto_mod?.links?.action?.includes('delete'), text: '' },
          alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
          timeout: {
            enabled: !!result.auto_mod?.links?.action?.includes('mute'),
            seconds: Math.min(
              result.auto_mod?.links?.muteTime && result.auto_mod?.links?.muteTimeString
                ? (moment().add(result.auto_mod?.links?.muteTime, result.auto_mod?.links?.muteTimeString).toDate().getTime() - Date.now()) / 1000
                : 30,
              2419200
            ),
          },
        },
        disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.links?.disabledChannels ?? []].slice(0, 50),
        disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.links?.disabledRoles ?? []].slice(0, 20),
      },
      discord: {
        enabled: result.auto_mod?.invites?.enabled ?? !!result.auto_mod?.invites?.action?.length,
        actions: {
          block: { enabled: !!result.auto_mod?.invites?.action?.includes('delete'), text: '' },
          alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
          timeout: {
            enabled: !!result.auto_mod?.invites?.action?.includes('mute'),
            seconds: Math.min(
              result.auto_mod?.invites?.muteTime && result.auto_mod?.invites?.muteTimeString
                ? (moment().add(result.auto_mod?.invites?.muteTime, result.auto_mod?.invites?.muteTimeString).toDate().getTime() - Date.now()) / 1000
                : 30,
              2419200
            ),
          },
        },
        disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.invites?.disabledChannels ?? []].slice(0, 50),
        disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.invites?.disabledRoles ?? []].slice(0, 20),
      },
    },
    mention: {
      enabled: result.auto_mod?.mention?.enabled ?? !!result.auto_mod?.mention?.action?.length,
      maxAmount: Math.min(result.auto_mod?.mention?.maxMentions ?? 5, 50),
      actions: {
        block: { enabled: !!result.auto_mod?.mention?.action?.includes('delete'), text: '' },
        alert: { enabled: !!result.logs2?.delete_messages?.channel, channelId: result.logs2?.delete_messages?.channel ?? '' },
        timeout: {
          enabled: !!result.auto_mod?.mention?.action?.includes('mute'),
          seconds: Math.min(
            result.auto_mod?.mention?.muteTime && result.auto_mod?.mention?.muteTimeString
              ? (moment().add(result.auto_mod?.mention?.muteTime, result.auto_mod?.mention?.muteTimeString).toDate().getTime() - Date.now()) / 1000
              : 30,
            2419200
          ),
        },
      },
      disabledChannels: [...result.auto_mod?.igonredChannels ?? [], ...result.auto_mod?.mention?.disabledChannels ?? []].slice(0, 50),
      disabledRoles: [...result.auto_mod?.igonredRoles ?? [], ...result.auto_mod?.mention?.disabledRoles ?? []].slice(0, 20),
    },
  });
}

async function removeAllBadbotAutomodRules(guildId: string) {
  if (!bot.guilds.get(guildId)?.me.permissions.has('manageGuild')) return;
  try {
    const rules = (await bot.requestHandler.request(
      'GET', `/guilds/${guildId}/auto-moderation/rules`, true
    )) as any[];
    for (const rule of rules ?? []) {
      if (rule.creator_id === bot.user.id) {
        await deleteAutomod({ ruleId: rule.id, guildId });
      }
    }
  } catch (err: any) {
    logger.error(`[AutoMod] Failed to remove rules for guild ${guildId}: ${err?.message || err}`);
  }
}

export async function createAutomod(options: CreateAutomodOptions) {
  if (!bot.guilds.get(options.guildId)?.me.permissions.has('manageGuild')) return;

  const isCommunityGuild = await isGuildCommunity(options.guildId);

  const settings = [
    { name: 'Bad Words', configs: options.profanity, triggerType: 1 },
    { name: 'Invites Spam', configs: options.links.discord, regexes: [DISCORD_AUTOMOD_REGEXES.discordInvites], triggerType: 1 },
    { 
      name: 'Mention Spam', 
      configs: options.mention, 
      triggerType: 5, 
      maxMentions: Math.max(5, Math.min(options.mention.maxAmount || 5, 50)), // Discord API: 5-50 range
      skipIfCommunity: true
    },
    {
      name: 'Links Spam',
      configs: options.links.urls,
      regexes: options.links.urls.blacklist.length ? undefined : DISCORD_AUTOMOD_REGEXES.urls,
      allowList: options.links.urls.blacklist.length
        ? undefined
        : options.links.urls.whitelist.length
        ? options.links.urls.whitelist.map((url) => `${url}*`)
        : ['*.gif', '*.jpg', '*.jpeg', '*.png', '*.webp', 'http://tenor.com/*', 'https://tenor.com/*'],
      triggerType: 1
    },
    { name: 'Capital Spam', configs: options.capitals, regexes: [DISCORD_AUTOMOD_REGEXES.capitals], triggerType: 1 },
  ].filter((setting) => {
    if (setting.skipIfCommunity && isCommunityGuild) {
      logger.info(`Skipping ${setting.name} rule for community guild ${options.guildId}`);
      return false;
    }
    return setting.configs.enabled;
  });

  const rulesToEdit: { name: string; id: string }[] = [];
  const rulesToDelete: string[] = [];
  
  try {
    const currentRules = (await bot.requestHandler.request('GET', `/guilds/${options.guildId}/auto-moderation/rules`, true)) as any[];

    // 🛡️ Discord API Limit: Maximum 20 rules per guild
    const existingRuleCount = currentRules?.length ?? 0;
    if (existingRuleCount >= 20 && settings.length > 0 && !rulesToEdit.length) {
      logger.warn(`Guild ${options.guildId} has reached Discord API limit of 20 automod rules. Cannot create new rules.`);
      return;
    }

    for (const rule of currentRules ?? []) {
      // 🛡️ Safe rule name parsing - handle cases where prefix might not exist
      const nameParts = rule.name.split(' ');
      const name = nameParts.length >= 3 && RULE_NAME_PREFIXES.includes(nameParts[0]) && nameParts[1] === 'Rule'
        ? nameParts.slice(2).join(' ')
        : rule.name; // Fallback to full name if format doesn't match
      
      const setting = settings.find((s) => s.name === name || rule.name.includes(s.name));

      if (rule.trigger_type === 5) {
        if (isCommunityGuild) {
          logger.info(`Skipping mention spam rule deletion for community guild ${options.guildId}`);
          continue;
        }
        if (!setting) rulesToDelete.push(rule.id);
        else rulesToEdit.push({ name, id: rule.id });
        continue;
      }

      if (rule.creator_id !== bot.user.id) continue;

      if (!setting) rulesToDelete.push(rule.id);
      else if (setting?.configs.enabled) rulesToEdit.push({ name, id: rule.id });
    }

    if (rulesToDelete.length) {
      for (const id of rulesToDelete) {
        try {
          await deleteAutomod({ ruleId: id, guildId: options.guildId });
          logger.info(`Deleted automod rule ${id} for guild ${options.guildId}`);
        } catch (err: any) {
          if (err.code === 200006) {
            logger.warn(`Cannot delete system automod rule ${id} in community guild ${options.guildId}`);
          } else {
            logger.error('Delete automod error:', err ?? '[undefined error]');
          }
        }
      }
    }

    for (const setting of settings) {
      const rule = rulesToEdit.find((r) => r.name === setting.name);

      const keywordFilter = setting.name === 'Bad Words' ? preprocessAutomodWords(options.profanity.words) : undefined;
      const allowList = preprocessAllowList(setting.allowList);
      const regexPatterns = preprocessRegex(setting.regexes);

      // 🛡️ Channel validation - verify alert channel exists
      let alertChannelValid = false;
      if (setting.configs.actions.alert.enabled && setting.configs.actions.alert.channelId) {
        try {
          const guild = bot.guilds.get(options.guildId);
          const channel = guild?.channels.get(setting.configs.actions.alert.channelId);
          alertChannelValid = !!channel;
          if (!alertChannelValid) {
            logger.warn(`Alert channel ${setting.configs.actions.alert.channelId} not found in guild ${options.guildId}, disabling alert action`);
          }
        } catch (error) {
          logger.warn(`Failed to validate alert channel ${setting.configs.actions.alert.channelId}: ${String(error)}`);
          alertChannelValid = false;
        }
      }

      const actions = [
        setting.configs.actions.block.enabled
          ? { 
              type: 1, 
              metadata: { 
                custom_message: (setting.configs.actions.block.text || 'This message was prevented by a AutoMod rule created by BadBot.').substring(0, 150) 
              } 
            }
          : null,
        setting.configs.actions.alert.enabled && alertChannelValid
          ? { 
              type: 2, 
              metadata: { 
                channel_id: setting.configs.actions.alert.channelId 
              } 
            }
          : null,
        setting.configs.actions.timeout.enabled
          ? { 
              type: 3, 
              metadata: { 
                duration_seconds: Math.max(1, Math.min(Math.round(setting.configs.actions.timeout.seconds || 30), 2419200))
              } 
            }
          : null,
      ].filter(Boolean);

      if (actions.length === 0) {
        logger.warn(`No valid actions for rule ${setting.name}, skipping`);
        continue;
      }

      const triggerMetadata: any = {};
      
      if (keywordFilter?.length) {
        triggerMetadata.keyword_filter = keywordFilter;
      }
      
      if (regexPatterns?.length) {
        triggerMetadata.regex_patterns = regexPatterns;
      }
      
      if (setting.maxMentions && setting.triggerType === 5) {
        triggerMetadata.mention_total_limit = setting.maxMentions;
      }
      
      if (allowList?.length) {
        triggerMetadata.allow_list = allowList;
      }

      // 🛡️ Validate and filter exempt channels/roles
      const guild = bot.guilds.get(options.guildId);
      const validExemptChannels = guild
        ? setting.configs.disabledChannels
            .filter((chId) => guild.channels.has(chId))
            .slice(0, 50) // Discord API limit: max 50 exempt channels
        : setting.configs.disabledChannels.slice(0, 50);
      
      const validExemptRoles = guild
        ? setting.configs.disabledRoles
            .filter((roleId) => guild.roles.has(roleId))
            .slice(0, 20) // Discord API limit: max 20 exempt roles
        : setting.configs.disabledRoles.slice(0, 20);

      if (setting.configs.disabledChannels.length > validExemptChannels.length) {
        logger.warn(`Some exempt channels for rule ${setting.name} were invalid or removed, filtered to ${validExemptChannels.length} valid channels`);
      }
      if (setting.configs.disabledRoles.length > validExemptRoles.length) {
        logger.warn(`Some exempt roles for rule ${setting.name} were invalid or removed, filtered to ${validExemptRoles.length} valid roles`);
      }

      const payload: any = {
        name: `BadBot Rule ${setting.name}`,
        event_type: 1,
        trigger_metadata: triggerMetadata,
        actions,
        enabled: true,
        exempt_channels: validExemptChannels,
        exempt_roles: validExemptRoles,
      };

      if (!rule) {
        payload.trigger_type = setting.triggerType ?? 1;
      }

      if (options.reason) {
        payload.reason = options.reason;
      }

      try {
        await bot.requestHandler.request(
          rule ? 'PATCH' : 'POST',
          rule ? `/guilds/${options.guildId}/auto-moderation/rules/${rule.id}` : `/guilds/${options.guildId}/auto-moderation/rules`,
          true,
          payload
        );
        logger.info(`${rule ? 'Updated' : 'Created'} automod rule ${setting.name} for guild ${options.guildId}`);
      } catch (err: any) {
        // 🛡️ Handle specific Discord API error codes
        const errorCode = err?.code;
        const errorMessage = err?.message || String(err);
        
        if (errorCode === 200006) {
          logger.warn(`Cannot ${rule ? 'update' : 'create'} system automod rule ${setting.name} in community guild ${options.guildId}`);
        } else if (errorCode === 50035) {
          logger.error(`Invalid form body for rule ${setting.name}: ${errorMessage}`);
        } else if (errorCode === 50028) {
          logger.error(`Invalid webhook URL for alert channel in rule ${setting.name}`);
        } else if (errorCode === 50029) {
          logger.error(`Invalid channel ID for alert action in rule ${setting.name}`);
        } else if (errorCode === 30007) {
          logger.error(`Maximum number of webhooks reached for rule ${setting.name} (Discord API limit)`);
        } else {
          logger.error(
            `Failed to ${rule ? 'update' : 'create'} automod rule ${setting.name} for guild ${options.guildId}: ` +
            JSON.stringify({
              error: errorMessage,
              code: errorCode,
              requestInfo: err?.requestData,
            })
          );
        }
      }
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error(`Error in createAutomod for guild ${options.guildId}: ${errorMessage}`);
    
    // Re-throw only for critical errors that should propagate
    if (error instanceof Error && error.message.includes('rate limit')) {
      throw error; // Rate limit errors should be handled by caller
    }
  }
}

export async function deleteAutomod(options: DeleteAutomodOptions) {
  if (!bot.guilds.get(options.guildId)?.me.permissions.has('manageGuild')) return;

  const payload: any = {};
  if (options.reason) {
    payload.reason = options.reason;
  }

  return bot.requestHandler.request(
    'DELETE',
    `/guilds/${options.guildId}/auto-moderation/rules/${options.ruleId}`,
    true,
    Object.keys(payload).length > 0 ? payload : undefined
  );
}

export async function editAutomod(options: EditAutomodOptions) {
  if (!bot.guilds.get(options.guildId)?.me.permissions.has('manageGuild')) return;

  const payload: any = {};
  
  if (options.reason) payload.reason = options.reason;
  if (options.name) payload.name = options.name;
  if (options.event_type !== undefined) payload.event_type = options.event_type;
  if (options.trigger_metadata) payload.trigger_metadata = options.trigger_metadata;
  if (options.actions) payload.actions = options.actions;
  if (options.enabled !== undefined) payload.enabled = options.enabled;
  if (options.exempt_roles) payload.exempt_roles = options.exempt_roles;
  if (options.exempt_channels) payload.exempt_channels = options.exempt_channels;

  return bot.requestHandler.request(
    'PATCH',
    `/guilds/${options.guildId}/auto-moderation/rules/${options.ruleId}`,
    true,
    payload
  );
}

export async function automodExecutedAction() {
  // TODO: warn/kick/mute user based on automod execution
}

export interface CreateAutomodOptions {
  guildId: string;
  capitals: {
    enabled: boolean;
    actions: {
      block: {
        enabled: boolean;
        text: string;
      };
      alert: {
        enabled: boolean;
        channelId: string;
      };
      timeout: {
        enabled: boolean;
        seconds: number;
      };
    };
    disabledChannels: string[];
    disabledRoles: string[];
  };
  emojis: {
    enabled: boolean;
    maxAmount?: number;
    actions: {
      block: {
        enabled: boolean;
        text: string;
      };
      alert: {
        enabled: boolean;
        channelId: string;
      };
      timeout: {
        enabled: boolean;
        seconds: number;
      };
    };
    disabledChannels: string[];
    disabledRoles: string[];
  };
  links: {
    urls: {
      enabled: boolean;
      whitelist: string[];
      blacklist: string[];
      actions: {
        block: {
          enabled: boolean;
          text: string;
        };
        alert: {
          enabled: boolean;
          channelId: string;
        };
        timeout: {
          enabled: boolean;
          seconds: number;
        };
      };
      disabledChannels: string[];
      disabledRoles: string[];
    };
    discord: {
      enabled: boolean;
      actions: {
        block: {
          enabled: boolean;
          text: string;
        };
        alert: {
          enabled: boolean;
          channelId: string;
        };
        timeout: {
          enabled: boolean;
          seconds: number;
        };
      };
      disabledChannels: string[];
      disabledRoles: string[];
    };
  };
  mention: {
    enabled: boolean;
    maxAmount?: number;
    actions: {
      block: {
        enabled: boolean;
        text: string;
      };
      alert: {
        enabled: boolean;
        channelId: string;
      };
      timeout: {
        enabled: boolean;
        seconds: number;
      };
    };
    disabledChannels: string[];
    disabledRoles: string[];
  };
  profanity: {
    enabled: boolean;
    words: string[];
    actions: {
      block: {
        enabled: boolean;
        text: string;
      };
      alert: {
        enabled: boolean;
        channelId: string;
      };
      timeout: {
        enabled: boolean;
        seconds: number;
      };
    };
    disabledChannels: string[];
    disabledRoles: string[];
  };
  reason?: string;
}

export interface DeleteAutomodOptions {
  guildId: string;
  ruleId: string;
  reason?: string;
}

export interface EditAutomodOptions {
  guildId: string;
  ruleId: string;
  reason?: string;
  name?: string;
  event_type?: number;
  trigger_metadata?: Record<string, any>;
  actions?: any[];
  enabled?: boolean;
  exempt_roles?: string[];
  exempt_channels?: string[];
}