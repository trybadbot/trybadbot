const bot = require('../base/bot');
let deleteWithEvent = {};

module.exports = {
    register: (msg = {}, newMsg = {}, command = {}) => {
        if (!msg.id || !newMsg.id) return;
        if (command.deleteCommandMsg && msg.channel.permissionsOf(bot.user.id).has("manageMessages") && !msg.interactionCommand && !msg.data) msg.delete("AUTO_DELETE").catch(err => console.warn("AUTO_DELETE  (1)",err));
        if (command.deleteReply) setTimeout(() => newMsg.delete("AUTO_DELETE").catch(err => console.warn("AUTO_DELETE  (1)",err)), 5000);
        if (command.deletewithinvocation) deleteWithEvent[msg.id] = () => newMsg.delete("AUTO_DELETE").catch(err => console.warn("AUTO_DELETE (2)",err));

    },
    event: (msg) => {
        if (deleteWithEvent[msg.id]) deleteWithEvent[msg.id]();
    }
};
