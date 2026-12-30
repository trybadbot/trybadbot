class MemberHelper {
  static async fetchMember(client, message, args) {
    if (!args[0]) {
      return { member: null, error: 'Please mention a member or provide a valid member ID' };
    }

    let member = message.mentions.members.first();
    
    if (!member && args[0]) {
      try {
        member = await client.users.fetch(args[0]);
      } catch (error) {
        return { member: null, error: 'Could not find member with that ID' };
      }
    }

    if (!member) {
      return { member: null, error: 'Please mention a member or provide a valid member ID' };
    }

    if (!member.user) {
      member.user = member;
    }

    if (member.user.bot) {
      return { member: null, error: 'Bots are not allowed' };
    }

    return { member, error: null };
  }

  static formatMemberInfo(member) {
    return {
      id: member.id || member.user.id,
      username: member.user ? member.user.username : member.username,
      displayName: member.displayName || member.user.username,
      avatarURL: member.user ? member.user.displayAvatarURL({ dynamic: false }) : member.displayAvatarURL({ dynamic: false })
    };
  }
}

module.exports = MemberHelper;