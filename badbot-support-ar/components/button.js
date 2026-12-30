const addSupportActive = require('../utils/addSupportActive');
const config = require('../config.json');

module.exports = {
  ////////////////////////////////
  'check-support': async ({ client, interaction }) => {
    try {
      const [, memberId, type, reasonIndex, infoIndex] =
        interaction.customId.split('_');
      ////////////////////////////////
      if (process.activeSupports.has(memberId))
        return await interaction.update({
          content: `يبدو ان الرسالة اصبحت قديمة و قد تم اثبات وجودك من قبل.`,
          components: [],
        });
      ////////////////////////////////
      if (type === 'active') {
        console.log(reasonIndex, infoIndex, interaction.user.id);
        if (reasonIndex) {
          const info = config.supportChannels[parseInt(infoIndex)];
          const reason = info.reasons[parseInt(reasonIndex)]?.reason;
          if (!reason)
            return await interaction.update({
              content: `لم يتم العثور على السبب, الرجاء التواصل مع المسؤولين. \`${reasonIndex}\``,
              components: [],
            });
          await interaction.update({
            content: `تم تأكيد وجودك.\السبب الحالي لعدم المساعدة: \`${reason}\``,
            components: [],
          });
          addSupportActive(interaction, {
            roleId: info.roleId,
            reason: reasonIndex,
          });
          return console.log('reason', reason);
        }
        let modalContent = {
          title: `السبب`,
          custom_id: `check-support_${memberId}_active_${infoIndex}`,
          components: [
            {
              type: 1,
              components: [
                {
                  type: 4,
                  custom_id: `reason`,
                  label: `السبب`,
                  placeholder: 'مثال: لا يوجد احد يحتاج الى المساعدة الان',
                  style: 1,
                  min_length: 3,
                  required: true,
                },
              ],
            },
          ],
        };
        return await interaction.showModal(modalContent);
      } else if (type === 'inactive') {
        interaction.update({
          content: `حسنا لست متواجد, سأتوقف عن الارسال حتى تعود مرة ثانية`,
          components: [],
        });
      }
      ////////////////////////////////
    } catch (e) {
      console.log(e.stack);
    }
  },
  ////////////////////////////////
  check: async ({ client, interaction }) => {
    try {
      const [, , type] = interaction.customId.split('_');
      const info = config.setup[type];
      if (!info) {
        console.log('info not found for the type', type);
        return await interaction.reply({
          content: `> I can't find this check type, please contact admin to solve this problem.`,
          ephemeral: true,
        });
      }
      let modalContent = {
        title: `${info.name}`,
        custom_id: `check_all_${type}`,
        components: [
          {
            type: 1,
            components: [
              {
                type: 4,
                custom_id: `id`,
                label: `${info.label}`,
                style: 1,
                min_length: info.min_length,
                max_length: info.min_length + 3,
                required: true,
              },
            ],
          },
        ],
      };
      return await interaction.showModal(modalContent);
    } catch (e) {
      console.log(e.stack);
    }
  },
  ////////////////////////////////
};
