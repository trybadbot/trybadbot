const knex = require("../knex");

/**
 * Get user language preference
 * @param {String} userId
 * @returns {Promise<String>} Language code ('en' or 'ar')
 */
async function getUserLanguage(userId) {
  try {
    const result = await knex("user_languages")
      .where("user_id", userId)
      .first();

    return result ? result.language : null; // null means not set yet
  } catch (err) {
    // Table might not exist yet, return null to show language selection
    return null;
  }
}

/**
 * Set user language preference
 * @param {String} userId
 * @param {String} language - 'en' or 'ar'
 * @returns {Promise<void>}
 */
async function setUserLanguage(userId, language) {
  try {
    const existing = await knex("user_languages")
      .where("user_id", userId)
      .first();

    if (existing) {
      return knex("user_languages")
        .where("user_id", userId)
        .update({
          language: language,
          updated_at: knex.fn.now()
        });
    } else {
      return knex("user_languages").insert({
        user_id: userId,
        language: language
      });
    }
  } catch (err) {
    console.error("Error setting user language:", err);
    throw err;
  }
}

module.exports = {
  getUserLanguage,
  setUserLanguage
};
