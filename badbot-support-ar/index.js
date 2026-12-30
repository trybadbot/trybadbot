/**/
require('dotenv').config();
const { client } = require('./client'),
  fs = require('node:fs'),
  commandPath = './commands',
  eventPath = './events';
process.activeSupports = new Map();
require('./schedulers/scheduler');

///////
console.log('Loading...');
///////

const eventFiles = fs
    .readdirSync(`${eventPath}`)
    .filter((file) => file.endsWith('.js')),
  commandFolders = fs
    .readdirSync(`${commandPath}`)
    .filter((f) => !f.split('.')[1]);
try {
  for (let file of eventFiles) {
    let event = require(`./${eventPath}/${file}`);
    client.on(file.split('.')[0], event.bind(null, client));
  }
  console.table(
    eventFiles
      .sort((a, b) => a.length - b.length)
      .map((e) => {
        return {
          Events: e.split('.')[0],
          Status: 'Loaded',
        };
      })
  );
} catch (e) {
  console.log(`Events load error !:\n`, `${e}`);
}

for (let folder of commandFolders) {
  try {
    let files = fs.readdirSync(`./${commandPath}/${folder}`);
    for (let file of files) {
      let cmd = require(`./${commandPath}/${folder}/${file}`);
      cmd.cmdType = folder;
      client.commands.set(cmd.name, cmd);
    }
    if (files.length) {
      console.table(
        files
          .sort((a, b) => a.length - b.length)
          .map((e) => {
            return {
              Cmds: e.split('.')[0],
              Type: folder,
              Status: 'Loaded',
            };
          })
      );
    }
  } catch (e) {
    console.log(e.stack);
  }
}
//////////
//////////

process.on('unhandledRejection', (error) => {
  console.error('Unhandled promise rejection:', error);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});

process.on('uncaughtExceptionMonitor', (error) => {
  console.error('Uncaught exception monitor:', error);
});

const path = require('node:path');
const originalLog = console.log;
console.log = function () {
  const error = new Error();
  const stack = error.stack.split('\n')[2].trim();
  const location = stack.substring(
    stack.lastIndexOf(path.sep) + 1,
    stack.lastIndexOf(':')
  );
  originalLog.apply(console, [`[${location}]`, ...arguments]);
};
