const updateServer = require('../../assets/update_server').default;
module.exports = async (guild, emojis) => {
    updateServer(guild);
}