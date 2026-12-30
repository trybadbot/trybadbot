import { CommandInteraction } from 'eris';
import moment from 'moment';

const interactionCollectors = new Map();

// This file will hold any useful functions for working with interactions
const interactions = {
  args: function (interaction: CommandInteraction, opts: any = null) {
    const args = {};
    const optionsData = opts !== null ? opts : interaction.data?.options;
    if (!optionsData?.length) return args
    for (const options of optionsData) {
      // Simple arg
      if ("name" in options && "value" in options) {
        // user type
        if (options.type === 6) {
          args[options.name] = interaction.data.resolved?.members?.get(options.value);
          continue;
        }
        // role type
        if (options.type === 8) {
          args[options.name] = interaction.data.resolved?.roles?.get(options.value);
          continue;
        }

        args[options.name] = options.value;
        continue;
      }

      // subcommand group
      args[options.name] = this.args(interaction, options.options);
    }

    return args;
  },
  getSubCommand: (interaction: any, command: any) => {
    return interaction.data.options.find((option: any) => option.name === command) ? true : null
  },
  findArgument: (interaction: any, name: any) => {
    const arg = interaction.data.options.find((option: any) => option.name === name);
    return arg?.value || arg;
  },
  findSubscommandOptions: (interaction: any, command: any) => {
    const subCommand = interaction.data.options.find((option: any) => option.name === command);
    return subCommand?.options || null;
  },
  findArgumentInSubcommand: (interaction: any, command: any, args: any) => {
    const subCommand = interaction.data.options.find((option: any) => option.name === command)?.options;
    return subCommand.find((arg: any) => arg.name === args)?.value || null;
  },
  // The reason this is in interactions file, is ideally this will be changed to using a duration arg when discord supports it
  validateTime: (command: any, possibleTime: any) => {
    let punishTime = { amount: 3, unit: 'months' };
    let time = moment().add(3, 'months');

    if (command && command.time_number && command.time_number.length) {
      // apply if set from dashboard
      if (!command.time_duration) command.time_duration = 'minutes';
      time = moment().add(Number(command.time_number), command.time_duration);
      punishTime = { amount: Number(command.time_number), unit: command.time_duration };
    }

    if (possibleTime) {
      let timeNumber = possibleTime.replace(/\D/g, '');
      let timeString = possibleTime.replace(/[^a-zA-Z]+/g, '').toLowerCase();
      if (!isNaN(possibleTime)) {
        time = moment().add(Number(possibleTime), 'minutes');
      } else if (timeNumber && timeString) {
        if (
          timeString === 'm' ||
          timeString === 'mo' ||
          timeString === 'h' ||
          timeString === 'd' ||
          timeString === 'w' ||
          timeString === 'y'
        ) {
          if (timeString === 'mo') timeString = 'months';
          time = moment().add(Number(timeNumber), timeString);
          punishTime = { amount: Number(timeNumber), unit: timeString };
        } else {
          return { error: true };
        }
      }
    }

    return { punishTime, time };
  },
  embedMessage: (interaction: any, text: any, type = 'danger') => {
    return interaction
      .reply({
        embeds: [
          {
            description: String(text)
              .replace(/\[(.*?)\]\(.*?\)/gm, '$1')
              .replace(/(?:https?|ftp):\/\/[\n\S]+/g, ''),
            color: type === 'danger' ? 14423100 : type === 'success' ? 3329330 : type,
          },
        ],
      })
      .catch((err: any) => console.warn(err));
  },
  selectableReason: async (__: any, interaction: any, reasons: any, commandName: any, options: any) => {
    const key = `${interaction.member.id}-${interaction.channel.id}}`;

    const newMsg = await interaction
      .reply({
        content: __('warn_select_description'),
        components: [
          {
            type: 1,
            components: [
              {
                type: 3,
                custom_id: commandName,
                options: [
                  ...reasons.map((element: any, index: any) => ({
                    label:
                      element.reason_text.length > 100
                        ? String(element.reason_text).substring(0, 97).concat('...')
                        : element.reason_text,
                    value: index,
                    ...(commandName === 'timeout'
                      ? {
                          description: moment()
                            .locale(__('getLanguage'))
                            .add(element.reason_number, element.reason_time)
                            .fromNow(),
                        }
                      : {}),
                  })),
                ],
                placeholder: __('choose_reason'),
                min_values: 1,
                max_values: 1,
              },
            ],
          },
          {
            type: 1,
            components: [
              {
                type: 2,
                label: __('reason_cancel'),
                style: 2,
                custom_id: 'reason_cancel',
              },
            ],
          },
        ],
      })
      .catch((err: any) => console.warn(err));

    setTimeout(() => {
      if (!interactionCollectors.has(key)) return;

      interactionCollectors.delete(key);
      newMsg.delete().catch((err: any) => console.warn(err));
    }, 120000);

    return new Promise((resolve, reject) => {
      interactionCollectors.get(key)?.reject('A new collector began before the user responded to the previous one.');

      interactionCollectors.set(key, {
        key,
        __,
        interaction,
        createdAt: Date.now(),
        result: options.result,
        newMsg,
        resolve,
        reject,
      });
    });
  },
  processSelectableReason: (__: any, interaction: any, result: any) => {
    const key = `${interaction.member.id}-${interaction.channel.id}}`;
    const collector = interactionCollectors.get(key);
    if (!collector) return;

    if (interaction.data.custom_id === 'reason_cancel') {
      collector.resolve();
      interaction.acknowledge().then(() => {
        interaction.deleteOriginalMessage();
      });
      interactionCollectors.delete(key);
      return;
    }

    let foundReason = result.commands[interaction.data.custom_id]?.reasons[Number(interaction.data.values[0])];
    // TODO: HANDLE MISSING REASON
    if (!foundReason) return;

    // INSERT THE REASON
    const oldReason = collector.interaction.data.options?.find((o: any) => o.name === 'reason');
    if (oldReason) {
      collector.interaction.data.options = collector.interaction.data.options.filter(
        (option: any) => option.name !== 'reason',
      );
    }

    collector.interaction.data.options.push({ name: 'reason', type: 3, value: foundReason });

    // TODO: how to edit the old message instead of sending new????
    collector.resolve({
      reason: foundReason.reason_text,
      time: moment().add(foundReason.reason_number, foundReason.reason_time),
      punishTime: { amount: Number(foundReason.reason_number), unit: foundReason.reason_time },
    });
    // collector.newMsg.delete();
    interactionCollectors.delete(key);
  },
};

export default interactions;
module.exports = interactions;