const Eris = require("eris");
const userLanguages = require("../data/userLanguages");
const config = require("../config");
const utils = require("../utils/utils");
const bot = require("../bot");

/**
 * Handle language selection interactions
 */
module.exports = {
  name: "lang",
  type: Eris.Constants.InteractionTypes.MESSAGE_COMPONENT, // Message Component

  handler: async (interaction, customID) => {
    // customID is already without the prefix (e.g., "en" or "ar")
    const selectedLang = customID; // 'en' or 'ar'
    const userId = interaction.user.id;

    // Save language preference
    await userLanguages.setUserLanguage(userId, selectedLang);

    // Send confirmation embed
    const embed = {
      color: 0x57F287,
      author: {
        name: "BadBot Support",
        icon_url: "https://probot.io/static/media/probot_logo.png"
      },
      title: selectedLang === utils.LANG_AR ? "تم تحديد اللغة بنجاح" : "Language Set Successfully",
      description: selectedLang === utils.LANG_AR
        ? "شكراً لك! يمكنك الآن إرسال رسالتك.\n\nيرجى وصف مشكلتك بالتفصيل حتى نتمكن من مساعدتك بشكل أفضل."
        : "Thank you! You can now send your message.\n\nPlease describe your issue in detail so we can assist you better.",
      fields: [
        {
          name: selectedLang === utils.LANG_AR ? "اللغة المحددة" : "Selected Language",
          value: selectedLang === utils.LANG_AR ? "🇸🇦 العربية" : "🇬🇧 English",
          inline: true
        },
        {
          name: selectedLang === utils.LANG_AR ? "الحد الأدنى للرسالة" : "Minimum Message Length",
          value: `\`${config.minMessageLength || 20}\` ${selectedLang === utils.LANG_AR ? "حرف" : "characters"}`,
          inline: true
        }
      ],
      footer: {
        text: "BadBot Modmail System"
      },
      timestamp: new Date()
    };

    // Acknowledge the interaction (don't edit the original Components V2 message)
    try {
      await interaction.acknowledge();
    } catch (e) {
      // Interaction may already be acknowledged; ignore
    }

    // Prompt the user in DMs to describe their issue (so main messageCreate flow will handle their reply)
    try {
      const dmChannel = await bot.getDMChannel(userId);
      const prompt = selectedLang === utils.LANG_AR
        ? "شكراً! يرجى وصف مشكلتك بالتفصيل حتى نتمكن من مساعدتك بشكل أفضل."
        : "Please describe your issue in full detail so our team can assist you.";
      await dmChannel.createMessage({ content: prompt });
    } catch (err) {
      console.error("[language] Failed to send DM prompt to user:", err);
    }
  }
};
