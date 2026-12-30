export type GuildSettings = Partial<Omit<
    Guild,
    | 'modules'
    | 'welcome_2_settings'
    | 'logs2'
    | 'colors'
    | 'linksettings'
    | 'automod'
    | 'responses'
    | 'commands'
    | 'voice_online'
    | 'temp'
    | 'moderation'
    | 'protection'
    | 'auto_mod'
    | 'music'
    | 'autoroles'
    | 'leveling'
    | 'reaction_roles'
    | 'anti_raid'
>> & {
    modules?: any;
    welcome_2_settings?: any;
    logs2?: any;
    colors?: any;
    linksettings?: any;
    automod?: any;
    responses?: any[];
    commands?: any;
    voice_online?: any;
    temp?: any;
    moderation?: any;
    protection?: any;
    auto_mod?: any;
    music?: any;
    autoroles?: any;
    leveling?: any;
    reaction_roles?: any[];
    anti_raid?: any;
    twitch_notifications?: any[];
    starboard?: any[];
    message_builder?: any[];
};
