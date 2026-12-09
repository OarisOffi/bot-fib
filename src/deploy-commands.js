require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { commands } = require('./commands');

if (!process.env.DISCORD_TOKEN || !process.env.DISCORD_CLIENT_ID || !process.env.DISCORD_GUILD_ID) {
  throw new Error('DISCORD_TOKEN, DISCORD_CLIENT_ID et DISCORD_GUILD_ID doivent être définis dans .env.');
}

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
rest.put(Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID), { body: commands })
  .then(() => console.log(`${commands.length} commandes FIB déployées sur le serveur ${process.env.DISCORD_GUILD_ID}.`))
  .catch(error => { console.error('Échec du déploiement des commandes:', error); process.exitCode = 1; });
