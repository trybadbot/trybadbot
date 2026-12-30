import { Guild, User } from 'eris';

export default async function guildBanAdd(guild: Guild, user: User) {
  const member = guild?.members?.get(user.id);
  if (!member) return;

  // Mark member as banned so we can skip banned members on leave event.
  member.banned = true;
}
