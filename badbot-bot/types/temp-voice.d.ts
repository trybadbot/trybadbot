/**
 * TempVoice/Temporary Channel Type Definitions
 *
 * PANEL ACCESS RULES:
 * - The interface panel ONLY works in channels created via the Temporary Channel feature
 * - Channels are tracked in Redis: `tempChannels_${guildId}` hash (channelId -> ownerId)
 * - Only the CREATOR of the temp channel (owner stored in Redis) can use the panel buttons
 * - The CREATOR must be PRESENT in the channel to control it - if they leave, they lose control
 * - Regular voice channels should NOT allow panel functionality
 *
 * PERMISSION CHECK FLOW (for interaction handlers):
 * 1. Verify channel is a temp channel (exists in Redis hash)
 * 2. Get owner ID from Redis: `redis.hget(tempChannels_${guildId}, channelId)`
 * 3. Verify interaction user is the owner
 * 4. Verify owner is currently in the channel (check voiceMembers)
 * 5. If any check fails, reject with appropriate error message
 *
 * PREMIUM REQUIREMENT:
 * - TempVoice requires Premium Tier 1 (Prime) or higher
 * - Bot instances 3+ (dedicated premium) always have access
 */

export type TempVoiceButtonId =
  | 'name' | 'limit' | 'privacy' | 'chat' | 'trust' | 'untrust'
  | 'kick' | 'region' | 'block' | 'unblock' | 'claim' | 'transfer' | 'delete';

export interface TempVoiceButton {
  readonly id: TempVoiceButtonId;
  enabled: boolean;
}

export interface TempVoiceEmbedData {
  type: 'embed' | 'message';
  content: string;
  embed: {
    title?: string;
    description?: string;
    author: { name: string; icon_url: string; url: string };
    url?: string;
    image: { url: string };
    thumbnail: { url: string };
    color?: number;
    footer: { text: string; icon_url: string };
    fields: Array<{ name: string; value: string; inline?: boolean }>;
  };
}

/**
 * Interface panel configuration for temp channel management
 * The panel is sent when a temp channel is created and allows the owner to manage their channel
 */
export interface TempVoiceInterface {
  embedData: TempVoiceEmbedData;
  buttons: TempVoiceButton[];
}

export interface TempChannelSettings {
  /** The trigger channel ID - users join this to create a temp channel */
  new_id: string;
  /** The category ID where temp channels are created */
  parentID: string;
  /** Maximum number of temp channels per user */
  max: number;
  /** Seconds to wait before deleting an empty temp channel */
  time: number;
  /** User limit for created temp channels (0 = unlimited) */
  users: number;
  /** Optional interface panel configuration */
  interface?: TempVoiceInterface;
}

/** Array of all valid TempVoice button IDs for validation */
export declare const TEMP_VOICE_BUTTON_IDS: readonly TempVoiceButtonId[];
