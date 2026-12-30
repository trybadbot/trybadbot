import React, { useState, useEffect, useContext, useCallback } from 'react';
import { useRouter } from 'next/router';
import { Context } from '@script/_context';
import strings from '@script/locale';
import axios from 'axios';
import debounce from 'lodash/debounce';
import { ArrowRight2, Heart } from 'iconsax-react';

export default function Dashboard() {
    const router = useRouter();
    const { guild, setGuild } = useContext(Context);
    const [searchQuery, setSearchQuery] = useState('');
    const [favoritePlugins, setFavoritePlugins] = useState([]);

    useEffect(() => {
        if (!guild?.id) return;
        const storageKey = `favorite_plugins_${guild.id}`;
        const savedFavorites = localStorage.getItem(storageKey);
        if (savedFavorites) {
            try {
                setFavoritePlugins(JSON.parse(savedFavorites));
            } catch (err) {
                console.error('Failed to parse favorite plugins from localStorage:', err);
                localStorage.removeItem(storageKey);
                setFavoritePlugins([]);
            }
        }
    }, [guild?.id]);

    const updateModuleAPI = useCallback(
        debounce((moduleId, enabled) => {
            axios
                .put(`/guilds/${guild.id}/modules/${encodeURIComponent(moduleId)}`, {
                    enabled: enabled,
                })
                .catch((err) => {
                    console.error('Failed to update module:', err);
                    setGuild((prev) => ({
                        ...prev,
                        modules: {
                            ...prev.modules,
                            [moduleId]: !enabled,
                        },
                    }));
                });
        }, 800),
        [guild],
    );

    const PLUGINS = [
        {
            id: 'overview',
            name: strings.OVERVIEW || 'Overview',
            tag: 'General',
            description: 'Get main information about your server settings',
            icon: 'fas fa-eye',
            href: '',
        },
        {
            id: 'settings',
            name: strings.server_settings || 'Server Settings',
            tag: 'General',
            description: 'Manage your server settings',
            icon: 'fas fa-cog',
            href: 'settings',
        },
        {
            id: 'embed',
            name: strings.embeder || 'Embed Messages',
            tag: 'General',
            description: 'Create and manage embed messages',
            icon: 'fas fa-window-restore',
            href: 'embed',
        },
        {
            id: 'premium',
            name: strings.get_premium || 'Premium',
            tag: 'General',
            description: 'Control your premium subscription',
            icon: 'fas fa-chevron-circle-up',
            href: 'premium',
        },
        {
            id: 'utility',
            name: strings.Utility || 'Utility',
            tag: 'Modules',
            description: 'Utility commands and features',
            icon: 'fas fa-sun',
            href: 'utility',
            isModule: true,
        },
        {
            id: 'mod',
            name: strings.Moderation || 'Moderation',
            tag: 'Modules',
            description: 'Moderation tools and commands',
            icon: 'fas fa-tasks',
            href: 'mod',
            isModule: true,
        },
        {
            id: 'automod',
            name: strings.automod || 'Auto Moderation',
            tag: 'Modules',
            description: 'Automatic moderation features',
            icon: 'fas fa-robot',
            href: 'automod',
            isModule: true,
        },
        {
            id: 'welcomer',
            name: strings.WELCOMER || 'Welcomer',
            tag: 'Modules',
            description: 'Welcome new members automatically',
            icon: 'fas fa-hand-paper',
            href: 'welcomer',
            isModule: true,
        },
        {
            id: 'auto_responder',
            name: strings.AUTO_RESPONDER || 'Auto Responder',
            tag: 'Modules',
            description: 'Automatic message responses',
            icon: 'fas fa-paper-plane',
            href: 'auto_responder',
            isModule: true,
        },
        {
            id: 'leveling',
            name: strings.index_card3_title || 'Leveling',
            tag: 'Modules',
            description: 'XP and leveling system',
            icon: 'fas fa-sort-amount-up',
            href: 'leveling',
            isModule: true,
        },
        {
            id: 'autoroles',
            name: strings.AUTO_ROLES || 'Auto Roles',
            tag: 'Modules',
            description: 'Automatic role assignment',
            icon: 'fas fa-medal',
            href: 'autoroles',
            isModule: true,
        },
        {
            id: 'logs',
            name: strings.Logs || 'Logs',
            tag: 'Modules',
            description: 'Server activity logging',
            icon: 'fas fa-history',
            href: 'logs',
            isModule: true,
        },
        {
            id: 'colors',
            name: strings.Colors || 'Colors',
            tag: 'Modules',
            description: 'Color role management',
            icon: 'fas fa-palette',
            href: 'colors',
            isModule: true,
        },
        {
            id: 'reaction_roles',
            name: strings.reaction_roles || 'Reaction Roles',
            tag: 'Modules',
            description: 'Role assignment via reactions',
            icon: 'fas fa-grin-wink',
            href: 'reaction_roles',
            isModule: true,
        },
        {
            id: 'starboard',
            name: strings.starboard || 'Starboard',
            tag: 'Modules',
            description: 'Highlight starred messages',
            icon: 'fa-solid fa-star',
            href: 'starboard',
            isModule: true,
        },
        {
            id: 'temp-module',
            name: strings.temp_channel_module || 'Temporary Channels',
            tag: 'Modules',
            description: 'Create temporary voice channels',
            icon: 'fa-solid fa-square-plus',
            href: 'temporary-channel',
            isModule: true,
        },
        {
            id: 'link',
            name: strings.Link || 'Link',
            tag: 'Premium Modules',
            description: 'Link management features',
            icon: 'fas fa-link',
            href: 'temp_link',
            isModule: true,
            isPremium: true,
        },
        {
            id: 'statistics_channels',
            name: strings.statistics_channels || 'Statistics Channels',
            tag: 'Premium Modules',
            description: 'Display server statistics in channels',
            icon: 'fas fa-chart-line',
            href: 'statistics_channels',
            isModule: true,
            isPremium: true,
        },
        {
            id: 'anti_raid',
            name: strings.anti_raid || 'Anti Raid',
            tag: 'Premium Modules',
            description: 'Protection against raids',
            icon: 'fas fa-hand-paper',
            href: 'anti_raid',
            isModule: true,
            isPremium: true,
        },
        {
            id: 'protection',
            name: strings.protection || 'Protection',
            tag: 'Premium Modules',
            description: 'Advanced server protection',
            icon: 'fas fa-shield-alt',
            href: 'protection',
            isModule: true,
            isPremium: true,
        },
        {
            id: 'notifications_twitch',
            name: strings.twitch || 'Twitch',
            tag: 'Notifications',
            description: 'Twitch stream notifications',
            icon: 'fab fa-twitch',
            href: 'notifications/twitch',
            isModule: true,
        },
        {
            id: 'notifications_youtube',
            name: strings.youtube || 'YouTube',
            tag: 'Notifications',
            description: 'YouTube video notifications',
            icon: 'fab fa-youtube',
            href: 'notifications/youtube',
            isModule: true,
        },
        {
            id: 'panel_logs',
            name: strings.PANEL_LOGS || 'Panel Logs',
            tag: 'Others',
            description: 'Dashboard activity logs',
            icon: 'fas fa-wrench',
            href: 'panel_logs',
        },
        {
            id: 'mod_actions',
            name: strings.mod_actions || 'Mod Actions',
            tag: 'Others',
            description: 'Moderation action history',
            icon: 'fas fa-file-alt',
            href: 'mod_actions',
        },
    ];

    const togglePlugin = (pluginId) => {
        if (!guild?.id) return;
        const currentState = guild?.modules?.[pluginId];
        const isCurrentlyEnabled = currentState === undefined || currentState === true;
        const newState = !isCurrentlyEnabled;

        setGuild({
            ...guild,
            modules: {
                ...guild.modules,
                [pluginId]: newState,
            },
        });
        updateModuleAPI(pluginId, newState);
    };

    const toggleFavorite = (pluginId) => {
        if (!guild?.id) return;

        let newFavorites;
        if (favoritePlugins.includes(pluginId)) {
            newFavorites = favoritePlugins.filter((id) => id !== pluginId);
        } else {
            newFavorites = [...favoritePlugins, pluginId];
        }

        setFavoritePlugins(newFavorites);
        localStorage.setItem(`favorite_plugins_${guild.id}`, JSON.stringify(newFavorites));
    };

    const filteredPlugins = PLUGINS.filter(
        (plugin) =>
            plugin.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            plugin.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
            plugin.tag.toLowerCase().includes(searchQuery.toLowerCase()),
    );

    const favoritePluginsList = filteredPlugins.filter((plugin) => favoritePlugins.includes(plugin.id));

    const groupedPlugins = filteredPlugins.reduce((acc, plugin) => {
        const category = plugin.tag;
        if (!acc[category]) {
            acc[category] = [];
        }
        acc[category].push(plugin);
        return acc;
    }, {});

    Object.keys(groupedPlugins).forEach((category) => {
        groupedPlugins[category].sort((a, b) => {
            const aIsFavorite = favoritePlugins.includes(a.id);
            const bIsFavorite = favoritePlugins.includes(b.id);
            if (aIsFavorite && !bIsFavorite) return -1;
            if (!aIsFavorite && bIsFavorite) return 1;
            return 0;
        });
    });

    const categoryOrder = ['General', 'Modules', 'Premium Modules', 'Notifications', 'Others'];
    const sortedCategories = Object.keys(groupedPlugins).sort((a, b) => {
        const aIndex = categoryOrder.indexOf(a);
        const bIndex = categoryOrder.indexOf(b);
        return aIndex - bIndex;
    });

    return (
        <>
            <div className="tw-mt-4">
                <div className="tw-mt-8 tw-flex tw-flex-row tw-items-center tw-justify-between sm:tw-flex-col sm:tw-items-start">
                    <h1 className="tw-mb-4 tw-text-2xl  tw-font-bold tw-text-white">Fast Access</h1>
                    <div className="tw-w-[32.5%] sm:tw-w-full">
                        <input
                            style={{ border: '1px solid #373740' }}
                            type="text"
                            placeholder="Search plugins..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="tw-w-full tw-rounded-md tw-bg-grey-4/80 tw-p-3 tw-outline-none"
                        />
                    </div>
                </div>
                {filteredPlugins.length === 0 ? (
                    <div className="tw-py-10 tw-text-center">
                        <p className="tw-text-lg tw-text-white/50">No plugins found matching "{searchQuery}"</p>
                    </div>
                ) : (
                    <div className="tw-mt-5">
                        {favoritePluginsList.length > 0 && (
                            <div className="tw-mb-8">
                                <div className="tw-mb-4 tw-flex tw-items-center tw-justify-between">
                                    <h2 className="tw-flex tw-items-center tw-gap-2 tw-text-xl tw-font-semibold tw-text-white">
                                        <Heart size="20" color="#FF2B52" variant="Bold" />
                                        Favorites
                                    </h2>
                                    <span className="tw-text-sm tw-text-white/50">
                                        {favoritePluginsList.length} plugins
                                    </span>
                                </div>
                                <div className="tw-grid tw-grid-cols-3 tw-gap-4 sm:tw-grid-cols-1">
                                    {favoritePluginsList.map((plugin) => {
                                        const isEnabled =
                                            guild?.modules?.[plugin.id] === undefined ||
                                            guild?.modules?.[plugin.id] === true;
                                        const isFavorite = favoritePlugins.includes(plugin.id);

                                        return (
                                            <div
                                                key={plugin.id}
                                                style={{ border: '1px solid #373740' }}
                                                className="tw-flex tw-h-max tw-w-full tw-flex-col tw-gap-4 tw-rounded-md tw-bg-grey-4/80 tw-p-6"
                                            >
                                                <div className="tw-flex tw-items-start tw-justify-between">
                                                    <div className="tw-flex tw-items-center tw-gap-4">
                                                        <div className="flex tw-h-max tw-w-max tw-items-center tw-justify-center tw-rounded-md tw-bg-grey-2/80 tw-p-3">
                                                            <i
                                                                className={`${plugin.icon} tw-text-[20px] tw-text-white/70`}
                                                            ></i>
                                                        </div>
                                                        <div className="gap-1 tw-flex tw-h-max tw-flex-col">
                                                            <p
                                                                style={{ margin: 0 }}
                                                                className="tw-text-[1rem] tw-font-normal tw-text-white"
                                                            >
                                                                {plugin.name}
                                                            </p>
                                                            <div className="tw-flex tw-items-center tw-gap-1">
                                                                <Heart size="12" color="#FF2B52" variant="Bold" />
                                                                <span className="tw-text-xs tw-text-[#FF2B52]">
                                                                    Favorite
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="tw-flex tw-items-center tw-gap-2">
                                                        <div
                                                            onClick={() => toggleFavorite(plugin.id)}
                                                            className="tw-flex tw-w-max tw-cursor-pointer tw-items-center tw-rounded-md tw-bg-[#FF2B52] tw-p-2 tw-text-[1rem] tw-transition-all tw-duration-300"
                                                        >
                                                            <Heart size="16" color="#FFFFFF" variant="Bold" />
                                                        </div>
                                                        {plugin.isModule && (
                                                            <div
                                                                onClick={() => togglePlugin(plugin.id)}
                                                                className={`${
                                                                    isEnabled
                                                                        ? 'tw-bg-[#5E5AF2]'
                                                                        : 'tw-bg-grey-2/65 hover:tw-bg-grey-2/90'
                                                                } tw-flex tw-w-max tw-cursor-pointer tw-items-center tw-rounded-md tw-p-2 tw-text-[1rem] tw-transition-all tw-duration-300`}
                                                            >
                                                                <i
                                                                    className={`fa-solid fa-check ${
                                                                        isEnabled
                                                                            ? 'tw-text-[#FFFFFF]'
                                                                            : 'tw-text-white/40'
                                                                    }`}
                                                                ></i>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="tw-mt-3 tw-flex tw-h-max tw-flex-col">
                                                    <p className="tw-text-white/85">{plugin.description}</p>
                                                    <button
                                                        onClick={() =>
                                                            router.push(
                                                                `/server/${guild?.id || router.query.guild_id}/${
                                                                    plugin.href
                                                                }`,
                                                            )
                                                        }
                                                        className="btn border tw-mt-3 tw-flex tw-w-full tw-items-center tw-justify-center tw-gap-2 tw-rounded-md tw-border-grey-2 tw-bg-grey-3 tw-p-2 tw-text-white"
                                                    >
                                                        Visit
                                                        <ArrowRight2 size="15" color="#FFFFFF" variant="TwoTone" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {sortedCategories.map((category) => (
                            <div key={category} className="tw-mb-8">
                                <div className="tw-mb-4 tw-flex tw-items-center tw-justify-between">
                                    <h2 className="tw-text-xl tw-font-semibold tw-text-white">{category}</h2>
                                    <span className="tw-text-sm tw-text-white/50">
                                        {groupedPlugins[category].length} plugins
                                    </span>
                                </div>
                                <div className="tw-grid tw-grid-cols-3 tw-gap-4 sm:tw-grid-cols-1">
                                    {groupedPlugins[category].map((plugin) => {
                                        const isEnabled =
                                            guild?.modules?.[plugin.id] === undefined ||
                                            guild?.modules?.[plugin.id] === true;
                                        const isFavorite = favoritePlugins.includes(plugin.id);

                                        return (
                                            <div
                                                key={plugin.id}
                                                style={{ border: '1px solid #373740' }}
                                                className="tw-flex tw-h-max tw-w-full tw-flex-col tw-gap-4 tw-rounded-md tw-bg-grey-4/80 tw-p-6"
                                            >
                                                <div className="tw-flex tw-items-start tw-justify-between">
                                                    <div className="tw-flex tw-items-center tw-gap-4">
                                                        <div className="flex tw-h-max tw-w-max tw-items-center tw-justify-center tw-rounded-md tw-bg-grey-2/80 tw-p-3">
                                                            <i
                                                                className={`${plugin.icon} tw-text-[20px] tw-text-white/70`}
                                                            ></i>
                                                        </div>
                                                        <div className="gap-1 tw-flex tw-h-max tw-flex-col">
                                                            <p
                                                                style={{ margin: 0 }}
                                                                className="tw-text-[1rem] tw-font-normal tw-text-white"
                                                            >
                                                                {plugin.name}
                                                            </p>
                                                            {isFavorite && (
                                                                <div className="tw-flex tw-items-center tw-gap-1">
                                                                    <Heart size="12" color="#FF2B52" variant="Bold" />
                                                                    <span className="tw-text-xs tw-text-[#FF2B52]">
                                                                        Favorite
                                                                    </span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="tw-flex tw-items-center tw-gap-2">
                                                        <div
                                                            onClick={() => toggleFavorite(plugin.id)}
                                                            className={`${
                                                                isFavorite
                                                                    ? 'tw-bg-[#FF2B52]'
                                                                    : 'tw-bg-grey-2/65 hover:tw-bg-grey-2/90'
                                                            } tw-flex tw-w-max tw-cursor-pointer tw-items-center tw-rounded-md tw-p-2 tw-text-[1rem] tw-transition-all tw-duration-300`}
                                                        >
                                                            {isFavorite ? (
                                                                <Heart size="16" color="#FFFFFF" variant="Bold" />
                                                            ) : (
                                                                <Heart
                                                                    size="16"
                                                                    color="#FFFFFF"
                                                                    variant="Linear"
                                                                    className="tw-opacity-40"
                                                                />
                                                            )}
                                                        </div>
                                                        {plugin.isModule && (
                                                            <div
                                                                onClick={() => togglePlugin(plugin.id)}
                                                                className={`${
                                                                    isEnabled
                                                                        ? 'tw-bg-[#5E5AF2]'
                                                                        : 'tw-bg-grey-2/65 hover:tw-bg-grey-2/90'
                                                                } tw-flex tw-w-max tw-cursor-pointer tw-items-center tw-rounded-md tw-p-2 tw-text-[1rem] tw-transition-all tw-duration-300`}
                                                            >
                                                                <i
                                                                    className={`fa-solid fa-check ${
                                                                        isEnabled
                                                                            ? 'tw-text-[#FFFFFF]'
                                                                            : 'tw-text-white/40'
                                                                    }`}
                                                                ></i>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="tw-mt-3 tw-flex tw-h-max tw-flex-col">
                                                    <p className="tw-text-white/85">{plugin.description}</p>
                                                    <button
                                                        onClick={() =>
                                                            router.push(
                                                                `/server/${guild?.id || router.query.guild_id}/${
                                                                    plugin.href
                                                                }`,
                                                            )
                                                        }
                                                        className="btn border tw-mt-3 tw-flex tw-w-full tw-items-center tw-justify-center tw-gap-2 tw-rounded-md tw-border-grey-2 tw-bg-grey-3 tw-p-2 tw-text-white"
                                                    >
                                                        Visit
                                                        <ArrowRight2 size="15" color="#FFFFFF" variant="TwoTone" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}
