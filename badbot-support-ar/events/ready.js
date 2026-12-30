const db = require('../database/db');
var wait = require('node:timers/promises').setTimeout;

//
module.exports = async (client) => {
  // client.user.setActivity("Supports", { type: 3 });
  client.wait = wait;
  console.log(`${client.user.tag} ${client.user.id} Ready !`);
  console.log(
    `https://discord.com/oauth2/authorize?client_id=${client.user.id}`
  );
  console.log(`${client.guilds.cache.size} Servers`);
  console.log(`${client.users.cache.size} Members`);
  console.log(`${client.channels.cache.size} Channels`);
  console.log(
    `[ ${client.guilds.cache
      .sort((a, b) => b.memberCount - a.memberCount)
      .map((g) => `• ${g.name} - ${g.id} - ${g.memberCount} `)
      .join(', \n ')} ]`
  );
  ////////
  try {
    await db.raw('SELECT 1');
    console.log('Connected to CockroachDB');
    
    // Run migrations
    await db.migrate.latest();
    console.log('Database migrations completed');
  } catch (error) {
    console.error('Database connection failed:', error);
  }
};
