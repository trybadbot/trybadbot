const checkAllow = require('../../assets/command_allow');
const getTargetMember = require('../../assets/get_target_member');
const AutoDelete = require('../../assets/auto_delete');
const logs = require('../../assets/logs').default;
const bot = require("../../base/bot");

let waiting = {};
let findChannel = (__,searchfor,msg,channeltype,result) => {
    searchfor = searchfor.trim();
    let channel = msg.channel.guild.channels.find((c) => {
        if(c.type == channeltype) {
            if(c.name.toLowerCase() == searchfor && (c.permissionsOf(msg.member.id).has("readMessages"))) return true;
        }
        return false;
    });
    if(channel) return channel.id;
    let channels = msg.channel.guild.channels.filter((channel) => {
        if(channel.type == channeltype) {
            if(channel.id === searchfor) return true;
            if(channel.name.toLowerCase().includes(searchfor) && (channel.permissionsOf(msg.member.id).has("readMessages"))) return true;
        }
        return false;
    });
    if(channels && channels.length == 1) {
        return channels[0].id;
    } else if (channels && channels.length > 1) {
        msg.reply(__("move_more_specific",channels.map(c => c.name).join("\n"))).then(newMsg => {
            AutoDelete.register(msg,newMsg,result.commands['move']);
        });
        return false;
    } else {
        /*  unnessary
        msg.reply(__("move_cant_find",searchfor)).then(newMsg => {
            AutoDelete.register(msg,newMsg,result.commands['move']);
        });
        */
        return false;
    }
};
module.exports = async function(msg,result,__) {
    if(waiting[msg.author.id+msg.channel.id+"moveall"] && msg.cleanContent === "y") {
        let awaited = waiting[msg.author.id+msg.channel.id+"moveall"];
        if(!msg.member.voiceState.channelID) {
            awaited.msg.edit(__("move_not_in_voice"));
        }
        awaited.msg.edit(__("move_being_moved")).then(()=> {
            let members = msg.channel.guild.members.filter((member) => {
                if(member.voiceState && member.voiceState.channelID && member.voiceState.channelID !== awaited.channel) return true;
                else return false;
            });
            members.forEach((member) => {
                member.edit({channelID: awaited.channel},`By: ${msg.author.username}`);
            })
        });
        msg.delete();
        delete waiting[msg.author.id+msg.channel.id+"moveall"];
    } else if(waiting[msg.author.id+msg.channel.id+"moveall"]) {
        let awaited = waiting[msg.author.id+msg.channel.id+"moveall"];
        msg.delete();
        awaited.msg.edit(`:x: ** Aborted ** `);
        delete waiting[msg.author.id+msg.channel.id+"moveall"];
    }
    if (checkAllow(msg, result,undefined,"moveme") === true) {
        if(!result.commands['moveme']) result.commands['moveme'] = {};
        const source = msg.member;
        let targetchannelid;
        if(!msg.member.voiceState.channelID) {
            return msg.embedMessage(__("move_not_in_voice")).then(newMsg => {
                AutoDelete.register(msg,newMsg,result.commands['moveme']);
            });
        }
        if (!msg.channel.guild.me.permissions.has('voiceMoveMembers')) {
            return msg.reply(__("move_ins_perm")).then((newMsg) => {
                AutoDelete.register(msg, newMsg, result.commands["moveme"]);
            })
        }

        let target = await getTargetMember(bot,msg,true);
        if(target) {
            if (target.voiceState && target.voiceState.channelID) {
                targetchannelid = target.voiceState.channelID;
            }
        } else {
            let searchfor = msg.args.slice(1).join(" ");
            targetchannelid = findChannel(__,searchfor,msg,2,result);
        }

        if (!target && !targetchannelid) {
            return msg.reply({
                content: __("cant_find_member"),
                flags: 64
            })
        }

        let targetchannel;
        if(targetchannelid && source)  {
            if(source.voiceState && source.voiceState.channelID == targetchannelid) return msg.embedMessage(__("move_already_in",source.username)).then(newMsg => {
                AutoDelete.register(msg,newMsg,result.commands['moveme']);
            });
            targetchannel = msg.channel.guild.channels.get(targetchannelid);
            let skipMax = (result.commands['moveme'].skipMax !== undefined ? result.commands['moveme'].skipMax : 4);
            if (
                !targetchannel.permissionsOf(msg.member.id).has("voiceMoveMembers") && targetchannel.userLimit > 0 &&
                targetchannel.voiceMembers.size >= targetchannel.userLimit &&
                !(
                    result.commands['moveme'] && result.commands['moveme'].skipRoles &&
                    result.commands['moveme'].skipRoles.some(sr => msg.member.roles && msg.member.roles.includes(sr)) &&
                    targetchannel.userLimit >= skipMax
                )
            ) {
                return msg.embedMessage(__("move_channel_full",targetchannel.voiceMembers.size,targetchannel.userLimit)).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['moveme']);
                });
            } else if(targetchannel.permissionsOf(msg.member.id).has("readMessages") && targetchannel.permissionsOf(msg.member.id).has("voiceConnect")) {
                return source.edit({channelID: targetchannelid},`By: ${msg.author.username}`).then(() => {
                    msg.embedMessage(__("move_moved_to",source.username,targetchannel.name), "success").then(newMsg => {
                        AutoDelete.register(msg,newMsg,result.commands['moveme']);
                    });
                });
            } else if (!targetchannel.permissionsOf(msg.member.id).has("voiceConnect")) {
                return msg.embedMessage(__("move_ins_perm")).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['moveme']);
                });
            }
        }

    }
    if (checkAllow(msg, result, "voiceMoveMembers","move",result.moderation.roles, "mod") === true) {
        if(!msg.args[1]) return require('../utility/help')(msg,result,__,"move");
        if(msg.args[1] === "all") {
            if(!msg.member.permissions.has("administrator")) return msg.reply(__("unmute_command_require_description")).then(newMsg => {
                AutoDelete.register(msg,newMsg,result.commands['move']);
            });
            if (!msg.channel.guild.me.permissions.has('voiceMoveMembers')) {
                return msg.reply(__("move_ins_perm")).then((newMsg) => {
                    AutoDelete.register(msg, newMsg, result.commands["move"]);
                })
            }
            if(!msg.member.voiceState.channelID) {
                return msg.reply(__("move_not_in_voice")).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['move']);
                });
            }
            return msg.reply(__("move_confirm")).then(newMsg => {
                waiting[msg.author.id+msg.channel.id+"moveall"] = { msg: newMsg, channel: msg.args[2] ? msg.args[2].replace(/\D/g, '') : msg.member.voiceState.channelID };
                AutoDelete.register(msg,newMsg,result.commands['move']);
            });
        }
        if(msg.args[1]) {
            const source = await getTargetMember(bot,msg,true, msg.interactionCommand ? 2 : 1);
            if (!source) return msg.reply(__("cant_find_member")).then(newMsg => {
                AutoDelete.register(msg,newMsg,result.commands['move']);
            });
            if (!msg.channel.guild.me.permissions.has('voiceMoveMembers')) {
                return msg.reply(__("move_ins_perm")).then((newMsg) => {
                    AutoDelete.register(msg, newMsg, result.commands["move"]);
                })
            }

            let targetchannelid;
            if(!source.voiceState || !source.voiceState.channelID || !msg.channel.guild.channels.get(source.voiceState.channelID).permissionsOf(msg.member.id).has("readMessages")) {
                return msg.reply(__("vkick_not_voice_description")).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['move']);
                });
            } else if(!msg.channel.guild.channels.get(source.voiceState.channelID).permissionsOf(msg.member.id).has("voiceConnect")) {
                return msg.reply(__("move_ins_perm")).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['move']);
                });
            }
            if(source && msg.args[2]) {
                let target = await getTargetMember(bot,msg,true,2);
                if(target) {
                    if(target.voiceState && target.voiceState.channelID && msg.channel.guild.channels.get(target.voiceState.channelID).permissionsOf(msg.member.id).has("readMessages")) {
                        targetchannelid = msg.args[3] ?? msg.member.voiceState.channelID;
                    }
                } else {
                    let searchfor = msg.args.slice(2).join(" ");
                    targetchannelid = findChannel(__,searchfor,msg,2,result);
                }
            } else if (source) {
                if(msg.member.voiceState && msg.member.voiceState.channelID) {
                    targetchannelid = msg.member.voiceState.channelID;
                } else {
                    return msg.reply(__("move_not_in_voice")).then(newMsg => {
                        AutoDelete.register(msg,newMsg,result.commands['move']);
                    });
                }
            }
            let targetchannel;
            if(targetchannelid && source)  {
                if(source.voiceState && source.voiceState.channelID == targetchannelid) return msg.reply(__("move_already_in",source.username)).then(newMsg => {
                    AutoDelete.register(msg,newMsg,result.commands['move']);
                });
                targetchannel = msg.channel.guild.channels.get(targetchannelid);
                if(targetchannel.permissionsOf(msg.member.id).has("readMessages") && targetchannel.permissionsOf(msg.member.id).has("voiceConnect")) {
                    return source.edit({channelID: targetchannelid},`By: ${msg.author.username}`).then(() => {
                        msg.reply(__("move_moved_to",source.username,targetchannel.name)).then(newMsg => {
                            AutoDelete.register(msg,newMsg,result.commands['move']);
                        });
                        logs("probot_mods",{description: `:arrows_clockwise:** ${source.mention} moved to ${targetchannel.name}!**`,"thumbnail": {
                            "url": source.avatarURL || source.defaultAvatarURL
                        },"author": {
                            "name": `${source.username}#${source.discriminator}`,
                            "icon_url": source.avatarURL || source.defaultAvatarURL
                        }, "fields": [
                            {
                                "name": "**By :eyes:**",
                                "value": msg.author.mention
                            }
                        ], footer: {
                            "icon_url": msg.author.avatarURL || msg.author.defaultAvatarURL,
                            "text": `${msg.author.username}`
                        }},result,msg.channel.guild);
                    });
                } else if (!targetchannel.permissionsOf(msg.member.id).has("voiceConnect")) {
                    return msg.reply(__("move_ins_perm")).then(newMsg => {
                        AutoDelete.register(msg,newMsg,result.commands['move']);
                    });
                }
            }

        }
        return msg.reply(__("move_cant_find_channel")).then(newMsg => {
            AutoDelete.register(msg,newMsg,result.commands['move']);
        });

    }

};
