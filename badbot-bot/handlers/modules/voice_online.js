const onOrder = {};

const updateVoiceOnline = (channel, result, botUserId) => {
  const guildId = channel.guild.id;
  const botMember = channel.guild.members.get(botUserId);

  if (!botMember || !botMember.permissions.has("manageChannels")) return;

  if (onOrder[guildId]?.timeEnded) {
    delete onOrder[guildId];
    return;
  }

  if (onOrder[guildId] && !onOrder[guildId].update) {
    onOrder[guildId].update = true;
    return;
  }

  if (
    (!onOrder[guildId] || (onOrder[guildId].update && onOrder[guildId].timeEnded)) &&
    result.voice_online &&
    Array.isArray(result.voice_online.status)
  ) {
    const visibleMembers = [];

    result.voice_online.status.forEach(item => {
      const channelId = item.channelId;
      const ch = channel.guild.channels.get(channelId);

      if (!item.channelName || !ch || ch.type !== item.type) return;

      channel.guild.members.forEach(m => {
        const inVoice = m.voiceState ? m.voiceState.channelID : null;
        if (!inVoice) return;

        const notHidden = !result.voice_online.hiddenChannels.includes(inVoice);
        const isAllowed = result.voice_online.no_bots ? !m.bot : true;

        if (inVoice && notHidden && isAllowed) {
          visibleMembers.push(m);
        }
      });

      let updatedName = item.channelName;

      const stats = {
        '[MembersCount]': channel.guild.members.size,
        '[OfflineCount]': channel.guild.members.filter(m => m.status === 'offline').length,
        '[OnlineCount]': channel.guild.members.filter(m => m.status !== 'offline' && !m.bot).length,
        '[BotsCount]': channel.guild.members.filter(m => m.bot).length,
        '[BoostsCount]': channel.guild.premiumSubscriptionCount || 0,
        '[ChannelsCount]': channel.guild.channels.size,
        '[RolesCount]': channel.guild.roles.size,
        '[VoiceConnected]': visibleMembers.length
      };

      for (const key in stats) {
        updatedName = updatedName.replace(key, stats[key]);
      }

      if (ch.name !== updatedName) {
      ch.edit({ name: updatedName }).catch(console.error);
      const order = { update: false, timeEnded: false };
      onOrder[guildId] = order;
        setTimeout(() => {
          order.timeEnded = true;
          updateVoiceOnline(channel, result, botUserId);
        }, 600_000);
      }
    });
  }
};

module.exports = function(channel, result, botUserId) {
  if (global.botnumber === 1) return;

  if ((typeof result.modules.vn === "undefined" || result.modules.vn) && result.voice_online) {
    updateVoiceOnline(channel, result, botUserId);
  }
};