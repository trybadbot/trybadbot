import GuildAuditLogEntry from '../../../base/eris';
import { guildBanAdd, guildBanRemove } from './bans';
import { channelCreate, channelDelete, channelUpdate } from './channels';
import { kickMemberHandler } from './kick';
// import { messageDelete } from './messages';
import { overwriteDelete, overwriteUpdate } from './overwrites';
import { guildRoleCreate, guildRoleDelete, guildRoleUpdate } from './roles';

export const AUDIT_LOG_EVENT_HANDLERS: Map<number, (log: GuildAuditLogEntry) => Promise<unknown>> = new Map([]);

AUDIT_LOG_EVENT_HANDLERS.set(10, channelCreate);
AUDIT_LOG_EVENT_HANDLERS.set(11, channelUpdate);
AUDIT_LOG_EVENT_HANDLERS.set(12, channelDelete);
// Always sends 0 allow 0 deny so not useful. Sends a following UPDATE which has details.
// AUDIT_LOG_EVENT_HANDLERS.set(13, overwriteCreate);
AUDIT_LOG_EVENT_HANDLERS.set(14, overwriteUpdate);
AUDIT_LOG_EVENT_HANDLERS.set(15, overwriteDelete);

AUDIT_LOG_EVENT_HANDLERS.set(20, kickMemberHandler);
AUDIT_LOG_EVENT_HANDLERS.set(22, guildBanAdd);
AUDIT_LOG_EVENT_HANDLERS.set(23, guildBanRemove);

AUDIT_LOG_EVENT_HANDLERS.set(30, guildRoleCreate);
AUDIT_LOG_EVENT_HANDLERS.set(31, guildRoleUpdate);
AUDIT_LOG_EVENT_HANDLERS.set(32, guildRoleDelete);

// AUDIT_LOG_EVENT_HANDLERS.set(72, messageDelete);
