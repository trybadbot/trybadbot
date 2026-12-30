import humanizeDuration from 'humanize-duration';
import checkAllow from '../../assets/command_allow';
import disableSpam from '../../assets/spam_protection';
import moment from 'moment';
import AutoDelete from '../../assets/auto_delete';
import { database } from '../../base/prisma';
import getTargetMember from '../../assets/get_target_member';
import bot from '../../base/bot';


const REP_PER_DAY = {
    1001: 5,
    1002: 10,
    1003: 30
};

const repCommand = async (msg: any, result: any, __: any) => {
    if (!checkAllow(msg, result, undefined, "rep", undefined, "utility")) return;
    if (disableSpam(msg.member.id + 'rep', 5, msg, __, result)) return;
    if (!msg.interactionCommand) {
        await msg.channel.sendTyping()
    } else {
        await msg.sendThinking();
    }
    const doc = await database.user.findUnique({
        where: { id: msg.member.id }
    })
    if (!doc || !doc.membership_tier) {
        return msg.reply?.({
            content: __("rep_membership_required"),
            components: [{
                type: 1,
                components: [{
                    type: 2,
                    style: 5,
                    label: "More info",
                    // TODO: docs url for membership
                    url: "https://probot.io"
                }]
            }],
            flags: 64
        })
    }

    const user = await getTargetMember(bot, msg, true);
    if (!user) {
        return msg.reply?.({
            content: __("cant_find_user", msg.author.username, msg.args[1]),
            flags: 64
        })
    }

    let repCount = doc.rep_count ?? 0;
    if (!moment().isSame(doc.last_rep, "day")) {
        repCount = 0
    }
    
    if (repCount >= REP_PER_DAY[doc.membership_tier] ) {
        return msg.reply?.({
            content: __("membership_rep_limit", REP_PER_DAY[doc.membership_tier!], humanizeDuration(
                moment().endOf('day').diff(moment()),
                { language: result.language || "en", round: true }
            )),
            flags: 64
        })
    }

    // Can't rep bots
    if (user.bot) {
        return msg.reply?.({
            content: __("rep_not_bots", msg.member.user.username),
            flags: 64
        })
    }

    // can't rep yourself ofc
    if (msg.member.id === user.id) {
        return msg.reply?.({
            content: __("rep_cannot_give", msg.member.user.username),
            flags: 64
        })
    }


    const updated = await database.user.update({
        where: { id: msg.member.id },
        data: {
            rep_count: repCount + 1,
            last_rep: new Date()
        }
    })
    await database.user.update({
        where: { id: user.id },
        data: {
            rep: { increment: 1 }
        }
    })

    const remainingRep = REP_PER_DAY[doc.membership_tier] - (updated.rep_count ?? 0)
    msg.reply?.({
        content: __(
            "rep_given",
            msg.member.user.username, user.mention, remainingRep
        ),
        allowedMentions: { users: true }
    }).then((newInteraction: any) => {
        AutoDelete.register(msg, newInteraction!, result.commands["rep"]);
        msg.delete?.();
    })

    // send dm message to reped user
    const DM = await bot.getDMChannel(user.id);
    return DM.createMessage({
        content: __("membership_rep_dm", msg.member.user.mention),
    })
}

module.exports = repCommand;
export default repCommand;