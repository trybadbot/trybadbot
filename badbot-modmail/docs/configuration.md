# Configuration reference

[Back to the BadBot Modmail README](../README.md)

Options are read in this order, later values winning:

1. defaults in `src/config.js`;
2. `config2.json`, the committed deployment settings (`token`, `port`, `url`, `clientId`, `clientSecret`
   and `mongoDSN` are ignored there);
3. `config.json`, which is not committed. Only options that exist in `src/config.js` are accepted.

|Option|Default|Description|
|------|-------|-----------|
|token|None|**Required!** The bot user's token|
|inboxServerIds|None|**Required!** Array of inbox server IDs|
|mainGuildId|None|**Required!** ID of the main server where people contact the bot from, used for e.g. displaying users' nicknames|
|logChannelId|None|**Required!** Channel where the bot will post log links to closed threads and other alerts|
|errorWebhookId|None|The ID of the webhook which the bot will use to log errors|
|errorWebhookToken|None|The token of the webhook which the bot will use to log errors<br>**Note:** If `errorWebhookId` or `errorWebhookToken` is `null`, errors will be logged to the `logChannelId` channel instead|
|prefix|"!"|Prefix for bot commands|
|snippetPrefix|"!!"|Prefix to use snippets|
|replyAnonDefault|false|If set to true, messages will be sent to the user anonymously by default, without the need for `!ar`|
|snippetAnonDefault|false|If set to true, snippets will be sent to the user anonymously by default, without the need for `!!snippet anon`|
|status|"Send a DM to contact with our team!"|The bot's "Playing" text|
|openingMessage|See `src/config.js`|The bot's response to DMs that start a new thread|
|responseMessage|"We've got your message and our team will get back to you soon."|The bot's responses to button presses that start a new thread|
|badbotSupportMessage|See `src/config.js`|The bot's response when the user picks the support option while opening a thread. The previous name `probotSupportMessage` is still read|
|newThreadCategoryId|None|ID of the category where new modmail thread channels should be placed|
|newThreadCategoryIds|None|Array of category IDs for new modmail thread channels. When one category reaches the 50-channel limit, the bot will automatically use the next available category. Falls back to `newThreadCategoryId` if not specified|
|adminThreadCategoryId|None|ID of the category where modmail thread channels should be moved when the bot is instructed to move the thread to admins
|mentionRole|"here"|Role that is mentioned when new threads are created or the bot is mentioned. Accepted values are "here", "everyone", or a role id as a string. Set to `null` to disable these pings entirely|
|adminMentionRole|None|Role that is mentioned when a thread is moved to the `adminThreadCategoryId` category|
|inboxServerRoleIDs|None|IDs of required roles a user needs to use bot commands on the inbox server|
|inboxAdminRoleIDs|None|IDs of required roles a user needs to use admin bot commands, or view private threads|
|alwaysReply|false|If set to true, all messages in modmail threads will be relayed back to the user, even ones without `!r`|
|alwaysReplyAnon|false|If `alwaysReply` is set to true, this option controls whether the auto-reply is anonymous|
|useNicknames|false|If set to true, mod replies will use their nickname (on the inbox server) instead of their username|
|ignoreAccidentalThreads|false|If set to true, the bot attempts to ignore common "accidental" messages that would start a new thread, such as "ok", "thanks", etc.|
|threadTimestamps|false|Whether to show custom timestamps in threads, in addition to Discord's own timestamps. Logs always have accurate timestamps, regardless of this setting|
|allowMove|false|If set to true, threads will be allowed to be moved by staff to any category which is inside `allowedCategories`|
|typingProxy|false|If enabled, any time a user is typing to modmail in their DMs, the modmail thread will show the bot as "typing"|
|typingProxyReverse|false|If enabled, any time a moderator is typing in a modmail thread, the user will see the bot "typing" in their DMs|
|allowedCategories|None|IDs of categories that a moderator is allowed to move a thread to|
|autoResponses|None|A set of responses that will be sent when a user sends a message which includes, or starts with, a certain word or phrase|
|enableGreeting|false|Set to true to send a welcome message to new main guild members. Requires `mainGuildId` to be set|
|greetingMessage|None|Text content of the welcome message|
|greetingAttachment|None|Path to an image or other attachment to send along with the greeting|
|relaySmallAttachmentsAsAttachments|false|Whether to relay small (<2MB) attachments from users as attachments rather than links in modmail threads|
|port|8890|Port from which to serve attachments and logs|
|url|None|URL to use for attachment and log links. Defaults to `IP:PORT`|
