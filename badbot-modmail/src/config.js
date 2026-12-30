const path = require("path");

let localConfig;
let ghConfig;

try {
  // Try to load config.json first (local/test config)
  localConfig = require("../config");
  console.log(`[CONFIG] Loaded config.json`);
} catch (e) {
  // Only silently continue if it's a module not found error
  if (e.code === 'MODULE_NOT_FOUND') {
    console.log("[INFO] config.json not found, trying config2.json...");
    localConfig = {};
  } else {
    // Re-throw other errors (syntax errors, etc.)
    throw e;
  }
}

try {
  ghConfig = require("../config2");
  console.log(`[CONFIG] Loaded config2.json`);
} catch (e) {
  // Only silently continue if it's a module not found error
  if (e.code === 'MODULE_NOT_FOUND') {
    console.log("[INFO] config2.json not found either");
    ghConfig = {};
  } else {
    // Re-throw other errors (syntax errors, etc.)
    throw e;
  }
}

const defaultConfig = {
  "token": process.env.BOT_TOKEN,
  "mainGuildId": null,
  "logChannelId": null,
  "errorWebhookId": "1231391021552762981",
  "errorWebhookToken": "****", // Removed to protect BadBot's feelings. ❤️

  "prefix": "!",
  "snippetPrefix": "!!",

  "replyAnonDefault": false,
  "snippetAnonDefault": false,

  "status": "Send a DM to contact with our team!",
  "openingMessage": "Hello there! If you need help from the BadBot team, you're in the right place. Just pick a category below that matches your question.",
  "openingMessageAr": "مرحباً! إذا كنت بحاجة إلى مساعدة من فريق BadBot، فأنت في المكان الصحيح. اضغط على الزر المناسب لوصف مشكلتك.",
  "minMessageLength": 20,
  "supportedLanguages": ["en", "ar"],
  "languageSelectionMessage": "Please select your preferred language / يرجى اختيار لغتك المفضلة",
  "shortMessageWarning": "Please provide more details about your issue (minimum 20 characters) / يرجى كتابة تفاصيل أكثر عن مشكلتك (حد أدنى 20 حرفاً)",
  "describeIssueMessage": "Please describe your issue in detail / يرجى وصف مشكلتك بالتفصيل",
  "responseMessage": "We've got your message and our team will get back to you soon.",
  "responseMessageAr": "تم استلام رسالتك وسيتواصل معك فريقنا قريباً.",
  "badbotSupportMessage": "Welcome to the BadBot support server! If you need help, please create a thread here and we'll get back to you as soon as possible.",
  "dynoPremiumSupport": "\n\nIf you're a premium user, you can also get help quickly by creating a ticket in #premium-support. We'll prioritize your request there!",
  "newThreadCategoryId": null,
  "newThreadCategoryIds": [],
  "inboxServerIds": [],
  "developerThreadCategoryId": null,
  "adminThreadCategoryId": null,
  "mentionRole": "here",
  "adminMentionRole": null,

  "inboxAdminRoleIDs": [],
  "inboxServerRoleIDs": [],
  "inboxCTRoleIDs": [],
  "userlogsAllowedRoleIDs": [], // Role IDs allowed to use !userlogs command
  "arMentionRoleId": null, // Role ID to mention for Arabic threads
  "enMentionRoleId": null, // Role ID to mention for English threads
  "alwaysReply": false,
  "alwaysReplyAnon": false,
  "useNicknames": false,
  "ignoreAccidentalThreads": false,
  "threadTimestamps": false,
  "allowMove": false,
  "typingProxy": false,
  "typingProxyReverse": false,

  "allowedCategories": [],
  "modmailCategories": {},

  "autoResponses": [],

  "enableGreeting": false,
  "greetingMessage": null,
  "greetingAttachment": null,

  "relaySmallAttachmentsAsAttachments": false,

  "useDirectDiscordLinks": false,

  "port": 8890,
  "url": null,
  "https": null,

  "mongoDSN": null,

  "dbDir": path.join(__dirname, "..", "db"),
  "knex": null,

  "logDir": path.join(__dirname, "..", "logs"),

  "dataFactory": false,

  "dashAuthRoles": null,
  "dashAuthUsers": null,
  "clientId": process.env.BOT_ID,
  "clientSecret": process.env.BOT_SECRET,
  "redirectPath": "/login",
  "activityReportChannelId": null,
  "activityCommandRoleId": null,
  "otherLanguageRoleId": null,
  "purgeLogChannelId": null,
  "purgeCommandRoleId": null,
  "moderationLogChannelId": null,
  "feedbackLogChannelId": null,
};

