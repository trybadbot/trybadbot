import { EditorContent } from "../assets/Editor";
import { TempChannelSettings } from "./temp-voice";

export interface AutoResponseResponse {
  trigger: string;
  response: string[];
  wildcard?: boolean;
  send_as_reply?: boolean;
  ping_the_author?: boolean;
  enabledRoles?: string[];
  disabledRoles?: string[];
  disabledChannels?: string[];
  enabledChannels?: string[];
  disabled?: boolean;
}

export interface MessageBuilder {
    id: string;
    guild: string;
    embedId?: string;
    messageId?: string;
    channelId?: string;
    responses?: string;
}

export interface MessageBuilderReactions {
    emoji: { custom: boolean, id: string, native: string, name: string };
    label: string;
    placeholder?: string;
    style: 1 | 2 | 3 | 4,
    type: 2 | 3;
    response: EditorContent;
    id: string;
    options: {
        label: string;
        description?: string;
        emoji: { custom: boolean, id: string, native: string, name: string };
        response: EditorContent;
        id: string;
    }[]
}

export interface GuildResult {
    botnumber : number;
    language : string;
    prefix: string;
    name: string;
    blacklist: number;
    modules: {
        reaction_roles: boolean;
        auto_responder: boolean;
        mod: boolean;
        utility: boolean;
        leveling: boolean;
        logs: boolean;
        protection: boolean;
        starboard: boolean;
        colors: boolean;
        "temp-module"?: boolean;
        [key: string]: boolean | undefined;
    }
    reaction_roles ?: {
        
    }
    responses ?: AutoResponseResponse[];
    logs2 ?: any,
    deleted ?: any;
    protection:{
        bot_given: "permissions_all" | "remove_admin_bot" | "kick";
        whitelist_bots: string[];
        roles: {[roleID: string] : any}
    }
    commands: {
        ban: {
            reasons: any,
            defaultTimeType: string,
            deleteHistory: number
        },
        temp?: {
            deleteCommandMsg?: boolean,
            deleteReply?: boolean,
            deletewithinvocation?: boolean
        },
        [key: string]: any
    },
    moderation: {
        roles: string[]
    }
    auto_mod: any,
    leveling: {
        no_xp_channels: string[],
        no_xp_roles: string[]
    },
    temp: TempChannelSettings
    starboard: {
        name: string;
        channel: string;
        allowed_roles: string[];
        allowed_channels: string[];
        reaction_count: number;
        content: EditorContent;
        emoji?: { custom: boolean, name: string, id: string, native: string };
        react_to_starboard: boolean;
        ignore_self_reaction: boolean;
    }[]
    message_builder: MessageBuilder[]
}
