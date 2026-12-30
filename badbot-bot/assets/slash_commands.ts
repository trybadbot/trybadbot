
import { updateGlobalCommands } from '../handlers/events/rawWS';
import fetch from 'node-fetch';
import bot from '../base/bot';
import config from '../base/config';
import Logger from '@ayanaware/logger';

const logger = Logger.get();
export default async function updateBotGlobalCommands(__: Function) {
	let slash_array = [
		//------------- utility -------------//
		{
			"name": "ping",
			"description": __("ping_description"),
		},
		//------//
		{
			"name": "daily",
			"description": __("daily_description"),
		},
		//------//
		{
			"name": "help",
			"description": __("help_description"),
			"type": 1,
			"options": [
				{
					"name": "command",
					"description": __("help_command_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "server",
			"description": __("server_description"),
		},
		//------//
		{
			"name": "roll",
			"description": __("roll_description"),
			"options": [
				{
					"name": "dice",
					"description": __("roll_dice"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "invite",
			"description": __("invite_description"),
		},
		//------//
		{
			"name": "title",
			"description": __("title_description"),
			"options": [
				{
					"name": "new_title",
					"description": __("new_title_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "slowmode",
			"description": __("slowmode_description"),
			"options": [
				{
					"name": "time",
					"description": __("slowmode_time_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "short",
			"description": __("short_description"),
			"options": [
				{
					"name": "url",
					"description": __("short_url"),
					"type": 3,
					required: true
				}
			]
		},
		//------//
		{
			"name": "roles",
			"description": __("roles_description"),
			"type": 1
		},
		//------//
		{
			"name": "avatar",
			"description": __("avatar_description"),
			"options": [
				{
					"name": "user",
					"description": __("avatar_user_description"),
					"type": 6 // USER
				},
				{
					"name": "type",
					"description": __("avatar_type_description"),
					"type": 3, // STRING
					"choices": [
						{
							"name": "Server",
							"value": "server"
						},
						{
							"name": "Banner",
							"value": "banner"
						}
					]
				}
			]
		},
		//------//
		{
			"name": "credits",
			"description": __("credits_description"),
			"options": [
				{
					"name": "user",
					"description": __("credits_user_description"),
					"type": 6,
				},
				{
					"name": "amount",
					"description": __("credits_amount_description"),
					"type": 3,
				},
				{
					"name": "comment",
					"description": __("credits_comment_description"),
					"type": 3,
				},
				{
					"name": "with_tax",
					"description": __("credits_with_tax_description"),
					"type": 5,
				}
			]
		},
		//------//
		{
			"name": "profile",
			"description": __("profile_description"),
			"options": [
				{
					"name": "user",
					"description": __("profile_user_description"),
					"type": 6,
				}
			]
		},
		//------//
		{
			"name": "rank",
			"description": __("rank_description"),
			"options": [
				{
					"name": "user",
					"description": __("rank_user_description"),
					"type": 6
				}
			]
		},
		//------//
		{
			"name": "user",
			"description": __("user_description"),
			"options": [
				{
					"name": "user",
					"description": __("user_user_description"),
					"type": 6
				}
			]
		},
		//------//
		// /top, /setxp and /setlevel are the only leveling commands restricted to Prime (2) and
		// Premium custom bots (>2). Each handler re-checks, because an already-registered global
		// command lingers until Discord propagates the new set.
		...(global.botnumber >= 2 ? [{
			"name": "top",
			"description": __("top_description"),
			"options": [
				{
					"name": "type",
					"description": __("top_type_description"),
					"type": 3,
					"choices": [
						{
							"name": __("text_value"),
							"value": "text"
						},
						{
							"name": __("voice_value"),
							"value": "voice"
						},
						...(global.botnumber > 1 ? [{
							"name": __("invite_value"),
							"value": "invites"
						}] : [])
					]
				},
				{
					"name": "duration",
					"description": __("top_duration_description"),
					"type": 3,
					"choices": [
						{
							"name": __("day_value"),
							"value": "day"
						},
						{
							"name": __("week_value"),
							"value": "week"
						},
						{
							"name": __("month_value"),
							"value": "month"
						}
					]
				},
				{
					"name": "page",
					"description": __("top_page_description"),
					"type": 4,
					"min_value": 1
				},
				{
					"name": "role",
					"description": __("top_role_description"),
					"type": 8
				}
			]
		}] : []),
		//------//
		{
			"name": "moveme",
			"description": __("moveme_description"),
			"type": 1,
			"options": [
				{
					"name": "input",
					"description": __("moveme_input_description"),
					"type": 3,
					"required": true
				}
			]
		},
		//--------///
		{
			"name": "color",
			"description": __("color_description"),
			"options": [
				{
					"name": "number_of_color",
					"description": __("color_number_description"),
					"type": 4,
					"required": true
				}
			]
		},
		{
			"name": "colors",
			"description": __("colors_description")
		},
		//------------- mod -------------//
		{
			"name": "points",
			"description": __("points_description"),
			"options": [
				{
					"name": "increase",
					"description": __("points_increase_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("points_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "points",
							"description": __("points_points_one"),
							"type": 4,
							"required": true
						}
					]
				},
				{
					"name": "decrease",
					"description": __("points_decrease_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("points_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "points",
							"description": __("points_points_two"),
							"type": 4,
							"required": true
						}
					]
				},
				{
					"name": "set",
					"description": __("points_set_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("points_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "points",
							"description": __("points_points_three"),
							"type": 4,
							"required": true
						}
					]
				},
				{
					"name": "reset",
					"description": __("points_reset_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("points_reset_user_description"),
							"type": 6
						}
					]
				},
				{
					"name": "list",
					"description": __("points_list_description"),
					"type": 1,
					"options": [
						{
							"name": "filter",
							"description": __("points_list_filter_description"),
							"type": 8
						},
						{
							"name": "page",
							"description": __("points_list_page_description"),
							"type": 4
						}
					]
				}
			]
		},
		//------//
		{
			"name": "move",
			"description": __("move_description"),
			"options": [
				{
					"name": "user",
					"description": __("move_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("move_user_description"),
							"type": 6,
							required: true
						},
						{
							"name": "channel",
							"description": __("move_channel_description"),
							"type": 7,
							"channel_types": [2]
						},
					]
				},
				{
					"name": "all",
					"description": __("move_all_description"),
					"type": 1,
					"options": [
						{
							"name": "channel",
							"description": __("move_channel_description"),
							"type": 7,
							"channel_types": [2]
						}
					]
				}
			]
		},
		//------//
		{
			"name": "warnings",
			"description": __("warnings_description"),
			"type": 1,
			"options": [
				{
					"name": "user",
					"description": __("warnings_user_description"),
					"type": 6
				},
				{
					"name": "page",
					"description": __("warnings_page_description"),
					"type": 4
				}
			]
		},
		//------//
		{
			"name": "warn_remove",
			"description": __("removewarn_description"),
			"options": [

				{
					"name": "input",
					"description": __("warn_remove_input_description"),
					"type": 3,
					"required": true

				}
			]
		},
		//------//
		{
			"name": "warn",
			"description": `⚠️ ` + __("warn_description"),
			"options": [
				{
					"name": "user",
					"description": __("warn_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "reason",
					"description": __("warn_reason_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "setnick",
			"description": __("setnick_description"),
			"type": 1,
			"options": [
				{
					"name": "user",
					"description": __("setnick_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "new_nick",
					"description": __("setnick_new_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "ban",
			"description": __("ban_description"),
			"type": 1,
			"options": [
				{
					"name": "user",
					"description": __("ban_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "time",
					"description": __("ban_time_description"),
					"type": 3
				},
				{
					"name": "reason",
					"description": __("ban_reason_description"),
					"type": 3
				},
				{
					"name": "bulk",
					"description": __("ban_user_description"),
					"type": 3,
				},
			]
		},
		{
			"name": "timeout",
			"description": `⏱️ ` + __("timeout_description"),
			"type": 1,
			"options": [
				{
					"name": "user",
					"description": __("timeout_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "time",
					"description": __("timeout_time_description"),
					"type": 3
				},
				{
					"name": "reason",
					"description": __("timeout_reason_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "unban",
			"description": __("unban_description"),
			"options": [
				{
					"name": "input",
					"description": __("unban_user_description"),
					"type": 3,
					"required": true
				}
			]
		},
		{
			"name": "untimeout",
			"description": __("untimeout_description"),
			"options": [
				{
					"name": "user",
					"description": __("untimeout_user_description"),
					"type": 6,
					"required": true
				}
			]
		},
		//------//
		{
			"name": "mute",
			"description": __("mute_description"),
			"options": [
				{
					"name": "text",
					"description": __("mute_text_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("mute_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "time",
							"description": __("mute_time_description"),
							"type": 3
						},
						{
							"name": "reason",
							"description": __("mute_reason_description"),
							"type": 3
						},
						{
							"name": "bulk",
							"description": __("mute_user_description"),
							"type": 3
						}
					]
				},
				{
					"name": "voice",
					"description": __("mute_voice_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("mute_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "time",
							"description": __("mute_time_description"),
							"type": 3
						},
						{
							"name": "reason",
							"description": __("mute_reason_description"),
							"type": 3
						},
						{
							"name": "bulk",
							"description": __("mute_user_description"),
							"type": 3
						}
					]
				}
			]
		},
		//------//
		{
			"name": "unmute",
			"description": __("unmute_description"),
			"options": [
				{
					"name": "text",
					"description": __("unmute_text_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("unmute_user_description"),
							"type": 6,
							"required": true
						}
					]
				},
				{
					"name": "voice",
					"description": __("unmute_voice_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("unmute_user_description"),
							"type": 6,
							"required": true
						}
					]
				},
			]
		},
		//------//
		{
			"name": "kick",
			"description": __("kick_description"),
			"options": [
				{
					"name": "user",
					"description": __("kick_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "reason",
					"description": __("kick_reason_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "vkick",
			"description": __("vkick_description"),
			"options": [
				{
					"name": "user",
					"description": __("vkick_user_description"),
					"type": 6,
					"required": true
				}
			]
		},
		//------//
		{
			"name": "lock",
			"description": `🔒 ` + __("lock_description"),
			"options": [
				{
					"name": "channel",
					"description": __("lock_channel_description"),
					"type": 7,
					"channel_types": [0]
				},
				{
					"name": "reason",
					"description": __("lock_channel_reason_description"),
					"type": 3
				}
			]
		},
		//------//
		{
			"name": "unlock",
			"description": `🔓 ` + __("unlock_description"),
			"options": [
				{
					"name": "channel",
					"description": __("unlock_channel_description"),
					"type": 7,
					"channel_types": [0]
				}
			]
		},
		//------//
		{
			"name": "clear",
			"description": __("clear_description"),
			"options": [
				{
					"name": "number_of_messages",
					"description": __("clear_NOM_description"),
					"type": 4,
					"min_value": 1,
					"required": true
				},
				{
					"name": "filter_by_user",
					"description": __("clear_FBU_description"),
					"type": 6
				},
				{
					"name": "filter_by_role",
					"description": __("clear_FBR_description"),
					"type": 8
				},
				{
					"name": "filter_by_bots",
					"description": __("clear_FBB_description"),
					"type": 5
				},
			]
		},
		//------//
		{
			"name": "temp",
			"description": __("temp_description"),
			"options": [
				{
					"name": "on",
					"description": __("temp_on_description"),
					"type": 1
				},
				{
					"name": "off",
					"description": __("temp_off_description"),
					"type": 1
				},
				{
					"name": "time",
					"description": __("temp_time_description"),
					"type": 1,
					"options": [
						{
							"name": "seconds",
							"description": __("temp_seconds_description"),
							"type": 4,
							"required": true
						}
					]
				},
				{
					"name": "max",
					"description": __("temp_max_description"),
					"type": 1,
					"options": [
						{
							"name": "number",
							"description": __("temp_max_number_description"),
							"type": 4,
							"required": true
						}
					]
				}
			]
		},
		//------//
		{
			"name": "role",
			"description": __("role_description"),
			"options": [
				{
					"name": "give",
					"description": __("role_gives_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("role_give_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "role",
							"description": __("role_give_role_description"),
							"type": 8,
							"required": true
						},
						{
							"name": "bulk",
							"description": __("role_give_user_description"),
							"type": 3,
						},
					]
				},
				{
					"name": "remove",
					"description": __("role_removes_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("role_remove_user_description"),
							"type": 6,
							"required": true
						},
						{
							"name": "role",
							"description": __("role_remove_role_description"),
							"type": 8,
							"required": true
						},
						{
							"name": "bulk",
							"description": __("role_remove_user_description"),
							"type": 3,
						},
					]
				},
				{
					"name": "multiple",
					"description": __("role_multiple_description"),
					"type": 1,
					"options": [
						{
							"name": "give_or_remove",
							"description": __("role_pick_type_description"),
							"type": 3,
							"choices": [
								{
									"name": __("give_value"),
									"value": "give",
								},
								{
									"name": __("remove_value"),
									"value": "remove",
								}
							],
							required: true
						},
						{
							"name": "role",
							"description": __("role_multiple_role_description"),
							"type": 8,
							required: true
						},
						{
							"name": "pick_type",
							"description": __("role_pick_type_description"),
							"type": 3,
							"choices": [
								{
									"name": __("all_value"),
									"value": "all",
								},
								{
									"name": __("bots_value"),
									"value": "bots",
								},
								{
									"name": __("humans_value"),
									"value": "humans",
								},
								{
									"name": __("humans_role"),
									"value": "role",
								},
							],
							required: true
						},
						{
							"name": "required_role",
							"description": __("role_multiple_role_description"),
							"type": 8,
						},
					]
				}
			]
		},
		{
			"name": "setcolor",
			"description": __("setcolor_description"),
			"options": [
				{
					"name": "role",
					"description": __("setcolor_role_description"),
					"type": 8,
					"required": true
				},
				{
					"name": "hex_code",
					"description": __("setcolor_hex_description"),
					"type": 3,
					"required": true
				}
			]
		},
		{
			"name": "setlang",
			"description": __("setlang_description"),
			"type": 1,
			"options": [
				{
					"name": "language",
					"description": __("setlang_language_description"),
					"type": 3,
					required: true
				}
			]
		},
		// ------------- //
		{
			"name": "reset",
			"description": __("reset_description"),
			"type": 1,
			"options": [
				{
					"name": "type",
					"description": __("reset_type_description"),
					"type": 3,
					"choices": [
						{
							"name": __("text_value"),
							"value": "text"
						},
						{
							"name": __("voice_value"),
							"value": "voice"
						},
						...(global.botnumber > 1 ? [{
							"name": __("invite_value"),
							"value": "invites"
						}] : []),
						...(global.botnumber > 1 ? [{
							"name": __("limits_value"),
							"value": "limits"
						}] : [])
					],
					"required": true
				},
				{
					"name": "target",
					"description": __("reset_user_description"),
					"type": 9,
					"required": true
				}
			]
		},
		// ------------- //
		{
			"name": "vip",
			"description": __("vip_description"),
			"options": [
				...(global.botnumber > 2 ? [{
					"name": "username",
					"description": __("vip_username_description"),
					"type": 1,
					"options": [
						{
							"name": "name",
							"description": __("vip_username_name_description"),
							"type": 3,
							"min_length": 2,
							"max_length": 32,
							"required": true
						}
					]
				}] : []),
				...(global.botnumber > 2 ? [{
					"name": "status",
					"description": __("vip_status_description"),
					"type": 1,
					"options": [
						{
							"name": "status",
							"description": __("vip_status_status_description"),
							"type": 3,
							"required": true
						}
					]
				}] : []),
				{
					"name": "move",
					"description": __("vip_move_description"),
					"type": 1,
					"options": [
						...(global.botnumber <= 2 ? [{
							"name": "number",
							"description": __("vip_move_number_description"),
							"type": 3,
							required: true
						}] : [])
					]
				},
				...(global.botnumber > 2 ? [{
					"name": "restart",
					"description": __("vip_restart_description"),
					"type": 1
				}] : []),
				...(global.botnumber > 2 ? [{
					"name": "avatar",
					"description": __("vip_avatar_description"),
					"type": 1,
					"options": [
						{
							"name": "url",
							"description": __("vip_avatar_url_description"),
							"type": 3,
							"required": true
						}
					]
				}] : []),
				{
					"name": "transfer",
					"description": __("vip_transfer_description"),
					"type": 1,
					"options": [
						...(global.botnumber <= 2 ? [{
							"name": "number",
							"description": __("vip_move_number_description"),
							"type": 3,
							"required": true
						}] : []),
						{
							"name": "user",
							"description": __("vip_transfer_user_description"),
							"type": 6,
							"required": true
						}
					]
				},
				...(global.botnumber >= 2 ? [{
					"name": "whitelist",
					"description": __("vip_whitelist_description"),
					"type": 1,
					"options": [
						{
							"name": "user",
							"description": __("vip_whitelist_user_description"),
							"type": 6,
							"required": false
						}
					]
				}] : []),
				...(global.botnumber >= 2 ? [{
					"name": "info",
					"description": __("vip_description"),
					"type": 1
				}] : [])
			]
		},
		// ------- //
		...(global.botnumber >= 2 ? [{
			"name": "setxp",
			"description": __("setxp_description"),
			"options": [
				{
					"name": "user",
					"description": __("setxp_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "type",
					"description": __("setxp_type_description"),
					"type": 3,
					"choices": [
						{
							"name": __("text_value"),
							"value": "text"
						},
						{
							"name": __("voice_value"),
							"value": "voice"
						}
					],
					"required": true
				},
				{
					"name": "xp",
					"description": __("setxp_xp_description"),
					"type": 4,
					"required": true
				}
			]
		}] : []),
		...(global.botnumber >= 2 ? [{
			"name": "setlevel",
			"description": __("setlevel_description"),
			"options": [
				{
					"name": "user",
					"description": __("setlevel_user_description"),
					"type": 6,
					"required": true
				},
				{
					"name": "type",
					"description": __("setlevel_type_description"),
					"type": 3,
					"choices": [
						{
							"name": __("text_value"),
							"value": "text"
						},
						{
							"name": __("voice_value"),
							"value": "voice"
						}
					],
					"required": true
				},
				{
					"name": "level",
					"description": __("setlevel_level_description"),
					"type": 4,
					"required": true
				}
			]
		}] : []),
		{
			"name": "vote",
			"description": __("vote_description")
		},
		...(global.botnumber > 1 ? [{
			"name": "rolekick",
			"description": __("rolekick_description"),
			"options": [
				{
					"name": "role",
					"description": __("rolekick_role_description"),
					"type": 8,
					"required": true
				},
				{
					"name": "exclude",
					"description": __("rolekick_exclude_description"),
					"type": 8
				}
			]
		}] : []),
		{
			"name": "rep",
			"description": __("rep_description"),
			"options": [
				{
					"name": "user",
					"description": __("rep_user_description"),
					"type": 6,
					"required": true
				}
			]
		}
		//------//
	].map(c => ({...c, type: c.type || 1, description: c.description.substring(0,100)}));

	// A global command PUT is a bulk overwrite. Never send an empty array (it would delete every
	// command), and never let a transient 429/5xx/proxy failure silently drop the set with no retry —
	// that is why commands "disappear" and don't come back until the next full restart.
	if (!Array.isArray(slash_array) || slash_array.length === 0) {
		logger.error('[slash] refusing to register: empty command array');
		return false;
	}

	const maxAttempts = 5;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		try {
			await updateGlobalCommands(slash_array);
			logger.info(`[slash] registered ${slash_array.length} global commands (attempt ${attempt})`);
			break;
		} catch (err: any) {
			if (attempt === maxAttempts) {
				logger.error(`[slash] global command registration FAILED after ${maxAttempts} attempts: ${err?.message || err}`);
				return false;
			}
			const retryAfter = Number(err?.response?.retry_after ?? err?.retryAfter ?? 0);
			const backoff = retryAfter > 0 ? retryAfter * 1000 : Math.min(2 ** attempt * 1000, 30000);
			logger.warn(`[slash] registration attempt ${attempt} failed (${err?.message || err}); retrying in ${backoff}ms`);
			await new Promise((r) => setTimeout(r, backoff));
		}
	}

	if(global.botnumber === 1 && config.discordBotList) fetch(`https://discordbotlist.com/api/v1/bots/${bot.user.id}/commands`, {
		method: "POST",
		headers: {
			'Authorization': "Bot " + config.discordBotList,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(slash_array)
	}).then(res => res.json()).then((data) => {
		logger.info(`======== DiscordBotList ${data}`)
	}).catch(err => logger.error("======== DiscordBotList Error", err))

	return true;
};