const required = ["token", "mainGuildId", "logChannelId"];
const requiredAuth = ["clientId", "clientSecret", "redirectPath"];
const finalConfig = Object.assign({}, defaultConfig);

// Local development mode safety: set BOT_MODE=local to enable.
const isLocalMode = (process.env.BOT_MODE && process.env.BOT_MODE.toLowerCase() === "local") || process.env.NODE_ENV === "development";
if (isLocalMode) {
  console.log("[CONFIG] Running in LOCAL mode (BOT_MODE=local). Enabling local-only defaults and safety checks.");
}

// Options renamed in the BadBot rebrand. A deployed config.json may still use the old name.
const RENAMED_OPTIONS = { probotSupportMessage: "badbotSupportMessage" };
function withRenamedKeys(source) {
  const result = Object.assign({}, source);
  for (const [oldName, newName] of Object.entries(RENAMED_OPTIONS)) {
    if (oldName in result && result[newName] === undefined) result[newName] = result[oldName];
    delete result[oldName];
  }
  return result;
}

// Load ghConfig first (config2.json - production config)
for (const [prop, value] of Object.entries(withRenamedKeys(ghConfig))) {
  // Protect local only values, just in case
  if (["token", "port", "url", "clientId", "clientSecret", "mongoDSN"].includes(prop)) {
    continue;
  }

  if (!defaultConfig.hasOwnProperty(prop)) {
    //throw new Error(`Invalid option: ${prop}`);
  }

  finalConfig[prop] = value;
}

// Then load local config (config.json - override production if exists)
for (const [prop, value] of Object.entries(withRenamedKeys(localConfig))) {
  if (!defaultConfig.hasOwnProperty(prop)) {
    continue;
  }
  finalConfig[prop] = value;
}

// If knex not configured, default to sqlite in the configured dbDir.
if (!finalConfig["knex"]) {
  finalConfig["knex"] = {
    client: "sqlite",
    connection: {
      filename: path.join(finalConfig.dbDir, "data.sqlite")
    },
    useNullAsDefault: true
  };
}

Object.assign(finalConfig["knex"], {
  migrations: {
    directory: path.join(finalConfig.dbDir, "migrations")
  }
});

// Validate required production values. Allow inboxServerIds OR mailGuildId to satisfy inbox requirement.
for (const opt of required) {
  if (opt === "mailGuildId") continue; // handled separately below
  if (!finalConfig[opt]) {
    if (isLocalMode) {
      console.warn(`[CONFIG][LOCAL] Missing ${opt} - using placeholder for local testing.`);
      if (opt === "token") finalConfig.token = process.env.BOT_TOKEN || "LOCAL_TEST_TOKEN";
      if (opt === "mainGuildId") finalConfig.mainGuildId = process.env.MAIN_GUILD_ID || "000000000000000000";
      if (opt === "logChannelId") finalConfig.logChannelId = process.env.LOG_CHANNEL_ID || "000000000000000000";
    } else {
      console.error(`Missing required config.json value: ${opt}`);
      process.exit(1);
    }
  }
}

// Ensure at least one inbox server ID is configured (inboxServerIds array).
if (!Array.isArray(finalConfig.inboxServerIds) || finalConfig.inboxServerIds.length === 0) {
  if (isLocalMode) {
    console.warn("[CONFIG][LOCAL] No inboxServerIds configured; using placeholder inboxServerIds for local testing.");
    finalConfig.inboxServerIds = [process.env.MAIL_GUILD_ID || "000000000000000000"];
  } else {
    console.error("Missing required configuration: 'inboxServerIds' (array) must be configured.");
    process.exit(1);
  }
}

if (finalConfig.dashAuthRoles || finalConfig.dashAuthUsers) {
  let missingAuth = requiredAuth.filter(opt => !finalConfig[opt]);
  if (missingAuth.length) {
    console.error(`Missing settings required by "dashAuth": ${missingAuth.join(" ")}`);
    process.exit(1);
  }
}

// Startup warnings for optional activity configuration
if (!finalConfig.activityReportChannelId) {
  console.warn("[CONFIG WARNING] activityReportChannelId is not set. Weekly and monthly activity reports will not be sent.");
}
if (!finalConfig.otherLanguageRoleId) {
  console.warn("[CONFIG WARNING] otherLanguageRoleId is not set. \"Other language\" role mentions will not work.");
}
if (!finalConfig.feedbackLogChannelId) {
  console.warn("[CONFIG WARNING] feedbackLogChannelId is not set. Support feedback logs will not be sent.");
}

module.exports = finalConfig;
